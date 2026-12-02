// Multi-Account for Claude Code
// Switches the Claude Code VS Code extension (and the `claude` CLI in integrated
// terminals) between accounts by pointing CLAUDE_CONFIG_DIR at a per-account folder.
'use strict';

const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const ENV_KEY = 'CLAUDE_CONFIG_DIR';
const HOME = os.homedir();
const STORE_FILE = path.join(HOME, '.claude-multi-account.json');
const LOGIN_TIMEOUT_MS = 15 * 60 * 1000;
const STATUS_ICON = '$(multi-account-logo)';

// ---------- paths ----------

const expand = (p) => (p && p.startsWith('~') ? path.join(HOME, p.slice(1)) : p || '');
const contract = (p) => (p && p.startsWith(HOME) ? '~' + p.slice(HOME.length) : p || '');
const norm = (p) => (p ? path.resolve(expand(p)).replace(/[\\/]+$/, '') : '');
const sameDir = (a, b) => norm(a) === norm(b);
const configFileOf = (acc) =>
  acc.configDir ? path.join(expand(acc.configDir), '.claude.json') : path.join(HOME, '.claude.json');
const folderOf = (acc) => (acc.configDir ? expand(acc.configDir) : path.join(HOME, '.claude'));
const emailKey = (e) => (e || '').trim().toLowerCase();
const sameLabel = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Strict on purpose: the address is passed to a shell command line.
const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

// ---------- account store (shared by all VS Code profiles) ----------

function readStore() {
  try {
    const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (Array.isArray(data.accounts)) return data;
  } catch {
    /* missing or invalid: fall through */
  }
  return undefined;
}

function writeStore(accounts) {
  fs.writeFileSync(STORE_FILE, JSON.stringify({ version: 1, accounts }, null, 2) + '\n');
}

function newId() {
  return Math.random().toString(36).slice(2, 10);
}

/** First run: create the store from the default account and any ~/.claude-* folders. */
function detectAccounts() {
  const accounts = [];
  const seenEmails = new Set();
  const consider = (acc, fallbackLabel) => {
    const info = accountInfo(acc);
    if (info.signedIn) {
      // One Claude account may be listed only once.
      if (seenEmails.has(emailKey(info.email))) return;
      seenEmails.add(emailKey(info.email));
    }
    acc.label = info.email || fallbackLabel;
    accounts.push(acc);
  };
  if (fs.existsSync(path.join(HOME, '.claude.json')) || fs.existsSync(path.join(HOME, '.claude'))) {
    consider({ id: newId(), label: '', configDir: '' }, 'Default');
  }
  for (const name of fs.readdirSync(HOME)) {
    if (!name.startsWith('.claude-')) continue;
    const full = path.join(HOME, name);
    try {
      if (!fs.statSync(full).isDirectory()) continue;
    } catch {
      continue;
    }
    consider({ id: newId(), label: '', configDir: contract(full) }, name.replace(/^\.claude-/, ''));
  }
  if (!accounts.length) accounts.push({ id: newId(), label: 'Default', configDir: '' });
  return accounts;
}

function getAccounts() {
  let store = readStore();
  if (!store) {
    const accounts = detectAccounts();
    writeStore(accounts);
    store = { accounts };
  }
  return store.accounts;
}

const findAccount = (id) => getAccounts().find((a) => a.id === id);

// ---------- account details from Claude's own config ----------

const PLAN_NAMES = {
  claude_team: 'Team',
  claude_enterprise: 'Enterprise',
  claude_max: 'Max',
  claude_pro: 'Pro',
};

const planName = (t) =>
  PLAN_NAMES[t] || PLAN_NAMES[`claude_${t}`] || (t ? t.replace(/^claude_/, '').replace(/^\w/, (c) => c.toUpperCase()) : undefined);

function readConfig(acc) {
  try {
    return JSON.parse(fs.readFileSync(configFileOf(acc), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * Login details for an account. `claude auth login` does not always write `oauthAccount`
 * to .claude.json, so `claude auth status` answers are kept in `statusCache` as a fallback.
 */
function accountInfo(acc) {
  const o = readConfig(acc).oauthAccount;
  if (o && o.emailAddress) {
    return {
      signedIn: true,
      email: o.emailAddress,
      name: o.displayName || o.fullName,
      org: o.organizationName,
      role: o.organizationRole,
      accountUuid: o.accountUuid,
      plan: planName(o.organizationType || ''),
    };
  }
  const s = statusCache.get(acc.id);
  if (s && s.signedIn) return s;
  return { signedIn: false };
}

// ---------- `claude auth status`, the CLI's own answer about a folder's login ----------

/** id -> { signedIn, email, org, plan, checkedAt } */
const statusCache = new Map();

// ---------- finding the `claude` CLI and the Claude Code extension ----------

const CLAUDE_EXT_ID = 'anthropic.claude-code';
const IS_WIN = process.platform === 'win32';
const EXE_NAMES = IS_WIN ? ['claude.exe', 'claude.cmd'] : ['claude'];

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Where to run `claude` from: the path set in settings, then PATH and the usual install
 * folders, then the copy bundled inside the Claude Code VS Code extension.
 */
function findClaude() {
  const custom = (vscode.workspace.getConfiguration('claudeMultiAccount').get('claudePath') || '').trim();
  if (custom && isFile(expand(custom))) return { path: expand(custom), source: 'setting' };
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const extra = IS_WIN
    ? [path.join(HOME, '.local', 'bin'), path.join(process.env.APPDATA || '', 'npm')]
    : [path.join(HOME, '.local', 'bin'), path.join(HOME, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.npm-global', 'bin')];
  for (const dir of [...dirs, ...extra]) {
    for (const name of EXE_NAMES) {
      const p = path.join(dir, name);
      if (isFile(p)) return { path: p, source: 'cli' };
    }
  }
  const ext = vscode.extensions.getExtension(CLAUDE_EXT_ID);
  if (ext) {
    const p = path.join(ext.extensionPath, 'resources', 'native-binary', IS_WIN ? 'claude.exe' : 'claude');
    if (isFile(p)) return { path: p, source: 'extension' };
  }
  return undefined;
}

function claudeEnv(acc) {
  const env = { ...process.env };
  if (acc && acc.configDir) env[ENV_KEY] = expand(acc.configDir);
  else delete env[ENV_KEY];
  return env;
}

/** Runs `claude <args>` for one account. Resolves { code, stdout, stderr }, or undefined without a CLI. */
function runClaude(acc, args, bin = findClaude()) {
  if (!bin) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    execFile(
      bin.path,
      args,
      { env: claudeEnv(acc), timeout: 20000, shell: bin.path.endsWith('.cmd'), windowsHide: true },
      (error, stdout, stderr) => {
        if (error && error.code === 'ENOENT') return resolve(undefined);
        resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
      }
    );
  });
}

/** What the sidebar warns about. Checked at start-up, on focus and when extensions change. */
const deps = { checked: false, cli: '', cliSource: '', version: '', authOk: true, extension: true };
let depsCheckedAt = 0;

async function checkDeps(force) {
  if (!force && Date.now() - depsCheckedAt < 30000) return;
  depsCheckedAt = Date.now();
  const bin = findClaude();
  deps.extension = !!vscode.extensions.getExtension(CLAUDE_EXT_ID);
  deps.cli = bin ? bin.path : '';
  deps.cliSource = bin ? bin.source : '';
  deps.version = '';
  deps.authOk = true;
  if (bin) {
    const v = await runClaude(undefined, ['--version'], bin);
    deps.version = v && v.code === 0 ? v.stdout.trim().split(/\s+/)[0] : '';
    // `claude auth` arrived in newer releases; older ones can only sign in from their own prompt.
    const h = await runClaude(undefined, ['auth', '--help'], bin);
    deps.authOk = !!h && h.code === 0 && /login/.test(h.stdout + h.stderr);
  }
  deps.checked = true;
  refreshAll();
}

/** Stops an action that needs the CLI, with a message that says what to install. Returns true if missing. */
function cliMissing() {
  if (findClaude() && deps.authOk) return false;
  const installed = !!vscode.extensions.getExtension(CLAUDE_EXT_ID);
  const detail = !findClaude()
    ? installed
      ? 'The Claude Code extension is installed, but its claude command was not found. Set "Multi-Account: Claude Path" in Settings to the claude program.'
      : 'Signing in needs Claude Code. Install the Claude Code extension (it includes the claude command), or install the Claude Code CLI.'
    : `This version of Claude Code (${deps.version || 'unknown'}) cannot sign in from here. Update Claude Code, then try again.`;
  const actions = !findClaude() && !installed ? ['Install Claude Code'] : findClaude() ? [] : ['Open Settings'];
  vscode.window.showErrorMessage('Claude Code is needed to sign in', { modal: true, detail }, ...actions).then((pick) => {
    if (pick === 'Install Claude Code') installClaudeExtension();
    if (pick === 'Open Settings') vscode.commands.executeCommand('workbench.action.openSettings', 'claudeMultiAccount.claudePath');
  });
  return true;
}

function installClaudeExtension() {
  return vscode.commands.executeCommand('workbench.extensions.installExtension', CLAUDE_EXT_ID).then(
    () => checkDeps(true),
    () => vscode.commands.executeCommand('workbench.extensions.search', CLAUDE_EXT_ID)
  );
}

/** Asks the CLI whether this account's folder is signed in, and remembers the answer. */
async function probeStatus(acc) {
  const res = await runClaude(acc, ['auth', 'status', '--json']);
  let s;
  try {
    s = JSON.parse(res.stdout);
  } catch {
    return undefined; // CLI missing or unexpected output: keep what we know
  }
  const info = s.loggedIn && s.email
    ? { signedIn: true, email: s.email, org: s.orgName, plan: planName(s.subscriptionType || s.planTier || ''), checkedAt: Date.now() }
    : { signedIn: false, checkedAt: Date.now() };
  statusCache.set(acc.id, info);
  return info;
}

/** Checks accounts whose .claude.json has no login details, at most once a minute each. */
async function probeMissing() {
  const stale = getAccounts().filter((a) => {
    const o = readConfig(a).oauthAccount;
    const c = statusCache.get(a.id);
    return !(o && o.emailAddress) && !pending.has(a.id) && (!c || Date.now() - c.checkedAt > 60000);
  });
  if (!stale.length) return;
  await Promise.all(stale.map(probeStatus));
  refreshAll();
}

// ---------- usage, as cached by Claude Code itself ----------

const LIMIT_LABELS = {
  session: 'Current session',
  five_hour: 'Current session',
  weekly_all: 'Current week (all models)',
  seven_day: 'Current week (all models)',
  weekly_opus: 'Current week (Opus)',
  seven_day_opus: 'Current week (Opus)',
  weekly_sonnet: 'Current week (Sonnet)',
  seven_day_sonnet: 'Current week (Sonnet)',
};
const limitLabel = (kind, scope) =>
  LIMIT_LABELS[kind] ||
  (/^(weekly|seven_day)_/.test(kind)
    ? `Current week (${scope || kind.replace(/^(weekly|seven_day)_/, '').replace(/_/g, ' ')})`
    : (scope || kind).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));

/**
 * Claude Code saves the same numbers its /usage screen shows in .claude.json
 * (`cachedUsageUtilization`) each time it runs. This reads that copy; it never calls the network.
 */
function usageOf(acc, info) {
  const cache = readConfig(acc).cachedUsageUtilization;
  if (!cache || !cache.utilization) return undefined;
  if (info.accountUuid && cache.accountUuid && cache.accountUuid !== info.accountUuid) return undefined;
  const u = cache.utilization;
  let limits = [];
  if (Array.isArray(u.limits) && u.limits.length) {
    limits = u.limits.map((l) => ({
      label: limitLabel(l.kind, l.scope),
      percent: l.percent_precise ?? l.percent,
      resetsAt: l.resets_at,
      severity: l.severity,
    }));
  } else {
    for (const key of ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet']) {
      if (u[key] && typeof u[key].utilization === 'number') {
        limits.push({ label: limitLabel(key), percent: u[key].utilization_precise ?? u[key].utilization, resetsAt: u[key].resets_at });
      }
    }
  }
  let spend;
  const s = u.spend;
  if (s && s.enabled && s.used) {
    const money = (m) => (m ? m.amount_minor / 10 ** (m.exponent || 0) : undefined);
    spend = { used: money(s.used), limit: money(s.limit), currency: s.used.currency, percent: s.percent };
  }
  return { fetchedAt: cache.fetchedAtMs, limits, spend };
}

/**
 * Reads every account once and works out which ones repeat an email that an
 * earlier account already uses. The active account always counts as the original.
 */
function snapshot() {
  const accounts = getAccounts();
  const active = activeAccount(accounts);
  const infos = new Map(accounts.map((a) => [a.id, accountInfo(a)]));
  const owners = new Map();
  const duplicateOf = new Map();
  for (const a of active ? [active, ...accounts.filter((x) => x !== active)] : accounts) {
    const info = infos.get(a.id);
    if (!info.signedIn) continue;
    const key = emailKey(info.email);
    if (owners.has(key)) duplicateOf.set(a.id, owners.get(key));
    else owners.set(key, a);
  }
  return { accounts, active, infos, duplicateOf };
}

/** The account (other than `exceptId`) that is already signed in with `email`, if any. */
function accountWithEmail(email, exceptId) {
  const key = emailKey(email);
  if (!key) return undefined;
  return getAccounts().find((a) => {
    if (a.id === exceptId) return false;
    const info = accountInfo(a);
    return info.signedIn && emailKey(info.email) === key;
  });
}

// ---------- active account (stored in the Claude Code extension's settings) ----------

function claudeEnvInspect() {
  return vscode.workspace.getConfiguration('claudeCode').inspect('environmentVariables') || {};
}

function isPinned() {
  return !!vscode.workspace.workspaceFolders && claudeEnvInspect().workspaceValue !== undefined;
}

function activeDir() {
  const i = claudeEnvInspect();
  const env = (isPinned() ? i.workspaceValue : i.globalValue) || [];
  const v = env.find((e) => e && e.name === ENV_KEY);
  return v ? v.value : '';
}

function activeAccount(accounts = getAccounts()) {
  const dir = activeDir();
  return accounts.find((a) => (dir ? a.configDir && sameDir(a.configDir, dir) : !a.configDir));
}

async function writeActive(acc, target) {
  const i = claudeEnvInspect();
  const base = target === vscode.ConfigurationTarget.Workspace ? i.workspaceValue ?? i.globalValue : i.globalValue;
  const env = (base || []).filter((e) => e && e.name !== ENV_KEY);
  if (acc.configDir) env.push({ name: ENV_KEY, value: expand(acc.configDir) });
  await vscode.workspace.getConfiguration('claudeCode').update('environmentVariables', env, target);
}

async function maybeReload(message) {
  const mode = vscode.workspace.getConfiguration('claudeMultiAccount').get('reloadAfterSwitch');
  if (mode !== 'ask' && mode !== 'never') {
    // Default: reloading is part of switching, so Claude Code starts again with the new account.
    vscode.window.setStatusBarMessage(`$(sync~spin) ${message} Reloading…`);
    return vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
  if (mode === 'never') return vscode.window.showInformationMessage(message);
  const pick = await vscode.window.showInformationMessage(message + ' Reload to apply.', 'Reload Now');
  if (pick === 'Reload Now') vscode.commands.executeCommand('workbench.action.reloadWindow');
}

async function useAccount(acc) {
  if (!acc) return;
  const { duplicateOf } = snapshot();
  const original = duplicateOf.get(acc.id);
  if (original) {
    return vscode.window.showErrorMessage(
      `"${acc.label}" is signed in with the same email as "${original.label}". Use "${original.label}", or sign "${acc.label}" out first.`
    );
  }
  if (acc.configDir) fs.mkdirSync(expand(acc.configDir), { recursive: true });
  const pinned = isPinned();
  await writeActive(acc, pinned ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
  const info = accountInfo(acc);
  const scope = pinned ? ' for this project' : '';
  await maybeReload(
    info.signedIn
      ? `Claude switched to ${acc.label}${scope} (${info.email}).`
      : `Claude switched to ${acc.label}${scope}. It is not signed in yet: sign in from the Claude Accounts sidebar.`
  );
}

// ---------- sign in / sign out, run by the extension (no terminal) ----------

/**
 * id -> { kind: 'login' | 'logout', child, output, url, codeSent, error, cancelled, timer }
 * `claude auth login` runs as a child process. It opens the browser itself and prints the same
 * link plus a "Paste code here" prompt; the sidebar shows both and writes the code to its stdin.
 */
const pending = new Map();

const ANSI_RE = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g;
const stripAnsi = (t) => String(t).replace(ANSI_RE, '').replace(/\r/g, '');

function stopPending(id) {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  clearTimeout(p.timer);
  clearTimeout(p.codeTimer);
  if (p.child && p.child.exitCode === null) p.child.kill();
}

/** id -> { kind: 'error' | 'info', text } shown under the account in the sidebar until the next action. */
const notices = new Map();

function setNotice(id, kind, text) {
  if (text) notices.set(id, { kind, text });
  else notices.delete(id);
}

const safeUrl = (u) => {
  try {
    return new URL(u).protocol === 'https:';
  } catch {
    return false;
  }
};

/** The last line of CLI output worth showing as an error. */
function lastMessage(output) {
  const lines = stripAnsi(output)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^https?:\/\//.test(l) && !/paste code here/i.test(l) && !/opening browser|didn't open, visit/i.test(l));
  return lines.length ? lines[lines.length - 1].slice(0, 300) : '';
}

function startLogin(acc, opts = {}) {
  if (cliMissing()) {
    discardIfNew(acc);
    return;
  }
  const bin = findClaude();
  if (acc.configDir) fs.mkdirSync(expand(acc.configDir), { recursive: true });
  stopPending(acc.id);
  setNotice(acc.id);
  const args = ['auth', 'login'];
  if (opts.method === 'console') args.push('--console');
  if (opts.method === 'sso') args.push('--sso');
  if (opts.email) args.push('--email', opts.email);

  let child;
  try {
    child = spawn(bin.path, args, { env: claudeEnv(acc), shell: bin.path.endsWith('.cmd'), windowsHide: true });
  } catch (e) {
    return finishLogin(acc.id, -1, e.message);
  }
  const p = { kind: 'login', child, output: '', url: '', codeSent: false, error: '', cancelled: false };
  p.timer = setTimeout(() => {
    p.cancelled = true;
    stopPending(acc.id);
    if (discardIfNew(findAccount(acc.id))) {
      vscode.window.showWarningMessage('Sign-in timed out after 15 minutes, so no account was added.');
      return;
    }
    setNotice(acc.id, 'error', 'Sign-in timed out. Try again.');
    refreshAll();
  }, LOGIN_TIMEOUT_MS);
  pending.set(acc.id, p);

  const onData = (chunk) => {
    const text = stripAnsi(chunk);
    p.output = (p.output + text).slice(-16000);
    const urls = p.output.match(/https:\/\/[^\s"'<>]+/g);
    const url = urls && urls[urls.length - 1];
    let changed = false;
    if (url && url !== p.url && safeUrl(url)) {
      p.url = url;
      changed = true;
    }
    // After a code is pasted, anything that reads like an error is shown under the code box.
    if (p.codeSent && /invalid|error|fail|expired|try again/i.test(text)) {
      p.error = lastMessage(text) || 'That code did not work. Copy it again from the browser.';
      p.codeSent = false;
      changed = true;
    }
    if (changed) refreshAll();
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.stdin.on('error', () => {});
  child.on('error', (e) => finishLogin(acc.id, -1, e.message));
  child.on('exit', (code) => finishLogin(acc.id, code));
  refreshAll();
}

async function finishLogin(id, code, errorText) {
  const p = pending.get(id);
  if (!p || p.kind !== 'login' || p.finishing) return;
  p.finishing = true;
  if (p.cancelled) return;
  const acc = findAccount(id);
  stopPending(id);
  if (!acc) return refreshAll();
  statusCache.delete(id);
  await probeStatus(acc);
  const info = accountInfo(acc);
  if (code === 0 && info.signedIn) return onSignedIn(acc, info);

  const reason = errorText || lastMessage(p.output) || 'The sign-in was not completed.';
  if (discardIfNew(acc)) {
    vscode.window.showWarningMessage(`No account was added. ${reason}`);
    return;
  }
  setNotice(id, 'error', `Sign-in did not finish. ${reason}`);
  refreshAll();
}

function submitCode(acc, code) {
  const p = pending.get(acc.id);
  const c = (code || '').trim();
  if (!p || p.kind !== 'login' || !p.child || p.child.exitCode !== null) return 'This sign-in has ended. Start it again.';
  if (!c || c.length > 1000 || /\s/.test(c)) return 'Paste the code exactly as the browser shows it';
  p.child.stdin.write(c + '\n');
  p.codeSent = true;
  p.error = '';
  // The CLI says nothing about a code it cannot read (for example a partly copied one): don't wait forever.
  clearTimeout(p.codeTimer);
  p.codeTimer = setTimeout(() => {
    if (pending.get(acc.id) !== p || !p.codeSent) return;
    p.codeSent = false;
    p.error = 'The code was not accepted. Copy the whole code from the browser and paste it again.';
    refreshAll();
  }, 10000);
  refreshAll();
  return undefined;
}

async function onSignedIn(acc, info) {
  const other = accountWithEmail(info.email, acc.id);
  if (other) {
    // The same Claude account may be connected only once: undo this sign-in.
    await runClaude(acc, ['auth', 'logout']);
    statusCache.set(acc.id, { signedIn: false, checkedAt: Date.now() });
    const isNew = discardIfNew(findAccount(acc.id));
    if (!isNew) {
      setNotice(acc.id, 'error', `${info.email} is already connected as "${other.label}". This sign-in was undone. Sign in with a different Claude account.`);
      refreshAll();
    }
    vscode.window.showErrorMessage(`This Claude account is already added`, {
      modal: true,
      detail: isNew
        ? `${info.email} is already connected as "${other.label}". Each Claude account can be added only once, so nothing was added.\n\nTo add another account, sign in with a different email.`
        : `${info.email} is already connected as "${other.label}". Each Claude account can be added only once, so "${acc.label}" was signed out again.\n\nSign in to "${acc.label}" with a different Claude account, or use "${other.label}".`,
    });
    return;
  }
  acc = settleNewAccount(acc, info);
  setNotice(acc.id, 'info', `Signed in as ${info.email}.`);
  refreshAll();
  const active = activeAccount();
  if (active && active.id === acc.id) {
    return maybeReload(`Signed in to "${acc.label}" as ${info.email}.`);
  }
  const pick = await vscode.window.showInformationMessage(
    `Signed in to "${acc.label}" as ${info.email}.`,
    'Switch to It'
  );
  if (pick) await useAccount(findAccount(acc.id));
}

function signIn(acc, opts = {}) {
  const email = (opts.email || '').trim();
  if (email) {
    if (!EMAIL_RE.test(email)) return 'Enter a valid email address';
    const other = accountWithEmail(email, acc.id);
    if (other) return `Already connected as "${other.label}"`;
  }
  const method = ['claudeai', 'console', 'sso'].includes(opts.method) ? opts.method : 'claudeai';
  startLogin(acc, { email, method });
  return undefined;
}

async function signOut(acc) {
  const info = accountInfo(acc);
  const ok = await vscode.window.showWarningMessage(
    `Sign out of "${acc.label}"?`,
    {
      modal: true,
      detail: `${info.email || 'This account'} will be signed out of Claude Code in ${contract(folderOf(acc))}. Its settings and history are kept.`,
    },
    'Sign Out'
  );
  if (ok !== 'Sign Out') return;
  if (cliMissing()) return;
  stopPending(acc.id);
  setNotice(acc.id);
  pending.set(acc.id, { kind: 'logout' });
  refreshAll();
  const res = await runClaude(acc, ['auth', 'logout']);
  pending.delete(acc.id);
  statusCache.delete(acc.id);
  const after = await probeStatus(acc);
  if (after && !after.signedIn) setNotice(acc.id, 'info', 'Signed out.');
  else setNotice(acc.id, 'error', `Sign-out did not finish. ${res ? lastMessage(res.stdout + res.stderr) : ''}`.trim());
  refreshAll();
}

function cancelPending(acc) {
  const p = pending.get(acc.id);
  if (!p || p.kind !== 'login') return;
  p.cancelled = true;
  stopPending(acc.id);
  setNotice(acc.id);
  if (!discardIfNew(findAccount(acc.id))) refreshAll();
}

/**
 * An account added in this session that never got signed in is taken off the list again,
 * and the empty folder made for it is deleted. Returns true when it did that.
 */
function discardIfNew(acc) {
  if (!acc || !acc.createdFolder || accountInfo(acc).signedIn) return false;
  stopPending(acc.id);
  setNotice(acc.id);
  statusCache.delete(acc.id);
  writeStore(getAccounts().filter((a) => a.id !== acc.id));
  try {
    fs.rmSync(expand(acc.configDir), { recursive: true, force: true });
  } catch {
    /* leaving an empty folder behind is harmless */
  }
  refreshAll();
  return true;
}

/** Once signed in, the account is kept for good: drop the "new" markers and name it if needed. */
function settleNewAccount(acc, info) {
  if (!acc.auto && !acc.createdFolder) return acc;
  const label = acc.auto ? autoLabel(acc, info) : acc.label;
  let settled = acc;
  writeStore(
    getAccounts().map((a) => {
      if (a.id !== acc.id) return a;
      const { auto, createdFolder, ...rest } = a;
      settled = { ...rest, label };
      return settled;
    })
  );
  return settled;
}

// ---------- account management ----------

/** "Add account": a new folder and a browser sign-in straight away; the name comes from the login. */
function quickAdd() {
  if (getAccounts().some((a) => a.createdFolder && pending.has(a.id))) {
    return vscode.window.showInformationMessage('Finish the sign-in that is already open in your browser first.');
  }
  if (cliMissing()) return;
  const { error, acc } = createAccount({});
  if (error) return vscode.window.showErrorMessage(error.message);
  startLogin(acc, { method: 'claudeai' });
}

function validateLabel(label, exceptId) {
  const v = (label || '').trim();
  if (!v) return 'Enter a name';
  if (v.length > 40) return 'Use 40 characters or fewer';
  if (getAccounts().some((a) => a.id !== exceptId && sameLabel(a.label, v))) return 'That name is already used';
  return undefined;
}

/** Returns { error: {field, message} } or { acc }. */
/** A folder name nobody uses yet: ~/.claude-account-2, ~/.claude-account-3, … */
function freeFolder() {
  const accounts = getAccounts();
  for (let n = 2; ; n++) {
    const dir = `~/.claude-account-${n}`;
    if (!fs.existsSync(expand(dir)) && !accounts.some((a) => a.configDir && sameDir(a.configDir, dir))) return dir;
  }
}

/** A name for an account added without one, from its login: "Amal", "Amal (Skizzle HR)", "amal 2", … */
function autoLabel(acc, info) {
  const o = readConfig(acc).oauthAccount || {};
  let base = (o.displayName || o.fullName || '').trim() || (info.email || '').split('@')[0] || 'Account';
  const org = info.org && !isPersonalOrg(info) ? info.org : '';
  if (org && getAccounts().some((a) => a.id !== acc.id && sameLabel(a.label, base))) base = `${base} (${org})`;
  let label = base.slice(0, 40);
  for (let n = 2; validateLabel(label, acc.id); n++) label = `${base.slice(0, 36)} ${n}`;
  return label;
}

/** Personal plans get an organization named after the email ("x@y.com's Organization"): not worth showing. */
const isPersonalOrg = (info) => !info.org || (info.email && info.org.toLowerCase().includes(info.email.toLowerCase()));

/** Returns { error: {field, message} } or { acc }. Name and folder are optional. */
function createAccount({ label, dir, email }) {
  const auto = !(label || '').trim();
  if (!auto) {
    const labelError = validateLabel(label);
    if (labelError) return { error: { field: 'label', message: labelError } };
  }
  const d = (dir || '').trim() || freeFolder();
  const accounts = getAccounts();
  const isDefaultDir = sameDir(d, path.join(HOME, '.claude'));
  if (isDefaultDir || accounts.some((a) => a.configDir && sameDir(a.configDir, d))) {
    return { error: { field: 'dir', message: 'Another account already uses this folder' } };
  }
  const e = (email || '').trim();
  if (e) {
    if (!EMAIL_RE.test(e)) return { error: { field: 'email', message: 'Enter a valid email address' } };
    const other = accountWithEmail(e);
    if (other) return { error: { field: 'email', message: `Already connected as "${other.label}"` } };
  }
  const acc = { id: newId(), label: auto ? 'New account' : label.trim(), configDir: contract(norm(d)) };
  if (auto) acc.auto = true;
  // An existing folder may already hold a login: it must not repeat another account.
  const existing = accountInfo(acc);
  if (existing.signedIn) {
    const other = accountWithEmail(existing.email);
    if (other) {
      return {
        error: { field: 'dir', message: `This folder is signed in as ${existing.email}, already connected as "${other.label}"` },
      };
    }
  }
  if (!fs.existsSync(expand(acc.configDir))) acc.createdFolder = true;
  fs.mkdirSync(expand(acc.configDir), { recursive: true });
  writeStore([...accounts, acc]);
  return { acc };
}

function renameAccount(acc, label) {
  const error = validateLabel(label, acc.id);
  if (error) return error;
  writeStore(getAccounts().map((a) => (a.id === acc.id ? { ...a, label: label.trim() } : a)));
  refreshAll();
  return undefined;
}

/**
 * Removes the account from the list and moves its folder to the Trash after signing it out
 * (which also deletes its saved login from the system keychain). The default ~/.claude folder,
 * and a folder another account still uses, are never deleted.
 */
async function removeAccount(acc) {
  const folder = folderOf(acc);
  const shared = getAccounts().some((a) => a.id !== acc.id && sameDir(folderOf(a), folder));
  const deletable = !!acc.configDir && !shared && !sameDir(folder, HOME) && !sameDir(folder, path.join(HOME, '.claude'));
  const info = accountInfo(acc);
  const DELETE = 'Remove and Delete Folder';
  const KEEP = 'Remove, Keep Folder';

  let choice;
  if (deletable) {
    choice = await vscode.window.showWarningMessage(
      `Remove "${acc.label}" and delete its folder?`,
      {
        modal: true,
        detail:
          `${info.signedIn ? `${info.email} is signed out, and ` : ''}${contract(folder)} is moved to the Trash, with this account's settings, chat history and projects.\n\n` +
          `Choose "${KEEP}" to only take it off the list.`,
      },
      DELETE,
      KEEP
    );
  } else {
    choice = await vscode.window.showWarningMessage(
      `Remove "${acc.label}" from the list?`,
      {
        modal: true,
        detail: acc.configDir
          ? `Its folder (${contract(folder)}) is kept because another account uses it.`
          : `This is Claude Code's default folder (${contract(folder)}), so it is kept, together with its login.`,
      },
      'Remove'
    );
  }
  if (!choice) return;

  stopPending(acc.id);
  setNotice(acc.id);
  writeStore(getAccounts().filter((a) => a.id !== acc.id));
  refreshAll();

  if (choice !== DELETE) {
    statusCache.delete(acc.id);
    return;
  }
  try {
    if (info.signedIn) await runClaude(acc, ['auth', 'logout']);
    await vscode.workspace.fs.delete(vscode.Uri.file(folder), { recursive: true, useTrash: true });
    statusCache.delete(acc.id);
    vscode.window.showInformationMessage(`Removed "${acc.label}" and moved ${contract(folder)} to the Trash.`);
  } catch (e) {
    vscode.window.showErrorMessage(
      `Removed "${acc.label}" from the list, but its folder ${contract(folder)} could not be deleted: ${e.message || e}`
    );
  }
}

async function pinProject() {
  const acc = activeAccount();
  if (!acc) return vscode.window.showWarningMessage('The current account is not in your list, so it cannot be pinned.');
  await writeActive(acc, vscode.ConfigurationTarget.Workspace);
  vscode.window.showInformationMessage(`This project now always uses "${acc.label}".`);
}

async function unpinProject() {
  await vscode.workspace
    .getConfiguration('claudeCode')
    .update('environmentVariables', undefined, vscode.ConfigurationTarget.Workspace);
  const acc = activeAccount();
  await maybeReload(`This project is no longer pinned and follows your default account${acc ? ` (${acc.label})` : ''}.`);
}

// ---------- sidebar (webview) ----------

class AccountsViewProvider {
  constructor(extensionUri, script = 'sidebar.js', title = 'Claude Accounts') {
    this.extensionUri = extensionUri;
    this.script = script;
    this.title = title;
    this.view = undefined;
  }

  resolveWebviewView(view) {
    this.view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = this.html(view.webview, media);
    view.webview.onDidReceiveMessage((m) => this.onMessage(m));
    view.onDidChangeVisibility(() => view.visible && this.post());
    view.onDidDispose(() => (this.view = undefined));
  }

  state() {
    const { accounts, active, infos, duplicateOf } = snapshot();
    return {
      type: 'state',
      pinned: isPinned(),
      hasWorkspace: !!vscode.workspace.workspaceFolders,
      deps: { ...deps, cli: !!deps.cli },
      accounts: accounts.map((a) => {
        const info = infos.get(a.id);
        const dup = duplicateOf.get(a.id);
        const p = pending.get(a.id);
        return {
          id: a.id,
          label: a.label,
          folder: contract(folderOf(a)),
          active: a === active,
          signedIn: info.signedIn,
          email: info.email || '',
          name: info.name || '',
          org: isPersonalOrg(info) ? '' : info.org,
          plan: info.plan || '',
          isNew: !!(a.auto || a.createdFolder),
          duplicateOf: dup ? dup.label : '',
          pending: p ? p.kind : '',
          loginUrl: p && p.url ? p.url : '',
          codeSent: !!(p && p.codeSent),
          loginError: (p && p.error) || '',
          notice: notices.get(a.id) || null,
        };
      }),
    };
  }

  post(message = this.state()) {
    if (this.view) this.view.webview.postMessage(message);
  }

  async onMessage(m) {
    const acc = m.id ? findAccount(m.id) : undefined;
    const formError = (form, field, message) => this.post({ type: 'formError', form, field, message });
    switch (m.type) {
      case 'ready':
        return this.post();
      case 'use':
        return acc && useAccount(acc);
      case 'rename': {
        if (!acc) return;
        const error = renameAccount(acc, m.label);
        return error ? formError(`rename:${acc.id}`, 'label', error) : this.post({ type: 'formDone', form: `rename:${acc.id}` });
      }
      case 'remove':
        return acc && removeAccount(acc);
      case 'reveal':
        return acc && vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(folderOf(acc)));
      case 'signIn': {
        if (!acc) return;
        const error = signIn(acc, m);
        return error ? formError(`signin:${acc.id}`, 'email', error) : this.post({ type: 'formDone', form: `signin:${acc.id}` });
      }
      case 'signOut':
        return acc && signOut(acc);
      case 'cancel':
        return acc && cancelPending(acc);
      case 'dismiss':
        setNotice(m.id);
        return this.post();
      case 'openUrl': {
        const p = acc && pending.get(acc.id);
        return p && p.url && vscode.env.openExternal(vscode.Uri.parse(p.url, true));
      }
      case 'copyUrl': {
        const p = acc && pending.get(acc.id);
        if (!p || !p.url) return;
        await vscode.env.clipboard.writeText(p.url);
        return this.post({ type: 'copied', id: acc.id });
      }
      case 'submitCode': {
        if (!acc) return;
        const error = submitCode(acc, m.code);
        return error ? formError(`code:${acc.id}`, 'code', error) : this.post({ type: 'formDone', form: `code:${acc.id}` });
      }
      case 'installClaude':
        return installClaudeExtension();
      case 'openClaudePathSetting':
        return vscode.commands.executeCommand('workbench.action.openSettings', 'claudeMultiAccount.claudePath');
      case 'recheck':
        return checkDeps(true);
      case 'quickAdd':
        return quickAdd();
      case 'add': {
        if (m.signIn && cliMissing()) return;
        const { error, acc: created } = createAccount(m);
        if (error) return formError('add', error.field, error.message);
        this.post({ type: 'formDone', form: 'add' });
        const info = accountInfo(created);
        if (info.signedIn) {
          const settled = settleNewAccount(created, info);
          vscode.window.showInformationMessage(`Added "${settled.label}". Its folder is already signed in as ${info.email}.`);
          refreshAll();
        } else if (m.signIn) startLogin(created, { email: (m.email || '').trim(), method: m.method });
        else refreshAll();
        return;
      }
      case 'pin':
        return pinProject();
      case 'unpin':
        return unpinProject();
    }
  }

  html(webview, media) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const uri = (...p) => webview.asWebviewUri(vscode.Uri.joinPath(media, ...p));
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; font-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('codicons', 'codicon.css')}">
<link rel="stylesheet" href="${uri('sidebar.css')}">
<title>${this.title}</title>
</head>
<body>
<main id="app" aria-live="polite"></main>
<script nonce="${nonce}" src="${uri(this.script)}"></script>
</body>
</html>`;
  }
}

/** "Usage" view: each signed-in account's limits, as Claude Code last saved them. */
class UsageViewProvider extends AccountsViewProvider {
  constructor(extensionUri) {
    super(extensionUri, 'usage.js', 'Claude Usage');
  }

  resolveWebviewView(view) {
    super.resolveWebviewView(view);
    // Reset times and "updated … ago" drift, and Claude Code rewrites its cache while you work.
    const timer = setInterval(() => view.visible && this.post(), 60000);
    view.onDidDispose(() => clearInterval(timer));
  }

  state() {
    const { active, infos } = snapshot();
    if (!active) return { type: 'state', account: null };
    const info = infos.get(active.id);
    return {
      type: 'state',
      pinned: isPinned(),
      account: {
        id: active.id,
        label: active.label,
        signedIn: info.signedIn,
        email: info.email || '',
        plan: info.plan || '',
        usage: info.signedIn ? usageOf(active, info) || null : null,
      },
    };
  }

  onMessage(m) {
    if (m.type === 'ready') return this.post();
    if (m.type === 'refresh') return refreshAll();
    if (m.type === 'use') {
      const acc = findAccount(m.id);
      return acc && useAccount(acc);
    }
  }
}

// ---------- quick pick ----------

const pickAccount = async (placeHolder) => {
  const { accounts, active, infos, duplicateOf } = snapshot();
  const pick = await vscode.window.showQuickPick(
    accounts.map((a) => {
      const info = infos.get(a.id);
      const dup = duplicateOf.get(a.id);
      return {
        label: `${a === active ? '$(pass-filled)' : dup ? '$(error)' : '$(account)'} ${a.label}`,
        description: [a === active ? 'active' : '', info.plan, dup ? `same email as ${dup.label}` : '']
          .filter(Boolean)
          .join(' · '),
        detail: info.signedIn ? info.email : 'not signed in',
        acc: a,
      };
    }),
    { placeHolder }
  );
  return pick && pick.acc;
};

function tooltipFor(acc, info) {
  const md = new vscode.MarkdownString(undefined, true);
  md.appendMarkdown(`**${acc.label}**\n\n`);
  if (info.signedIn) {
    md.appendMarkdown(`$(mail) ${info.email}\n\n`);
    if (info.org) md.appendMarkdown(`$(organization) ${info.org}\n\n`);
    if (info.plan) md.appendMarkdown(`$(star-empty) ${info.plan}\n\n`);
  } else md.appendMarkdown(`$(warning) Not signed in\n\n`);
  md.appendMarkdown(`$(folder) \`${contract(folderOf(acc))}\``);
  return md;
}

// ---------- activation ----------

let refreshAll = () => {};

function activate(context) {
  const provider = new AccountsViewProvider(context.extensionUri);
  const usageProvider = new UsageViewProvider(context.extensionUri);
  const bar = vscode.window.createStatusBarItem('claudeMultiAccount.status', vscode.StatusBarAlignment.Left, 100);
  bar.name = 'Claude Account';
  bar.command = 'claudeMultiAccount.switch';
  const terminalEnv = context.environmentVariableCollection;

  refreshAll = () => {
    const { active: acc, duplicateOf } = snapshot();
    const pinned = isPinned();
    const info = acc ? accountInfo(acc) : { signedIn: false };
    const flags = `${pinned ? ' $(pin)' : ''}${acc && !info.signedIn ? ' $(warning)' : ''}${acc && duplicateOf.has(acc.id) ? ' $(error)' : ''}`;
    bar.text = `${STATUS_ICON} ${acc ? acc.label : 'Unknown account'}${flags}`;
    bar.tooltip = acc ? tooltipFor(acc, info) : `CLAUDE_CONFIG_DIR is set to ${activeDir()}, which is not in your account list.`;
    const usage = acc && info.signedIn ? usageOf(acc, info) : undefined;
    if (usage && usage.limits.length) {
      bar.tooltip.appendMarkdown('\n\n---\n\n' + usage.limits.map((l) => `$(pulse) ${l.label}: **${Math.round(l.percent)}%** used`).join('\n\n'));
    }
    if (acc) bar.tooltip.appendMarkdown(`\n\n---\n\nClick to switch account${pinned ? ' (pinned to this project)' : ''}`);
    bar.show();

    const followTerminal = vscode.workspace.getConfiguration('claudeMultiAccount').get('terminalFollowsAccount');
    const dir = activeDir();
    if (followTerminal && dir) terminalEnv.replace(ENV_KEY, expand(dir));
    else terminalEnv.delete(ENV_KEY);
    terminalEnv.description = `Claude account: ${acc ? acc.label : 'unknown'}`;

    vscode.commands.executeCommand('setContext', 'claudeMultiAccount.pinned', pinned);
    provider.post();
    usageProvider.post();
  };

  let storeWatcher;
  try {
    storeWatcher = fs.watch(path.dirname(STORE_FILE), (_e, file) => {
      if (file === path.basename(STORE_FILE)) refreshAll();
    });
  } catch {
    /* watching is a convenience only */
  }

  context.subscriptions.push(
    bar,
    { dispose: () => storeWatcher && storeWatcher.close() },
    { dispose: () => [...pending.keys()].forEach(stopPending) },
    vscode.window.registerWebviewViewProvider('claudeMultiAccount.accounts', provider),
    vscode.window.registerWebviewViewProvider('claudeMultiAccount.usage', usageProvider),
    vscode.commands.registerCommand('claudeMultiAccount.switch', async () => {
      const reloads = vscode.workspace.getConfiguration('claudeMultiAccount').get('reloadAfterSwitch') === 'always';
      const base = isPinned() ? 'Switch Claude account for this project' : 'Switch Claude account';
      const acc = await pickAccount(reloads ? `${base} (the window reloads)` : base);
      if (acc && acc !== activeAccount()) await useAccount(acc);
    }),
    vscode.commands.registerCommand('claudeMultiAccount.add', async () => {
      await vscode.commands.executeCommand('claudeMultiAccount.accounts.focus');
      quickAdd();
    }),
    vscode.commands.registerCommand('claudeMultiAccount.pin', pinProject),
    vscode.commands.registerCommand('claudeMultiAccount.unpin', unpinProject),
    vscode.commands.registerCommand('claudeMultiAccount.refresh', () => refreshAll()),
    vscode.commands.registerCommand('claudeMultiAccount.openConfig', () => {
      getAccounts();
      vscode.window.showTextDocument(vscode.Uri.file(STORE_FILE));
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeCode.environmentVariables') || e.affectsConfiguration('claudeMultiAccount')) refreshAll();
    }),
    vscode.window.onDidChangeWindowState((s) => {
      if (!s.focused) return;
      refreshAll();
      probeMissing();
      checkDeps();
    }),
    vscode.extensions.onDidChange(() => checkDeps(true))
  );

  refreshAll();
  probeMissing();
  checkDeps(true);
}

function deactivate() {}

module.exports = { activate, deactivate };
