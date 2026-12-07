// Pin an account to a project: a reminder offers to switch when the project opens with another account; nothing switches by itself. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-')); const HOME = path.join(T, 'home'); fs.mkdirSync(HOME); process.env.HOME = HOME;

// claudeCode.environmentVariables at user and workspace level, as VS Code keeps them.
const env = { global: undefined, workspace: undefined };
let reloads = 0, answer, prompts = [], reminder;
const Target = { Global: 1, Workspace: 2 };
const stub = {
  ConfigurationTarget: Target,
  workspace: {
    isTrusted: true,
    workspaceFolders: [{ uri: { fsPath: T } }],
    getConfiguration: (sec) => ({
      get: (k) => (sec === 'claudeMultiAccount' && k === 'pinReminder' ? reminder : undefined),
      inspect: (k) => (sec === 'claudeCode' && k === 'environmentVariables' ? { globalValue: env.global, workspaceValue: env.workspace } : {}),
      // Claude Code declares the setting as machine scope: VS Code refuses project-level writes.
      update: (k, v, target) => (target === Target.Workspace && v !== undefined ? Promise.reject(new Error('can be written only into User settings')) : ((env[target === Target.Workspace ? 'workspace' : 'global'] = v), Promise.resolve())),
    }),
  },
  window: { state: { focused: true }, setStatusBarMessage: () => {}, showInformationMessage: (msg, ...b) => { if (b.includes('Switch')) { prompts.push(msg); return Promise.resolve(answer); } return Promise.resolve(); }, showWarningMessage: () => Promise.resolve(), showErrorMessage: () => Promise.resolve() },
  extensions: { getExtension: () => undefined },
  commands: { executeCommand: (c) => { if (c === 'workbench.action.reloadWindow') reloads++; return Promise.resolve(); } },
  env: { openExternal: () => Promise.resolve() }, Uri: { parse: (u) => u },
};
const orig = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? stub : orig.call(this, r, ...a); };
const code = fs.readFileSync(SRC, 'utf8') + '\nmodule.exports.__t = { pinProject, unpinProject, useAccount, pinOnStart, activeAccount, pinnedAccount, getAccounts, PIN_SKIP_KEY, init: (g, w) => { memento = g; projectState = w; } };\n';
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC)); m._compile(code, SRC);
const t = m.exports.__t;

const memo = () => { const d = new Map(); return { get: (k) => d.get(k), update: (k, v) => { v === undefined ? d.delete(k) : d.set(k, v); return Promise.resolve(); }, keys: () => [...d.keys()] }; };
const project = memo();
t.init(memo(), project);
const dirA = path.join(HOME, '.claude-a'), dirB = path.join(HOME, '.claude-b');
fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a', label: 'Work', configDir: dirA }, { id: 'b', label: 'Personal', configDir: dirB }] }));
env.global = [{ name: 'CLAUDE_CONFIG_DIR', value: dirA }];
const [A, B] = t.getAccounts();
const H = 36e5, at = (h) => new Date(Date.now() + h * H).toISOString();
const signIn = (dir, email, limits = []) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email }, cachedUsageUtilization: { fetchedAtMs: Date.now(), utilization: { limits } } })); };
signIn(dirA, 'a@example.com'); signIn(dirB, 'b@example.com', [{ kind: 'five_hour', percent: 40, resets_at: at(2) }, { kind: 'seven_day', percent: 20, resets_at: at(50) }]);
const active = () => (t.activeAccount() || {}).id;
// Closing the window runs deactivate(); opening the project runs pinOnStart().
const reopen = async () => { await m.exports.deactivate(); await t.pinOnStart(); };

(async () => {
  await t.pinProject(B);
  assert.strictEqual(t.pinnedAccount().id, 'b');
  assert.strictEqual(active(), 'a', 'pinning keeps the account in use');
  assert.strictEqual(reloads, 0, 'pinning does not reload');
  console.log('PASS pinning keeps the account in use');

  answer = 'Not now';
  await reopen();
  assert.strictEqual(prompts.length, 1, 'opening the project with another account asks');
  assert.match(prompts[0], /pinned to "Personal", but Claude is using "Work"/);
  assert.strictEqual(active(), 'a', 'Not now keeps the account');
  answer = undefined; // the notification closed without an answer
  await reopen();
  assert.strictEqual(prompts.length, 2, 'a reload asks again');
  assert.strictEqual(active(), 'a', 'closing the notification is Not now');
  answer = 'Switch';
  await reopen();
  assert.strictEqual(prompts.length, 3);
  assert.strictEqual(active(), 'b', 'Switch switches to the pinned account');
  assert.strictEqual(reloads, 1, 'and reloads as any switch does');
  await reopen();
  assert.strictEqual(prompts.length, 3, 'no question when already on the pinned account');
  console.log('PASS the reminder asks on every start, and only Switch switches');

  await t.useAccount(A);
  assert.strictEqual(project.get(t.PIN_SKIP_KEY), true);
  await reopen(); // the reload after the switch
  assert.strictEqual(active(), 'a', 'the reload keeps the account just chosen');
  assert.strictEqual(prompts.length, 3, 'and does not ask to switch back');
  assert.strictEqual(project.get(t.PIN_SKIP_KEY), undefined, 'only that one reload');
  answer = 'Not now';
  await reopen();
  assert.strictEqual(prompts.length, 4, 'the next reload asks again');
  await t.useAccount(B); await reopen();
  assert.strictEqual(project.get(t.PIN_SKIP_KEY), undefined, 'switching to the pinned account leaves nothing to skip');
  await t.useAccount(A); await reopen();
  console.log('PASS switching away keeps the pin; only the reload right after it stays quiet');

  signIn(dirB, 'b@example.com', [{ kind: 'five_hour', percent: 100, resets_at: at(2) }, { kind: 'seven_day', percent: 20, resets_at: at(50) }]);
  await reopen();
  assert.strictEqual(prompts.length, 4, 'no reminder while the pinned account has no limit left');
  signIn(dirB, 'b@example.com', [{ kind: 'five_hour', percent: 60, resets_at: at(2) }, { kind: 'seven_day', percent: 100, resets_at: at(50) }]);
  await reopen();
  assert.strictEqual(prompts.length, 4, 'nor when the weekly limit is used up');
  signIn(dirB, 'b@example.com', [{ kind: 'session', percent: 100, resets_at: at(-1) }, { kind: 'weekly_all', percent: 30, resets_at: at(50) }]);
  await reopen();
  assert.strictEqual(prompts.length, 5, 'a limit past its reset counts as available');
  fs.writeFileSync(path.join(dirB, '.claude.json'), '{}');
  await reopen();
  assert.strictEqual(prompts.length, 5, 'nor when the pinned account is signed out');
  assert.strictEqual(active(), 'a');
  console.log('PASS the reminder shows only when the pinned account can be used');

  signIn(dirB, 'b@example.com');
  reminder = false;
  await reopen();
  assert.strictEqual(prompts.length, 5, 'Settings › Remind me to use the pinned account turns it off');
  reminder = true;
  await reopen();
  assert.strictEqual(prompts.length, 6);
  console.log('PASS the reminder can be turned off in Settings');

  // A pin from before 2.5.0 (a project setting) becomes a pin, in a trusted workspace only.
  await t.unpinProject();
  assert.strictEqual(t.pinnedAccount(), undefined);
  assert.strictEqual(active(), 'a', 'unpinning keeps the account in use');
  env.workspace = [{ name: 'CLAUDE_CONFIG_DIR', value: dirB }]; stub.workspace.isTrusted = false;
  await reopen();
  assert.strictEqual(t.pinnedAccount(), undefined, 'an untrusted project setting is not taken as a pin');
  stub.workspace.isTrusted = true;
  await reopen();
  assert.strictEqual(t.pinnedAccount().id, 'b', 'a trusted old pin is kept');
  await t.unpinProject();
  assert.strictEqual(env.workspace, undefined, 'unpinning removes the old project setting');
  assert.strictEqual(active(), 'a');
  console.log('PASS old pins carry over in trusted projects; unpinning keeps the account in use');
  fs.rmSync(T, { recursive: true, force: true });
})().catch((e) => { console.error(e); process.exit(1); });
