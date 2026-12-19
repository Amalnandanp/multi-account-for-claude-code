// Sign-in end dates with several accounts: each account is asked with its own folder, keeps its own date and
// overlay, and a renewed date clears only that account's overlay. POSIX only. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'se-')); const HOME = path.join(T, 'home'); fs.mkdirSync(HOME); process.env.HOME = HOME;
delete process.env.CLAUDE_CONFIG_DIR;
// A fake claude: "auth status" prints status.json from the folder it was run for, and logs that folder.
const FAKE = path.join(T, 'claude'), LOG = path.join(T, 'log');
fs.writeFileSync(FAKE, `#!/bin/sh
D="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
if [ "$1 $2" = "auth status" ]; then echo "\${CLAUDE_CONFIG_DIR:-default}" >> "${LOG}"; cat "$D/status.json"; exit 0; fi
exit 0`);
fs.chmodSync(FAKE, 0o755);

const stub = {
  workspace: { isTrusted: true, getConfiguration: (sec) => ({ get: () => undefined, inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {}) }) },
  window: { state: { focused: false }, showWarningMessage: () => Promise.resolve() },
  extensions: { getExtension: () => undefined },
  commands: { executeCommand: () => Promise.resolve() },
  env: {},
};
const orig = Module._load;
Module._load = function (r, ...a) { return r === 'vscode' ? stub : orig.call(this, r, ...a); };
const code = fs.readFileSync(SRC, 'utf8') +
  '\nmodule.exports.__t = { checkSignInExpiry, isExpired, loginState, loadLoginState, setRefreshAll: (f) => { refreshAll = f; }, init: (g) => { memento = g; } };\n';
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC)); m._compile(code, SRC);
const t = m.exports.__t;
t.setRefreshAll(() => {});
const data = new Map();
t.init({ get: (k) => data.get(k), update: (k, v) => (data.set(k, v), Promise.resolve()) });

const H = 36e5, D = 864e5, now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const account = (dir, email, endsAt) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir === path.join(HOME, '.claude') ? HOME : dir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email, accountUuid: 'u-' + email } }));
  fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email, loginExpiresAt: iso(endsAt) }));
};
const DEF = path.join(HOME, '.claude'), WORK = path.join(HOME, '.claude-work');
account(DEF, 'home@example.com', now - H); // the default folder's sign-in has run out
account(WORK, 'work@example.com', now + 20 * D); // the other one still works
fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'home', label: 'Home', configDir: '' }, { id: 'work', label: 'Work', configDir: WORK }] }));
const home = { id: 'home', label: 'Home', configDir: '' }, work = { id: 'work', label: 'Work', configDir: WORK };

(async () => {
  await t.checkSignInExpiry({ force: true });
  assert.deepStrictEqual(fs.readFileSync(LOG, 'utf8').trim().split('\n').sort(), [WORK, 'default'].sort(), 'each account asked once, with its own folder');
  assert.strictEqual(t.loginState.get('home').expiresAt, now - H, "the default account keeps its own date");
  assert.strictEqual(t.loginState.get('work').expiresAt, now + 20 * D, "the other account keeps its own date");
  assert(t.isExpired(home) && !t.isExpired(work), 'only the run-out account shows Sign in again');
  const saved = data.get('signIn.state');
  assert(saved.home.expiresAt === now - H && saved.work.expiresAt === now + 20 * D, 'both dates saved, each under its account');
  console.log('PASS each account is asked with its own folder and keeps its own end date and overlay');

  // Start-up: the saved answers show at once, and nothing is asked while no date is due.
  t.loginState.clear(); fs.writeFileSync(LOG, '');
  t.loadLoginState();
  assert(t.isExpired(home) && !t.isExpired(work), 'overlay from the saved answers, before any claude run');
  console.log('PASS saved end dates show at start-up');

  // Claude renews the default account's sign-in; 10 minutes later it is asked again and only its overlay clears.
  account(DEF, 'home@example.com', now + 30 * D);
  const realNow = Date.now; Date.now = () => realNow() + 11 * 6e4;
  await t.checkSignInExpiry({ force: true });
  Date.now = realNow;
  assert.deepStrictEqual(fs.readFileSync(LOG, 'utf8').trim().split('\n'), ['default'], 'only the run-out account is asked again');
  assert(!t.isExpired(home) && !t.isExpired(work), 'a renewed date clears the overlay');
  assert.strictEqual(data.get('signIn.state').home.expiresAt, now + 30 * D, 'the renewed date is saved');
  console.log('PASS a renewed date clears only that account, and is saved');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
