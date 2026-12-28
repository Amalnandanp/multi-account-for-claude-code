// refreshUsage(): stubbed vscode, temp HOME, fake `claude` on the claudePath setting. Run: npm test
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const assert = require('assert');

const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));
const HOME = path.join(T, 'home');
fs.mkdirSync(HOME);
process.env.HOME = HOME;
const LOG = path.join(T, 'calls.jsonl');

// Fake claude: logs argv/cwd/CLAUDE_CONFIG_DIR, then writes a fresh cache like Claude Code does.
const FAKE = path.join(T, 'claude');
fs.writeFileSync(
  FAKE,
  `#!/usr/bin/env node
const fs=require('fs'),path=require('path'),os=require('os');
const dir=process.env.CLAUDE_CONFIG_DIR;
const st=fs.statSync(process.cwd());
fs.appendFileSync(${JSON.stringify(LOG)},JSON.stringify({argv:process.argv.slice(2),cwd:process.cwd(),mode:(st.mode&0o777),empty:fs.readdirSync(process.cwd()).length===0,dir:dir||null})+'\\n');
if (process.env.FAKE_MODE==='old') { process.stderr.write("error: unknown option '--safe-mode'\\n"); process.exit(1); }
if (process.env.FAKE_MODE==='none') process.exit(1);
const file=dir?path.join(dir,'.claude.json'):path.join(os.homedir(),'.claude.json');
const d=JSON.parse(fs.readFileSync(file,'utf8'));
d.cachedUsageUtilization={fetchedAtMs:Date.now(),accountUuid:'u1',utilization:{limits:[{kind:'session',percent:42,resets_at:new Date(Date.now()+3600e3).toISOString()}]}};
setTimeout(()=>{fs.writeFileSync(file,JSON.stringify(d));process.stdout.write('{"is_error":false,"num_turns":0}');},150);
`
);
fs.chmodSync(FAKE, 0o755);

// Accounts: default (~/.claude) is active and signed in with a 12-hour-old cache.
const cfg = (fetchedAtMs) => ({
  oauthAccount: { emailAddress: 'a@example.com', accountUuid: 'u1', organizationType: 'claude_pro' },
  ...(fetchedAtMs ? { cachedUsageUtilization: { fetchedAtMs, accountUuid: 'u1', utilization: { limits: [{ kind: 'session', percent: 5 }] } } } : {}),
});
fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify(cfg(Date.now() - 12 * 3600e3)));
fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a1', label: 'Work', configDir: '' }] }));

let focused = true;
const vscodeStub = {
  workspace: {
    workspaceFolders: undefined,
    isTrusted: true,
    getConfiguration: (sec) => ({
      get: (k) => (sec === 'claudeMultiAccount' && k === 'reloadAfterSwitch' ? 'always' : undefined),
      inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {}),
    }),
  },
  window: { get state() { return { focused }; } },
  extensions: { getExtension: () => undefined },
  commands: { executeCommand: () => Promise.resolve() },
};
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'vscode') return vscodeStub;
  return origLoad.call(this, req, ...rest);
};

// Load extension.js with test hooks appended (refreshAll is a module-level let, so it can be replaced).
const code = fs.readFileSync(SRC, 'utf8') +
  '\nmodule.exports.__t = { refreshUsage, refreshEveryAccount, usageTick, usageOf, accountInfo, activeAccount, findAccount, usageFetch, setRefreshAll: (f) => { refreshAll = f; } };\n';
const m = new Module(SRC, null);
m.filename = SRC;
m.paths = Module._nodeModulePaths(path.dirname(SRC));
m._compile(code, SRC);
const t = m.exports.__t;
let refreshes = 0;
t.setRefreshAll(() => refreshes++);

const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await wait(50); } throw new Error('timeout'); }
const usage = () => { const a = t.activeAccount(); return t.usageOf(a, t.accountInfo(a)); };

(async () => {
  const results = [];
  const ok = (name) => results.push('PASS ' + name);

  // 1. Stale cache: one fetch, with safe flags, run from the temp dir, default account => no CLAUDE_CONFIG_DIR.
  assert.strictEqual(usage().limits[0].percent, 5);
  t.refreshUsage();
  assert.strictEqual(usage().updating, true);
  t.refreshUsage(); t.refreshUsage(true); // ignored while one runs
  await until(() => t.usageFetch.accountId === '');
  let c = calls();
  assert.strictEqual(c.length, 1, 'exactly one run');
  assert.deepStrictEqual(c[0].argv, ['-p', '/usage', '--output-format', 'json', '--safe-mode', '--setting-sources', 'user', '--no-session-persistence']);
  assert.strictEqual(path.dirname(fs.realpathSync(os.tmpdir()) + '/x'), fs.realpathSync(os.tmpdir()));
  assert.ok(path.basename(c[0].cwd).startsWith('account-switcher-'), 'own folder: ' + c[0].cwd);
  assert.strictEqual(c[0].mode, 0o700, 'private folder');
  assert.ok(c[0].empty, 'empty folder');
  assert.ok(!fs.existsSync(c[0].cwd), 'folder removed afterwards');
  assert.strictEqual(c[0].dir, null);
  assert.strictEqual(usage().limits[0].percent, 42);
  assert.strictEqual(usage().updating, false);
  assert.ok(refreshes >= 2, 'UI refreshed before and after');
  ok('stale cache is fetched once, with safe flags, user settings only, in a new private empty folder that is removed');

  // 2. Fresh cache: automatic refresh does nothing.
  t.refreshUsage(); await wait(300);
  assert.strictEqual(calls().length, 1);
  ok('fresh cache: automatic refresh skipped');

  // 3. Refresh button within 15 s of the last try is ignored; after that it runs even with a fresh cache.
  t.refreshUsage(true); await wait(300);
  assert.strictEqual(calls().length, 1);
  t.usageFetch.tried.set('a1', Date.now() - 20000);
  t.refreshUsage(true);
  await until(() => t.usageFetch.accountId === '' && calls().length === 2);
  ok('refresh button: debounced, then forces a fetch');

  // 4. Signed-out account: never runs.
  const signedOut = path.join(HOME, '.claude-out');
  fs.mkdirSync(signedOut);
  fs.writeFileSync(path.join(signedOut, '.claude.json'), '{}');
  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a1', label: 'Work', configDir: '' }, { id: 'a2', label: 'Out', configDir: '~/.claude-out' }] }));
  vscodeStub.workspace.getConfiguration = (sec) => ({
    get: () => undefined,
    inspect: (k) => sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE }
      : sec === 'claudeCode' ? { globalValue: [{ name: 'CLAUDE_CONFIG_DIR', value: '~/.claude-out' }] } : {},
  });
  assert.strictEqual(t.activeAccount().id, 'a2');
  t.refreshUsage(true); await wait(300);
  assert.strictEqual(calls().length, 2);
  ok('signed-out account: no run');

  // 5. Non-default account gets its own CLAUDE_CONFIG_DIR; no cache at all counts as stale.
  fs.writeFileSync(path.join(signedOut, '.claude.json'), JSON.stringify(cfg(0)));
  t.refreshUsage();
  await until(() => t.usageFetch.accountId === '' && calls().length === 3);
  assert.strictEqual(fs.realpathSync(calls()[2].dir), fs.realpathSync(signedOut));
  ok('other account: runs with its own CLAUDE_CONFIG_DIR; missing cache counts as stale');

  // 6. Old CLI without the flags: marked unsupported, never retried.
  process.env.FAKE_MODE = 'old';
  t.usageFetch.tried.clear();
  t.refreshUsage(true);
  await until(() => t.usageFetch.accountId === '' && calls().length === 4);
  assert.strictEqual(t.usageFetch.unsupported, true);
  t.usageFetch.tried.clear(); t.refreshUsage(true); await wait(300);
  assert.strictEqual(calls().length, 4);
  ok('old CLI: flagged unsupported, no retries');

  // 6b. A project's own setting never chooses the account: Claude Code reads only the User value.
  process.env.FAKE_MODE = '';
  t.usageFetch.unsupported = false; t.usageFetch.tried.clear();
  vscodeStub.workspace.workspaceFolders = [{ uri: { fsPath: '/repo' } }];
  vscodeStub.workspace.isTrusted = false;
  vscodeStub.workspace.getConfiguration = (sec) => ({
    get: () => undefined,
    inspect: (k) => sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE }
      : sec === 'claudeCode' ? { globalValue: [{ name: 'CLAUDE_CONFIG_DIR', value: '~/.claude-out' }], workspaceValue: [{ name: 'CLAUDE_CONFIG_DIR', value: '~/.claude-elsewhere' }] } : {},
  });
  assert.strictEqual(t.activeAccount().id, 'a2', 'the project setting is ignored');
  t.refreshUsage(true);
  await until(() => t.usageFetch.accountId === '' && calls().length === 5);
  vscodeStub.workspace.isTrusted = true;
  vscodeStub.workspace.workspaceFolders = undefined;
  ok('a project setting never chooses the account');

  // 6c. The Usage view's Refresh fetches the account picked there, even when it isn't the active one.
  t.usageFetch.tried.clear();
  t.refreshUsage(true, t.findAccount('a1'));
  await until(() => t.usageFetch.accountId === '' && calls().length === 6);
  assert.strictEqual(calls()[5].dir, null, 'runs with the picked (default) account, not the active one');
  ok('Refresh in the Usage view updates the account picked there');

  // 6c2. Refresh in the Accounts view: every signed-in account, one after another.
  {
    fs.writeFileSync(path.join(signedOut, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'b@example.com', accountUuid: 'u2' } }));
    const from = calls().length;
    t.usageFetch.tried.clear();
    t.refreshEveryAccount();
    await until(() => t.usageFetch.accountId === '' && calls().length >= from + 1);
    await wait(600);
    const dirs = calls().slice(from).map((c) => c.dir);
    assert.deepStrictEqual(dirs, [signedOut, null], 'the active account first, then the other one');
    // The timer also keeps an account that isn't active current, once its copy is 10 minutes old.
    t.usageFetch.tried.clear();
    fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify(cfg(Date.now() - 11 * 60000)));
    t.usageTick();
    await until(() => t.usageFetch.accountId === '' && calls().length === from + 3);
    assert.strictEqual(calls()[from + 2].dir, null, 'the default account, not active');
    ok('Refresh updates every signed-in account; the timer keeps the others current');
  }

  // 6d. While Claude is used, fresh numbers come about a minute after the last ones, without an "updating" sign.
  {
    const file = path.join(HOME, '.claude.json');
    const at = (ms) => fs.writeFileSync(file, JSON.stringify(cfg(Date.now() - ms)));
    vscodeStub.workspace.getConfiguration = (sec) => ({ get: () => undefined, inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {}) });
    fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a1', label: 'Work', configDir: '' }] }));
    const project = path.join(HOME, '.claude', 'projects', 'p');
    fs.mkdirSync(project, { recursive: true });
    const session = path.join(project, 's.jsonl');
    fs.writeFileSync(session, '{}');
    const used = (ago) => fs.utimesSync(session, new Date(Date.now() - ago), new Date(Date.now() - ago));
    const reset = () => (t.usageFetch.tried.clear(), t.usageFetch.failed.clear());
    const n = calls().length;
    reset(); at(120000); used(300000);
    t.usageTick(); await wait(200);
    assert.strictEqual(calls().length, n, 'not used since the last fetch: a 2-minute-old copy is left alone');
    used(5000); at(30000); t.usageTick(); await wait(200);
    assert.strictEqual(calls().length, n, 'used, but fetched less than a minute ago');
    at(70000); t.usageTick();
    assert(t.usageFetch.accountId === 'a1' && usage().updating === false, 'no updating sign');
    await until(() => t.usageFetch.accountId === '');
    assert.strictEqual(calls().length, n + 1, 'used, and over a minute old: fetched');
    assert.strictEqual(usage().limits[0].percent, 42);
    // A copy Claude Code saved by itself is drawn on the next look, with no fetch.
    t.usageTick();
    const drawn = refreshes;
    t.usageTick();
    assert.strictEqual(refreshes, drawn, 'nothing new: no redraw');
    at(1000); t.usageTick();
    assert(refreshes === drawn + 1 && calls().length === n + 1, "Claude Code's own new numbers are drawn");
    // Nothing new comes back: the next try waits 10 minutes.
    process.env.FAKE_MODE = 'none'; reset(); at(70000); used(1000);
    t.usageTick(); await until(() => t.usageFetch.accountId === '');
    assert.strictEqual(calls().length, n + 2);
    t.usageFetch.tried.set('a1', Date.now() - 120000); t.usageTick(); await wait(200);
    assert.strictEqual(calls().length, n + 2, 'waits after a failed try');
    t.usageFetch.tried.set('a1', Date.now() - 11 * 60000); t.usageTick();
    await until(() => t.usageFetch.accountId === '' && calls().length === n + 3);
    ok('while Claude is used the numbers follow within about a minute; new saved numbers are drawn; failures back off');
  }

  // 7. Workspace-chosen claudePath is ignored (only the user's global setting counts).
  const before7 = calls().length;
  delete process.env.FAKE_MODE;
  t.usageFetch.unsupported = false; t.usageFetch.tried.clear();
  vscodeStub.workspace.getConfiguration = (sec) => ({
    get: () => undefined,
    inspect: (k) => sec === 'claudeMultiAccount' && k === 'claudePath' ? { workspaceValue: FAKE } : {},
  });
  process.env.PATH = '/nonexistent';
  t.refreshUsage(true); await wait(500);
  assert.strictEqual(calls().length, before7, 'workspace claudePath must not run');
  ok('workspace claudePath is never run');

  console.log(results.join('\n'));
  fs.rmSync(T, { recursive: true, force: true });
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
