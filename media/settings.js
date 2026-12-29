// Settings view: links to the dashboard's Appearance and Extension settings pages, then small buttons to rate the
// extension, see it on GitHub and buy a coffee. The help links are in the dashboard's menu.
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

  /** A page of the dashboard. */
  const page = (what, iconName, label) =>
    `<button type="button" class="set-nav" data-open="${what}">${icon(iconName)}<span class="help-text">${label}</span>${icon('chevron-right', 'xs')}</button>`;
  /** A small button that opens the browser. */
  const small = (what, iconName, label, tip) =>
    `<button type="button" class="btn ghost" data-open="${what}" data-tip="${tip}" aria-describedby="opens-browser">${icon(iconName, 'xs')}${label}</button>`;

  function render() {
    if (!state) return;
    const u = state.updated;
    // When this version came out; a click opens What's new.
    const badge = u ? `<button type="button" class="badge-updated${u.fresh ? ' fresh' : ''}" data-open="changelog" data-tip="See what's new">${esc(u.text)}</button>` : '';
    app.innerHTML = `
      <div class="settings">
        <section class="set-pages" aria-label="Settings">
          ${page('appearance', 'palette', 'Appearance')}
          ${page('extension', 'settings', 'Extension settings')}
        </section>
        <div class="set-foot">
          <span id="opens-browser" class="sr">Opens in your browser</span>
          <div class="set-btns">
            ${small('rate', 'star-outline', 'Rate', 'Rate the extension')}
            ${small('github', 'github', 'GitHub', 'View on GitHub')}
            ${small('coffee', 'coffee', 'Buy me a coffee', 'Support the extension')}
          </div>
          ${state.version ? `<div class="version">Version ${esc(state.version)}${badge}</div>` : ''}
        </div>
      </div>`;
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-open]');
    if (el) vscode.postMessage({ type: 'open', what: el.dataset.open });
  });

  window.addEventListener('message', ({ data: m }) => {
    if (m.type !== 'state') return;
    // Keep keyboard focus on the same link when the view redraws.
    const f = document.activeElement;
    const open = f && f.dataset ? f.dataset.open : '';
    state = m;
    render();
    const again = open ? app.querySelector(`[data-open="${open}"]`) : null;
    if (again) again.focus();
  });

  vscode.postMessage({ type: 'ready' });
})();
