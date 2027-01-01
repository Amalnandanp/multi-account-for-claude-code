// With no account signed in: Usage, Settings and the dashboard are away, the status bar only offers to sign in, and the
// start asks Claude Code once and nothing else. Loading is never shown as empty, and new downloads from claude.ai
// appear by themselves. Mostly POSIX (a shell script stands in for claude). Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), Module = require('module'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'so-'));
const HOME = path.join(T, 'home'), FAKE = path.join(T, 'claude'), LOG = path.join(T, 'log'), LOGIN = path.join(T, 'login.json');
fs.mkdirSync(HOME);
process.env.HOME = process.env.USERPROFILE = HOME;
delete process.env.CLAUDE_CONFIG_DIR;
// "auth status" answers after a moment, signed in when login.json is there; "auth logout" signs out.
fs.writeFileSync(FAKE, `#!/bin/sh
echo "$*" >> "${LOG}"
case "$1 $2" in
"auth status") sleep 0.3; if [ -f "${LOGIN}" ]; then cat "${LOGIN}"; else echo '{"loggedIn":false}'; fi;;
"auth logout") rm -f "${LOGIN}" "$HOME/.claude.json";;
"auth login") echo "login --email --sso --console"; [ "$3" = "--help" ] || sleep 30;;
"--version ") echo "2.1.0 (Claude Code)";;
esac`);
fs.chmodSync(FAKE, 0o755);
const runs = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean) : []);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what) => {
  for (let i = 0; i < 400; i++) {
    if (f()) return;
    await sleep(20);
  }
  assert.fail(`timed out: ${what}`);
};

// ---------- a vscode stub ----------
const noop = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : noop), apply: () => noop });
const D = () => ({ dispose() {} });
const memento = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => void m.set(k, v) };
};
function start({ saved, configDir } = {}) {
  const w = { commands: new Map(), context: {}, contexts: [], ran: [], panels: [], views: new Map(), bar: { show() {}, dispose() {} }, focus: null, serializer: null };
  const panel = () => {
    const gone = [], on = [];
    const p = { visible: true, closed: false, sent: [], webview: { asWebviewUri: (u) => String(u), postMessage: (m) => (p.sent.push(m), Promise.resolve(true)), onDidReceiveMessage: (f) => (on.push(f), D()) }, onDidChangeViewState: D, onDidDispose: (f) => (gone.push(f), D()), reveal() {}, dispose() { p.closed = true; gone.forEach((f) => f()); } };
    return p;
  };
  const Uri = { file: (p) => ({ fsPath: p }), joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }), parse: (s) => ({ toString: () => s }) };
  const stub = {
    Uri, ViewColumn: { Active: -1 }, StatusBarAlignment: { Right: 2 }, ConfigurationTarget: { Global: 1 }, ThemeColor: function () {},
    MarkdownString: function () { this.value = ''; this.appendMarkdown = (t) => (this.value += t); this.appendText = (t) => (this.value += t); },
    env: { appName: 'Visual Studio Code', openExternal: async () => true, clipboard: {} },
    extensions: { getExtension: () => undefined, onDidChange: D },
    workspace: { isTrusted: true, getConfiguration: (sec) => ({ get: () => undefined, inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : configDir && k === 'environmentVariables' ? { globalValue: [{ name: 'CLAUDE_CONFIG_DIR', value: configDir }] } : {}), update: async () => {} }), onDidChangeConfiguration: D, onDidGrantWorkspaceTrust: D, onDidChangeWorkspaceFolders: D },
    window: {
      state: { focused: true }, activeColorTheme: { kind: 2 },
      createWebviewPanel: () => (w.panels.push(panel()), w.panels[w.panels.length - 1]),
      registerWebviewPanelSerializer: (_t, s) => ((w.serializer = s), D()),
      registerWebviewViewProvider: (id, p) => (w.views.set(id, p), D()),
      createStatusBarItem: () => w.bar, onDidChangeActiveColorTheme: D, onDidChangeWindowState: (f) => ((w.focus = f), D()),
      showInformationMessage: async () => {}, showWarningMessage: async () => {}, showErrorMessage: async () => {},
    },
    commands: {
      registerCommand: (id, f) => (w.commands.set(id, f), D()),
      executeCommand: async (id, ...a) => {
        if (id === 'setContext') return void ((w.context[a[0]] = a[1]), a[0].endsWith('signedOut') && w.contexts.push(a[1]));
        w.ran.push(id);
        return w.commands.has(id) ? w.commands.get(id)(...a) : undefined;
      },
    },
  };
  const any = new Proxy(stub, { get: (t, k) => (k in t ? t[k] : noop) });
  const load = Module._load;
  Module._load = function (r, ...a) { return r === 'vscode' ? any : load.call(this, r, ...a); };
  const SRC = path.join(ROOT, 'src', 'extension.js');
  const m = new Module(SRC, null);
  m.filename = SRC;
  m.paths = Module._nodeModulePaths(path.dirname(SRC));
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(ROOT, 'src'))) delete require.cache[k];
  m._compile(`${fs.readFileSync(SRC, 'utf8')}\nmodule.exports.__t = { getAccounts, signOut, removeAccount, quickAdd, pending, stopPending, freeFolder, signInState, dash: () => dashboard, deps };`, SRC);
  Module._load = load;
  w.t = m.exports.__t;
  w.ctx = { globalState: memento(saved), workspaceState: memento(), extensionUri: { fsPath: ROOT }, subscriptions: [], environmentVariableCollection: { replace() {}, delete() {} } };
  m.exports.activate(w.ctx);
  w.accounts = () => w.views.get('claudeMultiAccount.accounts').state();
  w.stop = () => w.ctx.subscriptions.forEach((s) => s && s.dispose && s.dispose());
  w.panel = panel;
  return w;
}
const OAUTH = JSON.stringify({ oauthAccount: { emailAddress: 'a@example.com', displayName: 'Ann', accountUuid: 'u-a' } });

/** An empty account list, also with a folder left in Claude Code's setting and on Windows: Sign in, never "Unknown account". */
async function emptyList() {
  const store = path.join(HOME, '.claude-multi-account.json'), real = process.platform;
  for (const [platform, configDir] of [[real, ''], [real, path.join(HOME, '.claude-account-2')], ['win32', ''], ['win32', 'C:\\Users\\ann\\.claude-account-2']]) {
    fs.writeFileSync(store, JSON.stringify({ version: 1, accounts: [] }));
    Object.defineProperty(process, 'platform', { value: platform });
    const w = start({ configDir });
    try {
      assert(/Account Hub · Sign in$/.test(w.bar.text) && w.bar.command === 'claudeMultiAccount.manage', `${platform} "${configDir}": ${w.bar.text}`);
      w.ran.length = 0;
      await w.commands.get('claudeMultiAccount.switch')();
      assert.deepStrictEqual(w.ran, ['claudeMultiAccount.accounts.focus'], 'Switch opens Accounts, not the list at the top');
    } finally {
      w.stop();
      Object.defineProperty(process, 'platform', { value: real });
    }
  }
  fs.rmSync(store, { force: true });
  fs.rmSync(LOG, { force: true });
  console.log('PASS with an empty account list the status bar offers to sign in, on Windows too');
}

async function signedOut() {
  // ---------- start with nobody signed in ----------
  let w = start();
  assert(/Checking…/.test(w.bar.text) && w.accounts().signIn === 'checking' && w.accounts().accounts[0].checking, 'until Claude Code answers: Checking, not signed out');
  assert.strictEqual(w.context['claudeMultiAccount.signedOut'], true, 'a first start hides Usage and Settings at once');
  await until(() => w.t.signInState() === 'out', 'the answer');
  await sleep(500);
  assert.deepStrictEqual(runs(), ['auth status --json'], 'the start asks Claude Code once, nothing else');
  assert(/Account Hub · Sign in$/.test(w.bar.text), w.bar.text);
  assert.strictEqual(w.bar.command, 'claudeMultiAccount.manage');
  assert.deepStrictEqual(w.bar.tooltip.value.match(/command:[\w.]+/g), ['command:claudeMultiAccount.manage'], 'signing in is the only thing offered');
  assert.strictEqual(w.accounts().accounts[0].checking, false);
  // Coming back to the window starts nothing either while the answer is fresh.
  w.focus({ focused: true });
  await sleep(200);
  assert.deepStrictEqual(runs(), ['auth status --json']);
  // The dashboard doesn't open: Accounts, to sign in.
  w.ran.length = 0;
  await w.commands.get('claudeMultiAccount.openDashboard')('skills');
  assert(!w.panels.length && w.ran.includes('claudeMultiAccount.accounts.focus'), 'no dashboard');
  const tab = w.panel();
  await w.serializer.deserializeWebviewPanel(tab, {});
  assert(tab.closed, 'a tab left open from before the reload closes');
  console.log('PASS nobody signed in: one question to Claude Code, only signing in is offered, no dashboard');

  // ---------- signing in brings everything back ----------
  fs.writeFileSync(path.join(HOME, '.claude.json'), OAUTH);
  w.focus({ focused: true });
  assert.strictEqual(w.context['claudeMultiAccount.signedOut'], false, 'the views are back');
  await until(() => runs().some((r) => r === '--version') && runs().some((r) => r.startsWith('-p /usage')), 'the work that waited starts');
  await w.commands.get('claudeMultiAccount.openDashboard')('extension');
  assert(w.panels.length === 1 && !w.panels[0].closed, 'the dashboard opens');

  // ---------- the last account signs out ----------
  fs.writeFileSync(LOGIN, '{"loggedIn":true,"email":"a@example.com"}');
  await w.t.signOut(w.t.getAccounts()[0]);
  assert.strictEqual(w.t.signInState(), 'out');
  assert(w.panels[0].closed && w.context['claudeMultiAccount.signedOut'] === true, 'the open dashboard closes');
  console.log('PASS signing in brings the views and the dashboard back; signing out the last account closes it');

  // ---------- every account removed: like a first install ----------
  await w.t.removeAccount(w.t.getAccounts()[0], false);
  assert.deepStrictEqual(w.t.getAccounts(), []);
  assert(/Account Hub · Sign in$/.test(w.bar.text) && w.context['claudeMultiAccount.signedOut'] === true);
  w.t.quickAdd();
  let [a] = w.t.getAccounts();
  assert(a && a.configDir === '' && a.auto && w.t.pending.get(a.id).kind === 'login', "the first account uses Claude Code's own folder");
  assert(/Sign in$/.test(w.bar.text), 'not Checking while the browser is open');
  w.t.stopPending(a.id);
  // Claude Code still signed in there: it comes back without a new sign-in.
  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [] }));
  fs.writeFileSync(path.join(HOME, '.claude.json'), OAUTH);
  w.t.quickAdd();
  [a] = w.t.getAccounts();
  assert(a.label === 'Ann' && !a.auto && !w.t.pending.has(a.id));
  assert.strictEqual(w.t.freeFolder(), '~/.claude-account-hub-2', 'the next account gets its own folder');
  w.stop();
  console.log('PASS with every account removed, adding one works as after a first install');

  // ---------- some signed in: all stays; an unanswered start keeps what was there ----------
  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'x', label: 'Work', configDir: '~/.claude-x' }, { id: 'y', label: 'Ann', configDir: '' }] }));
  w = start();
  assert.strictEqual(w.context['claudeMultiAccount.signedOut'], false, 'one signed-in account is enough');
  w.stop();
  fs.rmSync(path.join(HOME, '.claude.json'));
  fs.writeFileSync(LOGIN, '{"loggedIn":true,"email":"a@example.com"}');
  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'y', label: 'Ann', configDir: '' }] }));
  w = start({ saved: { 'signIn.any': true } });
  assert.strictEqual(w.t.signInState(), 'checking');
  assert.strictEqual(w.context['claudeMultiAccount.signedOut'], false, 'signed in last time: the views stay while Claude Code is asked');
  const opening = w.commands.get('claudeMultiAccount.openDashboard')('extension');
  assert(!w.panels.length, 'the dashboard waits for the answer');
  await opening;
  assert.strictEqual(w.panels.length, 1);
  assert(!w.contexts.includes(true), 'the views never went away');
  w.stop();
  console.log('PASS one signed-in account keeps everything, and the views stay while Claude Code is asked');
}

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function viewOf(file, id) {
  const win = { ICONS: {}, Skeleton: { html: (shape, text) => text }, matchMedia: () => ({ matches: false }) };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', file), 'utf8'), { window: win, document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} });
  return (data) => win.DashboardSections[id].render({ data, loading: !data, error: '', account: { id: 'w', label: 'Work' }, esc, icon: () => '', post() {}, nudge() {} });
}

async function loading() {
  const sk = require('../src/skills');
  const { viewData } = require('../src/skills-section');
  const draw = viewOf('skills.js', 'skills');
  const dir = path.join(T, 'acc');
  fs.mkdirSync(path.join(dir, 'skills', 'mine'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'mine', 'SKILL.md'), '---\nname: mine\ndescription: d\n---\nx');
  const opts = { account: { id: 'w', configDir: dir, accountUuid: '11111111-1111-1111-1111-111111111111' }, workspaceFolders: [], home: HOME, managedDir: null };
  const none = { ...viewData({ configDir: dir, skills: [], errors: [], settings: {} }, { hasWorkspace: false, home: HOME }), newPlaces: {} };
  const EMPTY = 'No skills for Work yet';
  assert(/Reading skills/.test(draw(null)) && !draw(null).includes(EMPTY), 'before the first read: loading');
  assert(draw(none).includes(EMPTY), 'a finished read that found nothing: empty');
  const sync = (o) => draw({ ...none, sync: { at: 0, busy: false, tried: false, ...o } });
  assert(sync().includes('Get them now') && !sync().includes(EMPTY), 'never downloaded: says so, and offers it');
  assert(sync({ busy: true }).includes('Downloading') && !sync({ busy: true }).includes(EMPTY));
  assert(sync({ tried: true }).includes(EMPTY) && sync({ at: 5 }).includes(EMPTY), 'downloaded, or it can’t be: empty');

  // A folder that can't be read is an error, not an empty list, and isn't kept.
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    const cache = sk.createCache();
    fs.chmodSync(path.join(dir, 'skills'), 0);
    const bad = await cache.get(opts);
    fs.chmodSync(path.join(dir, 'skills'), 0o755);
    assert(!bad.skills.length && bad.errors.length, 'noted');
    const page = draw({ ...none, ...viewData(bad, { hasWorkspace: false, home: HOME }) });
    assert(page.includes('Try again') && !page.includes(EMPTY));
    assert.strictEqual((await cache.get(opts)).skills.length, 1, 'read again the next time');
  }
  console.log('PASS Skills: loading, an error and a missing download never look like an empty list');

  // Claude Code's first download from claude.ai, while the page is open.
  const cache = sk.createCache();
  let seen = (await cache.get(opts)).skills.length;
  let plugins = 0;
  const w1 = cache.watch(opts, async () => (seen = (await cache.get(opts)).skills.length));
  const w2 = sk.createWatcher(sk.pluginTargets(opts.account), () => plugins++);
  const bucket = '22222222-2222-2222-2222-222222222222_11111111-1111-1111-1111-111111111111';
  // The system starts watching a moment after it is asked, and misses what is made before that.
  await sleep(500);
  for (const k of ['skills', 'plugins']) fs.mkdirSync(path.join(dir, k, 'synced', bucket), { recursive: true });
  // A slow machine reports the new folders late: wait until both are watched, then until the watching has started.
  const watches = (w, k) => w.watched().includes(path.join(dir, k, 'synced', bucket));
  await until(() => watches(w1, 'skills') && watches(w2, 'plugins'), 'the new folders are watched');
  await sleep(900);
  const early = plugins;
  for (const n of ['a', 'b', 'c']) {
    fs.mkdirSync(path.join(dir, 'skills', 'synced', bucket, n));
    fs.writeFileSync(path.join(dir, 'skills', 'synced', bucket, n, 'SKILL.md'), `---\nname: ${n}\ndescription: d\n---\nx`);
  }
  fs.writeFileSync(path.join(dir, 'plugins', 'synced', bucket, '.last-complete-round'), '');
  await until(() => seen === 4 && plugins > early, 'the new skills and plugins');
  w1.dispose();
  w2.dispose();
  console.log('PASS skills and plugins that Claude Code downloads later appear by themselves');

  const plug = viewOf('plugins.js', 'plugins');
  const p = { groups: [], found: null, unread: 0, failed: false, project: null };
  assert(/Reading plugins/.test(plug(null)) && /Reading plugins/.test(plug({ ...p, checking: true })), 'nothing yet and Claude Code still asked: loading');
  assert(!/Reading plugins/.test(plug({ ...p, checking: false })));
  assert(plug({ ...p, sync: { at: 0 } }).includes('Get them now') && !plug({ ...p, sync: { at: 1 } }).includes('Get them now'));
  assert(/Downloading/.test(plug({ ...p, sync: { at: 0, busy: true } })));
  console.log('PASS Plugins: loading until Claude Code has answered, and the download is offered');
}

(async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const when = Object.fromEntries(pkg.contributes.views.claudeMultiAccount.map((v) => [v.name, v.when || '']));
  assert(!when.Accounts && /&& !claudeMultiAccount\.signedOut$/.test(when.Usage) && /&& !claudeMultiAccount\.signedOut$/.test(when.Settings));
  assert.strictEqual(pkg.contributes.menus.commandPalette.find((m) => m.command === 'claudeMultiAccount.openDashboard').when, '!claudeMultiAccount.signedOut');
  await emptyList();
  if (process.platform !== 'win32') await signedOut();
  await loading();
  fs.rmSync(T, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
