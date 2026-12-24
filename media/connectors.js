// Connectors section of the dashboard: a bar with how many are connected, search and filters, the picked account's
// connectors in three groups that open and close, and the picked one's details. Data comes from src/connectors-section.js;
// buttons send { type: 'connectors:manage' } or { type: 'connectors:login' | 'connectors:logout' | 'connectors:remove', key },
// never a name, address or command. The list shows only the button for what is left to do (Sign in); Sign out and Remove
// are in the details, and Remove asks first. Laid out with the Skills section's styles (media/dashboard.css).
(function () {
  'use strict';
  const ui = { confirm: '', closedNote: 0, account: '', q: '', source: 'all', state: 'all', selected: '', closed: new Set() };
  let view = null;

  const BUSY = { login: 'Signing in…', logout: 'Signing out…', remove: 'Removing…' };
  /** Every state, in the order of the bar: [state, label, dot]. */
  const STATES = [
    ['connected', 'Connected', 'on'],
    ['needs-auth', 'Needs sign-in', 'name-only'],
    ['not-checked', 'Not checked', 'off'],
    ['not-configured', 'Not configured', 'off'],
    ['disabled', 'Turned off', 'off'],
    ['unknown', 'Unknown', 'off'],
    ['failed', 'Failed', 'failed'],
  ];
  const SOURCES = { claudeai: ['claude.ai', 'cloud'], plugin: ['Plugins', 'plug'], added: ['Added by you', 'account'] };
  const TOTAL_TIP = 'Connectors let Claude use other apps, such as Gmail or Figma. These are the ones this account has in Claude Code.';

  const clock = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };
  const rowsOf = (d) => d.groups.flatMap((g) => g.rows);
  const count = (n) => (n === 1 ? '1 connector' : `${n} connectors`);

  function info(text, label, v) {
    return `<span class="info" tabindex="0" role="img" aria-label="${v.esc(`${label}: ${text}`)}">${v.icon('info', 'xs')}<span class="tipbox">${v.esc(text)}</span></span>`;
  }

  function mark(r, v) {
    const inner = r.img ? `<img src="${v.esc(r.img)}" alt="">` : r.symbol ? v.icon(r.symbol, '') : v.esc(r.title.charAt(0).toUpperCase() || '?');
    return `<span class="sk-ico${r.img || r.symbol ? '' : ' letter'}" aria-hidden="true">${inner}</span>`;
  }

  const pill = (r, v) => `<span class="cn-pill cn-${v.esc(r.tone)}">${v.esc(r.label)}</span>`;

  function button(r, a, v, inList) {
    const { esc, icon } = v;
    const signIn = a.label === 'Sign in';
    const open = a.act === 'remove' && ui.confirm === r.key;
    const name = a.act === 'manage' ? (signIn ? `Sign in to ${r.title} on claude.ai` : `Manage ${r.title} on claude.ai`) : a.act === 'remove' ? `Remove ${r.title}` : `${a.label}: ${r.title}`;
    const ic = a.act === 'manage' ? 'open-external' : a.act === 'remove' ? 'trash' : '';
    return `<button type="button" class="btn${signIn ? '' : ' ghost'}${a.act === 'remove' ? ' sk-delete' : ''}${inList ? ' cn-btn' : ''}" data-act="connectors-${esc(a.act)}" data-id="${esc(r.key)}${inList ? '' : ':d'}" aria-label="${esc(name)}"${a.act === 'remove' ? ` aria-expanded="${open}"` : ''}>${ic ? icon(ic, 'xs') : ''}${esc(a.label)}</button>`;
  }
  const busyButton = (r, v, inList) => `<button type="button" class="btn ghost${inList ? ' cn-btn' : ''}" disabled><span class="spin">${v.icon('spinner', 'xs')}</span>${BUSY[r.busy] || 'Working…'}</button>`;

  // ---------- the bar and the filters ----------
  function summary(d, v) {
    const { esc, icon } = v;
    const rows = rowsOf(d);
    const parts = STATES.map(([id, label, dot]) => [id, label, dot, rows.filter((r) => r.state === id).length]).filter((p) => p[3]);
    return `
      <section class="sk-summary cn-summary" aria-label="Connectors by status">
        <div class="sk-tile">
          <div class="sk-tile-row">
            <div class="sk-tile-value"><b>${rows.length}</b><span class="sk-tile-label">${rows.length === 1 ? 'Connector' : 'Connectors'} ${info(TOTAL_TIP, 'Connectors', v)}</span></div>
            <div class="sk-parts" role="group" aria-label="Show only">${parts.map(([id, label, dot, n]) => `<button type="button" class="sk-part${ui.state === id ? ' on' : ''}" data-act="connectors-part" data-id="${esc(id)}" aria-pressed="${ui.state === id}"><span class="sk-dot sk-dot-${dot}" aria-hidden="true"></span><b>${n}</b> ${esc(label)}</button>`).join('')}</div>
          </div>
          <div class="sk-split-bar" aria-hidden="true">${parts.map(([, , dot, n]) => `<span class="sk-dot-${dot}" data-grow="${n}"></span>`).join('')}</div>
        </div>
      </section>`;
  }

  function toolbar(d, v) {
    const { esc, icon } = v;
    const rows = rowsOf(d);
    const chip = (id, label, n) => `<button type="button" class="sk-chip${ui.source === id ? ' on' : ''}" data-act="connectors-source" data-id="${esc(id)}" aria-pressed="${ui.source === id}">${esc(label)} <span class="sk-chip-n">${n}</span></button>`;
    const states = STATES.filter(([id]) => ui.state === id || rows.some((r) => r.state === id));
    return `
      <div class="sk-toolbar">
        <span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="connectors-search" placeholder="Search connectors" aria-label="Search connectors" value="${esc(ui.q)}" spellcheck="false"></span>
        <div class="sk-chips" role="group" aria-label="Source">${chip('all', 'All sources', rows.length)}${d.groups.map((g) => chip(g.id, SOURCES[g.id][0], g.rows.length)).join('')}</div>
        <div class="sk-filters"><select class="sk-select" data-act="connectors-state" aria-label="Status"><option value="all">All statuses</option>${states.map(([id, label]) => `<option value="${esc(id)}"${ui.state === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></div>
      </div>`;
  }

  // ---------- the list ----------
  function shown(d) {
    const q = ui.q.trim().toLowerCase();
    const fits = (r) => (ui.source === 'all' || r.group === ui.source) && (ui.state === 'all' || r.state === ui.state) && (!q || `${r.title} ${r.from} ${r.about}`.toLowerCase().includes(q));
    return d.groups.map((g) => ({ ...g, rows: g.rows.filter(fits) })).filter((g) => g.rows.length);
  }
  /** While searching or filtering every group is open: a match must never be hidden in a closed one. */
  const filtering = () => !!ui.q.trim() || ui.state !== 'all';
  const isOpen = (id) => filtering() || !ui.closed.has(id);

  function row(r, v) {
    const { esc } = v;
    const on = r.key === ui.selected;
    const todo = r.actions.find((a) => a.label === 'Sign in');
    const sub = [r.about || (r.group === 'claudeai' ? '' : r.type), r.group === 'plugin' ? r.from : ''].filter(Boolean).join(' · ');
    return `
      <tr class="sk-row${on ? ' on' : ''}" data-key="${esc(r.key)}" aria-selected="${on}">
        <td class="sk-c-name">${mark(r, v)}<button type="button" class="sk-name" data-act="connectors-pick" data-id="${esc(r.key)}" aria-label="${esc(`${r.title}, ${r.from}, ${r.label}`)}" aria-current="${on}">${esc(r.title)}</button>${sub ? `<span class="sk-desc">${esc(sub)}</span>` : ''}</td>
        <td class="cn-status">${pill(r, v)}</td>
        <td class="cn-act">${r.busy ? busyButton(r, v, true) : todo ? button(r, todo, v, true) : ''}</td>
      </tr>`;
  }

  function list(d, groups, v) {
    const { esc, icon } = v;
    const n = groups.reduce((sum, g) => sum + g.rows.length, 0);
    const all = rowsOf(d).length;
    const checked = v.loading ? `<span class="spin">${icon('spinner', 'xs')}</span>Checking…` : `Checked at ${esc(clock(d.checkedAt))}`;
    const head = `<div class="sk-count" role="status">${n === all ? count(n) : `${n} of ${count(all)}`} · ${checked}</div>`;
    const foot = `<p class="cn-foot">Connectors that only one project uses aren't listed here: type /mcp in Claude Code in that project to see them.</p>`;
    if (!n) return `${head}<div class="sk-none"><p>No connectors match.</p><button type="button" class="link" data-act="connectors-clear">Clear search and filters</button></div>${foot}`;
    const group = (g) => {
      const open = isOpen(g.id);
      return `
        <tbody>
          <tr><th class="sk-group-head" scope="rowgroup" colspan="3"><div class="cn-group"><button type="button" class="sk-group-btn" data-act="connectors-group" data-id="${esc(g.id)}" aria-expanded="${open}"${filtering() ? ' aria-disabled="true"' : ''}><span>${icon('chevron-right', 'xs')}</span><span class="sk-ico" aria-hidden="true">${icon(SOURCES[g.id][1], '')}</span>${esc(g.title)}<span class="cn-n">${g.rows.length}</span></button>${info(g.tip, g.title, v)}${g.id === 'claudeai' ? `<button type="button" class="link cn-manage" data-act="connectors-manage" data-id="group">Manage on claude.ai${icon('open-external', 'xs')}</button>` : ''}</div></th></tr>
          ${open ? g.rows.map((r) => row(r, v)).join('') : ''}
        </tbody>`;
    };
    return `${head}
      <div class="sk-table-wrap" data-scroll="connectors-list">
        <table class="sk-table cn-table"><thead><tr><th scope="col">Connector</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Action</span></th></tr></thead>${groups.map(group).join('')}</table>
        ${foot}
      </div>`;
  }

  // ---------- the picked one ----------
  function confirmBox(r, v) {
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

  function details(r, d, v) {
    const { esc, icon } = v;
    const why = r.maybeClaudeai && r.state === 'needs-auth' ? `The plugin brings its own copy of ${r.title}, with its own sign-in. If you already use ${r.title} through claude.ai, check it there first.` : r.reason;
    const todo = r.actions.filter((a) => a.label === 'Sign in');
    const rest = r.actions.filter((a) => a.label !== 'Sign in');
    const asking = ui.confirm === r.key && !r.busy && r.actions.some((a) => a.act === 'remove');
    const buttons = (l, again) => (l.length || again ? `<div class="btns">${again ? `<button type="button" class="btn ghost" data-act="refresh" data-id="details">${icon('refresh', 'xs')}Check again</button>` : ''}${l.map((a) => button(r, a, v)).join('')}</div>` : '');
    const facts = [
      ['Source', `<span class="sk-src">${esc(r.from)}</span>`],
      ['Type', esc(r.type)],
      ['Used in', 'Every project'],
      ['Last checked', esc(clock(d.checkedAt))],
    ].filter(([, x]) => x);
    return `
      <div class="sk-details cn-details">
        <div class="cn-head"><h2>${esc(r.title)}</h2>${pill(r, v)}</div>
        ${r.about ? `<p class="sk-full">${esc(r.about)}.</p>` : ''}
        ${r.busy ? `<div class="btns">${busyButton(r, v)}</div>` : buttons(todo)}
        ${why ? `<p class="sk-callout">${icon(r.tone === 'bad' ? 'alert' : 'info', 'xs')}<span>${esc(why)}</span></p>` : ''}
        <dl class="sk-dl">${facts.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join('')}</dl>
        ${r.maybeClaudeai ? `<section class="sk-plugin"><h3>Already on claude.ai?</h3><p class="muted">Connectors you add there also work in Claude Code.</p><div class="btns"><button type="button" class="btn ghost" data-act="connectors-manage" data-id="also">${icon('open-external', 'xs')}Check on claude.ai</button></div></section>` : ''}
        ${asking ? confirmBox(r, v) : r.busy ? '' : buttons(rest, r.state === 'failed')}
      </div>`;
  }

  /** The list and the details, with something picked whenever anything shows. */
  function parts(v) {
    const d = v.data;
    const groups = shown(d);
    const rows = groups.filter((g) => isOpen(g.id)).flatMap((g) => g.rows);
    let r = rows.find((x) => x.key === ui.selected);
    if (!r) {
      r = rows[0];
      ui.selected = r ? r.key : '';
      ui.confirm = '';
    }
    return { list: list(d, groups, v), details: r ? details(r, d, v) : '' };
  }

  // ---------- the page ----------
  function note(n, v) {
    const bar = (inner) => `<div class="sk-note-bar" role="status" aria-live="polite">${inner}</div>`;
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
    if (ui.account !== v.account.id) Object.assign(ui, { account: v.account.id, confirm: '', q: '', source: 'all', state: 'all', selected: '' });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Checking connectors… This can take a few seconds.</p></div>`;
    const d = v.data;
    const rows = rowsOf(d);
    const callout = (text) => `<p class="sk-callout">${icon('info', 'xs')}<span>${text}</span></p>`;
    const signing = rows.find((r) => r.busy === 'login');
    const says = [
      signing ? callout(`Finish signing in to ${esc(signing.title)} in your browser. The terminal that opened closes by itself when it's done; close it to cancel.`) : '',
      d.signedIn || !rows.length ? '' : callout(`${esc(v.account.label)} is signed out, so its claude.ai connectors aren't listed. Sign in to it in the side panel, then select Refresh.`),
      d.unread ? callout(`${d.unread === 1 ? "1 connector couldn't be read" : `${esc(d.unread)} connectors couldn't be read`} from Claude Code's answer. Use /mcp in Claude Code to see everything.`) : '',
    ].join('');
    const messages = `${note(d.note, v)}${says ? `<div class="cn-says">${says}</div>` : ''}`;
    if (!rows.length) return `<div class="sk">${messages}${empty(d, v)}</div>`;
    // A filter whose last connector is gone (signed in, removed) would leave an empty list behind.
    if (ui.source !== 'all' && !d.groups.some((g) => g.id === ui.source)) ui.source = 'all';
    if (ui.state !== 'all' && !rows.some((r) => r.state === ui.state)) ui.state = 'all';
    const p = parts(v);
    // sk-on-all: the list and the details each scroll by themselves, as on Skills › All skills.
    return `
      <div class="sk sk-on-all cn" data-scroll="connectors-page">
        ${summary(d, v)}
        ${toolbar(d, v)}
        ${messages}
        <div class="sk-split${p.details ? '' : ' no-details'}">
          <div class="sk-list">${p.list}</div>
          <div class="sk-side" data-scroll="connectors-side">${p.details}</div>
        </div>
      </div>`;
  }

  /** Beside the page's title. */
  function actions(v) {
    if (!v.data || !v.data.signedIn) return '';
    return `<button type="button" class="btn sk-new" data-act="connectors-manage" data-id="add" data-tip="Opens claude.ai. Connectors you add there also work in Claude Code.">${v.icon('add', 'xs')}Add connector</button>`;
  }

  /** The bar's widths (the page's rules allow no inline styles in markup). */
  function mounted(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.cn .sk-split-bar [data-grow]').forEach((el) => (el.style.flexGrow = String(Number(el.dataset.grow) || 0)));
  }

  /** Redraws the list, the details and the filters' marks, so the search box keeps focus while typing. */
  function update(focusSel) {
    const root = document.querySelector('.dash-body .cn');
    if (!root || !view || !view.data) return;
    const p = parts(view);
    const box = root.querySelector('.sk-list');
    const old = box.querySelector('[data-scroll]');
    const top = old ? old.scrollTop : 0;
    box.innerHTML = p.list;
    const wrap = box.querySelector('[data-scroll]');
    if (wrap) wrap.scrollTop = top;
    root.querySelector('.sk-side').innerHTML = p.details;
    root.querySelector('.sk-split').classList.toggle('no-details', !p.details);
    for (const [act, cur] of [['part', ui.state], ['source', ui.source]]) {
      root.querySelectorAll(`[data-act="connectors-${act}"]`).forEach((b) => {
        b.classList.toggle('on', b.dataset.id === cur);
        b.setAttribute('aria-pressed', String(b.dataset.id === cur));
      });
    }
    const states = root.querySelector('[data-act="connectors-state"]');
    if (states) states.value = ui.state;
    const el = focusSel && root.querySelector(focusSel);
    if (el) {
      el.focus();
      if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }
  }
  const pick = (key, focus) => {
    if (key !== ui.selected) ui.confirm = '';
    ui.selected = key;
    update(focus ? `[data-act="connectors-pick"][data-id="${key}"]` : '');
  };
  const cancel = () => {
    const key = ui.confirm;
    ui.confirm = '';
    update(`[data-act="connectors-remove"][data-id="${key}:d"]`);
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-act^="connectors-"]');
    if (!el || !view) return;
    const id = el.dataset.id || '';
    const key = id.replace(/:d$/, '');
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
        return update('[data-act="connectors-remove-no"]');
      case 'connectors-remove-no':
        return cancel();
      case 'connectors-remove-yes':
        ui.confirm = '';
        view.post({ type: 'connectors:remove', key });
        return update();
      case 'connectors-pick':
        return pick(key, true);
      case 'connectors-group':
        if (filtering()) return;
        if (!ui.closed.delete(id)) ui.closed.add(id);
        return update(`[data-act="connectors-group"][data-id="${id}"]`);
      case 'connectors-source':
        ui.source = id;
        return update();
      case 'connectors-part':
        ui.state = ui.state === id ? 'all' : id;
        return update();
      case 'connectors-clear':
        Object.assign(ui, { q: '', source: 'all', state: 'all' });
        update();
        {
          const box = document.querySelector('[data-act="connectors-search"]');
          if (box) {
            box.value = '';
            box.focus();
          }
        }
        return;
      case 'connectors-note-close':
        ui.closedNote = view.data && view.data.note ? view.data.note.id : 0;
        view.post({ type: 'connectors:note-close' });
        {
          const bar = document.querySelector('.dash-body .sk-note-bar');
          if (bar) bar.innerHTML = '';
        }
    }
  });
  document.addEventListener('input', (e) => {
    if (!e.target.dataset || e.target.dataset.act !== 'connectors-search') return;
    ui.q = e.target.value;
    update();
  });
  document.addEventListener('change', (e) => {
    if (!e.target.dataset || e.target.dataset.act !== 'connectors-state') return;
    ui.state = e.target.value;
    update();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.confirm && document.querySelector('.cn-confirm')) return cancel();
    const el = e.target;
    const act = el && el.dataset ? el.dataset.act : '';
    if (act !== 'connectors-search' && act !== 'connectors-pick') return;
    if (act === 'connectors-search' && e.key === 'Escape' && el.value) {
      el.value = '';
      ui.q = '';
      e.preventDefault();
      return update();
    }
    const all = [...document.querySelectorAll('.cn-table [data-act="connectors-pick"]')];
    const i = all.indexOf(el);
    const next = e.key === 'ArrowDown' ? all[i + 1] : act === 'connectors-search' ? null : e.key === 'ArrowUp' ? all[i - 1] : e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    pick(next.dataset.id, true);
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.connectors = { title: 'Connectors', render, actions, mounted, showsLoading: true };
})();
