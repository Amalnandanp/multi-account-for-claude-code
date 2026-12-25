// Claude settings section of the dashboard: the picked account's Claude Code settings in groups that open and close, each
// with a drop-down or a checkbox that saves at once. Data comes from src/claude-settings-section.js; controls send
// { type: 'settings:set', id, value }, { type: 'settings:reset', id }, { type: 'settings:undo', id },
// { type: 'settings:rule-add', list, kind, text } or { type: 'settings:rule-remove', list, rule }, never a path.
// Keeping old chats for a shorter time deletes chats, so that one asks first.
(function () {
  'use strict';
  const START = { q: '', group: 'all', only: 'all', ask: null, rules: false, adding: null, sent: false, before: 0 };
  const ui = { ...START, account: '', closed: new Set(), closedNote: 0 };
  const LIST_ABOUT = { allow: 'Claude does these without asking.', ask: 'Claude asks each time.', deny: "Claude can't do these." };
  const KINDS = [
    ['command', 'Run a command', 'npm test', 'Only this exact command. End it with a space and * to include anything after it, such as npm test *'],
    ['read', 'Read a file', '.env', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['edit', 'Edit a file', 'docs/**', 'A file or folder in the project, or a full path. ** means everything inside, such as docs/**'],
    ['site', 'Open a website', 'github.com', 'Only this address. Write *.github.com for the ones below it.'],
    ['own', 'Write the rule', 'Bash(npm run *)', "In Claude Code's own form, as in its /permissions menu."],
  ];
  const DAYS = (id) => (id === 'default' ? 30 : Number(id));
  let view = null;

  const rowsOf = (d) => d.groups.flatMap((g) => g.rows);
  const rowOf = (id) => rowsOf(view.data).find((r) => r.id === id);
  const filtering = () => !!ui.q.trim() || ui.only !== 'all' || ui.group !== 'all';
  const isOpen = (id) => filtering() || !ui.closed.has(id);
  const optionLabel = (r, id) => ((r.options || []).find((o) => o.id === id) || {}).label || r.other || id;

  function toolbar(d, v) {
    const { esc, icon } = v;
    const chip = (id, label) => `<button type="button" class="sk-chip${ui.group === id ? ' on' : ''}" data-act="cs-chip" data-id="${id}" aria-pressed="${ui.group === id}">${esc(label)}</button>`;
    return `
      <div class="sk-toolbar">
        <span class="sk-search-box">${icon('search', 'xs')}<input type="search" class="sk-search" data-act="cs-search" placeholder="Search settings" aria-label="Search settings" value="${esc(ui.q)}" spellcheck="false"></span>
        <div class="sk-chips" role="group" aria-label="Group">${chip('all', 'All')}${d.groups.map((g) => chip(g.id, g.short)).join('')}</div>
        <div class="sk-filters"><select class="sk-select" data-act="cs-only" aria-label="Show">${[['all', 'All settings'], ['changed', 'Changed']].map(([id, label]) => `<option value="${id}"${ui.only === id ? ' selected' : ''}>${label}</option>`).join('')}</select></div>
      </div>`;
  }
  const ruleCount = (r) => r.lists.reduce((n, l) => n + l.rules.length, 0);
  const isChanged = (r) => (r.kind === 'rules' ? ruleCount(r) > 0 : r.changed);
  function shown(d) {
    const q = ui.q.trim().toLowerCase();
    const words = (r) => [r.label, r.about, r.warn, r.other, ...(r.options || []).map((o) => o.label), ...(r.lists || []).flatMap((l) => [l.title, ...l.rules.map((x) => x.text)])].join(' ').toLowerCase();
    const fits = (r) => (ui.group === 'all' || r.group === ui.group) && (ui.only === 'all' || isChanged(r)) && (!q || words(r).includes(q));
    return d.groups.map((g) => ({ ...g, all: g.rows, rows: g.rows.filter(fits) })).filter((g) => g.rows.length);
  }

  function control(r, v) {
    const { esc } = v;
    const off = r.locked || r.off ? ' disabled' : '';
    if (r.kind === 'advisor') return `<span class="cs-value">${esc(r.other)}</span><button type="button" class="btn ghost" data-act="cs-reset" data-id="${r.id}"${off}>Turn off</button>`;
    if (r.kind === 'toggle') {
      if (r.value === 'other') return `<span class="cs-value">${esc(r.other)}</span>`;
      const on = r.value === 'on';
      return `<label class="check-row cs-check${off ? ' off' : ''}"><input type="checkbox" data-act="cs-check" data-id="${r.id}" aria-label="${esc(r.label)}"${on ? ' checked' : ''}${off}>${on ? 'On' : 'Off'}</label>`;
    }
    const picked = ui.ask && ui.ask.id === r.id ? ui.ask.value : r.value;
    const opts = [...(r.value === 'other' ? [{ id: 'other', label: r.other, note: 'As written in the settings file.' }] : []), ...r.options];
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
      <div class="cs-row" data-key="rules"><div class="cs-text"><h3 class="cs-name">${esc(r.label)}</h3><p>${sum}</p></div>
        <div class="cs-control"><button type="button" class="btn ghost" data-act="cs-rules" aria-expanded="${ui.rules}">${ui.rules ? 'Close' : 'Edit rules'}</button></div></div>
      ${ui.rules ? `<div class="cs-under cs-rules">${r.lists.map(list).join('')}</div>` : ''}`;
  }

  function row(r, v) {
    if (r.kind === 'rules') return rules(r, v);
    const { esc } = v;
    const tags = [r.changed && r.kind !== 'advisor' ? '<span class="cs-tag">Changed</span>' : '', r.project ? `<span class="cs-tag warn" data-tip="The open project has its own setting, and it comes first there." data-tip-wide>This project uses ${esc(r.project)}</span>` : '', r.locked ? '<span class="cs-tag">Set by your organization</span>' : ''].join('');
    return `
      <div class="cs-row" data-key="${r.id}">
        <div class="cs-text"><h3 class="cs-name">${esc(r.label)}${tags}</h3><p>${esc(r.about)}${r.warn ? `${r.about ? ' ' : ''}<span class="cs-warn">${esc(r.warn)}</span>` : ''}</p></div>
        <div class="cs-control">${control(r, v)}${r.changed && !r.locked && !r.off ? `<button type="button" class="link" data-act="cs-reset" data-id="${r.id}" aria-label="Reset ${esc(r.label)}">Reset</button>` : ''}</div>
      </div>${question(r, v)}`;
  }

  function group(g, v) {
    const { esc, icon } = v;
    const open = isOpen(g.id);
    const n = g.all.filter(isChanged).length;
    return `
      <section class="cs-group" data-key="${g.id}">
        <div class="cn-group${filtering() ? '' : ' can'}" data-act="cs-head" data-id="${g.id}"><h2><button type="button" class="sk-group-btn" data-act="cs-group" data-id="${g.id}" aria-expanded="${open}"${filtering() ? ' aria-disabled="true"' : ''}><span>${icon('chevron-right', 'xs')}</span><span class="sk-ico" aria-hidden="true">${icon(g.icon, '')}</span>${esc(g.title)}<span class="cn-n">${g.rows.length}</span></button></h2><span class="cs-sum">${[g.note || '', n ? `${n} changed` : ''].filter(Boolean).map(esc).join(' · ')}</span></div>
        ${open ? g.rows.map((r) => row(r, v)).join('') : ''}
      </section>`;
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
    const groups = shown(d);
    return `
      <div class="sk cn cs" data-scroll="cs-page">
        ${toolbar(d, v)}
        ${note(d.note, v)}
        <div class="cs-list">${groups.length ? groups.map((g) => group(g, v)).join('') : `<div class="sk-none"><p>${ui.only === 'changed' && !ui.q.trim() ? 'Nothing is changed here: Claude Code uses its defaults.' : 'No settings match.'}</p><button type="button" class="link" data-act="cs-clear">Show all settings</button></div>`}</div>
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

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !view || !view.data || !/^cs-/.test(el.dataset.act)) return;
    const id = el.dataset.id;
    switch (el.dataset.act.slice(3)) {
      case 'chip':
        ui.group = id;
        return update();
      case 'head':
      case 'group':
        if (filtering()) return;
        if (!ui.closed.delete(id)) ui.closed.add(id);
        return update();
      case 'clear':
        Object.assign(ui, { q: '', group: 'all', only: 'all' });
        return update(at('search'));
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
    const now = r.value === 'other' ? parseInt(r.other, 10) || Infinity : DAYS(r.value);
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
    if (act === 'cs-only') {
      ui.only = value;
      return update();
    }
    if (act === 'cs-kind') {
      ui.adding = { ...ui.adding, kind: value };
      return update(at('rule', id));
    }
    if (act === 'cs-check') return view.post({ type: 'settings:set', id, value: e.target.checked ? 'on' : 'off' });
    if (act === 'cs-set' && value !== 'other') return id === 'keep' ? keep(value) : view.post({ type: 'settings:set', id, value });
  });
  document.addEventListener('input', (e) => {
    const { act } = (e.target && e.target.dataset) || {};
    if (!view || !view.data) return;
    if (act === 'cs-search') {
      ui.q = e.target.value;
      update();
    } else if (act === 'cs-rule' && ui.adding) {
      ui.adding.text = e.target.value;
      update();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!e.target || !e.target.dataset || e.target.dataset.act !== 'cs-rule' || e.isComposing) return;
    if (e.key === 'Enter') addRule();
    else if (e.key === 'Escape') {
      ui.adding = null;
      update(at('add', e.target.dataset.id));
    }
  });

  window.DashboardSections.claude = { title: 'Claude settings', render, keeps: true };
})();
