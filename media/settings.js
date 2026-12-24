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
    terminalLine: (s) => `Shows the Git branch and the account on each line, like (main) [Work]. Adds one line to your terminal's setup file (${s.file}), after asking. Untick to remove it.`,
    noTerminalLine: (s) => `Works with zsh and bash.${s.shell ? ` Your terminals use ${s.shell}.` : ''}`,
    claudeName: 'Claude shows the account under its input box, like [Work], in every terminal, also outside VS Code. Adds a status line to each account\'s Claude settings, after asking. Your own status line is kept. Untick to remove it.',
    noClaudeName: 'Not available on Windows yet.',
    pinReminder: "When a project opens with an account other than its pinned one, a notification offers to switch. It shows only while the pinned account has limit left.",
    signIn: "A day before an account's sign-in runs out, you get a notification. From there, you can sign in again.",
    sessionReset: "When an account's 5-hour session or weekly limit runs out, you get a notification as soon as it resets, so you know you can work again.",
    fastUse: 'You get a notification when an account is using its weekly limit much faster than it usually does, so you can slow down before it runs out.',
  };
  const LEVELS = [50, 80, 100];

  const info = (text) =>
    `<span class="info" tabindex="0" aria-label="${esc(text)}">${icon('info')}<span class="tipbox" role="tooltip">${esc(text)}</span></span>`;
  const check = (key, label, on, tip, off = false) => `
    <div class="set-row">
      <label class="check-row${off ? ' off' : ''}"><input type="checkbox" data-key="${key}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}> ${esc(label)}</label>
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
          ${helpLink('dashboard', 'sparkle', 'Open Dashboard', false)}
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
    const line = state.terminalLine;
    const name = state.claudeName;
    // With both limits unticked no usage alert can show, so the levels are greyed out (their ticks are kept).
    const noLimit = !a.fiveHour && !a.weekly;
    // At least one level stays ticked: the last one is locked, so "limits on, no levels" can't happen here.
    const ticked = LEVELS.filter((l) => a.levels.includes(l));
    const locked = (l) => !noLimit && ticked.length === 1 && ticked[0] === l;
    app.innerHTML = `
      <div class="settings">
        <section aria-labelledby="set-switching">
          <h3 id="set-switching">Switching</h3>
          ${check('reload', 'Reload window after switching', state.reload, TIPS.reload)}
          ${check('terminal', 'New terminals use the active account', state.terminal, TIPS.terminal)}
          ${check('terminalLine', 'Show the account on every terminal line', line.on, line.supported ? TIPS.terminalLine(line) : TIPS.noTerminalLine(line), !line.supported && !line.on)}
          ${check('claudeName', 'Show the account in every Claude terminal', name.on, name.supported ? TIPS.claudeName : TIPS.noClaudeName, !name.supported)}
          ${check('pinReminder', 'Remind me to use the pinned account', state.pinReminder, TIPS.pinReminder)}
        </section>
        <section aria-labelledby="set-alerts">
          <h3 id="set-alerts">Usage alerts</h3>
          <div class="set-line">
            ${check('fiveHour', '5-hour limit', a.fiveHour)}
            ${check('weekly', 'Weekly limit', a.weekly)}
          </div>
          <div class="set-line levels" role="group" aria-label="Alert me when usage reaches"${
            noLimit ? ' aria-disabled="true" data-tip-wide data-tip="Tick 5-hour limit or Weekly limit to choose when alerts show."' : ''}>
            ${LEVELS.map(
              (l) => `<label class="check-row level-pill${locked(l) ? ' locked' : ''}"${
                locked(l) ? ' data-tip-wide data-tip="At least one level is needed. To stop usage alerts, untick 5-hour limit and Weekly limit."' : ''}><input type="checkbox" data-level="${l}" ${a.levels.includes(l) ? 'checked' : ''}
                ${noLimit || locked(l) ? 'disabled' : ''} aria-label="Alert at ${l}% used${locked(l) ? ', needed: at least one level stays on' : ''}"> ${l}%</label>`
            ).join('')}
          </div>
          ${check('signIn', 'Warn 1 day before a sign-in expires', a.signIn, TIPS.signIn)}
        </section>
        <section aria-labelledby="set-smart">
          <h3 id="set-smart">Smart alerts</h3>
          ${check('sessionReset', 'Notify me when a session resets', a.sessionReset, TIPS.sessionReset)}
          ${check('fastUse', 'Warn me when tokens burn faster than my usual pace', a.fastUse, TIPS.fastUse)}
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
