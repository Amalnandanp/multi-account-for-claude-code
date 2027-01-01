// Rules & instructions section of the dashboard, four tabs: Instructions, Rules, Hooks and Agents. Each starts with one
// sentence about what it is, then the picked account's part and the open project's part side by side. Data comes from
// src/rules-section.js; buttons send { type: 'rules:open', key }, { type: 'rules:add', list, kind, text },
// { type: 'rules:copy', lists, to }, { type: 'rules:copy-doc', to }, { type: 'rules:create', project },
// { type: 'rules:audit', project },
// { type: 'rules:hook', project, idea }, { type: 'rules:agent', project, idea },
// { type: 'rules:shorten', key }, { type: 'rules:remove', list, rule, project }, { type: 'rules:ask', rule, project }, { type: 'rules:keep' | 'rules:check', rule, project }
// or { type: 'rules:undo', id }, never a path.
(function () {
  'use strict';
  const TABS = [
    ['docs', 'Instructions', 'Text that Claude reads before it starts. It guides Claude, but it blocks nothing.', 'book'],
    ['rules', 'Rules', 'What Claude may do without asking, must ask about, or may never do. Claude Code enforces these.', 'shield'],
    ['hooks', 'Hooks', 'Commands that Claude Code runs by itself at certain moments. Some can stop an action.', 'terminal'],
    ['agents', 'Agents', 'Helpers that Claude can hand a job to. Each has its own instructions and can use its own model.', 'accounts'],
  ];
  // ideas: the sides whose ideas for a hook or an agent were opened, { a, p }; a side without any always shows them.
  // team: a change to a rule in the project's shared settings.json, waiting for a yes, { act, list, rule }.
  // adding: the open form, { at: 'a:deny' (the account's or the project's list), kind, text }.
  // copy: the pop-up that copies to other accounts, { kind: 'rules' | 'docs', lists, to }.
  const START = { ideas: {}, team: null, copy: null, adding: null, sent: false, before: 0 };
  const ui = { ...START, tab: 'docs', account: '', closedNote: 0 };
  const LIST_ABOUT = { allow: 'Claude does these without asking.', ask: 'Claude asks each time.', deny: "Claude can't do these." };
  const KINDS = [
    ['command', 'Run a command', 'npm test', 'Only this exact command. End it with a space and * to include anything after it, such as npm test *'],
    ['read', 'Read a file', '.env', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['edit', 'Edit a file', 'docs/**', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['site', 'Open a website', 'github.com', 'Only this address. Write *.github.com for the ones below it.'],
    ['own', 'Write the rule', 'Bash(npm run *)', "In Claude Code's own form, as in its /permissions menu."],
  ];
  /** By tab: [id (HOOK_IDEAS and AGENT_IDEAS in src/rules-section.js), name, what it does, which side offers it] */
  const IDEAS = {
    hook: [
      ['notify', 'Tell me when Claude needs me', 'A notification with a sound when Claude waits for your answer or finishes.', 'a'],
      ['protect', 'Protect files with secrets', 'Stops Claude before it opens or changes files such as .env.', 'ap'],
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
  const RISK = { wide: 'Too wide', harm: 'Can do harm' };
  let view = null;

  const ruleCount = (side) => (side ? side.lists.reduce((n, l) => n + l.rules.length, 0) : 0);
  const openRisks = (side) => (side ? side.lists[0].rules.filter((r) => r.risk && !r.kept).length : 0);
  const count = (d, tab) => [d.account, d.project].reduce((n, s) => n + (!s ? 0 : tab === 'rules' ? ruleCount(s) : s[tab].length), 0);
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

  function tabs(d) {
    const risks = openRisks(d.account) + openRisks(d.project);
    const one = ([id, label]) => `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="ri-tab" data-id="${id}" aria-selected="${ui.tab === id}">${label}${count(d, id) ? `<span class="sk-tab-count">${count(d, id)}</span>` : ''}${id === 'rules' && risks ? `<span class="ri-dot" data-tip="${plural(risks, 'rule')} to check"></span>` : ''}</button>`;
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
    const none = side.noDoc ? row('none', 'No CLAUDE.md yet', about(project ? 'Claude looks through the project, then writes one (/init).' : 'What Claude should know in every project. Claude asks you a few questions, then writes it.'), `<button type="button" class="btn ghost" data-act="ri-create" data-id="${project ? 'project' : 'account'}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent yet.">Create with Claude</button>`) : '';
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
    const mark = open ? `<span class="ri-mark ${x.risk}">${icon('alert', 'xs')}${RISK[x.risk]}</span>` : x.kept ? `<span class="ri-mark kept" data-tip="${esc(x.why)}" data-tip-wide>Kept by you</span><button type="button" class="link" data-act="ri-check" data-id="${id}">Check again</button>` : '';
    const remove = `<button type="button" class="icon-btn" data-act="ri-remove" data-id="${id}" aria-label="Remove: ${esc(x.text)}" data-tip="Remove this rule">${icon('close', 'xs')}</button>`;
    const why = open ? `<div class="ri-why"><p class="cs-hint">${esc(x.why)}</p>${x.risk === 'harm' ? `<button type="button" class="link" data-act="ri-ask" data-id="${id}">Ask each time</button>` : ''}<button type="button" class="link" data-act="ri-keep" data-id="${id}">Keep it</button></div>` : '';
    return `<li data-key="${esc(x.rule)}"${open ? ' class="ri-risky"' : ''}><div class="ri-line"><span class="ri-rule"${x.text === x.rule ? '' : ` data-tip="${esc(x.rule)}"`}>${esc(x.text)}</span>${mark}${remove}</div>${why}</li>`;
  }
  function rules(d, side, project, v) {
    if (!project && d.failed) return `<p class="ri-fail err-text">${v.esc(d.failed)} <button type="button" class="link" data-act="ri-open" data-id="${v.esc(d.settingsKey)}">Open the settings file</button></p>`;
    const list = (l) => `<section class="cs-rules-list" data-key="${l.id}"><h3>${l.title}<span class="cn-n">${l.rules.length}</span></h3><p class="cs-hint">${LIST_ABOUT[l.id]}</p>
      ${l.rules.length ? `<ul>${l.rules.map((x, i) => rule(x, i, l, project, v)).join('')}</ul>` : ''}
      ${form(l, project, v)}</section>`;
    const files = project ? `<div class="ri-files">${side.files.map((f) => openButton(f.key, f.name, v, `Open ${v.esc(f.name)}`)).join('')}<p class="cs-hint">New rules are saved in settings.local.json, for you only.${side.files.some((f) => !f.own) ? ' Your team may share settings.json.' : ''}</p></div>` : '';
    return `<div class="cs-rules ri-lists">${side.lists.map(list).join('')}${files}</div>`;
  }

  /** Asked before a rule in the file a team may share is changed. */
  function teamBox(v) {
    const t = ui.team;
    if (!t) return '';
    const go = t.act === 'ask' ? 'Ask each time' : 'Remove';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="team" aria-labelledby="ri-team-t" aria-describedby="ri-team-d">
        <h2 id="ri-team-t">Change this rule for your team too?</h2>
        <p id="ri-team-d">${v.esc(t.text)} is in the project's settings.json. If your team shares that file, the change reaches them when you commit it.</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-team-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-team-yes">${go}</button></div>
      </dialog>`;
  }

  // ---------- Copying to other accounts ----------
  /** The button in the account's card head, when there is something to copy and somewhere to copy it to. */
  function copyButton(d, id) {
    const some = id === 'rules' ? !d.failed && ruleCount(d.account) : id === 'docs' ? !d.account.noDoc : 0;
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
    const tick = (act, id, on, label, note, off) => `<label class="sk-cf-row${off ? ' off' : ''}"><input type="checkbox" data-act="ri-${act}" data-id="${esc(id)}"${on ? ' checked' : ''}${off ? ' disabled' : ''}><span class="ri-tick">${esc(label)}</span>${note ? `<span class="muted">${note}</span>` : ''}</label>`;
    const risks = openRisks(d.account);
    const lists = d.account.lists.map((l) => tick('copy-list', l.id, c.lists.includes(l.id), l.title, `${plural(l.rules.length, 'rule')}${l.id === 'allow' && risks ? `, ${risks} to check` : ''}`, !l.rules.length)).join('');
    const main = d.account.docs.find((f) => f.kind === 'main' && !f.org);
    const to = d.others.map((a) => tick('copy-to', a.id, c.to.includes(a.id), a.label, docsToo && a.hasDoc ? 'Has its own CLAUDE.md' : '', docsToo && a.hasDoc)).join('');
    const ready = c.to.length && (docsToo || c.lists.length);
    const says = docsToo ? `An account's own CLAUDE.md is never replaced. Later changes aren't copied along.${main && main.imports ? ' Files it loads with @ aren\'t copied.' : ''}` : 'Rules are only added. Nothing is removed there, and a rule that is already stricter there stays as it is.';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="copy-${c.kind}" aria-labelledby="ri-copy-t" aria-describedby="ri-copy-d">
        <h2 id="ri-copy-t">Copy ${esc(v.account.label)}'s ${docsToo ? 'CLAUDE.md' : 'rules'} to other accounts</h2>
        ${docsToo ? '' : `<div class="ri-pick" role="group" aria-label="Which rules"><h3>Which rules</h3><div class="sk-cf-list">${lists}</div></div>`}
        <div class="ri-pick" role="group" aria-label="To"><h3>To</h3><div class="sk-cf-list">${to}</div></div>
        <p id="ri-copy-d" class="muted">${says}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-copy-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-copy-yes"${ready ? '' : ' disabled'}>Copy ${docsToo ? 'CLAUDE.md' : 'rules'}</button></div>
      </dialog>`;
  }

  // ---------- Hooks and agents ----------
  function ideas(kind, has, project, v) {
    const s = project ? 'p' : 'a';
    if (has && !ui.ideas[s]) return `<div class="ri-more"><button type="button" class="link cs-add" data-act="ri-ideas" data-id="${s}">${v.icon('add', 'xs')}Add ${kind === 'hook' ? 'a hook' : 'an agent'}</button></div>`;
    return IDEAS[kind].filter((x) => x[3].includes(s)).map(([id, name, text]) => row(`idea-${id}`, name, about(text), `<button type="button" class="btn ghost" data-act="ri-${kind}" data-id="${s}:${id}" aria-label="Create with Claude: ${name}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent or changed yet." data-tip-wide>Create with Claude</button>`)).join('');
  }
  function hooks(d, side, project, v) {
    const { esc } = v;
    // Not when a new hook wouldn't run, or the file can't be changed.
    const more = d.hooksOff === 'org' || (!project && d.failed) ? '' : ideas('hook', side.hooks.length, project, v);
    if (!side.hooks.length) return nothing('No hooks yet', `${project ? 'This project runs nothing by itself.' : 'This account runs nothing by itself.'}${more ? ' Pick one to start with. Claude shows you the hook before it adds it.' : ''}`) + more;
    return side.hooks.map((h, i) => row(`hook-${i}`, `${esc(h.when)}${h.org ? tag('Set by your organization') : ''}`, about(esc(`${h.only ? `For ${h.only}. ` : ''}${h.runs}`)) + about(h.canStop ? 'Can stop it.' : ''), openButton(h.key, 'the file with this hook', v, 'Open file'))).join('') + more;
  }
  function agents(side, project, v) {
    const { esc } = v;
    const more = ideas('agent', side.agents.length, project, v);
    if (!side.agents.length) return nothing('No agents yet', `${project ? 'This project adds none.' : 'This account has none of its own.'} Pick one to start with. Claude shows you the agent before it adds it.`) + more;
    return side.agents.map((a, i) => {
      const model = !a.model || a.model === 'inherit' ? 'Same model as the chat' : `Model: ${/^[a-z]+$/.test(a.model) ? a.model[0].toUpperCase() + a.model.slice(1) : a.model}`;
      const tools = a.tools.length ? `Tools: ${a.tools.slice(0, 6).join(', ')}${a.tools.length > 6 ? ` and ${a.tools.length - 6} more` : ''}` : 'All tools';
      const bad = a.skipped || (a.off ? 'Off: a rule under Never blocks it.' : a.hidden ? 'Not used here: another agent with this name comes first.' : '');
      return row(`agent-${i}`, `${esc(a.name)}${a.org ? tag('Set by your organization') : ''}`, about(esc(a.about)) + (a.skipped ? '' : about(esc(`${model} · ${tools}`))) + about(esc(bad), true), openButton(a.key, a.name, v));
    }).join('') + more;
  }

  const FOOT = {
    docs: 'A CLAUDE.md in a folder inside the project is read when Claude works in that folder. It isn\'t listed here.',
    rules: 'Only common risks are checked. A rule without a mark can still be risky.',
    hooks: 'Hooks that come with a plugin or a skill aren\'t listed here, and neither are Git\'s own hooks, which Git runs when you pull or change branch.',
    agents: 'Claude Code also has its own agents, such as Explore and Plan. Those, and agents from plugins, aren\'t listed here.',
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
    if (ui.account !== v.account.id) Object.assign(ui, START, { ideas: {}, account: v.account.id });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading rules and instructions…</p></div>`;
    const d = v.data;
    // The form closes once its rule is in; when it was refused, what was typed stays.
    if (ui.sent && d.note && d.note.id !== ui.before) {
      if (d.note.tone !== 'error') ui.adding = null;
      ui.sent = false;
    }
    const [id, title, says, ico] = TABS.find(([t]) => t === ui.tab);
    const draw = (side, project) => (id === 'docs' ? docs(side, project, v) : id === 'rules' ? rules(d, side, project, v) : id === 'hooks' ? hooks(d, side, project, v) : agents(side, project, v));
    const head = (mark, name, text) => `<div class="ri-side-head"><span class="ri-side-ico" aria-hidden="true">${mark}</span><div><h2>${esc(name)}</h2><p class="cs-hint">${text}</p></div></div>`;
    const off = id === 'hooks' && d.hooksOff ? `<p class="ri-off cs-warn">${d.hooksOff === 'org' ? 'Your organization allows only its own hooks, so the others here don\'t run.' : 'Hooks are turned off in a settings file (disableAllHooks), so these don\'t run.'}</p>` : '';
    return `
      <div class="sk cn cs ri" data-scroll="ri-page">
        ${tabs(d)}
        ${note(d.note, v)}
        <div role="tabpanel" data-key="${id}" aria-label="${title}">
          <p class="ri-says">${says}</p>${off}
          <div class="cs-cols">
            <div data-key="account">${head(icon('account', ''), v.account.label, 'Used in every project you open with this account')}${card(ico, title, draw(d.account, false), v, auditButton(d, id, false) + copyButton(d, id))}</div>
            <div data-key="project">${d.project ? `${head(icon('folder', ''), d.project.name, 'The open project. Used with any account')}${card(ico, title, draw(d.project, true), v, auditButton(d, id, true))}` : `${head(icon('folder', ''), 'No project is open', 'The open project\'s part shows here')}<section class="cs-card" data-key="card">${nothing('No project is open', 'Open a folder to see its instructions, rules, hooks and agents.')}</section>`}</div>
          </div>
        </div>
        <p class="cs-foot">${FOOT[id]}</p>
        ${copyBox(d, v)}${teamBox(v)}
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
    if (!a || !a.text.trim()) return;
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
    return x && { project: side === 'p', list, rule: x.rule, text: x.text, shared: !!x.shared };
  }

  const changeRule = (act, r) => view.post(act === 'ask' ? { type: 'rules:ask', project: r.project, rule: r.rule } : { type: 'rules:remove', project: r.project, list: r.list, rule: r.rule });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !view || !view.data || !/^ri-/.test(el.dataset.act)) return;
    const id = el.dataset.id;
    const act = el.dataset.act.slice(3);
    switch (act) {
      case 'tab':
        Object.assign(ui, START, { ideas: {}, tab: id });
        return update(at('tab', id));
      case 'shorten':
        return view.post({ type: 'rules:shorten', key: id });
      case 'ideas':
        ui.ideas[id] = true;
        return update(`[data-act="ri-${ui.tab === 'hooks' ? 'hook' : 'agent'}"][data-id^="${id}:"]`);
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
        ui.copy = { kind: ui.tab === 'docs' ? 'docs' : 'rules', lists: d.account.lists.filter((l) => l.id !== 'allow' && l.rules.length).map((l) => l.id), to: free.length === 1 ? [free[0].id] : [] };
        return update();
      }
      case 'copy-no':
        ui.copy = null;
        return update();
      case 'copy-yes': {
        const c = ui.copy;
        if (!c || !c.to.length || (c.kind === 'rules' && !c.lists.length)) return;
        ui.copy = null;
        view.post(c.kind === 'docs' ? { type: 'rules:copy-doc', to: c.to } : { type: 'rules:copy', lists: c.lists, to: c.to });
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
      case 'ask': {
        const r = ruleAt(id);
        if (!r) return;
        if (!r.shared) return changeRule(act, r);
        ui.team = { act, ...r };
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
