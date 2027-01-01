// Skills section of the dashboard: summary numbers, search, filters, sort, the skills table and the details panel.
// Data comes from src/skills-section.js (each row's `usage`, once the session files are read); buttons send
// { type: 'skills:open' | 'skills:reveal' | 'skills:use', key }, { type: 'skills:docs' | 'skills:uploads' }, { type: 'skills:upload-ask' | 'skills:upload', key }, { type: 'skills:upload-show' }, { type: 'skills:new', place }, { type: 'skills:conflicts', keys }, { type: 'skills:set', keys,
// state, scope }, { type: 'skills:context', value } or { type: 'skills:models', open } and never a path. The Checks tab lists same-name copies, SKILL.md
// problems, skills that run commands or skip prompts, and how full the skill list is (src/skills-checks.js). Search,
// filters, sort, the tab, the selected skill, the ticked skills and the scope picked live here, so typing redraws only
// the table and details. Three tabs: All skills, Checks (both in this file) and Share skills (media/skills-across.js,
// window.SkillsAcross), plus Discover skills (media/skills-discover.js, window.SkillsDiscover).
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
  const SORTS = { source: 'Source', name: 'Name', used: 'Most used', last: 'Last used' };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const SOURCE_ORDER = ['project', 'enterprise', 'claudeai', 'plugin', 'personal'];

  /** What the person has picked; kept while the tab is open. */
  const ui = { q: '', source: 'all', state: 'all', sort: 'source', open: {}, found: {}, foundFor: '', selected: '', auto: false, shut: false, scope: 'account', scopeFor: {}, checked: new Set(), note: null, noteId: 0, tab: '', context: '', models: {}, newPlace: '', conflicts: null, uninstall: '', pluginBusy: '' };
  const CONTEXT_LABEL = { '200k': '200k tokens', '400k': '400k tokens', '1m': '1M tokens' };
  /** "1M tokens", "200k tokens". */
  const tokens = (n) => `${n >= 1e6 ? `${Math.round(n / 1e4) / 100}M` : `${Math.round(n / 100) / 10}k`} tokens`;
  /** The last view the frame gave render(). */
  let view = null;

  /** Where it is filed: a skill the person uploaded to claude.ai comes as a plugin, but it is their own. */
  const groupOf = (s) => (s.uploaded ? 'personal' : s.source);
  const sourceKey = (s) => (s.kind === 'command' && s.source !== 'plugin' ? 'command' : groupOf(s));
  const UPLOADED_TIP = 'Your own skill, uploaded to claude.ai. Claude Code gets it from there, so change it on claude.ai.';

  function visible(data) {
    const q = ui.q.trim().toLowerCase();
    const list = data.skills.filter((s) => {
      if (ui.source !== 'all' && (ui.source === 'command' ? s.kind !== 'command' : groupOf(s) !== ui.source)) return false;
      if (ui.state !== 'all' && s.state !== ui.state) return false;
      if (q && !`/${s.name}\n${s.description}\n${s.whenToUse}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    const uses = (s) => (s.usage ? s.usage.uses : -1);
    const last = (s) => (s.usage ? s.usage.last : -1);
    if (ui.sort === 'source') list.sort((a, b) => SOURCE_ORDER.indexOf(groupOf(a)) - SOURCE_ORDER.indexOf(groupOf(b)) || (groupOf(a) === 'plugin' ? (a.pluginLabel || '').localeCompare(b.pluginLabel || '') || (a.plugin || '').localeCompare(b.plugin || '') : 0) || byName(a, b));
    else if (ui.sort === 'used') list.sort((a, b) => uses(b) - uses(a) || last(b) - last(a) || byName(a, b));
    else if (ui.sort === 'last') list.sort((a, b) => last(b) - last(a) || uses(b) - uses(a) || byName(a, b));
    else list.sort(byName);
    return list;
  }

  // ---------- groups (Sort: Source) ----------

  /** One level: each plugin is a group of its own, like Project, claude.ai and Personal. */
  const groupId = (s) => (groupOf(s) === 'plugin' ? `plugin:${s.plugin}` : groupOf(s));
  const groupLabel = (s) => (groupOf(s) === 'plugin' ? `${s.pluginLabel || s.plugin} plugin` : (SOURCE[groupOf(s)] || [s.source])[0]);
  /** The sorted list cut into groups, or null when it shows as one flat list (another sort, or a single group). */
  function groups(list) {
    if (ui.sort !== 'source') return null;
    const out = [];
    for (const s of list) {
      const id = groupId(s);
      if (!out.length || out[out.length - 1].id !== id) out.push({ id, label: groupLabel(s), skills: [] });
      out[out.length - 1].skills.push(s);
    }
    return out.length > 1 ? out : null;
  }
  /** Which groups were opened or closed by hand. A search or a state filter has its own, forgotten when it changes. */
  function openMap() {
    const now = [ui.q.trim(), ui.state].join('\n');
    if (now !== ui.foundFor) {
      ui.foundFor = now;
      ui.found = {};
    }
    return narrowed() ? ui.found : ui.open;
  }
  const narrowed = () => Boolean(ui.q.trim()) || ui.state !== 'all';
  /** Every group with a match is open while searching; otherwise the person's own skills and the project's are. */
  const isOpen = (id) => {
    const m = openMap();
    return Object.prototype.hasOwnProperty.call(m, id) ? m[id] : narrowed() || id === 'project' || id === 'personal';
  };
  /** The skills with a row on screen: those in closed groups have none. */
  const onScreen = (list) => (groups(list) ? list.filter((s) => isOpen(groupId(s))) : list);

  // ---------- pieces ----------

  /** Where a skill comes from, in words: "Figma plugin", "claude.ai", "Personal". */
  const sourceLabel = (s) => (s.uploaded ? 'Personal, uploaded to claude.ai' : s.source === 'plugin' && s.pluginLabel ? `${s.pluginLabel} plugin` : (SOURCE[sourceKey(s)] || [s.source])[0]);
  const SOURCE_ICON = { personal: 'account', project: 'folder', enterprise: 'organization', claudeai: 'cloud', command: 'terminal' };
  /** The icon in front of a skill: the plugin's own or Claude's, a letter for a plugin without one, else our symbol. */
  const sourceIcon = (s, d, esc, icon) => {
    const k = sourceKey(s);
    const own = (d.icons || {})[k === 'plugin' ? `plugin:${s.plugin}` : k];
    const letter = k === 'plugin' && !own;
    const inner = own ? `<img src="${esc(own)}" alt="">` : letter ? esc((s.pluginLabel || s.plugin || '?').charAt(0).toUpperCase()) : icon(SOURCE_ICON[k] || 'sparkle', '');
    return `<span class="sk-ico${letter ? ' letter' : ''}" aria-hidden="true">${inner}</span>`;
  };
  /** Nearly every skill can be started by both; the row only says so when one of them can't (You only has its own state). */
  const onlyBy = (s) => (s.invokedBy === 'claude' ? 'Only Claude can start it' : s.invokedBy === 'you' && s.state !== 'user-only' ? 'Only you can start it' : '');
  const badge = (s, esc) => {
    const tip = s.uploaded ? UPLOADED_TIP : (SOURCE[sourceKey(s)] || ['', ''])[1];
    const label = sourceLabel(s);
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
    const opts = SETTABLE.map((v) => `<option value="${v}"${v === s.state ? ' selected' : ''} data-tip="${esc(STATE[v][1])}">${esc(STATE[v][0])}</option>`).join('');
    return `<select class="sk-set sk-set-${esc(s.state)}" data-act="skills-set" data-id="${esc(s.key)}" aria-label="State of /${esc(s.name)}" data-tip="${esc(STATE[s.state][1])}" data-tip-wide>${opts}</select>`;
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
  /** Where the runs happened: "VS Code 4 · Desktop app 2"; '' when the sessions don't say. */
  const APP = { vscode: 'VS Code', desktop: 'Desktop app', terminal: 'Terminal', other: 'Other' };
  const apps = (u) => {
    const a = u.apps || {};
    const known = Object.keys(APP).filter((k) => a[k]);
    return known.some((k) => k !== 'other') ? known.map((k) => `${APP[k]} ${count(a[k])}`).join(' · ') : '';
  };
  const RUNS_TIP = "How often Claude opened this skill's instructions, or you typed its name. Using a tool or app without its skill isn't counted. Claude Code on this computer only: VS Code, the desktop app and the terminal. Chats on claude.ai or your phone aren't included.";
  const chars = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.0', '')}k` : String(n));

  const newSkillBtn = (esc, icon) =>
    `<button type="button" class="btn sk-new" data-act="skills-new" aria-haspopup="dialog">${icon('add', 'xs')}Create skill</button>`;
  /** Create skill's pop-up: only where the skill goes. What it is for is filled in in the chat that opens. */
  function newDialog(d, esc, icon) {
    const p = d.newPlaces;
    if (!ui.newPlace || !p) return '';
    if (ui.newPlace === 'project' && !p.project) ui.newPlace = 'account';
    const row = (id, title, where, folder, off) => `
          <label class="sk-place${id === ui.newPlace ? ' on' : ''}${off ? ' off' : ''}">
            <input type="radio" name="sk-place" data-act="skills-new-place" data-id="${id}" value="${id}"${id === ui.newPlace ? ' checked' : ''}${off ? ' disabled' : ''}>
            <span><span class="sk-place-h">${title}</span><span class="sk-place-where">${where}</span>${folder ? `<span class="sk-path">${esc(folder)}</span>` : ''}</span>
          </label>`;
    return `
      <dialog class="sk-dialog" aria-labelledby="sk-new-t">
        <h2 id="sk-new-t">Create skill</h2>
        <h3 id="sk-new-w">Where should it go?</h3>
        <div class="sk-places" role="radiogroup" aria-labelledby="sk-new-w">
          ${row('account', `<b>Account</b><span class="muted">${esc(p.account.label)}</span>`, 'In every project you open with this account', p.account.folder)}
          ${p.project ? row('project', `<b>Project</b><span class="muted">${esc(p.project.label)}</span>`, 'Only in this project, for everyone who opens it', p.project.folder) : row('project', '<b>Project</b>', 'Open a folder first to save a skill in a project', '', true)}
          ${row('local', '<b>Local</b>', 'On this computer, for all your accounts. Not in any project', p.local.folder)}
        </div>
        <p class="sk-saved">Next, a Claude chat opens with the request filled in and a line each for what, where, why, input and output. Fill in what you know and send it; Claude asks about the rest.</p>
        <div class="btns sk-dialog-btns">
          <button type="button" class="btn" data-act="skills-new-go">${icon('sparkle', 'xs')}Open chat</button>
          <button type="button" class="btn ghost" data-act="skills-new-cancel">Cancel</button>
        </div>
      </dialog>`;
  }

  // ---------- check conflicts ----------

  /** The skills that can be compared: every one that is used, the person's own first. */
  const COMPARE_ORDER = ['project', 'personal', 'enterprise', 'claudeai', 'plugin'];
  const comparable = (d) =>
    d.skills.filter((s) => s.compare).sort((a, b) => COMPARE_ORDER.indexOf(groupOf(a)) - COMPARE_ORDER.indexOf(groupOf(b)) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  /** Is there something to check: two skills to compare, at least one of them the person's own (personal or project)? */
  const canCheckConflicts = (d) => {
    const list = comparable(d);
    return list.length >= 2 && list.some((s) => groupOf(s) === 'personal' || groupOf(s) === 'project');
  };
  /** The card above the search box. */
  function conflictsCard(d, icon) {
    if (!canCheckConflicts(d)) return '';
    return `
      <section class="sk-cf-card" aria-labelledby="sk-cf-h">
        <span class="sk-cf-ico" aria-hidden="true">${icon('compare')}</span>
        <div class="sk-cf-text"><h2 id="sk-cf-h">Do your skills contradict each other?</h2><p>Pick two or more. Claude shows the rules that say opposite things and suggests a fix.</p></div>
        <button type="button" class="btn" data-act="skills-conflicts" aria-haspopup="dialog">Check conflicts</button>
      </section>`;
  }
  /** What the pop-up shows for its search and ticks. A tick stays while the search hides its skill. */
  function conflictsParts(d, esc) {
    const c = ui.conflicts;
    const all = comparable(d);
    const q = c.q.trim().toLowerCase();
    const shown = q ? all.filter((s) => `/${s.name}\n${s.description}\n${s.whenToUse}\n${sourceLabel(s)}`.toLowerCase().includes(q)) : all;
    const n = c.keys.size;
    const allOn = shown.length > 0 && shown.every((s) => c.keys.has(s.key));
    return {
      shown,
      allOn,
      ready: n >= 2,
      count: `${q ? `${count(shown.length)} shown · ` : ''}${count(n)} of ${count(all.length)} ticked${n < 2 ? ' · pick at least 2' : ''}`,
      all: `${allOn ? 'Untick' : 'Tick'} ${q ? 'shown' : 'all'}`,
      go: n >= 2 ? `Check ${count(n)} skills` : 'Check skills',
      list: shown.length
        ? shown
            .map((s) => `<label class="sk-cf-row"><input type="checkbox" data-act="skills-cf-tick" data-id="${esc(s.key)}"${c.keys.has(s.key) ? ' checked' : ''}><span class="sk-cf-name">/${esc(s.name)}</span><span class="muted">${esc(s.uploaded ? 'Uploaded' : sourceLabel(s))}</span></label>`)
            .join('')
        : '<p class="sk-cf-none">No skills match.</p>',
    };
  }
  /** Check conflicts' pop-up: which skills to compare. The rest happens in the chat that opens. */
  function conflictsDialog(d, esc, icon) {
    if (!ui.conflicts) return '';
    if (!canCheckConflicts(d)) return (ui.conflicts = null) || '';
    const can = new Set(comparable(d).map((s) => s.key));
    for (const k of [...ui.conflicts.keys]) if (!can.has(k)) ui.conflicts.keys.delete(k);
    const p = conflictsParts(d, esc);
    return `
      <dialog class="sk-dialog sk-cf" aria-labelledby="sk-cf-t">
        <h2 id="sk-cf-t">Check conflicts</h2>
        <p class="muted">Tick the skills to compare. Claude looks for rules that contradict each other. Fixes go in your own skills only.</p>
        <span class="sk-search-box">${icon('search', 'xs')}<input class="sk-search" type="search" data-act="skills-cf-search" placeholder="Search skills" aria-label="Search skills to compare" value="${esc(ui.conflicts.q)}"></span>
        <div class="sk-cf-top"><span class="muted" role="status" data-cf="count">${esc(p.count)}</span><button type="button" class="link" data-act="skills-cf-all" data-cf="all"${p.shown.length ? '' : ' disabled'}>${esc(p.all)}</button></div>
        <div class="sk-cf-list" role="group" aria-label="Skills to compare" data-scroll="skills-cf" data-cf="list">${p.list}</div>
        <p class="sk-saved">Opens a Claude chat with the request typed in. It uses your limits only when you send it, and more with many skills.</p>
        <div class="btns sk-dialog-btns">
          <button type="button" class="btn ghost" data-act="skills-cf-cancel">Cancel</button>
          <button type="button" class="btn" data-act="skills-cf-go" data-cf="go"${p.ready ? '' : ' disabled'}>${esc(p.go)}</button>
        </div>
      </dialog>`;
  }
  /** Redraws the pop-up's count and buttons, and its list after a search or Tick all, so the focus stays where it is. */
  function updateConflicts(withList) {
    const box = ui.conflicts && view && view.data && document.querySelector('.dash-body .sk-cf');
    if (!box) return;
    const p = conflictsParts(view.data, view.esc);
    const at = (k) => box.querySelector(`[data-cf="${k}"]`);
    if (withList) at('list').innerHTML = p.list;
    at('count').textContent = p.count;
    at('all').textContent = p.all;
    at('all').disabled = !p.shown.length;
    at('go').textContent = p.go;
    at('go').disabled = !p.ready;
  }
  function closeConflicts() {
    ui.conflicts = null;
    redrawAll('[data-act="skills-conflicts"]');
  }

  /**
   * The Skills buttons on the title line: Create skill and Discover skills, on every tab. The Discover button has an
   * action of its own, so a redraw never moves the keyboard from the Discover skills tab to it. It puts the cursor in the
   * search box, and lights the box up when the tab is already open.
   */
  let canDiscover = false;
  function actions(v) {
    if (v.error || !v.account) return '';
    if (v.data) canDiscover = !!v.data.canPlugins;
    const { icon } = v;
    return `<button type="button" class="btn sk-new" data-act="skills-new" aria-haspopup="dialog"${v.data ? '' : ' disabled'}>${icon('add', 'xs')}Create skill</button>${
      canDiscover ? `<button type="button" class="btn line" data-act="skills-discover">${icon('search', 'xs')}Discover skills</button>` : ''}`;
  }

  const OWN = [
    ['personal', 'Personal', "Skills in this account's own folder, and your own skills uploaded to claude.ai: ones you made, downloaded or copied."],
    ['project', 'Project', 'Skills in the open project, for everyone who opens it.'],
  ];
  /** How many skills are the person's own and the project's; a click shows only those. */
  function ownTile(d, esc) {
    const part = ([id, label, tip]) => {
      const n = d.skills.filter((s) => groupOf(s) === id).length;
      return `<button type="button" class="sk-mine" data-act="skills-own" data-id="${id}" aria-label="Show ${esc(count(n))} ${label.toLowerCase()} skill${n === 1 ? '' : 's'}" data-tip="${esc(tip)}" data-tip-wide${n ? '' : ' disabled'}><b>${count(n)}</b><span class="sk-tile-label">${label}</span></button>`;
    };
    return `
      <div class="sk-tile sk-tile-own">${OWN.map(part).join('')}</div>`;
  }

  /** The cards at the top: every skill split by its state (the parts add up to the total), the skill list's size. */
  function summary(d, esc, icon) {
    const s = d.summary;
    const bySource = SOURCE_ORDER.filter((k) => s.bySource[k])
      .map((k) => `${SOURCE[k][0]} ${count(s.bySource[k])}`)
      .join(' · ');
    const tip = `Every skill this account can use here.${bySource ? ` ${bySource}.` : ''} At the start of each session Claude reads the names of ${count(s.listed)}, with a description unless they are name only.`;
    const n = { on: s.on, 'name-only': s.nameOnly, 'user-only': s.userOnly, off: s.off };
    const part = (k, num) =>
      `<button type="button" class="sk-part${ui.state === k ? ' on' : ''}" data-act="skills-by-state" data-id="${k}" aria-pressed="${ui.state === k}" data-tip="${esc(STATE[k][1])}" data-tip-wide${num ? '' : ' disabled'}><span class="sk-dot sk-dot-${k}" aria-hidden="true"></span><b>${count(num)}</b> ${esc(STATE[k][0])}</button>`;
    return `
      <section class="sk-summary" aria-label="Summary">
        <div class="sk-tile">
          <div class="sk-tile-row">
            <div class="sk-tile-value"><b>${count(s.total)}</b><span class="sk-tile-label">Skills${info(tip, esc, icon)}</span></div>
            <div class="sk-parts" role="group" aria-label="Show skills that are">${SETTABLE.map((k) => part(k, n[k])).join('')}${s.hidden ? part('hidden', s.hidden) : ''}</div>
          </div>
          <div class="sk-split-bar" aria-hidden="true">${SETTABLE.filter((k) => n[k]).map((k) => `<span class="sk-dot-${k}" data-grow="${Number(n[k])}"></span>`).join('')}</div>
        </div>
        ${sizeTile(d, esc, icon)}
        ${ownTile(d, esc)}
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

  const share = (n, of) => (of ? Math.round((n / of) * 100) : 0);
  /** "12%", and "<1%" for a share that isn't nothing. */
  const pctText = (n, of) => (n && share(n, of) < 1 ? '<1%' : `${share(n, of)}%`);
  /**
   * The room the skill list takes: { used, budget, pct, level, size } in the account's own model, or in the size the
   * person picked when Claude Code doesn't say it. `waiting`: the size is being read for the first time.
   */
  function room(d) {
    const b = d.checks.budget;
    const own = d.checks.context || {};
    const ready = own.state === 'ready';
    const ctx = ui.context || d.checks.contextWindow;
    const budget = ready ? own.budget : b.budgets[ctx] || b.budgets['200k'];
    const pct = share(b.used, budget);
    const level = pct >= 100 ? 'max' : pct >= 90 ? 'hot' : pct >= 75 ? 'warm' : '';
    if (own.state === 'reading' && !b.fixed) return { used: b.used, budget: 0, pct: 0, level: '', ctx, size: '', waiting: true };
    return { used: b.used, budget, pct, level, ctx, size: ready ? tokens(own.tokens) : CONTEXT_LABEL[ctx], model: ready ? own.model : '' };
  }
  const meter = (r, label) =>
    `<div class="sk-meter${r.level ? ' ' + r.level : ''}" role="meter" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(r.pct, 100)}"><span data-pct="${Math.min(r.pct, 100)}"></span></div>`;

  /** Who the room goes to: skills you can change first, then the read-only kinds (pale shades of the same lilac). */
  const ROOM_GROUPS = [
    ['yours', 'Yours', ['personal', 'project'], 'Personal and project skills. You can set them to Name only or Off, or shorten them.'],
    ['company', 'Company', ['enterprise'], 'Set up by your organization. Read only here.'],
    ['plugin', 'Plugins', ['plugin'], 'Come with installed plugins. Change them in Claude Code with /plugin.'],
    ['claudeai', 'claude.ai', ['claudeai'], 'Synced from your claude.ai account. Read only here.'],
  ];
  function roomParts(d, r) {
    const by = d.checks.budget.bySource || {};
    const parts = ROOM_GROUPS.map(([id, label, sources, tip]) => ({ id, label, tip, chars: sources.reduce((n, s) => n + (by[s] || 0), 0) })).filter((p) => p.chars > 0);
    // Each part's share of the room; when the list is over, they are scaled down to fill the bar exactly.
    const scale = r.used > r.budget ? r.budget / r.used : 1;
    for (const p of parts) p.width = r.budget ? Math.round((p.chars / r.budget) * scale * 1000) / 10 : 0;
    // Each part's % of the room, rounded so that together they make the total shown above the bar.
    const exact = parts.map((p) => (r.budget ? (p.chars / r.budget) * 100 : 0));
    parts.forEach((p, i) => (p.share = Math.floor(exact[i])));
    let left = r.pct - parts.reduce((n, p) => n + p.share, 0);
    for (const i of exact.map((x, i) => i).sort((a, b) => (exact[b] % 1) - (exact[a] % 1))) {
      if (left <= 0) break;
      parts[i].share++;
      left--;
    }
    return parts;
  }
  /** The Checks card's meter, split by who the room goes to, with a legend. */
  function stackedMeter(d, r, esc) {
    const parts = roomParts(d, r);
    if (parts.length < 2) return meter(r, 'Room in the skill list');
    const share = (p) => p.share;
    const tip = (p) => `${p.label}: about ${count(p.chars)} characters, ${p.share}% of the room.${r.pct > 100 ? ' The bar shows each part shrunk to fit, because the list is over its room.' : ''} ${p.tip}`;
    const bar = parts.map((p) => `<span class="sk-room-part sk-room-${esc(p.id)}" data-pct="${esc(p.width)}" data-tip="${esc(tip(p))}" data-tip-wide></span>`).join('');
    const key = parts.map((p) => `<span class="sk-room-key" data-tip="${esc(tip(p))}" data-tip-wide><i class="sk-room-dot sk-room-${esc(p.id)}"></i>${esc(p.label)} <span class="muted">${share(p)}%</span></span>`).join('');
    return `<div class="sk-meter sk-meter-split" role="meter" aria-label="Room in the skill list" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(r.pct, 100)}">${bar}</div><div class="sk-room-keys">${key}</div>`;
  }
  function roomTip(d, r) {
    const b = d.checks.budget;
    const of = b.fixed ? 'the fixed budget set with SLASH_COMMAND_TOOL_CHAR_BUDGET' : `${Math.round(b.fraction * 1000) / 10}% of ${r.model ? `${r.model}'s` : 'a'} ${r.size} context`;
    if (r.waiting) return 'Claude Code is being asked which model this account starts with and how big its context is.';
    return `About ${count(r.used)} of ${count(r.budget)} characters (${of}). Claude reads this list of skill names and descriptions in every session. When it is over, Claude Code drops the descriptions of the skills you use least.`;
  }

  function sizeTile(d, esc, icon) {
    if (!d.checks) return '';
    const r = room(d);
    return `
      <div class="sk-tile">
        <div class="sk-tile-row">
          <div class="sk-tile-value"><b>${r.waiting ? '…' : `${esc(r.pct)}%`}</b><span class="sk-tile-label">Skill list size${info(roomTip(d, r), esc, icon)}</span></div>
          <span class="sk-of">${chars(r.used)}${r.waiting ? '' : ` of ${chars(r.budget)}`} characters · <button type="button" class="link" data-act="skills-tab" data-id="checks">Details</button></span>
        </div>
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

  /** The right of the card's header: "Opus 5.5 · 1M tokens" as Claude Code says it, or a size to pick when it doesn't. */
  function contextPart(d, r, opt, esc, icon) {
    const state = (d.checks.context || {}).state;
    if (r.waiting) return '<span class="sk-ctx">Reading the context size…</span>';
    if (r.model) {
      return `<span class="sk-ctx"><span class="sk-ctx-model">${esc(r.model)} · ${esc(r.size)}</span>${info('The model this account starts with and its context size, as Claude Code reports them. A project or a session that uses another model can have a different size.', esc, icon)}</span>`;
    }
    const why = state === 'signed-out' ? "This account isn't signed in, so Claude Code can't say its context size. Pick the size to estimate with." : "Claude Code didn't say this account's context size. Pick the size to estimate with; /context in a session shows it.";
    return `<span class="sk-ctx"><label class="sk-ctx">Your choice: <select class="sk-select" data-act="skills-context" aria-label="Context window size, your choice">${Object.keys(CONTEXT_LABEL).map(opt).join('')}</select></label>${info(why, esc, icon)}</span>`;
  }

  /** How full the list would be with the account's other models; they are read only once this is opened. */
  function otherModels(d, b, esc, icon) {
    if ((d.checks.context || {}).state !== 'ready') return '';
    const open = !!(view && view.account && ui.models[view.account.id]);
    const o = d.checks.others;
    const list = !open
      ? ''
      : !o || o.state === 'reading'
        ? '<p class="sk-check-sub">Reading the other models…</p>'
        : o.state !== 'ready' || !o.list.length
          ? '<p class="sk-check-sub">Claude Code didn\u2019t report any other models.</p>'
          : `<ul class="sk-check-list">${o.list.map((m) => `<li><span class="sk-ctx-name">${esc(m.model)}</span><span class="muted">${esc(tokens(m.tokens))} · the list takes ${esc(pctText(b.used, m.budget))} of ${esc(count(m.budget))} characters</span></li>`).join('')}</ul>`;
    return `<div class="sk-models"><button type="button" class="sk-models-btn${open ? ' open' : ''}" data-act="skills-models" data-id="" aria-expanded="${open}">${icon('chevron-right', 'xs')}Other models</button>${list}</div>`;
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
      ? `<p class="sk-check-sub">Biggest entries</p><ul class="sk-check-list">${b.top.map((t) => `<li>${go(t.key)}<span class="muted">${esc(count(t.chars))} characters${r.waiting ? '' : ` · ${esc(pctText(t.chars, r.budget))} of the room`}</span></li>`).join('')}</ul>`
      : '';
    const roomCard = `
      <section class="sk-check-card" aria-labelledby="sk-room-h">
        <div class="sk-check-head">
          <h2 id="sk-room-h">Room in the skill list</h2>
          <span class="dash-spacer"></span>
          ${b.fixed ? '' : contextPart(d, r, opt, esc, icon)}
        </div>
        <p class="sk-room"><b>${r.waiting ? '…' : `${esc(r.pct)}%`}</b> <span class="muted">about ${esc(count(r.used))}${r.waiting ? '' : ` of ${esc(count(r.budget))}`} characters, ${count(b.entries)} skill${b.entries === 1 ? '' : 's'} listed</span></p>
        ${stackedMeter(d, r, esc)}
        ${roomNotes.map((n) => `<p class="sk-callout${over ? ' warn' : ''}">${icon(over ? 'alert' : 'info', 'xs')}<span>${esc(n)}</span></p>`).join('')}
        ${top}
        ${b.fixed ? '' : otherModels(d, b, esc, icon)}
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

  /** All skills | Checks | Share skills (with two or more accounts) | Discover skills. The host only reads the other accounts while Share skills shows. */
  function tabs(d, esc) {
    const tab = (id, label, n) =>
      `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="skills-tab" data-id="${esc(id)}" aria-selected="${ui.tab === id}">${esc(label)}${n ? `<span class="sk-tab-count">${esc(count(n))}</span>` : ''}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Skills views">${tab('all', 'All skills', d.skills.length)}${tab('checks', 'Checks', d.checks ? d.checks.count : 0)}${d.canShare === false ? '' : tab('across', 'Share skills')}${d.canPlugins ? tab('discover', 'Discover skills') : ''}</div>`;
  }

  /** The Skill runs cell: uses in the window and when it last ran; who started it in the tooltip. */
  function usedCell(s, d, esc) {
    if (!d.usage || !d.usage.available) return '';
    if (!d.usage.ready) return '<td class="sk-used"><span class="faint">…</span></td>';
    const u = s.usage;
    if (!u) return `<td class="sk-used"><span class="faint" data-tip="${esc(`Runs of /${s.name} count for the copy that is used.`)}" data-tip-wide>—</span></td>`;
    const when = u.last ? ago(u.last) : '';
    const tip = u.last ? `${split(u)} in the last ${d.usage.days} days.${apps(u) ? ` ${apps(u)}.` : ''} Last run ${date(u.last, Date.now())} at ${clock(u.last)}, by ${WHO[u.lastBy] || 'you'}.` : 'No runs found in the Claude Code sessions saved on this computer.';
    return `<td class="sk-used"><span class="sk-used-n${u.uses ? '' : ' faint'}" data-tip="${esc(tip)}" data-tip-wide>${u.uses ? count(u.uses) : 'No runs'}</span><span class="sk-used-when">${esc(when)}</span></td>`;
  }

  const num = (d, id) => d.skills.filter((s) => id === 'all' || (id === 'command' ? s.kind === 'command' : groupOf(s) === id)).length;
  /** The source filters that show something else than the whole list; with none of them there is no row of filters. */
  function filtersOf(d) {
    const some = [...d.sources, ...(d.hasCommands ? ['command'] : [])].filter((id) => num(d, id) < d.skills.length);
    return some.length ? ['all', ...some] : [];
  }

  function toolbar(d, esc, icon) {
    const chip = (id, label) =>
      `<button type="button" class="sk-chip${ui.source === id ? ' on' : ''}" data-act="skills-source" data-id="${esc(id)}" aria-pressed="${ui.source === id}">${esc(label)} <span class="sk-chip-n">${count(num(d, id))}</span></button>`;
    const chips = filtersOf(d).map((k) => chip(k, { all: 'All sources', plugin: 'Plugins', command: 'Commands' }[k] || SOURCE[k][0])).join('');
    const states = ['all', 'on', 'name-only', 'user-only', 'off', ...(d.summary.hidden ? ['hidden'] : [])];
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    return `
      <div class="sk-toolbar">
        <span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="skills-search" placeholder="Search skills" aria-label="Search skills by name or description" value="${esc(ui.q)}" spellcheck="false"></span>
        ${chips && `<div class="sk-chips" role="group" aria-label="Source">${chips}</div>`}
        <div class="sk-filters"><select class="sk-select" data-act="skills-state" aria-label="State">${states.map((v) => opt(v, v === 'all' ? 'All states' : STATE[v][0], ui.state)).join('')}</select>
        <select class="sk-select" data-act="skills-sort" aria-label="Sort by">${Object.entries(SORTS).map(([v, l]) => opt(v, `Sort: ${l}`, ui.sort)).join('')}</select></div>
      </div>`;
  }

  function rows(list, d, esc, icon) {
    if (!list.length) {
      return `<div class="sk-none"><p>No skills match.</p><button type="button" class="link" data-act="skills-clear">Clear search and filters</button></div>`;
    }
    const row = (s, inGroup) => {
        const sel = s.key === ui.selected;
        const label = `/${s.name}, ${sourceLabel(s)}, runs it: ${RUNS[s.invokedBy] || ''}, ${(STATE[s.state] || [s.state])[0]}`;
        // Under a group's header its name isn't repeated in every row.
        const from = [inGroup && sourceLabel(s) === inGroup ? '' : sourceLabel(s), onlyBy(s)].filter(Boolean).join(' · ');
        const note = s.hiddenBy
          ? `<span class="sk-note">${icon('info', 'xs')}Hidden by the ${esc((SOURCE[s.hiddenBy.kind === 'command' ? 'command' : s.hiddenBy.source] || [s.hiddenBy.source])[0].toLowerCase())} copy</span>`
          : '';
        return `
          <tr class="sk-row${sel ? ' on' : ''}${s.state === 'hidden' || s.state === 'off' ? ' dim' : ''}" data-key="${esc(s.key)}" aria-selected="${sel}">
            <td class="sk-c-tick">${canSet(s) ? `<input type="checkbox" data-act="skills-tick" data-id="${esc(s.key)}" aria-label="Tick /${esc(s.name)}"${ui.checked.has(s.key) ? ' checked' : ''}>` : ''}</td>
            <td class="sk-c-name">
              ${sourceIcon(s, d, esc, icon)}
              <button type="button" class="sk-name" data-act="skills-pick" data-id="${esc(s.key)}" aria-label="${esc(label)}" aria-current="${sel}">/${esc(s.name)}</button>
              ${from ? `<div class="sk-from">${esc(from)}</div>` : ''}
              <div class="sk-desc">${esc(s.description) || '<span class="faint">No description</span>'}</div>
              ${note}${flags(s, esc, icon)}
            </td>
            ${usedCell(s, d, esc)}
            <td>${stateControl(s, esc, icon)}</td>
          </tr>`;
    };
    const runs = d.usage && d.usage.available;
    const gs = groups(list);
    const body = gs
      ? gs
          .map((g) => {
            const open = isOpen(g.id);
            // A closed group says which of its skills the details are of.
            const picked = !open && g.skills.find((s) => s.key === ui.selected);
            return `
        <tbody class="sk-group">
          <tr><th class="sk-group-head" scope="rowgroup" colspan="${runs ? 4 : 3}"><button type="button" class="sk-group-btn${picked ? ' has-on' : ''}" data-act="skills-group" data-id="${esc(g.id)}" aria-expanded="${open}">${icon('chevron-right', 'xs')}${sourceIcon({ ...g.skills[0], kind: 'skill' }, d, esc, icon)}<span>${esc(g.label)}</span><span class="sk-chip-n">${count(g.skills.length)}</span>${picked ? `<span class="sk-group-on">/${esc(picked.name)} is open</span>` : ''}</button></th></tr>
          ${open ? g.skills.map((s) => row(s, g.label)).join('') : ''}
        </tbody>`;
          })
          .join('')
      : `<tbody>${list.map((s) => row(s, '')).join('')}</tbody>`;
    return `
      <table class="sk-table">
        <thead><tr><th scope="col" class="sk-c-tick">${tickAll(onScreen(list), esc)}</th><th scope="col">Skill</th>${runs ? `<th scope="col" class="sk-th-used"><span class="sk-th-label">Runs${info(`In the last ${d.usage.days} days. ${RUNS_TIP}`, esc, icon)}</span></th>` : ''}<th scope="col">State</th></tr></thead>
        ${body}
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
      return s.lockText ? `<p class="sk-callout">${icon('info', 'xs')}<span>${esc(s.lockText)}${s.uploaded && s.review === 'report' ? ' Review gives a report only.' : ''}</span></p>` : '';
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
      <section class="sk-stateblock" aria-label="State">
        <h3>State</h3>
        <div class="sk-seg" role="group" aria-label="State">${seg}</div>
        ${why}
        <div class="sk-scopes" role="radiogroup" aria-label="Save for">${radio('account')}${radio('project')}</div>
        <p class="sk-saved">Saved in ${esc(file)}. Claude Code sessions you start from now on use it.</p>
      </section>`;
  }

  /** What a plugin skill's plugin can do here: turn off, uninstall (asks first, naming everything that goes), or who to ask. */
  function pluginBlock(s, d, esc, icon) {
    if (!d.canPlugins || !s.pluginControl) return '';
    if (s.pluginControl !== 'yes') {
      const text = s.pluginControl === 'company' ? "Your company added this plugin, so it can't be removed here." : 'This plugin comes from claude.ai. Turn it off in your claude.ai settings.';
      return `<p class="sk-callout">${icon('info', 'xs')}<span>${esc(text)}</span></p>`;
    }
    const all = d.skills.filter((x) => x.source === 'plugin' && x.plugin === s.plugin);
    const name = s.pluginLabel || s.plugin;
    const busy = ui.pluginBusy ? ' disabled' : '';
    let question = '';
    if (ui.uninstall === s.key) {
      const short = all.map((x) => x.name.split(':').pop());
      const p = s.pluginParts || {};
      const more = [p.agents ? `${count(p.agents)} agent${p.agents === 1 ? '' : 's'}` : '', p.hooks ? 'its hooks' : '', p.connectors ? 'its connectors' : ''].filter(Boolean);
      question = `
      <dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="uninstall" aria-labelledby="sk-un-t">
        <h2 id="sk-un-t" class="bad">${icon('alert', 'sm')}<span>Uninstall the ${esc(name)} plugin from ${s.pluginHere === 'project' ? 'this project' : esc(view.account.label)}?</span></h2>
        <p>This removes everything that came with it:</p>
        <ul><li>${count(all.length)} skill${all.length === 1 ? '' : 's'}: ${esc(short.slice(0, 5).join(', '))}${short.length > 5 ? ` and ${count(short.length - 5)} more` : ''}</li>${more.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
        <p class="muted">${s.pluginHere === 'project' ? "It is also taken out of the project's settings." : 'Other accounts keep it.'} Its saved data is kept. You can install it again in Discover plugins.</p>
        <div class="btns sk-dialog-btns">
          <button type="button" class="btn ghost" data-act="skills-plugin-cancel" data-cancel>Cancel</button>
          <button type="button" class="btn ghost" data-act="skills-plugin" data-do="disable" data-id="${esc(s.key)}"${busy}>Turn off instead</button>
          <button type="button" class="btn remove" data-act="skills-plugin" data-do="uninstall" data-id="${esc(s.key)}"${busy}>Uninstall</button>
        </div>
      </dialog>`;
    }
    return `
      <section class="sk-plugin" aria-label="${esc(name)} plugin">
        <h3>${esc(name)} plugin</h3>
        <p class="muted">A plugin's skills are turned off or removed together.</p>
        <div class="btns">
          <button type="button" class="btn ghost" data-act="skills-plugin" data-do="disable" data-id="${esc(s.key)}"${busy}>${ui.pluginBusy ? 'Working…' : 'Turn off plugin'}</button>
          <button type="button" class="btn ghost sk-delete" data-act="skills-plugin-ask" data-id="${esc(s.key)}"${busy}>${icon('trash', 'xs')}Uninstall plugin</button>
        </div>
      </section>${question}`;
  }

  /** Delete for a personal skill: asks first, naming the accounts that lose it (data.removing, from the host). */
  function removeBlock(s, d, esc, icon) {
    const r = d.removing;
    if (!r || r.key !== s.key) return '';
    const many = r.labels.length > 1;
    const what = r.stays ? 'Its folder is linked from another place and stays there.' : 'Its folder goes to the Trash, so you can put it back.';
    const btn = (all, label, main) => `<button type="button" class="btn ${main ? 'remove' : 'ghost sk-delete'}" data-act="skills-remove" data-do="${all ? 'all' : 'here'}" data-id="${esc(s.key)}">${esc(label)}</button>`;
    return `
      <dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="delete" aria-labelledby="sk-rm-t">
        <h2 id="sk-rm-t" class="bad">${icon('alert', 'sm')}<span>Delete /${esc(s.name)}${many ? '' : ` from ${esc(view.account.label)}`}?</span></h2>
        ${many ? `<p>${count(r.labels.length)} accounts use this one copy: ${esc(r.labels.join(', '))}.${r.here ? '' : ' Deleting it takes it out of all of them.'}</p>` : ''}
        <p class="muted">${r.here ? `Only ${esc(view.account.label)}: the other accounts keep it. All accounts: ${what.charAt(0).toLowerCase()}${what.slice(1)}` : what}${s.onClaude ? ' The copy on claude.ai stays.' : ''}</p>
        <div class="btns sk-dialog-btns">
          <button type="button" class="btn ghost" data-act="skills-remove-cancel" data-cancel>Cancel</button>
          ${canSet(s) && s.state !== 'off' ? `<button type="button" class="btn ghost" data-act="skills-remove-off" data-id="${esc(s.key)}">Turn off instead</button>` : ''}
          ${r.here ? btn(true, 'All accounts') + btn(false, `Only ${view.account.label}`, true) : btn(true, many ? 'Delete from all' : 'Delete', true)}
        </div>
      </dialog>`;
  }

  /** Use in chat for a skill the active account doesn't have: copy it there, use that account's own, or switch (data.using). */
  function useBlock(s, d, esc, icon) {
    const u = d.using;
    if (!u || u.key !== s.key) return '';
    const own = view.account.label;
    const text = {
      missing: `Chats run on your active account, and ${u.label} doesn't have this skill.`,
      none: `Chats run on your active account, and ${u.label} doesn't have this skill. It comes with ${own}, so it can't be copied.`,
      differs: `Chats run on your active account, and ${u.label} has a different version of this skill.`,
      off: `Chats run on your active account, and this skill is turned off in ${u.label}.`,
    }[u.state];
    const name = `/${s.name.split(':').pop()}`;
    const title = { missing: `How do you want to use ${name}?`, differs: `Which ${name} do you want to use?` }[u.state] || (u.canSwitch ? `Switch to ${own} to use ${name}?` : `${name} can't be used in ${u.label}`);
    const btn = (how, label, main) => `<button type="button" class="btn${main ? '' : ' ghost'}" data-act="skills-use-how" data-do="${how}" data-id="${esc(s.key)}">${esc(label)}</button>`;
    const first = u.state === 'missing' ? btn('copy', `Copy to ${u.label}`, true) : u.state === 'differs' ? btn('theirs', `Use ${u.label}'s`, true) : '';
    return `
      <dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="use" aria-labelledby="sk-use-t">
        <h2 id="sk-use-t">${icon('question', 'sm')}<span>${esc(title)}</span></h2>
        <p>${esc(text)}</p>
        ${u.canSwitch ? `<p class="muted">If you switch to ${esc(own)}, click Use in chat again after that.</p>` : ''}
        <div class="btns sk-dialog-btns">${btn('cancel', 'Cancel').replace('<button', '<button data-cancel')}${u.canSwitch ? btn('switch', `Switch to ${own}`, !first) : ''}${first}</div>
      </dialog>`;
  }

  /** Where the skill is, each place with its own buttons: this computer, and claude.ai for the person's own skills. */
  function placesBlock(s, d, esc, icon) {
    const question = s.canRemove && d.canRemove && d.removing && d.removing.key === s.key ? removeBlock(s, d, esc, icon) : s.canUpload && d.uploading && d.uploading.key === s.key ? uploadBlock(s, d, esc, icon) : '';
    const del = (attrs, label) => `<button type="button" class="btn ghost sk-delete" ${attrs} aria-label="${esc(label)}">`;
    const short = s.name.split(':').pop();
    const there = `Opens your skills on claude.ai in the browser. Sign in there as ${view.account.label}, open the menu of ${short} and choose Delete. ${s.uploaded ? 'Then click Refresh at the top.' : 'The copy on this computer stays.'}`;
    const note = s.uploaded ? 'Synced from claude.ai' : s.symlink ? 'Linked folder' : '';
    const cloud = s.onClaude
      ? `<div><b>claude.ai</b><span class="muted">Uploaded</span></div>
          <span data-tip="${esc(there)}" data-tip-wide>${del('data-act="skills-uploads"', 'Delete from claude.ai')}${icon('open-external', 'xs')}Delete</button></span>`
      : s.canUpload
        ? `<div><b>claude.ai</b><span class="muted">${d.signedOut || (d.sync && d.sync.at) ? 'Not there at the last sync' : 'Not there yet'}</span></div>
          <span data-tip="Shows the steps first. Nothing is uploaded until you do it on claude.ai." data-tip-wide><button type="button" class="btn ghost" data-act="skills-upload-ask" data-id="${esc(s.key)}" aria-label="Upload to claude.ai">${icon('cloud', 'xs')}Upload</button></span>`
        : '';
    return `
      <section class="sk-plugin sk-places" aria-label="Where it is">
        <h3>Where it is</h3>
        <div class="sk-at">
          <div><b>This computer</b>${note ? `<span class="muted">${note}</span>` : ''}<span class="sk-path muted" data-tip-trunc>${esc(s.folder)}</span></div>
          <button type="button" class="btn ghost" data-act="skills-reveal" data-id="${esc(s.key)}" aria-label="Show the folder">${icon('folder', 'xs')}Show</button>
          ${s.canRemove && d.canRemove ? `${del(`data-act="skills-remove-ask" data-id="${esc(s.key)}"`, 'Delete from this computer')}${icon('trash', 'xs')}Delete</button>` : ''}
        </div>
        ${cloud ? `<div class="sk-at">${cloud}</div>` : ''}
      </section>${question}`;
  }

  /** Next to the count: when claude.ai skills were last synced. */
  const syncLine = (v) => {
    const o = v.data.sync;
    if (!o) return '';
    if (toGet(v.data)) return ` · <span class="sk-sync">claude.ai skills not downloaded yet · <button type="button" class="link" data-act="refresh" data-id="get">Get them now</button></span>`;
    const when = !o.at ? 'claude.ai not synced yet' : `claude.ai synced ${dayStart(o.at) === dayStart(Date.now()) ? 'today' : date(o.at, Date.now())}, ${clock(o.at)}`;
    return ` · <span class="sk-sync"${o.at ? '' : ' data-tip="Refresh downloads them. If this stays, update Claude Code." data-tip-wide'}>${v.esc(when)}</span>`;
  };

  /** Upload to claude.ai: what to fix first, the steps, or where the ZIP is (data.uploading, from the host). */
  function uploadBlock(s, d, esc, icon) {
    const u = d.uploading;
    const steps = '<b>+</b>, <b>Create skill</b>, <b>Upload a skill</b>';
    const close = (label) => `<button type="button" class="btn ghost" data-act="skills-upload-cancel" data-cancel>${label}</button>`;
    const warn = (label, text) => `<p class="sk-callout warn">${icon('alert', 'xs')}<span><b>${esc(label)}.</b> ${esc(text)}</span></p>`;
    const block = (title, body) => `
      <dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="upload-${u.problems.length ? 'fix' : u.zip ? 'ready' : 'ask'}" aria-labelledby="sk-up-t">
        <h2 id="sk-up-t">${icon(u.problems.length ? 'alert' : u.zip ? 'check' : 'question', 'sm')}<span>${esc(title)}</span></h2>
        ${body}
      </dialog>`;
    if (u.problems.length) {
      return block('Fix this before you upload', `${u.problems.map((p) => warn(p.label, p.text)).join('')}
        <div class="btns sk-dialog-btns">${close('Cancel')}<button type="button" class="btn ghost" data-act="skills-open" data-id="${esc(s.key)}" aria-label="Open SKILL.md">${icon('open-external', 'xs')}Open</button>${s.review ? `<button type="button" class="btn" data-act="skills-review" data-id="${esc(s.key)}">${icon('book', 'xs')}Review</button>` : ''}</div>`);
    }
    if (u.zip) {
      return block(`${u.zip} is ready`, `<p>It's in ${esc(u.folder)}. On claude.ai, signed in as ${esc(view.account.label)}, choose ${steps} and pick it.</p>
        <p class="muted">${d.sync ? 'After that, click Done, then Refresh at the top to see it here.' : 'The skill shows as uploaded here the next time Claude Code syncs.'}</p>
        <div class="btns sk-dialog-btns">${close('Done')}<button type="button" class="btn ghost" data-act="skills-uploads">${icon('open-external', 'xs')}Open claude.ai</button><button type="button" class="btn" data-act="skills-upload-show">${icon('folder', 'xs')}Show ZIP</button></div>`);
    }
    const files = `${u.files === 1 ? 'Only SKILL.md goes' : `All ${count(u.files)} files go`} in the ZIP.${u.skipped ? ` ${count(u.skipped)} link${u.skipped === 1 ? '' : 's'} to other places ${u.skipped === 1 ? 'is' : 'are'} left out.` : ''}`;
    return block(`Upload /${s.name} to claude.ai?`, `${u.failed ? warn("The ZIP couldn't be made", 'Check that your Downloads folder can be written to, then try again.') : ''}
        <ol class="sk-steps">
          <li>Account Hub packs the skill into <b>${esc(u.name)}.zip</b> in your Downloads folder.</li>
          <li>claude.ai opens in your browser. Sign in there as <b>${esc(view.account.label)}</b>.</li>
          <li>Choose ${steps}, then pick the ZIP.</li>
        </ol>
        ${u.private.length ? warn('Look at these first', `They may hold a password or key: ${u.private.join(', ')}${u.privateMore ? ` and ${u.privateMore} more` : ''}.`) : ''}
        <p class="muted">${files}</p>
        <div class="btns sk-dialog-btns">${close('Cancel')}<button type="button" class="btn" data-act="skills-upload" data-id="${esc(s.key)}">Make ZIP and open claude.ai</button></div>`);
  }

  /** Installed plugins that are turned off have no skills in the list: named here, with a way back. */
  function pluginsOff(d, esc) {
    if (!d.pluginsOff || !d.pluginsOff.length) return '';
    return `<p class="sk-off-plugins"><span class="muted">Turned off:</span> ${d.pluginsOff
      .map((p) => `<span>${esc(p.label)} plugin <button type="button" class="link" data-act="skills-plugin" data-do="enable" data-id="${esc(p.id)}" aria-label="Turn on the ${esc(p.label)} plugin"${ui.pluginBusy ? ' disabled' : ''}>Turn on</button></span>`)
      .join('')}</p>`;
  }

  function lastUsed(s, d, esc) {
    if (!d.usage || !d.usage.available || !d.usage.ready || !s.usage) return '';
    const u = s.usage;
    const text = u.last
      ? `${date(u.last, Date.now())}, ${clock(u.last)} · ${count(u.uses)} time${u.uses === 1 ? '' : 's'} in ${d.usage.days} days`
      : 'No runs found in the sessions saved on this computer';
    const by = u.uses ? `<div class="muted">${esc(split(u))}</div>${apps(u) ? `<div class="muted">${esc(apps(u))}</div>` : ''}` : '';
    return `<dt>Last used</dt><dd>${esc(text)}${by}</dd>`;
  }

  function details(s, d, esc, icon) {
    if (!s) return '';
    const row = (k, v) => `<dt>${esc(k)}</dt><dd>${v}</dd>`;
    const src = `${badge(s, esc)}${s.nested ? ` <span class="muted">in ${esc(s.nested)}</span>` : ''}`;
    const lines = `${count(s.lines)} line${s.lines === 1 ? '' : 's'}`;
    const size = s.kind === 'command' ? lines : `${lines}${s.files ? ` · ${count(s.files)} more file${s.files === 1 ? '' : 's'}` : ''}`;
    const why = s.why.length ? `<ul class="sk-why">${s.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
    const notes = [];
    if (s.hiddenBy) {
      const by = (SOURCE[s.hiddenBy.kind === 'command' ? 'command' : s.hiddenBy.source] || [s.hiddenBy.source])[0].toLowerCase();
      notes.push(`Claude Code uses the ${esc(by)} copy of /${esc(s.hiddenBy.name)} instead of this one.`);
    }
    const problems = (s.problems || []).map((p) => `<p class="sk-callout ${esc(p.level)}">${icon(LEVEL_ICON[p.level], 'xs')}<span><b>${esc(p.label)}.</b> ${esc(p.text)}</span></p>`).join('');
    const safety = (s.safety || []).map((x) => `<div class="sk-safety${x.off ? ' off' : ''}"><p class="sk-safety-h">${icon('alert', 'xs')}${esc(x.label)}</p><p>${esc(x.text)}</p></div>`).join('');
    const file = s.kind === 'command' ? 'the file' : 'SKILL.md';
    return `
      <aside class="sk-details" aria-label="Details for /${esc(s.name)}">
        <div class="cn-head sk-head"><h2>/${esc(s.name)}</h2><button type="button" class="icon-btn" data-act="skills-close" aria-label="Close details">${icon('close', 'xs')}</button></div>
        ${s.description ? `<p class="sk-full">${esc(s.description)}</p>` : '<p class="sk-full faint">No description.</p>'}
        ${s.whenToUse ? `<p class="sk-when"><b>When to use:</b> ${esc(s.whenToUse)}</p>` : ''}
        <div class="btns sk-top">
          <span data-tip="${esc(s.chatBlock || (s.chatOn ? `Chats run on ${s.chatOn}. If it doesn't have this skill, you can copy it there or switch accounts.` : '') || `Opens a Claude chat with /${s.name} typed in. Nothing is sent until you send it.`)}" data-tip-wide><button type="button" class="btn" data-act="skills-use" data-id="${esc(s.key)}"${s.chatBlock ? ' disabled' : ''}>${icon('sparkle', 'xs')}Use in chat</button></span>
          ${s.review ? `<span data-tip="${esc(`Opens a Claude chat that reviews this skill: problems, what's missing and what can go. ${s.review === 'edit' ? 'It changes only what you pick.' : ''} Nothing is sent until you send it.`.replace('  ', ' '))}" data-tip-wide><button type="button" class="btn ghost" data-act="skills-review" data-id="${esc(s.key)}">${icon('book', 'xs')}Review</button></span>` : ''}
          <button type="button" class="btn ghost" data-act="skills-open" data-id="${esc(s.key)}" data-tip="Opens ${file} in the editor." aria-label="Open ${file}">${icon('open-external', 'xs')}Open</button>
        </div>
        ${useBlock(s, d, esc, icon)}
        <dl class="sk-dl">
          ${row('Source', src)}
          ${row('Runs it', esc(RUNS[s.invokedBy] || ''))}
          ${canSet(s) ? '' : row('State', `${statePill(s, esc)}${why}`)}
          ${s.allowedTools.length ? row('Allowed tools', `<span class="sk-tools">${esc(s.allowedTools.join(', '))}</span>`) : ''}
          ${s.details.map(([k, v]) => row(k, esc(v))).join('')}
          ${lastUsed(s, d, esc)}
          ${row('Size', esc(size))}
        </dl>
        ${s.source === 'plugin' && d.canPlugins && s.pluginControl ? pluginBlock(s, d, esc, icon) : stateBlock(s, esc, icon, why)}
        ${notes.map((n) => `<p class="sk-callout">${icon('info', 'xs')}<span>${n}</span></p>`).join('')}
        ${problems}${safety}
        ${s.review === 'report' && !s.uploaded ? `<p class="sk-callout">${icon('info', 'xs')}<span>Review gives a report only. It doesn't change a plugin's files.</span></p>` : ''}
        ${placesBlock(s, d, esc, icon)}
      </aside>`;
  }

  function empty(d, v) {
    const { esc, icon } = v;
    // Nothing found is only an answer when everything could be read and claude.ai's skills have come.
    if (d.errorCount) {
      return `<div class="dash-empty"><p class="err-text" data-tip="${esc(d.errors.join('; '))}" data-tip-wide>Some skill folders or settings couldn't be read, so the list is empty.</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    }
    if (d.sync && !d.sync.at && d.sync.busy) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Downloading your claude.ai skills…</p></div>`;
    if (toGet(d)) {
      return `
      <div class="dash-empty sk-empty">
        <span class="dash-empty-icon" aria-hidden="true">${icon('sparkle', '')}</span>
        <p><b>Your claude.ai skills aren't on this computer yet.</b></p>
        <p>Claude Code downloads them when you start a chat. You can also get them now.</p>
        <div class="btns"><button type="button" class="btn" data-act="refresh" data-id="get">Get them now</button>${newSkillBtn(esc, icon)}</div>
      </div>`;
    }
    return `
      <div class="dash-empty sk-empty">
        <span class="dash-empty-icon" aria-hidden="true">${icon('sparkle', '')}</span>
        <p><b>No skills for ${esc(v.account.label)} yet.</b></p>
        <p>A skill is a folder with a SKILL.md file that teaches Claude a task. Put one in <code>${esc(d.personalFolder)}</code> for this account, or in <code>.claude/skills</code> in a project to share it with everyone who opens the project.</p>
        ${d.hasWorkspace ? '' : '<p>Open a folder to see its project skills here too.</p>'}
        <div class="btns">${newSkillBtn(esc, icon)}<button type="button" class="btn ghost" data-act="skills-docs">${icon('book', 'xs')}What are skills?</button></div>
      </div>`;
  }

  /** The table and details, for the current filters. Picks the first skill shown when the selected one is gone, unless the details were closed. */
  function listAndDetails(v) {
    const list = visible(v.data);
    if (!list.some((s) => s.key === ui.selected)) {
      ui.selected = ui.shut ? '' : (onScreen(list)[0] || { key: '' }).key;
      ui.auto = true; // opened by itself: a first click on it doesn't close it
    }
    const sel = list.find((s) => s.key === ui.selected) || null;
    const shown = list.length === v.data.skills.length ? `${count(list.length)} skills` : `${count(list.length)} of ${count(v.data.skills.length)} skills`;
    return {
      list: `<div class="sk-count" role="status">${esc0(shown)}${allGroups(list)}${signedOut(v)}${syncLine(v)}</div>${bulkBar(list, v.esc)}<div class="sk-table-wrap" data-scroll="skills-table">${rows(list, v.data, v.esc, v.icon)}</div>`,
      details: details(sel, v.data, v.esc, v.icon),
    };
  }
  /** Claude Code never downloaded this account's claude.ai skills here, and asking it to hasn't failed. */
  const toGet = (d) => !!d.sync && !d.sync.at && !d.sync.busy && !d.sync.tried;
  /** Next to the count: the account is signed out, and when its claude.ai skills were last updated. */
  const signedOut = (v) => {
    const o = v.data.signedOut;
    if (!o) return '';
    const tip = "Claude Code doesn't load or update claude.ai skills while an account is signed out. Sign in again in the Accounts view.";
    return ` · <span class="sk-signed-out" data-tip="${v.esc(tip)}" data-tip-wide>Signed out${o.syncedAt ? ` · claude.ai skills last updated ${v.esc(date(o.syncedAt, Date.now()))}` : ''}</span>`;
  };
  /** Next to the count: open or close every group at once. */
  const allGroups = (list) => {
    const gs = groups(list);
    if (!gs) return '';
    return ` · <button type="button" class="link" data-act="skills-groups-all">${gs.every((g) => isOpen(g.id)) ? 'Close all' : 'Open all'}</button>`;
  };
  const esc0 = (t) => (view ? view.esc(t) : String(t));

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (v.error) return `<div class="dash-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return window.Skeleton.html('list', 'Reading skills…');
    const d = v.data;
    // Another account may not have the plugin whose filter is on.

    if (!ui.tab) ui.tab = d.tab === 'across' || (d.tab === 'discover' && d.canPlugins) ? d.tab : 'all';
    // Share skills needs two accounts: when the others are removed, its tab goes too.
    if (ui.tab === 'across' && d.canShare === false) ui.tab = 'all';
    // A new answer from the host ends a plugin change in progress.
    if (ui.pluginBusy && d.note && String(d.note.id).startsWith('plugin-')) ui.pluginBusy = '';
    if (ui.tab === 'discover') return `<div class="sk sk-on-discover" data-scroll="discover-page">${tabs(d, esc)}${window.SkillsDiscover ? window.SkillsDiscover.render(v) : ''}${newDialog(d, esc, icon)}</div>`;
    if (ui.tab === 'across') {
      const across = window.SkillsAcross ? window.SkillsAcross.render(v) : '';
      return `<div class="sk sk-on-across">${tabs(d, esc)}${across}${newDialog(d, esc, icon)}</div>`;
    }
    // A note about the last change comes once, with the list read after it.
    if (d.note && d.note.id !== ui.noteId) {
      ui.noteId = d.note.id;
      ui.note = d.note;
    }
    // Ticks only stay on skills that are still listed and can still change.
    const can = new Set(d.skills.filter(canSet).map((s) => s.key));
    for (const k of [...ui.checked]) if (!can.has(k)) ui.checked.delete(k);
    if (!d.skills.length) return `<div class="sk sk-no-skills">${tabs(d, esc)}${noteBar(esc, icon)}${pluginsOff(d, esc)}${empty(d, v)}${newDialog(d, esc, icon)}</div>`;
    if (!filtersOf(d).includes(ui.source)) ui.source = 'all';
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
        ${newDialog(d, esc, icon)}
      </div>`;
    }
    return `
      <div class="sk sk-on-all" data-scroll="all-page">
        ${tabs(d, esc)}
        ${summary(d, esc, icon)}
        ${conflictsCard(d, icon)}
        ${toolbar(d, esc, icon)}
        ${noteBar(esc, icon)}
        ${pluginsOff(d, esc)}
        ${problems}
        <div class="sk-split${parts.details ? '' : ' no-details'}" role="tabpanel" aria-label="All skills">
          <div class="sk-list">${parts.list}</div>
          <div class="sk-side" data-scroll="skills-side">${parts.details}</div>
        </div>
        ${newDialog(d, esc, icon)}${conflictsDialog(d, esc, icon)}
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
    fitIcons(list);
    side.innerHTML = parts.details;
    root.querySelector('.sk-split').classList.toggle('no-details', !parts.details);
    const wrap = list.querySelector('[data-scroll]');
    if (wrap) wrap.scrollTop = top;
    root.querySelectorAll('.sk-part').forEach((b) => {
      const on = b.dataset.id === ui.state;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const states = root.querySelector('[data-act="skills-state"]');
    if (states) states.value = ui.state;
    root.querySelectorAll('[data-act="skills-source"]').forEach((c) => {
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

  /** How much to enlarge each icon file (by its data), so one with empty space around it fills its tile like the others. */
  const iconFit = new Map();
  function measure(img) {
    const n = 48;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true });
    const w = img.naturalWidth || 1;
    const h = img.naturalHeight || 1;
    const k = n / Math.max(w, h);
    g.drawImage(img, (n - w * k) / 2, (n - h * k) / 2, w * k, h * k);
    const px = g.getImageData(0, 0, n, n).data;
    let [x0, y0, x1, y1] = [n, n, -1, -1];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (px[(y * n + x) * 4 + 3] < 16) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
    if (x1 < 0) return '';
    const scale = Math.min(4, n / Math.max(x1 - x0 + 1, y1 - y0 + 1));
    if (scale < 1.1) return '';
    const off = (a, b) => (((n - 1 - a - b) / 2 / n) * 100).toFixed(1);
    return `scale(${scale.toFixed(2)}) translate(${off(x0, x1)}%, ${off(y0, y1)}%)`;
  }
  function fitIcons(root) {
    root.querySelectorAll('.sk-ico img').forEach((img) => {
      const fit = () => {
        if (!iconFit.has(img.src)) {
          try {
            iconFit.set(img.src, measure(img));
          } catch {
            iconFit.set(img.src, '');
          }
        }
        img.style.transform = iconFit.get(img.src);
      };
      if (img.complete && img.naturalWidth) fit();
      else img.addEventListener('load', fit, { once: true });
    });
  }

  /** Sets the meters' widths (the page's rules allow no inline styles in markup). */
  function mounted(root) {
    if (!root || !root.querySelectorAll) return;
    fitIcons(root);
    if (ui.focusFind) {
      const b = root.querySelector && root.querySelector('[data-act="discover-q"]');
      if (b || ui.tab !== 'discover') ui.focusFind = false;
      // After the redraw has put the focus back where it was.
      if (b) setTimeout(() => b.isConnected && b.focus({ preventScroll: true }));
    }
    if (window.SkillsDiscover && window.SkillsDiscover.mounted) window.SkillsDiscover.mounted(root);
    const dialog = root.querySelector && root.querySelector('.sk-dialog:not([data-own])');
    if (dialog && !dialog.open) {
      dialog.showModal();
      const close = () => (ui.conflicts ? closeConflicts() : closeNew());
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault(); // Escape
        close();
      });
      // A click on the dimmed page around it lands on the dialog itself.
      dialog.addEventListener('mousedown', (e) => {
        const b = dialog.getBoundingClientRect();
        if (e.target === dialog && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) close();
      });
    }
    root.querySelectorAll('.sk-meter [data-pct]').forEach((el) => (el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.pct) || 0))}%`));
    root.querySelectorAll('.sk-split-bar [data-grow]').forEach((el) => (el.style.flexGrow = String(Number(el.dataset.grow) || 0)));
  }

  /** Draws the whole section again (a tab change), in place of the frame's last drawing. */
  function redrawAll(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view) return;
    const scrolls = [...body.querySelectorAll('[data-scroll]')].map((x) => [x.dataset.scroll, x.scrollTop]);
    body.innerHTML = render(view);
    for (const [name, top] of scrolls) {
      const x = body.querySelector(`[data-scroll="${name}"]`);
      if (x) x.scrollTop = top;
    }
    mounted(body);
    const el = focusSel && (body.querySelector(focusSel) || document.querySelector(focusSel));
    if (el) {
      el.focus();
      if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }
  }

  function closeNew() {
    ui.newPlace = '';
    redrawAll('[data-act="skills-new"]');
  }

  /** Shows a skill's details; the one already shown closes them, as in Connectors and Plugins. */
  function pick(key) {
    if (key === ui.selected && !ui.auto) return closeDetails();
    show(key);
    // In a narrow window the details are under the list, so a click brings them into view.
    const side = document.querySelector('.dash-body .sk-side');
    if (side && window.matchMedia && window.matchMedia('(max-width: 900px)').matches) side.scrollIntoView({ block: 'nearest' });
  }
  function show(key) {
    ui.shut = false;
    ui.auto = false;
    ui.selected = key;
    update(key);
  }
  function closeDetails() {
    const key = ui.selected;
    ui.shut = true;
    ui.selected = '';
    update(key);
  }

  // ---------- events (one set, on the page; the frame redraws the body) ----------

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="skills-"]');
    if (!view) return;
    if (!el) {
      // A click anywhere else in a row picks that skill.
      const row = e.target.closest('.sk-row');
      if (row && !e.target.closest('a, button, input, select')) {
        pick(row.dataset.key);
      }
      return;
    }
    let act = el.dataset.act;
    let key = el.dataset.id;
    const into = act === 'skills-discover';
    if (into) {
      if (ui.tab === 'discover') return view.nudge('[data-act="discover-q"]');
      [act, key] = ['skills-tab', 'discover'];
    }
    if (act === 'skills-pick') return pick(key);
    if (act === 'skills-close') return closeDetails();
    if (act === 'skills-tab') {
      if (key === 'list') key = 'all'; // the host's name for the list tabs
      if (ui.tab === key || !['all', 'checks', 'across', 'discover'].includes(key)) return;
      // The host reads the other accounts only while Share skills shows; All skills and Checks share its list data.
      const hostTab = (t) => (t === 'across' || t === 'discover' ? t : 'list');
      if (hostTab(key) !== hostTab(ui.tab)) view.post({ type: 'skills:tab', tab: hostTab(key) });
      ui.tab = key;
      // The first time, the search box comes with the host's answer: mounted() then moves there.
      ui.focusFind = !!into;
      return redrawAll(into ? '' : `[data-act="skills-tab"][data-id="${ui.tab}"]`);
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
      if (ui.tab === 'across' || ui.tab === 'discover') view.post({ type: 'skills:tab', tab: 'list' });
      ui.tab = 'all';
      ui.shut = false;
      ui.auto = false;
      ui.selected = key;
      openMap()[groupId(s)] = true;
      return redrawAll(`[data-act="skills-pick"][data-id="${CSS.escape(key)}"]`);
    }
    if (act === 'skills-group' || act === 'skills-groups-all') {
      const gs = groups(visible(view.data)) || [];
      const open = act === 'skills-group' ? !isOpen(key) : !gs.every((g) => isOpen(g.id));
      for (const g of gs) if (act === 'skills-groups-all' || g.id === key) openMap()[g.id] = open;
      update();
      const again = [...document.querySelectorAll(`.dash-body [data-act="${act}"]`)].find((b) => b.dataset.id === key);
      if (again) again.focus(); // the button was drawn again
      return;
    }
    if (act === 'skills-source') {
      ui.source = key;
      return update();
    }
    if (act === 'skills-by-state') {
      ui.state = ui.state === key ? 'all' : key; // again: all states
      return update();
    }
    if (act === 'skills-clear') {
      ui.q = '';
      ui.source = 'all';
      ui.state = 'all';
      const root = document.querySelector('.dash-body .sk');
      if (root) {
        root.querySelector('.sk-search').value = '';
      }
      return update();
    }
    if (act === 'skills-models') {
      const id = view.account && view.account.id;
      if (!id) return;
      ui.models[id] = !ui.models[id];
      view.post({ type: 'skills:models', open: ui.models[id] });
      return redrawAll('[data-act="skills-models"]');
    }
    if (act === 'skills-conflicts') {
      ui.newPlace = '';
      ui.conflicts = { q: '', keys: new Set() };
      return redrawAll('[data-act="skills-cf-search"]');
    }
    if (act === 'skills-cf-cancel') return closeConflicts();
    if (act.startsWith('skills-cf-') && !ui.conflicts) return;
    if (act === 'skills-cf-all') {
      const { shown, allOn } = conflictsParts(view.data, view.esc);
      for (const s of shown) allOn ? ui.conflicts.keys.delete(s.key) : ui.conflicts.keys.add(s.key);
      return updateConflicts(true);
    }
    if (act === 'skills-cf-go') {
      const keys = comparable(view.data).map((s) => s.key).filter((k) => ui.conflicts.keys.has(k));
      if (keys.length < 2) return;
      view.post({ type: 'skills:conflicts', keys });
      return closeConflicts();
    }
    if (act === 'skills-new') {
      ui.newPlace = 'account';
      return redrawAll('.sk-dialog input:checked');
    }
    if (act === 'skills-own') {
      ui.q = '';
      ui.source = key;
      ui.state = 'all';
      ui.tab = 'all';
      return redrawAll(view.data && filtersOf(view.data).includes(key) ? `[data-act="skills-source"][data-id="${key}"]` : '.sk-search');
    }
    if (act === 'skills-new-cancel') return closeNew();
    if (act === 'skills-new-go') {
      view.post({ type: 'skills:new', place: ui.newPlace });
      return closeNew();
    }
    if (act === 'skills-docs') return view.post({ type: 'skills:docs' });
    if (act === 'skills-uploads') return view.post({ type: 'skills:uploads' });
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
    if (act === 'skills-remove-ask') {
      return view.post({ type: 'skills:remove-ask', key });
    }
    if (act === 'skills-upload-ask' || act === 'skills-upload') {
      return view.post({ type: act === 'skills-upload' ? 'skills:upload' : 'skills:upload-ask', key });
    }
    if (act === 'skills-upload-cancel') return view.post({ type: 'skills:upload-ask' });
    if (act === 'skills-upload-show') return view.post({ type: 'skills:upload-show' });
    if (act === 'skills-remove-cancel') return view.post({ type: 'skills:remove-ask' });
    if (act === 'skills-remove') return view.post({ type: 'skills:remove', key, everywhere: el.dataset.do === 'all' });
    if (act === 'skills-remove-off') {
      const s = view.data.skills.find((x) => x.key === key);
      view.post({ type: 'skills:remove-ask' });
      if (s) view.post({ type: 'skills:set', keys: [key], state: 'off', scope: scopeOf(s) });
      return;
    }
    if (act === 'skills-plugin-ask' || act === 'skills-plugin-cancel') {
      ui.uninstall = act === 'skills-plugin-ask' ? key : '';
      return update();
    }
    if (act === 'skills-plugin') {
      const doing = el.dataset.do;
      if (ui.pluginBusy || !['disable', 'enable', 'uninstall'].includes(doing)) return;
      ui.pluginBusy = key;
      ui.uninstall = '';
      ui.note = null;
      view.post(doing === 'enable' ? { type: 'skills:plugin', action: doing, id: key } : { type: 'skills:plugin', action: doing, key });
      return redrawAll();
    }
    if (act === 'skills-open') return view.post({ type: 'skills:open', key });
    if (act === 'skills-reveal') return view.post({ type: 'skills:reveal', key });
    if (act === 'skills-use') {
      return view.post({ type: 'skills:use', key });
    }
    if (act === 'skills-use-how') return view.post({ type: 'skills:use-how', key, how: el.dataset.do });
    if (act === 'skills-review') return view.post({ type: 'skills:review', key });
  });

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || !el.dataset) return;
    if (el.dataset.act === 'skills-cf-search' && ui.conflicts) {
      ui.conflicts.q = el.value;
      return updateConflicts(true);
    }
    if (el.dataset.act !== 'skills-search') return;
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
    if (act === 'skills-new-place') {
      ui.newPlace = el.value;
      document.querySelectorAll('.sk-place').forEach((l) => l.classList.toggle('on', l.contains(el)));
      return;
    }
    if (act === 'skills-cf-tick') {
      if (!ui.conflicts) return;
      if (el.checked) ui.conflicts.keys.add(el.dataset.id);
      else ui.conflicts.keys.delete(el.dataset.id);
      return updateConflicts();
    }
    if (act === 'skills-tick') {
      if (el.checked) ui.checked.add(el.dataset.id);
      else ui.checked.delete(el.dataset.id);
      return update();
    }
    if (act === 'skills-tick-all') {
      const shown = onScreen(visible(view.data)).filter(canSet);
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
    if (el.dataset.act === 'skills-cf-search' && e.key === 'Escape' && el.value && ui.conflicts) {
      // The first Escape clears the search, the next one closes the pop-up.
      el.value = '';
      ui.conflicts.q = '';
      updateConflicts(true);
      e.preventDefault();
      return;
    }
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
        if (ui.shut) first.focus();
        else show(first.dataset.id);
      }
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && !e.defaultPrevented && ui.tab === 'all' && ui.selected && !document.querySelector('dialog[open]') && el.closest && el.closest('.sk-split')) {
      e.preventDefault();
      return closeDetails();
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
    // Open details follow the arrow keys, closed ones stay closed.
    if (ui.shut) next.focus();
    else show(next.dataset.id);
  });

  window.DashboardSections = window.DashboardSections || {};
  window.DashboardSections.skills = {
    title: 'Skills', render, actions, mounted, ago,
    refreshTip: (d) => (d.sync ? "Reads the skills on this computer again, then downloads this account's claude.ai skills. Nothing is used from your limits." : ''),
  };
})();
