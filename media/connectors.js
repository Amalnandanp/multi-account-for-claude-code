// Connectors section of the dashboard: the picked account's connectors in three groups, each row with its status and
// one button. Data comes from src/connectors-section.js; buttons send { type: 'connectors:manage' } or
// { type: 'connectors:login' | 'connectors:logout' | 'connectors:remove', key }, never a name, address or command.
// Remove asks first, in the row.
(function () {
  'use strict';
  const ui = { confirm: '', closedNote: 0, account: '' };
  let view = null;

  const BUSY = { login: 'Signing in…', logout: 'Signing out…', remove: 'Removing…' };
  const clock = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };

  function info(text, label, v) {
    return `<span class="info" tabindex="0" role="img" aria-label="${v.esc(`${label}: ${text}`)}">${v.icon('info', 'xs')}<span class="tipbox">${v.esc(text)}</span></span>`;
  }

  function mark(r, v) {
    const inner = r.img ? `<img src="${v.esc(r.img)}" alt="">` : r.symbol ? v.icon(r.symbol, '') : v.esc(r.title.charAt(0).toUpperCase() || '?');
    return `<span class="cn-ico${r.img || r.symbol ? '' : ' letter'}" aria-hidden="true">${inner}</span>`;
  }

  function button(r, v) {
    if (r.busy) return `<button type="button" class="btn ghost cn-btn" disabled><span class="spin">${v.icon('spinner', 'xs')}</span>${BUSY[r.busy] || 'Working…'}</button>`;
    const b = r.button;
    if (!b) return '';
    const open = b.act === 'remove' && ui.confirm === r.key;
    const extra = b.act === 'remove' ? ` aria-expanded="${open}"` : '';
    return `<button type="button" class="btn${b.act === 'login' ? '' : ' ghost'} cn-btn" data-act="connectors-${v.esc(b.act)}" data-id="${v.esc(r.key)}" aria-label="${v.esc(b.act === 'manage' ? `Manage ${r.title} on claude.ai` : b.act === 'remove' ? `Remove ${r.title}` : `${b.label}: ${r.title}`)}"${extra}>${b.act === 'manage' ? v.icon('open-external', 'xs') : ''}${v.esc(b.label)}</button>`;
  }

  function confirmBox(r, v) {
    if (ui.confirm !== r.key || r.busy || !r.button || r.button.act !== 'remove') return '';
    const { esc } = v;
    return `
      <div class="cn-confirm" role="alertdialog" aria-labelledby="cn-confirm-t" aria-describedby="cn-confirm-d">
        <p id="cn-confirm-t"><b>Remove ${esc(r.title)} from ${esc(v.account.label)}?</b></p>
        <p id="cn-confirm-d" class="muted">Claude Code stops using it in every project you open with this account. Its settings here are deleted, with any keys saved in them, and can't be brought back.${r.symbol === 'terminal' ? ' The program itself stays on your computer.' : ''}</p>
        <div class="btns">
          <button type="button" class="btn remove" data-act="connectors-remove-yes" data-id="${esc(r.key)}">Remove</button>
          <button type="button" class="btn ghost" data-act="connectors-remove-no" data-id="${esc(r.key)}">Cancel</button>
        </div>
      </div>`;
  }

  function row(r, v) {
    const { esc } = v;
    return `
      <li class="cn-row">
        ${mark(r, v)}
        <div class="cn-main"><span class="cn-title" data-tip-trunc>${esc(r.title)}</span><span class="cn-from" data-tip-trunc>${esc(r.from)}</span>${r.maybeClaudeai ? `<span class="cn-also">You may already have ${esc(r.title)} through claude.ai. <button type="button" class="link" data-act="connectors-manage">Check on claude.ai</button></span>` : ''}</div>
        <span class="cn-status"><span class="cn-pill cn-${esc(r.tone)}">${esc(r.label)}</span>${r.reason ? info(r.reason, r.label, v) : ''}</span>
        <span class="cn-act">${button(r, v)}</span>
        ${confirmBox(r, v)}
      </li>`;
  }

  const group = (g, v) => `
    <section class="cn-group" aria-labelledby="cn-${v.esc(g.id)}">
      <h2 id="cn-${v.esc(g.id)}">${v.esc(g.title)} <span class="cn-n">${g.rows.length}</span>${info(g.tip, g.title, v)}</h2>
      <ul class="cn-list">${g.rows.map((r) => row(r, v)).join('')}</ul>
    </section>`;

  function note(n, v) {
    const bar = (inner) => `<div class="cn-note" role="status" aria-live="polite">${inner}</div>`;
    if (!n || n.id === ui.closedNote) return bar('');
    const ic = n.tone === 'error' ? 'alert' : n.tone === 'ok' ? 'check' : 'info';
    return bar(`<p class="sk-change sk-change-${v.esc(n.tone)}">${v.icon(ic, 'xs')}<span>${v.esc(n.text)}</span>
      <button type="button" class="icon-btn" data-act="connectors-note-close" aria-label="Close note">${v.icon('close', 'xs')}</button></p>`);
  }

  function empty(d, v) {
    const { esc, icon } = v;
    const text = d.signedIn
      ? `<p><b>No connectors for ${esc(v.account.label)} yet.</b></p>
        <p>Connectors let Claude use other apps, such as Gmail or Figma. Add them on claude.ai, and they show in Claude Code too.</p>
        <button type="button" class="btn ghost" data-act="connectors-manage">${icon('open-external', 'xs')}Open connectors on claude.ai</button>`
      : `<p><b>${esc(v.account.label)} is signed out.</b></p>
        <p>Sign in to this account in the side panel, then select Refresh to see its connectors.</p>`;
    return `<div class="dash-empty cn-empty"><span class="dash-empty-icon" aria-hidden="true">${icon('plug', '')}</span>${text}</div>`;
  }

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (ui.account !== v.account.id) {
      ui.account = v.account.id;
      ui.confirm = '';
    }
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Checking connectors… This can take a few seconds.</p></div>`;
    const d = v.data;
    const rows = d.groups.flatMap((g) => g.rows);
    const signing = rows.find((r) => r.busy === 'login');
    const foot = `<p class="cn-foot">Connectors that only one project uses aren't listed here: type /mcp in Claude Code in that project to see them.</p>`;
    const unread = d.unread ? `<p class="sk-callout">${icon('info', 'xs')}<span>${d.unread === 1 ? "1 connector couldn't be read" : `${esc(d.unread)} connectors couldn't be read`} from Claude Code's answer. Use /mcp in Claude Code to see everything.</span></p>` : '';
    if (!rows.length) return `<div class="cn">${note(d.note, v)}${unread}${empty(d, v)}${foot}</div>`;
    const state = v.loading ? `<span class="spin">${icon('spinner', 'xs')}</span>Checking…` : `Checked at ${esc(clock(d.checkedAt))}`;
    return `
      <div class="cn">
        <p class="cn-count">${rows.length === 1 ? '1 connector' : `${rows.length} connectors`} · ${state}</p>
        ${note(d.note, v)}
        ${signing ? `<p class="sk-callout">${icon('info', 'xs')}<span>Finish signing in to ${esc(signing.title)} in your browser. The terminal that opened closes by itself when it's done; close it to cancel.</span></p>` : ''}
        ${d.signedIn ? '' : `<p class="sk-callout">${icon('info', 'xs')}<span>${esc(v.account.label)} is signed out, so its claude.ai connectors aren't listed. Sign in to it in the side panel, then select Refresh.</span></p>`}
        ${unread}
        ${d.groups.map((g) => group(g, v)).join('')}
        ${foot}
      </div>`;
  }

  function redraw(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view) return;
    body.innerHTML = render(view);
    const el = focusSel && body.querySelector(focusSel);
    if (el) {
      el.focus();
      if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }
  }
  const cancel = () => {
    const key = ui.confirm;
    ui.confirm = '';
    redraw(`[data-act="connectors-remove"][data-id="${key}"]`);
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-act^="connectors-"]');
    if (!el || !view) return;
    const key = el.dataset.id;
    switch (el.dataset.act) {
      case 'connectors-manage':
        return view.post({ type: 'connectors:manage' });
      case 'connectors-login':
        return view.post({ type: 'connectors:login', key });
      case 'connectors-logout':
        return view.post({ type: 'connectors:logout', key });
      case 'connectors-remove':
        if (ui.confirm === key) return cancel();
        ui.confirm = key;
        return redraw('[data-act="connectors-remove-no"]');
      case 'connectors-remove-no':
        return cancel();
      case 'connectors-remove-yes':
        ui.confirm = '';
        view.post({ type: 'connectors:remove', key });
        return redraw();
      case 'connectors-note-close':
        ui.closedNote = view.data && view.data.note ? view.data.note.id : 0;
        view.post({ type: 'connectors:note-close' });
        return redraw();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.confirm && document.querySelector('.cn-confirm')) cancel();
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.connectors = { title: 'Connectors', render, showsLoading: true };
})();
