// Claude settings section of the dashboard, three tabs: Everyday (dated tips from the Claude docs
// when there is any, the setups beside the models and effort they set, and the choices people make most), All settings and Changed by you
// (cards). Every control saves at once. Data comes from src/claude-settings-section.js; controls send
// { type: 'settings:set', id, value }, { type: 'settings:reset', id }, { type: 'settings:undo', id },
// { type: 'settings:setup' | 'settings:setup-remove' | 'settings:advice-open', id }, { type: 'settings:tips-fold', folded }, { type: 'settings:tips-read', ids },
// { type: 'settings:reset-all', scope }, { type: 'settings:setup-save', title }, { type: 'settings:rule-add', list, kind, text } or
// { type: 'settings:rule-remove', list, rule }, never a path.
// Keeping old chats for a shorter time deletes chats, so that one asks first.
(function () {
  'use strict';
  const START = { q: '', ask: null, rules: false, adding: null, sent: false, before: 0, naming: null, resetting: false, going: null };
  const ui = { ...START, tab: 'everyday', account: '', closedNote: 0 };
  /** The choices a row of buttons keeps when there isn't room for all of them; the rest are then under More. */
  const SHOW = { model: ['default', 'opus', 'sonnet', 'haiku'], helpers: ['default', 'opus', 'sonnet', 'haiku'], advisor: ['default', 'sonnet', 'opus', 'fable'], effort: ['default', 'low', 'medium', 'high'], mode: ['default', 'plan', 'auto'], style: ['default', 'Concise', 'Learning'] };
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
  /** The view as the dashboard sent it, without what show() put over it. */
  let raw = null;
  /** Whether the Claude tips are open: they are, until the person closes the list; then it stays closed. null until the first data. */
  let tipsOpen = null;
  /** The last time the side panel's tip row was clicked that this page has answered. */
  let tipsAsked = 0;
  /** Tips are read once their list has been open on screen this long; then the side panel stops showing them. */
  const READ_MS = 2000;
  let reading = null;
  const readDone = new Set();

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

  const spinner = (v) => `<span class="spin">${v.icon('spinner', 'xs')}</span>`;
  function control(r, v) {
    const { esc } = v;
    if (r.loading) return `<span class="cs-value cs-wait" role="status">${spinner(v)}Checking the model…</span>`;
    const off = r.locked || r.off ? ' disabled' : '';
    if (r.kind === 'toggle') {
      if (r.value === 'other') return `<span class="cs-value">${esc(r.other)}</span>`;
      const on = r.value === 'on';
      return `<label class="check-row cs-check${off ? ' off' : ''}"><input type="checkbox" data-act="cs-check" data-id="${r.id}" aria-label="${esc(r.label)}"${on ? ' checked' : ''}${off}>${on ? 'On' : 'Off'}</label>`;
    }
    const picked = ui.ask && ui.ask.id === r.id ? ui.ask.value : r.value;
    const opts = [...(r.value === 'other' ? [{ id: 'other', label: r.other, note: 'As written in the settings file.' }] : []), ...r.options.filter((o) => !o.off || o.none || o.id === picked)];
    return `<select class="sk-select cs-select" data-act="cs-set" data-id="${r.id}" aria-label="${esc(r.label)}"${off}>${opts.map((o) => `<option value="${esc(o.id)}"${o.note ? ` data-note="${esc(o.note)}"` : ''}${o.id === picked ? ' selected' : ''}${o.none && o.id !== picked ? ' disabled' : ''}>${esc(o.label)}${o.none ? ' (unavailable)' : o.means ? ` (${esc(o.means)})` : ''}</option>`).join('')}</select>`;
  }

  function question(r, v) {
    if (!ui.ask || ui.ask.id !== r.id) return '';
    const label = v.esc(optionLabel(r, ui.ask.value));
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="keep" aria-labelledby="cs-keep-t" aria-describedby="cs-keep-d"><h2 id="cs-keep-t">Keep old chats for only ${label}?</h2><p id="cs-keep-d">Chats in ${v.esc(v.account.label)} that are older than that are deleted the next time you start a chat. They can't be brought back, not even with Undo.</p>
      <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="cs-ask-no" data-id="${r.id}" data-cancel>Cancel</button><button type="button" class="btn remove" data-act="cs-ask-yes" data-id="${r.id}">Keep ${label}</button></div></dialog>`;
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
  /** Only for a switch that holds the person's own text: every other setting has its default among the choices. */
  const reset = (r, v) => (r.kind === 'toggle' && r.value === 'other' && !r.locked && !r.off ? `<button type="button" class="link cs-reset" data-act="cs-reset" data-id="${r.id}" aria-label="Reset ${v.esc(r.label)}">Reset</button>` : '');
  /** Something to know about a setting, which is not a problem: an info icon and blue text. `html` is already escaped. */
  const info = (html, v) => `<p class="cs-info">${v.icon('info', 'xs')}<span>${html}</span></p>`;
  /** What the open project says about this setting. */
  function projects(r, v) {
    const panel = r.panel ? info(`${v.esc(r.panel.text)}${r.panel.use ? ` <button type="button" class="link" data-act="cs-panel-mode">${v.esc(r.panel.use)}</button>` : ''}`, v) : '';
    return panel + (r.project ? `<p class="cs-project warn">The open project uses its own: <b>${v.esc(r.project)}</b>. That comes first there.</p>` : '');
  }

  /** A setting as a card row: its name, what it does in a tooltip, and its control. */
  function row(r, v) {
    if (r.kind === 'rules') return rules(r, v);
    const { esc, icon } = v;
    const about = [r.about, r.warn, r.missing].filter(Boolean).join(' ');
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
  /** "Opus 5.6", or "Opus" while the version isn't known. */
  const named = (o) => (o.version ? `${o.label} ${o.version}` : o.label);
  /** A setting as a row of buttons, one for each choice. fit() swaps the less common ones for More where they don't fit. */
  function buttons(r, v) {
    const { esc } = v;
    const off = r.locked || r.off;
    const show = SHOW[r.id];
    const all = r.options;
    const rest = show ? all.filter((o) => !show.includes(o.id)) : [];
    const odd = r.value === 'other';
    const hidden = odd || rest.some((o) => o.id === r.value);
    const one = (o) => {
      const on = o.id === r.value;
      const no = !!o.off && !on;
      return `<button type="button" class="cs-seg${on ? ' on' : ''}${rest.includes(o) ? ' cs-extra' : ''}" data-act="cs-pick" data-id="${r.id}:${esc(o.id)}" aria-pressed="${on}"${no ? ` aria-disabled="true" data-tip="${esc(o.off)}" data-tip-wide` : ''}${off ? ' disabled' : ''}><span>${esc(named(o))}</span>${o.none ? '<small>(unavailable)</small>' : r.recommended === o.id && !view.data.setups.some((x) => x.on) ? '<small>(recommended)</small>' : o.means ? `<small>${esc(o.means)}</small>` : ''}</button>`;
    };
    const more = rest.length || odd ? `<select class="cs-seg cs-more${hidden ? ' on' : ''}" data-act="cs-set" data-id="${r.id}" aria-label="More choices for ${esc(r.label)}"${off ? ' disabled' : ''}>${hidden ? '' : '<option value="" selected>More…</option>'}${odd ? `<option value="other" selected data-note="As written in the settings file.">${esc(r.other)}</option>` : ''}${rest.map((o) => `<option value="${esc(o.id)}"${o.note ? ` data-note="${esc(o.note)}"` : ''}${o.id === r.value ? ' selected' : ''}${o.off && o.id !== r.value ? ' disabled' : ''}>${esc(named(o))}${o.none ? ' (unavailable)' : ''}</option>`).join('')}</select>` : '';
    return `<div class="cs-segs" role="group" aria-label="${esc(r.label)}">${all.map(one).join('')}${odd ? `<button type="button" class="cs-seg cs-extra on" aria-pressed="true"${off ? ' disabled' : ''}><span>${esc(r.other)}</span></button>` : ''}${more}</div>`;
  }
  /** Shows every choice where the row has room for them, otherwise the common ones and More. The model rows change together. */
  function fit(root) {
    if (!root) return;
    const rows = [...root.querySelectorAll('.cs-segs')];
    rows.forEach((el) => el.classList.remove('tight'));
    const full = rows.filter((el) => el.scrollWidth > el.clientWidth);
    const roles = full.some((el) => el.closest('.cs-roles'));
    rows.filter((el) => full.includes(el) || (roles && el.closest('.cs-roles'))).forEach((el) => el.classList.add('tight'));
  }
  let watched = null;
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fit(watched)) : null;
  function closeReset() {
    ui.resetting = false;
    update(at('reset-all'));
  }
  function mounted(root) {
    readTips();
    fit(root);
    if (!sizes || root === watched) return;
    sizes.disconnect();
    watched = root;
    if (root) sizes.observe(root);
  }
  /** What the picked choice means, in one line. */
  const says = (r) => (r.value === 'other' ? 'As written in the settings file.' : (r.options.find((o) => o.id === r.value) || {}).note || '');

  const EVERYDAY = [...ROLES, 'every', 'effort', 'mode', 'style'];
  /** What Reset to default would change on this tab. Rules stay, and so do chats that are kept longer than usual. */
  const resettable = (d) => rowsOf(d).filter((r) => r.changed && !r.locked && r.kind !== 'rules' && (ui.tab === 'everyday' ? EVERYDAY.includes(r.id) : !(r.id === 'keep' && keptDays(r) > 30)));
  /** On the title line beside Refresh, on every tab; it can't be used while the open tab has nothing to reset. */
  const actions = (v) => (v.error || !v.account ? '' : `<button type="button" class="btn ghost" data-act="cs-reset-all"${v.data && resettable(v.data).length ? '' : ' disabled'}>Reset to default</button>`);
  /** The question before Reset to default, as a pop-up (media/popup.js). */
  function resetQuestion(d, v) {
    const list = resettable(d);
    return `<dialog class="sk-dialog sk-confirm" role="alertdialog" data-own="ask" data-key="reset-all" aria-labelledby="cs-reset-t" aria-describedby="cs-reset-d"><h2 id="cs-reset-t">Reset ${list.length === 1 ? 'this setting' : `these ${list.length} settings`} to Claude Code's default?</h2><p id="cs-reset-d">${list.map((r) => v.esc(r.label)).join(', ')}. ${ui.tab === 'everyday' ? 'Your other settings stay as they are.' : 'Your permission rules stay, and so does a longer time for keeping old chats.'} Effort goes back for every model. You can undo it.</p>
      <div class="btns sk-dialog-btns"><button type="button" class="btn ghost" data-act="cs-reset-all-no" data-cancel>Cancel</button><button type="button" class="btn" data-act="cs-reset-all-yes">Reset to default</button></div></dialog>`;
  }
  function readTips() {
    const showing = () => !!document.querySelector('.cs-tips ul') && document.visibilityState !== 'hidden';
    const ids = () => ((view.data && view.data.tips) || []).filter((t) => t.unread && !readDone.has(t.id)).map((t) => t.id);
    if (!showing() || !ids().length) {
      clearTimeout(reading);
      reading = null;
      return;
    }
    if (reading) return;
    reading = setTimeout(() => {
      reading = null;
      const now = ids();
      if (!showing() || !now.length) return;
      for (const id of now) readDone.add(id);
      view.post({ type: 'settings:tips-read', ids: now });
    }, READ_MS);
  }
  /** The tips that count today as a list that opens and closes, newest first, each with its day. */
  function tips(list, v) {
    if (!list.length) return '';
    const { esc, icon } = v;
    const many = list.length > 1;
    const one = (t) => `<li data-key="tip-${esc(t.id)}"><p><b>${esc(t.title)}</b> <span class="cs-hint">(${esc(t.date)})</span> ${esc(t.text)}</p>${t.link ? `<button type="button" class="link ext" data-act="cs-advice-open" data-id="${esc(t.id)}" data-tip="Opens the page in your browser"><span>Read more</span>${icon('open-external', 'xs')}</button>` : ''}</li>`;
    return `<section class="cs-tips" data-key="tips"><h2><button type="button" class="cs-tips-btn" data-act="cs-tips" aria-expanded="${tipsOpen}">${icon('bulb', '')}<span>Claude ${many ? 'tips' : 'tip'}</span>${many ? `<span class="cs-hint">${list.length} tips</span>` : ''}<span class="cs-tips-arrow">${icon('chevron-right', 'xs')}</span></button></h2>${tipsOpen ? `<ul>${list.map(one).join('')}</ul>` : ''}</section>`;
  }
  /** Is the name being typed one a setup has already? */
  const taken = (d) => d.setups.some((s) => s.title.toLowerCase() === (ui.naming || '').trim().replace(/\s+/g, ' ').toLowerCase());
  /** The left side of the card: what the person is working on, none of which is picked when the choices match no setup. */
  function setups(d, v) {
    const { esc, icon } = v;
    const mark = '<span class="cs-dot" aria-hidden="true"></span>';
    const one = (s) => `<div class="cs-setup${s.on ? ' on' : s.off ? ' off' : ''}" data-key="${esc(s.id)}"><button type="button" class="cs-setup-btn" data-act="cs-setup" data-id="${esc(s.id)}" aria-pressed="${s.on}"${s.off ? `${s.on ? '' : ' aria-disabled="true"'} data-tip="${esc(s.off)}" data-tip-wide` : ''}>${mark}<span class="cs-setup-text"><b>${esc(s.title)}${s.off ? ' <small>(unavailable)</small>' : ''}</b><span>${esc(s.about)}</span></span></button>${s.own ? `<button type="button" class="icon-btn" data-act="cs-setup-remove" data-id="${esc(s.id)}" aria-label="Remove the setup ${esc(s.title)}" data-tip="Remove this setup">${icon('trash', 'xs')}</button>` : ''}</div>`;
    // The name is typed in the row itself, like renaming an account; the line under it is written from the choices.
    const naming = () => {
      const bad = taken(d);
      return `<div class="cs-setup naming" data-key="naming"><div class="cs-setup-btn">${mark}<span class="cs-setup-text"><input type="text" class="cs-input" data-act="cs-title" maxlength="30" placeholder="Name your setup" aria-label="Name of your setup" autocomplete="off" value="${esc(ui.naming)}"><span${bad ? ' class="cs-bad" role="alert"' : ''}>${bad ? 'There is already a setup with this name.' : esc(d.now)}</span></span></div><button type="button" class="icon-btn" data-act="cs-name-yes" aria-label="Save this setup" data-tip="Save"${ui.naming.trim() && !bad ? '' : ' disabled'}>${icon('check', 'xs')}</button><button type="button" class="icon-btn" data-act="cs-name-no" aria-label="Cancel" data-tip="Cancel">${icon('close', 'xs')}</button></div>`;
    };
    const add = ui.naming !== null
      ? '<p class="cs-hint cs-side-note">Also keeps the starting mode. You can use it in every account.</p>'
      : `<button type="button" class="link cs-save" data-act="cs-name">${icon('add', 'xs')}Create your setup</button>`;
    return `<div class="cs-side" data-key="setups"><div class="cs-side-head"><h2>Quick setup</h2><p class="cs-hint">What are you working on? Pick one.</p></div><div class="cs-setups" role="group" aria-label="Quick setup">${d.setups.map(one).join('')}${ui.naming !== null ? naming() : ''}</div>${add}</div>`;
  }
  /** Why the whole row has nothing to pick, or '' when there is a choice. */
  function nothing(r) {
    const others = r.value === 'other' || r.locked || r.off ? [] : r.options.filter((o) => o.id !== r.value);
    return others.length && others.every((o) => o.off) ? others[0].off : '';
  }
  /** The right side: what the picked setup sets, where every part can be changed. */
  function roles(d, v) {
    const { esc, icon } = v;
    const list = [...ROLES, 'effort'].map(rowOf).filter(Boolean);
    const every = rowOf('every');
    const active = d.setups.find((s) => s.on);
    const [title, hint] = active && active.id === 'default' ? ["Claude Code's defaults", 'Pick a setup, or change any of it.'] : active ? [`${active.title} sets this`, 'Change any of it.'] : d.unmatched ? ['Your own choices', d.near ? `Like ${d.near}, but new chats start in another mode.` : "They don't match a setup."] : ['Models and effort', d.checking ? 'Checking which setup this is…' : ''];
    const line = (r) => {
      const why = nothing(r);
      const no = !why && r.options.find((o) => o.off && !o.none && o.id !== r.value);
      const extra = r.id === 'helpers' && every ? `<label class="check-row cs-check"><input type="checkbox" data-act="cs-check" data-id="every"${every.value === 'on' ? ' checked' : ''}${every.locked ? ' disabled' : ''}>Use for every helper<span class="info" tabindex="0" data-tip="${esc(every.about)}" data-tip-wide aria-label="${esc(every.about)}">${icon('info', 'xs')}</span></label>` : '';
      const text = why || (r.id === 'helpers' && r.changed) ? '' : says(r);
      const below = `${text ? `<p>${esc(text)}</p>` : ''}${extra}${no ? info(esc(no.off), v) : ''}${projects(r, v)}`;
      // The whole text about effort names the model it is saved for; it is in the tooltip, unless it says why there is no choice.
      const short = r.id === 'effort' && (!r.off || r.loading);
      const about = short ? 'How much Claude thinks.' : r.about;
      const more = short ? `<span class="info" tabindex="0" data-tip="${esc(r.about)}" data-tip-wide aria-label="${esc(r.about)}">${icon('info', 'xs')}</span>` : '';
      const over = r.loading ? `<p class="cs-info" role="status">${spinner(v)}<span>Checking the model…</span></p>` : why ? `<p class="cs-info">${icon('info', 'xs')}<span>${esc(why)}</span></p>` : '';
      const choices = over ? `<div class="cs-cover"><div inert>${buttons(r, v)}</div>${over}</div>` : buttons(r, v);
      return `<div class="cs-role" data-key="${r.id}"><div><h3 class="cs-name">${esc(r.label)}${more}${tagsOf(r, v)}</h3><p class="cs-hint">${esc(about)}</p>${[r.warn, r.missing].filter(Boolean).map((x) => `<p class="cs-warn">${esc(x)}</p>`).join('')}</div><div class="cs-pick">${choices}${below ? `<div class="cs-says">${below}</div>` : ''}</div></div>`;
    };
    return `<div class="cs-roles" data-key="roles"><div class="cs-roles-head"><h2>${esc(title)}</h2>${hint ? `<span class="cs-hint">${esc(hint)}</span>` : ''}${d.guided && !active ? `<span class="cs-hint cs-from">Recommended for ${esc(d.guided)}</span>` : ''}</div>${list.map(line).join('')}</div>`;
  }
  function tile(id, name, v) {
    const r = rowOf(id);
    if (!r) return '';
    const { esc, icon } = v;
    return `<section class="cs-card cs-tile" data-key="${id}"><h3 class="cs-name"><span class="cs-ico" aria-hidden="true">${icon(name, '')}</span>${esc(r.label)}${tagsOf(r, v)}</h3><p class="cs-hint">${esc(r.about)}</p>${buttons(r, v)}<div class="cs-says">${says(r) ? `<p>${esc(says(r))}</p>` : ''}${projects(r, v)}</div></section>`;
  }
  const everyday = (d, v) => `<div class="cs-page">${tips(d.tips || [], v)}<section class="cs-card cs-quick" data-key="quick">${setups(d, v)}${roles(d, v)}</section><div class="cs-tiles">${tile('mode', 'shield', v)}${tile('style', 'chat', v)}</div></div>`;

  /** Three settings cards with sliders and a switch, drawn in the theme's colours (classes in dashboard.css). */
  const ART = `
    <svg class="dc-art" viewBox="0 0 240 150" width="240" height="150" aria-hidden="true" focusable="false">
      <ellipse class="glow" cx="120" cy="78" rx="104" ry="64"/>
      <g transform="rotate(-9 62 78)"><rect class="card back" x="24" y="40" width="82" height="76" rx="9"/><rect class="chip" x="34" y="51" width="26" height="14" rx="7"/><path class="line" d="M34 82h52M34 93h38"/></g>
      <g transform="rotate(9 178 78)"><rect class="card back" x="134" y="40" width="82" height="76" rx="9"/><rect class="chip" x="180" y="51" width="26" height="14" rx="7"/><path class="line" d="M154 82h52M168 93h38"/></g>
      <rect class="card" x="66" y="22" width="108" height="104" rx="11"/>
      <path class="line strong" d="M81 42h36"/><rect class="chip on" x="132" y="33" width="30" height="18" rx="9"/><circle class="spark" cx="153" cy="42" r="6"/>
      <path class="line" d="M81 68h78M81 88h78M81 108h78"/>
      <circle class="lens" cx="104" cy="68" r="6"/><circle class="lens" cx="140" cy="88" r="6"/><circle class="lens" cx="92" cy="108" r="6"/>
      <path class="star" d="M36 18l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9zM206 10l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"/>
      <circle class="star" cx="222" cy="36" r="2"/><circle class="star" cx="18" cy="44" r="2"/>
    </svg>`;
  const nothingChanged = (d) => ui.tab === 'changed' && !rowsOf(d).some(isChanged);

  function lists(d, v) {
    if (nothingChanged(d)) return `<div class="dc-start">${ART}<p><b>Nothing changed yet</b></p><p>Claude Code uses its defaults. What you change shows here.</p><button type="button" class="link" data-act="cs-tab" data-id="all">Show all settings</button></div>`;
    const groups = shown(d);
    const search = `<div class="sk-toolbar"><span class="sk-search-box">${v.icon('search', 'xs')}<input type="search" class="sk-search" data-act="cs-search" placeholder="Search settings" aria-label="Search settings" value="${v.esc(ui.q)}" spellcheck="false"></span></div>`;
    const none = '<p>No settings match.</p><button type="button" class="link" data-act="cs-clear">Clear the search</button>';
    const column = (left) => groups.filter((g) => LEFT.includes(g.id) === left).map((g) => card(g, v)).join('');
    return `${search}${groups.length ? `<div class="cs-cols"><div data-key="left">${column(true)}</div><div data-key="right">${column(false)}</div></div>` : `<div class="sk-none">${none}</div>`}`;
  }

  function note(n, v) {
    const bar = (inner) => `<div class="sk-note-bar" role="status" aria-live="polite">${inner}</div>`;
    if (!n || n.id === ui.closedNote) return bar('');
    return bar(`<p class="sk-change sk-change-${n.tone === 'error' ? 'error' : 'ok'}">${v.icon(n.tone === 'error' ? 'alert' : 'check', 'xs')}<span>${v.esc(n.text)}${n.undo ? ` <button type="button" class="link cs-undo" data-act="cs-undo" data-id="${n.id}">Undo</button>` : ''}</span>
      <button type="button" class="icon-btn" data-act="cs-note-close" aria-label="Close note">${v.icon('close', 'xs')}</button></p>`);
  }

  /**
   * Shows a click at once, before the file is saved: `next` stands in for the data until the host sends new data, which
   * is what really happened.
   */
  function show(next) {
    ui.going = { base: raw.data, data: { ...view.data, ...next } };
    update();
  }
  function withValues(picks) {
    const one = (r) => {
      // Sonnet is the main model that can have a planner, so the reason over that row goes too.
      const row = r.id === 'planner' && picks.model === 'sonnet' ? { ...r, options: r.options.map((o) => (o.none ? o : { ...o, off: undefined })) } : r;
      return picks[r.id] === undefined || r.locked ? row : { ...row, value: picks[r.id], changed: picks[r.id] !== 'default' };
    };
    return { groups: view.data.groups.map((g) => ({ ...g, rows: g.rows.map(one) })) };
  }

  function render(v) {
    raw = v;
    if (ui.going && ui.going.base !== v.data) ui.going = null;
    if (ui.going) v = { ...v, data: ui.going.data };
    view = v;
    const { esc, icon } = v;
    if (ui.account !== v.account.id) Object.assign(ui, START, { account: v.account.id });
    if (v.error) return `<div class="dash-empty cn-empty"><p class="err-text">${esc(v.error)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    if (!v.data) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading settings…</p></div>`;
    const d = v.data;
    if (tipsOpen === null) tipsOpen = !d.tipsFolded;
    if (d.showTips && d.showTips !== tipsAsked) {
      tipsAsked = d.showTips;
      tipsOpen = true;
      ui.tab = 'everyday';
    }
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
        ${nothingChanged(d) ? '' : `<p class="cs-foot">Saved in this account's own settings file; your other accounts keep theirs. Most changes work right away. The model, effort and starting mode count for new chats. ${file}</p>`}
        ${ui.resetting && resettable(d).length ? resetQuestion(d, v) : ''}
      </div>`;
  }

  /** Draws the section again, changing only what differs, so a text box keeps focus while typing. */
  function update(focusSel) {
    const body = document.querySelector('.dash-body');
    if (!body || !view || !view.data) return;
    view.sync(body, render(raw));
    fit(body);
    // The title line is outside the section, and what can be reset depends on the tab.
    const all = document.querySelector(at('reset-all'));
    if (all) all.disabled = !resettable(view.data).length;
    const el = focusSel && document.querySelector(focusSel);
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
    if (!title || taken(view.data)) return;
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
        show(withValues({ [r.id]: value }));
        return view.post({ type: 'settings:set', id: r.id, value });
      }
      case 'setup': {
        const { setups: all } = view.data;
        const s = all.find((x) => x.id === id);
        if (!s || s.on || s.off) return;
        show({ ...withValues(s.picks || {}), setups: all.map((x) => ({ ...x, on: x.id === id })), unmatched: false, near: '', checking: false });
        return view.post({ type: 'settings:setup', id });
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
        return closeReset();
      case 'reset-all-yes':
        ui.resetting = false;
        show({ ...withValues(Object.fromEntries(resettable(view.data).map((r) => [r.id, 'default']))), setups: view.data.setups.map((x) => ({ ...x, on: x.id === 'default' })), unmatched: false, near: '', checking: false });
        view.post({ type: 'settings:reset-all', scope: ui.tab === 'everyday' ? 'everyday' : 'all' });
        return update();
      case 'advice-open':
        return view.post({ type: 'settings:advice-open', id });
      case 'tips':
        tipsOpen = !tipsOpen;
        view.post({ type: 'settings:tips-fold', folded: !tipsOpen });
        return update(at('tips'));
      case 'reset':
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
      case 'panel-mode':
        return view.post({ type: 'settings:panel-mode' });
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

  window.DashboardSections.claude = { title: 'Claude settings', render, actions, mounted, keeps: true };
})();
