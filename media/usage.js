// Usage view: the active account's limits, as Claude Code last saved them.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  let state = { account: null };

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, extra = '') => `<span class="codicon codicon-${name} ${extra}" aria-hidden="true"></span>`;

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
      return `Resets in ${h ? `${h} hr ` : ''}${m} min (${time})`;
    }
    const sameDay = new Date(t).toDateString() === new Date().toDateString();
    if (sameDay) return `Resets today at ${time}`;
    return `Resets ${new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`;
  }

  const money = (v, cur) => {
    try {
      return new Intl.NumberFormat([], { style: 'currency', currency: cur || 'USD' }).format(v);
    } catch {
      return `${v} ${cur || ''}`;
    }
  };

  // ---------- rendering ----------

  function level(l) {
    if (l.severity === 'critical' || l.percent >= 90) return 'high';
    if (l.severity === 'warning' || l.percent >= 75) return 'mid';
    return 'low';
  }

  function limitRow(l) {
    const reset = l.resetsAt && new Date(l.resetsAt).getTime() <= Date.now();
    const pct = Math.max(0, Math.min(100, Math.round(l.percent)));
    return `
      <div class="limit ${reset ? 'stale' : ''}">
        <div class="limit-head">
          <span class="limit-name">${esc(l.label)}</span>
          <span class="limit-pct">${l.percent > 0 && l.percent < 1 ? '&lt;1' : pct}% used</span>
        </div>
        <div class="track" role="progressbar" aria-label="${esc(l.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
          <div class="fill ${level(l)}" data-pct="${pct}"></div>
        </div>
        <div class="limit-reset">${esc(resetText(l.resetsAt))}</div>
      </div>`;
  }

  function body(a) {
    const u = a.usage;
    if (!u || !u.limits.length) {
      return `<p class="muted">No usage saved yet. It appears after you use Claude Code with this account.</p>`;
    }
    const spend = u.spend
      ? `<div class="limit"><div class="limit-head"><span class="limit-name">Extra usage</span><span class="limit-pct">${esc(
          money(u.spend.used, u.spend.currency)
        )}${u.spend.limit != null ? ` of ${esc(money(u.spend.limit, u.spend.currency))}` : ''}</span></div></div>`
      : '';
    const old = u.fetchedAt && Date.now() - u.fetchedAt > 2 * HOUR;
    return `
      ${u.limits.map(limitRow).join('')}
      ${spend}
      <p class="updated ${old ? 'old' : ''}" title="${esc(new Date(u.fetchedAt).toLocaleString())}">
        ${icon(old ? 'history' : 'clock')}Updated ${esc(ago(u.fetchedAt))} by Claude Code${old ? '. Use Claude with this account to update it.' : ''}
      </p>`;
  }

  function render() {
    const a = state.account;
    if (!a) {
      app.innerHTML = `<p class="empty muted">The active Claude account is not in your list.</p>`;
      return;
    }
    if (!a.signedIn) {
      app.innerHTML = `<p class="empty muted">${esc(a.label)} is not signed in. Sign in from Accounts to see its usage.</p>`;
      return;
    }
    app.innerHTML = `
      <div class="usage-head">
        <div class="sum-line"><span class="name">${esc(a.label)}</span>${a.plan ? `<span class="tag">${esc(a.plan)}</span>` : ''}</div>
        <div class="sub" title="Email: ${esc(a.email)}">${icon('mail')}<span class="sub-text">${esc(a.email)}</span></div>
      </div>
      <div class="usage">${body(a)}</div>`;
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
