// The look settings (Theme, and light or dark), and the editor theme's colours for the status bar card.
//
// The card is an image the extension draws, and VS Code tells an extension only whether the theme is light or dark, not
// its colours. The side panel and the dashboard can read them, so they send them here (media/look.js). They are kept per
// theme in globalState, so the card has them again after a restart, before any view is open.
const vscode = require('vscode');

const SAVED_KEY = 'look.accents';
const MAX_THEMES = 20;
const COLOURS = ['accountHub', 'editor'];
/** Used until the person picks a theme: Match editor. */
const DEFAULT_COLOURS = 'editor';
const MODES = ['editor', 'light', 'dark'];
const PARTS = ['accent', 'line', 'fg', 'text', 'fill'];

const config = () => vscode.workspace.getConfiguration('claudeMultiAccount');

/** { colours, mode } from the settings; anything unknown counts as the default. */
function current() {
  const c = config();
  const colours = c.get('appearance.colours');
  const mode = c.get('appearance.mode');
  return { colours: COLOURS.includes(colours) ? colours : DEFAULT_COLOURS, mode: MODES.includes(mode) ? mode : MODES[0] };
}

/** Names the theme in use: the picked themes and whether a light or dark one shows (VS Code may switch between two). */
function themeKey() {
  const w = vscode.workspace.getConfiguration('workbench');
  const kind = vscode.window.activeColorTheme ? vscode.window.activeColorTheme.kind : 2;
  return JSON.stringify([w.get('colorTheme') || '', w.get('preferredLightColorTheme') || '', w.get('preferredDarkColorTheme') || '', kind]);
}

/** Only plain #rrggbb colours are kept: they are written into the card's SVG. */
function valid(m) {
  if (!m || !PARTS.every((k) => typeof m[k] === 'string' && /^#[0-9a-f]{6}$/i.test(m[k]))) return null;
  return Object.fromEntries(PARTS.map((k) => [k, m[k]]));
}

const saved = (memento) => {
  const list = memento && memento.get(SAVED_KEY);
  return Array.isArray(list) ? list : [];
};

/** Keeps the colours a view read from the theme. True when they are new. */
function remember(memento, m) {
  const colours = valid(m);
  if (!memento || !colours) return false;
  const key = themeKey();
  const list = saved(memento);
  const old = list.find((x) => x && x.key === key);
  if (old && JSON.stringify(valid(old.colours)) === JSON.stringify(colours)) return false;
  memento.update(SAVED_KEY, [{ key, colours }, ...list.filter((x) => x && x.key !== key)].slice(0, MAX_THEMES));
  return true;
}

/** The theme's colours for the card, or null: Account Hub's colours are picked, or this theme has not been seen yet. */
function accent(memento) {
  if (current().colours !== 'editor') return null;
  const hit = saved(memento).find((x) => x && x.key === themeKey());
  return hit ? valid(hit.colours) : null;
}

module.exports = { current, remember, accent, COLOURS, MODES };
