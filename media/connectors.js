// Connectors section of the dashboard, in two tabs. My connectors: search and filters, the picked account's connectors in
// three groups that open and close, and the picked one's details. Discover connectors: a search of the MCP Registry and
// Add. Data comes from src/connectors-section.js; buttons send { type: 'connectors:manage' }, { type: 'connectors:login' |
// 'connectors:logout' | 'connectors:remove', key }, { type: 'connectors:find', q | all } or { type: 'connectors:add', id }, never a
// name, address or command. A row shows Sign in or its status, never both; Sign out and Remove are in the details. Remove
// and Add ask first. Laid out with the Skills section's styles (media/dashboard.css).
(function () {
  'use strict';
  const ui = { confirm: '', closedNote: 0, account: '', q: '', source: 'all', state: 'all', selected: '', closed: new Set(), tab: 'mine', find: null, found: '', adding: '' };
  /** Claude's card and an app's card joined by a plug and a socket, in the Discover skills picture's style (dashboard.css). */
  const ART = `
    <svg class="dc-art" viewBox="0 0 240 150" width="240" height="150" aria-hidden="true" focusable="false">
      <ellipse class="glow" cx="120" cy="78" rx="104" ry="64"/>
      <g transform="rotate(-9 52 76)"><rect class="card back" x="14" y="34" width="72" height="80" rx="9"/></g>
      <g transform="rotate(9 188 76)"><rect class="card back" x="154" y="34" width="72" height="80" rx="9"/></g>
      <rect class="card" x="20" y="36" width="68" height="78" rx="11"/>
      <rect class="chip on" x="37" y="47" width="34" height="34" rx="9"/>
      <path class="spark" d="M54 54l2.8 7.2 7.2 2.8-7.2 2.8-2.8 7.2-2.8-7.2-7.2-2.8 7.2-2.8z"/>
      <path class="line strong" d="M39 92h30"/><path class="line" d="M44 103h20"/>
      <rect class="card" x="152" y="36" width="68" height="78" rx="11"/>
      <rect class="chip" x="165" y="47" width="18" height="18" rx="5"/><rect class="chip on" x="189" y="47" width="18" height="18" rx="5"/>
      <rect class="chip" x="165" y="71" width="18" height="18" rx="5"/><rect class="chip" x="189" y="71" width="18" height="18" rx="5"/>
      <path class="line" d="M168 102h36"/>
      <path class="cable" d="M88 75h8M144 75h8"/>
      <path class="plug" d="M96 66a4 4 0 0 1 4-4h9v26h-9a4 4 0 0 1-4-4z"/>
      <path class="cable" d="M111 69h6M111 81h6"/>
      <path class="lens" d="M124 62h12a8 8 0 0 1 8 8v10a8 8 0 0 1-8 8h-12z"/>
      <path class="tick" d="M120 50v-9M108 52l-5-7M132 52l5-7"/>
      <path class="star" d="M36 10l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9zM206 8l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"/>
      <circle class="star" cx="228" cy="26" r="2"/><circle class="star" cx="12" cy="30" r="2"/>
    </svg>`;
  /** Apps whose own connector the registry has. */
  const QUICK = ['Notion', 'Figma', 'Canva', 'Linear', 'Atlassian', 'Stripe', 'Airtable', 'Supabase', 'Webflow', 'Zapier'];
  let view = null;

  const BUSY = { login: 'Signing in…', logout: 'Signing out…', remove: 'Removing…', add: 'Adding…' };
  /** Every state, in the order of the menu: [state, label]. */
  const STATES = [
    ['connected', 'Connected'],
    ['available', 'Available'],
    ['needs-auth', 'Needs sign-in'],
    ['not-checked', 'Not checked'],
    ['not-configured', 'Not configured'],
    ['disabled', 'Turned off'],
    ['unknown', 'Unknown'],
    ['failed', 'Failed'],
  ];
  const SOURCES = { claudeai: ['claude.ai', 'cloud'], plugin: ['Plugins', 'plug'], added: ['Added by you', 'account'] };

  const clock = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };
  const allOf = (d) => d.groups.flatMap((g) => g.rows);
  /** Not configured: the plugin gives no address, so there is nothing to do with them. They aren't shown. */
  const usable = (r) => r.state !== 'not-configured';
  const rowsOf = (d) => allOf(d).filter(usable);
  const count = (n) => (n === 1 ? '1 connector' : `${n} connectors`);

  function info(text, label, v) {
    return `<span class="info" tabindex="0" role="img" aria-label="${v.esc(`${label}: ${text}`)}">${v.icon('info', 'xs')}<span class="tipbox">${v.esc(text)}</span></span>`;
  }

  function mark(r, v) {
    const inner = r.img ? `<img src="${v.esc(r.img)}" alt="">` : r.symbol ? v.icon(r.symbol, '') : v.esc(r.title.charAt(0).toUpperCase() || '?');
    return `<span class="sk-ico${r.img || r.symbol ? '' : ' letter'}" aria-hidden="true">${inner}</span>`;
  }

  const closeButton = (v) => `<button type="button" class="icon-btn" data-act="connectors-close" aria-label="Close details">${v.icon('close', 'xs')}</button>`;
  const status = (r, v) => `<span class="cn-state cn-${v.esc(r.tone)}">${v.esc(r.label)}</span>`;

  function button(r, a, v, inList) {
    const { esc, icon } = v;
    const signIn = a.label === 'Sign in';
    const open = a.act === 'remove' && ui.confirm === r.key;
    const name = a.act === 'manage' ? (signIn ? `Sign in to ${r.title} on claude.ai` : `Manage ${r.title} on claude.ai`) : a.act === 'remove' ? `Remove ${r.title}` : `${a.label}: ${r.title}`;
    const ic = a.act === 'manage' ? 'open-external' : a.act === 'remove' ? 'trash' : '';
    return `<button type="button" class="btn${signIn ? '' : ' ghost'}${a.act === 'remove' ? ' sk-delete' : ''}${inList ? ' cn-btn' : ''}" data-act="connectors-${esc(a.act)}" data-id="${esc(r.key)}${inList ? '' : ':d'}" aria-label="${esc(name)}"${a.act === 'remove' ? ` aria-expanded="${open}"` : ''}>${ic ? icon(ic, 'xs') : ''}${esc(a.label)}</button>`;
  }
  const busyButton = (r, v, inList) => `<button type="button" class="btn ghost${inList ? ' cn-btn' : ''}" disabled><span class="spin">${v.icon('spinner', 'xs')}</span>${BUSY[r.busy] || 'Working…'}</button>`;

  // ---------- the filters ----------
  function toolbar(d, v) {
    const { esc, icon } = v;
    const rows = rowsOf(d);
    const chip = (id, label) => `<button type="button" class="sk-chip${ui.source === id ? ' on' : ''}" data-act="connectors-source" data-id="${esc(id)}" aria-pressed="${ui.source === id}">${esc(label)}</button>`;
    // With one source its filter would show the same list as All sources.
    const from = d.groups.filter((g) => g.rows.some(usable));
    const states = STATES.filter(([id]) => ui.state === id || rows.some((r) => r.state === id));
    return `
      <div class="sk-toolbar">
        <span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="connectors-search" placeholder="Search connectors" aria-label="Search connectors" value="${esc(ui.q)}" spellcheck="false"></span>
        ${from.length > 1 ? `<div class="sk-chips" role="group" aria-label="Source">${chip('all', 'All sources')}${from.map((g) => chip(g.id, SOURCES[g.id][0])).join('')}</div>` : ''}
        <div class="sk-filters"><select class="sk-select" data-act="connectors-state" aria-label="Status"><option value="all">All statuses</option>${states.map(([id, label]) => `<option value="${esc(id)}"${ui.state === id ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select></div>
      </div>`;
  }

  // ---------- the list ----------
  function shown(d) {
    const q = ui.q.trim().toLowerCase();
    const fits = (r) => usable(r) && (ui.source === 'all' || r.group === ui.source) && (ui.state === 'all' || r.state === ui.state) && (!q || `${r.title} ${r.from} ${r.about}`.toLowerCase().includes(q));
    return d.groups.map((g) => ({ ...g, rows: g.rows.filter(fits) })).filter((g) => g.rows.length);
  }
  /** While searching or filtering every group is open: a match must never be hidden in a closed one. */
  const filtering = () => !!ui.q.trim() || ui.state !== 'all';
  const isOpen = (id) => filtering() || !ui.closed.has(id);

  function row(r, v) {
    const { esc } = v;
    const on = r.key === ui.selected;
    const todo = r.actions.find((a) => a.label === 'Sign in');
    const sub = [r.about || (r.group === 'claudeai' ? 'From claude.ai' : r.type), r.group === 'plugin' ? r.from : ''].filter(Boolean).join(' · ');
    return `
      <tr class="sk-row${on ? ' on' : ''}" data-key="${esc(r.key)}" aria-selected="${on}">
        <td class="sk-c-name">${mark(r, v)}<button type="button" class="sk-name" data-act="connectors-pick" data-id="${esc(r.key)}" aria-label="${esc(`${r.title}, ${r.from}, ${r.label}`)}" aria-current="${on}">${esc(r.title)}</button>${sub ? `<span class="sk-desc">${esc(sub)}</span>` : ''}</td>
        <td class="cn-act">${r.busy ? busyButton(r, v, true) : todo ? button(r, todo, v, true) : status(r, v)}</td>
      </tr>`;
  }

  function list(d, groups, v) {
    const { esc, icon } = v;
    const n = groups.reduce((sum, g) => sum + g.rows.length, 0);
    const all = rowsOf(d).length;
    const checked = v.loading || d.checking ? `<span class="spin">${icon('spinner', 'xs')}</span>Checking…` : `Checked at ${esc(clock(d.checkedAt))}`;
    const head = `<div class="sk-count" role="status">${n === all ? count(n) : `${n} of ${count(all)}`} · ${checked}</div>`;
    const foot = `<div class="cn-foot"><p>Connectors that only one project uses aren't listed here: type /mcp in Claude Code in that project to see them.</p></div>`;
    if (!n) return `${head}<div class="sk-none"><p>No connectors match.</p><button type="button" class="link" data-act="connectors-clear">Clear search and filters</button></div>${foot}`;
    const group = (g) => {
      const open = isOpen(g.id);
      return `
        <tbody>
          <tr><th class="sk-group-head" scope="rowgroup" colspan="2"><div class="cn-group${filtering() ? '' : ' can'}" data-act="connectors-head" data-id="${esc(g.id)}"><button type="button" class="sk-group-btn" data-act="connectors-group" data-id="${esc(g.id)}" aria-expanded="${open}"${filtering() ? ' aria-disabled="true"' : ''}><span>${icon('chevron-right', 'xs')}</span><span class="sk-ico" aria-hidden="true">${icon(SOURCES[g.id][1], '')}</span>${esc(g.title)}<span class="cn-n">${g.rows.length}</span></button>${info(g.tip, g.title, v)}${g.id === 'claudeai' ? `<button type="button" class="link cn-manage" data-act="connectors-manage" data-id="group">Manage on claude.ai${icon('open-external', 'xs')}</button>` : ''}</div></th></tr>
          ${open ? g.rows.map((r) => row(r, v)).join('') : ''}
        </tbody>`;
    };
    return `${head}
      <div class="sk-table-wrap" data-scroll="connectors-list">
        <table class="sk-table cn-table"><thead><tr><th scope="col">Connector</th><th scope="col">Status</th></tr></thead>${groups.map(group).join('')}</table>
        ${foot}
      </div>`;
  }

  // ---------- the picked one ----------
  function confirmBox(r, v) {
    const { esc } = v;
    return `
      <dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="remove" aria-labelledby="cn-confirm-t" aria-describedby="cn-confirm-d">
        <h2 id="cn-confirm-t">Remove ${esc(r.title)} from ${esc(v.account.label)}?</h2>
        <p id="cn-confirm-d" class="muted">Claude Code stops using it in every project you open with this account. Its settings here are deleted, with any keys saved in them, and can't be brought back.${r.symbol === 'terminal' ? ' The program itself stays on your computer.' : ''}</p>
        <div class="btns sk-dialog-btns">
          <button type="button" class="btn ghost" data-act="connectors-remove-no" data-id="${esc(r.key)}" data-cancel>Cancel</button>
          <button type="button" class="btn remove" data-act="connectors-remove-yes" data-id="${esc(r.key)}">Remove</button>
        </div>
      </dialog>`;
  }

  function details(r, d, v) {
    const { esc, icon } = v;
    const why = r.maybeClaudeai && r.state === 'needs-auth' ? `The plugin brings its own copy of ${r.title}, with its own sign-in. If you already use ${r.title} through claude.ai, check it there first.` : r.reason;
    const todo = r.actions.filter((a) => a.label === 'Sign in');
    const rest = r.actions.filter((a) => a.label !== 'Sign in');
    const asking = ui.confirm === r.key && !r.busy && r.actions.some((a) => a.act === 'remove');
    const buttons = (l, again) => (l.length || again ? `<div class="btns">${again ? `<button type="button" class="btn ghost" data-act="refresh" data-id="details">${icon('refresh', 'xs')}Check again</button>` : ''}${l.map((a) => button(r, a, v)).join('')}</div>` : '');
    const facts = [
      ['Source', esc(r.from)],
      ['Type', esc(r.type)],
      ['Used in', 'Every project'],
      ['Last checked', esc(clock(d.checkedAt))],
    ].filter(([, x]) => x);
    return `
      <div class="sk-details cn-details">
        <div class="cn-head"><h2>${esc(r.title)}</h2>${status(r, v)}${closeButton(v)}</div>
        ${r.about ? `<p class="sk-full">${esc(r.about)}.</p>` : ''}
        ${r.busy ? `<div class="btns">${busyButton(r, v)}</div>` : buttons(todo)}
        ${why ? `<p class="sk-callout">${icon(r.tone === 'bad' ? 'alert' : 'info', 'xs')}<span>${esc(why)}</span></p>` : ''}
        <dl class="sk-dl">${facts.map(([k, x]) => `<dt>${k}</dt><dd>${x}</dd>`).join('')}</dl>
        ${r.maybeClaudeai ? `<section class="sk-plugin"><h3>Already on claude.ai?</h3><p class="muted">Connectors you add there also work in Claude Code.</p><div class="btns"><button type="button" class="btn ghost" data-act="connectors-manage" data-id="also">${icon('open-external', 'xs')}Check on claude.ai</button></div></section>` : ''}
        ${r.busy ? '' : buttons(rest, r.state === 'failed')}
        ${asking ? confirmBox(r, v) : ''}
      </div>`;
  }

  /** The list, and the details of the picked one. Nothing is picked until the person picks it. */
  function parts(v) {
    const d = v.data;
    const groups = shown(d);
    const rows = groups.filter((g) => isOpen(g.id)).flatMap((g) => g.rows);
    const r = rows.find((x) => x.key === ui.selected);
    if (!r) {
      ui.selected = '';
      ui.confirm = '';
    }
    return { list: list(d, groups, v), details: r ? details(r, d, v) : '' };
  }

  // ---------- Discover connectors ----------
  function tabs() {
    const tab = (id, label) => `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="connectors-tab" data-id="${id}" aria-selected="${ui.tab === id}">${label}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Connectors views">${tab('mine', 'My connectors')}${tab('discover', 'Discover connectors')}</div>`;
  }

  const letter = (r, v) => r.img ? `<span class="sk-ico" aria-hidden="true"><img src="${v.esc(r.img)}" alt=""></span>` : `<span class="sk-ico letter" aria-hidden="true">${v.esc(r.title.charAt(0).toUpperCase())}</span>`;
  const addButton = (r, v, inList) => {
    if (r.busy) return busyButton(r, v, inList);
    if (r.claude && !r.mine) return `<button type="button" class="btn${inList ? ' ghost cn-btn' : ''}" data-act="connectors-manage" data-id="${v.esc(r.id)}${inList ? '' : ':d'}" aria-label="${v.esc(`Add ${r.title} on claude.ai`)}">${v.icon('open-external', 'xs')}Add on claude.ai</button>`;
    if (r.mine) {
      if (r.mine.busy) return busyButton(r.mine, v, inList);
      return r.mine.actions.length ? button(r.mine, r.mine.actions[0], v, inList) : status(r.mine, v);
    }
    return `<button type="button" class="btn${inList ? ' ghost cn-btn' : ''}" data-act="connectors-add" data-id="${v.esc(r.id)}" aria-label="${v.esc(`Add ${r.title}, from ${r.maker}`)}">Add</button>`;
  };

  /** One of claude.ai's own: it is added and signed in to there. */
  function claudeDetails(r, v) {
    const { esc, icon } = v;
    const text = r.mine ? r.mine.reason : `You add it on claude.ai. Sign in there with the same account as ${v.account.label}, then select Refresh here to see it in My connectors.`;
    return `
      <div class="sk-details cn-details">
        <div class="cn-head"><h2>${esc(r.title)}</h2>${r.mine ? status(r.mine, v) : ''}${closeButton(v)}</div>
        ${r.about ? `<p class="sk-full">${esc(r.about)}.</p>` : ''}
        <dl class="sk-dl"><dt>Source</dt><dd>claude.ai</dd></dl>
        ${text ? `<p class="sk-callout">${icon('info', 'xs')}<span>${esc(text)}</span></p>` : ''}
        <div class="btns">${r.mine && !r.mine.actions.length ? `<button type="button" class="btn ghost" data-act="connectors-manage" data-id="${esc(r.id)}:d">${icon('open-external', 'xs')}Manage on claude.ai</button>` : addButton(r, v)}</div>
      </div>`;
  }

  function resultDetails(r, v) {
    if (r.claude) return claudeDetails(r, v);
    const { esc, icon } = v;
    const asking = ui.adding === r.id && !r.mine && !r.busy;
    return `
      <div class="sk-details cn-details">
        <div class="cn-head"><h2>${esc(r.title)}</h2>${closeButton(v)}</div>
        ${r.about ? `<p class="sk-full">${esc(r.about)}</p>` : ''}
        <dl class="sk-dl"><dt>Made by</dt><dd>${esc(r.maker)}</dd><dt>Address</dt><dd>${esc(r.address)}</dd></dl>
        ${r.mine && r.mine.reason ? `<p class="sk-callout">${icon(r.mine.tone === 'bad' ? 'alert' : 'info', 'xs')}<span>${esc(r.mine.reason)}</span></p>` : ''}
        ${r.have && !r.mine ? `<p class="sk-callout">${icon('info', 'xs')}<span>You already have a connector called ${esc(r.title)}. Check My connectors first.</span></p>` : ''}
        ${r.own || r.mine ? '' : `<p class="sk-callout warn">${icon('alert', 'xs')}<span>Its address isn't on its maker's own website. Add it only if you know who runs it.</span></p>`}
        <div class="btns">${addButton(r, v)}</div>
        ${asking
          ? `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="add" aria-labelledby="cn-add-t" aria-describedby="cn-add-d">
          <h2 id="cn-add-t">Add ${esc(r.title)} to ${esc(v.account.label)}?</h2>
          <p id="cn-add-d" class="muted">Claude can then send what it needs for your requests to ${esc(r.address)}, in every project. Account Hub hasn't checked this connector.</p>
          <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="connectors-add-no" data-id="${esc(r.id)}" data-cancel>Cancel</button><button type="button" class="btn" data-act="connectors-add-yes" data-id="${esc(r.id)}">Add</button></div>
        </dialog>`
          : ''}
      </div>`;
  }

  function discover(d, v, messages) {
    const { esc, icon } = v;
    // A new page starts with the last search's word, unless that search found nothing. After that the box is the person's.
    if (ui.find === null) {
      ui.find = d.found ? d.found.q : '';
      if (nothing(d.found)) clearFind();
    }
    const f = d.found;
    const bar = `<div class="dc-search" role="search"><span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="connectors-find" placeholder="Search for an app, such as Notion" aria-label="Search for connectors" value="${esc(ui.find)}" maxlength="100" spellcheck="false"></span><button type="button" class="btn" data-act="connectors-search-go">Search</button></div>
      <p class="cn-where">Searches the public MCP Registry. Anyone can publish there, so check who made a connector before you add it. <button type="button" class="link" data-act="connectors-manage" data-id="discover">Or add one on claude.ai</button></p>`;
    let body;
    if (!f) body = `<div class="dc-start">${ART}<p><b>Find a connector for Claude</b></p><p>Connectors let Claude use other apps. Search by the app's name, or start with one of these.</p><div class="dc-quick" role="group" aria-label="Quick searches">${[QUICK.slice(0, 5), QUICK.slice(5)].map((l, i) => `<div class="dc-quick-row">${i ? '' : `<button type="button" class="sk-chip" data-act="connectors-all">${icon('cloud', 'xs')}From claude.ai</button>`}${l.map((q) => `<button type="button" class="sk-chip" data-act="connectors-quick" data-id="${esc(q)}">${esc(q)}</button>`).join('')}</div>`).join('')}</div></div>`;
    else if (f.state === 'loading') body = `<div class="sk-none" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Searching…</p></div>`;
    else if (f.state === 'error' && !f.first.length) body = `<div class="sk-none"><p class="err-text">${esc(f.error)}</p><button type="button" class="btn ghost" data-act="connectors-search-go">Try again</button></div>`;
    else {
      const skipped = f.skipped ? `<p>${f.skipped === 1 ? "1 more isn't" : `${esc(f.skipped)} more aren't`} shown: they run a program on your computer, need a key first or have an address that can't be used here.</p>` : '';
      const failed = f.state === 'error' ? `<p class="err-text">${esc(f.error)} <button type="button" class="link" data-act="connectors-search-go">Try again</button></p>` : '';
      const all = [...f.first, ...f.rows];
      const r = all.find((x) => x.id === ui.found);
      if (!all.length) body = `<div class="sk-none"><p>No connectors for “${esc(f.q)}” that can be added here.</p></div><div class="cn-foot">${skipped}</div>`;
      else {
        const row = (x) => `
          <tr class="sk-row${x === r ? ' on' : ''}" aria-selected="${x === r}">
            <td class="sk-c-name">${letter(x, v)}<button type="button" class="sk-name" data-act="connectors-result" data-id="${esc(x.id)}" aria-current="${x === r}">${esc(x.title)}</button><span class="cn-maker">${x.claude ? 'On claude.ai' : esc(x.maker)}</span>${x.about ? `<span class="sk-desc">${esc(x.about)}</span>` : ''}</td>
            <td class="cn-act">${addButton(x, v, true)}</td>
          </tr>`;
        body = `
          <div class="sk-split dc-split${r ? '' : ' no-details'}">
            <div class="sk-list"><div class="sk-count" role="status">${f.all ? `${all.length} connectors from claude.ai · <button type="button" class="link" data-act="connectors-back">Back to quick searches</button>` : `${all.length === 1 ? '1 result' : `${all.length} results`} for “${esc(f.q)}”`}</div>
              <div class="dc-wrap" data-scroll="connectors-found"><table class="sk-table cn-table"><thead><tr><th scope="col">Connector</th><th scope="col"><span class="sr-only">Add</span></th></tr></thead><tbody>${all.map(row).join('')}</tbody></table><div class="cn-foot">${f.all ? '<p>claude.ai may offer more than these. <button type="button" class="link" data-act="connectors-manage" data-id="all">See all on claude.ai</button></p>' : ''}${failed}${skipped}</div></div></div>
            <div class="sk-side" data-scroll="connectors-found-side">${r ? resultDetails(r, v) : ''}</div>
          </div>`;
      }
    }
    return `<div class="sk sk-on-discover cn">${tabs()}<div class="dc">${bar}${messages}${body}</div></div>`;
  }

  const nothing = (f) => !!f && f.state === 'done' && !f.first.length && !f.rows.length;
  /** Back to the quick searches: the search is forgotten here and in the host. A word typed since then stays in the box. */
  function clearFind() {
    const f = view.data.found;
    if (ui.find.trim() === f.q) ui.find = '';
    ui.found = '';
    ui.adding = '';
    view.data.found = null;
    view.post({ type: 'connectors:find', q: '' });
  }
  /** Leaving the tab: a search that found nothing isn't waiting there when the person comes back. */
  const leave = () => {
    if (view && view.data && ui.tab === 'discover' && ui.find !== null && nothing(view.data.found)) clearFind();
  };

  function find() {
    const q = (ui.find || '').trim();
    if (q.length < 2) return;
    ui.found = '';
    ui.adding = '';
    view.post({ type: 'connectors:find', q });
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
    if (ui.account !== v.account.id) Object.assign(ui, { account: v.account.id, confirm: '', q: '', source: 'all', state: 'all', selected: '', find: null, found: '', adding: '' });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return window.Skeleton.html('list', 'Checking connectors…', 'Claude Code checks each connector. This can take a few seconds.');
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
    if (ui.tab === 'discover') return discover(d, v, messages);
    if (!rows.length) return `<div class="sk">${tabs()}${messages}${empty(d, v)}</div>`;
    // A filter whose last connector is gone (signed in, removed) would leave an empty list behind.
    if (ui.source !== 'all' && !rows.some((r) => r.group === ui.source)) ui.source = 'all';
    if (ui.state !== 'all' && !rows.some((r) => r.state === ui.state)) ui.state = 'all';
    const p = parts(v);
    // sk-on-all: the list and the details each scroll by themselves, as on Skills › All skills.
    return `
      <div class="sk sk-on-all cn" data-scroll="connectors-page">
        ${tabs()}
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
    if (v.error || !v.account) return '';
    // Waits for the list but keeps its place, so nothing moves while another account loads.
    return `<button type="button" class="btn line" data-act="connectors-new"${v.data ? '' : ' disabled'}>${v.icon('search', 'xs')}Discover connectors</button>`;
  }

  /** Draws the section again, changing only what differs, so the search box keeps focus while typing. */
  function update(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view || !view.data) return;
    view.sync(body, render(view));
    const el = focusSel && body.querySelector(focusSel);
    if (!el) return;
    if (el !== document.activeElement) el.focus({ preventScroll: true });
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  /** Another connector's details start at their top. */
  const sideToTop = () => {
    const side = document.querySelector('.dash-body .sk-side');
    if (side) side.scrollTop = 0;
  };
  const pick = (key, focus) => {
    if (key !== ui.selected) ui.confirm = '';
    if (key !== ui.selected) sideToTop();
    ui.selected = key;
    update(focus ? `[data-act="connectors-pick"][data-id="${key}"]` : '');
  };
  /** In a narrow window the details are under the list, so a click brings them into view. */
  const showSide = () => {
    const side = document.querySelector('.dash-body .sk-side');
    if (side && window.matchMedia('(max-width: 900px)').matches) side.scrollIntoView({ block: 'nearest' });
  };
  const close = () => {
    const [act, id] = ui.tab === 'discover' ? ['result', ui.found] : ['pick', ui.selected];
    Object.assign(ui, ui.tab === 'discover' ? { found: '', adding: '' } : { selected: '', confirm: '' });
    update(`[data-act="connectors-${act}"][data-id="${id}"]`);
  };
  const cancel = () => {
    const key = ui.confirm;
    ui.confirm = '';
    update(`[data-act="connectors-remove"][data-id="${key}:d"]`);
  };

  // The left menu, before media/dashboard.js opens the other section: messages go to the section that is open.
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-act="nav"]') && document.querySelector('.dash-body .cn') && !document.querySelector('.dash-body .pg')) leave();
  }, true);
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
        if (key === ui.selected) return close();
        pick(key, true);
        return showSide();
      case 'connectors-close':
        return close();
      case 'connectors-head':
      case 'connectors-group':
        if (filtering()) return;
        if (!ui.closed.delete(id)) ui.closed.add(id);
        return update(`[data-act="connectors-group"][data-id="${id}"]`);
      case 'connectors-source':
        ui.source = id;
        return update();
      case 'connectors-new':
        // Already on that tab: the search box lights up, so the button never seems to do nothing.
        if (ui.tab === 'discover') return view.nudge('[data-act="connectors-find"]');
        ui.tab = 'discover';
        ui.adding = '';
        return update('[data-act="connectors-find"]');
      case 'connectors-tab':
        if (id !== 'discover') leave();
        ui.tab = id;
        ui.adding = '';
        return update(id === 'discover' ? '[data-act="connectors-find"]' : '[data-act="connectors-tab"][data-id="mine"]');
      case 'connectors-quick':
        ui.find = id;
        return find();
      case 'connectors-all':
        ui.find = '';
        ui.found = '';
        ui.adding = '';
        return view.post({ type: 'connectors:find', all: true });
      case 'connectors-back':
        ui.find = '';
        clearFind();
        return update('[data-act="connectors-find"]');
      case 'connectors-search-go':
        return find();
      case 'connectors-result':
        if (ui.found === id) return close();
        sideToTop();
        ui.found = id;
        ui.adding = '';
        update(`[data-act="connectors-result"][data-id="${id}"]`);
        return showSide();
      case 'connectors-add':
        ui.found = id;
        ui.adding = id;
        return update('[data-act="connectors-add-no"]');
      case 'connectors-add-no':
        ui.adding = '';
        return update(`[data-act="connectors-result"][data-id="${id}"]`);
      case 'connectors-add-yes':
        ui.adding = '';
        view.post({ type: 'connectors:add', id });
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
          if (bar) bar.replaceChildren();
        }
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.dataset && e.target.dataset.act === 'connectors-find') {
      ui.find = e.target.value;
      // An emptied box goes back to the quick searches.
      if (!ui.find && view && view.data && view.data.found) {
        clearFind();
        update();
      }
    }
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
    if (document.querySelector('.dash-body .pg')) return; // The Plugins section shares these styles.
    const el = e.target;
    const act = el && el.dataset ? el.dataset.act : '';
    if (act === 'connectors-find' && e.key === 'Enter') return find();
    if (e.key === 'Escape' && ui.adding) {
      const id = ui.adding;
      ui.adding = '';
      return update(`[data-act="connectors-result"][data-id="${id}"]`);
    }
    if (e.key === 'Escape' && act !== 'connectors-search' && act !== 'connectors-find' && (ui.tab === 'discover' ? ui.found : ui.selected) && document.querySelector('.cn-details')) return close();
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
    // The arrow keys move along the list; open details follow, closed ones stay closed.
    if (ui.selected) return pick(next.dataset.id, true);
    next.focus();
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.connectors = { title: 'Connectors', render, actions, showsLoading: true, keeps: true };
})();
