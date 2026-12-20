// Skills section of the dashboard: summary numbers, search, filters, sort, the skills table and the details panel.
// Data comes from src/skills-section.js (each row's `usage`, once the session files are read); buttons send
// { type: 'skills:open' | 'skills:reveal' | 'skills:copy', key }, { type: 'skills:docs' }, { type: 'skills:set', keys,
// state, scope } or { type: 'skills:context', value } and never a path. The Checks tab lists same-name copies, SKILL.md
// problems, skills that run commands or skip prompts, and how full the skill list is (src/skills-checks.js). Search,
// filters, sort, the tab, the selected skill, the ticked skills and the scope picked live here, so typing redraws only
// the table and details. Three tabs: All skills, Checks (both in this file) and Across accounts (media/skills-across.js,
// window.SkillsAcross).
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
  const SORTS = { name: 'Name', source: 'Source', used: 'Most used', last: 'Last used' };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const SOURCE_ORDER = ['enterprise', 'personal', 'project', 'claudeai', 'plugin'];

  /** What the person has picked; kept while the tab is open. */
  const ui = { q: '', source: 'all', state: 'all', unused: false, sort: 'name', selected: '', copied: '', scope: 'account', scopeFor: {}, checked: new Set(), note: null, noteId: 0, tab: '', context: '' };
  const CONTEXT_LABEL = { '200k': '200k tokens', '1m': '1M tokens' };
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
        ${sizeTile(d, esc, icon)}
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

  // ---------- checks ----------

  /** The room the skill list takes: { used, budget, pct, level } for the picked context window. */
  function room(d) {
    const b = d.checks.budget;
    const ctx = ui.context || d.checks.contextWindow;
    const budget = b.budgets[ctx] || b.budgets['200k'];
    const pct = budget ? Math.round((b.used / budget) * 100) : 0;
    const level = pct >= 100 ? 'max' : pct >= 90 ? 'hot' : pct >= 75 ? 'warm' : '';
    return { used: b.used, budget, pct, level, ctx };
  }
  const meter = (r, label) =>
    `<div class="sk-meter${r.level ? ' ' + r.level : ''}" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(r.pct, 100)}"><span data-pct="${Math.min(r.pct, 100)}"></span></div>`;
  function roomTip(d, r) {
    const b = d.checks.budget;
    const of = b.fixed ? 'the fixed budget set with SLASH_COMMAND_TOOL_CHAR_BUDGET' : `${Math.round(b.fraction * 1000) / 10}% of a ${CONTEXT_LABEL[r.ctx]} context`;
    return `About ${count(r.used)} of ${count(r.budget)} characters (${of}). Claude reads this list of skill names and descriptions in every session. When it is over, Claude Code drops the descriptions of the skills you use least.`;
  }

  function sizeTile(d, esc, icon) {
    if (!d.checks) return '';
    const r = room(d);
    return `
      <div class="sk-tile">
        <div class="sk-tile-label">Skill list size${info(roomTip(d, r), esc, icon)}</div>
        <div class="sk-tile-value"><b>${esc(r.pct)}%</b><span class="sk-of">of the room Claude gives skills</span></div>
        ${meter(r, 'Skill list size')}
      </div>`;
  }

  const LEVEL_ICON = { error: 'alert', warn: 'alert', info: 'info' };
  /** The flags under a row's description: the most serious problem and the first safety note. */
  function flags(s, esc, icon) {
    const out = [];
    const p = (s.problems || []).find((x) => x.level !== 'info');
    if (p) out.push(`<span class="sk-flag ${esc(p.level)}" data-tip="${esc(p.text)}" data-tip-wide>${icon(LEVEL_ICON[p.level], 'xs')}${esc(p.label)}</span>`);
    const x = (s.safety || []).find((y) => !y.off);
    if (x) out.push(`<span class="sk-flag safety" data-tip="${esc(x.text)}" data-tip-wide>${icon('alert', 'xs')}${esc(x.label)}</span>`);
    return out.length ? `<div class="sk-flags">${out.join('')}</div>` : '';
  }

  /** The Checks tab: room in the skill list, same-name copies, problems and skills that run things. */
  function checksView(d, esc, icon) {
    const byKey = new Map(d.skills.map((s) => [s.key, s]));
    const go = (key, text) => {
      const s = byKey.get(key);
      return s ? `<button type="button" class="link sk-go" data-act="skills-goto" data-id="${esc(key)}">${text || `/${esc(s.name)}`}</button>` : '';
    };
    const srcName = (s) => (SOURCE[sourceKey(s)] || [s.source])[0];
    const b = d.checks.budget;
    const r = room(d);
    const opt = (v) => `<option value="${esc(v)}"${v === r.ctx ? ' selected' : ''}>${esc(CONTEXT_LABEL[v])}</option>`;
    const over = r.pct >= 100;
    const roomNotes = [];
    if (over) roomNotes.push(`The list is over its room, so Claude Code drops the descriptions of the skills you use least, and Claude may not pick them by itself. Set some skills to Name only, shorten long descriptions, or raise skillListingBudgetFraction in settings.`);
    if (b.cut) roomNotes.push(`${count(b.cut)} description${b.cut === 1 ? ' is' : 's are'} longer than ${count(b.maxDesc)} characters and cut short.`);
    if (b.fixed) roomNotes.push(`SLASH_COMMAND_TOOL_CHAR_BUDGET in settings sets the room to ${count(b.fixed)} characters, whatever the context window.`);
    const top = b.top.length
      ? `<p class="sk-check-sub">Biggest entries</p><ul class="sk-check-list">${b.top.map((t) => `<li>${go(t.key)}<span class="muted">${esc(count(t.chars))} characters</span></li>`).join('')}</ul>`
      : '';
    const roomCard = `
      <section class="sk-check-card" aria-labelledby="sk-room-h">
        <div class="sk-check-head">
          <h2 id="sk-room-h">Room in the skill list</h2>
          <span class="dash-spacer"></span>
          ${b.fixed ? '' : `<label class="sk-ctx">Context window <select class="sk-select" data-act="skills-context" aria-label="Context window size">${Object.keys(CONTEXT_LABEL).map(opt).join('')}</select></label>`}
        </div>
        <p class="sk-room"><b>${esc(r.pct)}%</b> <span class="muted">about ${esc(count(r.used))} of ${esc(count(r.budget))} characters, ${count(b.entries)} skill${b.entries === 1 ? '' : 's'} listed</span></p>
        ${meter(r, 'Room in the skill list')}
        ${roomNotes.map((n) => `<p class="sk-callout${over ? ' warn' : ''}">${icon(over ? 'alert' : 'info', 'xs')}<span>${esc(n)}</span></p>`).join('')}
        ${top}
      </section>`;

    const clashCard = d.checks.clashes.length
      ? `
      <section class="sk-check-card" aria-labelledby="sk-clash-h">
        <h2 id="sk-clash-h">Same name, more than one copy</h2>
        <p class="sk-check-sub">Claude Code uses one copy of each name: your company's over personal, personal over project, and a skill over an older command.</p>
        <ul class="sk-check-list">${d.checks.clashes
          .map((c) => {
            const w = byKey.get(c.winner);
            const hidden = c.hidden.map((k) => byKey.get(k)).filter(Boolean);
            return `<li><span class="sk-mono">/${esc(c.name)}</span><span>Uses the ${go(c.winner, esc(srcName(w).toLowerCase()) + ' copy')}. Hidden: ${hidden.map((h) => go(h.key, esc(srcName(h).toLowerCase()) + ' copy')).join(', ')}</span></li>`;
          })
          .join('')}</ul>
      </section>`
      : '';

    const withProblems = d.skills.filter((s) => s.problems.length);
    const problemCard = withProblems.length
      ? `
      <section class="sk-check-card" aria-labelledby="sk-prob-h">
        <h2 id="sk-prob-h">Problems in skill files</h2>
        <ul class="sk-check-list sk-issues">${withProblems
          .flatMap((s) => s.problems.map((p) => `<li class="${esc(p.level)}">${icon(LEVEL_ICON[p.level], 'xs')}<span>${go(s.key)} <b>${esc(p.label)}.</b> ${esc(p.text)}</span></li>`))
          .join('')}</ul>
      </section>`
      : '';

    const risky = d.skills.filter((s) => s.safety.length);
    const safetyCard = risky.length
      ? `
      <section class="sk-check-card" aria-labelledby="sk-safe-h">
        <h2 id="sk-safe-h">Runs commands or skips prompts</h2>
        <p class="sk-check-sub">Personal and project skills that can act on your computer when they run. A project's skills come with the project, so check them in projects you didn't write.</p>
        <ul class="sk-check-list sk-issues">${risky
          .flatMap((s) => s.safety.map((x) => `<li class="${x.off ? 'info' : 'safety'}">${icon('alert', 'xs')}<span>${go(s.key)} <b>${esc(x.label)}.</b> ${esc(x.text)}</span></li>`))
          .join('')}</ul>
      </section>`
      : '';

    const clear = !clashCard && !problemCard && !safetyCard
      ? `<p class="sk-allclear">${icon('check', 'xs')}No name clashes, file problems or skills that run commands.</p>`
      : '';
    return `<div class="sk-checks">${roomCard}${clashCard}${problemCard}${safetyCard}${clear}</div>`;
  }

  /** All skills | Checks | Across accounts. The host only reads the other accounts while Across accounts shows. */
  function tabs(d, esc) {
    const tab = (id, label, n) =>
      `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="skills-tab" data-id="${esc(id)}" aria-selected="${ui.tab === id}">${esc(label)}${n ? `<span class="sk-tab-count">${esc(count(n))}</span>` : ''}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Skills views">${tab('all', 'All skills', d.skills.length)}${tab('checks', 'Checks', d.checks ? d.checks.count : 0)}${tab('across', 'Across accounts')}</div>`;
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
            <td class="sk-c-tick">${canSet(s) ? `<input type="checkbox" data-act="skills-tick" data-id="${esc(s.key)}" aria-label="Tick /${esc(s.name)}"${ui.checked.has(s.key) ? ' checked' : ''}>` : ''}</td>
            <td class="sk-c-name">
              <button type="button" class="sk-name" data-act="skills-pick" data-id="${esc(s.key)}" aria-label="${esc(label)}" aria-current="${sel}">/${esc(s.name)}</button>
              <div class="sk-desc">${esc(s.description) || '<span class="faint">No description</span>'}</div>
              ${note}${flags(s, esc, icon)}
            </td>
            <td>${badge(s, esc)}</td>
            <td class="sk-runs">${esc(RUNS[s.invokedBy] || '')}</td>
            ${usedCell(s, d, esc)}
            <td>${stateControl(s, esc, icon)}</td>
          </tr>`;
      })
      .join('');
    return `
      <table class="sk-table">
        <thead><tr><th scope="col" class="sk-c-tick">${tickAll(list, esc)}</th><th scope="col">Skill</th><th scope="col">Source</th><th scope="col">Runs it</th>${d.usage && d.usage.available ? `<th scope="col" class="sk-th-used">Used, ${esc(String(d.usage.days))} days</th>` : ''}<th scope="col">State for Claude</th></tr></thead>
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
    const problems = (s.problems || []).map((p) => `<p class="sk-callout ${esc(p.level)}">${icon(LEVEL_ICON[p.level], 'xs')}<span><b>${esc(p.label)}.</b> ${esc(p.text)}</span></p>`).join('');
    const safety = (s.safety || []).map((x) => `<div class="sk-safety${x.off ? ' off' : ''}"><p class="sk-safety-h">${icon('alert', 'xs')}${esc(x.label)}</p><p>${esc(x.text)}</p></div>`).join('');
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
          ${lastUsed(s, d, esc)}
          ${row('Size', esc(size))}
        </dl>
        ${stateBlock(s, esc, icon, why)}
        ${notes.map((n) => `<p class="sk-callout">${icon('info', 'xs')}<span>${n}</span></p>`).join('')}
        ${problems}${safety}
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
      list: `<div class="sk-count" role="status">${esc0(shown)}${hint(v)}</div>${bulkBar(list, v.esc)}<div class="sk-table-wrap" data-scroll="skills-table">${rows(list, v.data, v.esc, v.icon)}</div>`,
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
    if (!ui.tab) ui.tab = d.tab === 'across' ? 'across' : 'all';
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
    if (ui.tab === 'checks') {
      return `
      <div class="sk">
        ${tabs(d, esc)}
        ${summary(d, esc, icon)}
        ${problems}
        <div class="sk-checks-wrap" role="tabpanel" aria-label="Checks">${checksView(d, esc, icon)}</div>
      </div>`;
    }
    return `
      <div class="sk">
        ${tabs(d, esc)}
        ${summary(d, esc, icon)}
        ${toolbar(d, esc)}
        ${noteBar(esc, icon)}
        ${problems}
        <div class="sk-split${parts.details ? '' : ' no-details'}" role="tabpanel" aria-label="All skills">
          <div class="sk-list">${parts.list}</div>
          <div class="sk-side" data-scroll="skills-side">${parts.details}</div>
        </div>
      </div>`;
  }

  /** Redraws the table and details only, so the search box keeps focus while typing. */
  function update(focusKey) {
    if (!view || !view.data || !view.data.skills.length || ui.tab !== 'all') return;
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

  /** Sets the meters' widths (the page's rules allow no inline styles in markup). */
  function mounted(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('.sk-meter [data-pct]').forEach((el) => (el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.pct) || 0))}%`));
  }

  /** Draws the whole section again (a tab change), in place of the frame's last drawing. */
  function redrawAll(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view) return;
    body.innerHTML = render(view);
    mounted(body);
    const el = focusSel && body.querySelector(focusSel);
    if (el) {
      el.focus();
      if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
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
    let key = el.dataset.id;
    if (act === 'skills-pick') {
      ui.selected = key;
      return update(key);
    }
    if (act === 'skills-tab') {
      if (key === 'list') key = 'all'; // the host's name for the list tabs
      if (ui.tab === key || (key !== 'all' && key !== 'checks' && key !== 'across')) return;
      // The host reads the other accounts only while Across accounts shows; All skills and Checks share its list data.
      if (key === 'across' || ui.tab === 'across') view.post({ type: 'skills:tab', tab: key === 'across' ? 'across' : 'list' });
      ui.tab = key;
      return redrawAll(`[data-act="skills-tab"][data-id="${ui.tab}"]`);
    }
    if (act === 'skills-goto') {
      // Show that skill in All skills, clearing a search or filter that would hide it.
      const s = view.data && view.data.skills.find((x) => x.key === key);
      if (!s) return;
      if (!visible(view.data).some((x) => x.key === key)) {
        ui.q = '';
        ui.source = 'all';
        ui.state = 'all';
      }
      ui.tab = 'all';
      ui.selected = key;
      return redrawAll(`[data-act="skills-pick"][data-id="${CSS.escape(key)}"]`);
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
    if (!el || !el.dataset) return;
    if (el.dataset.act === 'skills-context') {
      if (!CONTEXT_LABEL[el.value] || !Object.prototype.hasOwnProperty.call(CONTEXT_LABEL, el.value)) return;
      ui.context = el.value;
      view.post({ type: 'skills:context', value: el.value });
      return redrawAll('[data-act="skills-context"]');
    }
    if (!view || !view.data) return;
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
  window.DashboardSections.skills = { title: 'Skills', render, mounted, ago };
})();
