// quickAdd(): with nothing signed in, Add account signs in to the listed account instead of making a new folder. POSIX only. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-')); const HOME = path.join(T, 'home'); fs.mkdirSync(HOME); process.env.HOME = HOME;
const FAKE = path.join(T, 'claude'); const LOG = path.join(T, 'log');
fs.writeFileSync(FAKE, `#!/bin/sh\necho "$CLAUDE_CONFIG_DIR|$*" >> ${LOG}\nsleep 30`); fs.chmodSync(FAKE, 0o755);
const stub = { workspace: { isTrusted: true, getConfiguration: (sec) => ({ get: () => undefined, inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {}), update: () => Promise.resolve() }) },
  window: { state: { focused: true }, showInformationMessage: (m) => { infos.push(m); return Promise.resolve(); }, showErrorMessage: (m) => { infos.push('ERR ' + m); return Promise.resolve(); }, showWarningMessage: () => Promise.resolve() },
  extensions: { getExtension: () => undefined }, commands: { executeCommand: () => Promise.resolve() }, env: { openExternal: () => Promise.resolve() }, Uri: { parse: (u) => u } };
const infos = [];
const orig = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? stub : orig.call(this, r, ...a); };
const code = fs.readFileSync(SRC, 'utf8') + '\nmodule.exports.__t = { quickAdd, getAccounts, pending, stopPending, setRefreshAll: (f) => { refreshAll = f; } };\n';
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC)); m._compile(code, SRC);
const t = m.exports.__t; t.setRefreshAll(() => {});
const store = path.join(HOME, '.claude-multi-account.json');
// Case 1: new computer: only a signed-out Default (~/.claude).
fs.writeFileSync(store, JSON.stringify({ version: 1, accounts: [{ id: 'a1', label: 'Default', configDir: '' }] }));
t.quickAdd();
let accs = t.getAccounts();
assert.strictEqual(accs.length, 1, 'no new folder account');
assert.strictEqual(accs[0].auto, true, 'named after login');
assert.strictEqual(t.pending.get('a1').kind, 'login');
t.quickAdd();
assert.ok(infos.some((i) => i.startsWith('Finish the sign-in')), 'second click waits');
assert.strictEqual(t.getAccounts().length, 1);
t.stopPending('a1');
console.log('PASS nothing signed in: Add account signs in to ~/.claude, marked auto, no new folder; a second click waits');
// Case 2: one signed in: Add creates a new folder account as before.
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'w@example.com', accountUuid: 'u' } }));
t.quickAdd();
accs = t.getAccounts();
assert.strictEqual(accs.length, 2); assert.ok(accs[1].createdFolder && accs[1].configDir.startsWith('~/.claude-account-hub-'));
for (const a of accs) t.stopPending(a.id);
console.log('PASS with an account signed in: Add creates a new account folder as before');
// Case 3: a custom-named signed-out account is kept as named.
fs.rmSync(path.join(HOME, '.claude.json'));
fs.writeFileSync(store, JSON.stringify({ version: 1, accounts: [{ id: 'a1', label: 'Work', configDir: '' }] }));
t.quickAdd();
assert.strictEqual(t.getAccounts()[0].auto, undefined); t.stopPending('a1');
console.log('PASS a signed-out account with its own name keeps it');
setTimeout(() => { fs.rmSync(T, { recursive: true, force: true }); process.exit(0); }, 300);
