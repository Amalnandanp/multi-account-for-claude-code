// Settings view: switching and usage alerts. Each box writes one user setting.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  document.body.classList.add('settings-view');
  const ICONS = window.ICONS || {};
  let state = null;

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name) => `<span class="i sm" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;

  const TIPS = {
    reload: 'Claude Code reads the account when it starts, so the window reloads to use the new one. Unsaved files are kept.',
    terminal: 'The claude command in new terminals runs as the active account. Open terminals keep theirs.',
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

  function render() {
    if (!state) return;
    const a = state.alerts;
    app.innerHTML = `
      <div class="settings">
        <section aria-labelledby="set-switching">
          <h3 id="set-switching">Switching</h3>
          ${check('reload', 'Reload window after switching', state.reload, TIPS.reload)}
          ${check('terminal', 'New terminals use the active account', state.terminal, TIPS.terminal)}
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
      </div>`;
  }

  app.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.key) vscode.postMessage({ type: 'set', key: el.dataset.key, value: el.checked });
    else if (el.dataset.level) vscode.postMessage({ type: 'set', level: Number(el.dataset.level), value: el.checked });
  });

  window.addEventListener('message', ({ data: m }) => {
    if (m.type !== 'state') return;
    // Keep keyboard focus on the box that was just changed when the view redraws.
    const f = document.activeElement;
    const sel = f && f.dataset ? (f.dataset.key ? `[data-key="${f.dataset.key}"]` : f.dataset.level ? `[data-level="${f.dataset.level}"]` : '') : '';
    state = m;
    render();
    if (sel) {
      const again = app.querySelector(sel);
      if (again) again.focus();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
