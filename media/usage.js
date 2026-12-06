// Usage view: the active account's limits, as Claude Code last saved them.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  document.body.classList.add('usage-view');
  const ICONS = window.ICONS || {};
  let state = { account: null };

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, cls = '') =>
    `<span class="i ${cls}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;

  const initials = (label) => {
    const words = String(label).trim().split(/\s+/).map((w) => w.match(/[\p{L}\p{N}]/gu) || []).filter((w) => w.length);
    if (!words.length) return '?';
    const pair = words.length > 1 ? [words[0][0], words[1][0]] : words[0].slice(0, 2);
    return pair.join('').toUpperCase();
  };
  const PLAN_ICONS = { free: 'plan-free', pro: 'plan-pro', max: 'plan-max', ultra: 'plan-ultra', team: 'plan-team', enterprise: 'plan-enterprise' };
  const planBadge = (plan) => {
    if (!plan) return '';
    const name = PLAN_ICONS[plan.toLowerCase()];
    const glyph = name && ICONS[name] ? icon(name, 'xs') : '';
    return `<span class="badge ${glyph ? '' : 'plain'}">${glyph}${esc(plan)}</span>`;
  };

  // ---------- time formatting ----------

  const MIN = 60000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  function ago(ms) {
    const d = Date.now() - ms;
    if (d < MIN) return 'just now';
    if (d < HOUR) return `${Math.round(d / MIN)} min ago`;
    if (d < DAY) return `${Math.round(d / HOUR)} hr ago`;
    const days = Math.round(d / DAY);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  }

  /** "Resets in 53 min · 17:40", "Resets Sun 6 Dec · 16:30". */
  function resetText(iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime();
    if (isNaN(t)) return '';
    const d = t - Date.now();
    if (d <= 0) return 'Has reset since this was saved';
    const time = new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (d < 5 * HOUR) {
      const h = Math.floor(d / HOUR);
      const m = Math.max(1, Math.round((d % HOUR) / MIN));
      return `Resets in ${h ? `${h} hr ` : ''}${m} min · ${time}`;
    }
    if (new Date(t).toDateString() === new Date().toDateString()) return `Resets today · ${time}`;
    return `Resets ${new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`;
  }

  const money = (v, cur) => {
    try {
      return new Intl.NumberFormat([], { style: 'currency', currency: cur || 'USD' }).format(v);
    } catch {
      return `${v} ${cur || ''}`;
    }
  };

  /** "Current week (all models)" reads as "This week · all models". */
  const meterName = (label) =>
    label.replace(/^Current week \((.+)\)$/, (_m, s) => `This week · ${s}`).replace(/^Current week$/, 'This week');

  // ---------- rendering ----------

  /** What the hover card says: how much of the limit is left, and the amounts when Claude Code has them. */
  function leftText(l, pct) {
    const lines = [`${Math.max(0, 100 - pct)}% of this limit left`];
    const d = l.dollars;
    if (d && d.remaining != null && d.limit != null) lines.push(`${money(d.remaining)} left of ${money(d.limit)}`);
    else if (d && d.remaining != null) lines.push(`${money(d.remaining)} left`);
    else lines.push('Your plan reports this limit as a percentage only');
    return lines;
  }

  function meter(l) {
    const stale = l.resetsAt && new Date(l.resetsAt).getTime() <= Date.now();
    const pct = Math.max(0, Math.min(100, Math.round(l.percent)));
    const shown = l.percent > 0 && l.percent < 1 ? '&lt;1' : String(pct);
    const high = l.severity === 'critical' || l.severity === 'warning' || pct >= 80;
    const left = leftText(l, pct);
    const caption = resetText(l.resetsAt);
    const name = meterName(l.label);
    return `
      <div class="meter ${stale ? 'stale' : ''}" tabindex="0" aria-label="${esc(`${name}: ${pct}% used. ${left.join('. ')}. ${caption}`)}">
        <div class="meter-head">
          <span class="meter-name">${esc(name)}</span>
          <span class="pct ${high ? 'high' : ''}">${shown}%</span>
        </div>
        <div class="track" aria-hidden="true"><div class="fill ${high ? 'high' : ''}" data-pct="${pct}"></div></div>
        <div class="caption">${esc(caption)}</div>
        <div class="tip" role="tooltip">${left.map((t, i) => `<div class="${i ? 'muted' : 'strong'}">${esc(t)}</div>`).join('')}</div>
      </div>`;
  }

  function spendMeter(sp) {
    const pct = typeof sp.percent === 'number' ? Math.max(0, Math.min(100, Math.round(sp.percent))) : null;
    const tip =
      sp.left != null
        ? `${esc(money(sp.left, sp.currency))} left${sp.limit != null ? ` of ${esc(money(sp.limit, sp.currency))}` : ''}`
        : `${esc(money(sp.used, sp.currency))} used`;
    return `
      <div class="meter" tabindex="0" aria-label="Extra usage: ${esc(money(sp.used, sp.currency))} used. ${tip}">
        <div class="meter-head">
          <span class="meter-name">Extra usage</span>
          <span class="pct">${esc(money(sp.used, sp.currency))}</span>
        </div>
        ${pct != null ? `<div class="track" aria-hidden="true"><div class="fill ${pct >= 80 ? 'high' : ''}" data-pct="${pct}"></div></div>` : ''}
        <div class="caption">${sp.limit != null ? `of ${esc(money(sp.limit, sp.currency))} this month` : 'No monthly limit set'}</div>
        <div class="tip" role="tooltip"><div class="strong">${tip}</div></div>
      </div>`;
  }

  function body(a) {
    const u = a.usage;
    if (!u || !u.limits.length) {
      return a.updating
        ? `<p class="muted">Getting usage from Claude Code…</p>`
        : `<p class="muted">No usage saved yet. Press refresh, or use Claude Code with this account.</p>`;
    }
    const old = !a.updating && u.fetchedAt && Date.now() - u.fetchedAt > 2 * HOUR;
    const note = a.updating ? ' · updating…' : old ? '. Couldn’t update it: check you’re online, then press refresh.' : '';
    return `
      ${u.limits.map(meter).join('')}
      ${u.spend ? spendMeter(u.spend) : ''}
      <p class="updated ${old ? 'old' : ''}" data-tip="${esc(new Date(u.fetchedAt).toLocaleString())}" aria-live="polite">
        ${icon('history')}Updated ${esc(ago(u.fetchedAt))}${esc(note)}
      </p>`;
  }

  function render() {
    const a = state.account;
    if (!state.anySignedIn && (!a || !a.signedIn)) {
      app.innerHTML = `<p class="empty">Usage appears here after you sign in.</p>`;
      return;
    }
    if (!a) {
      app.innerHTML = `<p class="empty">The active Claude account is not in your list.</p>`;
      return;
    }
    const who = `
      <div class="who">
        <span class="avatar solid sm" aria-hidden="true">${esc(initials(a.label))}</span>
        <span class="name" data-tip="${esc(a.email)}">${esc(a.label)}</span>
        ${planBadge(a.plan)}
      </div>`;
    if (!a.signedIn) {
      app.innerHTML = `<div class="usage">${who}<p class="muted">Not signed in. Sign in from Accounts to see its usage.</p></div>`;
      return;
    }
    app.innerHTML = `<div class="usage">${who}${body(a)}</div>`;
    // Widths are set through the CSSOM because the webview's CSP blocks inline style attributes.
    app.querySelectorAll('.fill').forEach((el) => (el.style.width = `${el.dataset.pct}%`));
  }

  window.addEventListener('message', ({ data: m }) => {
    if (m.type === 'state') {
      state = m;
      render();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
