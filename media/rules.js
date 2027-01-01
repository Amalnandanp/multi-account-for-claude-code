// Rules & instructions section of the dashboard, four tabs: Instructions, Permissions (id `rules`), Hooks and Agents. Each starts with one
// sentence about what it is, then the picked account's part and the open project's part side by side. Data comes from
// src/rules-section.js; buttons send { type: 'rules:open', key }, { type: 'rules:add', list, kind, text },
// { type: 'rules:copy', lists, to }, { type: 'rules:copy-doc', to }, { type: 'rules:create', project },
// { type: 'rules:audit', project },
// { type: 'rules:hook', project, idea }, { type: 'rules:agent', project, idea },
// { type: 'rules:hook-remove' | 'rules:hook-off' | 'rules:hook-on', id }, { type: 'rules:copy-hooks', ids, to }, { type: 'rules:copy-agents', keys, to },
// { type: 'rules:agent-off' | 'rules:agent-on' | 'rules:agent-remove', key },
// { type: 'rules:shorten', key }, { type: 'rules:remove', list, rule, project }, { type: 'rules:ask', rule, project }, { type: 'rules:fix', list, rule, project }, { type: 'rules:keep' | 'rules:check', rule, project }
// or { type: 'rules:undo', id }, never a path.
(function () {
  'use strict';
  const TABS = [
    ['docs', 'Instructions', 'Text that Claude reads before it starts. It guides Claude, but it blocks nothing.', 'book'],
    ['rules', 'Permissions', 'What Claude may do without asking, must ask about, or may never do. Claude Code enforces these. The account\'s and the project\'s lists count together: Never beats Always ask, and both beat Always allowed.', 'shield'],
    ['hooks', 'Hooks', 'Commands that Claude Code runs by itself at certain moments. Some can stop an action.', 'terminal'],
    ['agents', 'Agents', 'Helpers that Claude can hand a job to. Each has its own instructions and can use its own model.', 'accounts'],
  ];
  // ideas: the sides whose ideas for a hook or an agent were opened, { a, p }; a side without any always shows them.
  // team: a change to a rule or hook in the project's shared settings.json, waiting for a yes, { act, text, … }.
  // off: a rule or hook to remove, waiting for a yes, { act, text, … }.
  // gone: the agent to delete, waiting for a yes, { key, name, project }.
  // adding: the open form, { at: 'a:deny' (the account's or the project's list), kind, text }.
  // copy: the pop-up that copies to other accounts, { kind: 'rules' | 'docs', lists, to }.
  const START = { ideas: {}, first: {}, gone: null, team: null, off: null, copy: null, adding: null, sent: false, before: 0 };
  const ui = { ...START, tab: 'docs', side: 'a', account: '', closedNote: 0 };
  const LIST_NAME = { allow: 'Always allowed', ask: 'Always ask', deny: 'Never' };
  const LIST_ABOUT = { allow: 'Claude does these without asking. Only common risks are marked, so a rule without a mark can still be risky.', ask: 'Claude asks each time.', deny: "Claude can't do these." };
  const KINDS = [
    ['command', 'Run a command', 'npm test', 'Only this exact command. End it with a space and * to include anything after it, such as npm test *'],
    ['read', 'Read a file', '.env', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**. A script that Claude runs can still open the file by itself.'],
    ['edit', 'Edit a file', 'docs/**', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['site', 'Open a website', 'github.com', 'Only this address. Write *.github.com for the ones below it.'],
    ['own', 'Write the rule', 'Bash(npm run lint *)', "In Claude Code's own form, as in its /permissions menu."],
  ];
  /** By tab: [id (HOOK_IDEAS and AGENT_IDEAS in src/rules-section.js), name, what it does, which side offers it] */
  const IDEAS = {
    hook: [
      ['notify', 'Tell me when Claude needs me', 'A notification with a sound when Claude waits for your answer or finishes.', 'a'],
      ['protect', 'Protect files with secrets', 'Checks files and commands before Claude opens or changes files such as .env. A rule under Never in Permissions is simpler, so start there. Add this for more.', 'ap'],
      ['format', 'Tidy up changed files', "Runs the project's own formatter after Claude changes a file.", 'p'],
      ['own', 'Custom hook', 'Describe it in your own words, and Claude makes the hook.', 'ap'],
    ],
    agent: [
      ['review', 'Review my changes', 'Looks for mistakes in your changes and reports them. Changes nothing.', 'ap'],
      ['bug', 'Find the cause of a bug', 'Follows an error to its cause and explains it. Changes nothing.', 'a'],
      ['tests', 'Write tests', "Writes and runs tests in the project's own style.", 'p'],
      ['own', 'Custom agent', 'Describe its job in your own words, and Claude makes the agent.', 'ap'],
    ],
  };
  /** Rules to start with on a side without any: [list, kind, text, name, what it does, which side offers it] */
  const FIRST = [
    ['deny', 'read', '.env', 'Keep Claude out of .env files', "They often hold passwords and keys. Claude's own tools can't read them; a script still can.", 'ap'],
    ['ask', 'command', 'git push *', 'Ask before pushing', 'Claude asks before it sends your work to GitHub or another server.', 'ap'],
    ['ask', 'command', 'rm *', 'Ask before deleting files', "Files deleted this way don't go to the Trash.", 'a'],
    ['allow', 'command', 'npm test', 'Run the tests without asking', 'For projects that use npm.', 'p'],
  ];
  const RISK = { wide: 'Too wide', harm: 'Can do harm' };
  let view = null;

  const ruleCount = (side) => (side ? side.lists.reduce((n, l) => n + l.rules.length, 0) : 0);
  const openRisks = (side) => (side ? side.lists[0].rules.filter((r) => r.risk && !r.kept).length : 0);
  /** Rules to look at: the open marks, and the ones that do nothing. */
  const toCheck = (side) => openRisks(side) + (side ? side.lists.reduce((n, l) => n + l.rules.filter((r) => r.instead && !r.org).length, 0) : 0);
  const count = (d, tab) => [d.account, d.project].reduce((n, s) => n + (!s ? 0 : tab === 'rules' ? ruleCount(s) : s[tab].length), 0);
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

  function tabs(d) {
    const risks = toCheck(d.account) + toCheck(d.project);
    const one = ([id, label]) => `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="ri-tab" data-id="${id}" aria-selected="${ui.tab === id}">${label}${count(d, id) ? `<span class="sk-tab-count">${count(d, id)}</span>` : ''}${id === 'rules' && risks ? `<span class="ri-tocheck">${risks} to check</span>` : ''}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Rules and instructions views">${TABS.map(one).join('')}</div>`;
  }
  const openButton = (key, name, v, label) => `<button type="button" class="btn ghost" data-act="ri-open" data-id="${v.esc(key)}" aria-label="Open ${v.esc(name)}">${label || 'Open'}</button>`;
  const tag = (text) => `<span class="cs-tag">${text}</span>`;
  const warn = (text, v) => `<span class="ri-mark harm">${v.icon('alert', 'xs')}${text}</span>`;
  /** One line of a card: a name, a sentence, and what is at the right. */
  const row = (key, name, about, right) => `<div class="cs-row ri-row" data-key="${key}"><div class="ri-text"><h4>${name}</h4>${about}</div><div class="cs-control">${right}</div></div>`;
  const about = (text, bad) => (text ? `<p class="${bad ? 'cs-warn' : 'cs-hint'}">${text}</p>` : '');
  const card = (icon, title, body, v, more = '') => `<section class="cs-card" data-key="card"><div class="cs-card-head"><h3><span class="cs-ico" aria-hidden="true">${v.icon(icon, '')}</span>${title}</h3>${more}</div>${body}</section>`;
  const nothing = (title, text) => `<div class="ri-none"><p><b>${title}</b></p><p>${text}</p></div>`;

  // ---------- Instructions ----------
  function docRow(f, i, project, v) {
    const { esc } = v;
    const what = {
      main: f.org ? 'From your organization. Claude reads this in every chat.' : project ? 'Claude reads this in every chat in this project.' : 'Claude reads this in every chat with this account.',
      local: 'Your own notes for this project. Meant to stay out of git.',
      extra: f.paths && f.paths.length ? `Extra file, read when Claude works on ${f.paths.slice(0, 3).join(', ')}${f.paths.length > 3 ? ' and more' : ''}.` : 'Extra file, read in every chat.',
      agents: { yes: 'Claude reads this, because there is no CLAUDE.md.', through: 'Claude reads this through another file here.', no: 'For other coding tools. Claude normally skips it when there is a CLAUDE.md.' }[f.read],
    }[f.kind];
    const more = [f.from ? `In the folder above, ${f.from}.` : '', f.imports ? `Also loads ${plural(f.imports, 'more file')}.` : ''].filter(Boolean).join(' ');
    const long = f.long === 'lines' ? 'Over 200 lines. Claude follows long files less well.' : f.long === 'chars' ? 'Over 40,000 characters. Long files use more of your limit, and Claude follows them less well.' : '';
    return row(`doc-${i}`, esc(f.name), about(esc(`${what}${more ? ` ${more}` : ''}`)) + about(long, true) + (long && !f.org ? `<button type="button" class="link ri-link" data-act="ri-shorten" data-id="${esc(f.key)}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent or changed yet." data-tip-wide>Shorten with Claude</button>` : ''), `${long ? warn('Long', v) : ''}<span class="cs-hint ri-num">${plural(f.lines, 'line')}</span>${openButton(f.key, f.name, v)}`);
  }
  function docs(side, project, v) {
    const none = side.badDoc ? row('bad', 'CLAUDE.md', about("This file is there, but it can't be read on this computer.", true), openButton(side.badDoc, 'CLAUDE.md', v)) : side.noDoc ? row('none', 'No CLAUDE.md yet', about(project ? 'Claude looks through the project, then writes one (/init).' : 'What Claude should know in every project. Claude asks you a few questions, then writes it.'), `<button type="button" class="btn ghost" data-act="ri-create" data-id="${project ? 'project' : 'account'}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent yet.">Create with Claude</button>`) : '';
    return none + side.docs.map((f, i) => docRow(f, i, project, v)).join('');
  }

  // ---------- Rules ----------
  function form(l, project, v) {
    const id = `${project ? 'p' : 'a'}:${l.id}`;
    const { esc, icon } = v;
    const a = ui.adding;
    if (!a || a.at !== id) return `<button type="button" class="link cs-add" data-act="ri-add" data-id="${id}">${icon('add', 'xs')}Add a rule</button>`;
    const [, , eg, hint] = KINDS.find(([k]) => k === a.kind);
    return `<div class="cs-form">
        <select class="sk-select" data-act="ri-kind" data-id="${id}" aria-label="What the rule is about">${KINDS.map(([k, label]) => `<option value="${k}"${k === a.kind ? ' selected' : ''}>${label}</option>`).join('')}</select>
        <input type="text" class="cs-input" data-act="ri-rule" data-id="${id}" placeholder="${esc(eg)}" aria-label="Rule" maxlength="500" spellcheck="false" autocomplete="off" value="${esc(a.text)}">
        <p class="cs-hint">${esc(hint)}</p>
        <div class="btns"><button type="button" class="btn" data-act="ri-add-yes" data-id="${id}"${a.text.trim() ? '' : ' disabled'}>Add</button><button type="button" class="btn ghost" data-act="ri-add-no" data-id="${id}">Cancel</button></div></div>`;
  }
  function rule(x, i, l, project, v) {
    const { esc, icon } = v;
    const id = `${project ? 'p' : 'a'}:${l.id}:${i}`;
    const open = x.risk && !x.kept;
    const idle = x.instead ? `<span class="ri-mark harm">${icon('alert', 'xs')}Has no effect</span>` : '';
    const mark = open ? `<span class="ri-mark ${x.risk}">${icon('alert', 'xs')}${RISK[x.risk]}</span>` : x.kept ? `<span class="ri-mark kept" data-tip="${esc(x.why)}" data-tip-wide>Kept by you</span><button type="button" class="link" data-act="ri-check" data-id="${id}">Check again</button>` : '';
    const from = x.org ? tag('Set by your organization') : x.shared ? tag('Team') : '';
    const remove = x.org ? '' : `<button type="button" class="icon-btn" data-act="ri-remove" data-id="${id}" aria-label="Remove: ${esc(x.text)}" data-tip="Remove this rule">${icon('close', 'xs')}</button>`;
    const fix = x.instead ? `<div class="ri-why"><p class="cs-hint">Claude Code checks files with Read and Edit rules only, so this one ${l.id === 'deny' ? 'protects nothing' : 'does nothing'}.</p>${x.org ? '' : `<button type="button" class="link" data-act="ri-fix" data-id="${id}">Use ${esc(x.instead)}</button>`}</div>` : '';
    const why = open ? `<div class="ri-why"><p class="cs-hint">${esc(x.why)}</p>${x.canAsk ? `<button type="button" class="link" data-act="ri-ask" data-id="${id}">Ask each time</button>` : ''}${x.risk === 'wide' ? `<button type="button" class="link" data-act="ri-remove" data-id="${id}">Remove</button>` : ''}<button type="button" class="link" data-act="ri-keep" data-id="${id}">Keep it</button></div>` : '';
    return `<li data-key="${esc(x.rule)}"${open || x.instead ? ' class="ri-risky"' : ''}><div class="ri-line"><span class="ri-rule"><span${x.text === x.rule ? '' : ` data-tip="${esc(x.rule)}"`}>${esc(x.text)}</span>${from}</span>${idle}${mark}${remove}</div>${fix}${why}</li>`;
  }
  /** The project's settings files that can't be read: what is in them isn't shown. */
  const badFiles = (side, v) => (side.bad || []).map((f) => `<p class="ri-fail err-text">${v.esc(`${f.name} ${f.why}`)} <button type="button" class="link" data-act="ri-open" data-id="${v.esc(f.key)}">Open ${v.esc(f.name)}</button></p>`).join('');
  const failed = (d, v) => `<p class="ri-fail err-text">${v.esc(d.failed)} <button type="button" class="link" data-act="ri-open" data-id="${v.esc(d.settingsKey)}">Open the settings file</button></p>`;
  /** What a list doesn't cover, said where it matters. */
  function limits(l, project) {
    if (l.id === 'deny' && l.rules.some((r) => /^(Read|Edit)\(/.test(r.rule))) return 'For files: Claude\'s own tools and simple commands such as cat are stopped. A script, or a search through a whole folder, can still get to them. Don\'t count on this alone for passwords and keys.';
    if (l.id === 'allow' && project && l.rules.some((r) => r.shared)) return 'Rules marked Team count only after you trust this folder in Claude Code.';
    return '';
  }
  const GIT = {
    none: '',
    ignored: ' Git ignores that file.',
    open: ' When you add one here, Git is told to ignore that file.',
    tracked: '',
  };
  const MODES = {
    '': ['the default mode', 'In recent versions that is Auto: a safety check decides about most things, and Claude seldom asks you.'],
    default: ['Manual', 'Claude asks before edits and most commands.'],
    acceptEdits: ['Accept edits', 'Claude edits files in the project without asking.'],
    plan: ['Plan', 'Claude only reads and plans until you say go.'],
    auto: ['Auto', 'A safety check decides about most things, and Claude seldom asks you.'],
    dontAsk: ["Don't ask", 'Claude never asks. What would need a question is refused, unless it is under Always allowed.'],
    bypassPermissions: ['Bypass permissions', 'Claude does nearly everything without asking, also what isn\'t under Always allowed. Never still counts.'],
  };
  const modeOf = (m) => (Object.prototype.hasOwnProperty.call(MODES, m) ? MODES[m] : [m, '']);
  /** The mode new chats start in, since it decides what happens to everything without a rule. */
  function starts(d, v) {
    const s = d.start;
    if (!s) return '';
    const [name, what] = modeOf(s.mode);
    const by = { org: ', set by your organization', project: ', set by this project' }[s.by] || '';
    const panel = s.panel && s.panel !== (s.mode || ' ') && s.by !== 'org' ? ` The Claude Code panel starts in ${modeOf(s.panel)[0]}, as set in VS Code.${s.panel === 'bypassPermissions' ? ` ${MODES.bypassPermissions[1]}` : ''}` : '';
    const bad = s.mode === 'bypassPermissions' || (panel && s.panel === 'bypassPermissions');
    return `<p class="ri-off ${bad ? 'cs-warn' : 'cs-hint'}" data-key="start"><b>Everything without a rule:</b> new chats start in ${v.esc(name)}${by}. ${what}${v.esc(panel)} <button type="button" class="link" data-act="nav" data-id="claude">Change in Claude settings</button></p>`;
  }
  /** Rules to start with, until the side has some; they stay open while picking more than one. */
  function first(side, project, v) {
    const s = project ? 'p' : 'a';
    if (ruleCount(side) && !ui.first[s]) return '';
    const has = (l, rule) => side.lists.find((x) => x.id === l).rules.some((r) => r.rule === rule);
    const left = FIRST.map((x, i) => [x, i]).filter(([x]) => x[5].includes(s) && !has(x[0], x[1] === 'read' ? `Read(${x[2]})` : `Bash(${x[2]})`));
    if (!left.length) return '';
    return `<div class="ri-first" data-key="first"><div class="ri-ideas-head"><h4>${ruleCount(side) ? 'More ideas' : 'No rules yet. Ideas to start with'}</h4>${ui.first[s] ? `<button type="button" class="link" data-act="ri-first-no" data-id="${s}">Close</button>` : ''}</div>${left.map(([x, i]) => row(`first-${i}`, x[3], about(`${x[4]} Goes under ${LIST_NAME[x[0]]}.`), `<button type="button" class="btn ghost" data-act="ri-first" data-id="${s}:${i}" aria-label="Add: ${x[3]}">Add</button>`)).join('')}</div>`;
  }
  function rules(d, side, project, v) {
    if (!project && d.failed) return failed(d, v);
    const list = (l) => `<section class="cs-rules-list" data-key="${l.id}"><h3>${l.title}<span class="cn-n">${l.rules.length}</span></h3><p class="cs-hint">${LIST_ABOUT[l.id]}</p>
      ${l.rules.length ? `<ul>${l.rules.map((x, i) => rule(x, i, l, project, v)).join('')}</ul>` : ''}
      ${limits(l, project) ? `<p class="cs-hint">${limits(l, project)}${l.id === 'deny' && d.hooksOff !== 'org' ? ` <button type="button" class="link" data-act="ri-protect" data-id="${project ? 'p' : 'a'}">Add a hook that also checks commands</button>` : ''}</p>` : ''}
      ${form(l, project, v)}</section>`;
    const files = project ? `<div class="ri-files">${side.files.map((f) => openButton(f.key, f.name, v, `Open ${v.esc(f.name)}`)).join('')}<p class="cs-hint">New rules are saved in settings.local.json, for you only.${GIT[side.git] || ''}${side.files.some((f) => !f.own) ? ' Your team may share settings.json.' : ''}</p>${side.git === 'tracked' ? '<p class="cs-warn">Git already has this project\'s settings.local.json, so your team can get these rules too.</p>' : ''}</div>` : '';
    return `${project ? badFiles(side, v) : ''}${project && side.bad && side.bad.length ? '' : first(side, project, v)}<div class="cs-rules ri-lists">${side.lists.map(list).join('')}${files}</div>`;
  }

  /** Asked before a rule in the file a team may share is changed. */
  function teamBox(v) {
    const t = ui.team;
    if (!t) return '';
    const go = t.act === 'ask' ? 'Ask each time' : t.act === 'fix' ? 'Change' : 'Remove';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="team" aria-labelledby="ri-team-t" aria-describedby="ri-team-d">
        <h2 id="ri-team-t">Change this for your team too?</h2>
        <p id="ri-team-d">${v.esc(t.text)} is in the project's settings.json. If your team shares that file, the change reaches them when you commit it.</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-team-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-team-yes">${go}</button></div>
      </dialog>`;
  }

  /** Asked before every rule or hook is removed (teamBox() asks for one in a shared file). */
  function offBox(v) {
    const r = ui.off;
    if (!r) return '';
    const then = r.act === 'hook' ? 'It no longer runs. To stop it for now, turn it off instead.' : r.idle ? 'This rule has no effect, so nothing else changes.' : { allow: 'Claude no longer does this without asking, unless another rule or the mode of the chat allows it.', ask: 'Claude may then do this without asking, if another rule or the mode of the chat allows it.', deny: 'Nothing in this list stops Claude from doing this any more.' }[r.list];
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="off" aria-labelledby="ri-off-t" aria-describedby="ri-off-d">
        <h2 id="ri-off-t">${r.act === 'hook' ? 'Remove this hook?' : `Remove this rule from ${LIST_NAME[r.list]}?`}</h2>
        <p id="ri-off-d"><b>${v.esc(r.text)}</b><br>${then}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-off-no" data-cancel>Cancel</button><button type="button" class="btn remove" data-act="ri-off-yes">Remove</button></div>
      </dialog>`;
  }

  /** Asked before an agent's file goes to the Trash. */
  function goneBox(v) {
    const g = ui.gone;
    if (!g) return '';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="gone" aria-labelledby="ri-gone-t" aria-describedby="ri-gone-d">
        <h2 id="ri-gone-t">Delete ${v.esc(g.name)}?</h2>
        <p id="ri-gone-d">The agent's file goes to the Trash.${g.project ? ' If your team shares it, it is gone for them too when you commit the change.' : ''} To stop using it for now, turn it off instead.</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-gone-no" data-cancel>Cancel</button><button type="button" class="btn remove" data-act="ri-gone-yes">Delete</button></div>
      </dialog>`;
  }

  // ---------- Copying to other accounts ----------
  /** The button in the account's card head, when there is something to copy and somewhere to copy it to. */
  const own = (l) => l.rules.filter((r) => !r.org);
  function copyButton(d, id) {
    const some = id === 'hooks' ? !d.failed && d.account.hooks.some((h) => h.canOff) : id === 'agents' ? d.account.agents.some((a) => !a.org && !a.skipped) : id === 'rules' ? !d.failed && d.account.lists.some((l) => own(l).length) : id === 'docs' ? !d.account.noDoc : 0;
    return some && d.others.length ? '<button type="button" class="link ri-link" data-act="ri-copy">Copy to other accounts</button>' : '';
  }
  /** Claude Code's own check of instruction files (/doctor prompt-audit), for the side that has some. */
  function auditButton(d, id, project) {
    const side = project ? d.project : d.account;
    if (id !== 'docs' || !d.audit || (project ? !side.docs.length : side.noDoc)) return '';
    const what = project ? "this project's instruction files, rules, skills and agents, and the ones in ~/.claude," : "this account's CLAUDE.md";
    return `<button type="button" class="link ri-link" data-act="ri-audit" data-id="${project ? 'project' : 'account'}" data-tip="Opens a Claude chat with /doctor prompt-audit filled in. It checks ${what} for old instructions, missing files and contradictions. Nothing is sent or changed yet." data-tip-wide>Check with Claude</button>`;
  }
  function copyBox(d, v) {
    const { esc } = v;
    const c = ui.copy;
    if (!c) return '';
    const docsToo = c.kind === 'docs';
    const what = { docs: 'CLAUDE.md', rules: 'rules', hooks: 'hooks', agents: 'agents' }[c.kind];
    const tick = (act, id, on, label, note, off) => `<label class="sk-cf-row${off ? ' off' : ''}"><input type="checkbox" data-act="ri-${act}" data-id="${esc(id)}"${on ? ' checked' : ''}${off ? ' disabled' : ''}><span class="ri-tick">${esc(label)}</span>${note ? `<span class="muted">${note}</span>` : ''}</label>`;
    const risks = openRisks(d.account);
    const items = c.kind === 'hooks' ? d.account.hooks.filter((h) => h.canOff).map((h) => tick('copy-list', h.id, c.lists.includes(h.id), h.when, esc(h.does || h.runs))).join('') : c.kind === 'agents' ? d.account.agents.filter((a) => !a.org && !a.skipped).map((a) => tick('copy-list', a.key, c.lists.includes(a.key), a.name, '')).join('') : '';
    const lists = items || d.account.lists.map((l) => tick('copy-list', l.id, c.lists.includes(l.id), l.title, `${plural(own(l).length, 'rule')}${l.id === 'allow' && risks ? `, ${risks} to check` : ''}`, !own(l).length)).join('');
    const main = d.account.docs.find((f) => f.kind === 'main' && !f.org);
    const to = d.others.map((a) => tick('copy-to', a.id, c.to.includes(a.id), a.label, docsToo && a.hasDoc ? 'Has its own CLAUDE.md' : '', docsToo && a.hasDoc)).join('');
    const ready = c.to.length && (docsToo || c.lists.length);
    const says = c.kind === 'hooks' ? 'Hooks are only added. If one runs a script, the script isn\'t copied: both accounts then use the same file.' : c.kind === 'agents' ? 'An agent that is there with the same name is never replaced. Later changes aren\'t copied along.' : docsToo ? `An account's own CLAUDE.md is never replaced. Later changes aren't copied along.${main && main.imports ? ' Files it loads with @ aren\'t copied.' : ''}` : 'Rules are only added. Nothing is removed there, and a rule that is already stricter there stays as it is.';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="copy-${c.kind}" aria-labelledby="ri-copy-t" aria-describedby="ri-copy-d">
        <h2 id="ri-copy-t">Copy ${esc(v.account.label)}'s ${what} to other accounts</h2>
        ${docsToo ? '' : `<div class="ri-pick" role="group" aria-label="Which ${what}"><h3>Which ${what}</h3><div class="sk-cf-list">${lists}</div></div>`}
        <div class="ri-pick" role="group" aria-label="To"><h3>To</h3><div class="sk-cf-list">${to}</div></div>
        <p id="ri-copy-d" class="muted">${says}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-copy-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-copy-yes"${ready ? '' : ' disabled'}>Copy ${what}</button></div>
      </dialog>`;
  }

  // ---------- Hooks and agents ----------
  function ideas(kind, has, project, v) {
    const s = project ? 'p' : 'a';
    if (has && !ui.ideas[s]) return `<div class="ri-more"><button type="button" class="link cs-add" data-act="ri-ideas" data-id="${s}">${v.icon('add', 'xs')}Add ${kind === 'hook' ? 'a hook' : 'an agent'}</button></div>`;
    const close = has ? `<button type="button" class="link" data-act="ri-ideas-no" data-id="${s}">Close</button>` : '';
    return `<div class="ri-ideas-head" data-key="ideas"><h4>Ideas</h4>${close}</div>` + IDEAS[kind].filter((x) => x[3].includes(s)).map(([id, name, text]) => row(`idea-${id}`, name, about(text), `<button type="button" class="btn ghost" data-act="ri-${kind}" data-id="${s}:${id}" aria-label="Create with Claude: ${name}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent or changed yet." data-tip-wide>Create with Claude</button>`)).join('');
  }
  function hooks(d, side, project, v) {
    const { esc } = v;
    // Not when a new hook wouldn't run, or the file can't be changed.
    if (!project && d.failed) return failed(d, v);
    const bad = project ? badFiles(side, v) : '';
    const more = d.hooksOff === 'org' || (!project && d.failed) ? '' : ideas('hook', side.hooks.length, project, v);
    if (!side.hooks.length) return bad + (bad ? '' : nothing('No hooks yet', `${project ? 'This project runs nothing by itself.' : 'This account runs nothing by itself.'}${more ? ' Pick one to start with. Claude shows you the hook before it adds it.' : ''}`)) + more;
    const remove = (h) => (h.org ? '' : `<button type="button" class="icon-btn" data-act="ri-hook-remove" data-id="${esc(h.id)}" aria-label="Remove this hook: ${esc(h.when)}" data-tip="Remove this hook">${v.icon('close', 'xs')}</button>`);
    const power = (h) => (h.off ? `<button type="button" class="btn ghost" data-act="ri-hook-on" data-id="${esc(h.id)}">Turn on</button>` : h.canOff ? `<button type="button" class="btn ghost" data-act="ri-hook-off" data-id="${esc(h.id)}" data-tip="It stops running. Account Hub keeps it, so you can turn it on again here." data-tip-wide>Turn off</button>` : '');
    return bad + side.hooks.map((h, i) => row(`hook-${h.id || i}`, `${esc(h.when)}${h.off ? tag('Off') : h.org ? tag('Set by your organization') : h.own === false ? tag('Team') : ''}`, about(esc(`${h.does ? `${h.does}. ` : ''}${h.forWhat || (h.only ? `Only for ${h.only}. ` : '')}${h.canStop ? ' It can stop Claude from going on.' : ''}`)) + about(esc(h.runs)), openButton(h.key, 'the file with this hook', v, 'Open file') + power(h) + remove(h))).join('') + more;
  }
  /** What an agent's file lets it do beyond its tools. Claude Code uses the agent's mode only when the chat is in Manual or Don't ask. */
  function agentPowers(a, v) {
    const mode = { acceptEdits: 'In a Manual chat it edits files without asking.', auto: 'In a Manual chat it works in Auto: a safety check decides, and it seldom asks.', dontAsk: 'It never asks: what would need a question is refused.', plan: 'It only reads and plans.', bypassPermissions: 'It asks nothing when the chat is in Bypass permissions.', manual: '' }[a.mode];
    const more = [mode === undefined && a.mode ? `Its own mode: ${a.mode}.` : mode, a.hasHooks ? 'It runs its own hooks.' : '', a.connectors && a.connectors.length ? `It uses its own connectors: ${a.connectors.slice(0, 4).join(', ')}${a.connectors.length > 4 ? ' and more' : ''}.` : ''].filter(Boolean).join(' ');
    return about(v.esc(more), /^(acceptEdits|auto|bypassPermissions)$/.test(a.mode) || a.hasHooks);
  }
  function agents(d, side, project, v) {
    const { esc } = v;
    const more = ideas('agent', side.agents.length, project, v);
    if (!side.agents.length) return nothing('No agents yet', `${project ? 'This project adds none.' : 'This account has none of its own.'} Pick one to start with. Claude shows you the agent before it adds it.`) + more;
    return side.agents.map((a, i) => {
      const model = !a.model && d.helperModel ? 'Model: the one for helpers in Claude settings' : !a.model || a.model === 'inherit' ? 'Same model as the chat' : `Model: ${/^[a-z]+$/.test(a.model) ? a.model[0].toUpperCase() + a.model.slice(1) : a.model}`;
      const tools = a.tools.length ? `Tools: ${a.tools.slice(0, 6).join(', ')}${a.tools.length > 6 ? ` and ${a.tools.length - 6} more` : ''}` : 'All tools';
      const not = a.without && a.without.length ? ` except ${a.without.slice(0, 6).join(', ')}` : '';
      const power = a.canOn ? `<button type="button" class="btn ghost" data-act="ri-agent-on" data-id="${esc(a.key)}">Turn on</button>` : a.canOff && !a.off && !a.hidden ? `<button type="button" class="btn ghost" data-act="ri-agent-off" data-id="${esc(a.key)}" data-tip="Claude stops using it in new chats. The file stays." data-tip-wide>Turn off</button>` : '';
      const del = d.canTrash && !a.org ? `<button type="button" class="icon-btn" data-act="ri-agent-remove" data-id="${esc(a.key)}" aria-label="Delete ${esc(a.name)}" data-tip="Delete this agent">${v.icon('trash', 'xs')}</button>` : '';
      const bad = a.skipped || (a.off ? 'Off: a rule under Never blocks it.' : a.hidden ? 'Not used here: another agent with this name comes first.' : '');
      return row(`agent-${i}`, `${esc(a.name)}${a.org ? tag('Set by your organization') : ''}`, about(esc(a.about)) + (a.skipped ? '' : about(esc(`${model} · ${tools}${not}`)) + agentPowers(a, v)) + about(esc(bad), true), openButton(a.key, a.name, v) + power + del);
    }).join('') + more;
  }

  const FOOT = {
    docs: 'A CLAUDE.md in a folder inside the project is read when Claude works in that folder. It isn\'t listed here. Claude also keeps its own notes about each project (auto memory). To see them, type /memory in a chat.',
    rules: '',
    hooks: 'Hooks that come with a plugin or a skill aren\'t listed here, and neither are Git\'s own hooks, which Git runs when you pull or change branch.',
    agents: 'Claude Code also has its own agents, such as Explore and Plan. Those, and agents from plugins, aren\'t listed here. When two have the same name, the project\'s is used. To use one, ask Claude for it by name.',
  };
  function note(n, v) {
    const bar = (inner) => `<div class="sk-note-bar" role="status" aria-live="polite">${inner}</div>`;
    if (!n || n.id === ui.closedNote) return bar('');
    return bar(`<p class="sk-change sk-change-${n.tone === 'error' ? 'error' : 'ok'}">${v.icon(n.tone === 'error' ? 'alert' : 'check', 'xs')}<span>${v.esc(n.text)}${n.undo ? ` <button type="button" class="link cs-undo" data-act="ri-undo" data-id="${n.id}">Undo</button>` : ''}</span>
      <button type="button" class="icon-btn" data-act="ri-note-close" aria-label="Close note">${v.icon('close', 'xs')}</button></p>`);
  }

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (ui.account !== v.account.id) Object.assign(ui, START, { ideas: {}, first: {}, account: v.account.id });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading rules and instructions…</p></div>`;
    const d = v.data;
    // The form closes once its rule is in; when it was refused, what was typed stays.
    if (ui.sent && d.note && d.note.id !== ui.before) {
      if (d.note.tone !== 'error') ui.adding = null;
      ui.sent = false;
    }
    const [id, title, says, ico] = TABS.find(([t]) => t === ui.tab);
    const draw = (side, project) => (id === 'docs' ? docs(side, project, v) : id === 'rules' ? rules(d, side, project, v) : id === 'hooks' ? hooks(d, side, project, v) : agents(d, side, project, v));
    const head = (mark, name, text) => `<div class="ri-side-head"><span class="ri-side-ico" aria-hidden="true">${mark}</span><div><h2>${esc(name)}</h2><p class="cs-hint">${text}</p></div></div>`;
    const off = id === 'hooks' && d.hooksOff ? `<p class="ri-off cs-warn">${d.hooksOff === 'org' ? 'Your organization allows only its own hooks, so the others here don\'t run.' : `Hooks are turned off in a settings file (disableAllHooks), so these don\'t run.${d.orgHooksRun ? ' Your organization\'s still run.' : ''}`}</p>` : id === 'rules' && d.orgRulesOnly ? '<p class="ri-off cs-warn">Your organization allows only its own rules, so the others here may not count.</p>' : '';
    // In a narrow window the two sides don't fit next to each other, so one shows at a time.
    const sideButton = (s, name, n) => `<button type="button" class="ri-side${ui.side === s ? ' on' : ''}" data-act="ri-side" data-id="${s}" aria-pressed="${ui.side === s}"><span>${esc(name)}</span>${n ? `<span class="ri-tocheck">${n} to check</span>` : ''}</button>`;
    const sides = d.project ? `<div class="ri-sides" role="group" aria-label="Account or project">${sideButton('a', v.account.label, id === 'rules' ? toCheck(d.account) : 0)}${sideButton('p', d.project.name, id === 'rules' ? toCheck(d.project) : 0)}</div>` : '';
    return `
      <div class="sk cn cs ri" data-scroll="ri-page">
        ${tabs(d)}
        ${note(d.note, v)}
        <div role="tabpanel" data-key="${id}" aria-label="${title}">
          <p class="ri-says">${says}</p>${off}${id === 'rules' ? starts(d, v) : ''}
          ${sides}<div class="cs-cols${d.project ? ` one-${ui.side}` : ''}">
            <div data-key="account">${head(icon('account', ''), v.account.label, 'Used in every project you open with this account')}${card(ico, title, draw(d.account, false), v, auditButton(d, id, false) + copyButton(d, id))}</div>
            <div data-key="project">${d.project ? `${head(icon('folder', ''), d.project.name, 'The open project. Used with any account')}${card(ico, title, draw(d.project, true), v, auditButton(d, id, true))}` : `${head(icon('folder', ''), d.homeOpen ? 'Your home folder is open' : 'No project is open', 'The open project\'s part shows here')}<section class="cs-card" data-key="card">${nothing(d.homeOpen ? 'The home folder isn\'t a project' : 'No project is open', 'Open a folder to see its instructions, permissions, hooks and agents.')}</section>`}</div>
          </div>
        </div>
        ${FOOT[id] ? `<p class="cs-foot">${FOOT[id]}${id === 'docs' && d.excludes ? ' A setting here (claudeMdExcludes) tells Claude to skip some instruction files. Those still show as read.' : ''}</p>` : ''}
        ${copyBox(d, v)}${teamBox(v)}${offBox(v)}${goneBox(v)}
      </div>`;
  }

  /** Draws the section again, changing only what differs, so a text box keeps focus while typing. */
  function update(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view || !view.data || !document.querySelector('.dash-body .ri')) return;
    view.sync(body, render(view));
    const el = focusSel && document.querySelector(focusSel);
    if (el) el.focus();
  }
  const at = (act, id) => `[data-act="ri-${act}"]${id ? `[data-id="${id}"]` : ''}`;
  function addRule() {
    const a = ui.adding;
    if (!a || !a.text.trim() || ui.sent) return;
    ui.before = view.data.note ? view.data.note.id : 0;
    ui.sent = true;
    view.post({ type: 'rules:add', project: a.at[0] === 'p', list: a.at.slice(2), kind: a.kind, text: a.text });
  }
  /** "a:allow:0" -> { project, list, rule } */
  function ruleAt(id) {
    const [side, list, i] = id.split(':');
    const from = side === 'p' ? view.data.project : view.data.account;
    const l = from && from.lists.find((x) => x.id === list);
    const x = l && l.rules[Number(i)];
    return x && { project: side === 'p', list, rule: x.rule, text: x.text, shared: !!x.shared, idle: !!x.instead };
  }

  const changeRule = (act, r) => view.post(act === 'hook' ? { type: 'rules:hook-remove', id: r.id } : act === 'ask' ? { type: 'rules:ask', project: r.project, rule: r.rule } : act === 'fix' ? { type: 'rules:fix', project: r.project, list: r.list, rule: r.rule } : { type: 'rules:remove', project: r.project, list: r.list, rule: r.rule });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !view || !view.data || !/^ri-/.test(el.dataset.act)) return;
    const id = el.dataset.id;
    const act = el.dataset.act.slice(3);
    switch (act) {
      case 'tab':
        Object.assign(ui, START, { ideas: {}, first: {}, tab: id });
        return update(at('tab', id));
      case 'shorten':
        return view.post({ type: 'rules:shorten', key: id });
      case 'ideas':
        ui.ideas[id] = true;
        return update(`[data-act="ri-${ui.tab === 'hooks' ? 'hook' : 'agent'}"][data-id^="${id}:"]`);
      case 'ideas-no':
        delete ui.ideas[id];
        return update(at('ideas', id));
      case 'hook-remove': {
        const h = [...view.data.account.hooks, ...((view.data.project || {}).hooks || [])].find((x) => x.id === id);
        if (!h) return;
        if (h.own === false) ui.team = { act: 'hook', id, text: `The hook "${h.when}"` };
        else ui.off = { act: 'hook', id, text: h.does ? `${h.when}: ${h.does.toLowerCase()}` : h.when };
        return update();
      }
      case 'side':
        ui.side = id;
        return update(at('side', id));
      case 'first': {
        const [l, kind, text] = FIRST[Number(id.slice(2))];
        ui.first[id[0]] = true;
        return view.post({ type: 'rules:add', project: id[0] === 'p', list: l, kind, text });
      }
      case 'first-no':
        delete ui.first[id];
        return update();
      case 'protect':
        Object.assign(ui, START, { first: {}, ideas: { [id]: true }, tab: 'hooks' });
        return update(at('hook', `${id}:protect`));
      case 'hook-off':
      case 'hook-on':
      case 'agent-off':
      case 'agent-on':
        return view.post({ type: `rules:${act}`, [act.startsWith('hook') ? 'id' : 'key']: id });
      case 'agent-remove': {
        const inProject = ((view.data.project || {}).agents || []).find((x) => x.key === id);
        const a = inProject || view.data.account.agents.find((x) => x.key === id);
        if (a) ui.gone = { key: id, name: a.name, project: !!inProject };
        return update();
      }
      case 'gone-no':
        ui.gone = null;
        return update();
      case 'gone-yes': {
        const g = ui.gone;
        ui.gone = null;
        if (g) view.post({ type: 'rules:agent-remove', key: g.key });
        return update();
      }
      case 'hook':
      case 'agent':
        return view.post({ type: `rules:${act}`, project: id[0] === 'p', idea: id.slice(2) });
      case 'audit':
        return view.post({ type: 'rules:audit', project: id === 'project' });
      case 'create':
        return view.post({ type: 'rules:create', project: id === 'project' });
      case 'copy': {
        // The safety rules start ticked; the only account it can go to does too.
        const d = view.data;
        const free = d.others.filter((a) => ui.tab !== 'docs' || !a.hasDoc);
        ui.copy = { kind: ui.tab, lists: ui.tab === 'hooks' ? d.account.hooks.filter((h) => h.canOff).map((h) => h.id) : ui.tab === 'agents' ? d.account.agents.filter((a) => !a.org && !a.skipped).map((a) => a.key) : d.account.lists.filter((l) => l.id !== 'allow' && own(l).length).map((l) => l.id), to: free.length === 1 ? [free[0].id] : [] };
        return update();
      }
      case 'copy-no':
        ui.copy = null;
        return update();
      case 'copy-yes': {
        const c = ui.copy;
        if (!c || !c.to.length || (c.kind !== 'docs' && !c.lists.length)) return;
        ui.copy = null;
        view.post(c.kind === 'docs' ? { type: 'rules:copy-doc', to: c.to } : c.kind === 'hooks' ? { type: 'rules:copy-hooks', ids: c.lists, to: c.to } : c.kind === 'agents' ? { type: 'rules:copy-agents', keys: c.lists, to: c.to } : { type: 'rules:copy', lists: c.lists, to: c.to });
        return update();
      }
      case 'open':
        return view.post({ type: 'rules:open', key: id });
      case 'add':
        ui.adding = { at: id, kind: 'command', text: '' };
        return update(at('rule', id));
      case 'add-yes':
        return addRule();
      case 'add-no':
        ui.adding = null;
        return update(at('add', id));
      case 'remove':
      case 'fix':
      case 'ask': {
        const r = ruleAt(id);
        if (!r) return;
        if (r.shared) ui.team = { act, ...r };
        else if (act === 'remove') ui.off = { act, ...r };
        else return changeRule(act, r);
        return update();
      }
      case 'off-no':
        ui.off = null;
        return update();
      case 'off-yes': {
        const r = ui.off;
        ui.off = null;
        if (r) changeRule(r.act, r);
        return update();
      }
      case 'team-no':
        ui.team = null;
        return update();
      case 'team-yes': {
        const t = ui.team;
        ui.team = null;
        if (t) changeRule(t.act, t);
        return update();
      }
      case 'keep':
      case 'check': {
        const r = ruleAt(id);
        return r && view.post({ type: `rules:${act}`, rule: r.rule, project: r.project });
      }
      case 'undo':
        return view.post({ type: 'rules:undo', id: Number(id) });
      case 'note-close':
        ui.closedNote = view.data.note ? view.data.note.id : 0;
        view.post({ type: 'rules:note-close' });
        return update();
    }
  });
  document.addEventListener('change', (e) => {
    const { act, id } = (e.target && e.target.dataset) || {};
    if (ui.copy && (act === 'ri-copy-list' || act === 'ri-copy-to')) {
      const key = act === 'ri-copy-to' ? 'to' : 'lists';
      ui.copy = { ...ui.copy, [key]: e.target.checked ? [...ui.copy[key], id] : ui.copy[key].filter((x) => x !== id) };
      return update();
    }
    if (act !== 'ri-kind' || !ui.adding) return;
    ui.adding = { ...ui.adding, kind: e.target.value };
    update(at('rule', id));
  });
  document.addEventListener('input', (e) => {
    if (!e.target || !e.target.dataset || e.target.dataset.act !== 'ri-rule' || !ui.adding) return;
    ui.adding.text = e.target.value;
    ui.sent = false;
    update();
  });
  document.addEventListener('keydown', (e) => {
    if (!e.target || !e.target.dataset || e.target.dataset.act !== 'ri-rule' || e.isComposing) return;
    if (e.key === 'Enter') addRule();
    else if (e.key === 'Escape') {
      ui.adding = null;
      update(at('add', e.target.dataset.id));
    }
  });

  window.DashboardSections.rules = { title: 'Rules & instructions', render, keeps: true };
})();
