// The dashboard's page for the extension itself: Extension settings, for all accounts.
// Every control writes one user setting; the side panel's Settings view links to it and has the theme.
(function () {
  'use strict';
  const { TIPS, levels, LEVELS } = window.SettingsText;
  const T = window.SettingsText;

  const info = (v, text) => `<span class="info" tabindex="0" data-tip="${v.esc(text)}" data-tip-wide aria-label="${v.esc(text)}">${v.icon('info', 'xs')}</span>`;
  const card = (v, id, iconName, title, rows, tip) =>
    `<section class="cs-card" data-key="${id}"><h2 class="cs-card-head"><span class="cs-ico" aria-hidden="true">${v.icon(iconName, '')}</span>${v.esc(title)}${tip ? info(v, tip) : ''}</h2>${rows}</section>`;
  const tick = (v, key, label, on, off) =>
    `<label class="check-row cs-check${off ? ' off' : ''}"><input type="checkbox" data-act="es-set" data-id="${key}" aria-label="${v.esc(label)}"${on ? ' checked' : ''}${off ? ' disabled' : ''}>${on ? 'On' : 'Off'}</label>`;
  const tryIt = (v, key, label) => `<button type="button" class="btn ghost es-try" data-act="es-try" data-id="${key}" aria-label="Try it: ${v.esc(label)}" data-tip="${v.esc(TIPS.tryIt)}">Try it</button>`;
  /** One setting: its name, what it does in a tooltip, Try it for a notification, and its tick box. */
  const row = (v, key, label, on, { tip = '', off = false, example = false, sub = false } = {}) => `
    <div class="cs-row${sub ? ' es-sub' : ''}" data-key="${key}">
      <h3 class="cs-name">${v.esc(label)}</h3>${tip ? info(v, tip) : ''}
      <div class="cs-control">${example ? tryIt(v, key, label) : ''}${tick(v, key, label, on, off)}</div>
    </div>`;

  // ---------- Extension settings ----------
  function levelRow(v, a) {
    const l = levels.call(T, a);
    return `
      <div class="cs-row es-levels" data-key="levels">
        <h3 class="cs-name" id="es-levels">Alert me when I have used</h3>${info(v, TIPS.levels)}
        <div class="cs-control" role="group" aria-labelledby="es-levels"${l.off ? ` aria-disabled="true" data-tip-wide data-tip="${v.esc(TIPS.noLimit)}"` : ''}>
          ${LEVELS.map((n) => {
            const locked = l.locked(n);
            return `<button type="button" class="es-level${l.on(n) ? ' on' : ''}" data-act="es-level" data-id="${n}" aria-pressed="${l.on(n)}"${l.off ? ' disabled' : ''}${locked ? ` aria-disabled="true" data-tip-wide data-tip="${v.esc(TIPS.lastLevel)}"` : ''}>${n}%</button>`;
          }).join('')}
        </div>
      </div>`;
  }

  function settings(v) {
    const d = v.data;
    const a = d.alerts;
    const name = d.claudeName;
    return `
      <div class="cs es"><div class="cs-cols">
        <div>
          ${card(v, 'switching', 'switch', 'Switching', [
            row(v, 'reload', 'Reload window after switching', d.reload, { tip: TIPS.reload }),
            row(v, 'pinReminder', 'Remind me to use the pinned account', d.pinReminder, { tip: TIPS.pinReminder, example: true }),
          ].join(''))}
          ${card(v, 'terminal', 'terminal', 'Terminal', [
            row(v, 'terminal', 'New terminals use the active account', d.terminal, { tip: TIPS.terminal }),
            row(v, 'claudeName', 'Show the account in every Claude terminal', name.on, { tip: name.supported ? TIPS.claudeName : TIPS.noClaudeName, off: !name.supported }),
          ].join(''))}
        </div>
        <div>
          ${card(v, 'alerts', 'bell', 'Alerts', [
            levelRow(v, a),
            row(v, 'fiveHour', 'of my 5-hour limit', a.fiveHour, { example: true, sub: true }),
            row(v, 'weekly', 'of my weekly limit', a.weekly, { example: true, sub: true }),
            row(v, 'signIn', 'Warn 1 day before a sign-in expires', a.signIn, { tip: TIPS.signIn, example: true }),
            row(v, 'sessionReset', 'Notify me when a session resets', a.sessionReset, { tip: TIPS.sessionReset, example: true }),
            row(v, 'fastUse', 'Warn me when tokens burn faster than usual', a.fastUse, { tip: TIPS.fastUse, example: true }),
          ].join(''))}
        </div>
      </div></div>`;
  }

  // ---------- clicks ----------
  let post = () => {};
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="es-"]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const { act, id } = el.dataset;
    if (act === 'es-try') post({ type: 'try', key: id });
    else if (act === 'es-level') post({ type: 'set', level: Number(id), value: el.getAttribute('aria-pressed') !== 'true' });
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.act === 'es-set') post({ type: 'set', key: el.dataset.id, value: el.checked });
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.extension = {
    title: 'Extension settings',
    keeps: true,
    noRefresh: true,
    note: 'For all accounts',
    render(v) {
      post = v.post;
      if (v.error) return `<div class="dash-empty"><p>${v.esc(v.error)}</p></div>`;
      return v.data ? settings(v) : window.Skeleton.html('cards', 'Reading settings…');
    },
  };
})();
