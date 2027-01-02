// Dashboard tab (src/dashboard.js): one panel at a time, messages routed, the account picker remembered, section
// loaders called with the picked account, restore after reload, and the side panel's ways in. Run: npm test
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), assert = require('assert');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-home-'));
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
  env: { appName: 'Visual Studio Code', openExternal: () => Promise.resolve(true), clipboard: { writeText: () => Promise.resolve() } },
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
    registerWebviewViewProvider: () => ({ dispose() {} }),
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
const { Dashboard, serializer, SECTIONS, VIEW_TYPE, PICK_KEY, initials } = require('../src/dashboard');
const ROOT = path.join(__dirname, '..');
const extUri = Uri.file(ROOT);
const wait = () => new Promise((r) => setImmediate(r));
const last = (p, type) => [...p.sent].reverse().find((m) => m.type === type);

(async () => {
  // ---------- one panel ----------
  const accounts = [
    { id: 'a', label: 'Work', configDir: '', folder: path.join(HOME, '.claude'), active: false },
    { id: 'b', label: 'Personal stuff', configDir: '~/.claude-b', folder: path.join(HOME, '.claude-b'), active: true },
  ];
  const mem = memento();
  const d = new Dashboard({ extensionUri: extUri, memento: mem, accounts: () => accounts });
  const p1 = d.open();
  assert.strictEqual(calls.created, 1);
  assert.strictEqual(p1.type, VIEW_TYPE);
  assert.strictEqual(p1.title, 'Account Hub');
  const p2 = d.open();
  assert.strictEqual(p2, p1, 'the second call returns the open panel');
  assert.strictEqual(calls.created, 1, 'no second panel');
  assert.strictEqual(calls.revealed, 1, 'the open panel is brought to the front');
  // "For more details" in the side panel: a section, for the account shown there.
  const picks = memento(), live = new Dashboard({ extensionUri: extUri, memento: picks, accounts: () => accounts });
  live.open('usage', 'a');
  assert.strictEqual(live.state().section, 'usage');
  assert.strictEqual(live.state().accountId, 'a', 'the account asked for, not the active one');
  live.open('usage', 'nobody');
  assert.strictEqual(live.state().accountId, 'a', 'an unknown account changes nothing');
  calls.created = 1;
  console.log('PASS the command opens one panel; a second call re-focuses it');

  // ---------- page ----------
  const html = p1.webview.html;
  const nonce = html.match(/'nonce-([^']+)'/)[1];
  assert(/default-src 'none'/.test(html), 'strict CSP');
  assert.strictEqual((html.match(/<script /g) || []).length, (html.match(new RegExp(`<script nonce="${nonce.replace(/[+/=]/g, '\\$&')}" src=`, 'g')) || []).length, 'every script has the nonce and a src');
  assert(!/<script[^>]*>[^<]/.test(html), 'no inline script');
  for (const f of ['sidebar.css', 'dashboard.css', 'icons.js', 'tooltips.js', 'dropdown.js', 'popup.js', 'dashboard.js']) {
    assert(html.includes(f), `loads ${f}`);
    assert(fs.existsSync(path.join(ROOT, 'media', f)), `media/${f} exists`);
  }
  assert.deepStrictEqual(p1.webview.options.localResourceRoots.map((u) => path.basename(u.fsPath)), ['media', 'images']);
  assert(fs.existsSync(p1.iconPath.light.fsPath) && fs.existsSync(p1.iconPath.dark.fsPath), 'tab icons exist');
  console.log('PASS the page has a strict CSP, nonce scripts only, and the shared sidebar styles');

  // ---------- messages ----------
  await p1.receive({ type: 'ready' });
  let st = last(p1, 'state');
  assert.strictEqual(st.section, 'skills');
  assert.strictEqual(st.accountId, 'b', 'defaults to the active account');
  assert.deepStrictEqual(st.accounts.map((a) => a.initials), ['WO', 'PS']);
  assert.deepStrictEqual(st.sections.map((s) => s.id), ['usage', 'skills', 'connectors', 'plugins', 'rules', 'claude', 'extension'], 'only what is built is in the menu');
  assert.strictEqual(SECTIONS.length, 7);
  assert.strictEqual(st.hasData, false);

  const before = p1.sent.length;
  for (const id of ['history', 'settings']) await p1.receive({ type: 'nav', id });
  await p1.receive({ type: 'nav', id: 'nope' });
  await p1.receive({ type: 'pick', id: 'zzz' });
  await p1.receive({ type: 'pick', id: 42 });
  await p1.receive(null);
  await p1.receive({ type: 'evil', path: '/etc' });
  assert.strictEqual(p1.sent.length, before, 'sections that are not built, unknown ids and bad messages change nothing');
  assert.strictEqual(mem.get(PICK_KEY), undefined);
  await p1.receive({ type: 'nav', id: 'connectors' });
  assert.strictEqual(last(p1, 'state').section, 'connectors', 'Connectors opens from the menu');
  await p1.receive({ type: 'nav', id: 'skills' });
  assert.strictEqual(last(p1, 'state').section, 'skills');

  await p1.receive({ type: 'pick', id: 'a' });
  assert.strictEqual(mem.get(PICK_KEY), 'a', 'the pick is remembered in globalState');
  assert.strictEqual(last(p1, 'state').accountId, 'a');
  console.log('PASS messages are routed: nav, pick; anything else is ignored');

  // ---------- section hook ----------
  const asked = [];
  let answer = { skills: 3 };
  let gate = null;
  const reg = d.registerSection('skills', {
    load: async (acc, opts) => {
      asked.push([acc.id, acc.folder, !!opts.force]);
      if (gate) await gate;
      return answer;
    },
    onMessage: (m, acc) => asked.push(['msg', m.type, acc.id]),
  });
  await wait();
  assert.deepStrictEqual(asked.shift(), ['a', path.join(HOME, '.claude'), false], 'loads for the picked account');
  let sec = last(p1, 'section');
  assert.deepStrictEqual([sec.id, sec.accountId, sec.loading, sec.data], ['skills', 'a', false, { skills: 3 }]);
  assert.strictEqual(d.state().hasData, true);

  await p1.receive({ type: 'refresh' });
  assert.deepStrictEqual(asked.shift(), ['a', path.join(HOME, '.claude'), true], 'Refresh forces a fresh read');
  // A section may have its own Refresh; only a click runs it.
  const provider = d.sections.get('skills');
  const own = [];
  provider.refresh = (acc, dash) => own.push([acc.id, dash === d]);
  await p1.receive({ type: 'refresh' });
  d.refresh();
  await wait();
  assert(own.length === 1 && own[0][0] === 'a' && own[0][1] && !asked.length, "a section's own Refresh");
  delete provider.refresh;

  d.refresh();
  await wait();
  assert.strictEqual(asked.length, 0, 'a refresh with the same account and folder keeps the data');
  accounts[0].folder = path.join(HOME, '.claude-moved');
  d.refresh();
  await wait();
  assert.deepStrictEqual(asked.shift(), ['a', path.join(HOME, '.claude-moved'), false], 'a new folder reloads');

  // A slow answer for the old account is dropped once another account is picked.
  let open;
  gate = new Promise((r) => (open = r));
  answer = { old: true };
  const slow = p1.receive({ type: 'pick', id: 'b' });
  await wait();
  gate = null;
  answer = { fresh: true };
  await p1.receive({ type: 'refresh' });
  open();
  await slow;
  await wait();
  sec = last(p1, 'section');
  assert.deepStrictEqual(sec.data, { fresh: true }, 'the late answer is dropped');
  asked.length = 0;

  await p1.receive({ type: 'skills:toggle', name: 'x' });
  assert.deepStrictEqual(asked.shift(), ['msg', 'skills:toggle', 'b'], "other messages go to the open section's handler");

  d.registerSection('skills', { load: async () => { throw new Error('Could not read the skills folder.'); } });
  await wait();
  assert.strictEqual(last(p1, 'section').error, 'Could not read the skills folder.', 'a failed read shows its message');
  reg.dispose();
  console.log('PASS sections get the picked account, Refresh forces, late answers are dropped, errors are shown');

  // Removing the picked account falls back to the active one.
  accounts.splice(1, 1);
  accounts[0].active = true;
  assert.strictEqual(d.picked().id, 'a');

  // ---------- restore after reload ----------
  let closedFor = 0;
  d.registerSection('probe', { load: async () => null, onClose: () => closedFor++ });
  p1.dispose();
  assert.strictEqual(closedFor, 1, 'closing the tab tells each section (so watchers stop)');
  assert.strictEqual(d.panel, undefined);
  const restored = fakePanel();
  await serializer(d).deserializeWebviewPanel(restored, { section: 'skills' });
  assert.strictEqual(d.panel, restored);
  assert(restored.webview.html.includes('dashboard.js') && restored.webview.options.enableScripts);
  const again = d.open();
  assert.strictEqual(again, restored, 'the restored tab is the one the command focuses');
  const extra = fakePanel();
  let closed = false;
  extra.dispose = () => (closed = true);
  await serializer(d).deserializeWebviewPanel(extra, { section: 'history' });
  assert(closed && d.panel === restored, 'a second restored tab is closed, so there is still one');
  console.log('PASS the tab is restored after a reload, still one at a time');

  assert.strictEqual(initials('  '), '?');
  assert.strictEqual(initials('émile zola'), 'ÉZ');

  {
    // Loading: grey shapes, never a picture that fills the tab before the styles are in.
    const first = html.slice(html.indexOf('<div id="app">'), html.indexOf('<script'));
    assert(/class="dash dash-load"/.test(first) && !/<svg|<img|<p/.test(first) && html.indexOf('skeleton.js') < html.indexOf('dashboard.js"'));
    let shown = {};
    let now = 1000;
    const win = {};
    require('vm').runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'media', 'skeleton.js'), 'utf8'), { window: win, document: { querySelector: () => shown }, performance: { now: () => 50 }, Date: { now: () => now } });
    const draw = () => win.Skeleton.html('list', 'Reading…', 'Slow');
    assert(/class="dash-load" aria-busy="true"><p class="sr">Reading…</.test(draw()) && /ld-slow">Slow/.test(draw()), 'at first nothing shows, so a quick page has no flash');
    now += 500;
    assert(/class="dash-load now"/.test(draw()), 'shapes that are on screen stay when the page is drawn again');
    shown = null;
    assert(/class="dash-load"/.test(draw()), 'the next wait starts over');
    console.log('PASS loading shows shapes after a moment, and they never blink');
  }

  // ---------- the webview script, in a tiny stand-in DOM ----------
  {
    const vm = require('vm');
    const posted = [];
    const timers = [];
    const plain = (x) => JSON.parse(JSON.stringify(x));
    let saved = null;
    const handlers = { window: {}, document: {} };
    const on = (where) => (type, f) => ((handlers[where][type] = handlers[where][type] || []).push(f));
    const app = { innerHTML: '', addEventListener: on('app'), querySelector: () => null, querySelectorAll: () => [] };
    handlers.app = {};
    const win = {
      addEventListener: on('window'),
      ICONS: { sparkle: '<path/>', refresh: '<path/>' },
    };
    const sandbox = {
      window: win,
      document: { getElementById: () => app, addEventListener: on('document'), activeElement: null },
      CSS: { escape: (x) => x },
      setTimeout: (f, ms) => timers.push({ f, ms }),
      clearTimeout: () => (timers.length = 0),
      acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m), setState: (x) => (saved = x) }),
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'dashboard.js'), 'utf8'), sandbox);
    assert.strictEqual(posted.length, 0, 'waits for the section scripts before saying ready');
    handlers.document.DOMContentLoaded.forEach((f) => f());
    assert.deepStrictEqual(plain(posted.pop()), { type: 'ready' });
    const state = { ...d.state(), accounts: [{ id: 'a', label: 'Work <b>', initials: 'WB', active: true }, { id: 'c', label: 'Side', initials: 'SI', active: false }], accountId: 'a' };
    const send = (m) => handlers.window.message.forEach((f) => f({ data: m }));
    send(state);
    let page = app.innerHTML;
    assert(page.includes('aria-current="page"') && page.includes('>Skills<'), 'Skills is the open section');
    assert((page.match(/class="nav-item/g) || []).length === 7 && !/>(History|Settings|Later)</.test(page), 'no items that can not be opened');
    assert(page.includes('Work &lt;b&gt;') && !page.includes('Work <b>'), 'account names are escaped');
    assert(!page.includes('pill active') && page.includes('aria-haspopup="menu"'), 'the picker shows the account, without an Active pill');
    assert(page.includes('Skills for this account will show here.'), 'placeholder until the Skills view is added');
    assert.deepStrictEqual(plain(saved), { section: 'skills' }, 'the open section is saved for restore');
    // A section script draws the body from its data.
    win.DashboardSections.skills = { title: 'Skills', actions: () => '<i data-own></i>', render: (v) => `<p class="probe">${v.loading ? 'loading' : v.esc(v.data.n)}</p>` };
    send(state);
    assert(app.innerHTML.includes('<p class="probe">loading</p>'));
    assert.match(app.innerHTML, /dash-title[^]*data-own[^]*data-act="refresh"[^]*class="dash-picker"[^]*<\/header>/, "the title line: the section's buttons, refresh, account");
    send({ type: 'section', id: 'skills', accountId: 'a', data: { n: '<7>' }, loading: false });
    assert(app.innerHTML.includes('<p class="probe">&lt;7&gt;</p>'), 'section data reaches its renderer');
    send({ type: 'section', id: 'skills', accountId: 'c', data: { n: 'other' }, loading: false });
    assert(!app.innerHTML.includes('other'), "another account's data is not shown");
    // Clicks: disabled items do nothing, the picker opens a menu, a pick is sent.
    const target = (dataset, attrs = {}) => ({ closest: (sel) => (sel === '[data-act]' ? { dataset, getAttribute: (k) => attrs[k] || null } : null) });
    app.querySelector = (sel) => (sel === '.dash' ? { contains: () => true } : null);
    const click = (t) => handlers.app.click.forEach((f) => f({ target: t }));
    click(target({ act: 'nav', id: 'usage' }, { 'aria-disabled': 'true' }));
    assert.strictEqual(posted.length, 0, 'a disabled item sends nothing');
    click(target({ act: 'menu' }));
    assert(app.innerHTML.includes('role="menu"'), 'the picker menu opens');
    click(target({ act: 'pick', id: 'c' }));
    assert.deepStrictEqual(plain(posted.pop()), { type: 'pick', id: 'c' });
    assert(!app.innerHTML.includes('role="menu"'), 'and closes after a pick');
    click(target({ act: 'refresh' }));
    assert.deepStrictEqual(plain(posted.pop()), { type: 'refresh' });
    // It spins, ignores more clicks, then says it is done, and goes back to normal.
    const tick = () => timers.pop().f();
    assert(app.innerHTML.includes('Refreshing…') && app.innerHTML.includes('sm spin') && app.innerHTML.includes('aria-busy="true"'));
    click(target({ act: 'refresh' }));
    assert.strictEqual(posted.length, 0, 'one refresh at a time');
    send({ type: 'section', id: 'skills', accountId: 'a', loading: true });
    assert.strictEqual(timers[0].ms, 30000, 'still waiting for the answer');
    // The list is in, but the section is still syncing: it says so and keeps spinning.
    send({ type: 'section', id: 'skills', accountId: 'c', data: { n: 1, refreshing: 'Syncing <x>…' }, loading: false });
    assert(app.innerHTML.includes('Syncing &lt;x&gt;…') && app.innerHTML.includes('sm spin') && timers.length === 1 && timers[0].ms === 100000);
    click(target({ act: 'refresh' }));
    assert.strictEqual(posted.length, 0, 'still one refresh at a time');
    send({ type: 'section', id: 'skills', accountId: 'a', data: { n: 1 }, loading: false });
    assert(app.innerHTML.includes('sm spin') && timers.length === 1 && timers[0].ms <= 600, 'a quick answer still spins long enough to be seen');
    tick();
    assert(app.innerHTML.includes('Updated just now') && !app.innerHTML.includes('sm spin'));
    tick();
    assert(!app.innerHTML.includes('Updated just now') && !timers.length);
    send({ type: 'section', id: 'skills', accountId: 'a', data: { n: 1 }, loading: false });
    assert(!timers.length, 'a change the watcher saw says nothing');
    click(target({ act: 'refresh' }));
    posted.pop();
    send({ type: 'section', id: 'skills', accountId: 'a', data: null, error: 'no', loading: false });
    tick();
    assert(app.innerHTML.includes("Couldn't refresh"));
    tick();
    click(target({ act: 'nav', id: 'skills' }));
    assert.deepStrictEqual(plain(posted.pop()), { type: 'nav', id: 'skills' });
    send({ ...state, accounts: state.accounts.slice(0, 1) });
    assert(!app.innerHTML.includes('dash-pick') && app.innerHTML.includes('data-act="refresh"'), 'one account: no account box');
    send({ ...state, accounts: [] , accountId: '' });
    assert(app.innerHTML.includes('Add an account in the side panel'), 'no accounts: a pointer to the side panel');
    console.log('PASS the webview draws the menu, picker and section, escapes names and sends the right messages');
  }

  // ---------- confirmations go away by themselves ----------
  {
    const vm = require('vm');
    let note = null, seen, timer = null, clicks = 0, moved;
    const make = (text, id) => ({ textContent: text, hover: false, focus: false, matches() { return this.hover; }, contains() { return this.focus; }, querySelector: (sel) => (sel === '[data-id]' ? (id ? { dataset: { id } } : null) : { click: () => (clicks++, (note = null), seen()) }) });
    const app = { addEventListener() {}, querySelector: (sel) => (sel === '.sk-note-bar .sk-change-ok' ? note : null), querySelectorAll: () => [] };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'dashboard.js'), 'utf8'), {
      window: { addEventListener() {}, ICONS: {}, MutationObserver: function (f) { seen = f; this.observe = () => {}; } },
      document: { getElementById: () => app, addEventListener: (t, f) => t === 'pointermove' && (moved = f), activeElement: null },
      setTimeout: (f, ms) => (timer = { f, ms }), clearTimeout: () => (timer = null),
      acquireVsCodeApi: () => ({ postMessage() {}, setState() {} }),
    });
    const show = (n) => ((note = n), seen());
    const go = () => { const t = timer; timer = null; t.f(); };
    show(make('Saved', '1'));
    const first = timer;
    seen();
    assert(first.ms === 10000 && timer === first, 'a redraw does not start the time again');
    show(make('Saved', '2'));
    assert(timer !== first, 'the next change does');
    note.hover = true;
    go();
    assert(!clicks && timer, 'waits while the mouse is on it');
    note.hover = false;
    note.focus = true;
    go();
    assert(!clicks && timer, 'and while Undo has the keyboard');
    note.focus = false;
    moved();
    go();
    assert(!clicks && timer, 'and while the mouse moves');
    show(make('x'.repeat(200)));
    assert(timer.ms > 15000 && timer.ms <= 20000, 'a long one stays longer');
    const later = make('Later');
    show(later);
    later.hover = false;
    await new Promise((r) => setTimeout(r, 850));
    go();
    assert(clicks === 1 && !timer, 'closed as if × was clicked');
    show(null);
    assert(!timer, 'an error (not .sk-change-ok) has no timer');
    for (const f of fs.readdirSync(path.join(ROOT, 'media')).filter((x) => x.endsWith('.js'))) {
      const js = fs.readFileSync(path.join(ROOT, 'media', f), 'utf8');
      if (f !== 'dashboard.js' && js.includes('sk-note-bar" role')) assert(/data-act="[a-z]+-note-close"/.test(js), `${f}: its message can be closed`);
    }
    console.log('PASS confirmations go away by themselves, unless you are using them');
  }

  // Every question before something is done is the same pop-up, with a button that changes nothing (media/popup.js).
  {
    let questions = 0;
    for (const f of fs.readdirSync(path.join(ROOT, 'media')).filter((x) => /^(claude-settings|connectors|plugins|skills.*)\.js$/.test(x))) {
      const js = fs.readFileSync(path.join(ROOT, 'media', f), 'utf8');
      assert(!/<(?!dialog)[a-z]+[^>]*role="alertdialog"/.test(js), `${f}: no question as a card`);
      const asks = js.split('<dialog class="sk-dialog sk-confirm"').slice(1);
      questions += asks.length;
      for (const q of asks) assert(/^[^>]*role="alertdialog" data-own="ask" data-key="/.test(q) && /data-cancel|\$\{body\}/.test(q.split('</dialog>')[0]), `${f}: a question can be cancelled`);
    }
    assert.strictEqual(questions, 11);
    console.log('PASS every question is a pop-up with Cancel');
  }

  // ---------- wiring in the extension and the manifest ----------
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const cmd = pkg.contributes.commands.find((c) => c.command === 'claudeMultiAccount.openDashboard');
  assert(cmd && cmd.title === 'Open Dashboard', 'command contributed');
  const menus = pkg.contributes.menus['view/title'].filter((m) => m.command === 'claudeMultiAccount.openDashboard').map((m) => m.when);
  assert.deepStrictEqual(menus, ['view == claudeMultiAccount.accounts && !claudeMultiAccount.signedOut', 'view == claudeMultiAccount.usage'], 'title-bar buttons in Accounts and Usage');
  assert(pkg.activationEvents.includes(`onWebviewPanel:${VIEW_TYPE}`), 'activates to restore the tab');
  assert(/data-action="openDashboard"/.test(fs.readFileSync(path.join(ROOT, 'media', 'sidebar.js'), 'utf8')), 'Accounts view link');
  const links = [...fs.readFileSync(path.join(ROOT, 'media', 'settings.js'), 'utf8').matchAll(/\$\{(?:page|small)\('(\w+)'/g)].map((x) => x[1]);
  assert.deepStrictEqual(links, ['extension', 'rate', 'github', 'coffee'], 'Settings view links');

  calls.created = 0;
  calls.revealed = 0;
  // Someone is signed in: without an account the dashboard doesn't open (test/signed-out.test.js).
  fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'a@example.com', accountUuid: 'u' } }));
  const ext = require('../src/extension');
  const context = {
    globalState: memento(),
    workspaceState: memento(),
    extensionUri: extUri,
    subscriptions: [],
    environmentVariableCollection: { replace() {}, delete() {}, description: '' },
  };
  ext.activate(context);
  assert(calls.serializers.has(VIEW_TYPE), 'serializer registered');
  await stub.commands.executeCommand('claudeMultiAccount.openDashboard');
  await stub.commands.executeCommand('claudeMultiAccount.openDashboard');
  assert.strictEqual(calls.created, 1, 'the command opens one panel');
  assert.strictEqual(calls.revealed, 1, 'and re-focuses it after');
  await lastPanel.receive({ type: 'ready' });
  assert.strictEqual(last(lastPanel, 'state').section, 'skills');
  assert(lastPanel.webview.html.includes('skills.js'), 'the Skills view script is loaded');
  assert(last(lastPanel, 'section'), 'the Skills section answers for the picked account');
  console.log('PASS the extension registers Open Dashboard, its buttons and links, and the restore');
  for (const s of context.subscriptions) try { s && s.dispose && s.dispose(); } catch {}
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
