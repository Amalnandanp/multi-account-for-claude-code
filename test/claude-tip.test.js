// The Claude tip: at the bottom of the Accounts view and in Claude settings, closed in both at once, never together with
// the rating card, a sign-in or the add form, and the guide read at most once a day while the view shows. Run: npm test
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), assert = require('assert');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'tip-home-'));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;

// ---------- a small vscode stub ----------
const calls = { created: 0, revealed: 0, commands: [], registered: new Map(), serializers: new Map() };
function fakePanel() {
  const listeners = { message: [], dispose: [], view: [] };
  const panel = {
    visible: true,
    viewColumn: 1,
    sent: [],
    iconPath: undefined,
    webview: {
      html: '',
      options: {},
      cspSource: 'vscode-resource:',
      asWebviewUri: (u) => `vscode-resource:${u.fsPath}`,
      postMessage: (m) => (panel.sent.push(m), Promise.resolve(true)),
      onDidReceiveMessage: (f) => (listeners.message.push(f), { dispose() {} }),
    },
    onDidChangeViewState: (f) => (listeners.view.push(f), { dispose() {} }),
    onDidDispose: (f) => (listeners.dispose.push(f), { dispose() {} }),
    reveal: () => calls.revealed++,
    dispose: () => listeners.dispose.forEach((f) => f()),
    receive: (m) => Promise.all(listeners.message.map((f) => f(m))),
  };
  return panel;
}
let lastPanel;
const opened = [], views = new Map();
const Uri = {
  file: (p) => ({ fsPath: p, toString: () => p }),
  joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p), toString: () => path.join(u.fsPath, ...p) }),
  parse: (s) => ({ fsPath: s, toString: () => s }),
};
// Anything the extension reaches for that this test doesn't care about: a callable that returns itself.
const noop = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : noop), apply: () => noop });
const memento = () => {
  const data = new Map();
  return { get: (k, d) => (data.has(k) ? data.get(k) : d), update: (k, v) => (data.set(k, v), Promise.resolve()), keys: () => [...data.keys()] };
};
const stub = {
  Uri,
  ViewColumn: { Active: -1, One: 1 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  ConfigurationTarget: { Global: 1 },
  ThemeColor: function (id) { this.id = id; },
  MarkdownString: function () { return { appendMarkdown() {}, isTrusted: false, supportHtml: false }; },
  EventEmitter: function () { return { event: noop, fire() {}, dispose() {} }; },
  version: '1.99.0',
  env: { appName: 'Visual Studio Code', openExternal: (u) => (opened.push(String(u)), Promise.resolve(true)), clipboard: { writeText: () => Promise.resolve() } },
  extensions: { getExtension: () => undefined, onDidChange: () => ({ dispose() {} }), all: [] },
  workspace: {
    workspaceFolders: undefined,
    isTrusted: true,
    getConfiguration: () => ({ get: () => undefined, inspect: () => ({}), update: () => Promise.resolve() }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
    onDidGrantWorkspaceTrust: () => ({ dispose() {} }),
    onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
  },
  window: {
    state: { focused: true },
    createWebviewPanel: (type, title, column, options) => {
      calls.created++;
      lastPanel = fakePanel();
      lastPanel.type = type;
      lastPanel.title = title;
      lastPanel.webview.options = options;
      return lastPanel;
    },
    registerWebviewPanelSerializer: (type, s) => (calls.serializers.set(type, s), { dispose() {} }),
    registerWebviewViewProvider: (id, p) => (views.set(id, p), { dispose() {} }),
    createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
    onDidChangeActiveColorTheme: () => ({ dispose() {} }),
    onDidChangeWindowState: () => ({ dispose() {} }),
    showInformationMessage: () => Promise.resolve(),
    showWarningMessage: () => Promise.resolve(),
    showErrorMessage: () => Promise.resolve(),
    activeColorTheme: { kind: 2 },
  },
  commands: {
    registerCommand: (id, f) => (calls.registered.set(id, f), { dispose() {} }),
    executeCommand: (id, ...a) => {
      calls.commands.push([id, ...a]);
      const f = calls.registered.get(id);
      return Promise.resolve(f ? f(...a) : undefined);
    },
  },
};
const o = Module._load;
Module._load = function (r, ...a) {
  return r === 'vscode' ? stub : o.call(this, r, ...a);
};
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const wait = () => new Promise((r) => setTimeout(r, 20));
// No real network: the guide is read through skill-store's get().
const fetched = [];
const packaged = require('../src/model-guide.json');
const tip = { id: 'new-tip', title: 'One model', from: '2020-01-01', until: '2099-01-01', text: 'Pick <b>one</b> model.', url: 'https://code.claude.com/docs/en/model-config' };
require('../src/skill-store').get = async (url) => (fetched.push(url), { status: 200, body: Buffer.from(JSON.stringify({ ...packaged, updated: '2098-01-01', advice: [tip] })) });

(async () => {
  // ---------- the extension ----------
  fs.mkdirSync(path.join(HOME, '.claude'));
  fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'alex@example.com', accountUuid: 'u1' } }));
  const global = memento();
  await global.update('settings.adviceClosed', ['new-tip']); // closed before 2.21.1: shows again
  const context = { globalState: global, workspaceState: memento(), extensionUri: Uri.file(ROOT), subscriptions: [], environmentVariableCollection: { replace() {}, delete() {}, description: '' } };
  require('../src/extension').activate(context);
  await wait();
  assert.deepStrictEqual(fetched, [], 'nothing is read while no view shows');
  const sidebar = views.get('claudeMultiAccount.accounts');
  const view = fakePanel();
  view.onDidChangeVisibility = () => ({ dispose() {} });
  sidebar.resolveWebviewView(view);
  await view.receive({ type: 'ready' });
  await wait();
  const now = () => [...view.sent].reverse().find((m) => m.type === 'state');
  assert.deepStrictEqual([fetched.length, now().tip], [1, { id: 'new-tip', title: 'One model', text: tip.text, more: 0 }], 'a newer tip shows once it is read, without its address');
  await view.receive({ type: 'ready' });
  await wait();
  assert.strictEqual(fetched.length, 1, 'once a day');
  await view.receive({ type: 'tipShow' });
  assert.deepStrictEqual(calls.commands.filter(([id]) => id === 'claudeMultiAccount.openDashboard'), [['claudeMultiAccount.openDashboard', 'claude']]); // others may run in between
  await lastPanel.receive({ type: 'ready' });
  await wait();
  const settings = () => [...lastPanel.sent].reverse().find((m) => m.type === 'section' && m.data);
  assert(settings().data.tips[0].id === 'new-tip' && settings().data.showTips > 0, 'Claude settings opens with the same tip open');
  await lastPanel.receive({ type: 'settings:advice-open', id: 'new-tip' });
  await lastPanel.receive({ type: 'settings:advice-open', id: 'https://evil.example/' });
  assert.deepStrictEqual(opened, [tip.url], 'only the tip\'s own page opens');
  await global.update('rating', { firstSeen: 1, switches: 9 });
  await view.receive({ type: 'ready' });
  assert.deepStrictEqual([now().rating, now().tip], [true, null], 'never together with the rating card');
  await view.receive({ type: 'rateNever' });
  assert(now().tip);
  assert.strictEqual(settings().data.tips[0].unread, true);
  await lastPanel.receive({ type: 'settings:tips-read', ids: ['other'] });
  assert(now().tip, 'an unknown tip changes nothing');
  await lastPanel.receive({ type: 'settings:tips-read', ids: ['new-tip'] });
  await wait();
  assert.deepStrictEqual([now().tip, global.get('settings.tipsRead')], [null, ['new-tip']], 'read in Claude settings: gone from the side panel');
  const drawn = lastPanel.sent.length;
  await lastPanel.receive({ type: 'refresh' });
  for (let i = 0; i < 50 && !lastPanel.sent.slice(drawn).some((m) => m.type === 'section' && m.data); i++) await wait();
  assert(lastPanel.sent.length > drawn && settings().data.tips[0].id === 'new-tip' && !settings().data.tips[0].unread, 'and still in Claude settings');
  assert.strictEqual(global.get('settings.adviceClosed'), undefined, 'tips closed before 2.21.1 are forgotten');
  // Each tip is read on its own: with every tip read, one that comes later still shows.
  const { createModelGuide } = require('../src/model-guide');
  const later = { ...tip, id: 'later-tip', from: '2020-02-01' };
  const kept = { 'settings.tipsRead': ['new-tip'] };
  const { KEY } = require('../src/model-guide');
  kept[KEY] = { at: Date.now(), guide: { ...packaged, updated: '2098-01-02', advice: [tip, later] } };
  const g = createModelGuide({ state: { get: (k) => kept[k], update: async (k, v) => void (kept[k] = v) } });
  assert.deepStrictEqual([g.unreadTips().map((t) => t.id), g.tips().map((t) => t.id)], [['later-tip'], ['later-tip', 'new-tip']], 'a new tip shows although the older one is read');
  console.log('PASS the Claude tip: read once a day, opened, gone from the side panel once read, never with the rating card');

  // ---------- the card ----------
  const app = { innerHTML: '', addEventListener: (t, f) => (app[t] = f), querySelector: () => null, querySelectorAll: () => [] };
  const win = { ICONS: {}, innerWidth: 300, innerHeight: 700, addEventListener: (t, f) => (win[t] = f) };
  const doc = { body: { dataset: {}, classList: { toggle() {}, contains: () => false } }, activeElement: null, addEventListener() {}, getElementById: (id) => (id === 'app' ? app : null) };
  const posted = [];
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'sidebar.js'), 'utf8'), { window: win, document: doc, CSS: { escape: (x) => x }, setInterval() {}, setTimeout() {}, clearTimeout() {}, acquireVsCodeApi: () => ({ getState: () => null, setState() {}, postMessage: (m) => posted.push({ ...m }) }) });
  const one = { id: 'new-tip', title: 'One model', text: tip.text, more: 0 };
  const draw = (extra) => (win.message({ data: { ...now(), rating: false, tip: one, ...extra } }), app.innerHTML);
  const html = draw({});
  assert(html.includes('<b>One model.</b> Pick &lt;b&gt;one&lt;/b&gt; model.</p>') && !/Read more|Open Claude settings/.test(html) && html.indexOf('tip-card') > html.indexOf('Add account') && !/tip-count/.test(html), 'below Add account, its text escaped');
  assert(/tip-count">2 more</.test(draw({ tip: { ...one, more: 2 } })) && !/tipClose/.test(html), 'how many more, when there are');
  assert(/class="tip-open" data-action="tipShow"/.test(html), 'the card itself opens the tips');
  assert(!/tip-card/.test(draw({ tip: null })) && !/tip-card/.test(draw({ rating: true })));
  assert(!/tip-card/.test(draw({ accounts: now().accounts.map((a) => ({ ...a, signedIn: false })) })), 'not in the empty state');
  app.click({ target: { closest: () => ({ dataset: { action: 'tipShow' } }) } });
  assert.strictEqual(posted.pop().type, 'tipShow');
  console.log('PASS the card: at the very bottom, escaped, hidden without a tip');
  // The last 2 days of a sign-in: the card says when it ends in the email's place, with the email in its tooltip.
  const ends = (ms) => draw({ deps: { checked: true, cli: true, authOk: true }, accounts: [{ ...now().accounts[0], signedIn: true, expired: false, duplicateOf: '', pending: '', email: 'me@example.com', endsAt: ms && Date.now() + ms }] });
  const H = 36e5;
  for (const [ms, text] of [[47 * H, '2 days'], [25 * H, '1 day'], [5.5 * H, '5 hr'], [1.5 * H, '1 hr'], [19.5 * 6e4, '20 min']]) {
    const card = ends(ms);
    assert(card.includes(`<span class="sub-text">Sign-in expires in ${text}</span>`) && !card.includes('>me@example.com<'), text);
    assert(/<button type="button" class="soon-btn" data-action="signIn" data-id="[^"]+" data-tip="Expires \w{3}, \w{3} \d+, \d+:\d\d [ap]m\nme@example\.com"/.test(card), 'the exact time and the email');
  }
  assert(ends(25 * H).includes('<span class="soon-act">Sign in again</span></button>'), 'the line is also the button');
  assert(!/soon-btn/.test(draw({ deps: { checked: true, cli: false }, accounts: [{ ...now().accounts[0], signedIn: true, pending: '', duplicateOf: '', endsAt: Date.now() + H }] })), 'no button while Claude Code is missing');
  assert(!/soon-btn/.test(ends(0)) && ends(0).includes('>me@example.com<') && !ends(0).includes('Sign-in expires'), 'before that: the email');
  console.log('PASS the card says when a sign-in ends for its last 2 days');
  for (const s of context.subscriptions) try { s && s.dispose && s.dispose(); } catch {}
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
