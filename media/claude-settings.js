// Claude settings section of the dashboard, three tabs: Everyday (the setup in one sentence, advice from the Claude docs
// when there is any, setups, which model does what, and the choices people make most), All settings and Changed by you
// (cards). Every control saves at once. Data comes from src/claude-settings-section.js; controls send
// { type: 'settings:set', id, value }, { type: 'settings:reset', id }, { type: 'settings:undo', id },
// { type: 'settings:setup' | 'settings:setup-remove' | 'settings:advice-open' | 'settings:advice-close', id },
// { type: 'settings:reset-all', scope }, { type: 'settings:setup-save', title }, { type: 'settings:rule-add', list, kind, text } or
// { type: 'settings:rule-remove', list, rule }, never a path.
// Keeping old chats for a shorter time deletes chats, so that one asks first.
(function () {
  'use strict';
  const START = { q: '', ask: null, rules: false, adding: null, sent: false, before: 0, naming: null, resetting: false };
  const ui = { ...START, tab: 'everyday', account: '', closedNote: 0 };
  /** The choices each row of buttons shows; the rest are under More. */
  const SHOW = { model: ['default', 'opus', 'sonnet', 'haiku'], helpers: ['default', 'opus', 'sonnet', 'haiku'], advisor: ['default', 'sonnet', 'opus', 'fable'], effort: ['default', 'low', 'medium', 'high'], mode: ['default', 'auto', 'plan'], style: ['default', 'Concise', 'Learning'] };
  const ROLES = ['model', 'planner', 'helpers', 'advisor'];
  const LEFT = ['model', 'answers', 'permissions'];
  const LIST_ABOUT = { allow: 'Claude does these without asking.', ask: 'Claude asks each time.', deny: "Claude can't do these." };
  const KINDS = [
    ['command', 'Run a command', 'npm test', 'Only this exact command. End it with a space and * to include anything after it, such as npm test *'],
    ['read', 'Read a file', '.env', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['edit', 'Edit a file', 'docs/**', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['site', 'Open a website', 'github.com', 'Only this address. Write *.github.com for the ones below it.'],
    ['own', 'Write the rule', 'Bash(npm run *)', "In Claude Code's own form, as in its /permissions menu."],
  ];
  const DAYS = (id) => (id === 'default' ? 30 : Number(id));
  const keptDays = (r) => (r.value === 'other' ? parseInt(r.other, 10) || Infinity : DAYS(r.value));
  let view = null;

  const rowsOf = (d) => d.groups.flatMap((g) => g.rows);
  const rowOf = (id) => rowsOf(view.data).find((r) => r.id === id);
  const optionLabel = (r, id) => ((r.options || []).find((o) => o.id === id) || {}).label || r.other || id;

  function tabs(d, v) {
    const rows = rowsOf(d);
    const tab = (id, label, n) => `<button type="button" class="sk-tab${ui.tab === id ? ' on' : ''}" role="tab" data-act="cs-tab" data-id="${id}" aria-selected="${ui.tab === id}">${label}${n ? `<span class="sk-tab-count">${n}</span>` : ''}</button>`;
    return `<div class="sk-tabs" role="tablist" aria-label="Claude settings views">${tab('everyday', 'Everyday')}${tab('all', 'All settings', rows.length)}${tab('changed', 'Changed by you', rows.filter(isChanged).length)}</div>`;
  }
  const ruleCount = (r) => r.lists.reduce((n, l) => n + l.rules.length, 0);
  const isChanged = (r) => (r.kind === 'rules' ? ruleCount(r) > 0 : r.changed);
  function shown(d) {
    const q = ui.q.trim().toLowerCase();
    const words = (r) => [r.label, r.about, r.warn, r.other, ...(r.options || []).map((o) => o.label), ...(r.lists || []).flatMap((l) => [l.title, ...l.rules.map((x) => x.text)])].join(' ').toLowerCase();
    const fits = (r) => (ui.tab === 'all' || isChanged(r)) && (!q || words(r).includes(q));
    return d.groups.map((g) => ({ ...g, rows: g.rows.filter(fits) })).filter((g) => g.rows.length);
  }

  function control(r, v) {
    const { esc } = v;
    const off = r.locked || r.off ? ' disabled' : '';
    if (r.kind === 'toggle') {
      if (r.value === 'other') return `<span class="cs-value">${esc(r.other)}</span>`;
      const on = r.value === 'on';
      return `<label class="check-row cs-check${off ? ' off' : ''}"><input type="checkbox" data-act="cs-check" data-id="${r.id}" aria-label="${esc(r.label)}"${on ? ' checked' : ''}${off}>${on ? 'On' : 'Off'}</label>`;
    }
    const picked = ui.ask && ui.ask.id === r.id ? ui.ask.value : r.value;
    const opts = [...(r.value === 'other' ? [{ id: 'other', label: r.other, note: 'As written in the settings file.' }] : []), ...r.options.filter((o) => !o.off || o.id === picked)];
    return `<select class="sk-select cs-select" data-act="cs-set" data-id="${r.id}" aria-label="${esc(r.label)}"${off}>${opts.map((o) => `<option value="${esc(o.id)}"${o.note ? ` data-note="${esc(o.note)}"` : ''}${o.id === picked ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
  }

  function question(r, v) {
    if (!ui.ask || ui.ask.id !== r.id) return '';
    const label = v.esc(optionLabel(r, ui.ask.value));
    return `<div class="cs-under"><div class="cn-confirm"><p><b>Keep old chats for only ${label}?</b></p><p>Chats in ${v.esc(v.account.label)} that are older than that are deleted the next time you start a chat. They can't be brought back, not even with Undo.</p>
      <div class="btns"><button type="button" class="btn remove" data-act="cs-ask-yes" data-id="${r.id}">Keep ${label}</button><button type="button" class="btn ghost" data-act="cs-ask-no" data-id="${r.id}">Cancel</button></div></div></div>`;
  }

  function rules(r, v) {
    const { esc, icon } = v;
    const n = (id) => r.lists.find((l) => l.id === id).rules.length;
    const sum = ruleCount(r) ? `${n('allow')} always allowed · ${n('ask')} always asked · ${n('deny')} never` : 'What Claude may always do, must ask about, or may never do.';
    const form = (l) => {
      const a = ui.adding;
      if (!a || a.list !== l.id) return `<button type="button" class="link cs-add" data-act="cs-add" data-id="${l.id}">${icon('add', 'xs')}Add a rule</button>`;
      const [, , eg, hint] = KINDS.find(([k]) => k === a.kind);
      return `<div class="cs-form">
        <select class="sk-select" data-act="cs-kind" data-id="${l.id}" aria-label="What the rule is about">${KINDS.map(([k, label]) => `<option value="${k}"${k === a.kind ? ' selected' : ''}>${label}</option>`).join('')}</select>
        <input type="text" class="cs-input" data-act="cs-rule" data-id="${l.id}" placeholder="${esc(eg)}" aria-label="Rule" maxlength="500" spellcheck="false" autocomplete="off" value="${esc(a.text)}">
        <p class="cs-hint">${esc(hint)}</p>
        <div class="btns"><button type="button" class="btn" data-act="cs-add-yes" data-id="${l.id}"${a.text.trim() ? '' : ' disabled'}>Add</button><button type="button" class="btn ghost" data-act="cs-add-no" data-id="${l.id}">Cancel</button></div></div>`;
    };
    const list = (l) => `<section class="cs-rules-list" data-key="${l.id}"><h3>${l.title}<span class="cn-n">${l.rules.length}</span></h3><p class="cs-hint">${LIST_ABOUT[l.id]}</p>
      ${l.rules.length ? `<ul>${l.rules.map((x, i) => `<li data-key="${esc(x.rule)}"><span${x.text === x.rule ? '' : ` data-tip="${esc(x.rule)}"`}>${esc(x.text)}</span><button type="button" class="icon-btn" data-act="cs-rule-remove" data-id="${l.id}:${i}" aria-label="Remove: ${esc(x.text)}">${icon('close', 'xs')}</button></li>`).join('')}</ul>` : ''}
      ${form(l)}</section>`;
    return `
      <div class="cs-row" data-key="rules"><h3 class="cs-name">${esc(r.label)}</h3><span class="cs-hint">${sum}</span>
        <div class="cs-control"><button type="button" class="btn ghost" data-act="cs-rules" aria-expanded="${ui.rules}">${ui.rules ? 'Close' : 'Edit rules'}</button></div></div>
      ${ui.rules ? `<div class="cs-under cs-rules">${r.lists.map(list).join('')}</div>` : ''}`;
  }

  const tagsOf = (r, v) => [r.changed ? '<span class="cs-tag">Changed</span>' : '', r.locked ? '<span class="cs-tag">Set by your organization</span>' : ''].join('');
  const reset = (r, v) => (r.changed && !r.locked && !r.off ? `<button type="button" class="link cs-reset" data-act="cs-reset" data-id="${r.id}" aria-label="Reset ${v.esc(r.label)}">Reset</button>` : '');
  /** What the projects say about this setting, where it matters. */
  function projects(r, v) {
    const { esc } = v;
    const out = [];
    if (r.project) out.push(`<p class="cs-project warn">The open project uses its own: <b>${esc(r.project)}</b>. That comes first there.</p>`);
    const others = r.elsewhere || [];
    if (others.length) {
      const styles = [...new Set(others.map((o) => o.style))];
      const names = others.slice(0, 3).map((o) => esc(o.name)).join(', ') + (others.length > 3 ? ` and ${others.length - 3} more` : '');
      out.push(`<p class="cs-project">${styles.length === 1 ? `<b>${esc(styles[0])}</b> is set only in ${others.length === 1 ? 'the project' : `${others.length} projects:`} ${names}. Pick it here to use it everywhere.` : `${others.length} projects have a style of their own: ${names}.`}</p>`);
    }
    return out.join('');
  }

  /** A setting as a card row: its name, what it does in a tooltip, and its control. */
  function row(r, v) {
    if (r.kind === 'rules') return rules(r, v);
    const { esc, icon } = v;
    const about = [r.about, r.warn].filter(Boolean).join(' ');
    return `
      <div class="cs-row" data-key="${r.id}">
        <h3 class="cs-name">${esc(r.label)}</h3>${about ? `<span class="info" tabindex="0" data-tip="${esc(about)}" data-tip-wide aria-label="${esc(about)}">${icon('info', 'xs')}</span>` : ''}${tagsOf(r, v)}
        <div class="cs-control">${reset(r, v)}${control(r, v)}</div>
      </div>${projects(r, v) ? `<div class="cs-under">${projects(r, v)}</div>` : ''}${question(r, v)}`;
  }
  function card(g, v) {
    const { esc, icon } = v;
    return `<section class="cs-card" data-key="${g.id}"><h2 class="cs-card-head"><span class="cs-ico" aria-hidden="true">${icon(g.icon, '')}</span>${esc(g.title)}${g.note ? `<span class="cs-hint">${esc(g.note)}</span>` : ''}</h2>${g.rows.map((r) => row(r, v)).join('')}</section>`;
  }

  // ---------- Everyday ----------
  /** A setting as a row of buttons: the common choices, and More for the rest. */
  function buttons(r, v) {
    const { esc } = v;
    const off = r.locked || r.off;
    const show = SHOW[r.id];
    const all = r.options;
    const main = show ? all.filter((o) => show.includes(o.id)) : all;
    const rest = show ? all.filter((o) => !show.includes(o.id)) : [];
    const odd = r.value === 'other';
    const hidden = odd || rest.some((o) => o.id === r.value);
    const one = (o) => {
      const on = o.id === r.value;
      const no = !!o.off && !on;
      return `<button type="button" class="cs-seg${on ? ' on' : ''}" data-act="cs-pick" data-id="${r.id}:${esc(o.id)}" aria-pressed="${on}"${no ? ` aria-disabled="true" data-tip="${esc(o.off)}" data-tip-wide` : ''}${off ? ' disabled' : ''}><span>${esc(o.label)}</span>${r.recommended === o.id ? '<small>(recommended)</small>' : ''}</button>`;
    };
    const more = rest.length || odd ? `<select class="cs-seg cs-more${hidden ? ' on' : ''}" data-act="cs-set" data-id="${r.id}" aria-label="More choices for ${esc(r.label)}"${off ? ' disabled' : ''}>${hidden ? '' : '<option value="" selected>More…</option>'}${odd ? `<option value="other" selected data-note="As written in the settings file.">${esc(r.other)}</option>` : ''}${rest.map((o) => `<option value="${esc(o.id)}"${o.note ? ` data-note="${esc(o.note)}"` : ''}${o.id === r.value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>` : '';
    return `<div class="cs-segs" role="group" aria-label="${esc(r.label)}">${main.map(one).join('')}${more}</div>`;
  }
  /** What the picked choice means, in one line. */
  const says = (r) => (r.value === 'other' ? 'As written in the settings file.' : (r.options.find((o) => o.id === r.value) || {}).note || '');

  const EVERYDAY = [...ROLES, 'every', 'effort', 'mode', 'style'];
  /** What Reset to default would change on this tab. Rules stay, and so do chats that are kept longer than usual. */
  const resettable = (d) => rowsOf(d).filter((r) => r.changed && !r.locked && r.kind !== 'rules' && (ui.tab === 'everyday' ? EVERYDAY.includes(r.id) : !(r.id === 'keep' && keptDays(r) > 30)));
  const resetButton = (d) => (resettable(d).length && !ui.resetting ? '<button type="button" class="btn ghost" data-act="cs-reset-all">Reset to default</button>' : '');
  function resetQuestion(d, v) {
    const list = resettable(d);
    if (!ui.resetting || !list.length) return '';
    return `<div class="cn-confirm" data-key="reset-all"><p><b>Reset ${list.length === 1 ? 'this setting' : `these ${list.length} settings`} to Claude Code's default?</b></p><p>${list.map((r) => v.esc(r.label)).join(', ')}. ${ui.tab === 'everyday' ? 'Your other settings stay as they are.' : 'Your permission rules stay, and so does a longer time for keeping old chats.'} Effort goes back for every model. You can undo it.</p>
      <div class="btns"><button type="button" class="btn" data-act="cs-reset-all-yes">Reset to default</button><button type="button" class="btn ghost" data-act="cs-reset-all-no">Cancel</button></div></div>`;
  }
  function sentence(d, v) {
    const { esc } = v;
    const get = (id) => rowOf(id) || {};
    const b = (x) => `<b>${esc(x)}</b>`;
    const name = (r) => optionLabel(r, r.value);
    const [model, planner, helpers, effort, mode, style] = ['model', 'planner', 'helpers', 'effort', 'mode', 'style'].map(get);
    const main = model.value === 'default' ? 'the default model' : name(model);
    const thinks = effort.changed ? ` with ${b(`${name(effort).toLowerCase()} effort`)}` : '';
    const parts = planner.value === 'opus' ? [`plan with ${b('Opus')}`, `build with ${b(main)}${thinks}`] : [`use ${b(main)}${thinks}`];
    if (helpers.changed) parts.push(`give side tasks to ${b(name(helpers))}`);
    if (mode.changed) parts.push(`start in ${b(`${name(mode)} mode`)}`);
    if (style.changed) parts.push(`answer in the ${b(name(style))} style`);
    const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
    return `<p class="cs-sentence">${v.icon('sparkle', '')}<span>New chats ${text}.</span>${resetButton(d)}</p>${resetQuestion(d, v)}`;
  }
  function advice(a, v) {
    if (!a) return '';
    const { esc, icon } = v;
    return `<div class="cs-advice" data-key="advice">${icon('book', '')}<div><h2>Latest advice from the Claude docs<span class="cs-hint">Updated ${esc(a.updated)}</span></h2><p>${esc(a.text)}</p></div>
      ${a.link ? `<button type="button" class="link" data-act="cs-advice-open" data-id="${esc(a.id)}">Read more</button>` : ''}<button type="button" class="icon-btn" data-act="cs-advice-close" data-id="${esc(a.id)}" aria-label="Close this advice">${icon('close', 'xs')}</button></div>`;
  }
  function setups(d, v) {
    const { esc, icon } = v;
    const one = (s) => `<div class="cs-setup${s.on ? ' on' : ''}" data-key="${esc(s.id)}"><button type="button" class="cs-setup-btn" data-act="cs-setup" data-id="${esc(s.id)}" aria-pressed="${s.on}"><b>${esc(s.title)}</b><span>${esc(s.about)}</span></button>${s.on ? icon('check', 'xs') : ''}${s.own ? `<button type="button" class="icon-btn" data-act="cs-setup-remove" data-id="${esc(s.id)}" aria-label="Remove the setup ${esc(s.title)}" data-tip="Remove this setup">${icon('trash', 'xs')}</button>` : ''}</div>`;
    const add =
      ui.naming === null
        ? `<button type="button" class="cs-setup add" data-key="add" data-act="cs-name">${icon('add', 'xs')}Save as my setup</button>`
        : `<div class="cs-setup naming" data-key="naming"><input type="text" class="cs-input" data-act="cs-title" maxlength="30" placeholder="Name, such as Reviews" aria-label="Name of your setup" autocomplete="off" value="${esc(ui.naming)}"><div class="btns"><button type="button" class="btn" data-act="cs-name-yes"${ui.naming.trim() ? '' : ' disabled'}>Save</button><button type="button" class="btn ghost" data-act="cs-name-no">Cancel</button></div></div>`;
    return `<section data-key="setups"><h2 class="cs-h">Setups<span class="cs-hint">One click sets the models and effort. Suggestions from Account Hub, or your own.</span></h2><div class="cs-setups">${d.setups.map(one).join('')}${add}</div></section>`;
  }
  function roles(d, v) {
    const { esc, icon } = v;
    const list = ROLES.map(rowOf).filter(Boolean);
    const every = rowOf('every');
    const line = (r) => {
      const no = r.options.find((o) => o.off && o.id !== r.value);
      const extra = r.id === 'helpers' && every ? `<label class="check-row cs-check"><input type="checkbox" data-act="cs-check" data-id="every"${every.value === 'on' ? ' checked' : ''}${every.locked ? ' disabled' : ''}>Use for every helper<span class="info" tabindex="0" data-tip="${esc(every.about)}" data-tip-wide aria-label="${esc(every.about)}">${icon('info', 'xs')}</span></label>` : '';
      const text = r.id === 'helpers' && r.changed ? '' : says(r);
      return `<div class="cs-role" data-key="${r.id}"><div><h3 class="cs-name">${esc(r.label)}${tagsOf(r, v)}${reset(r, v)}</h3><p class="cs-hint">${esc(r.about)}</p>${r.warn ? `<p class="cs-warn">${esc(r.warn)}</p>` : ''}</div>${buttons(r, v)}<div class="cs-says">${text ? `<p>${esc(text)}</p>` : ''}${extra}${no ? `<p class="cs-hint">${esc(no.off)}</p>` : ''}${projects(r, v)}</div></div>`;
    };
    return `<section class="cs-card cs-roles" data-key="roles"><h2 class="cs-card-head"><span class="cs-ico" aria-hidden="true">${icon('organization', '')}</span>Which model does what${d.guided ? `<span class="cs-hint">Recommended for ${esc(d.guided)}</span>` : ''}</h2>${list.map(line).join('')}</section>`;
  }
  function tile(id, name, v) {
    const r = rowOf(id);
    if (!r) return '';
    const { esc, icon } = v;
    return `<section class="cs-card cs-tile" data-key="${id}"><h3 class="cs-name"><span class="cs-ico" aria-hidden="true">${icon(name, '')}</span>${esc(r.label)}${tagsOf(r, v)}<span class="cs-gap"></span>${reset(r, v)}</h3><p class="cs-hint">${esc(r.about)}</p>${buttons(r, v)}<div class="cs-says">${says(r) ? `<p>${esc(says(r))}</p>` : ''}${projects(r, v)}</div></section>`;
  }
  const everyday = (d, v) => `<div class="cs-page">${sentence(d, v)}${advice(d.advice, v)}${setups(d, v)}${roles(d, v)}<div class="cs-tiles">${tile('effort', 'usage', v)}${tile('mode', 'shield', v)}${tile('style', 'chat', v)}</div></div>`;

  function lists(d, v) {
    const groups = shown(d);
    const search = `<div class="sk-toolbar"><span class="sk-search-box">${v.icon('search', 'xs')}<input type="search" class="sk-search" data-act="cs-search" placeholder="Search settings" aria-label="Search settings" value="${v.esc(ui.q)}" spellcheck="false"></span><span class="cs-gap"></span>${resetButton(d)}</div>${ui.resetting ? `<div class="cs-ask">${resetQuestion(d, v)}</div>` : ''}`;
    const none = ui.tab === 'changed' && !ui.q.trim() ? '<p>You changed nothing here: Claude Code uses its defaults.</p><button type="button" class="link" data-act="cs-tab" data-id="all">Show all settings</button>' : '<p>No settings match.</p><button type="button" class="link" data-act="cs-clear">Clear the search</button>';
    const column = (left) => groups.filter((g) => LEFT.includes(g.id) === left).map((g) => card(g, v)).join('');
    return `${search}${groups.length ? `<div class="cs-cols"><div data-key="left">${column(true)}</div><div data-key="right">${column(false)}</div></div>` : `<div class="sk-none">${none}</div>`}`;
  }

  function note(n, v) {
    const bar = (inner) => `<div class="sk-note-bar" role="status" aria-live="polite">${inner}</div>`;
    if (!n || n.id === ui.closedNote) return bar('');
    return bar(`<p class="sk-change sk-change-${n.tone === 'error' ? 'error' : 'ok'}">${v.icon(n.tone === 'error' ? 'alert' : 'check', 'xs')}<span>${v.esc(n.text)}${n.undo ? ` <button type="button" class="link cs-undo" data-act="cs-undo" data-id="${n.id}">Undo</button>` : ''}</span>
      <button type="button" class="icon-btn" data-act="cs-note-close" aria-label="Close note">${v.icon('close', 'xs')}</button></p>`);
  }

  function render(v) {
    view = v;
    const { esc, icon } = v;
    if (ui.account !== v.account.id) Object.assign(ui, START, { account: v.account.id });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading settings…</p></div>`;
    const d = v.data;
    // The form closes once its rule is in; when it was refused, what was typed stays.
    if (ui.sent && d.note && d.note.id !== ui.before) {
      if (d.note.tone !== 'error') ui.adding = null;
      ui.sent = false;
    }
    const file = `<button type="button" class="link" data-act="cs-open">Open the settings file</button>`;
    if (d.failed) return `<div class="sk cn cs">${note(d.note, v)}<div class="cn-says"><p class="sk-callout error">${icon('alert', 'xs')}<span>${esc(d.failed)} ${file}</span></p></div></div>`;
    return `
      <div class="sk cn cs" data-scroll="cs-page">
        ${tabs(d, v)}
        ${note(d.note, v)}
        <div role="tabpanel" data-key="${ui.tab}" aria-label="${{ everyday: 'Everyday', all: 'All settings', changed: 'Changed by you' }[ui.tab]}">${ui.tab === 'everyday' ? everyday(d, v) : lists(d, v)}</div>
        <p class="cs-foot">Saved in this account's own settings file; your other accounts keep theirs. Most changes work right away. The model, effort and starting mode count for new chats. ${file}</p>
      </div>`;
  }

  /** Draws the section again, changing only what differs, so a text box keeps focus while typing. */
  function update(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view || !view.data) return;
    view.sync(body, render(view));
    const el = focusSel && body.querySelector(focusSel);
    if (el) el.focus();
  }
  const at = (act, id) => `[data-act="cs-${act}"]${id ? `[data-id="${id}"]` : ''}`;
  function addRule() {
    const a = ui.adding;
    if (!a || !a.text.trim()) return;
    ui.before = view.data.note ? view.data.note.id : 0;
    ui.sent = true;
    view.post({ type: 'settings:rule-add', list: a.list, kind: a.kind, text: a.text });
  }

  function saveSetup() {
    const title = (ui.naming || '').trim();
    if (!title) return;
    ui.naming = null;
    view.post({ type: 'settings:setup-save', title });
    update(at('name'));
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !view || !view.data || !/^cs-/.test(el.dataset.act)) return;
    const id = el.dataset.id;
    switch (el.dataset.act.slice(3)) {
      case 'tab':
        Object.assign(ui, { tab: id, q: '', ask: null, resetting: false });
        return update(at('tab', id));
      case 'clear':
        ui.q = '';
        return update(at('search'));
      case 'pick': {
        const cut = id.indexOf(':');
        const r = rowOf(id.slice(0, cut));
        const value = id.slice(cut + 1);
        const o = r && r.options.find((x) => x.id === value);
        if (!o || o.off || r.locked || r.off || r.value === value) return;
        return view.post({ type: 'settings:set', id: r.id, value });
      }
      case 'setup': {
        const s = view.data.setups.find((x) => x.id === id);
        return s && !s.on ? view.post({ type: 'settings:setup', id }) : undefined;
      }
      case 'setup-remove':
        return view.post({ type: 'settings:setup-remove', id });
      case 'name':
        ui.naming = '';
        return update(at('title'));
      case 'name-yes':
        return saveSetup();
      case 'name-no':
        ui.naming = null;
        return update(at('name'));
      case 'reset-all':
        ui.resetting = true;
        return update(at('reset-all-no'));
      case 'reset-all-no':
        ui.resetting = false;
        return update(at('reset-all'));
      case 'reset-all-yes':
        ui.resetting = false;
        view.post({ type: 'settings:reset-all', scope: ui.tab === 'everyday' ? 'everyday' : 'all' });
        return update();
      case 'advice-open':
        return view.post({ type: 'settings:advice-open', id });
      case 'advice-close':
        return view.post({ type: 'settings:advice-close', id });
      case 'reset':
        // The default can be shorter than what is set.
        if (id === 'keep') return keep('default');
        return view.post({ type: 'settings:reset', id });
      case 'ask-yes': {
        const { value } = ui.ask || {};
        ui.ask = null;
        if (value) view.post({ type: 'settings:set', id, value });
        return update(at('set', id));
      }
      case 'ask-no':
        ui.ask = null;
        return update(at('set', id));
      case 'rules':
        ui.rules = !ui.rules;
        ui.adding = null;
        return update();
      case 'add':
        ui.adding = { list: id, kind: 'command', text: '' };
        return update(at('rule', id));
      case 'add-yes':
        return addRule();
      case 'add-no':
        ui.adding = null;
        return update(at('add', id));
      case 'rule-remove': {
        const [list, i] = id.split(':');
        const x = rowOf('rules').lists.find((l) => l.id === list).rules[Number(i)];
        return x && view.post({ type: 'settings:rule-remove', list, rule: x.rule });
      }
      case 'undo':
        return view.post({ type: 'settings:undo', id: Number(id) });
      case 'note-close':
        ui.closedNote = view.data.note ? view.data.note.id : 0;
        view.post({ type: 'settings:note-close' });
        return update();
      case 'open':
        return view.post({ type: 'settings:open' });
    }
  });

  /** Sets how long chats are kept; a shorter time asks first. */
  function keep(value) {
    const r = rowOf('keep');
    const now = keptDays(r);
    if (DAYS(value) >= now) {
      ui.ask = null;
      return view.post({ type: 'settings:set', id: 'keep', value });
    }
    ui.ask = { id: 'keep', value };
    update(at('ask-no', 'keep'));
  }

  document.addEventListener('change', (e) => {
    const { act, id } = (e.target && e.target.dataset) || {};
    if (!view || !view.data || !act) return;
    const value = e.target.value;
    if (act === 'cs-kind') {
      ui.adding = { ...ui.adding, kind: value };
      return update(at('rule', id));
    }
    if (act === 'cs-check') return view.post({ type: 'settings:set', id, value: e.target.checked ? 'on' : 'off' });
    if (act === 'cs-set' && value && value !== 'other') return id === 'keep' ? keep(value) : view.post({ type: 'settings:set', id, value });
  });
  document.addEventListener('input', (e) => {
    const { act } = (e.target && e.target.dataset) || {};
    if (!view || !view.data) return;
    if (act === 'cs-search') {
      ui.q = e.target.value;
      update();
    } else if (act === 'cs-title' && ui.naming !== null) {
      ui.naming = e.target.value;
      update();
    } else if (act === 'cs-rule' && ui.adding) {
      ui.adding.text = e.target.value;
      update();
    }
  });
  document.addEventListener('keydown', (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === 'cs-title' && !e.isComposing) {
      if (e.key === 'Enter') saveSetup();
      else if (e.key === 'Escape') {
        ui.naming = null;
        update(at('name'));
      }
      return;
    }
    if (act !== 'cs-rule' || e.isComposing) return;
    if (e.key === 'Enter') addRule();
    else if (e.key === 'Escape') {
      ui.adding = null;
      update(at('add', e.target.dataset.id));
    }
  });

  window.DashboardSections.claude = { title: 'Claude settings', render, keeps: true };
})();
