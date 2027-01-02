// Rules & instructions section of the dashboard, four tabs: Instructions, Permissions (id `rules`), Hooks and Agents. Each (its
// tooltip says what it is) has a list in two groups that open and close, the picked account's entries and the open project's,
// a filter for either, and the details of the one that is picked. Laid out with the Skills section's styles. Data comes from src/rules-section.js;
// buttons send { type: 'rules:open', key }, { type: 'rules:add', list, kind, text },
// { type: 'rules:copy', lists, to }, { type: 'rules:copy-doc', to }, { type: 'rules:create', project },
// { type: 'rules:audit' | 'rules:reveal' | 'rules:doc-remove', key },
// { type: 'rules:hook', project, idea }, { type: 'rules:agent', project, idea },
// { type: 'rules:hook-remove' | 'rules:hook-off' | 'rules:hook-on', id }, { type: 'rules:copy-hooks', ids, to }, { type: 'rules:copy-agents', keys, to },
// { type: 'rules:agent-off' | 'rules:agent-on' | 'rules:agent-remove', key },
// { type: 'rules:shorten', key }, { type: 'rules:remove', list, rule, project }, { type: 'rules:ask', rule, project }, { type: 'rules:move', list, to, rule, project }, { type: 'rules:fix', list, rule, project }, { type: 'rules:keep' | 'rules:check', rule, project }
// or { type: 'rules:undo', id }, never a path.
(function () {
  'use strict';
  // Id, name, what its info icon explains (one paragraph each), icon.
  const TABS = [
    ['docs', 'Instructions', ['Your notes for Claude: how to run the tests, how you like the code, what to leave alone. Claude reads them before it starts, so you don\'t have to repeat yourself.', 'They guide Claude, but they block nothing. To stop Claude from doing something, use Permissions.'], 'book'],
    ['rules', 'Permissions', ['What Claude may do without asking, what it must ask about first, and what it may never do. Claude Code enforces these.', 'The account\'s and the project\'s rules count together: Never beats Always ask, and both beat Always allowed. Anything without a rule follows the mode a chat starts in, which you set in Claude settings.', 'Only common risks are marked, so a rule without a mark can still be risky.'], 'shield'],
    ['hooks', 'Hooks', ['Commands that Claude Code runs by itself at certain moments, such as formatting a file after each edit. Some can stop an action.', 'Hooks from plugins and skills aren\'t listed here, and neither are Git\'s own hooks.'], 'terminal'],
    ['agents', 'Agents', ['Helpers that Claude can hand a job to, such as reviewing code. Each has its own instructions and can use its own model. To use one, ask Claude for it by name.', 'When two have the same name, the project\'s is used. Under those are the agents from your plugins and the ones that come with Claude Code. An agent of your own named like one of Claude Code\'s, such as Explore, replaces it.'], 'accounts'],
  ];
  // from: whose entries show, 'all' | 'a' (the account) | 'p' (the project) | 'check'. selected: the picked entry's key.
  // closed: the lists of rules that are folded. where: the side something new is for, 'a' | 'p', or '' to follow the filter.
  // ideas: the pop-up with ideas for a hook or an agent is open. tips: the groups whose suggestions are open.
  // team: a change to a rule or hook in the project's shared settings.json, waiting for a yes, { act, text, … }.
  // off: a rule or hook to remove, waiting for a yes, { act, text, … }.
  // gone: the agent to delete, waiting for a yes, { key, name, project }.
  // adding: the pop-up that adds a rule, { list, kind, text }; refused: its rule wasn't saved.
  // copy: the pop-up that copies to other accounts, { kind: 'rules' | 'docs', lists, to }.
  const START = { selected: '', where: '', ideas: false, gone: null, team: null, off: null, copy: null, adding: null, refused: false, sent: false, before: 0 };
  const ui = { ...START, tab: 'docs', from: 'all', closed: new Set(), tips: new Set(), account: '', closedNote: 0 };
  const LIST_NAME = { allow: 'Always allowed', ask: 'Always ask', deny: 'Never' };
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
  /** Rules to suggest: [list, kind, text, name, what it does, which side offers it] */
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
  const extras = (d) => d.extraAgents || [];
  const count = (d, tab) => [d.account, d.project].reduce((n, s) => n + (!s ? 0 : tab === 'rules' ? ruleCount(s) : s[tab].length), tab === 'agents' ? extras(d).length : 0);
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

  const info = (label, says, v) => `<span class="info" tabindex="0" role="img" aria-label="${label}: ${says.join(' ')}">${v.icon('info', 'xs')}<span class="tipbox">${says.map((p) => `<p>${p}</p>`).join('')}</span></span>`;
  function tabs(d, v) {
    const risks = toCheck(d.account) + toCheck(d.project);
    const one = ([id, label, says]) => `<span class="ri-tab" role="presentation"><button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="ri-tab" data-id="${id}" aria-selected="${ui.tab === id}"${id === 'rules' && risks ? ` aria-label="${label}, ${count(d, id)}, ${risks} to check" data-tip="${plural(risks, 'rule')} to check"` : ''}>${id === 'rules' && risks ? `<span class="ri-warn">${v.icon('warning', 'xs')}</span>` : ''}${label}${count(d, id) ? `<span class="sk-tab-count">${count(d, id)}</span>` : ''}</button>${info(label, says, v)}</span>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Rules and instructions views">${TABS.map(one).join('')}</div>`;
  }
  const openButton = (key, name, v) => `<button type="button" class="btn ghost" data-act="ri-open" data-id="${v.esc(key)}" aria-label="Open ${v.esc(name)}">Open</button>`;
  const markOf = (text, tone, v) => `<span class="ri-mark ${tone}">${tone === 'harm' || tone === 'wide' ? v.icon('alert', 'xs') : ''}${text}</span>`;
  /** One line of a list of ideas: a name, a sentence, and its button. */
  const row = (key, name, about, right) => `<div class="cs-row ri-row" data-key="${key}"><div class="ri-text"><h4>${name}</h4>${about}</div><div class="cs-control">${right}</div></div>`;
  const about = (text, bad) => (text ? `<p class="${bad ? 'cs-warn' : 'cs-hint'}">${text}</p>` : '');
  const callout = (text, v, tone = '') => (text ? `<p class="sk-callout${tone ? ` ${tone}` : ''}">${v.icon(tone ? 'alert' : 'info', 'xs')}<span>${text}</span></p>` : '');

  // ---------- The entries of a tab ----------
  // Each is { id: what a click sends, key: what it is, side, name, sub, mark, org, team, check } with what its details show:
  // `col` is the html at the end of its row. { text, says (callouts), facts: [[name, html]], btns: [html], quick: buttons in the row itself }. One with `button` is a file that is missing: nothing to pick.
  const sidesOf = (d) => [['a', d.account, false], ['p', d.project, true]].filter(([, side]) => side);
  const usedIn = (d, project, v) => v.esc(project ? `${d.project.name}, with any account` : `Every project, with the account ${v.account.label}`);
  function docItems(d, v) {
    const { esc } = v;
    return sidesOf(d).flatMap(([s, side, project]) => {
      const gap = side.badDoc
        ? [{ id: `${s}:bad`, key: `${s}:bad`, side: s, name: 'CLAUDE.md', sub: "This file is there, but it can't be read on this computer.", button: openButton(side.badDoc, 'CLAUDE.md', v) }]
        : side.noDoc
          ? [{ id: `${s}:none`, key: `${s}:none`, side: s, name: 'No CLAUDE.md yet', sub: project ? 'Claude looks through the project, then writes one (/init).' : 'What Claude should know in every project. Claude asks you a few questions, then writes it.', button: `<button type="button" class="btn line" data-act="ri-create" data-id="${project ? 'project' : 'account'}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent yet.">${v.icon('sparkle', 'xs')}Create with Claude</button>` }]
          : [];
      return gap.concat(side.docs.map((f, i) => {
        const what = {
          main: f.org ? 'From your organization. Claude reads this in every chat.' : project ? 'Claude reads this in every chat in this project.' : 'Claude reads this in every chat with this account.',
          local: 'Your own notes for this project. Meant to stay out of git.',
          extra: f.paths && f.paths.length ? `Extra file, read when Claude works on ${f.paths.slice(0, 3).join(', ')}${f.paths.length > 3 ? ' and more' : ''}.` : 'Extra file, read in every chat.',
          agents: { yes: 'Claude reads this, because there is no CLAUDE.md.', through: 'Claude reads this through another file here.', no: 'For other coding tools. Claude normally skips it when there is a CLAUDE.md.' }[f.read],
        }[f.kind];
        const long = f.long === 'lines' ? 'Over 200 lines. Claude follows long files less well.' : f.long === 'chars' ? 'Over 40,000 characters. Long files use more of your limit, and Claude follows them less well.' : '';
        const shorten = long && !f.org ? `<button type="button" class="btn" data-act="ri-shorten" data-id="${esc(f.key)}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent or changed yet." data-tip-wide>${v.icon('sparkle', 'xs')}Shorten with Claude</button>` : '';
        const canDelete = d.canTrash && !f.org;
        // Claude Code's own check, /doctor prompt-audit, for this one file.
        const audit = d.audit && f.canCheck ? `<button type="button" class="btn line" data-act="ri-audit" data-id="${esc(f.key)}" aria-label="Check with Claude: ${esc(f.name)}" data-tip="Opens a Claude chat with /doctor prompt-audit filled in for this file. It looks for old instructions, missing files and contradictions. Nothing is sent or changed yet." data-tip-wide>${v.icon('sparkle', 'xs')}Check with Claude</button>` : '';
        return {
          id: `${s}:docs:${i}`, key: f.key, copyId: f.key, side: s, org: f.org, name: f.name, sub: '', check: !!long && !f.org,
          col: '',
          // Most files are read in every chat, so only the others say when.
          mark: (f.kind === 'extra' && f.paths && f.paths.length ? markOf('Some files', '', v) : f.read === 'no' ? markOf('Not read', '', v) : '') + (long ? markOf('Long', 'harm', v) : ''),
          text: what,
          says: callout(long, v, 'warn'),
          facts: [['Length', plural(f.lines, 'line')], ['Used in', f.org ? 'Every project' : usedIn(d, project, v)], ['Also loads', f.imports ? plural(f.imports, 'more file') : '']],
          btns: [openButton(f.key, f.name, v), audit, shorten],
          place: f.at ? `<section class="sk-plugin sk-places" aria-label="Where it is">
              <h3>Where it is</h3>
              <div class="sk-at">
                <div><b>This computer</b>${f.from ? '<span class="muted">Above the open folder</span>' : ''}<span class="sk-path muted" data-tip-trunc>${esc(f.at)}</span></div>
                ${d.canShow ? `<button type="button" class="btn ghost" data-act="ri-reveal" data-id="${esc(f.key)}" aria-label="Show the folder of ${esc(f.name)}">${v.icon('folder', 'xs')}Show</button>` : ''}
                ${canDelete ? `<button type="button" class="btn ghost sk-delete" data-act="ri-doc-remove" data-id="${esc(f.key)}" aria-label="Delete ${esc(f.name)}">${v.icon('trash', 'xs')}Delete</button>` : ''}
              </div>
            </section>` : '',
          last: canDelete ? `<button type="button" class="icon-btn ri-bin" data-act="ri-doc-remove" data-id="${esc(f.key)}" data-tip="Delete" aria-label="Delete ${esc(f.name)}">${v.icon('trash', 'xs')}</button>` : d.canTrash ? '<span class="ri-bin-gap"></span>' : '',
          // A file without a check keeps its place free, so the Open buttons line up.
          quick: openButton(f.key, f.name, v) + (audit || (d.audit ? `<span class="btn line ri-blank" aria-hidden="true">${v.icon('sparkle', 'xs')}Check with Claude</span>` : '')) + shorten,
        };
      }));
    });
  }

  function ruleItems(d, v) {
    const { esc } = v;
    return sidesOf(d).flatMap(([s, side, project]) => side.lists.flatMap((l) => l.rules.map((x, i) => {
      const id = `${s}:${l.id}:${i}`;
      const open = !!x.risk && !x.kept;
      const act = (name, label, main) => `<button type="button" class="btn${main ? '' : ' ghost'}" data-act="ri-${name}" data-id="${id}">${label}</button>`;
      const remove = x.org ? '' : `<button type="button" class="icon-btn ri-bin" data-act="ri-remove" data-id="${id}" data-tip="Remove" aria-label="Remove: ${esc(x.text)}">${v.icon('trash', 'xs')}</button>`;
      const file = x.org ? null : !project ? { key: d.settingsKey, name: 'settings.json' } : side.files.find((f) => f.own === !x.shared);
      return {
        // Without its list, so it stays picked when it moves.
        id, key: `${s}:${x.rule}`, copyId: `${l.id}:${x.rule}`, side: s, list: l.id, col: '', org: x.org, team: x.shared, name: x.text, sub: '', check: open || (!!x.instead && !x.org),
        mark: `${x.instead ? markOf('Has no effect', 'harm', v) : ''}${open ? markOf(RISK[x.risk], x.risk, v) : x.kept ? markOf('Kept by you', 'kept', v) : ''}`,
        text: '',
        says: callout(x.instead ? `Claude Code checks files with Read and Edit rules only, so this one ${l.id === 'deny' ? 'protects nothing' : 'does nothing'}.` : '', v, 'warn') + callout(x.risk ? esc(x.why) : '', v, open ? 'warn' : '') + callout(x.instead ? '' : limits(l.id, x, d, s), v),
        facts: [['List', listPick({ list: l.id, org: x.org, key: `${s}:${x.rule}`, name: x.text }, v)], ['Used in', x.org ? 'Every project' : usedIn(d, project, v)], ['Rule', `<code>${esc(x.rule)}</code>`], ['Saved in', x.org ? "Your organization's settings" : esc((file || {}).name || '')]],
        btns: [file ? openButton(file.key, file.name, v) : '', x.instead && !x.org ? act('fix', `Use ${esc(x.instead)}`, true) : '', open && x.canAsk ? act('ask', 'Ask each time', true) : '', open ? act('keep', 'Keep it') : '', x.kept ? act('check', 'Check again') : '', x.org ? '' : `<button type="button" class="btn ghost sk-delete" data-act="ri-remove" data-id="${id}" aria-label="Remove: ${esc(x.text)}">${v.icon('trash', 'xs')}Remove</button>`],
        quick: file ? openButton(file.key, file.name, v) : '',
        // The bin is always last; a rule that can't be removed keeps its place free, so the lists line up.
        last: remove || '<span class="ri-bin-gap"></span>',
      };
    })));
  }
  /** What a rule doesn't cover, said where it matters. */
  function limits(list, x, d, s) {
    if (list === 'deny' && /^(Read|Edit)\(/.test(x.rule)) return `Claude's own tools and simple commands such as cat are stopped. A script, or a search through a whole folder, can still get to these files. Don't count on this alone for passwords and keys.${d.hooksOff !== 'org' ? ` <button type="button" class="link" data-act="ri-protect" data-id="${s}">Add a hook that also checks commands</button>` : ''}`;
    if (list === 'allow' && x.shared) return 'This counts only after you trust this folder in Claude Code.';
    return '';
  }

  function hookItems(d, v) {
    const { esc } = v;
    return sidesOf(d).flatMap(([s, side, project]) => side.hooks.map((h, i) => {
      const power = h.off ? `<button type="button" class="btn" data-act="ri-hook-on" data-id="${esc(h.id)}">Turn on</button>` : h.canOff ? `<button type="button" class="btn ghost" data-act="ri-hook-off" data-id="${esc(h.id)}" data-tip="It stops running. Account Hub keeps it, so you can turn it on again here." data-tip-wide>Turn off</button>` : '';
      const remove = h.org ? '' : `<button type="button" class="btn ghost sk-delete" data-act="ri-hook-remove" data-id="${esc(h.id)}" aria-label="Remove this hook: ${esc(h.when)}">${v.icon('trash', 'xs')}Remove</button>`;
      const only = h.forWhat || (h.only ? `Only for ${h.only}.` : '');
      return {
        // Without its id, so it stays picked when it is turned off or on.
        id: `${s}:hooks:${i}`, copyId: h.id, key: `${s}:${h.when}:${h.only}:${h.runs}`, side: s, org: h.org, team: h.own === false && !h.org, name: h.when, sub: [h.does ? `${h.does}.` : h.runs, only].filter(Boolean).join(' '),
        col: h.off ? markOf('Off', '', v) : d.hooksOff && !(h.org && d.orgHooksRun) && !(h.org && d.hooksOff === 'org') ? markOf("Doesn't run", '', v) : 'On',
        mark: h.off ? markOf('Off', '', v) : '',
        text: h.does ? esc(`${h.does}.`) : '',
        says: callout(h.canStop ? 'It can stop Claude from going on.' : '', v),
        facts: [['Used in', h.org ? 'Every project' : usedIn(d, project, v)], ['Limited to', esc(only)], ['Runs', `<code>${esc(h.runs.replace(/^Runs: /, ''))}</code>`]],
        btns: [openButton(h.key, 'the file with this hook', v), power, remove],
      };
    }));
  }

  /** What an agent's file lets it do beyond its tools. Claude Code uses the agent's mode only when the chat is in Manual or Don't ask. */
  function agentPowers(a) {
    const mode = { acceptEdits: 'In a Manual chat it edits files without asking.', auto: 'In a Manual chat it works in Auto: a safety check decides, and it seldom asks.', dontAsk: 'It never asks: what would need a question is refused.', plan: 'It only reads and plans.', bypassPermissions: 'It asks nothing when the chat is in Bypass permissions.', manual: '' }[a.mode];
    return [mode === undefined && a.mode ? `Its own mode: ${a.mode}.` : mode, a.hasHooks ? 'It runs its own hooks.' : '', a.connectors && a.connectors.length ? `It uses its own connectors: ${a.connectors.slice(0, 4).join(', ')}${a.connectors.length > 4 ? ' and more' : ''}.` : ''].filter(Boolean).join(' ');
  }
  /** What a model is called; `fixed` agents don't follow the model for helpers unless it is for every helper. */
  const modelOf = (a, d) => ((!a.model && d.helperModel && !a.fixed) || (d.helperEvery && (a.fixed || a.model)) ? 'The one for helpers in Claude settings' : !a.model || a.model === 'inherit' ? `Same as the chat${a.onFable ? `, or ${a.onFable} when the chat runs on Fable` : ''}` : /^[a-z]+$/.test(a.model) ? a.model[0].toUpperCase() + a.model.slice(1) : a.model);
  function toolsOf(a) {
    const tools = a.tools.length ? `${a.tools.slice(0, 6).join(', ')}${a.tools.length > 6 ? ` and ${a.tools.length - 6} more` : ''}` : 'All tools';
    return `${tools}${a.without && a.without.length ? ` except ${a.without.slice(0, 6).join(', ')}` : ''}`;
  }
  const askFor = (a, v) => `Ask in a chat: "${v.esc(a.ask || `Use the ${a.name} agent.`)}"`;
  const agentMark = (a, v) => (a.skipped ? markOf('Not loaded', 'harm', v) : a.off ? markOf('Off', '', v) : a.hidden ? markOf(a.builtIn ? 'Replaced' : 'Not used', '', v) : '');
  function agentItems(d, v) {
    const { esc } = v;
    const own = sidesOf(d).flatMap(([s, side, project]) => side.agents.map((a, i) => {
      const power = a.canOn ? `<button type="button" class="btn" data-act="ri-agent-on" data-id="${esc(a.key)}">Turn on</button>` : a.canOff && !a.off && !a.hidden ? `<button type="button" class="btn ghost" data-act="ri-agent-off" data-id="${esc(a.key)}" data-tip="Claude stops using it in new chats. The file stays." data-tip-wide>Turn off</button>` : '';
      const del = d.canTrash && !a.org ? `<button type="button" class="btn ghost sk-delete" data-act="ri-agent-remove" data-id="${esc(a.key)}" aria-label="Delete ${esc(a.name)}">${v.icon('trash', 'xs')}Delete</button>` : '';
      const bad = a.skipped || (a.off ? 'Off: a rule under Never blocks it.' : a.hidden ? 'Not used here: another agent with this name comes first.' : '');
      return {
        id: `${s}:agents:${i}`, key: a.key, copyId: a.key, side: s, org: a.org, name: a.name, sub: a.about,
        col: a.skipped || a.off || a.hidden ? '' : 'On',
        mark: agentMark(a, v),
        text: esc(a.about),
        says: callout(esc(bad), v, 'warn') + callout(a.replaces && !a.off ? `Claude uses it instead of its own ${esc(a.name)}.` : '', v) + (a.skipped ? '' : callout(esc(agentPowers(a)), v, /^(acceptEdits|auto|bypassPermissions)$/.test(a.mode) || a.hasHooks ? 'warn' : '')),
        facts: [['To use it', a.skipped || a.off || a.hidden ? '' : askFor(a, v)], ['Model', a.skipped ? '' : esc(modelOf(a, d))], ['Tools', a.skipped ? '' : esc(toolsOf(a))], ['Used in', a.org ? 'Every project' : usedIn(d, project, v)]],
        btns: [openButton(a.key, a.name, v), power, del],
      };
    }));
    return [...own, ...extras(d).map((a, i) => ({
      id: `c:agents:${i}`, key: a.key, side: 'c', name: a.name, sub: a.hidden && !a.off ? `Your own ${a.name} is used instead.` : a.about,
      // No "On": these can't be switched here, so a row only says when one is off or replaced.
      mark: agentMark(a, v),
      tag: a.builtIn ? '' : 'Plugin',
      text: esc(a.about),
      says: callout(a.offBy === 'env' ? 'Off: a setting (CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS) turns it off.' : a.off ? 'Off: a rule under Never blocks it.' : a.hidden ? 'Your own agent with this name is used instead.' : '', v, a.off ? 'warn' : ''),
      facts: [["When it's used", esc(a.when || '')], ['To use it', a.off || a.hidden || (a.builtIn && !a.ask) ? '' : askFor(a, v)], ['Model', esc(modelOf(a, d))], ['Tools', a.toolsUnknown ? '' : esc(toolsOf(a))], ['Comes from', a.builtIn ? 'Claude Code' : `The plugin ${esc(a.plugin)}`]],
      btns: [a.builtIn ? '' : openButton(a.key, a.name, v)],
    }))];
  }
  function itemsOf(d, v) {
    const can = new Set(copies(d, ui.tab).map(([id]) => id));
    const copyOf = (x) => (x.side === 'a' && !x.org && can.has(x.copyId) ? x.copyId : '');
    const all = (ui.tab === 'docs' ? docItems : ui.tab === 'rules' ? ruleItems : ui.tab === 'hooks' ? hookItems : agentItems)(d, v).map((x) => ({ ...x, copy: copyOf(x), gap: !!can.size }));
    // The same hook can be there twice.
    const seen = new Map();
    return all.map((x) => {
      const n = (seen.get(x.key) || 0) + 1;
      seen.set(x.key, n);
      return n > 1 ? { ...x, key: `${x.key}#${n}` } : x;
    });
  }

  // ---------- Rules ----------
  /** The project's settings files that can't be read: what is in them isn't shown. */
  const badFiles = (side, v) => (side.bad || []).map((f) => `<p class="ri-fail err-text">${v.esc(`${f.name} ${f.why}`)} <button type="button" class="link" data-act="ri-open" data-id="${v.esc(f.key)}">Open ${v.esc(f.name)}</button></p>`).join('');
  const failed = (d, v) => `<p class="ri-fail err-text">${v.esc(d.failed)} <button type="button" class="link" data-act="ri-open" data-id="${v.esc(d.settingsKey)}">Open the settings file</button></p>`;
  const GIT = { ignored: ' Git ignores that file.', open: ' When you add one there, Git is told to ignore that file.' };
  /** Only the mode in which rules hardly count is worth a line; for the rest, see the info icon and Claude settings. */
  function starts(d) {
    const s = d.start;
    const panel = s && s.by !== 'org' && s.panel === 'bypassPermissions';
    if (!s || (s.mode !== 'bypassPermissions' && !panel)) return '';
    return `<p class="cs-warn" data-key="start">New chats${s.mode === 'bypassPermissions' ? '' : ' in the Claude Code panel'} start in Bypass permissions, so Claude does nearly everything without asking. Never still counts. <button type="button" class="link" data-act="nav" data-id="claude">Change in Claude settings</button></p>`;
  }
  /** The side something new is for: the one picked, else the one the filter shows. */
  const whereTo = (d) => (d.project && (ui.where || (ui.from === 'p' ? 'p' : 'a')) === 'p' ? 'p' : 'a');
  const wherePick = (d, v) => (d.project ? `<div class="sk-chips ri-where" role="group" aria-label="Where it counts">${[['a', `${v.account.label} (every project)`], ['p', `${d.project.name} (this project)`]].map(([s, label]) => `<button type="button" class="sk-chip${whereTo(d) === s ? ' on' : ''}" data-act="ri-where" data-id="${s}" aria-pressed="${whereTo(d) === s}">${v.esc(label)}</button>`).join('')}</div>` : '');

  /** What can be suggested for one side: rules, hooks or agents that aren't there yet, as rows with their button. */
  function suggestions(s, d, v) {
    const side = s === 'p' ? d.project : d.account;
    if (ui.tab === 'docs' || !canAdd(d) || (ui.tab !== 'agents' && ((s === 'a' && d.failed) || (side.bad && side.bad.length)))) return [];
    if (ui.tab !== 'rules') return ideas(kindOf(), s, v);
    const has = (l, rule) => side.lists.find((x) => x.id === l).rules.some((r) => r.rule === rule);
    return FIRST.map((x, i) => [x, i]).filter(([x]) => x[5].includes(s) && !has(x[0], x[1] === 'read' ? `Read(${x[2]})` : `Bash(${x[2]})`))
      .map(([x, i]) => row(`first-${i}`, x[3], about(`${x[4]} Goes under ${LIST_NAME[x[0]]}.`), `<button type="button" class="btn ghost" data-act="ri-first" data-id="${s}:${i}" aria-label="Add: ${x[3]}">Add</button>`));
  }
  /** The last line of a group: a button that opens the suggestions for that side, right there. */
  function suggested(s, name, d, v) {
    const rows = suggestions(s, d, v);
    if (!rows.length) return '';
    const open = ui.tips.has(`${ui.tab}:${s}`);
    return `<tr class="ri-tips" data-key="tips-${s}"><td><button type="button" class="ri-tips-btn" data-act="ri-tips" data-id="${s}" aria-expanded="${open}" aria-label="${v.esc(`Suggestions for ${name}`)}">${v.icon('bulb', 'xs')}<span>Suggestions</span><span class="sk-chip-n">${rows.length}</span><span class="ri-tips-arrow">${v.icon('chevron-right', 'xs')}</span></button>${open ? `<div class="ri-tips-list">${rows.join('')}</div>` : ''}</td></tr>`;
  }
  function addBox(d, v) {
    const a = ui.adding;
    if (!a) return '';
    const { esc } = v;
    const [, , eg, hint] = KINDS.find(([k]) => k === a.kind);
    const pick = (act, label, options, value) => `<div class="ri-pick" role="group" aria-label="${label}"><h3>${label}</h3><div class="sk-chips">${options.map(([k, name]) => `<button type="button" class="sk-chip${k === value ? ' on' : ''}" data-act="ri-${act}" data-id="${k}" aria-pressed="${k === value}">${name}</button>`).join('')}</div></div>`;
    const says = whereTo(d) === 'p' ? `Saved in settings.local.json, for you only.${GIT[d.project.git] || ''}` : '';
    return `<dialog class="sk-dialog sk-confirm ri-add" role="dialog" data-own="ask" data-key="add" aria-labelledby="ri-add-t">
        <h2 id="ri-add-t">Add a rule</h2>
        ${d.project ? `<div class="ri-pick"><h3>Where?</h3>${wherePick(d, v)}</div>` : ''}
        ${pick('list', 'What may Claude do?', Object.entries(LIST_NAME), a.list)}
        ${pick('kind', 'With what?', KINDS, a.kind)}
        <input type="text" class="cs-input" data-act="ri-rule" data-id="rule" data-first placeholder="${esc(eg)}" aria-label="Rule" maxlength="500" spellcheck="false" autocomplete="off" value="${esc(a.text)}">
        <p class="cs-hint">${esc(hint)}</p>${says ? `<p class="cs-hint">${says}</p>` : ''}${d.project && d.project.git === 'tracked' && whereTo(d) === 'p' ? '<p class="cs-warn">Git already has that file, so your team can get this rule too.</p>' : ''}
        ${ui.refused && d.note ? `<p class="err-text" role="alert">${esc(d.note.text)}</p>` : ''}
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-add-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-add-yes"${a.text.trim() ? '' : ' disabled'}>Add</button></div>
      </dialog>`;
  }

  const ORDER = Object.keys(LIST_NAME);
  /** Whether a move lets Claude do more than before. */
  const looser = (r) => r.act === 'move' && !r.idle && ORDER.indexOf(r.to) < ORDER.indexOf(r.list);
  const THEN = { allow: 'Claude then does this without asking, unless a stricter rule covers it too.', ask: 'Claude can then do this after you say yes.' };
  /** Asked before a rule in the file a team may share is changed. */
  function teamBox(v) {
    const t = ui.team;
    if (!t) return '';
    const go = t.act === 'ask' ? 'Ask each time' : t.act === 'fix' ? 'Change' : t.act === 'move' ? `Move to ${LIST_NAME[t.to]}` : 'Remove';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="team" aria-labelledby="ri-team-t" aria-describedby="ri-team-d">
        <h2 id="ri-team-t">Change this for your team too?</h2>
        <p id="ri-team-d">${v.esc(t.text)} is in the project's settings.json. If your team shares that file, the change reaches them when you commit it.${looser(t) ? ` ${THEN[t.to]}` : ''}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-team-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-team-yes">${go}</button></div>
      </dialog>`;
  }

  /** Asked before every rule or hook is removed, and before a rule moves to a looser list (teamBox() asks for one in a shared file). */
  function offBox(v) {
    const r = ui.off;
    if (!r) return '';
    const move = r.act === 'move';
    const then = move ? THEN[r.to] : r.act === 'hook' ? 'It no longer runs. To stop it for now, turn it off instead.' : r.idle ? 'This rule has no effect, so nothing else changes.' : { allow: 'Claude no longer does this without asking, unless another rule or the mode of the chat allows it.', ask: 'Claude may then do this without asking, if another rule or the mode of the chat allows it.', deny: 'Nothing in this list stops Claude from doing this any more.' }[r.list];
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="off" aria-labelledby="ri-off-t" aria-describedby="ri-off-d">
        <h2 id="ri-off-t">${move ? `Move this rule from ${LIST_NAME[r.list]} to ${LIST_NAME[r.to]}?` : r.act === 'hook' ? 'Remove this hook?' : `Remove this rule from ${LIST_NAME[r.list]}?`}</h2>
        <p id="ri-off-d"><b>${v.esc(r.text)}</b><br>${then}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-off-no" data-cancel>Cancel</button><button type="button" class="btn${move ? '' : ' remove'}" data-act="ri-off-yes">${move ? 'Move' : 'Remove'}</button></div>
      </dialog>`;
  }

  /** Asked before an agent's or an instruction file goes to the Trash. */
  function goneBox(v) {
    const g = ui.gone;
    if (!g) return '';
    const what = !g.doc ? "The agent's file goes to the Trash." : `The file goes to the Trash${g.read ? `, and Claude no longer reads it ${g.project ? 'in this project' : 'with this account'}` : ''}.${g.from ? ` It is in ${v.esc(g.from)}, above the open folder, so other folders there lose it too.` : ''}${g.agents ? ' Other coding tools may read it too.' : ''}`;
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="gone" aria-labelledby="ri-gone-t" aria-describedby="ri-gone-d">
        <h2 id="ri-gone-t">Delete ${v.esc(g.name)}?</h2>
        <p id="ri-gone-d">${what}${g.project ? ' If your team shares it, it is gone for them too when you commit the change.' : ''}${g.doc ? '' : ' To stop using it for now, turn it off instead.'}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-gone-no" data-cancel>Cancel</button><button type="button" class="btn remove" data-act="ri-gone-yes">Delete</button></div>
      </dialog>`;
  }

  // ---------- Copying to other accounts ----------
  const own = (l) => l.rules.filter((r) => !r.org);
  /** What of the account can be copied in a tab: [id, name, what it does]. Nothing without another account. */
  function copies(d, kind) {
    if (!d.others.length || (d.failed && (kind === 'rules' || kind === 'hooks'))) return [];
    if (kind === 'docs') return d.account.docs.filter((f) => f.kind === 'main' && !f.org).map((f) => [f.key, f.name, '']);
    if (kind === 'hooks') return d.account.hooks.filter((h) => h.canOff).map((h) => [h.id, h.when, h.does || h.runs]);
    if (kind === 'agents') return d.account.agents.filter((a) => !a.org && !a.skipped).map((a) => [a.key, a.name, '']);
    return d.account.lists.flatMap((l) => own(l).map((r) => [`${l.id}:${r.rule}`, r.text, LIST_NAME[l.id]]));
  }
  function copyBox(d, v) {
    const { esc } = v;
    const c = ui.copy;
    if (!c) return '';
    const docsToo = c.kind === 'docs';
    const what = { docs: 'CLAUDE.md', rules: 'rules', hooks: 'hooks', agents: 'agents' }[c.kind];
    const tick = (act, id, on, label, note, off) => `<label class="sk-cf-row${off ? ' off' : ''}"><input type="checkbox" data-act="ri-${act}" data-id="${esc(id)}"${on ? ' checked' : ''}${off ? ' disabled' : ''}><span class="ri-tick">${esc(label)}</span>${note ? `<span class="muted">${note}</span>` : ''}</label>`;
    const items = docsToo ? [] : copies(d, c.kind);
    const lists = items.map(([id, name, note]) => tick('copy-list', id, c.lists.includes(id), name, esc(note))).join('');
    const allOn = items.every(([id]) => c.lists.includes(id));
    const main = d.account.docs.find((f) => f.kind === 'main' && !f.org);
    const to = d.others.map((a) => tick('copy-to', a.id, c.to.includes(a.id), a.label, docsToo && a.hasDoc ? 'Has its own CLAUDE.md' : '', docsToo && a.hasDoc)).join('');
    const ready = c.to.length && (docsToo || c.lists.length);
    const says = c.kind === 'hooks' ? 'Hooks are only added. If one runs a script, the script isn\'t copied: both accounts then use the same file.' : c.kind === 'agents' ? 'An agent that is there with the same name is never replaced. Later changes aren\'t copied along.' : docsToo ? `An account's own CLAUDE.md is never replaced. Later changes aren't copied along.${main && main.imports ? ' Files it loads with @ aren\'t copied.' : ''}` : 'Rules are only added. Nothing is removed there, and a rule that is already stricter there stays as it is.';
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="copy-${c.kind}" aria-labelledby="ri-copy-t" aria-describedby="ri-copy-d">
        <h2 id="ri-copy-t">Copy ${esc(v.account.label)}'s ${what} to other accounts</h2>
        ${docsToo ? '' : `<div class="ri-pick" role="group" aria-label="Which ${what}"><div class="ri-pick-head"><h3>Which ${what}</h3>${items.length > 1 ? `<button type="button" class="link" data-act="ri-copy-all">${allOn ? 'Untick all' : 'Tick all'}</button>` : ''}</div><div class="sk-cf-list">${lists}</div></div>`}
        <div class="ri-pick" role="group" aria-label="To"><h3>To</h3><div class="sk-cf-list">${to}</div></div>
        <p id="ri-copy-d" class="muted">${says}</p>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-copy-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="ri-copy-yes"${ready ? '' : ' disabled'}>Copy ${what}</button></div>
      </dialog>`;
  }

  // ---------- Hooks and agents ----------
  /** Ideas for a new hook or agent, for one side. */
  const ideas = (kind, s, v) => IDEAS[kind].filter((x) => x[3].includes(s)).map(([id, name, text]) => row(`idea-${id}`, name, about(text), `<button type="button" class="btn line" data-act="ri-${kind}" data-id="${s}:${id}" aria-label="Create with Claude: ${name}" data-tip="Opens a Claude chat with the request filled in. Nothing is sent or changed yet." data-tip-wide>${v.icon('sparkle', 'xs')}Create with Claude</button>`));
  /** The same in the pop-up, where the side can be changed. */
  function pickIdea(d, v) {
    const s = whereTo(d);
    return wherePick(d, v) + (ui.tab === 'hooks' && s === 'a' && d.failed ? '<p class="cs-hint">The settings file can\'t be read, so nothing can be added to it.</p>' : ideas(kindOf(), s, v).join(''));
  }
  const kindOf = () => (ui.tab === 'hooks' ? 'hook' : 'agent');
  const canAdd = (d) => ui.tab === 'rules' || ui.tab === 'agents' || (ui.tab === 'hooks' && d.hooksOff !== 'org');
  const ideasBox = (d, v) => (ui.ideas && canAdd(d) ? `<dialog class="sk-dialog sk-confirm ri-add" role="dialog" data-own="ask" data-key="ideas" aria-labelledby="ri-ideas-t" aria-describedby="ri-ideas-d">
        <h2 id="ri-ideas-t">Add ${kindOf() === 'hook' ? 'a hook' : 'an agent'}</h2>
        <p id="ri-ideas-d" class="muted">Pick one to start with. Claude shows you the ${kindOf()} before it adds it.</p>
        <div class="ri-ideas">${pickIdea(d, v)}</div>
        <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="ri-ideas-no" data-cancel>Close</button></div>
      </dialog>` : '');

  function note(n, v) {
    const bar = (inner) => `<div class="sk-note-bar" role="status" aria-live="polite">${inner}</div>`;
    if (!n || n.id === ui.closedNote) return bar('');
    return bar(`<p class="sk-change sk-change-${n.tone === 'error' ? 'error' : 'ok'}">${v.icon(n.tone === 'error' ? 'alert' : 'check', 'xs')}<span>${v.esc(n.text)}${n.undo ? ` <button type="button" class="link cs-undo" data-act="ri-undo" data-id="${n.id}">Undo</button>` : ''}</span>
      <button type="button" class="icon-btn" data-act="ri-note-close" aria-label="Close note">${v.icon('close', 'xs')}</button></p>`);
  }

  // ---------- The list and the details ----------
  /** Account and project open and close on their own in every tab; while the filter shows what to check, both are open. */
  const isOpen = (side) => ui.from === 'check' || !ui.closed.has(`${ui.tab}:${side}`);
  /** The filters that show something else than the whole list, [id, count]; with none of them there is no row of filters. */
  function filtersOf(all) {
    const real = all.filter((x) => !x.button);
    const some = [['a', (x) => x.side === 'a'], ['p', (x) => x.side === 'p'], ['check', (x) => x.check]].map(([id, fits]) => [id, real.filter(fits).length]).filter(([, n]) => n && n < real.length);
    return some.length ? [['all', real.length], ...some] : [];
  }
  function toolbar(d, all, v) {
    const chip = (id, label, n, tone = '') => `<button type="button" class="sk-chip${ui.from === id ? ' on' : ''}" data-act="ri-from" data-id="${id}" aria-pressed="${ui.from === id}">${v.esc(label)}<span class="sk-chip-n${tone}">${n}</span></button>`;
    const chips = filtersOf(all).map(([id, n]) => chip(id, { all: 'All', a: v.account.label, p: d.project && d.project.name, check: 'To check' }[id], n, id === 'check' ? ' ri-warm' : '')).join('');
    return chips && `<div class="sk-toolbar"><div class="sk-chips" role="group" aria-label="Show">${chips}</div></div>`;
  }
  /** A dashed box where something could be, with the button that makes it. */
  const missing = (key, name, text, button) => `<tr class="ri-missing" data-key="${key}"><td><div class="ri-gap"><div class="ri-text"><b>${name}</b>${text ? `<span class="sk-desc">${text}</span>` : ''}</div>${button}</div></td></tr>`;
  /** The list a rule is in, and where it can move to; the organization's rules stay where they are. */
  function listPick(x, v) {
    const pick = x.org ? LIST_NAME[x.list] : `<select class="sk-select" data-act="ri-move" data-id="${v.esc(x.key)}" aria-label="List for: ${v.esc(x.name)}">${Object.entries(LIST_NAME).map(([id, name]) => `<option value="${id}"${id === x.list ? ' selected' : ''}>${name}</option>`).join('')}</select>`;
    return `<span class="ri-kind ${x.list}${x.org ? ' org' : ''}">${pick}</span>`;
  }
  function item(x, v) {
    const { esc } = v;
    if (x.button) return missing(x.key, esc(x.name), esc(x.sub), x.button);
    const on = x.key === ui.selected;
    // For hooks and agents the mark is their state, so it stands at the end of the row instead of by the name.
    const state = ui.tab === 'hooks' || ui.tab === 'agents';
    const marks = `${state ? '' : x.mark || ''}${x.org ? markOf('Organization', '', v) : x.team ? markOf('Team', '', v) : x.tag ? markOf(x.tag, '', v) : ''}`;
    // A row without the copy button keeps its place free, so what stands before it lines up.
    const copy = x.copy ? `<button type="button" class="icon-btn ri-copy" data-act="ri-copy" data-id="${esc(x.copy)}" data-tip="Copy to other accounts" aria-label="Copy to other accounts: ${esc(x.name)}">${v.icon('copy', 'xs')}</button>` : x.gap ? `<span class="ri-bin-gap${ui.tab === 'docs' ? ' ri-blank' : ''}"></span>` : '';
    return `<tr class="sk-row${on ? ' on' : ''}" data-key="${esc(x.key)}" aria-selected="${on}">
        <td class="sk-c-name"><div class="ri-cell"><div class="ri-text"><button type="button" class="sk-name" data-act="ri-pick" data-id="${esc(x.id)}" aria-current="${on}">${esc(x.name)}</button>${x.sub ? `<span class="sk-desc">${esc(x.sub)}</span>` : ''}</div>${marks}<div class="ri-end">${x.quick || ''}${x.list ? listPick(x, v) : x.col || (state ? x.mark : '')}${copy}${x.last || ''}</div></div></td></tr>`;
  }
  /** By tab, for a side that has nothing: what is missing, what that means (account, project), and the button. */
  const NONE = {
    docs: ['No instruction files yet', 'Nothing tells Claude how to work here.', 'Nothing tells Claude how this project works.', ''],
    rules: ['No rules yet', 'Claude follows the mode of the chat, in every project.', 'This project adds nothing to your account\'s rules.', 'Add a rule'],
    hooks: ['No hooks yet', 'Nothing runs by itself with this account.', 'Nothing runs by itself for this project only.', 'Add a hook'],
    agents: ['No agents of your own yet', 'Claude uses the ones from plugins and its own, listed below.', 'This project has no helpers of its own.', 'Add an agent'],
  };
  const groupHead = (s, name, n, right, v) => `<tr><th class="sk-group-head" scope="rowgroup"><div class="ri-group"><button type="button" class="sk-group-btn" data-act="ri-group" data-id="${s}" aria-expanded="${isOpen(s)}"><span>${v.icon('chevron-right', 'xs')}</span><span>${v.esc(name)}</span><span class="sk-chip-n">${n}</span></button>${right}</div></th></tr>`;
  function list(d, items, v) {
    const { esc, icon } = v;
    const tab = ui.tab;
    const files = tab === 'rules' || tab === 'hooks';
    const wide = (html) => `<tr><td class="ri-wide">${html}</td></tr>`;
    const group = ([s, side, project]) => {
      const rows = items.filter((x) => x.side === s);
      if (ui.from === 'check' ? !rows.length : ui.from !== 'all' && ui.from !== s) return '';
      const bad = !files ? '' : project ? badFiles(side, v) : d.failed ? failed(d, v) : '';
      const open = isOpen(s);
      const [none, forAccount, forProject, add] = NONE[tab];
      const name = project ? d.project.name : v.account.label;
      const adds = add && canAdd(d) ? `<button type="button" class="btn ghost" data-act="ri-${tab === 'rules' ? 'add' : 'ideas'}" data-id="${s}" aria-label="${esc(`${add} for ${name}`)}">${icon('add', 'xs')}${add}</button>` : '';
      // In the dashed box while there is nothing, else on the group's line.
      const nothing = !rows.length && !bad;
      const empty = nothing ? missing(`none-${s}`, none, project ? forProject : forAccount, adds) : '';
      return `<tbody data-key="g-${s}">${groupHead(s, name, rows.filter((x) => !x.button).length, nothing ? '' : adds, v)}${open ? (bad ? wide(bad) : '') + rows.map((x) => item(x, v)).join('') + empty + (ui.from === 'check' ? '' : suggested(s, name, d, v)) : ''}</tbody>`;
    };
    // What the person didn't make: only to look at, so without buttons to add something.
    const rest = items.filter((x) => x.side === 'c');
    const more = rest.length ? `<tbody data-key="g-c">${groupHead('c', 'From plugins and Claude Code', rest.length, '', v)}${isOpen('c') ? '<tr><td class="ri-about"><p class="cs-hint">Helpers you already have. Each does a job in its own space and reports back to your chat. Claude starts them by itself when one fits; click one to read more.</p>' + (d.pluginsUnread ? callout('Some plugin files couldn\'t be read, so agents from plugins may be missing here.', v, 'warn') : '') + '</td></tr>' + rest.map((x) => item(x, v)).join('') : ''}</tbody>` : '';
    return `<table class="sk-table ri-table" aria-label="${TABS.find(([id]) => id === tab)[1]}">${sidesOf(d).map(group).join('')}${more}</table>`;
  }
  function details(x, v) {
    const { esc, icon } = v;
    const btns = x.btns.filter(Boolean);
    // Before Remove or Delete, which is always last.
    if (x.copy) btns.splice(btns.length - (/sk-delete/.test(btns[btns.length - 1]) ? 1 : 0), 0, `<button type="button" class="btn ghost" data-act="ri-copy" data-id="${esc(x.copy)}">${icon('copy', 'xs')}Copy to other accounts</button>`);
    return `<div class="sk-details" data-key="${esc(x.key)}">
        <div class="ri-head"><h2>${esc(x.name)}</h2><button type="button" class="icon-btn" data-act="ri-close" aria-label="Close details">${icon('close', 'xs')}</button></div>
        ${x.mark ? `<div class="ri-marks">${x.mark}</div>` : ''}${x.team ? `<p class="cs-hint">In the project's settings.json, which a team may share.</p>` : x.org ? '<p class="cs-hint">Set by your organization. It can\'t be changed here.</p>' : ''}
        ${x.text ? `<p class="sk-full">${x.text}</p>` : ''}${x.says || ''}
        <dl class="sk-dl">${x.facts.filter(([, f]) => f).map(([k, f]) => `<dt>${k}</dt><dd>${f}</dd>`).join('')}</dl>
        ${btns.length ? `<div class="btns">${btns.join('')}</div>` : ''}${x.place || ''}
      </div>`;
  }
  /** Under the list: only what is true right now and matters. What a tab is for is in its info icon. */
  function foot(d, id) {
    const p = d.project;
    const more = id === 'docs' && d.excludes ? '<p>A setting here (claudeMdExcludes) tells Claude to skip some instruction files. Those still show as read.</p>' : '';
    const files = id === 'rules' && p && p.git === 'tracked' ? '<p class="cs-warn">Git already has this project\'s settings.local.json, so your team can get these rules too.</p>' : '';
    const none = p ? '' : `<p>${d.homeOpen ? 'The home folder isn\'t a project.' : 'No project is open.'} Open a folder to see its instructions, permissions, hooks and agents here too.</p>`;
    const all = none + more + files + (id === 'rules' ? starts(d) : '');
    return all && `<div class="ri-foot">${all}</div>`;
  }

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (ui.account !== v.account.id) Object.assign(ui, START, { from: 'all', account: v.account.id });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return window.Skeleton.html('list', 'Reading rules and instructions…');
    const d = v.data;
    // The form closes once its rule is in; when it was refused, what was typed stays.
    if (ui.sent && d.note && d.note.id !== ui.before) {
      ui.refused = d.note.tone === 'error';
      if (!ui.refused) ui.adding = null;
      ui.sent = false;
    }
    const [id, title] = TABS.find(([t]) => t === ui.tab);
    const off = id === 'hooks' && d.hooksOff ? `<p class="ri-off cs-warn">${d.hooksOff === 'org' ? 'Your organization allows only its own hooks, so the others here don\'t run.' : `Hooks are turned off in a settings file (disableAllHooks), so these don\'t run.${d.orgHooksRun ? ' Your organization\'s still run.' : ''}`}</p>` : id === 'rules' && d.orgRulesOnly ? '<p class="ri-off cs-warn">Your organization allows only its own rules, so the others here may not count.</p>' : '';
    const all = itemsOf(d, v);
    // A filter whose last entry is gone would leave an empty list behind.
    if (!filtersOf(all).some(([x]) => x === ui.from)) ui.from = 'all';
    const items = all.filter((x) => ui.from === 'all' || (ui.from === 'check' ? x.check : x.side === ui.from));
    const picked = items.find((x) => x.key === ui.selected && !x.button && isOpen(x.side));
    if (!picked) ui.selected = '';
    return `
      <div class="sk sk-on-all cs ri" data-scroll="ri-page">
        ${tabs(d, v)}
        ${note(ui.refused && ui.adding ? null : d.note, v)}
        ${off ? `<div class="ri-top" data-key="top-${id}">${off}</div>` : ''}
        ${toolbar(d, all, v)}
        <div class="sk-split${picked ? '' : ' no-details'}" role="tabpanel" data-key="${id}" aria-label="${title}">
          <div class="sk-list"><div class="sk-table-wrap" data-scroll="ri-list">${list(d, items, v)}${foot(d, id)}</div></div>
          <div class="sk-side" data-scroll="ri-side">${picked ? details(picked, v) : ''}</div>
        </div>
        ${addBox(d, v)}${ideasBox(d, v)}${copyBox(d, v)}${teamBox(v)}${offBox(v)}${goneBox(v)}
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
    ui.refused = false;
    view.post({ type: 'rules:add', project: whereTo(view.data) === 'p', list: a.list, kind: a.kind, text: a.text });
  }
  const focusOf = (id) => `[data-act="ri-pick"][data-id="${id}"]`;
  const close = () => {
    const x = itemsOf(view.data, view).find((y) => y.key === ui.selected);
    ui.selected = '';
    update(x && focusOf(x.id));
  };
  function pick(id) {
    const x = itemsOf(view.data, view).find((y) => y.id === id);
    if (!x) return;
    const side = document.querySelector('.dash-body .ri .sk-side');
    if (side) side.scrollTop = 0;
    ui.selected = x.key;
    update(focusOf(id));
    // In a narrow window the details are under the list, so a click brings them into view.
    if (side && window.matchMedia('(max-width: 900px)').matches) side.scrollIntoView({ block: 'nearest' });
  }
  /** "a:allow:0" -> { project, list, rule } */
  function ruleAt(id) {
    const [side, list, i] = id.split(':');
    const from = side === 'p' ? view.data.project : view.data.account;
    const l = from && from.lists.find((x) => x.id === list);
    const x = l && l.rules[Number(i)];
    return x && { project: side === 'p', list, rule: x.rule, text: x.text, shared: !!x.shared, idle: !!x.instead };
  }

  const changeRule = (act, r) => view.post(act === 'move' ? { type: 'rules:move', project: r.project, list: r.list, to: r.to, rule: r.rule } : act === 'hook' ? { type: 'rules:hook-remove', id: r.id } : act === 'ask' ? { type: 'rules:ask', project: r.project, rule: r.rule } : act === 'fix' ? { type: 'rules:fix', project: r.project, list: r.list, rule: r.rule } : { type: 'rules:remove', project: r.project, list: r.list, rule: r.rule });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !view || !view.data || !/^ri-/.test(el.dataset.act)) return;
    const id = el.dataset.id;
    const act = el.dataset.act.slice(3);
    switch (act) {
      case 'tab':
        Object.assign(ui, START, { tab: id });
        return update(at('tab', id));
      case 'pick': {
        const x = itemsOf(view.data, view).find((y) => y.id === id);
        return x && x.key === ui.selected ? close() : pick(id);
      }
      case 'close':
        return close();
      case 'from':
        Object.assign(ui, { from: id, where: '' });
        ui.closed.delete(`${ui.tab}:${id}`);
        return update(at('from', id));
      case 'group':
        if (ui.from === 'check') return;
        if (!ui.closed.delete(`${ui.tab}:${id}`)) ui.closed.add(`${ui.tab}:${id}`);
        return update(at('group', id));
      case 'where':
        ui.where = id;
        ui.refused = false;
        return update(at('where', id));
      case 'shorten':
        return view.post({ type: 'rules:shorten', key: id });
      case 'ideas':
        ui.ideas = true;
        ui.where = id || '';
        return update();
      case 'ideas-no':
        ui.ideas = false;
        return update();
      case 'hook-remove': {
        const h = [...view.data.account.hooks, ...((view.data.project || {}).hooks || [])].find((x) => x.id === id);
        if (!h) return;
        if (h.own === false) ui.team = { act: 'hook', id, text: `The hook "${h.when}"` };
        else ui.off = { act: 'hook', id, text: h.does ? `${h.when}: ${h.does.toLowerCase()}` : h.when };
        return update();
      }
      case 'first': {
        const [l, kind, text] = FIRST[Number(id.slice(2))];
        return view.post({ type: 'rules:add', project: id[0] === 'p', list: l, kind, text });
      }
      case 'tips': {
        const key = `${ui.tab}:${id}`;
        if (!ui.tips.delete(key)) ui.tips.add(key);
        return update(at('tips', id));
      }
      case 'protect':
        Object.assign(ui, START, { ideas: true, where: id, tab: 'hooks' });
        return update();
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
      case 'doc-remove': {
        const inProject = ((view.data.project || {}).docs || []).find((x) => x.key === id);
        const f = inProject || view.data.account.docs.find((x) => x.key === id);
        if (f) ui.gone = { doc: true, key: id, name: f.name, project: !!inProject, read: f.read !== 'no', from: f.from, agents: f.kind === 'agents' };
        return update();
      }
      case 'reveal':
        return view.post({ type: 'rules:reveal', key: id });
      case 'gone-no':
        ui.gone = null;
        return update();
      case 'gone-yes': {
        const g = ui.gone;
        ui.gone = null;
        if (g) view.post({ type: g.doc ? 'rules:doc-remove' : 'rules:agent-remove', key: g.key });
        return update();
      }
      case 'hook':
      case 'agent':
        view.post({ type: `rules:${act}`, project: id[0] === 'p', idea: id.slice(2) });
        ui.ideas = false;
        return update();
      case 'audit':
        return view.post({ type: 'rules:audit', key: id });
      case 'create':
        return view.post({ type: 'rules:create', project: id === 'project' });
      case 'copy': {
        // Only the one whose button was clicked starts ticked; the only account it can go to does too.
        const d = view.data;
        const free = d.others.filter((a) => ui.tab !== 'docs' || !a.hasDoc);
        ui.copy = { kind: ui.tab, lists: ui.tab === 'docs' ? [] : [id], to: free.length === 1 ? [free[0].id] : [] };
        return update();
      }
      case 'copy-all': {
        const all = copies(view.data, ui.copy.kind).map(([x]) => x);
        ui.copy = { ...ui.copy, lists: all.every((x) => ui.copy.lists.includes(x)) ? [] : all };
        return update(at('copy-all'));
      }
      case 'copy-no':
        ui.copy = null;
        return update();
      case 'copy-yes': {
        const c = ui.copy;
        if (!c || !c.to.length || (c.kind !== 'docs' && !c.lists.length)) return;
        ui.copy = null;
        view.post(c.kind === 'docs' ? { type: 'rules:copy-doc', to: c.to } : c.kind === 'hooks' ? { type: 'rules:copy-hooks', ids: c.lists, to: c.to } : c.kind === 'agents' ? { type: 'rules:copy-agents', keys: c.lists, to: c.to } : { type: 'rules:copy', rules: c.lists.map((x) => ({ list: x.slice(0, x.indexOf(':')), rule: x.slice(x.indexOf(':') + 1) })), to: c.to });
        return update();
      }
      case 'open':
        return view.post({ type: 'rules:open', key: id });
      case 'add':
        Object.assign(ui, { adding: { list: 'allow', kind: 'command', text: '' }, where: id || '', refused: false });
        return update();
      case 'list':
      case 'kind':
        if (!ui.adding) return;
        ui.adding[act] = id;
        return update(at(act, id));
      case 'add-yes':
        return addRule();
      case 'add-no':
        Object.assign(ui, { adding: null, refused: false, sent: false });
        return update();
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
    if (act === 'ri-move' && view && view.data) {
      const x = itemsOf(view.data, view).find((y) => y.key === id);
      const to = e.target.value;
      if (!x || !x.list || to === x.list) return;
      // It shows its new list once that is saved.
      e.target.value = x.list;
      const r = { act: 'move', to, ...ruleAt(x.id) };
      if (r.shared) ui.team = r;
      else if (looser(r)) ui.off = r;
      else return changeRule('move', r);
      return update();
    }
    if (ui.copy && (act === 'ri-copy-list' || act === 'ri-copy-to')) {
      const key = act === 'ri-copy-to' ? 'to' : 'lists';
      ui.copy = { ...ui.copy, [key]: e.target.checked ? [...ui.copy[key], id] : ui.copy[key].filter((x) => x !== id) };
      return update();
    }
  });
  document.addEventListener('input', (e) => {
    if (!e.target || !e.target.dataset || e.target.dataset.act !== 'ri-rule' || !ui.adding) return;
    ui.adding.text = e.target.value;
    ui.sent = false;
    update();
  });
  document.addEventListener('keydown', (e) => {
    const act = e.target && e.target.dataset ? e.target.dataset.act : '';
    if (act === 'ri-rule') return e.key === 'Enter' && !e.isComposing ? addRule() : undefined;
    if (e.defaultPrevented || !view || !view.data || !document.querySelector('.dash-body .ri')) return;
    if (e.key === 'Escape' && ui.selected && !document.querySelector('dialog[open]') && e.target.closest && e.target.closest('.sk-split')) return close();
    if (act !== 'ri-pick') return;
    const all = [...document.querySelectorAll('.ri-table [data-act="ri-pick"]')];
    const i = all.indexOf(e.target);
    const next = { ArrowDown: all[i + 1], ArrowUp: all[i - 1], Home: all[0], End: all[all.length - 1] }[e.key];
    if (!next) return;
    e.preventDefault();
    // Open details follow the arrow keys; closed ones stay closed.
    if (ui.selected) return pick(next.dataset.id);
    next.focus();
  });

  window.DashboardSections.rules = { title: 'Rules & instructions', render, keeps: true };
})();
