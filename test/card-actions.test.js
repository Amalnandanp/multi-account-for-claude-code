// Card actions: an email that is already added adds no card; Remove anyway and Sign out anyway unpin and switch;
// another app overwriting a folder's profile does not change the card. POSIX only. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')); const HOME = path.join(T, 'home'); fs.mkdirSync(HOME); process.env.HOME = HOME;
// A fake claude: "auth logout" deletes the folder's login, "auth status" says signed out.
const FAKE = path.join(T, 'claude');
fs.writeFileSync(FAKE, `#!/bin/sh
if [ "$1 $2" = "auth logout" ]; then rm -f "$CLAUDE_CONFIG_DIR/.claude.json"; exit 0; fi
if [ "$1 $2" = "auth status" ]; then echo '{"loggedIn":false}'; exit 0; fi
exit 0`);
fs.chmodSync(FAKE, 0o755);

const env = { global: undefined };
const errors = [], reloads = [];
const Target = { Global: 1, Workspace: 2 };
const stub = {
  ConfigurationTarget: Target,
  workspace: {
    isTrusted: true,
    workspaceFolders: [{ uri: { scheme: 'file', fsPath: T } }],
    getConfiguration: (sec) => ({
      get: () => undefined,
      inspect: (k) =>
        sec === 'claudeCode' && k === 'environmentVariables' ? { globalValue: env.global } : sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {},
      update: (k, v) => ((env.global = v), Promise.resolve()),
    }),
    fs: { delete: () => Promise.resolve() },
  },
  window: {
    state: { focused: true },
    setStatusBarMessage: () => {},
    showInformationMessage: () => Promise.resolve(),
    showWarningMessage: () => Promise.resolve(),
    showErrorMessage: (...a) => (errors.push(a), Promise.resolve()),
  },
  extensions: { getExtension: () => undefined },
  commands: { executeCommand: (c) => (c === 'workbench.action.reloadWindow' && reloads.push(c), Promise.resolve()) },
  env: { openExternal: () => Promise.resolve() },
  Uri: { parse: (u) => u, file: (f) => f },
};
const orig = Module._load;
Module._load = function (r, ...a) { return r === 'vscode' ? stub : orig.call(this, r, ...a); };
const code =
  fs.readFileSync(SRC, 'utf8') +
  '\nmodule.exports.__t = { saveProfiles, snapshot, usageOf, onSignedIn, removeAccount, signOut, pinProject, pinnedAccount, activeAccount, getAccounts, accountInfo, notices, getList: () => listNotice, setRefreshAll: (f) => { refreshAll = f; }, init: (g, w) => { memento = g; projectState = w; } };\n';
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC)); m._compile(code, SRC);
const t = m.exports.__t;
t.setRefreshAll(() => {});
const memo = () => { const d = new Map(); return { get: (k) => d.get(k), update: (k, v) => { v === undefined ? d.delete(k) : d.set(k, v); return Promise.resolve(); }, keys: () => [...d.keys()] }; };
t.init(memo(), memo());

const store = path.join(HOME, '.claude-multi-account.json');
const dir = (n) => path.join(HOME, '.claude-' + n);
const login = (d, email, extra = {}) => { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email, accountUuid: 'u-' + email }, ...extra })); };
const write = (accounts) => fs.writeFileSync(store, JSON.stringify({ version: 1, accounts }));
const find = (id) => t.getAccounts().find((a) => a.id === id);

(async () => {
  // 1. Add: the browser signs in with an email that is already added.
  login(dir('w'), 'w@example.com'); login(dir('n'), 'w@example.com');
  write([{ id: 'w', label: 'Work', configDir: dir('w') }, { id: 'n', label: 'Account 2', configDir: dir('n'), auto: true, createdFolder: true }]);
  await t.onSignedIn(find('n'), t.accountInfo(find('n')));
  assert.strictEqual(find('n'), undefined, 'no card is added');
  assert.match(t.getList(), /already added as “Work”\. Please try again with another account\./);
  const [msg, opts] = errors.pop();
  assert.match(msg, /already added as "Work"/);
  assert.ok(!(opts && opts.modal), 'a normal notification, not a modal dialog');
  console.log('PASS already added from Add: no card, a message under the list and a normal notification');

  // 2. A listed, signed-out account signs in with an email that is already added: the message sits under its card.
  login(dir('c'), 'w@example.com');
  write([{ id: 'w', label: 'Work', configDir: dir('w') }, { id: 'c', label: 'Client', configDir: dir('c') }]);
  await t.onSignedIn(find('c'), t.accountInfo(find('c')), true, false);
  assert.ok(find('c'), 'the card stays');
  assert.strictEqual(t.accountInfo(find('c')).signedIn, false, 'and stays signed out');
  assert.ok(t.notices.get('c').below, 'the message is under the card');
  console.log('PASS already added from a signed-out card: it stays signed out, message under the card');

  // 3. Remove anyway: the active, pinned account is unpinned and Claude switches to another signed-in account.
  login(dir('p'), 'p@example.com');
  write([{ id: 'w', label: 'Work', configDir: dir('w') }, { id: 'p', label: 'Personal', configDir: dir('p') }]);
  env.global = [{ name: 'CLAUDE_CONFIG_DIR', value: dir('w') }];
  await t.pinProject(find('w'));
  await t.removeAccount(find('w'), false);
  assert.strictEqual(find('w'), undefined, 'removed');
  assert.strictEqual(t.pinnedAccount(), undefined, 'unpinned');
  assert.strictEqual(t.activeAccount().id, 'p', 'switched to Personal');
  console.log('PASS Remove anyway: the active, pinned account is unpinned and Claude switches to another account');

  // 4. Sign out anyway: no dialog; unpinned, signed out, and Claude switches to another signed-in account.
  login(dir('w'), 'w@example.com');
  write([{ id: 'p', label: 'Personal', configDir: dir('p') }, { id: 'w', label: 'Work', configDir: dir('w') }]);
  await t.pinProject(find('p'));
  await t.signOut(find('p'));
  assert.strictEqual(t.accountInfo(find('p')).signedIn, false, 'signed out');
  assert.strictEqual(t.pinnedAccount(), undefined, 'unpinned');
  assert.strictEqual(t.activeAccount().id, 'w', 'switched to Work');
  console.log('PASS Sign out anyway: no dialog, unpinned, and Claude switches to another signed-in account');

  // 5. Another Claude app writes its own account into a folder's profile: the card keeps the saved details.
  const usage = (uuid) => ({ cachedUsageUtilization: { fetchedAtMs: Date.now(), accountUuid: uuid, utilization: { limits: [{ kind: 'five_hour', percent: 30, resets_at: '' }] } } });
  login(dir('s'), 's@company.example', usage('u-s@company.example')); login(dir('p'), 'p@example.com');
  write([{ id: 's', label: 'Company', configDir: dir('s') }, { id: 'p', label: 'Personal', configDir: dir('p') }]);
  env.global = [{ name: 'CLAUDE_CONFIG_DIR', value: dir('p') }];
  t.saveProfiles();
  assert.strictEqual(find('s').profile.email, 's@company.example', 'details saved the first time they are seen');
  await new Promise((r) => setTimeout(r, 20)); // a new modification time, so the file is read again
  login(dir('s'), 'p@example.com', usage('u-p@example.com'));
  t.saveProfiles();
  assert.strictEqual(t.accountInfo(find('s')).email, 's@company.example', 'the card keeps its own email');
  assert.strictEqual(find('s').profile.email, 's@company.example', 'the saved details are not replaced');
  assert.ok(!t.snapshot().duplicateOf.has('s') && !t.snapshot().duplicateOf.has('p'), 'no "Same email as" warning');
  assert.ok(t.usageOf(find('s'), t.accountInfo(find('s'))), 'its usage still shows');
  console.log('PASS another app overwrites the profile: the card keeps its email, no duplicate warning, usage still shows');

  // 6. Signing in through the card with another account replaces the saved details; signing out forgets them.
  await new Promise((r) => setTimeout(r, 20));
  login(dir('s'), 'new@company.example');
  await t.onSignedIn(find('s'), t.accountInfo({ ...find('s'), profile: undefined }), true, true);
  assert.strictEqual(t.accountInfo(find('s')).email, 'new@company.example', 'a sign-in through the card replaces them');
  await t.signOut(find('s'));
  assert.strictEqual(find('s').profile, undefined, 'signing out forgets them');
  assert.strictEqual(t.accountInfo(find('s')).signedIn, false);
  console.log('PASS a sign-in through the card replaces the saved details, and signing out forgets them');

  fs.rmSync(T, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
