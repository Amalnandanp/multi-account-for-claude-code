// Extension settings and the side panel's Settings: what they draw and send, Try it, the menu's Help, and pages that
// show without an account. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), Module = require('module'), assert = require('assert');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-pages-'));
process.env.HOME = process.env.USERPROFILE = HOME;
const settings = {};
const shown = [];
let close = [];
const ran = [];
const show = (kind) => (text, ...buttons) => (shown.push({ kind, text, buttons }), new Promise((r) => close.push(r)));
const stub = {
  workspace: { getConfiguration: (s) => ({ get: (k) => settings[`${s}.${k}`], inspect: (k) => ({ globalValue: settings[`${s}.${k}`] }), update: async (k, v) => { settings[`${s}.${k}`] = v; } }) },
  window: { state: { focused: true }, activeColorTheme: { kind: 2 }, showErrorMessage: show('error'), showWarningMessage: show('warning'), showInformationMessage: show('info') },
  env: { appName: 'Visual Studio Code' }, version: '1.99.0', ConfigurationTarget: { Global: 1 },
  Uri: { joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }) },
  extensions: { getExtension: () => undefined }, commands: { executeCommand: (...a) => (ran.push(a), Promise.resolve()) },
};
const load = Module._load;
Module._load = function (r, ...a) { return r === 'vscode' ? stub : load.call(this, r, ...a); };
const SRC = path.join(__dirname, '..', 'src', 'extension.js');
const mod = new Module(SRC, null);
mod.filename = SRC;
mod.paths = Module._nodeModulePaths(path.dirname(SRC));
mod._compile(fs.readFileSync(SRC, 'utf8') + '\nmodule.exports.__t={showExample,ALERTS,hoverInk,SettingsViewProvider,setMemento:(g)=>{memento=g}};', SRC);
const { showExample, hoverInk, SettingsViewProvider, setMemento } = mod.exports.__t;

const media = (f) => fs.readFileSync(path.join(__dirname, '..', 'media', f), 'utf8');
const sent = [];
const on = {};
const window = {};
const context = vm.createContext({ window, document: { addEventListener: (t, f) => (on[t] = f) } });
for (const f of ['settings-text.js', 'settings-pages.js']) vm.runInContext(media(f), context);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const view = (data) => ({ esc, icon: (n) => `<i ${n}>`, post: (m) => sent.push(m), data });
const data = (over = {}) => ({
  reload: true, terminal: true, pinReminder: true, claudeName: { supported: true, on: false },
  alerts: { fiveHour: true, weekly: true, levels: [80, 100], signIn: true, sessionReset: true, fastUse: false }, look: { colours: 'editor', mode: 'dark' }, ...over,
});

(async () => {
  const { extension } = window.DashboardSections;
  let html = extension.render(view(data()));
  const inputs = [...html.matchAll(/data-act="es-set" data-id="(\w+)"/g)].map((x) => x[1]);
  assert.deepStrictEqual(inputs, ['reload', 'pinReminder', 'terminal', 'claudeName', 'fiveHour', 'weekly', 'signIn', 'sessionReset', 'fastUse']);
  const tries = [...html.matchAll(/data-act="es-try" data-id="(\w+)"/g)].map((x) => x[1]);
  assert.deepStrictEqual(tries, ['pinReminder', 'fiveHour', 'weekly', 'signIn', 'sessionReset', 'fastUse'], 'every notification can be tried');
  assert(!/ style="/.test(html), 'the page allows no inline styles');
  const level = (h, n) => h.match(new RegExp(`<button[^>]*data-id="${n}"[^>]*>`))[0];
  assert(/aria-pressed="true"/.test(level(html, 80)) && /aria-pressed="false"/.test(level(html, 50)));
  html = extension.render(view(data({ alerts: { ...data().alerts, levels: [100] } })));
  assert(/aria-disabled="true"/.test(level(html, 100)), 'the last level stays on');
  html = extension.render(view(data({ alerts: { ...data().alerts, fiveHour: false, weekly: false } })));
  assert(/ disabled/.test(level(html, 80)), 'levels are grey without a limit');
  console.log('PASS the page draws every setting');

  // The side panel's Settings: the theme's two pictures, the link, and one message per click.
  const posted = [];
  const clicks = {};
  const app = { innerHTML: '', addEventListener: (t, f) => (clicks[t] = f), querySelector: () => null };
  const heard = {};
  const side = { addEventListener: (t, f) => (heard[t] = f) };
  vm.runInNewContext(media('settings.js'), { window: side, acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }), document: { getElementById: () => app, body: { classList: { add() {} } }, activeElement: null } });
  const drawn = (look = { colours: 'accountHub', mode: 'editor' }) => (heard.message({ data: { type: 'state', version: '1.0.0', look } }), app.innerHTML);
  assert(/aria-checked="true" data-theme="accountHub"/.test(drawn()) && (app.innerHTML.match(/viewBox="0 0 192 120"/g) || []).length === 2);
  assert(/>Account Hub</.test(app.innerHTML) && />Match editor</.test(app.innerHTML) && !/ style="/.test(app.innerHTML));
  assert(/<small>Switching, terminal and alerts</.test(app.innerHTML), 'says what the page holds');
  assert(/aria-checked="true" data-theme="editor"/.test(drawn({ colours: 'editor', mode: 'dark' })));
  posted.length = 0;
  const hit = (dataset) => clicks.click({ target: { closest: (q) => (q === '[data-open]' ? dataset.open : dataset.theme) ? { dataset } : null } });
  hit({ theme: 'editor' });
  hit({ open: 'extension' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(posted)), [{ type: 'set', key: 'colours', value: 'editor' }, { type: 'open', what: 'extension' }]);
  console.log('PASS the side panel shows the theme choice and the link');

  const el = (act, id, attrs = {}) => ({ dataset: { act, id }, getAttribute: (k) => attrs[k] || null });
  const click = (e) => on.click({ target: { closest: () => e } });
  click(el('es-try', 'weekly'));
  click(el('es-level', '50', { 'aria-pressed': 'false' }));
  click(el('es-level', '100', { 'aria-pressed': 'true', 'aria-disabled': 'true' }));
  on.change({ target: { dataset: { act: 'es-set', id: 'terminal' }, checked: false } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent)), [{ type: 'try', key: 'weekly' }, { type: 'set', level: 50, value: true }, { type: 'set', key: 'terminal', value: false }]);

  const provider = new SettingsViewProvider({ fsPath: path.join(__dirname, '..') });
  await provider.onMessage({ type: 'set', key: 'colours', value: 'editor' });
  await provider.onMessage({ type: 'set', key: 'colours', value: 'purple' });
  await provider.onMessage({ type: 'set', key: 'colours', value: true });
  await provider.onMessage({ type: 'set', key: 'pinReminder', value: false });
  await provider.onMessage({ type: 'set', key: '__proto__', value: true });
  assert.deepStrictEqual(settings, { 'claudeMultiAccount.appearance.colours': 'editor', 'claudeMultiAccount.pinReminder': false }, 'only known settings and values are written');
  assert.strictEqual(provider.state().pinReminder, false);
  delete settings['claudeMultiAccount.appearance.colours'];
  ran.length = 0;
  for (const what of ['appearance', 'extension', 'usage']) await provider.onMessage({ type: 'open', what });
  assert.deepStrictEqual(ran, [['claudeMultiAccount.openDashboard', 'extension']], 'the side panel opens only that page');
  console.log('PASS clicks send one setting each, and only known ones are written');

  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a', label: 'Work', configDir: '' }, { id: 'b', label: 'Personal', configDir: path.join(HOME, 'p') }] }));
  settings['claudeMultiAccount.alerts.fiveHourLimit'] = false; // Try it works for an alert that is off
  settings['claudeMultiAccount.alerts.levels'] = [100, 50];
  for (const key of tries) showExample(key);
  assert.deepStrictEqual(shown.map((s) => s.text), [
    'Example: This project is pinned to "Personal", but Claude is using "Work". Switch to "Personal"?',
    'Example: Work has used 50% of its 5-hour limit.',
    'Example: Work has used 50% of its weekly limit.',
    "Example: Work's sign-in expires tomorrow. Sign in again to keep using it.",
    "Example: Work's 5-hour limit has reset. You can use it again.",
    'Example: Work used 12% of its week in the last hour, about 4 times your usual.',
  ]);
  const before = shown.length;
  showExample('weekly');
  showExample('constructor');
  showExample(undefined);
  assert.strictEqual(shown.length, before, 'the same example is not stacked, unknown ones show nothing');
  close.forEach((f) => f('Switch'));
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(settings['claudeCode.environmentVariables'], undefined, 'an example\'s buttons only close it');
  showExample('weekly');
  assert.strictEqual(shown.length, before + 1, 'it can be shown again after it is closed');
  console.log('PASS Try it shows each notification as an example and does nothing else');

  const d = new Map();
  setMemento({ get: (k) => d.get(k), update: (k, v) => d.set(k, v) });
  const own = hoverInk();
  settings['claudeMultiAccount.appearance.colours'] = 'editor';
  assert.deepStrictEqual(hoverInk(), own, 'the card keeps its colours until the theme has been read');
  const look = require('../src/look');
  const c = { accent: '#0078d4', line: '#1080d8', fg: '#ffffff', text: '#4daafc', fill: '#1b3247' };
  look.remember({ get: (k) => d.get(k), update: (k, v) => d.set(k, v) }, c);
  const ink = hoverInk();
  assert.strictEqual(ink.bar[''], '#1080d8');
  assert.strictEqual(ink.button, '#0078d4');
  assert.strictEqual(ink.bar.full, own.bar.full, 'the reached colour stays the same');
  console.log('PASS the status bar card uses the theme\'s colours');

  // The dashboard: no account needed for these pages, and Help opens only its own links.
  const { Dashboard } = require('../src/dashboard');
  const opened = [];
  const dash = new Dashboard({ extensionUri: { fsPath: path.join(__dirname, '..') }, memento: { get: () => undefined, update() {} }, accounts: () => [], openHelp: (w) => opened.push(w), onAccent: (m) => opened.push(m.accent) });
  const posts = [];
  const got = [];
  dash.post = (m) => posts.push(m);
  dash.panel = { visible: true };
  dash.sections.set('extension', { load: async () => ({ ok: 1 }), onMessage: (m, acc) => got.push([m.type, acc]) });
  dash.section = 'extension';
  await dash.load();
  assert.deepStrictEqual(posts[posts.length - 1], { type: 'section', id: 'extension', accountId: '', data: { ok: 1 }, error: '', loading: false });
  await dash.onMessage({ type: 'try', key: 'weekly' });
  assert.strictEqual(got.length, 1);
  for (const what of ['rate', 'coffee', 'https://example.com', 'dashboard', 'readme', 'github']) await dash.onMessage({ type: 'help', what });
  await dash.onMessage({ type: 'accent', accent: '#111111' });
  assert.deepStrictEqual(opened, ['rate', 'coffee', 'readme', 'github', '#111111']);
  console.log('PASS the pages show without an account; Help opens only its own links');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
