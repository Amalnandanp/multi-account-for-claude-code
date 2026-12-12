// Settings view: switching, usage alerts and help. Each box writes one user setting; Help links open guides or pages.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  // Only one tooltip in the whole sidebar: the extension tells the other views to close theirs.
  window.addEventListener('tip-shown', () => vscode.postMessage({ type: 'tipShown' }));
  const app = document.getElementById('app');
  document.body.classList.add('settings-view');
  const ICONS = window.ICONS || {};
  let state = null;

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, size = 'sm') =>
    `<span class="i ${size}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;

  const TIPS = {
    reload: 'Claude Code reads the account when it starts, so the window reloads to use the new one. Unsaved files are kept.',
    terminal: 'The claude command in new terminals runs as the active account. Open terminals keep theirs.',
    pinReminder: "When a project opens with an account other than its pinned one, a notification offers to switch. It shows only while the pinned account has limit left.",
    signIn: "A day before an account's sign-in runs out, you get a notification. From there, you can sign in again.",
  };
  const LEVELS = [50, 80, 100];

  const info = (text) =>
    `<span class="info" tabindex="0" aria-label="${esc(text)}">${icon('info')}<span class="tipbox" role="tooltip">${esc(text)}</span></span>`;
  const check = (key, label, on, tip) => `
    <div class="set-row">
      <label class="check-row"><input type="checkbox" data-key="${key}" ${on ? 'checked' : ''}> ${esc(label)}</label>
      ${tip ? info(tip) : ''}
    </div>`;

  // Links that stay in the editor end with ›; links that open the browser end with ↗ (and say so to screen readers).
  const helpLink = (what, iconName, label, outside, extra = '') => `
    <button type="button" class="help-link" data-open="${what}"${outside ? ' aria-describedby="opens-browser"' : ''}>
      ${icon(iconName)}<span class="help-text">${esc(label)}</span>${extra}${icon(outside ? 'open-external' : 'chevron-right', 'xs')}
    </button>`;

  function help() {
    const u = state.updated;
    const badge = u ? `<span class="badge-updated${u.fresh ? ' fresh' : ''}">${esc(u.text)}</span>` : '';
    return `
        <section aria-labelledby="set-help" class="help">
          <h3 id="set-help">Help</h3>
          <span id="opens-browser" class="sr">Opens in your browser</span>
          ${helpLink('readme', 'book', 'How switching works', false)}
          ${helpLink('changelog', 'sparkle', "What's new", false, badge)}
          ${helpLink('issue', 'alert', 'Report a problem', true)}
          ${helpLink('rate', 'star-outline', 'Rate the extension', true)}
        </section>
        <div class="help-foot">
          ${state.version ? `<span class="version">Version ${esc(state.version)}</span>` : ''}
          <button type="button" class="btn ghost coffee" data-open="coffee" aria-describedby="opens-browser">
            ${icon('coffee')}Buy me a coffee${icon('open-external', 'xs')}
          </button>
        </div>`;
  }

  function render() {
    if (!state) return;
    const a = state.alerts;
    app.innerHTML = `
      <div class="settings">
        <section aria-labelledby="set-switching">
          <h3 id="set-switching">Switching</h3>
          ${check('reload', 'Reload window after switching', state.reload, TIPS.reload)}
          ${check('terminal', 'New terminals use the active account', state.terminal, TIPS.terminal)}
          ${check('pinReminder', 'Remind me to use the pinned account', state.pinReminder, TIPS.pinReminder)}
        </section>
        <section aria-labelledby="set-alerts">
          <h3 id="set-alerts">Usage alerts</h3>
          <div class="set-line">
            ${check('fiveHour', '5-hour limit', a.fiveHour)}
            ${check('weekly', 'Weekly limit', a.weekly)}
          </div>
          <div class="set-line levels" role="group" aria-label="Alert me when usage reaches">
            ${LEVELS.map(
              (l) => `<label class="check-row level-pill"><input type="checkbox" data-level="${l}" ${a.levels.includes(l) ? 'checked' : ''}
                aria-label="Alert at ${l}% used"> ${l}%</label>`
            ).join('')}
          </div>
          ${check('signIn', 'Warn 1 day before a sign-in expires', a.signIn, TIPS.signIn)}
        </section>
        ${help()}
      </div>`;
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-open]');
    if (el) vscode.postMessage({ type: 'open', what: el.dataset.open });
  });

  app.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.key) vscode.postMessage({ type: 'set', key: el.dataset.key, value: el.checked });
    else if (el.dataset.level) vscode.postMessage({ type: 'set', level: Number(el.dataset.level), value: el.checked });
  });

  window.addEventListener('message', ({ data: m }) => {
    if (m.type !== 'state') return;
    // Keep keyboard focus on the box that was just changed when the view redraws.
    const f = document.activeElement;
    const d = f && f.dataset ? f.dataset : {};
    const sel = d.key ? `[data-key="${d.key}"]` : d.level ? `[data-level="${d.level}"]` : d.open ? `[data-open="${d.open}"]` : '';
    state = m;
    render();
    if (sel) {
      const again = app.querySelector(sel);
      if (again) again.focus();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
