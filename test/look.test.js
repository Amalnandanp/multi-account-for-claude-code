// Appearance: src/look.js (settings, theme colours kept per theme) and media/look.js (colours read from the theme,
// light and dark). Run: npm test
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module'), assert = require('assert');
const settings = {};
const stub = {
  workspace: { getConfiguration: (s) => ({ get: (k) => settings[`${s}.${k}`] }) },
  window: { activeColorTheme: { kind: 2 } },
};
const load = Module._load;
Module._load = function (r, ...a) { return r === 'vscode' ? stub : load.call(this, r, ...a); };
const look = require('../src/look');

// ---------- the extension's side ----------
const memento = () => { const d = new Map(); return { get: (k) => d.get(k), update: (k, v) => d.set(k, v) }; };
assert.deepStrictEqual(look.current(), { colours: 'accountHub', mode: 'editor' });
settings['claudeMultiAccount.appearance.colours'] = '"><script>';
settings['claudeMultiAccount.appearance.mode'] = 'neon';
assert.deepStrictEqual(look.current(), { colours: 'accountHub', mode: 'editor' }, 'unknown values count as the default');

const blue = { accent: '#0078d4', line: '#0078d4', fg: '#ffffff', text: '#4daafc', fill: '#1b3247' };
const red = { ...blue, accent: '#d02020' };
const m = memento();
settings['claudeMultiAccount.appearance.colours'] = 'editor';
settings['workbench.colorTheme'] = 'Blue';
assert.strictEqual(look.accent(m), null, 'a theme not seen yet');
assert.strictEqual(look.remember(m, { type: 'accent', ...blue }), true);
assert.strictEqual(look.remember(m, blue), false, 'the same colours are not saved again');
assert.deepStrictEqual(look.accent(m), blue);
settings['workbench.colorTheme'] = 'Red';
assert.strictEqual(look.accent(m), null, 'another theme never gets the last one\'s colours');
look.remember(m, red);
assert.strictEqual(look.accent(m).accent, '#d02020');
settings['workbench.colorTheme'] = 'Blue';
assert.deepStrictEqual(look.accent(m), blue, 'going back uses the saved colours');
stub.window.activeColorTheme.kind = 1;
assert.strictEqual(look.accent(m), null, 'light and dark are kept apart');
stub.window.activeColorTheme.kind = 2;
settings['claudeMultiAccount.appearance.colours'] = 'accountHub';
assert.strictEqual(look.accent(m), null, "Account Hub's colours need no theme");
for (const bad of [null, {}, { ...blue, fg: 'red' }, { ...blue, fill: '#fff"/><image href="x"/>' }, { ...blue, line: 5 }]) assert.strictEqual(look.remember(m, bad), false);
settings['claudeMultiAccount.appearance.colours'] = 'editor';
for (let i = 0; i < 40; i++) { settings['workbench.colorTheme'] = `T${i}`; look.remember(m, blue); }
assert(m.get('look.accents').length <= 20, 'only so many themes are kept');
console.log('PASS theme colours are kept per theme, and only plain colours are accepted');

// ---------- the page's side ----------
const SRC = fs.readFileSync(path.join(__dirname, '..', 'media', 'look.js'), 'utf8');
function page(theme, { kind = 'vscode-dark', colours = 'accountHub', mode = 'editor', bg = '#1f1f1f' } = {}) {
  const classes = new Set([kind]);
  const style = {};
  const listeners = [];
  const watchers = [];
  const body = {
    dataset: { vscodeThemeKind: kind },
    classList: { contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    style: { setProperty: (k, v) => (style[k] = v), removeProperty: (k) => delete style[k] },
  };
  const root = { dataset: { colours, mode } };
  const window = { addEventListener: (_t, f) => listeners.push(f), MutationObserver: class { constructor(f) { watchers.push(f); } observe() {} } };
  const getComputedStyle = (el) => ({ getPropertyValue: (k) => (el === body && k === '--bg' ? bg : theme[k.replace('--vscode-', '')] || '') });
  vm.runInNewContext(SRC, { window, document: { documentElement: root, body }, getComputedStyle });
  return { classes, style, body, theme, Look: window.Look, message: (data) => listeners.forEach((f) => f({ data })), changed: () => watchers[0]() };
}
const DARK = { 'button-background': '#0078d4', 'button-foreground': '#ffffff', 'textLink-foreground': '#4daafc', 'editor-background': '#1f1f1f', 'editorHoverWidget-background': '#202020' };

let p = page(DARK);
assert.deepStrictEqual([...p.classes], ['vscode-dark'], 'by default nothing changes');
p.message({ look: { colours: 'editor', mode: 'light' } });
assert(p.classes.has('vscode-light') && p.classes.has('look-light') && p.classes.has('accent-editor') && !p.classes.has('vscode-dark'));
p.message({ look: { colours: 'accountHub', mode: 'dark' } });
assert.deepStrictEqual([...p.classes], ['vscode-dark'], 'Dark in a dark editor keeps the theme as it is');
p.message({ type: 'other' });
p.message(null);

p = page(DARK, { mode: 'dark' });
p.body.dataset.vscodeThemeKind = 'vscode-light'; // the editor switches to a light theme
p.classes.delete('vscode-dark'); p.classes.add('vscode-light');
p.changed();
assert(p.classes.has('look-dark') && p.classes.has('vscode-dark') && !p.classes.has('vscode-light'), 'the picked mode stays after a theme change');
p = page({ focusBorder: '#f38518', 'editor-background': '#000000' }, { kind: 'vscode-high-contrast', bg: '#000000' });
assert.deepStrictEqual([...p.classes], ['vscode-high-contrast'], 'high contrast is left alone');
assert.strictEqual(p.style['--editor-accent'], '#f38518', 'a theme without button colours gives its focus colour');
p = page({}, { colours: 'editor' });
assert(!p.classes.has('accent-editor'), 'a theme without any of the colours keeps Account Hub\'s');
console.log('PASS modes swap the theme mark, survive a theme change and leave high contrast alone');

const { accentOn, parse, contrast } = page(DARK).Look;
const themes = {
  dark: ['#1f1f1f', DARK],
  light: ['#ffffff', { 'button-background': '#005fb8', 'button-foreground': '#ffffff', 'textLink-foreground': '#005fb8' }],
  pale: ['#fdf6e3', { 'button-background': '#ac9d57', 'textLink-foreground': '#d8ce9a' }],
  green: ['#272822', { 'button-background': '#75715e', 'button-foreground': '#f8f8f2' }],
  seeThrough: ['#1f1f1f', { 'button-background': '#0078d480', 'button-foreground': 'rgba(255, 255, 255, 0.9)' }],
};
for (const [name, [bg, t]] of Object.entries(themes)) {
  const c = accentOn(parse(bg), (k) => t[k] || '');
  for (const v of Object.values(c)) assert.match(v, /^#[0-9a-f]{6}$/, name);
  const on = (a, b) => contrast(parse(a), parse(b));
  assert(on(c.line, bg) >= 2.95, `${name}: bars stand out`);
  assert(on(c.text, bg) >= 4.4, `${name}: accent text can be read`);
  assert(on(c.fg, c.accent) >= 2.9, `${name}: button text can be read`);
}
assert.strictEqual(parse('var(--x)'), null);
const sent = [];
p = page({ ...DARK });
p.Look.report((x) => sent.push(x));
p.changed();
assert.strictEqual(sent.length, 1, 'the same colours are sent once');
p.theme['button-background'] = '#d02020';
p.changed();
assert.strictEqual(sent[1].accent, '#d02020');
settings['workbench.colorTheme'] = 'Sent';
assert.strictEqual(look.remember(memento(), sent[1]), true, 'what the page sends is what the extension keeps');
console.log('PASS theme colours can be read on light and dark, and are sent only when they change');
