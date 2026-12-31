// Plugins section of the dashboard, in two tabs. My plugins: search and filters, the picked account's plugins in groups
// that open and close, and the picked one's details. Discover plugins: a search of the plugins Claude Code can install.
// Data comes from src/plugins-section.js; buttons send { type: 'plugins:set', key, on } (on: the state that was shown),
// { type: 'plugins:update' | 'plugins:uninstall' | 'plugins:open', key }, { type: 'plugins:find', q | popular },
// { type: 'plugins:look' | 'plugins:github', id }, { type: 'plugins:install', id, place } or { type: 'plugins:more' |
// 'plugins:manage' | 'plugins:ready' }, never a path or an address. Uninstall and Install ask first. Laid out with the Skills and
// Connectors sections' styles (media/dashboard.css).
(function () {
  'use strict';
  const START = { confirm: '', q: '', source: 'all', state: 'all', selected: '', find: null, found: '', install: '' };
  const ui = { ...START, account: '', closed: new Set(['builtin']), tab: 'mine', place: 'account', closedNote: 0, dialog: false, opened: 0, alone: false, parts: new Set() };
  const ART = `<svg class="dc-art" viewBox="0 0 240 150" width="240" height="150" aria-hidden="true" focusable="false"><ellipse class="glow" cx="120" cy="78" rx="104" ry="64"/><g transform="rotate(-10 70 80)"><rect class="card back" x="34" y="42" width="66" height="74" rx="10"/></g><g transform="rotate(10 170 80)"><rect class="card back" x="140" y="42" width="66" height="74" rx="10"/></g><rect class="card" x="74" y="28" width="92" height="98" rx="13"/><rect class="chip on" x="87" y="41" width="30" height="30" rx="8"/><rect class="chip" x="123" y="41" width="30" height="30" rx="8"/><rect class="chip" x="87" y="77" width="30" height="30" rx="8"/><rect class="chip" x="123" y="77" width="30" height="30" rx="8"/><path class="spark" d="M102 48l2.2 5.8 5.8 2.2-5.8 2.2-2.2 5.8-2.2-5.8-5.8-2.2 5.8-2.2z"/><g class="pg-art"><path d="M135.500 49v4M140.500 49v4M133 53h10v3a5 5 0 0 1-10 0zM138 61v3"/><circle cx="102" cy="88.500" r="3.500"/><path d="M95.500 100a6.500 6.500 0 0 1 13 0"/><path d="M139.500 84l-6 9h5l-1.500 7 6-9h-5z"/></g><path class="line" d="M106 116h28"/><path class="star" d="M44 24l1.900 5.100 5.100 1.900-5.100 1.900-1.900 5.100-1.900-5.100-5.100-1.900 5.100-1.900zM198 22l1.500 4 4 1.500-4 1.500-1.500 4-1.500-4-4-1.500 4-1.500z"/><circle class="star" cx="28" cy="46" r="2"/><circle class="star" cx="214" cy="42" r="2"/></svg>`;
  const QUICK = [['Code review', 'Frontend design', 'Testing', 'Documentation', 'Security'], ['Git', 'Database', 'Deploy', 'TypeScript', 'Browser']];
  const BUSY = { install: 'Installing…', update: 'Updating…', enable: 'Turning on…', disable: 'Turning off…', uninstall: 'Uninstalling…' };
  const SOURCES = { claudeai: ['claude.ai', 'cloud'], added: ['Installed here', 'package'], company: ['Organization', 'organization'], builtin: ['Built in', 'terminal'] };
  const PARTS = [['skills', 'Skills', 'skill', 'sparkle'], ['agents', 'Agents', 'agent', 'account'], ['hooks', 'Hooks', 'hook', 'switch'], ['connectors', 'Connectors', 'connector', 'plug'], ['languages', 'Language support', 'language', 'book']];
  let view = null;

  const count = (n) => Number(n || 0).toLocaleString('en-US');
  const plural = (n, one) => `${count(n)} ${one}${n === 1 ? '' : 's'}`;
  const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : String(n)).replace('.0', '');
  const rowsOf = (d) => d.groups.flatMap((g) => g.rows);
  /** "14 skills, 1 agent and hooks" */
  function holds(p) {
    const l = p ? PARTS.filter(([k]) => p[k]).map(([k, , one]) => (p[k] === true ? `${one}s` : plural(p[k], one))) : [];
    return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] || '';
  }

  const info = (text, label, v) => `<span class="info" tabindex="0" role="img" aria-label="${v.esc(`${label}: ${text}`)}">${v.icon('info', 'xs')}<span class="tipbox">${v.esc(text)}</span></span>`;
  const mark = (r, v) => (r.img ? `<span class="sk-ico" aria-hidden="true"><img src="${v.esc(r.img)}" alt=""></span>` : `<span class="sk-ico letter" aria-hidden="true">${v.esc(r.title.charAt(0).toUpperCase() || '?')}</span>`);
  const state = (on) => `<span class="cn-state ${on ? 'cn-ok' : 'cn-off'}">${on ? 'On' : 'Off'}</span>`;
  const working = (r, v, inList) => `<button type="button" class="btn ghost${inList ? ' cn-btn' : ''}" disabled><span class="spin">${v.icon('spinner', 'xs')}</span>${BUSY[r.busy] || 'Working…'}</button>`;
  const callout = (v, text, tone) => `<p class="sk-callout${tone ? ` ${tone}` : ''}">${v.icon(tone ? 'alert' : 'info', 'xs')}<span>${v.esc(text)}</span></p>`;
  const closeButton = (v) => `<button type="button" class="icon-btn" data-act="plugins-close" aria-label="Close details">${v.icon('close', 'xs')}</button>`;
  function inside(p, v, names) {
    const l = p ? PARTS.filter(([k]) => p[k]) : [];
    if (!l.length) return '';
    const part = ([k, label, , ic]) => {
      const list = (names && names[k]) || [];
      const n = p[k] === true ? '' : `<span class="n">${count(p[k])}</span>`;
      const line = `${v.icon(ic, 'sm')}<span>${label}</span>${n}`;
      if (!list.length) return `<li data-key="${k}"><div class="pg-part">${line}</div></li>`;
      const open = ui.parts.has(k);
      return `<li data-key="${k}"><button type="button" class="pg-part" data-act="plugins-part" data-id="${k}" aria-expanded="${open}">${line}${v.icon('chevron-right', 'xs')}</button>${open ? `<ul class="pg-names">${list.map((x) => `<li>${v.esc(x)}</li>`).join('')}</ul>` : ''}</li>`;
    };
    return `<h3 class="pg-h">What's inside</h3><ul class="pg-in">${l.map(part).join('')}</ul>`;
  }

  // ---------- My plugins ----------
  const tabs = () => {
    const tab = (id, label) => `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="plugins-tab" data-id="${id}" aria-selected="${ui.tab === id}">${label}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Plugins views">${tab('mine', 'My plugins')}${tab('discover', 'Discover plugins')}</div>`;
  };
  function toolbar(d, v) {
    const { esc, icon } = v;
    const chip = (id, label) => `<button type="button" class="sk-chip${ui.source === id ? ' on' : ''}" data-act="plugins-source" data-id="${id}" aria-pressed="${ui.source === id}">${label}</button>`;
    return `
      <div class="sk-toolbar">
        <span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="plugins-search" placeholder="Search plugins" aria-label="Search plugins" value="${esc(ui.q)}" spellcheck="false"></span>
        <div class="sk-chips" role="group" aria-label="Source">${d.groups.length > 1 ? chip('all', 'All sources') + d.groups.map((g) => chip(g.id, SOURCES[g.id][0])).join('') : ''}</div>
        <div class="sk-filters"><select class="sk-select" data-act="plugins-state" aria-label="State">${[['all', 'On and off'], ['on', 'On'], ['off', 'Off']].map(([id, label]) => `<option value="${id}"${ui.state === id ? ' selected' : ''}>${label}</option>`).join('')}</select></div>
      </div>`;
  }
  function shown(d) {
    const q = ui.q.trim().toLowerCase();
    const fits = (r) => (ui.source === 'all' || r.group === ui.source) && (ui.state === 'all' || r.on === (ui.state === 'on')) && (!q || `${r.title} ${r.about}`.toLowerCase().includes(q));
    return d.groups.map((g) => ({ ...g, rows: g.rows.filter(fits) })).filter((g) => g.rows.length);
  }
  /** While searching or filtering every group is open: a match must never be hidden in a closed one. */
  const filtering = () => !!ui.q.trim() || ui.state !== 'all' || ui.source !== 'all';
  const isOpen = (id) => filtering() || !ui.closed.has(id);

  function row(r, v) {
    const { esc } = v;
    const on = r.key === ui.selected;
    const sub = [r.about || holds(r.parts), r.project ? `Only ${r.project}` : ''].filter(Boolean).join(' · ');
    return `
      <tr class="sk-row${on ? ' on' : ''}" data-key="${esc(r.key)}" aria-selected="${on}">
        <td class="sk-c-name">${mark(r, v)}<button type="button" class="sk-name" data-act="plugins-pick" data-id="${esc(r.key)}" aria-label="${esc(`${r.title}, ${r.on ? 'On' : 'Off'}`)}" aria-current="${on}">${esc(r.title)}</button>${sub ? `<span class="sk-desc">${esc(sub)}</span>` : ''}</td>
        <td class="cn-act">${r.busy ? working(r, v, true) : state(r.on)}</td>
      </tr>`;
  }
  function list(d, groups, v) {
    const { esc, icon } = v;
    const all = rowsOf(d);
    const own = all.filter((r) => r.group !== 'builtin');
    const n = groups.reduce((sum, g) => sum + g.rows.length, 0);
    const off = own.filter((r) => !r.on).length;
    const sum = [own.length ? plural(own.length, 'plugin') : '', off ? `${off} off` : '', all.length > own.length ? `${all.length - own.length} built in` : ''].filter(Boolean).join(' · ');
    const head = `<div class="sk-count" role="status">${n === all.length ? sum : `${n} of ${plural(all.length, 'plugin')}`}${d.checking || v.loading ? ` · <span class="spin">${icon('spinner', 'xs')}</span>Checking…` : ''}</div>`;
    const foot = d.failed && !d.checking ? `<div class="cn-foot"><p>Claude Code couldn't list its built-in plugins. Select Refresh to try again.</p></div>` : '';
    if (!n && !filtering()) return `${head}${foot}`;
    if (!n) return `${head}<div class="sk-none"><p>No plugins match.</p><button type="button" class="link" data-act="plugins-clear">Clear search and filters</button></div>${foot}`;
    const group = (g) => {
      const open = isOpen(g.id);
      return `
        <tbody>
          <tr><th class="sk-group-head" scope="rowgroup" colspan="2"><div class="cn-group${filtering() ? '' : ' can'}" data-act="plugins-head" data-id="${g.id}"><button type="button" class="sk-group-btn" data-act="plugins-group" data-id="${g.id}" aria-expanded="${open}"${filtering() ? ' aria-disabled="true"' : ''}><span>${icon('chevron-right', 'xs')}</span><span class="sk-ico" aria-hidden="true">${icon(SOURCES[g.id][1], '')}</span>${esc(g.title)}<span class="cn-n">${g.rows.length}</span></button>${info(g.tip, g.title, v)}${g.id === 'claudeai' ? `<button type="button" class="link cn-manage" data-act="plugins-manage" data-id="group">Manage on claude.ai${icon('open-external', 'xs')}</button>` : ''}</div></th></tr>
          ${open ? g.rows.map((r) => row(r, v)).join('') : ''}
        </tbody>`;
    };
    return `${head}
      <div class="sk-table-wrap" data-scroll="plugins-list">
        <table class="sk-table cn-table"><thead><tr><th scope="col">Plugin</th><th scope="col">State</th></tr></thead>${groups.map(group).join('')}</table>
        ${foot}
      </div>`;
  }

  function details(r, v) {
    const { esc, icon } = v;
    const where = r.project || v.account.label;
    const has = holds(r.parts);
    const why =
      r.group === 'claudeai' ? "You added it on claude.ai, so that's where you turn it off or remove it."
      : r.group === 'company' ? 'Your organization set it up, so only it can change it.'
      : r.byProject ? `The settings of the project that is open turn it ${r.on ? 'on' : 'off'}, so it can't be changed for the account here.`
      : r.locked ? 'This one protects you. To change it, use /plugin in Claude Code.'
      : r.on ? '' : "It's turned off, so Claude doesn't use anything in it.";
    const facts = [
      ['Source', r.group === 'claudeai' ? 'claude.ai' : r.group === 'builtin' ? 'Claude Code' : r.group === 'company' ? 'Your organization' : 'Installed here'],
      ['Used in', r.project ? `Only ${r.project}` : 'Every project'],
      ['Version', r.version],
      ['Room it takes', r.on && r.tokens != null ? (r.tokens ? `About ${plural(r.tokens, 'token')} in every chat` : 'Almost none until Claude uses it') : ''],
    ].filter(([, x]) => x);
    const b = (act, label, ic, more = '') => `<button type="button" class="btn ${more || 'ghost'}" data-act="plugins-${act}" data-id="${esc(r.key)}" aria-label="${esc(`${label} ${r.title}`)}">${ic ? icon(ic, 'xs') : ''}${label}</button>`;
    let end;
    if (r.busy) end = `<div class="btns">${working(r, v)}</div>`;
    else {
      const l = [
        r.canSet ? b('set', r.on ? 'Turn off' : 'Turn on', '', r.on ? '' : 'pg-on') : '',
        r.canChange ? b('update', 'Update', 'refresh') : '',
        r.canChange ? b('uninstall', 'Uninstall', 'trash', 'ghost sk-delete') : '',
        r.group === 'claudeai' ? `<button type="button" class="btn ghost" data-act="plugins-manage" data-id="details">${icon('open-external', 'xs')}Manage on claude.ai</button>` : '',
      ].join('');
      end = l && `<div class="btns">${l}</div>`;
      if (ui.confirm === r.key && r.canChange) end += `
      <dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="uninstall" aria-labelledby="pg-confirm-t" aria-describedby="pg-confirm-d">
        <h2 id="pg-confirm-t">Uninstall ${esc(r.title)} from ${esc(where)}?</h2>
        <p id="pg-confirm-d" class="muted">${has ? `Its ${esc(has)} go with it. ` : ''}${r.project ? "It is also taken out of the project's settings." : 'Your other accounts keep theirs.'} Its saved data is kept.</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="plugins-uninstall-no" data-id="${esc(r.key)}" data-cancel>Cancel</button>${r.on && r.canSet ? `<button type="button" class="btn ghost" data-act="plugins-set" data-id="${esc(r.key)}">Turn off instead</button>` : ''}<button type="button" class="btn remove" data-act="plugins-uninstall-yes" data-id="${esc(r.key)}">Uninstall</button></div>
      </dialog>`;
    }
    return `
      <div class="sk-details cn-details">
        <div class="cn-head"><h2>${esc(r.title)}</h2>${state(r.on)}${closeButton(v)}</div>
        ${r.full ? `<p class="sk-full">${esc(r.full)}</p>` : ''}
        ${inside(r.parts, v, r.names)}
        <dl class="sk-dl">${facts.map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>
        ${why ? callout(v, why) : ''}
        ${end}
      </div>`;
  }

  // ---------- Discover plugins ----------
  /** The button of a result, or its state once the account has it. */
  function resultButton(r, v, inList) {
    if (r.busy) return working(r, v, inList);
    if (r.mine) return state(r.mine.on);
    return `<button type="button" class="btn${inList ? ' ghost cn-btn' : ''}" data-act="plugins-install" data-id="${v.esc(r.id)}" aria-label="${v.esc(`Install ${r.title}`)}">${v.icon('add', 'xs')}Install</button>`;
  }
  const lookOf = (d, r) => (d.found && d.found.look && d.found.look.id === r.id ? d.found.look : null);
  const warnings = (h) => (h ? [h.hooks && 'Has hooks: commands that run by themselves while you use Claude Code.', h.connectors && 'Adds connectors: programs or services Claude can use.'].filter(Boolean) : []);

  function resultDetails(r, d, v) {
    const { esc, icon } = v;
    const look = lookOf(d, r);
    const h = look && look.holds;
    const has = inside(h, v);
    const wait = look && look.state === 'loading' ? `<p class="dc-wait"><span class="spin">${icon('spinner', 'xs')}</span>Reading what's inside from GitHub…</p>` : '';
    const unsure = has || wait || r.mine ? '' : callout(v, r.github ? "Account Hub couldn't tell what's inside. Open it on GitHub to look before you install it." : "It isn't on GitHub, so its contents can't be shown before you install it.");
    return `
      <div class="sk-details cn-details">
        <div class="cn-head"><h2>${esc(r.title)}</h2>${r.mine ? state(r.mine.on) : ''}${closeButton(v)}</div>
        <p class="sk-full${r.about ? '' : ' faint'}">${esc(r.about || 'No description.')}</p>
        ${has}${wait}
        <dl class="sk-dl"><dt>Made by</dt><dd>${esc(r.maker)}</dd><dt>From</dt><dd>${esc(r.from)}</dd>${r.installs == null ? '' : `<dt>Installs</dt><dd>${count(r.installs)}</dd>`}</dl>
        ${r.mine ? '' : warnings(h).map((t) => callout(v, t, 'warn')).join('')}${unsure}
        <div class="btns">${r.mine && !r.busy ? `<button type="button" class="btn ghost" data-act="plugins-goto" data-id="${esc(r.mine.key)}">Show in My plugins</button>` : resultButton(r, v)}${r.github ? `<button type="button" class="btn ghost" data-act="plugins-github" data-id="${esc(r.id)}">${icon('open-external', 'xs')}Open on GitHub</button>` : ''}</div>
      </div>`;
  }

  function dialog(r, d, v) {
    const { esc, icon } = v;
    const look = lookOf(d, r);
    const h = look && look.holds;
    const place = (id, title, where, off) => `
      <label class="sk-place${ui.place === id ? ' on' : ''}${off ? ' off' : ''}">
        <input type="radio" name="pg-place" data-act="plugins-place" data-id="${id}" value="${id}"${ui.place === id ? ' checked' : ''}${off ? ' disabled' : ''}>
        <span><span class="sk-place-h"><b>${title}</b></span><span class="sk-place-where">${esc(where)}</span></span>
      </label>`;
    const p = d.project;
    return `
      <dialog class="sk-dialog" data-own="plugins" aria-labelledby="pg-title"${ui.dialog ? ' open' : ''}>
        <h2 id="pg-title">Install ${esc(r.title)}</h2>
        ${holds(h) ? `<p class="muted">Adds ${esc(holds(h))}.</p>` : ''}
        <div class="sk-places" role="radiogroup" aria-label="Where to install">
          ${place('account', 'Account', `${v.account.label} only`, false)}
          ${place('project', 'Project', !p ? 'Open a folder first' : p.trusted ? `${p.label} only` : 'Trust this project in VS Code first', !p || !p.trusted)}
        </div>
        ${look && look.state === 'loading' ? `<p class="dc-wait"><span class="spin">${icon('spinner', 'xs')}</span>Reading what's inside from GitHub…</p>` : ''}
        ${warnings(h).map((t) => callout(v, t, 'warn')).join('')}
        ${callout(v, `Made by ${r.maker}. Claude Code installs it, the same as /plugin.`)}
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="plugins-install-no" data-id="${esc(r.id)}">Cancel</button><button type="button" class="btn" data-act="plugins-install-yes" data-id="${esc(r.id)}">Install</button></div>
      </dialog>`;
  }

  const nothing = (f) => !!f && f.state === 'done' && !f.rows.length;
  function discover(d, v, messages) {
    const { esc, icon } = v;
    // A new page starts with the last search's word, unless that search found nothing. After that the box is the person's.
    if (ui.find === null) {
      ui.find = d.found ? d.found.q : '';
      if (nothing(d.found)) clearFind();
    }
    const f = d.found;
    const bar = `<div class="dc-search" role="search"><span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="plugins-find" placeholder="Search for a plugin, such as code review" aria-label="Search for plugins" value="${esc(ui.find)}" maxlength="100" spellcheck="false"></span><button type="button" class="btn" data-act="plugins-search-go">Search</button></div>
      <p class="cn-where">Searches the plugins Claude Code can install. A plugin can run programs on your computer, so check who made it before you install it.</p>`;
    let body;
    if (!f) body = `<div class="dc-start">${ART}<p><b>Find a plugin for Claude</b></p><p>A plugin adds skills, connectors, agents and hooks in one go. Search by what you need, or start with one of these.</p><div class="dc-quick" role="group" aria-label="Quick searches">${QUICK.map((l, i) => `<div class="dc-quick-row">${i ? '' : `<button type="button" class="sk-chip" data-act="plugins-popular">${icon('star-outline', 'xs')}Most installed</button>`}${l.map((q) => `<button type="button" class="sk-chip" data-act="plugins-quick" data-id="${esc(q)}">${esc(q)}</button>`).join('')}</div>`).join('')}</div></div>`;
    else if (f.state === 'loading') body = `<div class="sk-none" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Searching… The first time can take a few seconds.</p></div>`;
    else if (f.state === 'error') body = `<div class="sk-none"><p class="err-text">${esc(f.error)}</p><button type="button" class="btn ghost" data-act="${f.popular ? 'plugins-popular' : 'plugins-again'}">Try again</button></div>`;
    else if (!f.rows.length) body = `<div class="sk-none"><p>No plugins for “${esc(f.q)}”.</p><button type="button" class="link" data-act="plugins-back">Back to quick searches</button></div>`;
    else {
      const r = f.rows.find((x) => x.id === ui.found);
      const n = f.rows.length;
      const result = (x) => `
        <tr class="sk-row${x === r ? ' on' : ''}" data-key="${esc(x.id)}" aria-selected="${x === r}">
          <td class="sk-c-name">${mark(x, v)}<button type="button" class="sk-name" data-act="plugins-result" data-id="${esc(x.id)}" aria-current="${x === r}">${esc(x.title)}</button><span class="cn-maker">${esc(x.maker)}</span>${x.about ? `<span class="sk-desc">${esc(x.about)}</span>` : ''}</td>
          <td class="cn-act">${x.installs == null ? '' : `<span class="pg-num" aria-label="${count(x.installs)} installs">${short(x.installs)}</span>`}${resultButton(x, v, true)}</td>
        </tr>`;
      const head = f.popular ? `The ${n} most installed that you don't have yet` : `${n < f.total ? `${n} of ${count(f.total)}` : count(n)} ${f.total === 1 ? 'result' : 'results'} for “${esc(f.q)}”`;
      body = `
        <div class="sk-split dc-split${r ? '' : ' no-details'}">
          <div class="sk-list"><div class="sk-count" role="status">${head} · <button type="button" class="link" data-act="plugins-back">Back to quick searches</button></div>
            <div class="dc-wrap" data-scroll="plugins-found"><table class="sk-table cn-table"><thead><tr><th scope="col">Plugin</th><th scope="col">Installs</th></tr></thead><tbody>${f.rows.map(result).join('')}</tbody></table>${n < f.total && n < 300 ? `<div class="cn-foot"><button type="button" class="btn ghost" data-act="plugins-more">Show more</button></div>` : ''}</div></div>
          <div class="sk-side" data-scroll="plugins-found-side">${r ? resultDetails(r, d, v) : ''}</div>
        </div>`;
    }
    const asked = f && f.rows.find((x) => x.id === ui.install && !x.mine && !x.busy);
    if (!asked) ui.install = '';
    return `<div class="sk sk-on-discover cn pg">${tabs()}<div class="dc">${bar}${messages}${body}</div>${asked ? dialog(asked, d, v) : ''}</div>`;
  }

  /** Back to the quick searches: the search is forgotten here and in the host. A word typed since then stays in the box. */
  function clearFind() {
    const f = view.data.found;
    if (f && ui.find.trim() === f.q) ui.find = '';
    Object.assign(ui, { found: '', install: '' });
    view.data.found = null;
    view.post({ type: 'plugins:find', q: '' });
  }
  const leave = () => {
    if (view && view.data && ui.tab === 'discover' && ui.find !== null && nothing(view.data.found)) clearFind();
  };
  function find() {
    const q = (ui.find || '').trim();
    if (q.length < 2) return;
    Object.assign(ui, { found: '', install: '' });
    view.post({ type: 'plugins:find', q });
  }

  // ---------- the page ----------
  function note(n, v) {
    const bar = (inner) => `<div class="sk-note-bar" role="status" aria-live="polite">${inner}</div>`;
    if (!n || n.id === ui.closedNote) return bar('');
    return bar(`<p class="sk-change sk-change-${v.esc(n.tone)}">${v.icon(n.tone === 'error' ? 'alert' : 'check', 'xs')}<span>${v.esc(n.text)}</span>
      <button type="button" class="icon-btn" data-act="plugins-note-close" aria-label="Close note">${v.icon('close', 'xs')}</button></p>`);
  }

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (ui.account !== v.account.id) Object.assign(ui, START, { account: v.account.id, closed: new Set(['builtin']), alone: false });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading plugins…</p></div>`;
    const d = v.data;
    const messages = `${note(d.note, v)}${d.unread ? `<div class="cn-says">${callout(v, "Some of this account's plugin files couldn't be read, so the list may not be complete. Use /plugin in Claude Code to see everything.")}</div>` : ''}`;
    const s = d.sync;
    const sync = !s || s.at || (s.tried && !s.busy) ? '' : s.busy ? `<p class="dc-wait" role="status"><span class="spin">${icon('spinner', 'xs')}</span>Downloading your claude.ai plugins…</p>` : `<p class="dc-wait">Your claude.ai plugins aren't on this computer yet. <button type="button" class="link" data-act="plugins-sync">Get them now</button></p>`;
    // Another section asked to show one: once, then the page is the person's.
    const open = d.found && d.found.open;
    if (open && open.n !== ui.opened) Object.assign(ui, { opened: open.n, tab: 'discover', find: d.found.q, found: open.id });
    if (ui.tab === 'discover') return discover(d, v, messages);
    // Nothing to show before Claude Code has answered: still loading, not empty.
    if (!d.groups.length && d.checking) return `<div class="sk cn pg">${tabs()}<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading plugins…</p></div></div>`;
    // A filter whose last plugin is gone would leave an empty list behind.
    if (ui.source !== 'all' && !d.groups.some((g) => g.id === ui.source)) ui.source = 'all';
    // The built-in group starts closed, but open when it is all there is.
    if (!ui.alone && d.groups.length === 1 && d.groups[0].id === 'builtin') {
      ui.alone = true;
      ui.closed.delete('builtin');
    }
    const groups = shown(d);
    const r = groups.filter((g) => isOpen(g.id)).flatMap((g) => g.rows).find((x) => x.key === ui.selected);
    if (!r) Object.assign(ui, { selected: '', confirm: '' });
    return `
      <div class="sk sk-on-all cn pg" data-scroll="plugins-page">
        ${tabs()}
        ${toolbar(d, v)}
        ${messages}${sync}
        <div class="sk-split${r ? '' : ' no-details'}">
          <div class="sk-list">${list(d, groups, v)}</div>
          <div class="sk-side" data-scroll="plugins-side">${r ? details(r, v) : ''}</div>
        </div>
      </div>`;
  }

  const actions = (v) => (v.error || !v.account ? '' : `<button type="button" class="btn line" data-act="plugins-new"${v.data ? '' : ' disabled'}>${v.icon('search', 'xs')}Discover plugins</button>`);

  /** Opens the install pop-up as a modal, after every draw. It keeps `open` while it shows, so a redraw leaves it alone. */
  function mounted(root) {
    const el = root && root.querySelector && root.querySelector('.sk-dialog[data-own="plugins"]');
    if (!el) {
      ui.dialog = false;
      return;
    }
    if (el.open && el.matches(':modal')) return;
    el.removeAttribute('open');
    el.showModal();
    ui.dialog = true;
    el.addEventListener('cancel', (e) => {
      e.preventDefault(); // Escape
      closeInstall();
    });
    el.addEventListener('mousedown', (e) => {
      const b = el.getBoundingClientRect();
      if (e.target === el && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) closeInstall();
    });
  }
  /** Draws the section again, changing only what differs, so the search box keeps focus while typing. */
  function update(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view || !view.data) return;
    view.sync(body, render(view));
    mounted(body);
    const el = focusSel && body.querySelector(focusSel);
    if (!el) return;
    if (el !== document.activeElement) el.focus({ preventScroll: true });
    if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
  const at = (act, id) => `[data-act="plugins-${act}"][data-id="${id}"]`;
  function closeInstall() {
    const id = ui.install;
    ui.install = '';
    ui.dialog = false;
    update(at('result', id));
  }
  const sideToTop = () => {
    const side = document.querySelector('.dash-body .sk-side');
    if (side) side.scrollTop = 0;
  };
  /** In a narrow window the details are under the list, so a click brings them into view. */
  const showSide = () => {
    const side = document.querySelector('.dash-body .sk-side');
    if (side && window.matchMedia('(max-width: 900px)').matches) side.scrollIntoView({ block: 'nearest' });
  };
  function pick(key) {
    if (key !== ui.selected) {
      ui.confirm = '';
      ui.parts.clear();
      sideToTop();
      view.post({ type: 'plugins:open', key });
    }
    ui.selected = key;
    update(at('pick', key));
  }
  function openResult(id) {
    if (ui.found !== id) {
      sideToTop();
      view.post({ type: 'plugins:look', id });
    }
    ui.found = id;
  }
  function close() {
    const [act, id] = ui.tab === 'discover' ? ['result', ui.found] : ['pick', ui.selected];
    Object.assign(ui, ui.tab === 'discover' ? { found: '' } : { selected: '', confirm: '' });
    update(at(act, id));
  }
  const cancel = () => {
    const key = ui.confirm;
    ui.confirm = '';
    update(at('uninstall', key));
  };
  const here = () => !!document.querySelector('.dash-body .pg');

  // The left menu, before media/dashboard.js opens the other section: messages go to the section that is open.
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-act="nav"]') && here()) leave();
  }, true);
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-act^="plugins-"]');
    if (!el || !view) return;
    const id = el.dataset.id || '';
    switch (el.dataset.act) {
      case 'plugins-sync':
        return view.post({ type: 'plugins:sync' });
      case 'plugins-manage':
        return view.post({ type: 'plugins:manage' });
      case 'plugins-set': {
        const r = view.data && rowsOf(view.data).find((x) => x.key === id);
        if (!r) return;
        ui.confirm = '';
        return view.post({ type: 'plugins:set', key: id, on: !r.on });
      }
      case 'plugins-update':
        return view.post({ type: 'plugins:update', key: id });
      case 'plugins-uninstall':
        ui.confirm = id;
        return update(at('uninstall-no', id));
      case 'plugins-uninstall-no':
        return cancel();
      case 'plugins-uninstall-yes':
        ui.confirm = '';
        return view.post({ type: 'plugins:uninstall', key: id });
      case 'plugins-pick':
        if (id === ui.selected) return close();
        pick(id);
        return showSide();
      case 'plugins-close':
        return close();
      case 'plugins-head':
      case 'plugins-group':
        if (filtering()) return;
        if (!ui.closed.delete(id)) ui.closed.add(id);
        return update(at('group', id));
      case 'plugins-part':
        if (!ui.parts.delete(id)) ui.parts.add(id);
        return update(at('part', id));
      case 'plugins-source':
        ui.source = id;
        return update();
      case 'plugins-new':
        // Already on that tab: the search box lights up, so the button never seems to do nothing.
        if (ui.tab === 'discover') return view.nudge('[data-act="plugins-find"]');
        ui.tab = 'discover';
        view.post({ type: 'plugins:ready' });
        return update('[data-act="plugins-find"]');
      case 'plugins-tab':
        if (id !== 'discover') leave();
        ui.tab = id;
        if (id === 'discover') view.post({ type: 'plugins:ready' });
        return update(id === 'discover' ? '[data-act="plugins-find"]' : at('tab', 'mine'));
      case 'plugins-goto':
        Object.assign(ui, { tab: 'mine', q: '', source: 'all', state: 'all', selected: '' });
        ui.closed.delete('added');
        pick(id);
        return showSide();
      case 'plugins-quick':
        ui.find = id;
        return find();
      case 'plugins-popular':
        Object.assign(ui, { find: '', found: '', install: '' });
        return view.post({ type: 'plugins:find', popular: true });
      case 'plugins-back':
        ui.find = '';
        clearFind();
        return update('[data-act="plugins-find"]');
      case 'plugins-again':
      case 'plugins-search-go':
        return find();
      case 'plugins-more':
        return view.post({ type: 'plugins:more' });
      case 'plugins-result':
        if (ui.found === id) return close();
        openResult(id);
        update(at('result', id));
        return showSide();
      case 'plugins-github':
        return view.post({ type: 'plugins:github', id });
      case 'plugins-install':
        // What it holds is read meanwhile, for the pop-up.
        openResult(id);
        ui.install = id;
        ui.place = 'account';
        return update();
      case 'plugins-install-no':
        return closeInstall();
      case 'plugins-install-yes':
        view.post({ type: 'plugins:install', id, place: ui.place });
        return closeInstall();
      case 'plugins-clear': {
        Object.assign(ui, { q: '', source: 'all', state: 'all' });
        return update('[data-act="plugins-search"]');
      }
      case 'plugins-note-close':
        ui.closedNote = view.data && view.data.note ? view.data.note.id : 0;
        view.post({ type: 'plugins:note-close' });
        return update();
    }
  });
  document.addEventListener('input', (e) => {
    const act = e.target.dataset ? e.target.dataset.act : '';
    if (act === 'plugins-find') {
      ui.find = e.target.value;
      // An emptied box goes back to the quick searches.
      if (!ui.find && view && view.data && view.data.found) {
        clearFind();
        update();
      }
    }
    if (act !== 'plugins-search') return;
    ui.q = e.target.value;
    update();
  });
  document.addEventListener('change', (e) => {
    const act = e.target.dataset ? e.target.dataset.act : '';
    if (act === 'plugins-place') ui.place = e.target.dataset.id;
    else if (act === 'plugins-state') ui.state = e.target.value;
    else return;
    update();
  });
  document.addEventListener('keydown', (e) => {
    if (!here() || ui.install) return;
    const el = e.target;
    const act = el && el.dataset ? el.dataset.act : '';
    if (act === 'plugins-find' && e.key === 'Enter') return find();
    if (e.key === 'Escape') {
      if (act === 'plugins-search' && ui.q) {
        ui.q = '';
        e.preventDefault();
        return update();
      }
      if (act !== 'plugins-search' && act !== 'plugins-find' && (ui.tab === 'discover' ? ui.found : ui.selected)) return close();
      return;
    }
    if (act !== 'plugins-search' && act !== 'plugins-pick') return;
    const all = [...document.querySelectorAll('.pg [data-act="plugins-pick"]')];
    const i = all.indexOf(el);
    const next = e.key === 'ArrowDown' ? all[i + 1] : act === 'plugins-search' ? null : e.key === 'ArrowUp' ? all[i - 1] : e.key === 'Home' ? all[0] : e.key === 'End' ? all[all.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    // The arrow keys move along the list; open details follow, closed ones stay closed.
    if (ui.selected) return pick(next.dataset.id);
    next.focus();
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.plugins = { title: 'Plugins', render, actions, mounted, showsLoading: true, keeps: true };
})();
