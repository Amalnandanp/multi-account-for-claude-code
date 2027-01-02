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
const history = require('./history');
const usageStats = require('./usage-stats');
const { projectName } = require('./project-name');
const { readOwners, belongs, entryOf, DESKTOP_ENTRY } = require('./desktop-chats');
const look = require('./look');
const { Dashboard, serializer: dashboardSerializer, VIEW_TYPE: DASHBOARD_VIEW } = require('./dashboard');
const { createSkillsSection } = require('./skills-section');
const { createConnectorsSection } = require('./connectors-section');
const { pluginIcons, accountPlugins, createWatcher, pluginTargets } = require('./skills');
const { createPluginsSection } = require('./plugins-section');
const { createClaudeSettingsSection } = require('./claude-settings-section');
const { createRulesSection } = require('./rules-section');
const { createModelGuide } = require('./model-guide');
const { createPanelMode } = require('./panel-mode');
const { createPlugins } = require('./plugins');
const { createStore: createSkillStore } = require('./skill-store');
const { WEB_KEY } = require('./discover');
const { dataUri } = require('./skill-icons');
const { createClaudeName, removeFrom: removeClaudeName } = require('./claude-name');
const { removeOldLine, cleanName, statusArgs, NAME_VAR } = require('./terminal-line');

const ENV_KEY = 'CLAUDE_CONFIG_DIR';
const HOME = os.homedir();
const STORE_FILE = path.join(HOME, '.claude-multi-account.json');
const LOGIN_TIMEOUT_MS = 15 * 60 * 1000;
const STATUS_ICON = '$(account-switcher-accounts)';

// ---------- paths ----------

const expand = (p) => {
  if (!p) return '';
  if (p === '~') return HOME;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(HOME, p.slice(2));
  return p;
};
const contract = (p) => {
  if (!p) return '';
  if (p === HOME) return '~';
  return p.startsWith(HOME + path.sep) ? '~' + p.slice(HOME.length) : p;
};
const norm = (p) => (p ? path.resolve(expand(p)).replace(/[\\/]+$/, '') || path.sep : '');
// macOS and Windows file systems ignore case by default, so folders are compared that way there.
const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';
const dirKey = (p) => (CASE_INSENSITIVE ? norm(p).toLowerCase() : norm(p));
const sameDir = (a, b) => dirKey(a) === dirKey(b);
/** True when `child` is strictly inside `parent`. */
const isInside = (child, parent) => dirKey(child).startsWith(dirKey(parent) + path.sep);
const configFileOf = (acc) =>
  acc.configDir ? path.join(expand(acc.configDir), '.claude.json') : path.join(HOME, '.claude.json');
const folderOf = (acc) => (acc.configDir ? expand(acc.configDir) : path.join(HOME, '.claude'));
const emailKey = (e) => (e || '').trim().toLowerCase();
const sameLabel = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Strict on purpose: the address is passed to a shell command line.
const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

// ---------- account store (shared by all VS Code profiles) ----------

/** The details saved for an account (see accountInfo), or undefined when they are missing or malformed. */
function cleanProfile(p) {
  if (!p || typeof p !== 'object' || typeof p.email !== 'string' || !p.email || typeof p.accountUuid !== 'string' || !p.accountUuid) return undefined;
  const out = {};
  for (const k of PROFILE_KEYS) if (typeof p[k] === 'string' && p[k]) out[k] = p[k].slice(0, 200);
  return out;
}

/** Keeps only well-formed entries, so a hand-edited file cannot break the extension. */
function sanitizeAccounts(list) {
  const seen = new Set();
  const out = [];
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !a.id || seen.has(a.id)) continue;
    seen.add(a.id);
    const acc = {
      id: a.id.slice(0, 64),
      label: (typeof a.label === 'string' && a.label.trim() ? a.label : 'Account').slice(0, 80),
      configDir: typeof a.configDir === 'string' ? a.configDir : '',
    };
    if (a.auto === true) acc.auto = true;
    if (a.createdFolder === true) acc.createdFolder = true;
    const profile = cleanProfile(a.profile);
    if (profile) acc.profile = profile;
    out.push(acc);
  }
  return out;
}

let storeCache; // { key, accounts }: re-read only when the file changes

/** { state: 'ok', accounts } | { state: 'missing' } | { state: 'invalid', error } */
function readStore() {
  let stat;
  try {
    stat = fs.statSync(STORE_FILE);
  } catch {
    return { state: 'missing' };
  }
  const key = `${stat.mtimeMs}:${stat.size}`;
  if (storeCache && storeCache.key === key) return { state: 'ok', accounts: storeCache.accounts };
  try {
    const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (!data || !Array.isArray(data.accounts)) throw new Error('no "accounts" list');
    storeCache = { key, accounts: sanitizeAccounts(data.accounts) };
    return { state: 'ok', accounts: storeCache.accounts };
  } catch (error) {
    return { state: 'invalid', error };
  }
}

/** Writes through a temporary file and a rename, so other windows never read half a file. */
function writeStore(accounts) {
  const data = JSON.stringify({ version: 1, accounts }, null, 2) + '\n';
  const tmp = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, STORE_FILE);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* nothing to clean up */
    }
    fs.writeFileSync(STORE_FILE, data, { mode: 0o600 });
  }
  storeCache = undefined;
}

function newId() {
  return crypto.randomBytes(6).toString('hex');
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

let storeErrorShown = false;

function getAccounts() {
  let store = readStore();
  if (store.state === 'invalid') store = readStore(); // one retry, in case another program was mid-write
  if (store.state === 'ok') return store.accounts;
  if (store.state === 'invalid') {
    // Never overwrite a list the user may have edited by hand: keep a copy and tell them.
    const backup = `${STORE_FILE}.broken-${Date.now()}`;
    try {
      fs.copyFileSync(STORE_FILE, backup);
    } catch {
      /* best effort */
    }
    if (!storeErrorShown) {
      storeErrorShown = true;
      vscode.window
        .showErrorMessage(
          `The account list (${contract(STORE_FILE)}) could not be read, so it was rebuilt from your Claude folders. The old file was saved as ${contract(backup)}.`,
          'Open Old File'
        )
        .then((pick) => pick && vscode.window.showTextDocument(vscode.Uri.file(backup)));
    }
  }
  const accounts = detectAccounts();
  writeStore(accounts);
  return accounts;
}

const findAccount = (id) => getAccounts().find((a) => a.id === id);

// ---------- account details from Claude's own config ----------

const PLAN_NAMES = {
  claude_team: 'Team',
  claude_enterprise: 'Enterprise',
  claude_max: 'Max',
  claude_pro: 'Pro',
};

/**
 * The plan's name from the organization's type and its usage tier. Ultra is the plan that was called Max 20x: Claude Code
 * still gives it the type of Max, and only the tier tells them apart.
 */
const planName = (t, tier = '') =>
  /^(claude_)?max$/.test(t) && /max_20x|ultra/i.test(tier) ? 'Ultra' : PLAN_NAMES[t] || PLAN_NAMES[`claude_${t}`] || (t ? t.replace(/^claude_/, '').replace(/^\w/, (c) => c.toUpperCase()) : undefined);

/** .claude.json can be large, and refreshes read it often: parse it again only when it changes. */
const configCache = new Map(); // file -> { key, data }

function readConfig(acc) {
  const file = configFileOf(acc);
  try {
    const stat = fs.statSync(file);
    const key = `${stat.mtimeMs}:${stat.size}`;
    const hit = configCache.get(file);
    if (hit && hit.key === key) return hit.data;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    configCache.set(file, { key, data: data && typeof data === 'object' ? data : {} });
    return configCache.get(file).data;
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    // Caught mid-write by Claude Code, or locked: what it said last still counts, and the next refresh reads it again.
    const hit = configCache.get(file);
    return hit ? hit.data : {};
  }
}

const PROFILE_KEYS = ['email', 'name', 'org', 'role', 'accountUuid', 'plan'];

/** The login details Claude Code wrote to a folder's .claude.json, if any. */
function fileProfile(acc) {
  const o = readConfig(acc).oauthAccount;
  if (!o || typeof o.emailAddress !== 'string' || !o.emailAddress) return undefined;
  const p = {
    email: o.emailAddress,
    name: o.displayName || o.fullName,
    org: o.organizationName,
    role: o.organizationRole,
    accountUuid: o.accountUuid,
    plan: planName(o.organizationType || '', `${o.organizationRateLimitTier || ''} ${o.userRateLimitTier || ''}`),
  };
  for (const k of PROFILE_KEYS) if (typeof p[k] !== 'string' || !p[k]) delete p[k];
  return p;
}

/**
 * Login details for an account. `claude auth login` does not always write `oauthAccount`
 * to .claude.json, so `claude auth status` answers are kept in `statusCache` as a fallback.
 *
 * Other Claude apps that use the default folder (the Claude desktop app, `claude` in a plain
 * terminal) write their own account's details into ~/.claude.json while the folder's own sign-in
 * stays as it was. So the details an account signed in with are kept in the account list
 * (`profile`), and they win over a profile naming another account. Signing in through the card
 * replaces them.
 */
function accountInfo(acc) {
  const live = fileProfile(acc);
  if (live) {
    const saved = acc.profile;
    if (saved && saved.accountUuid && live.accountUuid && saved.accountUuid !== live.accountUuid) {
      return { ...saved, signedIn: true, overwrittenBy: live.accountUuid };
    }
    return { ...live, signedIn: true };
  }
  const s = statusCache.get(acc.id);
  if (s && s.signedIn) return s;
  return { signedIn: false };
}

// ---------- `claude auth status`, the CLI's own answer about a folder's login ----------

/** id -> { signedIn, email, org, plan, checkedAt } */
const statusCache = new Map();
/** Accounts Claude Code gave no usable answer about (not installed, or too old): they count as signed out. */
const noAnswer = new Set();

/** True while nothing says yet whether this account is signed in: Claude Code hasn't answered. Not during a sign-in. */
const isUnchecked = (acc) => !pending.has(acc.id) && !accountInfo(acc).signedIn && !statusCache.has(acc.id) && !noAnswer.has(acc.id);

/** Whether any listed account is signed in: 'in', 'out', or 'checking' while Claude Code is still being asked. */
function signInState(accounts = getAccounts()) {
  if (accounts.some((a) => accountInfo(a).signedIn)) return 'in';
  return accounts.some(isUnchecked) ? 'checking' : 'out';
}

/**
 * Saves each signed-in account's details the first time they are seen, and keeps them current
 * (plan, organization) while the folder names the same account. A profile naming another
 * account is not saved: see accountInfo. `replace` is the account just signed in through the card.
 */
function saveProfiles(replace) {
  const accounts = getAccounts();
  let changed = false;
  const next = accounts.map((a) => {
    if (pending.has(a.id) && a.id !== replace) return a;
    const live = fileProfile(a);
    if (!live || !live.accountUuid) return a;
    const saved = a.profile;
    if (saved && saved.accountUuid !== live.accountUuid && a.id !== replace) return a;
    if (saved && PROFILE_KEYS.every((k) => saved[k] === live[k])) return a;
    changed = true;
    return { ...a, profile: live };
  });
  if (changed) writeStore(next);
}

/** Forgets an account's saved details (after it signs out). */
function forgetProfile(id) {
  const accounts = getAccounts();
  if (!accounts.some((a) => a.id === id && a.profile)) return;
  writeStore(accounts.map((a) => (a.id === id ? (({ profile, ...rest }) => rest)(a) : a)));
}

// ---------- finding the `claude` CLI and the Claude Code extension ----------

const CLAUDE_EXT_ID = 'anthropic.claude-code';

/**
 * Opens a Claude Code chat with `prompt` in its box; the person reads it and sends it themselves. Claude Code's own
 * command opens it where they keep their chats. Should that fail, its documented link does the same, after VS Code
 * asks whether to open it.
 */
async function openClaudeChat(prompt) {
  if (!vscode.extensions.getExtension(CLAUDE_EXT_ID)) {
    vscode.window.showWarningMessage('Install the Claude Code extension to open a Claude chat.');
    return;
  }
  try {
    await vscode.commands.executeCommand('claude-vscode.editor.open', undefined, prompt);
  } catch {
    await vscode.env.openExternal(vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: CLAUDE_EXT_ID, path: '/open', query: `prompt=${encodeURIComponent(prompt)}` }));
  }
}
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
  // Only the user's own setting counts: a project's .vscode/settings.json must never choose a program to run.
  const inspected = vscode.workspace.getConfiguration('claudeMultiAccount').inspect('claudePath') || {};
  const custom = typeof inspected.globalValue === 'string' ? inspected.globalValue.trim() : '';
  if (custom && path.isAbsolute(expand(custom)) && isFile(expand(custom))) return { path: expand(custom), source: 'setting' };
  // Relative PATH entries (such as ".") would run a claude from whatever folder is current.
  const dirs = (process.env.PATH || '').split(path.delimiter).filter((d) => d && path.isAbsolute(d));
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
  // Same variables the Claude Code panel gets (an API key set there changes how Claude signs in).
  // User value only: the setting is machine-scoped, and a project never chooses what claude runs with.
  for (const e of claudeEnvInspect().globalValue || []) {
    if (e && typeof e.name === 'string' && e.name && e.name !== ENV_KEY && typeof e.value === 'string') env[e.name] = e.value;
  }
  if (acc && acc.configDir) env[ENV_KEY] = expand(acc.configDir);
  else delete env[ENV_KEY];
  return env;
}

/**
 * Windows .cmd shims can only start through a shell (Node refuses otherwise), so the path is
 * quoted for cmd.exe. Arguments are fixed words or values already checked against strict patterns.
 */
function launchSpec(bin) {
  const viaShell = /\.(cmd|bat)$/i.test(bin.path);
  return { file: viaShell ? `"${bin.path}"` : bin.path, shell: viaShell };
}

/**
 * Stops a child and everything it started. On Windows a .cmd shim runs claude under cmd.exe, and
 * kill() would stop only cmd.exe and leave claude running, so taskkill ends the whole tree there.
 */
function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (IS_WIN && child.pid) {
    try {
      const tk = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
      execFile(tk, ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, (error) => error && child.kill());
      return;
    } catch {
      /* fall through to kill() */
    }
  }
  child.kill();
}

/** Runs `claude <args>` for one account. Resolves { code, stdout, stderr }, or undefined without a CLI. */
function runClaude(acc, args, bin = findClaude(), { cwd, timeout = 20000, maxBuffer = 4 * 1024 * 1024, env = {}, input } = {}) {
  if (!bin) return Promise.resolve(undefined);
  const { file, shell } = launchSpec(bin);
  return new Promise((resolve) => {
    let timedOut = false;
    // The timeout is ours rather than execFile's, so it can stop the whole process tree.
    const child = execFile(
      file,
      args,
      { env: { ...claudeEnv(acc), ...env }, cwd, shell, windowsHide: true, maxBuffer },
      (error, stdout, stderr) => {
        clearTimeout(timer);
        if (error && error.code === 'ENOENT') return resolve(undefined);
        const code = timedOut ? 1 : error ? (typeof error.code === 'number' ? error.code : 1) : 0;
        resolve({ code, stdout: String(stdout), stderr: String(stderr), timedOut });
      }
    );
    const timer = setTimeout(() => {
      timedOut = true;
      stopChild(child);
    }, timeout);
    if (input !== undefined && child.stdin) {
      child.stdin.on('error', () => {}); // it ended before reading
      child.stdin.end(input);
    }
  });
}

/** A new empty folder only this user can open, for a `claude` run that must not read a project: { dir, remove }. */
function emptyFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-switcher-'));
  const remove = () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  };
  return { dir, remove };
}

/**
 * Runs `claude mcp …` for the dashboard's Connectors and `claude -p /context` for its Skills, in a new empty folder: Claude Code doesn't trust it, so no local
 * program starts and no project's connectors are read. A connector's name is checked (SAFE_NAME) before it gets here.
 * `settings` is passed as a file for --settings.
 */
async function runInEmptyFolder(acc, args, { timeout = 30000, maxBuffer, settings, env, input } = {}) {
  const bin = findClaude();
  if (!bin) return undefined;
  const { shell } = launchSpec(bin);
  const folder = emptyFolder();
  try {
    if (settings) {
      const file = path.join(folder.dir, 'account-hub-settings.json');
      fs.writeFileSync(file, JSON.stringify(settings), { mode: 0o600 });
      args = [...args, '--settings', file];
    }
    return await runClaude(acc, shell ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args, bin, { cwd: folder.dir, timeout, maxBuffer, env, input });
  } finally {
    folder.remove();
  }
}

/**
 * Signs in to a connector: `claude mcp login` needs a terminal (it refuses to run without one), so it runs as the
 * terminal's own program, never through a shell the name could be read by. Resolves { code } when the terminal closes.
 */
function connectorLogin(acc, name, title) {
  const bin = findClaude();
  if (!bin) return Promise.resolve(undefined);
  const folder = emptyFolder();
  const args = ['mcp', 'login', name];
  const { shell } = launchSpec(bin);
  return new Promise((resolve, reject) => {
    let terminal;
    const sub = vscode.window.onDidCloseTerminal((t) => {
      if (t !== terminal) return;
      sub.dispose();
      folder.remove();
      resolve({ code: t.exitStatus ? t.exitStatus.code : undefined });
    });
    try {
      terminal = vscode.window.createTerminal({
        name: `Sign in to ${title}`,
        shellPath: shell ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe') : bin.path,
        // A Windows .cmd shim starts through cmd.exe, which takes one command line.
        shellArgs: shell ? `/d /s /c ""${bin.path}" mcp login "${name}""` : args,
        cwd: folder.dir,
        // strictEnv: exactly this account's variables. Without it VS Code adds the active account's folder on top.
        env: { ...claudeEnv(acc), TERM: 'xterm-256color' },
        strictEnv: true,
        isTransient: true,
      });
      terminal.show();
    } catch (e) {
      sub.dispose();
      folder.remove();
      reject(e);
    }
  });
}

// ---------- a terminal for one account ----------

// Variables VS Code keeps for itself: it takes them out of its own terminals too.
const VSCODE_VARS = /^(ELECTRON_.+|VSCODE_(?!PORTABLE$|SHELL_LOGIN$).+|SNAP(_.*)?|GDK_PIXBUF_.+)$/;

/**
 * The full environment of a terminal opened from an account's card. It must be complete (strictEnv), because VS Code
 * otherwise puts the active account's folder on top. So it is what a normal VS Code terminal gets, with this account.
 */
function terminalEnvFor(acc) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!VSCODE_VARS.test(k)) env[k] = v;
  const os_ = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  // The user's own terminal variables. A project's are left out, and so are values VS Code would have to work out.
  const own = (vscode.workspace.getConfiguration('terminal.integrated').inspect(`env.${os_}`) || {}).globalValue || {};
  for (const [k, v] of Object.entries(own)) {
    if (v === null) delete env[k];
    else if (typeof v === 'string' && !v.includes('${')) env[k] = v;
  }
  Object.assign(env, { TERM_PROGRAM: 'vscode', TERM_PROGRAM_VERSION: vscode.version || '', COLORTERM: 'truecolor', [NAME_VAR]: cleanName(acc.label) });
  if (!env.LANG && process.platform !== 'win32') env.LANG = 'en_US.UTF-8';
  if (acc.configDir) env[ENV_KEY] = expand(acc.configDir);
  else delete env[ENV_KEY];
  return env;
}

/** What starts Claude in a terminal: plain `claude` when the terminal can find it, otherwise the program's full path. */
function claudeCommand() {
  const bin = findClaude();
  if (!bin) return '';
  const onPath = (process.env.PATH || '').split(path.delimiter).some((d) => d && path.isAbsolute(d) && sameDir(d, path.dirname(bin.path)));
  if (bin.source === 'cli' && onPath) return 'claude';
  if (!IS_WIN) return `'${bin.path.replace(/'/g, `'\\''`)}'`;
  return /(powershell|pwsh)(\.exe)?$/i.test(vscode.env.shell || '') ? `& '${bin.path.replace(/'/g, "''")}'` : `"${bin.path}"`;
}

const SHELL_READY_MS = 3000;
/** Runs one command once the shell is ready: when VS Code's shell integration reports in, or after a few seconds without it. */
function runWhenReady(terminal, command) {
  const subs = [];
  let done = false;
  const finish = (run) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    subs.forEach((s) => s.dispose());
    if (run) run();
  };
  const timer = setTimeout(() => finish(() => terminal.sendText(command)), SHELL_READY_MS);
  subs.push(
    vscode.window.onDidChangeTerminalShellIntegration((e) => e.terminal === terminal && finish(() => e.shellIntegration.executeCommand(command))),
    vscode.window.onDidCloseTerminal((t) => t === terminal && finish())
  );
}

/**
 * Open terminal: a terminal in the project folder that starts Claude as this account. The editor stays as it is, and
 * closing Claude leaves a normal terminal for the same account.
 */
function openTerminal(acc) {
  const info = accountInfo(acc);
  if (!info.signedIn || isExpired(acc, info)) return;
  const folder = (vscode.workspace.workspaceFolders || [])[0];
  const terminal = vscode.window.createTerminal({ name: acc.label, cwd: folder ? folder.uri : HOME, env: terminalEnvFor(acc), strictEnv: true });
  const command = claudeCommand();
  // Claude shows the account under its input box, unless you or the project already have a status line there.
  const settingsFiles = [path.join(folderOf(acc), 'settings.json')];
  if (folder) for (const f of ['settings.json', 'settings.local.json']) settingsFiles.push(path.join(folder.uri.fsPath, '.claude', f));
  if (command) runWhenReady(terminal, command + statusArgs({ home: HOME, settingsFiles }));
  terminal.show();
}

const claudeName = createClaudeName({ home: HOME });
const nameTargets = () => getAccounts().map((a) => ({ label: a.label, dir: folderOf(a), signedIn: accountInfo(a).signedIn }));

/** Ticking "Show the account in every Claude terminal" adds it right away and names any account left out; unticking takes it out again. */
async function setClaudeName(on) {
  const targets = nameTargets();
  const names = (list) => list.map((a) => a.label).join(', ');
  let failed = [];
  if (!on) failed = claudeName.remove(targets);
  else if (claudeName.supported && !claudeName.isOn()) {
    const { add, own, unreadable } = claudeName.plan(targets);
    const left = [
      own.length ? `Left as they are, because they already have a status line: ${names(own)}.` : '',
      unreadable.length ? `Left as they are, because their settings.json can't be read: ${names(unreadable)}.` : '',
    ].filter(Boolean);
    failed = claudeName.add(targets);
    if (left.length) vscode.window.showInformationMessage([...(add.length ? [] : ['Nothing was changed.']), ...left].join(' '));
  }
  if (failed.length) vscode.window.showErrorMessage(`Could not change the Claude settings of: ${names(failed)}.`);
  refreshAll();
}

/** What the sidebar warns about. Checked at start-up, on focus and when extensions change. */
const deps = { checked: false, cli: '', cliSource: '', version: '', authOk: true, loginHelp: '', extension: true };
let depsCheckedAt = 0;
let depsKey = '';

/**
 * Re-runs `claude --version` only when the program changed, or every 5 minutes at most. `run: false` (nobody is signed
 * in) only looks whether Claude Code is there and starts nothing; what the last full check found about it still counts.
 */
async function checkDeps(force, { run = true } = {}) {
  const bin = findClaude();
  let stamp = '';
  try {
    stamp = bin ? `${bin.path}:${fs.statSync(bin.path).mtimeMs}` : 'none';
  } catch {
    stamp = 'none';
  }
  deps.extension = !!vscode.extensions.getExtension(CLAUDE_EXT_ID);
  if (stamp === depsKey && (!run || (!force && Date.now() - depsCheckedAt < 5 * 60000))) return refreshAll();
  depsCheckedAt = run ? Date.now() : 0;
  depsKey = run ? stamp : '';
  deps.cli = bin ? bin.path : '';
  deps.cliSource = bin ? bin.source : '';
  deps.version = '';
  deps.authOk = true;
  deps.loginHelp = '';
  if (bin && run) {
    const v = await runClaude(undefined, ['--version'], bin);
    deps.version = v && v.code === 0 ? v.stdout.trim().split(/\s+/)[0] : '';
    // `claude auth` arrived in newer releases; older ones can only sign in from their own prompt.
    const h = await runClaude(undefined, ['auth', 'login', '--help'], bin);
    deps.authOk = !!h && h.code === 0 && /login/i.test(h.stdout + h.stderr);
    deps.loginHelp = h ? h.stdout + h.stderr : '';
  }
  deps.checked = true;
  refreshAll();
}

/** Leaves out login options this version of Claude Code does not know, instead of failing. */
const loginSupports = (flag) => !deps.loginHelp || deps.loginHelp.includes(flag);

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
    noAnswer.add(acc.id);
    return undefined; // CLI missing or unexpected output: keep what we know
  }
  noAnswer.delete(acc.id);
  const str = (v) => (typeof v === 'string' ? v : '');
  const info = s && s.loggedIn && str(s.email)
    ? { signedIn: true, email: s.email, org: str(s.orgName), plan: planName(str(s.subscriptionType) || str(s.planTier), str(s.planTier)), checkedAt: Date.now() }
    : { signedIn: false, checkedAt: Date.now() };
  statusCache.set(acc.id, info);
  return info;
}

/** Checks accounts whose .claude.json has no login details, at most once a minute each. */
let probing = null;
/** One round at a time: whoever asks during a round waits for its answer. */
function probeMissing() {
  if (!probing) probing = probeRound().finally(() => {
    probing = null;
    if (getAccounts().some(isUnchecked)) probeMissing(); // added during the round
  });
  return probing;
}
async function probeRound() {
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
  // Limits some Team plans share across the whole team.
  team_weekly: 'Current week (team)',
  team_daily: 'Team daily limit',
};
const limitLabel = (kind, scope) =>
  LIMIT_LABELS[kind] ||
  (/^(weekly|seven_day)_/.test(kind)
    ? `Current week (${scope || kind.replace(/^(weekly|seven_day)_/, '').replace(/_/g, ' ')})`
    : (scope || kind).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));

/** What a limit is for: a name, or the model's name in `{ model: { display_name } }` (Fable's weekly limit). */
const scopeName = (s) => (typeof s === 'string' ? s : s && s.model && typeof s.model.display_name === 'string' ? s.model.display_name : '');

/**
 * Claude Code saves the same numbers its /usage screen shows in .claude.json
 * (`cachedUsageUtilization`) each time it runs. This reads that copy; it never calls the network.
 */
/**
 * The whole % Claude itself shows (/usage, claude.ai): it rounds up, so 6.1 is 7%. `percent` in the saved copy is that
 * number; the exact one is kept for the sums and the history.
 */
const shownPct = (l) => (Number.isInteger(l.shown) ? l.shown : Math.ceil((Number(l.percent) || 0) - 1e-6));

function usageOf(acc, info) {
  const cache = readConfig(acc).cachedUsageUtilization;
  if (!cache || !cache.utilization) return undefined;
  // The folder's own sign-in fetches the numbers; another app's profile in the file may have tagged them.
  if (info.accountUuid && cache.accountUuid && cache.accountUuid !== info.accountUuid && cache.accountUuid !== info.overwrittenBy) return undefined;
  const u = cache.utilization;
  const LEGACY = { session: 'five_hour', weekly_all: 'seven_day', weekly_opus: 'seven_day_opus', weekly_sonnet: 'seven_day_sonnet' };
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  /** Some plans report the limit in dollars; personal and Team plans only give a percentage. */
  const dollars = (key) => {
    const o = u[LEGACY[key] || key];
    if (!o || typeof o !== 'object') return null;
    const limit = num(o.limit_dollars);
    const used = num(o.used_dollars);
    const remaining = num(o.remaining_dollars) ?? (limit !== null && used !== null ? limit - used : null);
    return limit !== null || remaining !== null ? { limit, used, remaining } : null;
  };
  let limits = [];
  if (Array.isArray(u.limits) && u.limits.length) {
    limits = u.limits
      .filter((l) => l && typeof l.kind === 'string')
      .map((l) => ({
        kind: l.kind,
        key: scopeName(l.scope) ? `${l.kind}:${scopeName(l.scope)}` : l.kind, // two models can share a kind
        label: limitLabel(l.kind, scopeName(l.scope)),
        percent: Number(l.percent_precise ?? l.percent) || 0,
        shown: l.percent,
        resetsAt: typeof l.resets_at === 'string' ? l.resets_at : '',
        severity: typeof l.severity === 'string' ? l.severity : '',
        dollars: dollars(l.kind),
      }));
  } else {
    for (const key of ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet']) {
      if (u[key] && typeof u[key].utilization === 'number') {
        limits.push({
          kind: key,
          label: limitLabel(key),
          percent: Number(u[key].utilization_precise ?? u[key].utilization) || 0,
          shown: u[key].utilization,
          resetsAt: typeof u[key].resets_at === 'string' ? u[key].resets_at : '',
          dollars: dollars(key),
        });
      }
    }
  }
  // Ultra has no 5-hour limit once Anthropic has verified the account. One that never started is not a limit there.
  if (info.plan === 'Ultra') limits = limits.filter((l) => !/^(session|five_hour)$/.test(l.kind) || l.percent > 0 || l.resetsAt);
  let spend;
  const s = u.spend;
  if (s && s.enabled && s.used) {
    const money = (m) => (m ? m.amount_minor / 10 ** (m.exponent || 0) : undefined);
    const used = money(s.used);
    const limit = money(s.limit);
    const balance = money(s.balance);
    spend = {
      used,
      limit,
      left: balance ?? (limit !== undefined && used !== undefined ? Math.max(0, limit - used) : undefined),
      currency: typeof s.used.currency === 'string' ? s.used.currency : 'USD',
      percent: s.percent,
    };
  }
  return { fetchedAt: cache.fetchedAtMs, limits, spend, updating: usageFetch.accountId === acc.id && !usageFetch.quiet };
}

/** Usage older than this is fetched again when the window is focused, at start-up and every few minutes. */
const USAGE_STALE_MS = 10 * 60000;
/** accountId: the account being fetched now; tried: id -> last attempt; unsupported: the CLI lacks the flags. */
const usageFetch = { accountId: '', quiet: false, tried: new Map(), failed: new Set(), unsupported: false };
/** While Claude is being used: Claude Code itself fetches at most once a minute, so asking sooner changes nothing. */
const USAGE_WORK_MS = 65000;
const USAGE_TICK_MS = 20000;

const fetchedAtOf = (acc) => {
  const cache = readConfig(acc).cachedUsageUtilization;
  return cache && typeof cache.fetchedAtMs === 'number' ? cache.fetchedAtMs : 0;
};

/**
 * Has Claude been used on this account since `since`? Looks at when session files last changed and, as desktop app chats
 * of every account are in the default folder, at whose chat each one is.
 */
const workedSince = (acc, since) =>
  modelSources(acc).some((src) => history.sessionFiles(src.folder, since + 1).some((f) => belongs(src, entryOf(f), f, '').mine));

/** Account ids waiting for their turn after Refresh: one `claude` runs at a time. */
const usageQueue = [];
function nextInQueue() {
  while (!usageFetch.accountId && usageQueue.length) {
    const acc = findAccount(usageQueue.shift());
    if (acc) refreshUsage(true, acc);
  }
}

/** The dashboard's Refresh: waits for fresh numbers of one account (not when the last try was seconds ago). */
async function freshUsage(acc) {
  const before = fetchedAtOf(acc);
  const until = Date.now() + 25000;
  while (usageFetch.accountId && usageFetch.accountId !== acc.id && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  refreshUsage(true, acc);
  while (usageFetch.accountId === acc.id && fetchedAtOf(acc) === before && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
}

/** Refresh: fresh numbers for every signed-in account, the active one first. */
function refreshEveryAccount() {
  const { accounts, active, infos, duplicateOf } = snapshot();
  const list = accounts.filter((a) => infos.get(a.id).signedIn && !duplicateOf.has(a.id) && !isExpired(a, infos.get(a.id)));
  usageQueue.splice(0, usageQueue.length, ...[...list.filter((a) => a === active), ...list.filter((a) => a !== active)].map((a) => a.id));
  nextInQueue();
}

/** What the last usageTick() saw, to notice a copy Claude Code saved by itself. */
let usageSeen = '';

/**
 * Runs every 20 s in the focused window. Draws the numbers Claude Code saved since the last look, and asks for fresh
 * ones about a minute after the last fetch for an account that was used since then (the active one first; others can
 * be at work in a terminal or the desktop app). Any other account is asked about once its copy is 10 minutes
 * old: it may be in use on claude.ai or another computer.
 */
function usageTick() {
  const { accounts, active, infos, duplicateOf } = snapshot();
  const list = accounts.filter((a) => infos.get(a.id).signedIn && !duplicateOf.has(a.id));
  if (!list.length && !usageSeen) return; // nobody is signed in
  const seen = list.map((a) => `${a.id}:${fetchedAtOf(a)}`).join();
  if (seen !== usageSeen) {
    usageSeen = seen;
    refreshAll();
  }
  for (const a of [active, ...list.filter((x) => x !== active)]) {
    if (!a || usageFetch.accountId) continue;
    const at = fetchedAtOf(a);
    const wait = usageFetch.failed.has(a.id) ? USAGE_STALE_MS : USAGE_WORK_MS;
    const due = Date.now() - at >= USAGE_WORK_MS && Date.now() - (usageFetch.tried.get(a.id) || 0) >= wait;
    if (due && workedSince(a, at)) refreshUsage(true, a, { quiet: true });
    else refreshUsage(false, a, { quiet: a !== active });
  }
}

/**
 * Claude Code only saves usage when it fetches it: from its own panel, `/usage`, or while you work.
 * After a night away the saved copy is old until Claude is used again, and reloading VS Code only
 * reads that same copy. `claude -p /usage` makes the CLI fetch and save fresh numbers without
 * starting a conversation (no model call, nothing used from your limits). Safe mode keeps hooks,
 * plugins and MCP servers from starting, only your user settings are loaded (a project's settings
 * could set env or apiKeyHelper), it runs in a new empty private folder, and no session is saved.
 * The network call is Claude Code's own: this extension still never reads credentials or contacts
 * Anthropic itself.
 */
function refreshUsage(force = false, acc = activeAccount(), { quiet = false } = {}) {
  if (!acc || usageFetch.accountId || usageFetch.unsupported || !accountInfo(acc).signedIn) return;
  const before = fetchedAtOf(acc);
  const age = Date.now() - before;
  const sinceTry = Date.now() - (usageFetch.tried.get(acc.id) || 0);
  // Automatic refreshes wait for the copy to go stale; the Refresh button only waits out a quick double click.
  if (force ? sinceTry < 15000 : age < USAGE_STALE_MS || sinceTry < USAGE_STALE_MS) return;
  usageFetch.tried.set(acc.id, Date.now());
  let cwd;
  try {
    // mkdtemp makes a new folder only this user can open, so nothing can be planted in it first.
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'account-switcher-'));
  } catch {
    return;
  }
  usageFetch.accountId = acc.id;
  // The refresh each minute while Claude is used shows no "updating" sign: only the new numbers appear.
  usageFetch.quiet = quiet;
  if (!quiet) refreshAll();
  const args = ['-p', '/usage', '--output-format', 'json', '--safe-mode', '--setting-sources', 'user', '--no-session-persistence'];
  runClaude(acc, args, undefined, { cwd, timeout: 45000 })
    .then((r) => {
      // Releases from before these flags existed: leave usage to Claude Code instead of retrying.
      if (r && r.code !== 0 && /unknown option|unrecognized|did you mean/i.test(r.stderr)) usageFetch.unsupported = true;
    })
    .catch(() => {})
    .finally(() => {
      try {
        fs.rmSync(cwd, { recursive: true, force: true });
      } catch {}
      usageFetch.accountId = '';
      // Nothing new came (offline, or the sign-in ended): the next automatic try waits 10 minutes.
      if (fetchedAtOf(acc) > before) usageFetch.failed.delete(acc.id);
      else usageFetch.failed.add(acc.id);
      refreshAll();
      nextInQueue();
    });
}

/**
 * Saves a reading of each signed-in account's weekly and 5-hour % for the Usage history, each time Claude Code has
 * saved a newer copy. Reads only the usage copy in .claude.json that the views read anyway.
 */
function recordHistory() {
  const { accounts, infos, duplicateOf } = snapshot();
  for (const a of accounts) {
    const info = infos.get(a.id);
    if (!info.signedIn || duplicateOf.has(a.id)) continue;
    try {
      history.record(a.id, usageOf(a, info));
    } catch {
      /* the history is a convenience: never let it break a refresh */
    }
  }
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

/** This project has a pinned account (see "pin" below). */
function isPinned() {
  return !!pinnedAccount();
}

/** Claude Code declares claudeCode.environmentVariables as a machine setting: only the User value counts. */
function activeDir() {
  const env = claudeEnvInspect().globalValue || [];
  const v = env.find((e) => e && e.name === ENV_KEY);
  return v ? v.value : '';
}

function activeAccount(accounts = getAccounts()) {
  const dir = activeDir();
  return accounts.find((a) => (dir ? a.configDir && sameDir(a.configDir, dir) : !a.configDir));
}

/** Start new chats in, for the Claude Code panel (src/panel-mode.js); set in activate(). */
let panelMode;

async function writeActive(acc) {
  const env = (claudeEnvInspect().globalValue || []).filter((e) => e && e.name !== ENV_KEY);
  if (acc.configDir) env.push({ name: ENV_KEY, value: expand(acc.configDir) });
  await vscode.workspace.getConfiguration('claudeCode').update('environmentVariables', env, vscode.ConfigurationTarget.Global);
  // Before the window reloads: the panel's starting mode is one setting for all accounts.
  if (panelMode) await panelMode.sync();
}

async function maybeReload(message) {
  const mode = vscode.workspace.getConfiguration('claudeMultiAccount').get('reloadAfterSwitch');
  if (mode !== 'ask' && mode !== 'never') {
    // Default: reloading is part of switching, so Claude Code starts again with the new account.
    vscode.window.setStatusBarMessage(`$(sync~spin) ${message} Reloading…`);
    // A short pause lets the sidebar show "Switched" before the window reloads.
    await new Promise((r) => setTimeout(r, 900));
    return reloadForSwitch();
  }
  if (mode === 'never') return vscode.window.showInformationMessage(message);
  const pick = await vscode.window.showInformationMessage(message + ' Reload to apply.', 'Reload Now');
  if (pick === 'Reload Now') reloadForSwitch();
}

/** Right after you switch away from this project's pinned account, the reload that follows doesn't ask to switch back. */
async function reloadForSwitch() {
  const pin = pinnedAccount();
  if (pin && !isActive(pin)) await projectState.update(PIN_SKIP_KEY, true);
  return vscode.commands.executeCommand('workbench.action.reloadWindow');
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
  await writeActive(acc);
  await saveRating({ switches: (ratingState().switches || 0) + 1 });
  const info = accountInfo(acc);
  const pin = pinnedAccount();
  const scope = pin && pin.id !== acc.id ? ` (this project is pinned to ${pin.label})` : '';
  await maybeReload(
    info.signedIn
      ? `Claude switched to ${acc.label}${scope} (${info.email}).`
      : `Claude switched to ${acc.label}${scope}. It is not signed in yet: sign in from the Account Hub sidebar.`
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
  if (p.child) stopChild(p.child);
}

/** id -> { kind: 'error' | 'info', text, at } shown at the top of the Accounts view, newest first, until dismissed or the next action. */
const notices = new Map();
/** A message for a sign-in that added no account (the email was already added); shown with the others at the top. */
let listNotice = '';
let listNoticeAt = 0;

function setNotice(id, kind, text, extra) {
  if (text) notices.set(id, { kind, text, at: Date.now(), ...extra });
  else notices.delete(id);
}

/** Only Anthropic's own sign-in pages are shown, opened or copied. */
/** A repository page on GitHub (Open on GitHub in Discover skills). */
const gitHubUrl = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && x.host === 'github.com' && !x.username && !x.password && /^\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(\/|$)/.test(x.pathname);
  } catch {
    return false;
  }
};
const SIGN_IN_HOSTS = ['claude.ai', 'claude.com', 'anthropic.com'];
const safeUrl = (u) => {
  try {
    const url = new URL(u);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && SIGN_IN_HOSTS.some((h) => host === h || host.endsWith('.' + h));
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
  if (opts.method === 'console' && loginSupports('--console')) args.push('--console');
  if (opts.method === 'sso' && loginSupports('--sso')) args.push('--sso');
  if (opts.email && EMAIL_RE.test(opts.email) && loginSupports('--email')) args.push('--email', opts.email);

  const { file, shell } = launchSpec(bin);
  let child;
  try {
    child = spawn(file, args, { env: claudeEnv(acc), shell, windowsHide: true });
  } catch (e) {
    if (discardIfNew(findAccount(acc.id))) return vscode.window.showErrorMessage(`Could not start Claude Code to sign in: ${e.message}`);
    setNotice(acc.id, 'error', `Could not start Claude Code to sign in: ${e.message}`);
    return refreshAll();
  }
  // Over Remote SSH, WSL or a container, the CLI cannot reach your browser, so VS Code opens the link.
  const openLocally = !!vscode.env.remoteName;
  // again: the account was already signed in (an expiring or expired sign-in), so its card stays as it is.
  // A listed account that is signed out signs in the same way, over its card; only a new account shows the steps.
  const wasSignedIn = accountInfo(acc).signedIn;
  const again = wasSignedIn || !(acc.auto || acc.createdFolder);
  listNotice = '';
  const p = { kind: 'login', again, wasSignedIn, child, output: '', url: '', codeSent: false, error: '', cancelled: false, startedAt: Date.now() };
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
      const first = !p.url;
      p.url = url;
      changed = true;
      if (first && openLocally) setTimeout(() => p.url && vscode.env.openExternal(vscode.Uri.parse(p.url, true)), 300);
    }
    // After a code is pasted, anything that reads like an error is shown under the code box.
    if (p.codeSent && /invalid|error|fail|expired|try again/i.test(text)) {
      p.error = 'That code didn’t work. It may have expired.';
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
  // A new sign-in: read what the folder says now, not the details saved for the old one.
  const info = accountInfo({ ...acc, profile: undefined });
  if (code === 0 && info.signedIn) return onSignedIn(acc, info, p.again, p.wasSignedIn);

  const reason = errorText || lastMessage(p.output) || 'The sign-in was not completed.';
  if (discardIfNew(acc)) {
    vscode.window.showWarningMessage(`No account was added. ${reason}`);
    if (!deps.version) checkDeps(true);
    return;
  }
  setNotice(id, 'error', `Sign-in did not finish. ${reason}`);
  refreshAll();
  // While signed out only its presence was checked: a version that can't sign in from here says so now.
  if (!deps.version) checkDeps(true);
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
    p.error = 'That code didn’t work. Paste the whole code from the browser.';
    refreshAll();
  }, 10000);
  refreshAll();
  return undefined;
}

async function onSignedIn(acc, info, again = false, wasSignedIn = again) {
  const other = accountWithEmail(info.email, acc.id);
  if (other) {
    // The same Claude account may be connected only once: undo this sign-in. A new account is not added.
    await runClaude(acc, ['auth', 'logout']);
    statusCache.set(acc.id, { signedIn: false, checkedAt: Date.now() });
    forgetProfile(acc.id);
    const text = `This account is already added as “${other.label}”. Please try again with another account.`;
    if (discardIfNew(findAccount(acc.id))) {
      listNotice = text;
      listNoticeAt = Date.now();
    } else setNotice(acc.id, 'error', text, { below: true });
    refreshAll();
    vscode.window.showErrorMessage(`This Claude account is already added as "${other.label}". Please try again with another account.`);
    return;
  }
  acc = settleNewAccount(acc, info);
  saveProfiles(acc.id);
  acc = findAccount(acc.id) || acc;
  loginState.delete(acc.id);
  saveLoginState();
  checkSignInExpiry({ force: true }); // record the new sign-in's end date now
  if (again) {
    // A listed account, signed in over its card: say so under it. Nothing to switch.
    setNotice(acc.id, 'info', wasSignedIn ? `${acc.label} is signed in again.` : `${acc.label} is signed in.`, { again: true });
    refreshAll();
    const active = activeAccount();
    if (!wasSignedIn && active && active.id === acc.id) return maybeReload(`Signed in to "${acc.label}" as ${info.email}.`);
    return;
  }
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
  // Signing in again: suggest the email the account already uses.
  const email = (opts.email || (accountInfo(acc).signedIn && accountInfo(acc).email) || '').trim();
  if (email) {
    if (!EMAIL_RE.test(email)) return 'Enter a valid email address';
    const other = accountWithEmail(email, acc.id);
    if (other) return `Already connected as "${other.label}"`;
  }
  const method = ['claudeai', 'console', 'sso'].includes(opts.method) ? opts.method : 'claudeai';
  startLogin(acc, { email, method });
  return undefined;
}

/** Signs an account out. The sidebar asks first, in the card; an active or pinned account is unpinned and replaced. */
async function signOut(acc) {
  // Signing out the active account switches to another signed-in account, so Claude Code keeps working.
  const { active, infos, duplicateOf } = snapshot();
  const next =
    active && active.id === acc.id
      ? getAccounts().find((a) => a.id !== acc.id && infos.get(a.id) && infos.get(a.id).signedIn && !duplicateOf.has(a.id))
      : undefined;
  if (cliMissing()) return;
  stopPending(acc.id);
  setNotice(acc.id);
  pending.set(acc.id, { kind: 'logout' });
  refreshAll();
  const res = await runClaude(acc, ['auth', 'logout']);
  pending.delete(acc.id);
  statusCache.delete(acc.id);
  const after = await probeStatus(acc);
  const done = after && !after.signedIn;
  if (done) forgetProfile(acc.id);
  if (done && (pinnedAccount() || {}).id === acc.id) await clearPin();
  if (done) setNotice(acc.id, 'info', 'Signed out.');
  else setNotice(acc.id, 'error', `Sign-out did not finish. ${res ? lastMessage(res.stdout + res.stderr) : ''}`.trim());
  refreshAll();
  if (done && next && accountInfo(next).signedIn) await useAccount(next);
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
 * Whether an account's folder may be deleted. Only a Claude config folder that belongs to this account
 * alone qualifies: inside your home folder, not ~/.claude, named .claude… or holding a .claude.json,
 * and not containing your home folder, an open project or another account's folder.
 */
function canDeleteFolder(acc) {
  if (!acc || !acc.configDir) return false;
  const folder = folderOf(acc);
  if (!isInside(folder, HOME) || sameDir(folder, path.join(HOME, '.claude'))) return false;
  const looksLikeClaude = /^\.claude/i.test(path.basename(folder)) || isFile(path.join(folder, '.claude.json'));
  if (!looksLikeClaude) return false;
  for (const other of getAccounts()) {
    if (other.id === acc.id) continue;
    const f = folderOf(other);
    if (sameDir(f, folder) || isInside(f, folder)) return false;
  }
  for (const w of vscode.workspace.workspaceFolders || []) {
    if (w.uri.scheme === 'file' && (sameDir(w.uri.fsPath, folder) || isInside(w.uri.fsPath, folder))) return false;
  }
  return true;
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
  const deletable = canDeleteFolder(acc);
  writeStore(getAccounts().filter((a) => a.id !== acc.id));
  if (deletable) {
    try {
      fs.rmSync(expand(acc.configDir), { recursive: true, force: true });
    } catch {
      /* leaving an empty folder behind is harmless */
    }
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

/** True when at least one listed account is signed in. */
const anySignedIn = (accounts = getAccounts()) => accounts.some((a) => accountInfo(a).signedIn);

/** "Add account": a new folder and a browser sign-in straight away; the name comes from the login. */
function quickAdd() {
  const accounts = getAccounts();
  if (accounts.some((a) => (a.createdFolder || !anySignedIn(accounts)) && pending.get(a.id)?.kind === 'login')) {
    return vscode.window.showInformationMessage('Finish the sign-in that is already open in your browser first.');
  }
  if (cliMissing()) return;
  // Every account was removed: like on a new computer, the first one uses Claude Code's own folder.
  if (!accounts.length) {
    const acc = { id: newId(), label: 'Default', configDir: '', auto: true };
    writeStore([acc]);
    const info = accountInfo(acc);
    if (info.signedIn) {
      // Claude Code kept its login there: it comes back as it is.
      const settled = settleNewAccount(acc, info);
      setNotice(acc.id, 'info', `${settled.label} is added. Claude Code was already signed in as ${info.email}.`);
      return refreshAll();
    }
    return startLogin(acc, { method: 'claudeai' });
  }
  // Nothing signed in yet (a new computer): sign in to the account already listed, the active one
  // or ~/.claude, so Claude Code works straight away and no "Not signed in" card is left behind.
  const first = !anySignedIn(accounts) && (activeAccount(accounts) || accounts.find((a) => !a.configDir));
  if (first) {
    if (!first.configDir && first.label === 'Default') {
      // Named after the login once it succeeds, like any other added account.
      writeStore(accounts.map((a) => (a.id === first.id ? { ...a, auto: true } : a)));
    }
    return startLogin(findAccount(first.id) || first, { method: 'claudeai' });
  }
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
/**
 * A folder name nobody uses yet: ~/.claude-account-hub-2, ~/.claude-account-hub-3, … (up to 2.24.0: ~/.claude-account-2).
 * A folder is never renamed later: Claude Code's sign-in belongs to its path.
 */
function freeFolder() {
  const accounts = getAccounts();
  for (let n = 2; ; n++) {
    const dir = `~/.claude-account-hub-${n}`;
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
  if (!(d === '~' || d.startsWith('~/') || d.startsWith('~\\') || path.isAbsolute(d))) {
    return { error: { field: 'dir', message: 'Use a full path, such as ~/.claude-work' } };
  }
  if (sameDir(d, HOME) || norm(d) === path.parse(norm(d)).root || isInside(HOME, d)) {
    return { error: { field: 'dir', message: 'Choose a folder of its own, such as ~/.claude-work' } };
  }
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
 * Removes the account from the list. The sidebar asks first, inline. With `deleteFolder`, the account
 * is signed out (which also deletes its saved login from the system keychain) and its folder moves to
 * the Trash, but only when canDeleteFolder() allows it: ~/.claude and shared folders are always kept.
 */
async function removeAccount(acc, deleteFolder) {
  const folder = folderOf(acc);
  const remove = deleteFolder && canDeleteFolder(acc);
  const info = accountInfo(acc);
  // Remove anyway: a pinned account is unpinned, and the active one is replaced by another signed-in account.
  const { active, infos, duplicateOf } = snapshot();
  const wasActive = active && active.id === acc.id;
  const next = wasActive
    ? getAccounts().find((a) => a.id !== acc.id && infos.get(a.id) && infos.get(a.id).signedIn && !duplicateOf.has(a.id))
    : undefined;
  if ((pinnedAccount() || {}).id === acc.id) await clearPin();

  stopPending(acc.id);
  setNotice(acc.id);
  if (info.signedIn && !remove && acc.configDir) {
    // Keeping the folder: still sign out, as the card promised, so no login is left behind unseen.
    await runClaude(acc, ['auth', 'logout']);
  }
  writeStore(getAccounts().filter((a) => a.id !== acc.id));
  history.forget(acc.id);
  usageStats.forget(acc.id);
  if (!remove && !getAccounts().some((a) => sameDir(folderOf(a), folder))) {
    try {
      removeClaudeName(folder);
    } catch {
      // the folder keeps showing the name; nothing else depends on it
    }
  }
  refreshAll();

  if (remove) {
    try {
      if (info.signedIn) await runClaude(acc, ['auth', 'logout']);
      await vscode.workspace.fs.delete(vscode.Uri.file(folder), { recursive: true, useTrash: true });
    } catch (e) {
      vscode.window.showErrorMessage(
        `Removed "${acc.label}" from the list, but its folder ${contract(folder)} could not be deleted: ${e.message || e}`
      );
    }
  }
  statusCache.delete(acc.id);
  if (!wasActive) return;
  if (next) return useAccount(next);
  if (acc.configDir) {
    // No other signed-in account: Claude Code goes back to its default folder.
    await writeActive({ configDir: '' });
    await maybeReload(`Removed "${acc.label}". Claude Code uses its default folder now.`);
  }
}

/** Drops this project's pin without a notice (Remove anyway and Sign out anyway say what they do). */
async function clearPin() {
  if (!projectState) return;
  await projectState.update(PIN_KEY, undefined);
  await projectState.update(PIN_SKIP_KEY, undefined);
}

// ---------- pin: the account a project should use ----------

/**
 * The pin is kept per project in workspaceState (on this computer, not in the repo). It is a reminder: when the project
 * opens with another account, a notification offers to switch, only if the pinned account can be used (signed in, with
 * limit left). Claude Code reads the account only from the User setting, shared by all windows, so the extension never
 * switches by itself. It asks on every start, opening or reload, except the reload that follows a switch away from it.
 */
let projectState;
const PIN_KEY = 'pin.accountId';
const PIN_SKIP_KEY = 'pin.skipNextReminder';

function pinnedAccount() {
  if (!projectState || !vscode.workspace.workspaceFolders) return undefined;
  const id = projectState.get(PIN_KEY);
  return id ? findAccount(id) : undefined;
}

/** A pin from before 2.5.0 is a CLAUDE_CONFIG_DIR in the project's own settings. */
function legacyPinnedAccount() {
  // Read from the project's files, so only in a trusted workspace.
  const env = vscode.workspace.workspaceFolders && vscode.workspace.isTrusted && claudeEnvInspect().workspaceValue;
  if (!Array.isArray(env)) return undefined;
  const v = env.find((e) => e && e.name === ENV_KEY);
  const dir = v ? v.value : '';
  return getAccounts().find((a) => (dir ? a.configDir && sameDir(a.configDir, dir) : !a.configDir));
}

const isActive = (acc) => (activeAccount() || {}).id === acc.id;

/** Signed in, not a duplicate, sign-in not expired, and neither the 5-hour nor the weekly limit used up. */
function canUse(acc) {
  const info = accountInfo(acc);
  if (!info.signedIn || isExpired(acc, info) || snapshot().duplicateOf.has(acc.id)) return false;
  const u = cardUsage(acc, info);
  return !u || [u.five, u.weekly, ...u.others.filter((l) => l.team)].every((l) => !l || l.percent < 100);
}

async function pinProject(acc = activeAccount()) {
  if (!acc) return vscode.window.showWarningMessage('The current account is not in your list, so it cannot be pinned.');
  if (!vscode.workspace.workspaceFolders) return;
  await projectState.update(PIN_KEY, acc.id);
  // A green confirmation in the sidebar, at once. The account in use stays as it is.
  setNotice(acc.id, 'info', `${acc.label} is pinned to this project.`);
  refreshAll();
}

/** At start-up: offer the pinned account when the project opens with another one. Never switches by itself. */
async function pinOnStart() {
  const legacy = !projectState.get(PIN_KEY) && legacyPinnedAccount();
  if (legacy) await projectState.update(PIN_KEY, legacy.id);
  if (projectState.get(PIN_SKIP_KEY)) return projectState.update(PIN_SKIP_KEY, undefined);
  if (vscode.workspace.getConfiguration('claudeMultiAccount').get('pinReminder') === false) return;
  const acc = pinnedAccount();
  if (!acc || isActive(acc) || !canUse(acc)) return;
  const now = activeAccount();
  const pick = await notify(ALERTS.pin(acc.label, now && now.label));
  if (pick === 'Switch' && pinnedAccount() && !isActive(acc)) return useAccount(acc);
}

async function unpinProject() {
  const was = pinnedAccount();
  if (projectState) {
    await projectState.update(PIN_KEY, undefined);
    await projectState.update(PIN_SKIP_KEY, undefined);
  }
  if (was) setNotice(was.id, 'info', `${was.label} is no longer pinned to this project.`);
  refreshAll();
  // The account in use stays; only a pin from before 2.5.0 left a project setting to remove.
  if (claudeEnvInspect().workspaceValue !== undefined) {
    await Promise.resolve(
      vscode.workspace.getConfiguration('claudeCode').update('environmentVariables', undefined, vscode.ConfigurationTarget.Workspace)
    ).catch(() => {});
  }
}

// ---------- rating prompt ----------

/**
 * The sidebar asks for a store rating once: at least 7 days after the extension was first seen and
 * after 3 switches. Later asks again in 30 days; Don't ask again and Rate it end it for good.
 * The extension never sends a rating itself: Rate it only opens the store's own review page.
 */
const RATING = { minDays: 7, minSwitches: 3, laterDays: 30 };
const DAY_MS = 24 * 60 * 60 * 1000;
const REVIEW_URLS = {
  marketplace: 'https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager&ssr=false#review-details',
  openVsx: 'https://open-vsx.org/extension/amalnandanp/claude-account-manager/reviews',
};
/** Set in activate(): the extension's global state, shared by every window of this profile. */
let memento;

/** VS Code installs from the Marketplace; Cursor, Windsurf, VSCodium and others from Open VSX. */
function reviewUrl(appName = vscode.env.appName) {
  return /visual studio code/i.test(appName || '') ? REVIEW_URLS.marketplace : REVIEW_URLS.openVsx;
}

/** Whether the rating card is due, from the saved { firstSeen, switches, nextAt, done }. */
function ratingDue(r, now = Date.now()) {
  if (!r || r.done || !r.firstSeen) return false;
  if ((r.switches || 0) < RATING.minSwitches) return false;
  if (now < r.firstSeen + RATING.minDays * DAY_MS) return false;
  return !r.nextAt || now >= r.nextAt;
}

const ratingState = () => (memento && memento.get('rating')) || {};
async function saveRating(patch) {
  if (memento) await memento.update('rating', { ...ratingState(), ...patch });
}

async function rateExtension() {
  await saveRating({ done: true });
  await vscode.env.openExternal(vscode.Uri.parse(reviewUrl(), true));
}

// ---------- Help (Settings view) ----------

const EXT_ID = 'amalnandanp.claude-account-manager';
/** The only other pages Help opens in the browser. */
const HELP_URLS = {
  github: 'https://github.com/Amalnandanp/multi-account-for-claude-code',
  issues: 'https://github.com/Amalnandanp/multi-account-for-claude-code/issues/new',
  coffee: 'https://buymeacoffee.com/amalnandanp',
};
const EXT_DIR = path.join(__dirname, '..');

/** A file shipped with the extension. The package stores README and CHANGELOG in lower case, so match any case. */
function bundledFile(name) {
  try {
    const hit = fs.readdirSync(EXT_DIR).find((f) => f.toLowerCase() === name.toLowerCase());
    return hit ? path.join(EXT_DIR, hit) : '';
  } catch {
    return '';
  }
}

function extVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'package.json'), 'utf8')).version || '';
  } catch {
    return '';
  }
}

/** The release date of a version, from its "## <version> — YYYY-MM-DD" heading in the bundled changelog. */
function releaseDate(changelog, version) {
  if (!changelog || !version) return '';
  const v = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`^## ${v} — (\\d{4}-\\d{2}-\\d{2})\\s*$`, 'm').exec(changelog);
  return m ? m[1] : '';
}

/** "Updated today / yesterday / N days ago" for 10 days after a release (fresh), then "Updated 26 Nov 2026". */
function updatedLabel(date, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m) return null;
  const released = new Date(+m[1], +m[2] - 1, +m[3]);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.max(0, Math.round((today - released) / DAY_MS)); // round: a day can be 23 or 25 hours
  if (days === 0) return { fresh: true, text: 'Updated today' };
  if (days === 1) return { fresh: true, text: 'Updated yesterday' };
  if (days <= 10) return { fresh: true, text: `Updated ${days} days ago` };
  const when = released.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return { fresh: false, text: `Updated ${when}` };
}

/** A new GitHub issue with the extension, editor and system versions filled in. Never accounts, emails or folders. */
function issueUrl(version = extVersion()) {
  const body = [
    '**What happened?**',
    '',
    '',
    '**What did you expect?**',
    '',
    '',
    '---',
    `Extension: ${version || 'unknown'}`,
    `Editor: ${vscode.env.appName} ${vscode.version}`,
    `System: ${process.platform} ${os.release()} (${process.arch})`,
  ].join('\n');
  return `${HELP_URLS.issues}?body=${encodeURIComponent(body)}`;
}

/** A bundled Markdown file (README or changelog), shown inside the editor. */
function showBundled(file) {
  const p = bundledFile(file);
  return p && vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(p));
}

async function openHelp(what) {
  if (what === 'readme') {
    // The extension's own page in the editor shows the README; fall back to the bundled file.
    try {
      await vscode.commands.executeCommand('extension.open', EXT_ID);
    } catch {
      await showBundled('README.md');
    }
  } else if (what === 'changelog') {
    await showBundled('CHANGELOG.md');
  } else if (what === 'issue') {
    await vscode.env.openExternal(vscode.Uri.parse(issueUrl(), true));
  } else if (what === 'rate') {
    await rateExtension();
  } else if (SETTINGS_PAGES.includes(what)) {
    await vscode.commands.executeCommand('claudeMultiAccount.openDashboard', what);
  } else if (what === 'github') {
    await vscode.env.openExternal(vscode.Uri.parse(HELP_URLS.github, true));
  } else if (what === 'coffee') {
    await vscode.env.openExternal(vscode.Uri.parse(HELP_URLS.coffee, true));
  }
}

// ---------- usage alerts and sign-in expiry ----------

const HOUR_MS = 60 * 60 * 1000;
const ALERT_LEVELS = [50, 80, 100];
// 50% is off unless turned on in Settings: nothing needs doing that early, and fewer pop-ups keep the 100% one noticed.
const DEFAULT_ALERT_LEVELS = [80, 100];

/**
 * Anthropic's holiday offer: use counts half towards the 5-hour and weekly limits. The numbers Claude Code gives already
 * include it, so this only marks the cards, and stops by itself. Enterprise is left out: only some of those plans have it.
 */
const DOUBLE_USE = { from: Date.UTC(2026, 11, 21, 19), to: Date.UTC(2027, 0, 4, 0), plans: ['Pro', 'Max', 'Ultra', 'Team'] };
const doubleUntil = (plan, now = Date.now()) => (now >= DOUBLE_USE.from && now < DOUBLE_USE.to && DOUBLE_USE.plans.includes(plan) ? DOUBLE_USE.to : 0);

/**
 * What an account card shows: the 5-hour and weekly limits from the saved /usage copy (no network). A limit whose
 * reset time has passed reads 0%, because Claude Code has not saved the new window yet.
 */
function cardUsage(acc, info) {
  if (!info.signedIn) return null;
  const u = usageOf(acc, info);
  if (!u) return null;
  const show = (l) => {
    if (!l) return null;
    const group = limitGroup(l.kind);
    const t = Date.parse(l.resetsAt);
    const over = !isNaN(t) && t <= Date.now();
    const percent = over ? 0 : Math.max(0, Math.min(100, shownPct(l)));
    const out = { percent, resetsAt: over ? '' : l.resetsAt, level: fullLevel(percent) };
    const pace = group === 'weekly' && !over ? weeklyPace(l.percent, l.resetsAt) : null;
    return pace ? { ...out, pace: pace.pace, time: pace.time } : out;
  };
  const fiveOf = u.limits.find((l) => limitGroup(l.kind) === 'fiveHour');
  const weekOf = u.limits.find((l) => l.kind === 'seven_day' || l.kind === 'weekly_all');
  const five = show(fiveOf);
  const weekly = show(weekOf);
  // One model's weekly limit (Fable's), or a limit the whole team shares.
  const others = u.limits.filter((l) => l !== fiveOf && l !== weekOf && limitGroup(l.kind)).map((l) => ({ ...show(l), name: cardLimitName(l), team: /^team_/.test(l.kind) }));
  const double = doubleUntil(info.plan);
  for (const l of [five, weekly]) if (l && double) l.double = double;
  return five || weekly || others.length ? { five, weekly, others } : null;
}

/** Why a card has no limits to show, when that is known: a plan billed by use, an API key or a cloud provider. */
function noLimitsNote(acc, info) {
  const how = (loginState.get(acc.id) || {}).signedInWith;
  if (how && how.value !== 'Claude subscription') return 'Usage limits belong to Claude subscriptions. This account signs in another way.';
  const u = usageOf(acc, info);
  return u && !u.limits.length ? 'Claude Code gives no usage limits for this plan.' : '';
}

/** What a limit runs on: the 5-hour session, a week or (a shared team limit) a day. */
const limitGroup = (kind) =>
  /^(session|five_hour)$/.test(kind || '') ? 'fiveHour' : /^(weekly|seven_day|team_weekly)/.test(kind || '') ? 'weekly' : kind === 'team_daily' ? 'daily' : '';
/** The alert setting of a limit: a team's daily limit goes with the weekly ones. */
const alertGroup = (kind) => limitGroup(kind).replace('daily', 'weekly');

/** "5-hour limit", "weekly limit", "weekly Opus limit". */
function limitName(l) {
  if (limitGroup(l.kind) === 'fiveHour') return '5-hour limit';
  if (limitGroup(l.kind) === 'daily') return 'team daily limit';
  const scope = (/^Current week \((.+)\)$/.exec(l.label) || [])[1];
  return !scope || scope === 'all models' ? 'weekly limit' : `weekly ${scope} limit`;
}

function alertSettings() {
  const c = vscode.workspace.getConfiguration('claudeMultiAccount');
  const levels = c.get('alerts.levels');
  return {
    fiveHour: c.get('alerts.fiveHourLimit') !== false,
    weekly: c.get('alerts.weeklyLimit') !== false,
    levels: Array.isArray(levels) ? ALERT_LEVELS.filter((l) => levels.includes(l)) : DEFAULT_ALERT_LEVELS,
    signIn: c.get('alerts.signInExpiry') !== false,
    sessionReset: c.get('alerts.sessionReset') !== false,
    fastUse: c.get('alerts.fastUse') === true,
  };
}

/**
 * Decides whether a limit has crossed a new level. `prev` is what was shown for this limit before:
 * { resetsAt, level }. One notification per level and limit window: a new window (another reset
 * time, or usage dropping well below what was shown) starts again. Returns the level to show (0 for
 * none) and the record to keep.
 */
function nextLimitAlert(limit, levels, prev, now = Date.now()) {
  const t = Date.parse(limit.resetsAt || '');
  if (t && t <= now) return { level: 0, record: prev }; // already reset: the saved number is old
  const p = prev && Date.parse(prev.resetsAt || '');
  const sameWindow = !!prev && (t && p ? Math.abs(t - p) < 30 * 60000 : !t && !p) && limit.percent + 5 >= prev.level;
  const done = sameWindow ? prev.level : 0;
  const hit = levels.filter((l) => limit.percent >= l).reduce((a, b) => Math.max(a, b), 0);
  if (hit > done) return { level: hit, record: { resetsAt: limit.resetsAt || '', level: hit } };
  return { level: 0, record: sameWindow ? prev : { resetsAt: limit.resetsAt || '', level: 0 } };
}

/** The notifications, in one place, so Try it in Settings shows the same words: { show, text, buttons }. */
const ALERTS = {
  limit: (label, level, name) => ({
    show: level >= 100 ? 'showErrorMessage' : level >= 80 ? 'showWarningMessage' : 'showInformationMessage',
    text: level >= 100 ? `${label} has reached its ${name}.` : `${label} has used ${level}% of its ${name}.`,
    buttons: ['Switch account', 'Not now'],
  }),
  reset: (label, name, active) => ({ show: 'showInformationMessage', text: `${label}'s ${name} has reset. You can use it again.`, buttons: active ? [] : [`Switch to ${label}`] }),
  fast: (label, used, times, runsOut) => ({ show: 'showWarningMessage', text: `${label} used ${used}% of its week in the last hour, about ${times} times your usual.${runsOut}`, buttons: ['Open Usage'] }),
  signIn: (label) => ({ show: 'showWarningMessage', text: `${label}'s sign-in expires tomorrow. Sign in again to keep using it.`, buttons: ['Sign in again', 'Not now'] }),
  pin: (label, now) => ({ show: 'showInformationMessage', text: `This project is pinned to "${label}", but Claude is using ${now ? `"${now}"` : 'another account'}. Switch to "${label}"?`, buttons: ['Switch', 'Not now'] }),
};
const notify = ({ show, text, buttons }) => vscode.window[show](text, ...buttons);

/** Examples on screen now, so clicking Try it twice doesn't stack the same one. */
const examples = new Set();
/** Try it: the notification of one setting, marked as an example. Its buttons only close it. */
async function showExample(key) {
  const accounts = getAccounts();
  const active = activeAccount(accounts);
  const me = active ? active.label : 'Work';
  const other = accounts.find((a) => a !== active);
  const level = alertSettings().levels[0] || 80;
  const make = {
    fiveHour: () => ALERTS.limit(me, level, '5-hour limit'),
    weekly: () => ALERTS.limit(me, level, 'weekly limit'),
    signIn: () => ALERTS.signIn(me),
    sessionReset: () => ALERTS.reset(me, resetName('five_hour'), true),
    fastUse: () => ALERTS.fast(me, 12, 4, ''),
    pinReminder: () => ALERTS.pin(other ? other.label : 'Personal', me),
  };
  if (!Object.prototype.hasOwnProperty.call(make, key) || examples.has(key)) return;
  examples.add(key);
  try {
    const n = make[key]();
    await notify({ ...n, text: `Example: ${n.text}` });
  } finally {
    examples.delete(key);
  }
}

/** Shows a notification when the active account's usage crosses a level picked in Settings. */
function checkLimitAlerts() {
  // Only the focused window, so several open windows don't all show the same alert.
  if (!memento || !vscode.window.state.focused) return;
  const acc = activeAccount();
  const info = acc && accountInfo(acc);
  const usage = info && info.signedIn ? usageOf(acc, info) : undefined;
  if (!usage) return;
  const s = alertSettings();
  const fired = memento.get('alerts.fired') || {};
  const mine = { ...(fired[acc.id] || {}) };
  let changed = false;
  for (const l of usage.limits) {
    const group = alertGroup(l.kind);
    const key = l.key || l.kind;
    if (!group || !s[group] || !s.levels.length) continue;
    const { level, record } = nextLimitAlert(l, s.levels, mine[key]);
    if (record !== mine[key]) {
      mine[key] = record;
      changed = true;
    }
    if (!level) continue;
    notify(ALERTS.limit(acc.label, level, limitName(l))).then((pick) => pick === 'Switch account' && vscode.commands.executeCommand('claudeMultiAccount.switch'));
  }
  if (changed) memento.update('alerts.fired', { ...fired, [acc.id]: mine });
}

// ---------- smart alerts ----------

/** How late a reset may still be announced (VS Code may have been closed when it happened). */
const RESET_LATE_MS = 12 * HOUR_MS;

/**
 * Session reset: `prev` keeps, per limit kind, the reset time of a limit last seen full ({kind: ms}). Limits at
 * 100% are added; those whose reset time has passed are returned in `due` (once) and dropped.
 */
function resetAlerts(prev, limits, now = Date.now()) {
  const record = { ...(prev || {}) };
  for (const l of limits || []) {
    const at = Date.parse(l.resetsAt);
    if (limitGroup(l.kind) && l.percent >= 100 && at > now) record[l.key || l.kind] = at;
  }
  const due = [];
  for (const [kind, at] of Object.entries(record)) {
    if (at > now) continue;
    if (now - at < RESET_LATE_MS) due.push(kind);
    delete record[kind];
  }
  return { record, due };
}

/** Name of a limit kind for the reset notification ("5-hour limit", "weekly Opus limit"). */
const resetName = (key) => {
  const [kind, scope] = key.split(/:(.*)/s);
  return limitName({ kind, label: limitLabel(kind, scope) });
};

let showUsageFor = () => undefined;

/**
 * Smart alerts, every minute in the focused window, for every signed-in account (not only the active one):
 * a limit that ran out has reset, and weekly use far above the account's usual pace (off by default).
 */
function checkSmartAlerts(now = Date.now()) {
  if (!memento || !vscode.window.state.focused) return;
  const s = alertSettings();
  const { accounts, infos, duplicateOf } = snapshot();
  const active = activeAccount(accounts);
  const full = memento.get('alerts.full') || {};
  const fastDay = memento.get('alerts.fastUse') || {};
  let fullChanged = false;
  let fastChanged = false;
  for (const a of accounts) {
    const info = infos.get(a.id);
    if (!info.signedIn || duplicateOf.has(a.id)) continue;
    const usage = usageOf(a, info);
    const { record, due } = resetAlerts(full[a.id], usage ? usage.limits : [], now);
    if (JSON.stringify(record) !== JSON.stringify(full[a.id] || {})) {
      full[a.id] = record;
      fullChanged = true;
    }
    if (s.sessionReset) {
      for (const kind of due) {
        const n = ALERTS.reset(a.label, resetName(kind), a === active);
        notify(n).then((pick) => pick && pick === n.buttons[0] && useAccount(findAccount(a.id)));
      }
    }
    if (s.fastUse && fastDay[a.id] !== dayKey(now)) {
      let fast;
      try {
        fast = history.fastUse(history.readingsOf(a.id), now);
      } catch {
        fast = null;
      }
      if (fast) {
        fastDay[a.id] = dayKey(now);
        fastChanged = true;
        const when = fast.runsOutAt ? resetShort(new Date(fast.runsOutAt).toISOString(), now) : '';
        const runsOut = when ? ` At this pace it runs out ${/^\d/.test(when) ? `at ${when}` : when}.` : '';
        notify(ALERTS.fast(a.label, fast.used, fast.times, runsOut)).then((pick) => pick === 'Open Usage' && showUsageFor(a.id));
      }
    }
  }
  if (fullChanged) memento.update('alerts.full', full);
  if (fastChanged) memento.update('alerts.fastUse', fastDay);
}

/** Local calendar day, for "at most once a day". */
const dayKey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/** True when a sign-in ends within a day and that end date has not been warned about yet. */
const expiryDue = (expiresAt, warnedFor, now = Date.now()) =>
  Number.isFinite(expiresAt) && expiresAt > now && expiresAt - now <= DAY_MS && warnedFor !== expiresAt;

/** The card says when the sign-in ends for its last 2 days; the notification comes on the last one. */
const EXPIRY_SOON_MS = 2 * DAY_MS;
const EXPIRY_CHECK_MS = 6 * HOUR_MS;
/** While a sign-in reads as run out, look again this often: it ends once Claude Code shows a later end date. */
const EXPIRED_RECHECK_MS = 10 * 60000;
/** id -> { expiresAt, loggedIn, checkedAt }: the CLI's last answer about each account's sign-in. Kept in globalState. */
const loginState = new Map();
let expiryRunning = false;
let expiryAgain = false;
let expiryTimer;

/** Loads the last answers saved by any window, so a run-out sign-in shows on the card as soon as VS Code opens. */
function loadLoginState() {
  const saved = (memento && memento.get('signIn.state')) || {};
  for (const [id, st] of Object.entries(saved)) {
    if (st && typeof st.checkedAt === 'number' && !loginState.has(id)) loginState.set(id, st);
  }
}

function saveLoginState() {
  if (!memento) return;
  const ids = new Set(getAccounts().map((a) => a.id));
  const out = {};
  for (const [id, st] of loginState) if (ids.has(id)) out[id] = st;
  memento.update('signIn.state', out);
}

/**
 * The sign-in has run out: Claude Code says signed out, or its `loginExpiresAt` had already passed when we
 * last asked. Claude Code keeps saying loggedIn: true after that time, so the date is the real signal. A
 * time that passed only since our last answer is not enough (Claude may have renewed it meanwhile): that
 * case is asked again at once. The state stays until a later answer shows a new end date or a sign-in.
 */
const ranOut = (st) => !!st && (st.loggedIn === false || (st.expiresAt > 0 && st.checkedAt >= st.expiresAt));

/**
 * True when the CLI should be asked about this account now. With a saved end date nothing is asked while
 * it is more than 2 days away: only once when the last 2 days start (for the card) and once when the last day
 * starts (for the warning), each also to pick up a renewed date, and again when the time passes. Accounts with no date (API keys, older Claude Code) keep the 6-hour round.
 */
function expiryCheckDue(st, now = Date.now()) {
  if (!st) return true; // a new account, or a new install
  if (ranOut(st)) return now - st.checkedAt >= EXPIRED_RECHECK_MS;
  if (!(st.expiresAt > 0)) return now - st.checkedAt >= EXPIRY_CHECK_MS;
  if (st.expiresAt <= now) return true; // passed since the last answer: confirm now
  return [EXPIRY_SOON_MS, DAY_MS].some((ms) => st.expiresAt - now <= ms && st.checkedAt < st.expiresAt - ms);
}

/** The next time expiryCheckDue() turns true because of a saved end date: the start of its last 2 days or last day, or the end. */
function nextExpiryCheckAt(st, now = Date.now()) {
  if (!st || ranOut(st) || !(st.expiresAt > now)) return Infinity;
  return [EXPIRY_SOON_MS, DAY_MS].map((ms) => st.expiresAt - ms).find((t) => st.checkedAt < t && t > now) || st.expiresAt;
}

/** Sets a timer for the next saved end date (or its last 2 days or last day), so the overlay shows the moment a sign-in runs out. */
function scheduleExpiryCheck(now = Date.now()) {
  clearTimeout(expiryTimer);
  const next = Math.min(...[...loginState.values()].map((st) => nextExpiryCheckAt(st, now)));
  if (next === Infinity) return;
  expiryTimer = setTimeout(() => checkSignInExpiry({ force: true }), Math.min(next - now + 5000, 2 ** 31 - 1));
}

const PROVIDERS = { bedrock: 'Amazon Bedrock', vertex: 'Google Vertex AI', foundry: 'Microsoft Foundry' };
const KEY_SOURCES = { ANTHROPIC_API_KEY: 'ANTHROPIC_API_KEY is also set', apiKeyHelper: 'An apiKeyHelper setting is also set' };

/**
 * How an account signs in, from `claude auth status --json`: only what the CLI states outright, never a
 * guess. With a subscription and a key both found it names both, not which one Claude uses (that depends
 * on an approval only Claude sees). Anything else (apiKeyHelper alone, unknown values) gives undefined.
 */
function signedInWith(s) {
  if (!s || !s.loggedIn) return undefined;
  if (s.authMethod === 'claude.ai') {
    const src = typeof s.apiKeySource === 'string' && s.apiKeySource;
    return { value: 'Claude subscription', note: src ? KEY_SOURCES[src] || 'An API key is also set' : '' };
  }
  if (s.authMethod === 'api_key' && s.apiKeySource === 'ANTHROPIC_API_KEY') return { value: 'API key', note: 'From ANTHROPIC_API_KEY' };
  if (s.authMethod === 'third_party' && PROVIDERS[s.apiProvider]) return { value: PROVIDERS[s.apiProvider], note: '' };
  return undefined;
}

/** When the sign-in ends, for the card: only during its last 2 days, else 0. */
function endsSoon(st, now = Date.now()) {
  return st && !ranOut(st) && st.expiresAt > now && st.expiresAt - now <= EXPIRY_SOON_MS ? st.expiresAt : 0;
}

/** Signed in according to .claude.json, but the sign-in has run out (see ranOut()). */
function isExpired(acc, info = accountInfo(acc)) {
  return !!(info.signedIn && ranOut(loginState.get(acc.id)));
}

/**
 * Asks `claude auth status` when each signed-in account's sign-in ends: the card shows an overlay once
 * it has run out, and (if the setting is on) a notification warns a day before.
 */
async function checkSignInExpiry({ force = false } = {}) {
  if (!memento || (!force && !vscode.window.state.focused)) return;
  if (expiryRunning) {
    expiryAgain = expiryAgain || force; // a forced check during a run (a new sign-in) runs right after it
    return;
  }
  expiryRunning = true;
  let changed = false;
  try {
    for (const acc of getAccounts()) {
      if (pending.has(acc.id) || !accountInfo(acc).signedIn) continue;
      if (!expiryCheckDue(loginState.get(acc.id))) continue;
      const res = await runClaude(acc, ['auth', 'status', '--json']);
      let s;
      try {
        s = JSON.parse(res.stdout);
      } catch {
        continue;
      }
      const at = s && typeof s.loginExpiresAt === 'string' ? Date.parse(s.loginExpiresAt) : NaN;
      loginState.set(acc.id, {
        expiresAt: Number.isFinite(at) ? at : 0,
        loggedIn: !!(s && s.loggedIn),
        signedInWith: signedInWith(s),
        checkedAt: Date.now(),
      });
      changed = true;
      const warned = memento.get('alerts.expiryWarned') || {};
      if (!alertSettings().signIn || !(s && s.loggedIn) || !expiryDue(at, warned[acc.id])) continue;
      await memento.update('alerts.expiryWarned', { ...warned, [acc.id]: at });
      notify(ALERTS.signIn(acc.label)).then(async (pick) => {
        if (pick !== 'Sign in again') return;
        await vscode.commands.executeCommand('claudeMultiAccount.accounts.focus');
        const again = findAccount(acc.id);
        if (again) startLogin(again, { email: accountInfo(again).email || '' });
      });
    }
  } finally {
    expiryRunning = false;
    if (changed) {
      saveLoginState();
      refreshAll();
    }
    scheduleExpiryCheck();
    if (expiryAgain) {
      expiryAgain = false;
      checkSignInExpiry({ force: true });
    }
  }
}

// ---------- sidebar (webview) ----------

/** A view read the editor theme's colours: when they are new and in use, the status bar card is drawn again. */
function accentRead(m) {
  if (look.remember(memento, m) && look.current().colours === 'editor') refreshAll();
}

// The sidebar's views each have their own tooltip; when one opens, the others close (only one shows at a time).
const tipViews = new Set();
function closeOtherTips(from) {
  for (const p of tipViews) if (p !== from && p.view) p.view.webview.postMessage({ type: 'hideTip' });
}

class AccountsViewProvider {
  constructor(extensionUri, script = 'sidebar.js', title = 'Account Hub') {
    this.extensionUri = extensionUri;
    this.script = script;
    this.title = title;
    this.view = undefined;
  }

  resolveWebviewView(view) {
    this.view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const images = vscode.Uri.joinPath(this.extensionUri, 'images');
    view.webview.options = { enableScripts: true, localResourceRoots: [media, images] };
    view.webview.html = this.html(view.webview, media);
    tipViews.add(this);
    view.webview.onDidReceiveMessage((m) => (m && m.type === 'tipShown' ? closeOtherTips(this) : m && m.type === 'accent' ? accentRead(m) : this.onMessage(m)));
    view.onDidChangeVisibility(() => view.visible && this.post());
    view.onDidDispose(() => {
      this.view = undefined;
      tipViews.delete(this);
    });
  }

  state() {
    const { accounts, active, infos, duplicateOf } = snapshot();
    // Never during a sign-in: one thing at a time.
    const signingIn = [...pending.values()].some((p) => p.kind === 'login');
    const rating = ratingDue(ratingState()) && !signingIn;
    return {
      type: 'state',
      signIn: signInState(accounts),
      pinned: isPinned(),
      pinnedId: (pinnedAccount() || {}).id || '',
      listNotice,
      listNoticeAt,
      hasWorkspace: !!vscode.workspace.workspaceFolders,
      deps: { ...deps, cli: !!deps.cli },
      rating,
      tip: claudeTip(signingIn, rating),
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
          checking: isUnchecked(a),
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
          expiresAt: p && p.startedAt ? p.startedAt + LOGIN_TIMEOUT_MS : 0,
          deletable: canDeleteFolder(a),
          isDefault: !a.configDir,
          notice: notices.get(a.id) || null,
          again: !!(p && p.again),
          expired: !p && isExpired(a, info),
          endsAt: info.signedIn && !dup && !p ? endsSoon(loginState.get(a.id)) : 0,
          signedInWith: info.signedIn && !dup && !p && !isExpired(a, info) ? (loginState.get(a.id) || {}).signedInWith || null : null,
          usage: dup ? null : cardUsage(a, info),
          noLimits: dup || !info.signedIn ? '' : noLimitsNote(a, info),
        };
      }),
    };
  }

  post(message = this.state()) {
    if (!this.view) return;
    // The account count belongs to the Accounts view only.
    if (message.type === 'state' && message.accounts && this.script === 'sidebar.js') {
      // With nothing signed in the view shows its empty state, so the count is 0.
      const none = !message.accounts.some((a) => a.signedIn);
      this.view.description = none ? '0' : String(message.accounts.filter((a) => !(a.isNew && a.pending)).length);
      // While the view is open: a newer guide, at most once a day, may bring a new tip.
      if (!none && modelGuide && this.view.visible) modelGuide.refresh(() => (this.post(), tipChanged())).catch(() => {});
    }
    this.view.webview.postMessage(message.type === 'state' ? { ...message, look: look.current() } : message);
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
        return acc && removeAccount(acc, !!m.deleteFolder);
      case 'openTerminal':
        return acc && openTerminal(acc);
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
        if (m.id) setNotice(m.id);
        else listNotice = '';
        return this.post();
      case 'openUrl': {
        const p = acc && pending.get(acc.id);
        return p && p.url && safeUrl(p.url) && vscode.env.openExternal(vscode.Uri.parse(p.url, true));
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
      case 'openDashboard':
        return vscode.commands.executeCommand('claudeMultiAccount.openDashboard');
      case 'tipShow':
        return showTips();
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
      case 'rate':
        await rateExtension();
        this.post();
        return this.post({ type: 'rated' });
      case 'rateLater':
        await saveRating({ nextAt: Date.now() + RATING.laterDays * DAY_MS });
        return this.post();
      case 'rateNever':
        await saveRating({ done: true });
        return this.post();
      case 'pin':
        return pinProject(acc || undefined);
      case 'unpin':
        return unpinProject();
    }
  }

  html(webview, media) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const uri = (...p) => webview.asWebviewUri(vscode.Uri.joinPath(media, ...p));
    const { colours, mode } = look.current();
    return `<!DOCTYPE html>
<html lang="en" data-colours="${colours}" data-mode="${mode}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('sidebar.css')}">
<title>${this.title}</title>
</head>
<body data-logo="${webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'images', 'icon.png'))}">
<main id="app" aria-live="polite"></main>
<script nonce="${nonce}" src="${uri('look.js')}"></script>
<script nonce="${nonce}" src="${uri('icons.js')}"></script>
<script nonce="${nonce}" src="${uri('tooltips.js')}"></script>
<script nonce="${nonce}" src="${uri(this.script)}"></script>
</body>
</html>`;
  }
}

/**
 * "Usage" view: a chart of one account's use over time (Day, Week or Models), with the total below it and a
 * link to the dashboard's Usage page for the rest. Built from the readings in history.js and, for Models, Claude Code's own session files.
 */
/** The desktop app's own list of whose chat is whose, read again after a minute. */
let owners = { at: 0, list: null };
function desktopOwners() {
  if (!owners.list || Date.now() - owners.at > 60000) owners = { at: Date.now(), list: readOwners() };
  return owners.list;
}

/**
 * Where the Models view reads an account's sessions. The Claude desktop app always saves its sessions in the default
 * ~/.claude folder, whichever account it is signed in as (that account is the one in ~/.claude.json). So when the desktop
 * app is signed in to another account than the default folder's own, its sessions there belong to that account:
 * they are added to it and left out of the default folder's account. That is only the fallback: a chat the app lists for
 * an account always counts for that account (`owners`, see belongs() in desktop-chats.js), whoever is signed in now.
 */
function modelSources(acc, accounts = getAccounts()) {
  const list = sourcesBySignIn(acc, accounts);
  const uuid = (acc.profile && acc.profile.accountUuid) || '';
  const chats = uuid ? desktopOwners() : null;
  if (!chats || !chats.any) return list;
  const shared = path.join(HOME, '.claude');
  if (chats.has(uuid) && !list.some((s) => sameDir(s.folder, shared))) list.push({ folder: shared, only: [DESKTOP_ENTRY], known: true });
  return list.map((s) => ({ ...s, owners: chats, accountUuid: uuid }));
}

function sourcesBySignIn(acc, accounts) {
  const own = { folder: folderOf(acc) };
  const live = fileProfile({ id: '', label: '', configDir: '' });
  const desktop = live && live.accountUuid;
  const def = accounts.find((a) => !a.configDir);
  const defOwner = def && def.profile && def.profile.accountUuid;
  // Only when the default folder's own account is known and the desktop app names another one.
  if (!desktop || !defOwner || desktop === defOwner) return [own];
  if (def.id === acc.id) return [{ ...own, skip: [DESKTOP_ENTRY] }];
  if (acc.profile && acc.profile.accountUuid === desktop) return [own, { folder: folderOf(def), only: [DESKTOP_ENTRY] }];
  return [own];
}

class UsageViewProvider extends AccountsViewProvider {
  constructor(extensionUri) {
    super(extensionUri, 'usage.js', 'Claude Usage');
    /** What the view shows: the account picked (default: the active one), the view, and how far back. */
    this.sel = { id: '', view: 'week', offset: 0 };
    /** Models view: the last result per account and week, and the read in progress. */
    this.models = new Map();
    this.modelsReading = '';
  }

  resolveWebviewView(view) {
    super.resolveWebviewView(view);
    // Reset times and "updated … ago" drift, and Claude Code rewrites its cache while you work.
    const timer = setInterval(() => view.visible && this.post(), 60000);
    view.onDidDispose(() => clearInterval(timer));
  }

  /** Reads model use for a week in the background, then shows it. Kept for 5 minutes (current week) or for good (past weeks). */
  loadModels(acc, week, now) {
    const key = `${acc.id}:${week.reset}`;
    const hit = this.models.get(key);
    if (hit && (!week.current || now - hit.at < 5 * 60000)) return hit.data;
    if (this.modelsReading !== key) {
      this.modelsReading = key;
      history
        .modelsView(modelSources(acc), week.bounds)
        .catch(() => ({ total: 0, models: [], days: [] }))
        .then((data) => {
          this.models.set(key, { at: Date.now(), data });
          if (this.modelsReading === key) this.modelsReading = '';
          this.post();
        });
    }
    return hit ? hit.data : null;
  }

  state() {
    const { accounts, active, infos, duplicateOf } = snapshot();
    const anyIn = [...infos.values()].some((i) => i.signedIn);
    const usable = accounts.filter((a) => infos.get(a.id).signedIn && !duplicateOf.has(a.id));
    // The picker lists signed-in accounts in the same order as the Accounts view.
    const list = usable;
    let acc = list.find((a) => a.id === this.sel.id);
    if (!acc) {
      acc = active;
      this.sel = { ...this.sel, id: active ? active.id : '', offset: 0 };
    }
    if (!acc) return { type: 'state', account: null, anySignedIn: anyIn };
    const info = infos.get(acc.id);
    const base = {
      type: 'state',
      anySignedIn: anyIn,
      accounts: list.map((a) => ({ id: a.id, label: a.label, active: a === active })),
      view: this.sel.view,
      account: { id: acc.id, label: acc.label, signedIn: info.signedIn },
    };
    if (!info.signedIn) return base;
    const usage = usageOf(acc, info) || null;
    const now = Date.now();
    const readings = history.readingsOf(acc.id);
    const out = {
      ...base,
      now,
      usage: usage && {
        fetchedAt: usage.fetchedAt,
        updating: usageFetch.accountId === acc.id,
        noWeek: !usage.limits.some((l) => l.kind === 'seven_day' || l.kind === 'weekly_all'),
      },
    };
    const week = history.weekView(readings, this.sel.view === 'day' ? 0 : this.sel.offset, now);
    if (this.sel.view === 'day') {
      out.day = history.dayView(readings, this.sel.offset, now);
      out.week = week && { current: week.current, forecast: week.forecast, reset: week.reset };
    } else out.week = week;
    if (this.sel.view === 'models' && week) out.models = this.loadModels(acc, week, now);
    const shown = this.sel.view === 'day' ? out.day : week;
    if (shown) this.sel.offset = shown.offset;
    return out;
  }

  /** Refresh: fetches fresh usage for the account shown (the one picked, else the active one). */
  refresh() {
    refreshAll();
    refreshUsage(true, findAccount(this.sel.id) || activeAccount());
  }

  onMessage(m) {
    if (m.type === 'ready') return this.post();
    if (m.type === 'refresh') return this.refresh();
    // More details: the dashboard's Usage page, for the account shown here.
    if (m.type === 'details') return vscode.commands.executeCommand('claudeMultiAccount.openDashboard', 'usage', this.sel.id);
    if (m.type === 'pick' && typeof m.id === 'string') {
      this.sel = { ...this.sel, id: m.id, offset: 0 };
      return this.post();
    }
    if (m.type === 'view' && ['day', 'week', 'models'].includes(m.view)) {
      this.sel = { ...this.sel, view: m.view, offset: 0 };
      return this.post();
    }
    if (m.type === 'nav' && (m.dir === 1 || m.dir === -1)) {
      // ‹ goes back in time (a larger offset), › comes forward.
      this.sel = { ...this.sel, offset: Math.max(0, this.sel.offset + (m.dir === -1 ? 1 : -1)) };
      return this.post();
    }
  }
}

/** "Settings" view: the theme and a link to the dashboard's Extension settings, which writes through onMessage() too. */
class SettingsViewProvider extends AccountsViewProvider {
  constructor(extensionUri) {
    super(extensionUri, 'settings.js', 'Account Hub Settings');
    this.version = extVersion();
    let changelog = '';
    try {
      changelog = fs.readFileSync(bundledFile('CHANGELOG.md'), 'utf8');
    } catch {
      // no changelog: no badge
    }
    this.released = releaseDate(changelog, this.version);
  }

  state() {
    const c = vscode.workspace.getConfiguration('claudeMultiAccount');
    return {
      type: 'state',
      reload: c.get('reloadAfterSwitch') === 'always',
      terminal: c.get('terminalFollowsAccount') !== false,
      pinReminder: c.get('pinReminder') !== false,
      claudeName: { on: claudeName.isOn(), supported: claudeName.supported },
      alerts: alertSettings(),
      version: this.version,
      updated: updatedLabel(this.released),
    };
  }

  async onMessage(m) {
    if (m.type === 'ready') return this.post();
    if (m.type === 'open') return openHelp(m.what);
    if (m.type === 'try') return showExample(m.key);
    if (m.type !== 'set') return;
    if (m.key === 'colours') {
      if (look.COLOURS.includes(m.value)) await vscode.workspace.getConfiguration('claudeMultiAccount').update('appearance.colours', m.value, vscode.ConfigurationTarget.Global);
      return this.post();
    }
    if (typeof m.value !== 'boolean') return;
    if (m.key === 'claudeName') {
      await setClaudeName(m.value);
      return this.post();
    }
    const c = vscode.workspace.getConfiguration('claudeMultiAccount');
    const G = vscode.ConfigurationTarget.Global;
    const KEYS = { terminal: 'terminalFollowsAccount', pinReminder: 'pinReminder', fiveHour: 'alerts.fiveHourLimit', weekly: 'alerts.weeklyLimit', signIn: 'alerts.signInExpiry', sessionReset: 'alerts.sessionReset', fastUse: 'alerts.fastUse' };
    if (m.key === 'reload') await c.update('reloadAfterSwitch', m.value ? 'always' : 'ask', G);
    else if (Object.prototype.hasOwnProperty.call(KEYS, m.key)) await c.update(KEYS[m.key], m.value, G);
    else if (ALERT_LEVELS.includes(m.level)) {
      const now = alertSettings().levels;
      const next = ALERT_LEVELS.filter((l) => (l === m.level ? m.value : now.includes(l)));
      // The view keeps at least one level ticked; to stop usage alerts, untick both limits instead.
      if (next.length) await c.update('alerts.levels', next, G);
    }
    this.post();
  }
}

// ---------- avatars, quick pick ----------

/** Two letters: the first letters of the first two words, or the first two letters of a single word. */
function initialsOf(label) {
  const words = String(label).trim().split(/\s+/).map((w) => w.match(/[\p{L}\p{N}]/gu) || []).filter((w) => w.length);
  if (!words.length) return '?';
  return (words.length > 1 ? [words[0][0], words[1][0]] : words[0].slice(0, 2)).join('').toUpperCase();
}
const SVG_FONT = 'font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Ubuntu,sans-serif"';

/** Monochrome avatars from the design. Every account uses the outlined style; the active one is marked by its Active label instead. */
const AVATAR_STYLES = {
  dark: { bg: '#2e2c36', line: '#45424f', fg: '#e6e3ec' },
  light: { bg: '#ece6f8', line: '#ddd6e6', fg: '#2a2833' },
};
function avatarSvg(letters, style, size) {
  const r = size / 2;
  const font = size * 0.36;
  // Capitals are about 0.71 em tall: half of that below the middle centres them (dominant-baseline is not reliable in an <img>).
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${r}" cy="${r}" r="${r - 0.5}" fill="${style.bg}" stroke="${style.line}"/>` +
    `<text x="${r}" y="${(r + font * 0.355).toFixed(2)}" text-anchor="middle" ${SVG_FONT} font-size="${font.toFixed(1)}" font-weight="600" fill="${style.fg}">${escHtml(letters)}</text></svg>`
  );
}

/** The highest current limit, which is what the status bar shows: "Personal · 30%". */
function topLimit(usage) {
  if (!usage || !usage.limits.length) return undefined;
  const live = usage.limits.filter((l) => !l.resetsAt || Date.parse(l.resetsAt) > Date.now());
  if (!live.length) return undefined;
  return live.reduce((a, b) => (b.percent > a.percent ? b : a));
}

const sessionLimit = (usage) => usage && usage.limits.find((l) => /session/i.test(l.label));
/** The weekly limit for all models, when it is still current. */
const weeklyLimit = (usage) =>
  usage && usage.limits.find((l) => (l.kind === 'seven_day' || l.kind === 'weekly_all') && (!l.resetsAt || Date.parse(l.resetsAt) > Date.now()));

const pickAccount = async (placeHolder) => {
  const { accounts, active, infos, duplicateOf } = snapshot();
  const items = accounts.map((a) => {
    const info = infos.get(a.id);
    const dup = duplicateOf.get(a.id);
    let right = '';
    if (a === active) right = 'Active';
    else if (dup) right = `Same email as ${dup.label}`;
    else if (!info.signedIn) right = 'Not signed in';
    else {
      const u = usageOf(a, info);
      const w = weeklyLimit(u);
      const s = sessionLimit(u);
      // Once the weekly limit is used up, the 5-hour % says nothing useful.
      if (w && w.percent >= 100) right = ['Weekly limit reached', resetText(w.resetsAt).replace(/^Resets/, 'resets')].filter(Boolean).join(' · ');
      else if (s) right = `Session ${shownPct(s)}%`;
      else if (w) right = `Week ${shownPct(w)}%`;
    }
    const org = info.org && !isPersonalOrg(info) ? info.org : '';
    return {
      label: a.label,
      description: [info.plan ? `(${info.plan})` : '', info.signedIn ? [info.email, org].filter(Boolean).join(' · ') : '', right].filter(Boolean).join('  ·  '),
      acc: a,
    };
  });
  items.push(
    { label: '', kind: vscode.QuickPickItemKind.Separator },
    { label: 'Add account…', description: 'Opens your browser', iconPath: new vscode.ThemeIcon('add'), command: 'claudeMultiAccount.add' },
    { label: 'Manage accounts…', description: 'Rename, sign out, remove', iconPath: new vscode.ThemeIcon('settings'), command: 'claudeMultiAccount.manage' }
  );
  const pick = await vscode.window.showQuickPick(items, { placeHolder, matchOnDescription: true });
  if (pick && pick.command) {
    vscode.commands.executeCommand(pick.command);
    return undefined;
  }
  return pick && pick.acc;
};

// ---------- status bar hover ----------

const escHtml = (v) =>
  String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Short names beside the rings: "Session", "Week", "Week (Opus)". */
const shortLimit = (label) =>
  label.replace(/^Current session$/, 'Session').replace(/^Current week \(all models\)$/, 'Week').replace(/^Current week/, 'Week');

/** Every time is am/pm ("5:29 pm"), whatever the system's clock setting. */
function clock(t) {
  const d = new Date(t);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

function resetText(iso) {
  const t = Date.parse(iso);
  if (!iso || isNaN(t)) return '';
  const d = t - Date.now();
  if (d <= 0) return 'Reset since saved';
  const time = clock(t);
  if (d < 5 * 3600000) {
    const h = Math.floor(d / 3600000);
    const m = Math.max(1, Math.round((d % 3600000) / 60000));
    return `Resets in ${h ? `${h} hr ` : ''}${m} min`;
  }
  if (new Date(t).toDateString() === new Date().toDateString()) return `Resets ${time}`;
  return `Resets ${new Date(t).toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

/** Under 2 hours the status bar counts down to the reset instead of giving the time. */
const COUNTDOWN_MS = 2 * 3600000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The status bar's reset time: "in 15 min" under 2 hours, then "5:30 pm" today, "tomorrow 5:30 pm", "Sun 5:30 pm" this week, "13 Dec" later. */
function resetShort(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!iso || isNaN(t)) return '';
  if (t > now && t - now < COUNTDOWN_MS) {
    const mins = Math.ceil((t - now) / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `in ${[h ? `${h} hr` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')}`;
  }
  const day = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((day(t) - day(now)) / 86400000);
  const d = new Date(t);
  if (days <= 0) return clock(t);
  if (days === 1) return `tomorrow ${clock(t)}`;
  if (days <= 6) return `${WEEKDAYS[d.getDay()]} ${clock(t)}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The status bar's name for a limit: "5h", "week", "Opus week". */
function limitShortName(l) {
  if (limitGroup(l.kind) === 'fiveHour') return '5h';
  if (limitGroup(l.kind) === 'daily') return 'team day';
  const scope = (/^Current week \((.+)\)$/.exec(l.label) || [])[1];
  return !scope || scope === 'all models' ? 'week' : `${scope} week`;
}

/** What the status bar shows after the account name for its highest limit: "5h 42%", or "week limit · resets Sun 5:30 pm" once reached. */
function statusUsage(top, now = Date.now()) {
  if (!(top.percent >= 100)) return `${limitShortName(top)} ${shownPct(top)}%`;
  const reset = resetShort(top.resetsAt, now);
  return `${limitShortName(top)} limit${reset ? ` · resets ${reset}` : ''}`;
}

/** How full a limit looks, for the colour of its bar and ring: '' (lilac) under 75%, then warm, peach from 90%, pale red at 100%. */
function fullLevel(percent) {
  const p = Number(percent) || 0;
  return p >= 100 ? 'full' : p >= 90 ? 'hot' : p >= 75 ? 'warm' : '';
}

const WEEK_MS = 7 * 86400000;
/** Pace shows from a day into the week: before that a single session reads as far ahead. */
const PACE_FROM_MS = 86400000;
/** Within this many points of the time gone, use is "on pace". */
const PACE_MARGIN = 5;

/**
 * Weekly pace: the % used against the share of the week that has passed (`time`, 0–100, where the tick goes).
 * 'ahead' means it will run out before the reset at this rate. Only for weekly limits; none once reached.
 */
function weeklyPace(percent, resetsAt, now = Date.now()) {
  const t = Date.parse(resetsAt);
  const p = Number(percent) || 0;
  if (!resetsAt || isNaN(t) || t <= now || p >= 100) return null;
  const gone = WEEK_MS - (t - now);
  if (gone < PACE_FROM_MS) return null;
  const time = Math.min(100, (gone / WEEK_MS) * 100);
  const d = p - time;
  return { time: Math.round(time * 10) / 10, pace: d > PACE_MARGIN ? 'ahead' : d < -PACE_MARGIN ? 'under' : 'on' };
}
const PACE_TEXT = { under: 'Under pace', on: 'On pace', ahead: 'Ahead of pace' };

/** The card's reset line: "Resets in 1 hr 36 min" under 5 hours, "Resets today · 5:30 pm", "Resets Tue 15 Dec · 8:59 pm". */
function cardResetText(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!iso || isNaN(t)) return '';
  const d = t - now;
  if (d <= 0) return 'Reset since saved';
  if (d < 5 * 3600000) {
    const mins = Math.max(1, Math.ceil(d / 60000));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `Resets in ${[h && `${h} hr`, m && `${m} min`].filter(Boolean).join(' ')}`;
  }
  const day = new Date(t);
  if (day.toDateString() === new Date(now).toDateString()) return `Resets today · ${clock(t)}`;
  return `Resets ${WEEKDAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]} · ${clock(t)}`;
}

/** The card's name for a limit: "5-hour session", "Weekly limit", "Weekly Opus limit". */
function cardLimitName(l) {
  const g = limitGroup(l.kind);
  if (g === 'fiveHour') return '5-hour session';
  if (g === 'daily') return 'Team daily limit';
  const scope = (/^Current week \((.+)\)$/.exec(l.label) || [])[1];
  if (g === 'weekly') return !scope || scope === 'all models' ? 'Weekly limit' : `Weekly ${scope} limit`;
  return shortLimit(l.label || '');
}

function agoText(ms) {
  const d = Date.now() - ms;
  if (!ms || d < 60000) return 'just now';
  if (d < 3600000) return `${Math.round(d / 60000)} min ago`;
  if (d < 86400000) return `${Math.round(d / 3600000)} hr ago`;
  return `${Math.round(d / 86400000)} days ago`;
}

/**
 * Colours for the hover image, which cannot use theme variables: picked from the theme kind, with the theme's own accent
 * when the Theme setting says so (src/look.js). Light or dark always follows the editor, because the card lies on its hover box.
 */
function hoverInk() {
  const base = baseInk();
  const c = look.accent(memento);
  if (!c) return base;
  const plain = base.theme === 'light' ? { track: '#e4e4e4', box: '#fafafa', edge: '#e0e0e0', line: '#e0e0e0' } : { track: '#3a3a3a', box: '#262626', edge: '#3c3c3c', line: '#3c3c3c' };
  const avatar = { bg: c.fill, line: plain.edge, fg: base.ink };
  return { ...base, ...plain, avatar, bar: { ...base.bar, '': c.line }, soft: c.fill, softInk: base.ink, button: c.accent, onButton: c.fg };
}
function baseInk() {
  const kind = vscode.window.activeColorTheme ? vscode.window.activeColorTheme.kind : 2;
  const light = kind === 1 || kind === 4; // Light, HighContrastLight
  return light
    ? {
        theme: 'light', ink: '#2a2833', muted: '#6e6a78', line: '#e7e1da', track: '#e9e3f5',
        bar: { '': '#9c88c4', warm: '#c98a4b', hot: '#d4703f', full: '#c4493a' }, pace: { under: '#2e6b45', on: '#6e6a78', ahead: '#d4703f' },
        box: '#faf8fd', edge: '#e4deee', soft: '#f3eefb', softInk: '#5e4f80', button: '#7f62c4', onButton: '#ffffff',
      }
    : {
        theme: 'dark', ink: '#e6e3ec', muted: '#9a97a3', line: '#2c2b31', track: '#2c2b31',
        bar: { '': '#b9a7d9', warm: '#e6b98c', hot: '#f4a27e', full: '#ef8f86' }, pace: { under: '#8fd3a8', on: '#9a97a3', ahead: '#f4a27e' },
        box: '#262529', edge: '#36343d', soft: '#2f2b3a', softInk: '#d6cceb', button: '#b9a7d9', onButton: '#1f1c28',
      };
}

/** The design's 16 px icons (media/icons.js), for drawing into the hover image. Read once. */
let iconCache;
function iconPaths() {
  if (iconCache) return iconCache;
  try {
    const src = fs.readFileSync(path.join(__dirname, '..', 'media', 'icons.js'), 'utf8');
    iconCache = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
  } catch {
    iconCache = {};
  }
  return iconCache;
}
const PLAN_ICON_NAMES = { free: 'plan-free', pro: 'plan-pro', max: 'plan-max', ultra: 'plan-ultra', team: 'plan-team', enterprise: 'plan-enterprise' };
/** Text width for placing the plan glyph before its name, from rough per-letter widths of the system UI font at weight 500. */
const planTextWidth = (text, size) =>
  [...String(text)].reduce((w, ch) => w + (/[ilj.,']/.test(ch) ? 0.27 : /[frt]/.test(ch) ? 0.38 : /[mw]/.test(ch) ? 0.86 : /[MW]/.test(ch) ? 0.9 : /[A-Z]/.test(ch) ? 0.66 : 0.57), 0) * size;
/** An icon as a nested SVG at (x, y), tinted through currentColor. */
function iconSvg(name, x, y, size, color) {
  const body = iconPaths()[name];
  return body ? `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" color="${color}">${body}</svg>` : '';
}

const clip = (text, max) => {
  const t = String(text);
  return [...t].length > max ? `${[...t].slice(0, max - 1).join('')}…` : t;
};

/** The two lines under a ring: when the limit resets, then the time, the weekly pace or that it is reached. */
function ringNotes(l, t, now = Date.now()) {
  const at = Date.parse(l.resetsAt || '');
  if (isNaN(at)) return [Number(l.percent) > 0 ? '' : 'Not started', null];
  if (at <= now) return ['Reset since saved', null];
  const soon = at - now < 5 * 3600000;
  const first = soon ? cardResetText(l.resetsAt, now) : `Resets ${resetShort(l.resetsAt, now).replace(/^tomorrow/, WEEKDAYS[new Date(at).getDay()])}`; // half a card wide: "Tue", not "tomorrow"
  if ((Number(l.percent) || 0) >= 100) return [first, { text: 'Limit reached', color: t.bar.full, dot: true }];
  const pace = limitGroup(l.kind) === 'weekly' ? weeklyPace(l.percent, l.resetsAt, now) : null;
  if (pace) return [first, { text: PACE_TEXT[pace.pace], color: t.pace[pace.pace], dot: true }];
  const d = new Date(at);
  return [first, { text: soon ? `at ${clock(at)}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`, color: t.muted }];
}

const CARD_WIDTH = 272;
/** VS Code's hover box adds about 4 px above and 8 px at the sides; the card and the buttons top the sides up to 12 px. */
const CARD_SIDE = 4;
const svgImage = (w, h, body) => ({
  uri: `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`).toString('base64')}`,
  width: w,
  height: h,
});
const svgText = (x, y, size, text, fill, weight = 400, anchor = 'start') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" ${SVG_FONT} font-size="${size}" font-weight="${weight}" fill="${fill}">${escHtml(text)}</text>`;

/**
 * The hover card, drawn as one SVG: avatar, name, email and plan; then the first two limits side by side, each a ring with its name,
 * reset time and pace; any other limit as a bar below. Rings and bars are coloured by how full they are (fullLevel).
 * Text is placed by explicit baselines: an <img> SVG does not centre reliably with dominant-baseline.
 */
function hoverCard(acc, info, limits, footer) {
  const t = hoverInk();
  const W = CARD_WIDTH;
  const GAP = 10;
  const BOX = 138;
  const parts = [avatarSvg(initialsOf(acc.label), t.avatar || AVATAR_STYLES[t.theme], 24).replace('<svg ', '<svg x="0" y="2" ')];

  const plan = info.plan ? clip(info.plan, 12) : '';
  const pill = plan ? Math.ceil(planTextWidth(plan, 10) * 1.06 + 33) : 0;
  if (plan) {
    const glyph = PLAN_ICON_NAMES[plan.toLowerCase()];
    parts.push(
      `<rect x="${W - pill}" y="4" width="${pill}" height="19" rx="9.5" fill="${t.soft}"/>`,
      glyph ? iconSvg(glyph, W - pill + 7, 7, 13, t.softInk) : '',
      svgText(W - 9, 17.2, 10, plan, t.softInk, 600, 'end')
    );
  }
  const sub = [info.email, info.org && !isPersonalOrg(info) ? info.org : ''].filter(Boolean).join(' · ');
  const room = W - 34 - (pill ? pill + 8 : 0);
  parts.push(svgText(34, 12, 13, clip(acc.label, Math.floor(room / 7.8)), t.ink, 600), svgText(34, 26, 10.5, clip(sub, Math.floor(room / 6.2)), t.muted));

  // What is left of a limit whose reset has passed since it was saved: nothing used yet.
  const used = (l) => (l.resetsAt && Date.parse(l.resetsAt) <= Date.now() ? 0 : Math.max(0, shownPct(l)));
  let y = 28;
  const rings = limits.slice(0, 2);
  if (rings.length) {
    y += 14;
    const bw = rings.length === 2 ? (W - GAP) / 2 : W;
    rings.forEach((l, i) => {
      const x = i * (bw + GAP);
      const cx = x + bw / 2;
      const cy = y + 48;
      const r = 32;
      const round = 2 * Math.PI * r;
      const raw = used(l);
      const pct = Math.min(100, raw);
      const [first, second] = ringNotes(l, t);
      parts.push(
        `<rect x="${x + 0.5}" y="${y + 0.5}" width="${bw - 1}" height="${BOX - 1}" rx="9" fill="${t.box}" stroke="${t.edge}"/>`,
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${t.track}" stroke-width="8"/>`,
        pct > 0 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${t.bar[fullLevel(raw)]}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${((round * pct) / 100).toFixed(1)} ${round.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>` : '',
        svgText(cx, cy + 6, 17, `${pct}%`, t.ink, 600, 'middle'),
        svgText(cx, y + 101, 11, clip(cardLimitName(l), 20), t.ink, 600, 'middle'),
        svgText(cx, y + 115, 10, first, t.muted, 400, 'middle')
      );
      if (second) {
        const half = (planTextWidth(second.text, 9.5) * 0.92) / 2;
        parts.push(
          second.dot ? `<circle cx="${(cx - half - 2).toFixed(1)}" cy="${y + 125.5}" r="2.5" fill="${second.color}"/>` : '',
          svgText(second.dot ? (cx + 5).toFixed(1) : cx, y + 129, 9.5, second.text, second.color, 500, 'middle')
        );
      }
    });
    y += BOX;
  }
  limits.slice(2).forEach((l) => {
    const raw = used(l);
    const pct = Math.min(100, raw);
    y += 8;
    parts.push(
      `<rect x="0.5" y="${y + 0.5}" width="${W - 1}" height="37" rx="9" fill="${t.box}" stroke="${t.edge}"/>`,
      svgText(12, y + 16, 10.5, clip(cardLimitName(l), 24), t.ink, 600),
      svgText(12, y + 29, 9.5, ringNotes(l, t)[0], t.muted),
      `<rect x="146" y="${y + 16}" width="74" height="6" rx="3" fill="${t.track}"/>`,
      pct > 0 ? `<rect x="146" y="${y + 16}" width="${Math.max(6, (74 * pct) / 100).toFixed(1)}" height="6" rx="3" fill="${t.bar[fullLevel(raw)]}"/>` : '',
      svgText(W - 12, y + 24, 13, `${pct}%`, t.ink, 600, 'end')
    );
    y += 38;
  });
  if (footer) {
    const icon = footer.startsWith('Updated') ? iconSvg('history', 0, y + 8, 11, t.muted) : '';
    parts.push(icon, svgText(icon ? 15 : 0, y + 17, 10, clip(footer, 46), t.muted));
    y += 19;
  }
  return svgImage(W + CARD_SIDE * 2, y + 9, `<g transform="translate(${CARD_SIDE} 8)">${parts.join('')}</g>`);
}

/**
 * The row under the card: a filled button for the dashboard's Usage page, then Switch, Refresh and Settings as icons. A hover allows no
 * buttons, so each is an image inside a command link; the space between them is part of the images.
 */
function hoverButtons(acc, canSwitch) {
  const t = hoverInk();
  const H = 28;
  const BELOW = 6; // room under the buttons: the hover box has only 4 px
  const small = [canSwitch && ['switch', 'Switch account', 'claudeMultiAccount.switch'], ['refresh', 'Refresh usage', 'claudeMultiAccount.refresh'], ['settings', 'Settings', 'claudeMultiAccount.settings']].filter(Boolean);
  const wide = CARD_WIDTH - small.length * (H + 8);
  const link = (img, label, command) => `[<img src="${img.uri}" width="${img.width}" height="${img.height}" alt="${label}">](command:${command} "${label}")`;
  const main = svgImage(CARD_SIDE + wide, H + BELOW, `<rect x="${CARD_SIDE}" width="${wide}" height="${H}" rx="7" fill="${t.button}"/>${iconSvg('usage', CARD_SIDE + 12, 7.5, 13, t.onButton)}${svgText(CARD_SIDE + 31, 18, 11, 'Usage dashboard', t.onButton, 600)}`);
  const args = encodeURIComponent(JSON.stringify(['usage', acc.id]));
  return [
    link(main, 'Open the Usage dashboard', `claudeMultiAccount.openDashboard?${args}`),
    ...small.map(([icon, label, command]) => link(svgImage(H + 8, H + BELOW, `<rect x="8.5" y="0.5" width="${H - 1}" height="${H - 1}" rx="7" fill="${t.box}" stroke="${t.edge}"/>${iconSvg(icon, 15.5, 7.5, 13, t.ink)}`), label, command)),
  ].join('');
}

const HOVER_COMMANDS = ['claudeMultiAccount.openDashboard', 'claudeMultiAccount.switch', 'claudeMultiAccount.refresh', 'claudeMultiAccount.settings', 'claudeMultiAccount.manage', 'claudeMultiAccount.add'];

const LINK = {
  switch: '[$(arrow-swap) Switch](command:claudeMultiAccount.switch)',
  settings: '[$(settings) Settings](command:claudeMultiAccount.settings)',
  signIn: '[$(account) Sign in](command:claudeMultiAccount.manage)',
};
const links = (list) => list.filter(Boolean).join(' &nbsp;&nbsp; ');

/**
 * Everything from files is drawn into the image as escaped text, or added with appendText.
 * `canSwitch`: another signed-in account exists, so "Switch account" has somewhere to go.
 * `anySignedIn`: false on a new computer; then there is no account to show, only "Sign in".
 */
function tooltipFor(acc, info, usage, pinned, { canSwitch = true, anySignedIn = true } = {}) {
  const md = new vscode.MarkdownString(undefined, true);
  md.supportHtml = true;
  md.isTrusted = { enabledCommands: HOVER_COMMANDS };
  if (!info.signedIn) {
    // No avatar or empty usage card for an account that is not signed in: just what to do next.
    if (anySignedIn) {
      md.appendMarkdown('**');
      md.appendText(acc.label);
      md.appendMarkdown('** is not signed in\n\nSign in to use it with Claude Code and see its usage here.\n\n---\n\n');
      md.appendMarkdown(links([LINK.signIn, canSwitch && LINK.switch, LINK.settings]));
    } else {
      md.appendMarkdown('**No Claude account signed in**\n\nSign in to use Claude Code and see your usage here.\n\n---\n\n');
      md.appendMarkdown(links([LINK.signIn]));
    }
    return md;
  }
  const limits = usage ? usage.limits.slice(0, 4) : [];
  const footer = usage && limits.length ? `Updated ${agoText(usage.fetchedAt)}${pinned ? ' · pinned to this project' : ''}` : pinned ? 'Pinned to this project' : '';
  const card = hoverCard(acc, info, limits, footer);
  const alt = [
    `${acc.label}${info.plan ? ` (${info.plan})` : ''}`,
    info.signedIn ? info.email : 'not signed in',
    ...limits.map((l) => {
      const pace = limitGroup(l.kind) === 'weekly' ? weeklyPace(l.percent, l.resetsAt) : null;
      return `${cardLimitName(l)} ${shownPct(l)}% used${pace ? `, ${PACE_TEXT[pace.pace].toLowerCase()}` : ''}`;
    }),
  ].join(', ');
  md.appendMarkdown(`<img src="${card.uri}" width="${card.width}" height="${card.height}" alt="${escHtml(alt)}">\n\n`);
  md.appendMarkdown(hoverButtons(acc, canSwitch));
  return md;
}

// ---------- activation ----------

let refreshAll = () => {};
/** The dashboard tab (src/dashboard.js), set in activate(). */
let dashboard;
/** The dashboard's pages about the extension itself. */
const SETTINGS_PAGES = ['extension'];
/** Models, setups and the Claude tip (src/model-guide.js), set in activate(). */
let modelGuide;

/** Claude settings shows the same guide and tip as the side panel. */
function tipChanged() {
  if (dashboard && dashboard.section === 'claude') dashboard.load('claude');
}

/** Opens Claude settings with its tips open, set in activate(). */
let showTips = () => {};

/** The newest unread tip for the Accounts view, and how many more there are: none while an account signs in or the rating card shows (one thing at a time). */
function claudeTip(signingIn, rating) {
  const tips = modelGuide && !signingIn && !rating ? modelGuide.unreadTips() : [];
  return tips.length ? { id: tips[0].id, title: tips[0].title, text: tips[0].text, more: tips.length - 1 } : null;
}

function activate(context) {
  memento = context.globalState;
  projectState = context.workspaceState;
  loadLoginState();
  pinOnStart().catch(() => {});
  if (!ratingState().firstSeen) saveRating({ firstSeen: Date.now() });
  modelGuide = createModelGuide({ state: context.globalState });
  const provider = new AccountsViewProvider(context.extensionUri);
  const usageProvider = new UsageViewProvider(context.extensionUri);
  showUsageFor = (id) => {
    // The side panel's Usage can be turned off (setting sidePanel.usage): the dashboard's page then.
    if (vscode.workspace.getConfiguration('claudeMultiAccount').get('sidePanel.usage') === false) return dashboard.open('usage', id);
    usageProvider.sel = { ...usageProvider.sel, id, view: 'day', offset: 0 };
    usageProvider.post();
    vscode.commands.executeCommand('claudeMultiAccount.usage.focus');
  };
  const settingsProvider = new SettingsViewProvider(context.extensionUri);
  // The dashboard tab (one at a time). Sections such as Skills register their data loaders on it.
  dashboard = new Dashboard({
    extensionUri: context.extensionUri,
    memento: context.globalState,
    look: look.current,
    help: () => ({ version: settingsProvider.version, updated: updatedLabel(settingsProvider.released) }),
    openHelp,
    onAccent: accentRead,
    accounts: () => {
      const active = activeAccount();
      return getAccounts().map((a) => ({ id: a.id, label: a.label, configDir: a.configDir || '', accountUuid: accountInfo(a).accountUuid || '', folder: folderOf(a), active: !!active && active.id === a.id }));
    },
  });
  // Skills section: the scanner's list for the picked account, kept current by a watcher while the tab is open, with
  // how often each skill ran (read in the background from the account's session files, kept 5 minutes).
  const openFolders = () => (vscode.workspace.workspaceFolders || []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
  // `claude plugin …` for the Skills and Plugins sections: in an empty folder, or in the project for a project's plugins.
  const pluginRun = async (acc, args, { cwd, ...opts } = {}) => {
    const full = getAccounts().find((a) => a.id === acc.id);
    if (!full) return undefined;
    if (cwd && vscode.workspace.isTrusted !== true) return undefined;
    return cwd ? runClaude(full, args, findClaude(), { cwd, ...opts }) : runInEmptyFolder(full, args, opts);
  };
  // Shared, so a plugin changed in one section is never shown with its old state in the other.
  const pluginLists = createPlugins({ run: pluginRun, folder: (acc) => acc.folder || '' });
  const skillsSection = createSkillsSection({
    discoverParts: { plugins: pluginLists },
    host: {
      workspaceFolders: openFolders,
      openFile: (file) => vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file)),
      reveal: (file) => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file)),
      openUrl: (url) => safeUrl(url) && vscode.env.openExternal(vscode.Uri.parse(url, true)),
      openChat: openClaudeChat,
      trash: (folder) => vscode.workspace.fs.delete(vscode.Uri.file(folder), { recursive: true, useTrash: true }),
      run: pluginRun,
      showPlugin: async (acc, id, name) => {
        dashboard.open('plugins');
        await dashboard.load('plugins');
        return pluginsSection.reveal(acc, id, name, dashboard);
      },
      trusted: () => vscode.workspace.isTrusted === true,
      switchTo: async (id) => {
        const a = getAccounts().find((x) => x.id === id);
        if (a && a !== activeAccount()) await useAccount(a);
      },
      // Refresh in Skills: `claude` for one account, in a new empty folder (src/skill-sync.js).
      syncRun: async (acc, args, opts) => {
        const full = getAccounts().find((a) => a.id === acc.id);
        return full ? runInEmptyFolder(full, args, opts) : undefined;
      },
      openGitHub: (url) => gitHubUrl(url) && vscode.env.openExternal(vscode.Uri.parse(url, true)),
      state: context.globalState,
      // claude.ai skills show the Claude icon Claude Code's own extension ships; without it, the view draws a cloud.
      claudeIcon: () => {
        const ext = vscode.extensions.getExtension(CLAUDE_EXT_ID);
        return ext ? path.join(ext.extensionPath, 'resources', 'claude-logo.svg') : '';
      },
      // Usage per skill reads the same session files as the Models view (desktop app sessions go to their own account).
      usageSources: (acc) => {
        const full = getAccounts().find((a) => a.id === acc.id);
        return full ? modelSources(full) : [];
      },
      // The account's model and context size, from Claude Code itself (src/context-size.js), in a new empty folder.
      context: {
        run: async (acc, args) => {
          const full = getAccounts().find((a) => a.id === acc.id);
          return full ? runInEmptyFolder(full, args, { timeout: 20000 }) : undefined;
        },
        signedIn: (acc) => {
          const full = getAccounts().find((a) => a.id === acc.id);
          return !!full && accountInfo(full).signedIn && !isExpired(full);
        },
      },
      // Share skills compares (and copies between) the folders of the accounts in the list only.
      accounts: () => dashboard.accounts(),
    },
    onChange: () => dashboard.load('skills'),
    onPatch: (message) => dashboard.post(message),
  });
  context.subscriptions.push(
    skillsSection,
    dashboard.registerSection('skills', skillsSection, ['skills.js', 'skills-across.js', 'markdown.js', 'skills-discover.js']),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      skillsSection.invalidate();
      dashboard.load('skills');
    })
  );
  // Connectors section: `claude mcp list` for the picked account, with sign in, sign out and remove.
  const fullAccount = (acc) => getAccounts().find((a) => a.id === acc.id);
  const claudeIcon = () => {
    const ext = vscode.extensions.getExtension(CLAUDE_EXT_ID);
    return ext ? dataUri(path.join(ext.extensionPath, 'resources', 'claude-logo.svg')) : '';
  };
  const connectorsSection = createConnectorsSection({
    host: {
      changed: () => dashboard.section === 'connectors' && dashboard.load('connectors'),
      run: async (acc, args, opts) => (fullAccount(acc) ? runInEmptyFolder(fullAccount(acc), args, opts) : undefined),
      login: async (acc, name, title) => (fullAccount(acc) ? connectorLogin(fullAccount(acc), name, title) : undefined),
      signedIn: (acc) => {
        const full = fullAccount(acc);
        return !!full && accountInfo(full).signedIn && !isExpired(full);
      },
      // Not while another Claude app has written its own account into the shared default folder: the names are then its.
      everConnected: (acc) => {
        const full = fullAccount(acc);
        return full && !accountInfo(full).overwrittenBy ? (readConfig(full) || {}).claudeAiMcpEverConnected : [];
      },
      openUrl: (url) => safeUrl(url) && vscode.env.openExternal(vscode.Uri.parse(url, true)),
      claudeIcon,
      pluginIcons: (acc) => pluginIcons(acc.folder, acc.accountUuid),
    },
  });
  context.subscriptions.push(dashboard.registerSection('connectors', connectorsSection, 'connectors.js'));
  // Plugins section: what the picked account has, and installing more, through `claude plugin …`.
  const pluginsSection = createPluginsSection({
    plugins: pluginLists,
    store: createSkillStore(),
    host: {
      // claude.ai plugins come with the same download as the skills.
      claudeSync: {
        state: (acc) => skillsSection.syncState(acc),
        run: (acc) => skillsSection.refresh(acc, null),
      },
      watch: (acc, onChange) => createWatcher(pluginTargets(acc), onChange),
      accountPlugins: (acc) => accountPlugins({ account: { id: acc.id, configDir: acc.configDir || '', accountUuid: acc.accountUuid || '' }, workspaceFolders: openFolders() }),
      project: () => (openFolders().length ? { label: projectName(openFolders()[0]), base: openFolders()[0] } : null),
      trusted: () => vscode.workspace.isTrusted === true,
      webOn: () => context.globalState.get(WEB_KEY) !== false,
      openUrl: (url) => safeUrl(url) && vscode.env.openExternal(vscode.Uri.parse(url, true)),
      openGitHub: (url) => gitHubUrl(url) && vscode.env.openExternal(vscode.Uri.parse(url, true)),
      claudeIcon,
      changed: () => dashboard.section === 'plugins' && dashboard.load('plugins'),
      pluginsChanged: () => {
        skillsSection.invalidate();
        connectorsSection.invalidate();
      },
    },
  });
  context.subscriptions.push(dashboard.registerSection('plugins', pluginsSection, 'plugins.js'));
  const modeSetting = () => vscode.workspace.getConfiguration('claudeCode').inspect('initialPermissionMode');
  panelMode = createPanelMode({
    state: context.globalState,
    get: () => {
      const claude = vscode.extensions.getExtension('anthropic.claude-code');
      const known = [].concat((((claude || {}).packageJSON || {}).contributes || {}).configuration || []).some((c) => ((c.properties || {})['claudeCode.initialPermissionMode'] || {}).type === 'string');
      return known ? (modeSetting() || {}).globalValue || '' : null;
    },
    set: (value) => vscode.workspace.getConfiguration('claudeCode').update('initialPermissionMode', value, vscode.ConfigurationTarget.Global),
    active: () => {
      const acc = activeAccount();
      return acc && { id: acc.id, folder: acc.configDir ? expand(acc.configDir) : path.join(HOME, '.claude') };
    },
    focused: () => vscode.window.state.focused,
  });
  panelMode.sync();
  // Claude settings section: the picked account's own settings.json.
  const claudeSettingsSection = createClaudeSettingsSection({
    guide: modelGuide,
    host: {
      panelMode,
      version: () => deps.version,
      projectFolder: () => openFolders()[0] || '',
      state: context.globalState,
      openUrl: (url) => safeUrl(url) && vscode.env.openExternal(vscode.Uri.parse(url, true)),
      run: async (acc, args, opts) => (fullAccount(acc) ? runInEmptyFolder(fullAccount(acc), args, { timeout: 20000, ...opts }) : undefined),
      envModel: (acc) => !!fullAccount(acc) && !!claudeEnv(fullAccount(acc)).ANTHROPIC_MODEL,
      signedIn: (acc) => {
        const full = fullAccount(acc);
        return !!full && accountInfo(full).signedIn && !isExpired(full);
      },
      openFile: (file) => vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file)),
      tipsRead: () => provider.post(),
      changed: () => {
        if (dashboard.section === 'claude') dashboard.load('claude');
        provider.post();
      },
    },
  });
  // Rules & instructions section: CLAUDE.md files, permission rules, hooks and agents of the picked account and the open project.
  const rulesSection = createRulesSection({
    host: {
      home: HOME,
      projectFolder: () => openFolders()[0] || '',
      panelStart: () => (modeSetting() || {}).globalValue || '',
      accounts: () => dashboard.accounts(),
      panelEnv: () => Object.fromEntries((claudeEnvInspect().globalValue || []).filter((e) => e && typeof e.name === 'string').map((e) => [e.name, e.value])),
      plugins: (acc) => accountPlugins({ account: { id: acc.id, configDir: acc.configDir || '', accountUuid: acc.accountUuid || '' }, workspaceFolders: openFolders() }),
      trash: (file) => vscode.workspace.fs.delete(vscode.Uri.file(file), { useTrash: true }),
      reveal: (file) => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file)),
      claudeVersion: () => ((vscode.extensions.getExtension(CLAUDE_EXT_ID) || {}).packageJSON || {}).version || '',
      state: context.globalState,
      openFile: (file) => vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file)),
      openChat: openClaudeChat,
      changed: () => {
        if (dashboard.section === 'rules') dashboard.load('rules');
      },
    },
  });
  context.subscriptions.push(rulesSection, dashboard.registerSection('rules', rulesSection, 'rules.js'));
  showTips = async () => {
    claudeSettingsSection.showTips();
    await vscode.commands.executeCommand('claudeMultiAccount.openDashboard', 'claude');
    return dashboard.load('claude');
  };
  context.subscriptions.push(claudeSettingsSection, dashboard.registerSection('claude', claudeSettingsSection, 'claude-settings.js'));
  // Usage: limits and tokens of the picked account.
  const usageSection = usageStats.createUsageSection({
    host: {
      sources: (acc) => (fullAccount(acc) ? modelSources(fullAccount(acc)) : []),
      fresh: async (acc) => {
        const full = fullAccount(acc);
        if (full && accountInfo(full).signedIn) await freshUsage(full);
      },
      usage: (acc) => {
        const full = fullAccount(acc);
        const info = full && accountInfo(full);
        return info && info.signedIn ? usageOf(full, info) : undefined;
      },
    },
  });
  context.subscriptions.push(dashboard.registerSection('usage', usageSection, ['usage-charts.js', 'usage-core.js', 'usage-board.js']));
  // Extension settings in the dashboard: read and written through the Settings view's provider.
  const settingsPages = {
    load: async () => ({ ...settingsProvider.state(), look: look.current() }),
    onMessage: async (m, _acc, dash) => {
      if (m.type === 'try') return showExample(m.key);
      if (m.type !== 'set') return;
      await settingsProvider.onMessage(m);
      return dash.load();
    },
  };
  for (const id of SETTINGS_PAGES) context.subscriptions.push(dashboard.registerSection(id, settingsPages, ['settings-text.js', 'settings-pages.js']));
  // Right side, low priority: it sits near the right edge and doesn't move when other items (line, language) come and go.
  const bar = vscode.window.createStatusBarItem('claudeMultiAccount.status', vscode.StatusBarAlignment.Right, -100);
  bar.name = 'Account Hub for Claude Code';
  bar.command = 'claudeMultiAccount.switch';
  const terminalEnv = context.environmentVariableCollection;
  let barTick;

  refreshAll = () => {
    saveProfiles();
    recordHistory();
    const { accounts, active: acc, infos, duplicateOf } = snapshot();
    const usable = (a) => infos.get(a.id).signedIn && !duplicateOf.has(a.id);
    const hover = { canSwitch: accounts.some((a) => a !== acc && usable(a)), anySignedIn: accounts.some((a) => infos.get(a.id).signedIn) };
    // The pin mark shows while the account in use is the one this project is pinned to.
    const pinned = !!acc && (pinnedAccount() || {}).id === acc.id;
    const info = acc ? accountInfo(acc) : { signedIn: false };
    const flags = `${pinned ? ' $(pin)' : ''}${acc && duplicateOf.has(acc.id) ? ' $(error)' : ''}`;
    const usage = acc && info.signedIn ? usageOf(acc, info) : undefined;
    const top = topLimit(usage);
    const pct = top ? top.percent : undefined;
    bar.color = undefined;
    bar.backgroundColor = undefined;
    clearTimeout(barTick);
    const signedIn = signInState(accounts);
    if (signedIn !== 'in') {
      // Nobody is signed in: the extension's name, and signing in is all it offers.
      bar.text = signedIn === 'checking' ? '$(loading~spin) Account Hub · Checking…' : `${STATUS_ICON} Account Hub · Sign in`;
      bar.command = 'claudeMultiAccount.manage';
      bar.tooltip = signedIn === 'checking' ? 'Checking whether Claude Code is signed in' : tooltipFor(undefined, { signedIn: false }, undefined, false, { anySignedIn: false });
    } else if (!acc) {
      bar.text = `${STATUS_ICON} Unknown account`;
      bar.command = 'claudeMultiAccount.switch';
      bar.tooltip = `CLAUDE_CONFIG_DIR is set to ${activeDir()}, which is not one of your accounts. Terminals keep Claude's default folder. Click to pick an account.`;
    } else if (!info.signedIn) {
      // Signed out: say what to do, and take people to the sidebar to sign in.
      bar.text = isUnchecked(acc) ? `$(loading~spin) ${acc.label} · Checking…` : `$(account) Sign in to Claude${flags}`;
      bar.command = 'claudeMultiAccount.manage';
      bar.tooltip = tooltipFor(acc, info, usage, pinned, hover);
    } else {
      // Pointing shows the hover card; a click opens the account picker.
      bar.command = 'claudeMultiAccount.switch';
      if (pct !== undefined && pct >= 100) {
        // Limit reached: peach fill, which limit, and when it resets.
        bar.text = `${STATUS_ICON} ${acc.label} · ${statusUsage(top)}${flags}`;
        bar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        // A countdown is redrawn each minute until the limit resets.
        const left = Date.parse(top.resetsAt) - Date.now();
        if (left > 0 && left < COUNTDOWN_MS) barTick = setTimeout(() => refreshAll(), Math.min(60000, left + 1000));
      } else {
        // The highest limit, named, so a 0% 5-hour window never hides a full week.
        bar.text = `${STATUS_ICON} ${acc.label}${top ? ` · ${statusUsage(top)}` : ''}${flags}`;
        // The same steps as the bars: warm text from 75%, peach from 90%, so you notice before you hit the limit.
        const level = top ? fullLevel(shownPct(top)) : '';
        if (level === 'warm') bar.color = new vscode.ThemeColor('accountSwitcher.statusWarning');
        if (level === 'hot') bar.color = new vscode.ThemeColor('accountSwitcher.statusCritical');
      }
      bar.tooltip = tooltipFor(acc, info, usage, pinned, hover);
    }
    bar.show();

    const followTerminal = vscode.workspace.getConfiguration('claudeMultiAccount').get('terminalFollowsAccount');
    // Terminals only get a folder that belongs to one of your accounts (the account comes from User settings only).
    const dir = acc && acc.configDir ? expand(acc.configDir) : '';
    if (followTerminal && dir) terminalEnv.replace(ENV_KEY, dir);
    else terminalEnv.delete(ENV_KEY);
    // Claude shows the name in every terminal, unless that setting is unticked.
    claudeName.sync(nameTargets());
    // VS Code keeps these between sessions: older versions set them for the terminal line.
    [NAME_VAR, 'ACCOUNT_HUB_DIR'].forEach((k) => terminalEnv.delete(k));
    terminalEnv.description = `Claude account: ${acc ? acc.label : 'unknown'}`;

    vscode.commands.executeCommand('setContext', 'claudeMultiAccount.pinned', isPinned());
    provider.post();
    usageProvider.post();
    settingsProvider.post();
    dashboard.refresh();
    if (SETTINGS_PAGES.includes(dashboard.section)) dashboard.load();
    applySignInState(signedIn);
    if (accounts.some(isUnchecked)) probeMissing();
    if (signedIn !== 'in') return;
    checkLimitAlerts();
    checkSmartAlerts();
  };

  /**
   * With nobody signed in, Usage, Settings and the dashboard are away (context key signedOut) and nothing runs in the
   * background. While Claude Code is still being asked, what was true last time counts, so the views don't come and go.
   */
  let lastState = '';
  function applySignInState(now) {
    const out = now === 'out' || (now === 'checking' && context.globalState.get('signIn.any') !== true);
    vscode.commands.executeCommand('setContext', 'claudeMultiAccount.signedOut', out);
    if (now === 'out') dashboard.close();
    if (now === lastState) return;
    lastState = now;
    if (now === 'checking') return;
    context.globalState.update('signIn.any', now === 'in');
    if (now !== 'in') return;
    // The first look, or somebody just signed in: the work that waited.
    checkDeps(true);
    refreshUsage();
  }
  /** Resolves true when somebody is signed in, after Claude Code's answer when that is still coming. */
  const signedInNow = async () => {
    if (signInState() === 'checking') await probeMissing();
    return signInState() === 'in';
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
    vscode.window.registerWebviewViewProvider('claudeMultiAccount.settingsView', settingsProvider),
    vscode.window.registerWebviewPanelSerializer(DASHBOARD_VIEW, dashboardSerializer(dashboard, signedInNow)),
    vscode.commands.registerCommand('claudeMultiAccount.openDashboard', async (section, accountId) => {
      // Without an account there is nothing to show: Accounts, to sign in.
      if (!(await signedInNow())) return void vscode.commands.executeCommand('claudeMultiAccount.accounts.focus');
      return dashboard.open(typeof section === 'string' ? section : undefined, typeof accountId === 'string' ? accountId : undefined);
    }),
    vscode.commands.registerCommand('claudeMultiAccount.switch', async () => {
      // Nobody is signed in: there is nothing to switch to, only signing in.
      if (signInState() === 'out') return void vscode.commands.executeCommand('claudeMultiAccount.accounts.focus');
      const reloads = vscode.workspace.getConfiguration('claudeMultiAccount').get('reloadAfterSwitch') === 'always';
      const base = 'Switch Claude account';
      const acc = await pickAccount(reloads ? `${base} (the window reloads)` : base);
      if (acc && acc !== activeAccount()) await useAccount(acc);
    }),
    vscode.commands.registerCommand('claudeMultiAccount.add', async () => {
      await vscode.commands.executeCommand('claudeMultiAccount.accounts.focus');
      quickAdd();
    }),
    vscode.commands.registerCommand('claudeMultiAccount.manage', () => vscode.commands.executeCommand('claudeMultiAccount.accounts.focus')),
    vscode.commands.registerCommand('claudeMultiAccount.settings', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', 'claudeMultiAccount')
    ),
    vscode.commands.registerCommand('claudeMultiAccount.rate', async () => {
      await rateExtension();
      provider.post();
    }),
    vscode.commands.registerCommand('claudeMultiAccount.pin', pinProject),
    vscode.commands.registerCommand('claudeMultiAccount.unpin', unpinProject),
    vscode.commands.registerCommand('claudeMultiAccount.refresh', () => {
      refreshAll();
      refreshEveryAccount();
    }),
    // The Usage view's Refresh: the account shown there, which may not be the active one.
    vscode.commands.registerCommand('claudeMultiAccount.refreshUsage', () => usageProvider.refresh()),
    vscode.commands.registerCommand('claudeMultiAccount.openConfig', () => {
      getAccounts();
      vscode.window.showTextDocument(vscode.Uri.file(STORE_FILE));
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => refreshAll()),
    vscode.window.onDidChangeActiveColorTheme(() => refreshAll()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeCode.environmentVariables') || e.affectsConfiguration('claudeMultiAccount')) {
        refreshAll();
        // A switch without a reload: fetch the new account's usage if its copy is old.
        if (e.affectsConfiguration('claudeCode.environmentVariables')) refreshUsage();
      }
      if (e.affectsConfiguration('claudeCode.initialPermissionMode') || e.affectsConfiguration('claudeCode.environmentVariables')) panelMode.sync().then(() => dashboard.section === 'claude' && dashboard.load('claude'));
    }),
    vscode.window.onDidChangeWindowState((s) => {
      if (!s.focused) return;
      refreshAll();
      panelMode.sync();
      probeMissing();
      checkDeps(false, { run: signInState() === 'in' });
      usageTick();
      checkSignInExpiry();
    }),
    vscode.extensions.onDidChange(() => {
      checkDeps(true, { run: signInState() === 'in' });
      probeMissing(); // Claude Code may have just been installed
    })
  );

  const usageTimer = setInterval(() => vscode.window.state.focused && usageTick(), USAGE_TICK_MS);
  // Claude Code rewrites its usage copy while you work: look for crossed alert levels every minute.
  const alertTimer = setInterval(() => signInState() === 'in' && (checkLimitAlerts(), recordHistory(), checkSmartAlerts()), 60000);
  const expiryRound = setInterval(checkSignInExpiry, EXPIRY_CHECK_MS);
  context.subscriptions.push({ dispose: () => (clearInterval(alertTimer), clearInterval(expiryRound), clearTimeout(expiryTimer)) });
  context.subscriptions.push({ dispose: () => clearInterval(usageTimer) });
  context.subscriptions.push({ dispose: () => clearTimeout(barTick) });

  removeOldLine({ home: HOME });
  refreshAll();
  // Signed in, refreshAll() has started the rest already (applySignInState). Otherwise Claude Code is asked first.
  probeMissing();
  if (signInState() !== 'in') checkDeps(true, { run: false });
  // The saved answers already show on the cards. Shortly after start-up, ask only about accounts with no saved
  // answer or whose saved end date has passed or is within a day (expiryCheckDue), focused or not.
  const firstExpiryCheck = setTimeout(() => checkSignInExpiry({ force: true }), 3000);
  context.subscriptions.push({ dispose: () => clearTimeout(firstExpiryCheck) });
}

function deactivate() {}

module.exports = { activate, deactivate };
