// The dashboard's two pages for the extension itself: Extension settings and Appearance. Both are for all accounts.
// Every control writes one user setting; the side panel's Settings view links to both.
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

  // ---------- Appearance ----------
  const COLOURS = [
    ['accountHub', 'Account Hub'],
    ['editor', "My editor's theme"],
  ];
  const MODES = [
    ['editor', 'Same as my editor', 'screen'],
    ['light', 'Light', 'sun'],
    ['dark', 'Dark', 'moon'],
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

  function appearance(v) {
    const d = v.data;
    const choice = ([id, label]) => {
      const on = d.look.colours === id;
      return `<button type="button" class="ap-pic ${id === 'editor' ? 'theme' : 'own'}${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-act="es-colours" data-id="${id}">
        <span class="ap-frame">${picture()}</span><span class="ap-name">${on ? v.icon('check', 'xs') : ''}${v.esc(label)}</span></button>`;
    };
    const mode = ([id, label, iconName]) => {
      const on = d.look.mode === id;
      return `<button type="button" class="cs-seg ap-mode${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-act="es-mode" data-id="${id}">${v.icon(iconName, 'xs')}${v.esc(label)}</button>`;
    };
    return `
      <div class="cs ap"><div class="ap-cols">
        ${card(v, 'colours', 'palette', 'Colours', `<div class="ap-pics" role="radiogroup" aria-label="Colours">${COLOURS.map(choice).join('')}</div>`,
          "For the dashboard, the side panel and the card you see when you point at the status bar. Green, orange and red stay the same: they show what is active and how full a limit is.")}
        <div class="ap-side">
          ${card(v, 'mode', 'contrast', 'Mode', `<div class="ap-modes"><div class="cs-segs" role="radiogroup" aria-label="Mode">${MODES.map(mode).join('')}</div></div>`,
            'For the dashboard and the side panel. The rest of the editor, and the card you see when you point at the status bar, keep the editor\'s own mode.')}
          ${card(v, 'panel', 'side-panel', 'Side panel', `
            <div class="cs-row" data-key="showAccounts"><h3 class="cs-name">Accounts</h3><div class="cs-control"><span class="cs-hint">Always shown</span></div></div>
            ${row(v, 'showUsage', 'Usage', d.sidePanel.usage)}
            ${row(v, 'showSettings', 'Settings', d.sidePanel.settings)}`, 'Which parts show in the side panel. Everything stays available here in the dashboard.')}
        </div>
      </div></div>`;
  }

  // ---------- clicks ----------
  let post = () => {};
  const page = (title, draw) => ({
    title,
    keeps: true,
    noRefresh: true,
    note: 'For all accounts',
    render(v) {
      post = v.post;
      if (v.error) return `<div class="dash-empty"><p>${v.esc(v.error)}</p></div>`;
      return v.data ? draw(v) : '';
    },
  });
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="es-"]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    const { act, id } = el.dataset;
    if (act === 'es-try') post({ type: 'try', key: id });
    else if (act === 'es-level') post({ type: 'set', level: Number(id), value: el.getAttribute('aria-pressed') !== 'true' });
    else if (act === 'es-colours' || act === 'es-mode') post({ type: 'set', key: act.slice(3), value: id });
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.act === 'es-set') post({ type: 'set', key: el.dataset.id, value: el.checked });
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.extension = page('Extension settings', settings);
  window.DashboardSections.appearance = page('Appearance', appearance);
})();
