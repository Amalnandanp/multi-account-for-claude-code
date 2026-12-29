// How every view looks: Account Hub's own colours or the editor theme's, and light, dark or the same as the editor.
// Loaded first in each webview, so the first drawing is already right. The choice comes in the page's data attributes
// and in `look` on any message. VS Code marks <body> with the theme's kind (vscode-light, vscode-dark, …), which the
// style sheets go by; a mode that differs from the editor swaps that mark, and sidebar.css then sets its own colours.
(function () {
  'use strict';
  const root = document.documentElement;
  const body = document.body;
  const KINDS = ['vscode-light', 'vscode-dark', 'vscode-high-contrast', 'vscode-high-contrast-light'];
  const look = { colours: root.dataset.colours, mode: root.dataset.mode };
  const firstKind = KINDS.find((k) => body.classList.contains(k)) || 'vscode-dark';
  let send = null;
  let sent = '';

  // ---------- colours ----------
  /** [r, g, b, a] of the colour formats VS Code writes: #rgb, #rrggbb, #rrggbbaa, rgb() and rgba(). */
  function parse(text) {
    const v = String(text || '').trim();
    const hex = /^#([0-9a-f]{3,8})$/i.exec(v);
    if (hex) {
      const h = hex[1].length < 6 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
      if (h.length !== 6 && h.length !== 8) return null;
      const at = (i) => parseInt(h.slice(i, i + 2), 16);
      return [at(0), at(2), at(4), h.length === 8 ? at(6) / 255 : 1];
    }
    const n = /^rgba?\(([^)]+)\)$/i.exec(v);
    const p = n && n[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return p && p.length >= 3 && p.every(Number.isFinite) ? [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] : null;
  }
  const mix = (a, b, part) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * part);
  const over = (c, bg) => mix(bg, c, c[3]);
  const hexOf = (c) => `#${c.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
  const light = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  function contrast(a, b) {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }
  const best = (bg) => (contrast([255, 255, 255], bg) >= contrast([0, 0, 0], bg) ? [255, 255, 255] : [0, 0, 0]);
  /** `c`, moved towards black or white only as far as it takes to stand out from `bg`. */
  function clear(c, bg, ratio) {
    const end = best(bg);
    for (let part = 0; part < 1; part += 0.1) if (contrast(mix(c, end, part), bg) >= ratio) return mix(c, end, part);
    return end;
  }

  /**
   * The editor theme's accent on a background: its button colour, else its focus or link colour when buttons don't
   * stand out (high contrast themes). null when the theme gives none of them.
   */
  function accentOn(bg, token) {
    const picked = ['button-background', 'focusBorder', 'textLink-foreground'].find((t) => {
      const c = parse(token(t));
      return c && contrast(over(c, bg), bg) >= 1.5;
    });
    if (!picked) return null;
    const accent = over(parse(token(picked)), bg);
    const line = clear(accent, bg, 3);
    const own = picked === 'button-background' && parse(token('button-foreground'));
    const fg = own && Math.min(contrast(over(own, accent), accent), contrast(over(own, accent), line)) >= 3 ? over(own, accent) : best(line);
    const link = parse(token('textLink-foreground'));
    return { accent: hexOf(accent), line: hexOf(line), fg: hexOf(fg), text: hexOf(clear(link ? over(link, bg) : accent, bg, 4.5)), fill: hexOf(mix(bg, accent, 0.24)) };
  }

  // ---------- applying ----------
  const has = (name, on) => body.classList.contains(name) !== on && body.classList.toggle(name, on);
  function apply() {
    const kind = KINDS.includes(body.dataset.vscodeThemeKind) ? body.dataset.vscodeThemeKind : firstKind;
    const editorLight = kind === 'vscode-light' || kind === 'vscode-high-contrast-light';
    // A theme that is already light (or dark) keeps its own colours.
    const forced = (look.mode === 'light' && !editorLight) || (look.mode === 'dark' && editorLight) ? look.mode : '';
    const marks = forced ? [`vscode-${forced}`] : kind === 'vscode-high-contrast-light' ? [kind, 'vscode-high-contrast'] : [kind];
    for (const k of KINDS) has(k, marks.includes(k));
    has('look-light', forced === 'light');
    has('look-dark', forced === 'dark');

    const theme = getComputedStyle(root);
    const token = (name) => theme.getPropertyValue(`--vscode-${name}`);
    const own = parse(getComputedStyle(body).getPropertyValue('--bg'));
    const page = accentOn(own ? over(own, [255, 255, 255]) : forced === 'light' ? [255, 255, 255] : [31, 31, 31], token);
    for (const k of ['accent', 'line', 'fg', 'text', 'fill']) {
      if (page) body.style.setProperty(`--editor-${k}`, page[k]);
      else body.style.removeProperty(`--editor-${k}`);
    }
    has('accent-editor', look.colours === 'editor' && !!page);

    // The status bar card is drawn by the extension, which can't read the theme, so it is told: on the editor's own hover box.
    const box = parse(token('editorHoverWidget-background')) || parse(token('editor-background'));
    const card = box && accentOn(over(box, editorLight ? [255, 255, 255] : [0, 0, 0]), token);
    const m = card ? { type: 'accent', light: editorLight, ...card } : null;
    const now = JSON.stringify(m);
    if (send && m && now !== sent) {
      sent = now;
      send(m);
    }
  }

  function set(next) {
    if (!next || (next.colours === look.colours && next.mode === look.mode)) return;
    look.colours = next.colours;
    look.mode = next.mode;
    apply();
  }

  window.Look = {
    /** Each page calls this once with its postMessage; the theme's colours are sent now and whenever they change. */
    report(post) {
      send = post;
      sent = '';
      apply();
    },
    accentOn,
    parse,
    contrast,
  };

  window.addEventListener('message', ({ data: m }) => m && set(m.look));
  // A new editor theme: VS Code changes the mark on <body> and the colours on <html>.
  if (window.MutationObserver) {
    const watch = new window.MutationObserver(apply);
    watch.observe(body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-kind'] });
    watch.observe(root, { attributes: true, attributeFilter: ['style'] });
  }
  apply();
})();
