// Skills section of the dashboard: summary numbers, search, filters, sort, the skills table and the details panel.
// Data comes from src/skills-section.js (each row's `usage`, once the session files are read); buttons send { type: 'skills:open' | 'skills:reveal' | 'skills:copy', key }
// or { type: 'skills:docs' } and never a path. Search, filters, sort and the selected skill live here, so typing
// redraws only the table and the details panel.
(function () {
  'use strict';
  const SOURCE = {
    personal: ['Personal', "In this account's own skills folder. Other accounts don't have it."],
    project: ['Project', "In this project's .claude folder, so everyone who opens the project has it."],
    plugin: ['Plugin', 'Comes with an installed plugin. Change it in Claude Code with /plugin.'],
    enterprise: ['Company', 'Set up by your organization.'],
    claudeai: ['claude.ai', 'Synced from your claude.ai account.'],
    command: ['Command', 'An older slash command file (.claude/commands). It works like a skill.'],
  };
  const STATE = {
    on: ['On', 'Claude sees its name and description and can start it. You can type its /name.'],
    'name-only': ['Name only', "Claude sees only its name in the skill list, not its description. You can type its /name."],
    'user-only': ['You only', "Only you can start it, by typing its /name. Claude doesn't see it."],
    off: ['Off', 'Neither you nor Claude can start it.'],
    hidden: ['Hidden', 'Another skill with the same name is used instead.'],
  };
  const RUNS = { both: 'You and Claude', you: 'You', claude: 'Claude', none: 'No one' };
  const SORTS = { name: 'Name', source: 'Source', used: 'Most used', last: 'Last used' };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const SOURCE_ORDER = ['enterprise', 'personal', 'project', 'claudeai', 'plugin'];

  /** What the person has picked; kept while the tab is open. */
  const ui = { q: '', source: 'all', state: 'all', unused: false, sort: 'name', selected: '', copied: '' };
  /** The last view the frame gave render(). */
  let view = null;
  let copiedTimer = 0;

  const sourceKey = (s) => (s.kind === 'command' && s.source !== 'plugin' ? 'command' : s.source);

  function visible(data) {
    const q = ui.q.trim().toLowerCase();
    const list = data.skills.filter((s) => {
      if (ui.source !== 'all' && (ui.source === 'command' ? s.kind !== 'command' : s.source !== ui.source)) return false;
      if (ui.state !== 'all' && s.state !== ui.state) return false;
      if (ui.unused && !(s.usage && !s.usage.uses)) return false;
      if (q && !`/${s.name}\n${s.description}\n${s.whenToUse}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    const uses = (s) => (s.usage ? s.usage.uses : -1);
    const last = (s) => (s.usage ? s.usage.last : -1);
    if (ui.sort === 'source') list.sort((a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || byName(a, b));
    else if (ui.sort === 'used') list.sort((a, b) => uses(b) - uses(a) || last(b) - last(a) || byName(a, b));
    else if (ui.sort === 'last') list.sort((a, b) => last(b) - last(a) || uses(b) - uses(a) || byName(a, b));
    else list.sort(byName);
    return list;
  }

  // ---------- pieces ----------

  const badge = (s, esc) => {
    const [label, tip] = SOURCE[sourceKey(s)] || [s.source, ''];
    return `<span class="sk-src sk-src-${esc(sourceKey(s))}" data-tip="${esc(tip)}" data-tip-wide>${esc(label)}</span>`;
  };
  const statePill = (s, esc) => {
    const [label, tip] = STATE[s.state] || [s.state, ''];
    return `<span class="sk-state sk-state-${esc(s.state)}" data-tip="${esc(tip)}" data-tip-wide>${esc(label)}</span>`;
  };
  const info = (text, esc, icon) =>
    `<span class="info" tabindex="0" aria-label="${esc(text)}">${icon('info', 'xs')}<span class="tipbox" role="tooltip">${esc(text)}</span></span>`;
  const count = (n) => Number(n || 0).toLocaleString('en-US');
  /** "5:29 pm": always am/pm. */
  const clock = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };
  const dayStart = (t) => {
    const d = new Date(t);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  /** "Dec 12", with the year when it isn't this year. */
  const date = (t, now) => {
    const d = new Date(t);
    return `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== new Date(now).getFullYear() ? `, ${d.getFullYear()}` : ''}`;
  };
  /** When a skill last ran, short: "5 min ago", "2 hours ago", "Today", "Yesterday", "3 days ago", "Dec 12". */
  function ago(t, now = Date.now()) {
    const mins = Math.max(0, Math.floor((now - t) / 60000));
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins} min ago`;
    const days = Math.round((dayStart(now) - dayStart(t)) / 86400000);
    if (days <= 0) return mins < 6 * 60 ? `${Math.floor(mins / 60)} hour${mins < 120 ? '' : 's'} ago` : 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    return date(t, now);
  }
  const WHO = { you: 'you', claude: 'Claude' };
  /** Who started it, for a tooltip: "You 4 · Claude 38". */
  const split = (u) => `You ${count(u.you)} · Claude ${count(u.claude)}`;
  const chars = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

  function summary(d, esc, icon) {
    const s = d.summary;
    const bySource = SOURCE_ORDER.filter((k) => s.bySource[k])
      .map((k) => `${esc(SOURCE[k][0])} ${count(s.bySource[k])}`)
      .join(' · ');
    const tile = (label, value, tip, extra = '') => `
      <div class="sk-tile">
        <div class="sk-tile-label">${esc(label)}${tip ? info(tip, esc, icon) : ''}</div>
        <div class="sk-tile-value">${value}${extra}</div>
      </div>`;
    return `
      <section class="sk-summary" aria-label="Summary">
        ${tile('Listed to Claude', `<b>${count(s.listed)}</b>`, 'Skills Claude can start by itself. It reads their names, and their descriptions unless they are name only, at the start of each session.', `<span class="sk-of">of ${count(s.total)}</span>`)}
        ${tile('Turned off or name only', `<b>${count(s.limited)}</b>`, 'Skills that are off, or that Claude sees only by name.')}
        ${unusedTile(d, esc, icon, tile, bySource)}
        ${tile('Skill list size', `<b>${esc(chars(s.listingChars))}</b>`, 'About how many characters of skill names and descriptions Claude reads at the start of each session. Each description counts up to 1,536 characters.', '<span class="sk-of">characters</span>')}
      </section>`;
  }

  /** "Not used in N days": a button that shows only those skills. Without session files to read, where they come from. */
  function unusedTile(d, esc, icon, tile, bySource) {
    if (!d.usage || !d.usage.available) return tile('Where they come from', `<span class="sk-tile-text">${bySource || 'None yet'}</span>`, '');
    const days = d.usage.days;
    const tip = `Skills that didn't run in the last ${days} days in this account's Claude Code sessions, started by you or by Claude. Select to show only them.`;
    if (!d.usage.ready) return tile(`Not used in ${days} days`, '<span class="sk-tile-text faint">Reading sessions…</span>', tip);
    return `
      <button type="button" class="sk-tile sk-tile-btn${ui.unused ? ' on' : ''}" data-act="skills-unused" aria-pressed="${ui.unused}">
        <span class="sk-tile-label">Not used in ${days} days${info(tip, esc, icon)}</span>
        <span class="sk-tile-value"><b>${count(d.summary.unused)}</b>${ui.unused ? '<span class="sk-of">shown</span>' : ''}</span>
      </button>`;
  }

  /** The Used cell: uses in the window and when it last ran; who started it in the tooltip. */
  function usedCell(s, d, esc) {
    if (!d.usage || !d.usage.available) return '';
    if (!d.usage.ready) return '<td class="sk-used"><span class="faint">…</span></td>';
    const u = s.usage;
    if (!u) return `<td class="sk-used"><span class="faint" data-tip="${esc(`Runs of /${s.name} count for the copy that is used.`)}" data-tip-wide>—</span></td>`;
    const when = u.last ? ago(u.last) : 'Never';
    const tip = u.last ? `${split(u)} in the last ${d.usage.days} days. Last run ${date(u.last, Date.now())} at ${clock(u.last)}, by ${WHO[u.lastBy] || 'you'}.` : 'No runs found in the saved sessions of this account.';
    return `<td class="sk-used"><span class="sk-used-n${u.uses ? '' : ' faint'}" data-tip="${esc(tip)}" data-tip-wide>${u.uses ? count(u.uses) : 'None'}</span><span class="sk-used-when">${esc(when)}</span></td>`;
  }

  function toolbar(d, esc) {
    const chip = (id, label) =>
      `<button type="button" class="sk-chip${ui.source === id ? ' on' : ''}" data-act="skills-source" data-id="${esc(id)}" aria-pressed="${ui.source === id}">${esc(label)}</button>`;
    const chips = [chip('all', 'All sources'), ...d.sources.map((k) => chip(k, SOURCE[k][0])), d.hasCommands ? chip('command', 'Commands') : ''].join('');
    const states = ['all', 'on', 'name-only', 'user-only', 'off', ...(d.summary.hidden ? ['hidden'] : [])];
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    return `
      <div class="sk-toolbar">
        <input type="search" class="sk-search" data-act="skills-search" placeholder="Search skills" aria-label="Search skills by name or description" value="${esc(ui.q)}" spellcheck="false">
        <div class="sk-chips" role="group" aria-label="Source">${chips}</div>
        <span class="dash-spacer"></span>
        <select class="sk-select" data-act="skills-state" aria-label="State">${states.map((v) => opt(v, v === 'all' ? 'All states' : STATE[v][0], ui.state)).join('')}</select>
        <select class="sk-select" data-act="skills-sort" aria-label="Sort by">${Object.entries(SORTS).map(([v, l]) => opt(v, `Sort: ${l}`, ui.sort)).join('')}</select>
      </div>`;
  }

  function rows(list, d, esc, icon) {
    if (!list.length) {
      return `<div class="sk-none"><p>${ui.unused ? `Every skill shown here ran in the last ${d.usage.days} days.` : 'No skills match.'}</p><button type="button" class="link" data-act="skills-clear">Clear search and filters</button></div>`;
    }
    const body = list
      .map((s) => {
        const sel = s.key === ui.selected;
        const label = `/${s.name}, ${(SOURCE[sourceKey(s)] || [s.source])[0]}, runs it: ${RUNS[s.invokedBy] || ''}, ${(STATE[s.state] || [s.state])[0]}`;
        const note = s.hiddenBy
          ? `<span class="sk-note">${icon('info', 'xs')}Hidden by the ${esc((SOURCE[s.hiddenBy.kind === 'command' ? 'command' : s.hiddenBy.source] || [s.hiddenBy.source])[0].toLowerCase())} copy</span>`
          : '';
        return `
          <tr class="sk-row${sel ? ' on' : ''}${s.state === 'hidden' || s.state === 'off' ? ' dim' : ''}" data-key="${esc(s.key)}" aria-selected="${sel}">
            <td class="sk-c-name">
              <button type="button" class="sk-name" data-act="skills-pick" data-id="${esc(s.key)}" aria-label="${esc(label)}" aria-current="${sel}">/${esc(s.name)}</button>
              <div class="sk-desc">${esc(s.description) || '<span class="faint">No description</span>'}</div>
              ${note}
            </td>
            <td>${badge(s, esc)}</td>
            <td class="sk-runs">${esc(RUNS[s.invokedBy] || '')}</td>
            ${usedCell(s, d, esc)}
            <td>${statePill(s, esc)}</td>
          </tr>`;
      })
      .join('');
    return `
      <table class="sk-table">
        <thead><tr><th scope="col">Skill</th><th scope="col">Source</th><th scope="col">Runs it</th>${d.usage && d.usage.available ? `<th scope="col" class="sk-th-used">Used, ${esc(String(d.usage.days))} days</th>` : ''}<th scope="col">State</th></tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  }

  function lastUsed(s, d, esc) {
    if (!d.usage || !d.usage.available || !d.usage.ready || !s.usage) return '';
    const u = s.usage;
    const text = u.last
      ? `${date(u.last, Date.now())}, ${clock(u.last)} · ${count(u.uses)} time${u.uses === 1 ? '' : 's'} in ${d.usage.days} days`
      : "Never · no runs in this account's saved sessions";
    const by = u.uses ? `<div class="muted">${esc(split(u))}</div>` : '';
    return `<dt>Last used</dt><dd>${esc(text)}${by}</dd>`;
  }

  function details(s, d, esc, icon) {
    if (!s) return '';
    const row = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
    const src = `${badge(s, esc)}${s.plugin ? ` <span class="muted">${esc(s.plugin)}</span>` : ''}${s.nested ? ` <span class="muted">in ${esc(s.nested)}</span>` : ''}`;
    const size = s.kind === 'command' ? `${count(s.lines)} lines` : `${count(s.lines)} lines${s.files ? ` · ${count(s.files)} more file${s.files === 1 ? '' : 's'}` : ''}`;
    const why = s.why.length ? `<ul class="sk-why">${s.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
    const notes = [];
    if (s.hiddenBy) {
      const by = (SOURCE[s.hiddenBy.kind === 'command' ? 'command' : s.hiddenBy.source] || [s.hiddenBy.source])[0].toLowerCase();
      notes.push(`Claude Code uses the ${esc(by)} copy of /${esc(s.hiddenBy.name)} instead of this one.`);
    }
    if (s.parseError) notes.push(`The header could not be read (${esc(s.parseError)}). Claude Code still loads it, without a description.`);
    const file = s.kind === 'command' ? 'Open file' : 'Open SKILL.md';
    return `
      <aside class="sk-details" aria-label="Details for /${esc(s.name)}">
        <h2>/${esc(s.name)}</h2>
        ${s.description ? `<p class="sk-full">${esc(s.description)}</p>` : '<p class="sk-full faint">No description.</p>'}
        ${s.whenToUse ? `<p class="sk-when"><b>When to use:</b> ${esc(s.whenToUse)}</p>` : ''}
        <dl class="sk-dl">
          ${row('Source', src)}
          ${row('Folder', `<span class="sk-path" data-tip-trunc>${esc(s.folder)}</span>${s.symlink ? ' <span class="muted">(link)</span>' : ''}`)}
          ${row('Runs it', esc(RUNS[s.invokedBy] || ''))}
          ${row('State', `${statePill(s, esc)}${why}`)}
          ${s.allowedTools.length ? row('Allowed tools', `<span class="sk-tools">${esc(s.allowedTools.join(', '))}</span>`) : ''}
          ${s.details.map(([k, v]) => row(k, esc(v))).join('')}
          ${lastUsed(s, d, esc)}
          ${row('Size', esc(size))}
        </dl>
        ${notes.map((n) => `<p class="sk-callout">${icon('info', 'xs')}<span>${n}</span></p>`).join('')}
        <div class="btns">
          <button type="button" class="btn" data-act="skills-open" data-id="${esc(s.key)}">${icon('open-external', 'xs')}${esc(file)}</button>
          <button type="button" class="btn ghost" data-act="skills-reveal" data-id="${esc(s.key)}">${icon('folder', 'xs')}Reveal folder</button>
          <button type="button" class="btn ghost" data-act="skills-copy" data-id="${esc(s.key)}" aria-live="polite">${icon(ui.copied === s.key ? 'check' : 'copy', 'xs')}${ui.copied === s.key ? 'Copied' : `Copy /${esc(s.name)}`}</button>
        </div>
      </aside>`;
  }

  function empty(d, v) {
    const { esc, icon } = v;
    return `
      <div class="dash-empty sk-empty">
        <span class="dash-empty-icon" aria-hidden="true">${icon('sparkle', '')}</span>
        <p><b>No skills for ${esc(v.account.label)} yet.</b></p>
        <p>A skill is a folder with a SKILL.md file that teaches Claude a task. Put one in <code>${esc(d.personalFolder)}</code> for this account, or in <code>.claude/skills</code> in a project to share it with everyone who opens the project.</p>
        ${d.hasWorkspace ? '' : '<p>Open a folder to see its project skills here too.</p>'}
        <button type="button" class="btn ghost" data-act="skills-docs">${icon('book', 'xs')}What are skills?</button>
      </div>`;
  }

  /** The table and details, for the current filters. Picks the first skill shown when the selected one is gone. */
  function listAndDetails(v) {
    const list = visible(v.data);
    if (!list.some((s) => s.key === ui.selected)) ui.selected = list.length ? list[0].key : '';
    const sel = list.find((s) => s.key === ui.selected) || null;
    const shown = list.length === v.data.skills.length ? `${count(list.length)} skills` : `${count(list.length)} of ${count(v.data.skills.length)} skills`;
    return {
      list: `<div class="sk-count" role="status">${esc0(shown)}${hint(v)}</div><div class="sk-table-wrap" data-scroll="skills-table">${rows(list, v.data, v.esc, v.icon)}</div>`,
      details: details(sel, v.data, v.esc, v.icon),
    };
  }
  /** Next to the count while only unused skills show: what to do with them. */
  const hint = (v) =>
    ui.unused
      ? `<span class="sk-hint"> · Not used in ${v.esc(String(v.data.usage.days))} days. Setting them to Name only or Off makes the skill list Claude reads each session shorter. <button type="button" class="link" data-act="skills-unused">Show all</button></span>`
      : '';
  const esc0 = (t) => (view ? view.esc(t) : String(t));

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (v.error) return `<div class="dash-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading skills…</p></div>`;
    const d = v.data;
    if (!d.skills.length) return empty(d, v);
    const parts = listAndDetails(v);
    const problems = d.errorCount
      ? `<p class="sk-problems" data-tip="${esc(d.errors.join('; '))}" data-tip-wide>${icon('alert', 'xs')}${count(d.errorCount)} file${d.errorCount === 1 ? '' : 's'} could not be read</p>`
      : '';
    return `
      <div class="sk">
        ${summary(d, esc, icon)}
        ${toolbar(d, esc)}
        ${problems}
        <div class="sk-split${parts.details ? '' : ' no-details'}">
          <div class="sk-list">${parts.list}</div>
          <div class="sk-side" data-scroll="skills-side">${parts.details}</div>
        </div>
      </div>`;
  }

  /** Redraws the table and details only, so the search box keeps focus while typing. */
  function update(focusKey) {
    if (!view || !view.data || !view.data.skills.length) return;
    const root = document.querySelector('.dash-body .sk');
    if (!root) return;
    const parts = listAndDetails(view);
    const list = root.querySelector('.sk-list');
    const side = root.querySelector('.sk-side');
    const top = list.querySelector('[data-scroll]') ? list.querySelector('[data-scroll]').scrollTop : 0;
    list.innerHTML = parts.list;
    side.innerHTML = parts.details;
    root.querySelector('.sk-split').classList.toggle('no-details', !parts.details);
    const wrap = list.querySelector('[data-scroll]');
    if (wrap) wrap.scrollTop = top;
    const tile = root.querySelector('.sk-tile-btn');
    if (tile) {
      tile.classList.toggle('on', ui.unused);
      tile.setAttribute('aria-pressed', String(ui.unused));
      const of = tile.querySelector('.sk-of');
      if (ui.unused && !of) tile.querySelector('.sk-tile-value').insertAdjacentHTML('beforeend', '<span class="sk-of">shown</span>');
      else if (!ui.unused && of) of.remove();
    }
    root.querySelectorAll('.sk-chip').forEach((c) => {
      const on = c.dataset.id === ui.source;
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', String(on));
    });
    if (focusKey) {
      const b = list.querySelector(`[data-act="skills-pick"][data-id="${CSS.escape(focusKey)}"]`);
      if (b) {
        b.focus();
        b.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  // ---------- events (one set, on the page; the frame redraws the body) ----------

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="skills-"]');
    if (!view) return;
    if (!el) {
      // A click anywhere else in a row picks that skill.
      const row = e.target.closest('.sk-row');
      if (row && !e.target.closest('a, button, input, select')) {
        ui.selected = row.dataset.key;
        update(row.dataset.key);
      }
      return;
    }
    const act = el.dataset.act;
    const key = el.dataset.id;
    if (act === 'skills-pick') {
      ui.selected = key;
      return update(key);
    }
    if (act === 'skills-source') {
      ui.source = key;
      return update();
    }
    if (act === 'skills-unused') {
      ui.unused = !ui.unused;
      return update();
    }
    if (act === 'skills-clear') {
      ui.q = '';
      ui.source = 'all';
      ui.state = 'all';
      ui.unused = false;
      const root = document.querySelector('.dash-body .sk');
      if (root) {
        root.querySelector('.sk-search').value = '';
        root.querySelector('[data-act="skills-state"]').value = 'all';
      }
      return update();
    }
    if (act === 'skills-docs') return view.post({ type: 'skills:docs' });
    if (act === 'skills-open') return view.post({ type: 'skills:open', key });
    if (act === 'skills-reveal') return view.post({ type: 'skills:reveal', key });
    if (act === 'skills-copy') {
      view.post({ type: 'skills:copy', key });
      ui.copied = key;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        ui.copied = '';
        update();
      }, 1600);
      return update();
    }
  });

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || !el.dataset || el.dataset.act !== 'skills-search') return;
    ui.q = el.value;
    update();
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.act === 'skills-state') ui.state = el.value;
    else if (el.dataset.act === 'skills-sort') ui.sort = el.value;
    else return;
    update();
  });

  // Up and Down move through the table; Home and End go to the first and last skill. Escape clears the search.
  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.act === 'skills-search' && e.key === 'Escape' && el.value) {
      el.value = '';
      ui.q = '';
      update();
      e.preventDefault();
      return;
    }
    if (el.dataset.act === 'skills-search' && e.key === 'ArrowDown') {
      const first = document.querySelector('.sk-table [data-act="skills-pick"]');
      if (first) {
        ui.selected = first.dataset.id;
        update(first.dataset.id);
      }
      e.preventDefault();
      return;
    }
    if (el.dataset.act !== 'skills-pick') return;
    const all = [...document.querySelectorAll('.sk-table [data-act="skills-pick"]')];
    const i = all.indexOf(el);
    let next = null;
    if (e.key === 'ArrowDown') next = all[i + 1];
    else if (e.key === 'ArrowUp') next = all[i - 1];
    else if (e.key === 'Home') next = all[0];
    else if (e.key === 'End') next = all[all.length - 1];
    else return;
    e.preventDefault();
    if (!next) return;
    ui.selected = next.dataset.id;
    update(next.dataset.id);
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.skills = { title: 'Skills', render, ago };
})();
