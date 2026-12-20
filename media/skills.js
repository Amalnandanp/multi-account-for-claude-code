// Skills section of the dashboard: summary numbers, search, filters, sort, the skills table and the details panel.
// Data comes from src/skills-section.js; buttons send { type: 'skills:open' | 'skills:reveal' | 'skills:copy', key },
// { type: 'skills:docs' } or { type: 'skills:set', keys, state, scope } and never a path. Search, filters, sort, the
// selected skill, the ticked skills and the scope picked live here, so typing redraws only the table and details.
// Two tabs: All skills (this file) and Across accounts (media/skills-across.js, window.SkillsAcross).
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
  /** The four states a skill can be set to, in Claude Code's order. */
  const SETTABLE = ['on', 'name-only', 'user-only', 'off'];
  const SCOPE = {
    account: ['This account', "Saved in this account's settings. Every project you open with this account uses it."],
    project: ['This project', 'Saved in .claude/settings.local.json in this project, for you on this computer only. It wins over the account setting.'],
  };
  const RUNS = { both: 'You and Claude', you: 'You', claude: 'Claude', none: 'No one' };
  const SORTS = { name: 'Name', source: 'Source' };
  const SOURCE_ORDER = ['enterprise', 'personal', 'project', 'claudeai', 'plugin'];

  /** What the person has picked; kept while the tab is open. */
  const ui = { tab: '', q: '', source: 'all', state: 'all', sort: 'name', selected: '', copied: '', scope: 'account', scopeFor: {}, checked: new Set(), note: null, noteId: 0 };
  /** The last view the frame gave render(). */
  let view = null;
  let copiedTimer = 0;

  const sourceKey = (s) => (s.kind === 'command' && s.source !== 'plugin' ? 'command' : s.source);

  function visible(data) {
    const q = ui.q.trim().toLowerCase();
    const list = data.skills.filter((s) => {
      if (ui.source !== 'all' && (ui.source === 'command' ? s.kind !== 'command' : s.source !== ui.source)) return false;
      if (ui.state !== 'all' && s.state !== ui.state) return false;
      if (q && !`/${s.name}\n${s.description}\n${s.whenToUse}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    if (ui.sort === 'source') list.sort((a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || byName(a, b));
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
  /** Where a change to this skill is saved: the scope picked for it, else where its own setting already is, else the last pick. */
  const scopeOf = (s) => {
    const files = (view && view.data && view.data.files) || {};
    let sc = ui.scopeFor[s.key] || (s.overrideScope === 'account' || s.overrideScope === 'project' ? s.overrideScope : ui.scope);
    if (sc === 'project' && !files.project) sc = 'account';
    return sc;
  };
  const canSet = (s) => !s.lock && SETTABLE.includes(s.state);
  /** The state control in a row: a menu of the four states, or the plain pill with why it can't change. */
  const stateControl = (s, esc, icon) => {
    if (!canSet(s)) {
      const lock = s.lockText ? `<span class="sk-lock" tabindex="0" aria-label="${esc(s.lockText)}" data-tip="${esc(s.lockText)}" data-tip-wide>${icon('info', 'xs')}</span>` : '';
      return `<span class="sk-state-wrap">${statePill(s, esc)}${lock}</span>`;
    }
    const opts = SETTABLE.map((v) => `<option value="${v}"${v === s.state ? ' selected' : ''}>${esc(STATE[v][0])}</option>`).join('');
    return `<select class="sk-set sk-set-${esc(s.state)}" data-act="skills-set" data-id="${esc(s.key)}" aria-label="State for Claude of /${esc(s.name)}" data-tip="${esc(STATE[s.state][1])}" data-tip-wide>${opts}</select>`;
  };
  const info = (text, esc, icon) =>
    `<span class="info" tabindex="0" aria-label="${esc(text)}">${icon('info', 'xs')}<span class="tipbox" role="tooltip">${esc(text)}</span></span>`;
  const count = (n) => Number(n || 0).toLocaleString('en-US');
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
        ${tile('Where they come from', `<span class="sk-tile-text">${bySource || 'None yet'}</span>`, '')}
        ${tile('Skill list size', `<b>${esc(chars(s.listingChars))}</b>`, 'About how many characters of skill names and descriptions Claude reads at the start of each session. Each description counts up to 1,536 characters.', '<span class="sk-of">characters</span>')}
      </section>`;
  }

  function noteBar(esc, icon) {
    const n = ui.note;
    if (!n) return '<div class="sk-note-bar" role="status" aria-live="polite"></div>';
    const ic = n.tone === 'error' ? 'alert' : n.tone === 'warn' ? 'info' : 'check';
    return `
      <div class="sk-note-bar" role="status" aria-live="polite">
        <p class="sk-change sk-change-${esc(n.tone)}">${icon(ic, 'xs')}<span>${esc(n.text)}</span>
          <button type="button" class="icon-btn" data-act="skills-note-close" aria-label="Close note">${icon('close', 'xs')}</button></p>
      </div>`;
  }

  /** Shown above the table while skills are ticked: set them all to one state, in one scope. */
  function bulkBar(list, esc) {
    const n = ui.checked.size;
    if (!n) return '';
    const files = (view && view.data && view.data.files) || {};
    const scope = ui.scope === 'project' && files.project ? 'project' : 'account';
    const states = SETTABLE.map((v) => `<option value="${v}">${esc(STATE[v][0])}</option>`).join('');
    const scopes = Object.keys(SCOPE)
      .filter((k) => k === 'account' || files.project)
      .map((k) => `<option value="${k}"${k === scope ? ' selected' : ''}>${esc(SCOPE[k][0])}</option>`)
      .join('');
    return `
      <div class="sk-bulk" role="group" aria-label="Change ticked skills">
        <b>${count(n)} ticked</b>
        <select class="sk-select" data-act="skills-bulk-set" aria-label="Set ticked skills to"><option value="">Set state…</option>${states}</select>
        <select class="sk-select" data-act="skills-bulk-scope" aria-label="Save for">${scopes}</select>
        <span class="dash-spacer"></span>
        <button type="button" class="link" data-act="skills-uncheck">Clear</button>
      </div>`;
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

  function rows(list, esc, icon) {
    if (!list.length) {
      return `<div class="sk-none"><p>No skills match.</p><button type="button" class="link" data-act="skills-clear">Clear search and filters</button></div>`;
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
            <td class="sk-c-tick">${canSet(s) ? `<input type="checkbox" data-act="skills-tick" data-id="${esc(s.key)}" aria-label="Tick /${esc(s.name)}"${ui.checked.has(s.key) ? ' checked' : ''}>` : ''}</td>
            <td class="sk-c-name">
              <button type="button" class="sk-name" data-act="skills-pick" data-id="${esc(s.key)}" aria-label="${esc(label)}" aria-current="${sel}">/${esc(s.name)}</button>
              <div class="sk-desc">${esc(s.description) || '<span class="faint">No description</span>'}</div>
              ${note}
            </td>
            <td>${badge(s, esc)}</td>
            <td class="sk-runs">${esc(RUNS[s.invokedBy] || '')}</td>
            <td>${stateControl(s, esc, icon)}</td>
          </tr>`;
      })
      .join('');
    return `
      <table class="sk-table">
        <thead><tr><th scope="col" class="sk-c-tick">${tickAll(list, esc)}</th><th scope="col">Skill</th><th scope="col">Source</th><th scope="col">Runs it</th><th scope="col">State for Claude</th></tr></thead>
        <tbody>${body}</tbody>
      </table>`;
  }

  function tickAll(list, esc) {
    const can = list.filter(canSet);
    if (!can.length) return '<span class="sr-only">Tick</span>';
    const all = can.every((s) => ui.checked.has(s.key));
    return `<input type="checkbox" data-act="skills-tick-all" aria-label="Tick all ${esc(String(can.length))} shown"${all ? ' checked' : ''}>`;
  }

  /** The details panel's state block: the four states, where to save, and where it goes. */
  function stateBlock(s, esc, icon, why) {
    if (!canSet(s)) {
      return s.lockText ? `<p class="sk-callout">${icon('info', 'xs')}<span>${esc(s.lockText)}</span></p>` : '';
    }
    const files = (view && view.data && view.data.files) || {};
    const sc = scopeOf(s);
    const seg = SETTABLE.map(
      (v) => `<button type="button" class="sk-seg-btn${v === s.state ? ' on' : ''}" data-act="skills-seg" data-id="${v}" aria-pressed="${v === s.state}" data-tip="${esc(STATE[v][1])}" data-tip-wide>${esc(STATE[v][0])}</button>`
    ).join('');
    const radio = (k) => {
      const off = k === 'project' && !files.project;
      return `<label class="sk-radio${off ? ' faint' : ''}"${off ? ' data-tip="Open a folder to save a state for one project." data-tip-wide' : ` data-tip="${esc(SCOPE[k][1])}" data-tip-wide`}>
          <input type="radio" name="sk-scope" data-act="skills-scope" data-id="${k}" value="${k}"${k === sc ? ' checked' : ''}${off ? ' disabled' : ''}>${esc(SCOPE[k][0])}</label>`;
    };
    const file = files[sc] || '';
    return `
      <section class="sk-stateblock" aria-label="State for Claude">
        <h3>State for Claude</h3>
        <div class="sk-seg" role="group" aria-label="State for Claude">${seg}</div>
        ${why}
        <div class="sk-scopes" role="radiogroup" aria-label="Save for">${radio('account')}${radio('project')}</div>
        <p class="sk-saved">Saved in ${esc(file)}. Claude Code sessions you start from now on use it.</p>
      </section>`;
  }

  function details(s, esc, icon) {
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
          ${canSet(s) ? '' : row('State', `${statePill(s, esc)}${why}`)}
          ${s.allowedTools.length ? row('Allowed tools', `<span class="sk-tools">${esc(s.allowedTools.join(', '))}</span>`) : ''}
          ${s.details.map(([k, v]) => row(k, esc(v))).join('')}
          ${row('Size', esc(size))}
        </dl>
        ${stateBlock(s, esc, icon, why)}
        ${notes.map((n) => `<p class="sk-callout">${icon('info', 'xs')}<span>${n}</span></p>`).join('')}
        <div class="btns">
          <button type="button" class="btn" data-act="skills-open" data-id="${esc(s.key)}">${icon('open-external', 'xs')}${esc(file)}</button>
          <button type="button" class="btn ghost" data-act="skills-reveal" data-id="${esc(s.key)}">${icon('folder', 'xs')}Reveal folder</button>
          <button type="button" class="btn ghost" data-act="skills-copy" data-id="${esc(s.key)}" aria-live="polite">${icon(ui.copied === s.key ? 'check' : 'copy', 'xs')}${ui.copied === s.key ? 'Copied' : `Copy /${esc(s.name)}`}</button>
        </div>
      </aside>`;
  }

  /** All skills | Across accounts. The host only reads the other accounts while Across accounts shows. */
  function tabs(d, esc) {
    const tab = (id, label, n) =>
      `<button type="button" role="tab" class="sk-tab${ui.tab === id ? ' on' : ''}" data-act="skills-tab" data-id="${id}" aria-selected="${ui.tab === id}">${esc(label)}${n === undefined ? '' : `<span class="sk-tab-n">${esc(count(n))}</span>`}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Skills views">${tab('list', 'All skills', d.skills.length)}${tab('across', 'Across accounts')}</div>`;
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
      list: `<div class="sk-count" role="status">${esc0(shown)}</div>${bulkBar(list, v.esc)}<div class="sk-table-wrap" data-scroll="skills-table">${rows(list, v.esc, v.icon)}</div>`,
      details: details(sel, v.esc, v.icon),
    };
  }
  const esc0 = (t) => (view ? view.esc(t) : String(t));

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (v.error) return `<div class="dash-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading skills…</p></div>`;
    const d = v.data;
    if (!ui.tab) ui.tab = d.tab === 'across' ? 'across' : 'list';
    if (ui.tab === 'across') {
      const across = window.SkillsAcross ? window.SkillsAcross.render(v) : '';
      return `<div class="sk sk-on-across">${tabs(d, esc)}${across}</div>`;
    }
    // A note about the last change comes once, with the list read after it.
    if (d.note && d.note.id !== ui.noteId) {
      ui.noteId = d.note.id;
      ui.note = d.note;
    }
    // Ticks only stay on skills that are still listed and can still change.
    const can = new Set(d.skills.filter(canSet).map((s) => s.key));
    for (const k of [...ui.checked]) if (!can.has(k)) ui.checked.delete(k);
    if (!d.skills.length) return `<div class="sk sk-no-skills">${tabs(d, esc)}${empty(d, v)}</div>`;
    const parts = listAndDetails(v);
    const problems = d.errorCount
      ? `<p class="sk-problems" data-tip="${esc(d.errors.join('; '))}" data-tip-wide>${icon('alert', 'xs')}${count(d.errorCount)} file${d.errorCount === 1 ? '' : 's'} could not be read</p>`
      : '';
    return `
      <div class="sk">
        ${tabs(d, esc)}
        ${summary(d, esc, icon)}
        ${toolbar(d, esc)}
        ${noteBar(esc, icon)}
        ${problems}
        <div class="sk-split${parts.details ? '' : ' no-details'}">
          <div class="sk-list">${parts.list}</div>
          <div class="sk-side" data-scroll="skills-side">${parts.details}</div>
        </div>
      </div>`;
  }

  /** Redraws the table and details only, so the search box keeps focus while typing. */
  function update(focusKey) {
    if (!view || !view.data || !view.data.skills.length || ui.tab !== 'list') return;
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
    if (act === 'skills-tab') {
      if (key === ui.tab || (key !== 'list' && key !== 'across')) return;
      ui.tab = key;
      view.post({ type: 'skills:tab', tab: key });
      const body = document.querySelector('.dash-body');
      if (body) body.innerHTML = render(view);
      const b = document.querySelector(`.sk-tab[data-id="${key}"]`);
      if (b) b.focus();
      return;
    }
    if (act === 'skills-pick') {
      ui.selected = key;
      return update(key);
    }
    if (act === 'skills-source') {
      ui.source = key;
      return update();
    }
    if (act === 'skills-clear') {
      ui.q = '';
      ui.source = 'all';
      ui.state = 'all';
      const root = document.querySelector('.dash-body .sk');
      if (root) {
        root.querySelector('.sk-search').value = '';
        root.querySelector('[data-act="skills-state"]').value = 'all';
      }
      return update();
    }
    if (act === 'skills-docs') return view.post({ type: 'skills:docs' });
    if (act === 'skills-seg') {
      const s = view.data.skills.find((x) => x.key === ui.selected);
      if (s && canSet(s) && key !== s.state) setState([s.key], key, scopeOf(s));
      return;
    }
    if (act === 'skills-note-close') {
      ui.note = null;
      const bar = document.querySelector('.dash-body .sk-note-bar');
      if (bar) bar.innerHTML = '';
      return;
    }
    if (act === 'skills-uncheck') {
      ui.checked.clear();
      return update();
    }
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

  /** Sends a change; the list comes back with a note on what happened. */
  function setState(keys, state, scope) {
    if (!keys.length || !SETTABLE.includes(state)) return;
    ui.note = null;
    view.post({ type: 'skills:set', keys, state, scope });
  }

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || !el.dataset || !view || !view.data) return;
    const act = el.dataset.act;
    if (act === 'skills-set') {
      const s = view.data.skills.find((x) => x.key === el.dataset.id);
      if (s && canSet(s) && el.value !== s.state) setState([s.key], el.value, scopeOf(s));
      return;
    }
    if (act === 'skills-scope') {
      const s = view.data.skills.find((x) => x.key === ui.selected);
      ui.scope = el.value;
      if (s) ui.scopeFor[s.key] = el.value;
      return update();
    }
    if (act === 'skills-tick') {
      if (el.checked) ui.checked.add(el.dataset.id);
      else ui.checked.delete(el.dataset.id);
      return update();
    }
    if (act === 'skills-tick-all') {
      const shown = visible(view.data).filter(canSet);
      for (const s of shown) el.checked ? ui.checked.add(s.key) : ui.checked.delete(s.key);
      return update();
    }
    if (act === 'skills-bulk-scope') {
      ui.scope = el.value;
      return;
    }
    if (act === 'skills-bulk-set') {
      if (!el.value) return;
      const files = view.data.files || {};
      const scope = ui.scope === 'project' && files.project ? 'project' : 'account';
      const keys = [...ui.checked];
      setState(keys, el.value, scope);
      ui.checked.clear();
      return;
    }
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
  window.DashboardSections.skills = { title: 'Skills', render };
})();
