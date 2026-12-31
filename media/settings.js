// Settings view: the theme, a link to the dashboard's Extension settings page, then small
// buttons to rate the extension, see it on GitHub and buy a coffee. The help links are in the dashboard's menu.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  // Only one tooltip in the whole sidebar: the extension tells the other views to close theirs.
  window.addEventListener('tip-shown', () => vscode.postMessage({ type: 'tipShown' }));
  if (window.Look) window.Look.report((m) => vscode.postMessage(m));
  const app = document.getElementById('app');
  document.body.classList.add('settings-view');
  const ICONS = window.ICONS || {};
  let state = null;

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, size = 'sm') =>
    `<span class="i ${size}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;

  const THEMES = [
    ['accountHub', 'Account Hub'],
    ['editor', 'Match editor'],
  ];

  /** A small dashboard without words, in the page's own light or dark and the choice's colour. Always 16:10. */
  function picture() {
    const r = (cls, x, y, w, h, rx = 1.5) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
    const account = (y, first, a, b) =>
      r('p-card', 58, y, 126, 31, 3) + r('p-on', 64, y + 5, 7, 7, 3.5) + r('p-ink', 75, y + 7, 30, 3) + r(first ? 'p-ok' : 'p-on', 158, y + 4.5, 20, 8, first ? 4 : 2) +
      r('p-track', 64, y + 17, 114, 3) + r('p-on', 64, y + 17, a, 3) + r('p-track', 64, y + 24, 114, 3) + r('p-on', 64, y + 24, b, 3);
    return `<svg viewBox="0 0 192 120" aria-hidden="true">${r('p-bg', 0, 0, 192, 120, 0)}${r('p-nav', 0, 0, 48, 120, 0)}
      ${r('p-on', 6, 7, 8, 8, 2)}${r('p-dim', 18, 9.5, 23, 3)}${r('p-fill', 4, 21, 40, 10, 2)}${r('p-ink', 9, 24.5, 22, 3)}
      ${[38, 49, 60, 71].map((y, i) => r('p-dim', 9, y, i % 2 ? 26 : 20, 3)).join('')}
      ${r('p-ink', 58, 9, 44, 4)}${account(20, true, 64, 46)}${account(56, false, 36, 78)}${r('p-card', 58, 92, 126, 40, 3)}${r('p-on', 64, 97, 7, 7, 3.5)}${r('p-ink', 75, 99, 26, 3)}${r('p-on', 158, 96.5, 20, 8, 2)}${r('p-track', 64, 109, 114, 3)}${r('p-on', 64, 109, 52, 3)}</svg>`;
  }

  /** The two pictures; `picked` is the setting's value. */
  function themes(picked) {
    const choice = ([id, label]) => {
      const on = picked === id;
      return `<button type="button" class="ap-pic ${id === 'editor' ? 'theme' : 'own'}${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-theme="${id}">
        <span class="ap-frame">${picture()}</span><span class="ap-name">${on ? icon('check', 'xs') : ''}${esc(label)}</span></button>`;
    };
    return `<div class="ap-pics" role="radiogroup" aria-label="Theme">${THEMES.map(choice).join('')}</div>`;
  }

  /** A page of the dashboard. */
  const page = (what, iconName, label, holds) =>
    `<button type="button" class="set-nav" data-open="${what}"><span class="set-tile">${icon(iconName)}</span><span class="set-text">${label}<small>${esc(holds)}</small></span>${icon('chevron-right', 'xs')}</button>`;
  /** A small button that opens the browser. */
  const small = (what, iconName, label) =>
    `<button type="button" class="icon-btn" data-open="${what}" data-tip="${label}" aria-label="${label}" aria-describedby="opens-browser">${icon(iconName)}</button>`;

  const THEME_TIP = 'For the side panel, the dashboard and the card you see when you point at the status bar. Green, orange and red stay the same: they show what is active and how full a limit is.';
  const info = `<span class="info" tabindex="0" data-tip="${esc(THEME_TIP)}" data-tip-wide aria-label="${esc(THEME_TIP)}">${icon('info', 'xs')}</span>`;

  function render() {
    if (!state) return;
    const u = state.updated;
    // When this version came out; a click opens What's new.
    const badge = u ? `<button type="button" class="badge-updated${u.fresh ? ' fresh' : ''}" data-open="changelog" data-tip="See what's new">${esc(u.text)}</button>` : '';
    app.innerHTML = `
      <div class="settings">
        <section class="set-card" aria-label="Settings">
          <div class="set-theme"><h2>Theme${info}</h2>${themes(state.look.colours)}</div>
          ${page('extension', 'settings', 'Extension settings', 'Switching, terminal and alerts')}
        </section>
        <div class="set-foot">
          <span id="opens-browser" class="sr">Opens in your browser</span>
          <div class="set-btns">
            ${small('rate', 'star-outline', 'Rate the extension')}
            ${small('github', 'github', 'View on GitHub')}
            ${small('coffee', 'coffee', 'Buy me a coffee')}
          </div>
          ${state.version ? `<div class="version"><span class="sr">Version</span>${esc(state.version)}${badge}</div>` : ''}
        </div>
      </div>`;
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-open]');
    if (el) vscode.postMessage({ type: 'open', what: el.dataset.open });
    const theme = e.target.closest('[data-theme]');
    if (theme) vscode.postMessage({ type: 'set', key: 'colours', value: theme.dataset.theme });
  });

  window.addEventListener('message', ({ data: m }) => {
    if (m.type !== 'state') return;
    // Keep keyboard focus on the same button when the view redraws.
    const f = document.activeElement;
    const { open, theme } = (f && f.dataset) || {};
    state = m;
    render();
    const again = open ? app.querySelector(`[data-open="${open}"]`) : theme ? app.querySelector(`[data-theme="${theme}"]`) : null;
    if (again) again.focus();
  });

  vscode.postMessage({ type: 'ready' });
})();
