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
  assert.deepStrictEqual([fetched.length, now().tip], [1, { id: 'new-tip', title: 'One model', text: tip.text, link: true, more: 0 }], 'a newer tip shows once it is read, without its address');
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
  await view.receive({ type: 'tipOpen', id: 'new-tip' });
  await view.receive({ type: 'tipOpen', id: 'https://evil.example/' });
  assert.deepStrictEqual(opened, [tip.url, tip.url], 'only the tip\'s own page opens');
  await global.update('rating', { firstSeen: 1, switches: 9 });
  await view.receive({ type: 'ready' });
  assert.deepStrictEqual([now().rating, now().tip], [true, null], 'never together with the rating card');
  await view.receive({ type: 'rateNever' });
  assert(now().tip);
  await view.receive({ type: 'tipClose', id: 'other' });
  assert(now().tip, 'an unknown tip closes nothing');
  await view.receive({ type: 'tipClose', id: 'new-tip' });
  for (let i = 0; i < 50 && settings().data.tips.length; i++) await wait();
  assert.deepStrictEqual([now().tip, settings().data.tips, global.get('settings.adviceClosed')], [null, [], ['new-tip']], 'closed in both');
  await global.update('settings.adviceClosed', []);
  await view.receive({ type: 'ready' });
  assert(now().tip);
  await lastPanel.receive({ type: 'settings:advice-close', ids: ['new-tip', 'other'] });
  await wait();
  assert.strictEqual(now().tip, null, 'closing it in Claude settings closes it in the side panel');
  console.log('PASS the Claude tip: read once a day, opened, closed in both places, never with the rating card');

  // ---------- the card ----------
  const app = { innerHTML: '', addEventListener: (t, f) => (app[t] = f), querySelector: () => null, querySelectorAll: () => [] };
  const win = { ICONS: {}, innerWidth: 300, innerHeight: 700, addEventListener: (t, f) => (win[t] = f) };
  const doc = { body: { dataset: {}, classList: { toggle() {}, contains: () => false } }, activeElement: null, addEventListener() {}, getElementById: (id) => (id === 'app' ? app : null) };
  const posted = [];
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'sidebar.js'), 'utf8'), { window: win, document: doc, CSS: { escape: (x) => x }, setInterval() {}, setTimeout() {}, clearTimeout() {}, acquireVsCodeApi: () => ({ getState: () => null, setState() {}, postMessage: (m) => posted.push({ ...m }) }) });
  const one = { id: 'new-tip', title: 'One model', text: tip.text, link: true, more: 0 };
  const draw = (extra) => (win.message({ data: { ...now(), rating: false, tip: one, ...extra } }), app.innerHTML);
  const html = draw({});
  assert(html.includes('<b>One model.</b> Pick &lt;b&gt;one&lt;/b&gt; model. <button') && html.indexOf('tip-card') > html.indexOf('Add account') && />Open Claude settings</.test(html) && !/ more<\/button>[^]* more</.test(html), 'below Add account, its text escaped');
  assert(/data-action="tipShow">2 more</.test(draw({ tip: { ...one, more: 2 } })), 'how many more, when there are');
  assert(!/tipOpen/.test(draw({ tip: { ...one, link: false } })), 'no page, no Read more');
  assert(!/tip-card/.test(draw({ tip: null })) && !/tip-card/.test(draw({ rating: true })));
  assert(!/tip-card/.test(draw({ accounts: now().accounts.map((a) => ({ ...a, signedIn: false })) })), 'not in the empty state');
  for (const action of ['tipShow', 'tipOpen', 'tipClose']) app.click({ target: { closest: () => ({ dataset: { action, id: 'new-tip' } }) } });
  assert.deepStrictEqual(posted.slice(-3).map((m) => m.type), ['tipShow', 'tipOpen', 'tipClose']);
  console.log('PASS the card: at the very bottom, escaped, hidden without a tip');
  for (const s of context.subscriptions) try { s && s.dispose && s.dispose(); } catch {}
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
