// Skills › Share skills: one row per personal skill (in an account's folder, or uploaded to claude.ai), one column per
// account, each cell Has it, On claude.ai, Copy here or Different copy. Data is `data.across` from src/skills-section.js (src/skills-across.js); buttons send
// { type: 'skills:copy-to', to, names, replace?, expect? } with account ids and skill names, never a path.
// Copy here copies at once (nothing is replaced); replacing a different copy and Copy all missing ask here first.
(function () {
  'use strict';
  /** What the person has picked; kept while the tab is open. */
  const ui = { only: 'all', confirm: null, busy: false, note: null, noteId: 0, seen: null };
  let view = null;

  const count = (n) => Number(n || 0).toLocaleString('en-US');
  const plural = (n, one, many) => `${count(n)} ${n === 1 ? one : many}`;

  function rowsShown(a) {
    if (ui.only === 'missing') return a.rows.filter((r) => Object.values(r.cells).some((c) => c.state === 'missing'));
    if (ui.only === 'differs') return a.rows.filter((r) => Object.values(r.cells).some((c) => c.state === 'differs'));
    return a.rows;
  }
  /** Skills missing in one account, each with the account it would be copied from. */
  const missingIn = (a, id) => a.rows.filter((r) => r.cells[id] && r.cells[id].state === 'missing');
  const label = (a, id) => (a.accounts.find((x) => x.id === id) || { label: '' }).label;

  function head(a, esc) {
    const cols = a.accounts
      .map((c) => {
        const also = c.also.length ? ` data-tip="${esc(`Shares its folder with ${c.also.join(', ')}.`)}" data-tip-wide` : '';
        return `<th scope="col"${also}><span class="sx-acc"><span class="av" aria-hidden="true">${esc(c.initials)}</span><span class="nm">${esc(c.label)}${c.also.length ? ` +${c.also.length}` : ''}</span>${c.active ? '<span class="pill active">Active</span>' : ''}</span></th>`;
      })
      .join('');
    return `<thead><tr><th scope="col" class="sx-name-h">Personal skill</th>${cols}</tr></thead>`;
  }

  function cell(a, r, c, esc, icon) {
    const x = r.cells[c.id];
    const from = label(a, r.from);
    if (x.uploaded) {
      const same = x.state === 'has';
      const tip = same ? `Uploaded to claude.ai with ${c.label}. Copy it to your other accounts from here.` : `${c.label} has this skill on claude.ai, with different files from ${from}'s. Change it on claude.ai.`;
      return `<td class="sx-has" data-tip="${esc(tip)}" data-tip-wide>${icon(same ? 'check' : 'info', 'xs')}<span>On claude.ai${same ? '' : ', different'}</span></td>`;
    }
    if (x.state === 'has') {
      const tip = r.from === c.id ? (a.accounts.length > 1 ? 'Other accounts are compared with this copy.' : '') : `Same files as ${from}'s copy.`;
      return `<td class="sx-has"${tip ? ` data-tip="${esc(tip)}" data-tip-wide` : ''}>${icon('check', 'xs')}<span>Has it</span></td>`;
    }
    if (x.state === 'differs') {
      return `<td><button type="button" class="sx-btn sx-differs" data-act="across-replace" data-id="${esc(r.name)}" data-to="${esc(c.id)}" ${ui.busy ? 'disabled' : ''}
        aria-label="/${esc(r.name)} in ${esc(c.label)} is a different copy. Replace it with ${esc(from)}'s copy"
        data-tip="${esc(`${c.label}'s copy has different files from ${from}'s. Choose to replace it with ${from}'s copy.`)}" data-tip-wide>${icon('copy', 'xs')}Different copy</button></td>`;
    }
    if (!c.exists) {
      return `<td class="sx-none" data-tip="${esc(`${c.label}'s folder doesn't exist yet. Sign in with it once first.`)}" data-tip-wide>Missing</td>`;
    }
    if (r.tooBig) {
      return `<td class="sx-none" data-tip="Too big to copy here: over 2,000 files or 50 MB." data-tip-wide>Missing</td>`;
    }
    return `<td><button type="button" class="sx-btn" data-act="across-copy" data-id="${esc(r.name)}" data-to="${esc(c.id)}" ${ui.busy ? 'disabled' : ''}
      aria-label="Copy /${esc(r.name)} from ${esc(from)} to ${esc(c.label)}"
      data-tip="${esc(`Copies /${r.name} from ${from} into ${c.label}'s skills folder.`)}" data-tip-wide>${icon('add', 'xs')}Copy here</button></td>`;
  }

  function table(a, esc, icon) {
    const list = rowsShown(a);
    if (!list.length) {
      return `<div class="sk-none"><p>${ui.only === 'differs' ? 'No skill has a different copy.' : 'Every account has every skill.'}</p><button type="button" class="link" data-act="across-only" data-id="all">Show all</button></div>`;
    }
    const body = list
      .map(
        (r) => `
        <tr>
          <th scope="row" class="sx-name"${r.description ? ` data-tip="${esc(r.description)}" data-tip-wide` : ''}>/${esc(r.name)}</th>
          ${a.accounts.map((c) => cell(a, r, c, esc, icon)).join('')}
        </tr>`
      )
      .join('');
    return `<div class="sx-wrap" data-scroll="skills-across"><table class="sx-table">${head(a, esc)}<tbody>${body}</tbody></table></div>`;
  }

  function confirmBox(a, esc, icon) {
    const c = ui.confirm;
    if (!c) return '';
    const to = label(a, c.to);
    if (c.kind === 'replace') {
      const r = a.rows.find((x) => x.name === c.name);
      if (!r) return '';
      const from = label(a, r.from);
      return `
        <div class="sx-confirm" role="alertdialog" aria-labelledby="sx-confirm-t" aria-describedby="sx-confirm-d">
          <p id="sx-confirm-t"><b>Replace /${esc(c.name)} in ${esc(to)} with ${esc(from)}'s copy?</b></p>
          <p id="sx-confirm-d" class="muted">${esc(to)}'s copy has different files. It's moved to skills/.account-hub/replaced in ${esc(to)}'s folder first, so nothing is deleted.</p>
          <div class="btns">
            <button type="button" class="btn" data-act="across-confirm" ${ui.busy ? 'disabled' : ''}>Replace</button>
            <button type="button" class="btn ghost" data-act="across-cancel">Cancel</button>
          </div>
        </div>`;
    }
    const list = missingIn(a, c.to);
    if (!list.length) return '';
    const items = list
      .slice(0, 12)
      .map((r) => `<li><code>/${esc(r.name)}</code> <span class="muted">from ${esc(label(a, r.from))}</span></li>`)
      .join('');
    return `
      <div class="sx-confirm" role="alertdialog" aria-labelledby="sx-confirm-t">
        <p id="sx-confirm-t"><b>Copy ${esc(plural(list.length, 'missing skill', 'missing skills'))} to ${esc(to)}?</b></p>
        <ul class="sx-list">${items}${list.length > 12 ? `<li class="muted">and ${esc(count(list.length - 12))} more</li>` : ''}</ul>
        <p class="muted">Skills ${esc(to)} already has are left as they are, also when they differ.</p>
        <div class="btns">
          <button type="button" class="btn" data-act="across-confirm" ${ui.busy ? 'disabled' : ''}>${icon('add', 'xs')}Copy ${esc(plural(list.length, 'skill', 'skills'))}</button>
          <button type="button" class="btn ghost" data-act="across-cancel">Cancel</button>
        </div>
      </div>`;
  }

  function toolbar(a, esc) {
    const targets = a.accounts.filter((c) => c.exists && missingIn(a, c.id).length);
    const opt = (v, text, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(text)}</option>`;
    const all = targets.length
      ? `<select class="sk-select" data-act="across-all" aria-label="Copy all missing skills to an account" ${ui.busy ? 'disabled' : ''}>
          <option value="">Copy all missing to…</option>${targets.map((c) => opt(c.id, `${c.label} (${count(missingIn(a, c.id).length)})`, '')).join('')}</select>`
      : '';
    const only = `<select class="sk-select" data-act="across-only-pick" aria-label="Show">
        ${opt('all', 'All personal skills', ui.only)}${opt('missing', `Missing somewhere (${count(a.rows.filter((r) => Object.values(r.cells).some((x) => x.state === 'missing')).length)})`, ui.only)}${opt('differs', `Different copies (${count(a.rows.filter((r) => Object.values(r.cells).some((x) => x.state === 'differs')).length)})`, ui.only)}
      </select>`;
    return `<div class="sk-toolbar sx-toolbar"><span class="sx-lead">${esc(plural(a.rows.length, 'personal skill', 'personal skills'))} in ${esc(plural(a.accounts.length, 'account', 'accounts'))}</span>${only}<span class="dash-spacer"></span>${all}</div>`;
  }

  function noteBar(esc, icon) {
    const n = ui.note;
    if (!n) return '<div class="sk-note-bar" role="status" aria-live="polite"></div>';
    const ic = n.tone === 'error' ? 'alert' : n.tone === 'warn' ? 'info' : 'check';
    return `
      <div class="sk-note-bar" role="status" aria-live="polite">
        <p class="sk-change sk-change-${esc(n.tone)}">${icon(ic, 'xs')}<span>${esc(n.text)}</span>
          <button type="button" class="icon-btn" data-act="across-note-close" aria-label="Close note">${icon('close', 'xs')}</button></p>
      </div>`;
  }

  function inner(v) {
    const { esc, icon } = v;
    const d = v.data;
    if (d.acrossError) return `<div class="dash-empty"><p class="err-text">${esc(d.acrossError)}</p><button type="button" class="btn ghost" data-act="refresh">${icon('refresh', 'xs')}Try again</button></div>`;
    const a = d.across;
    if (!a) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Reading every account's skills…</p></div>`;
    // A new answer from the host ends a copy in progress; a note about it comes once.
    if (ui.seen !== a) {
      ui.seen = a;
      ui.busy = false;
      if (ui.confirm && !(ui.confirm.kind === 'replace' ? a.rows.some((r) => r.name === ui.confirm.name && r.cells[ui.confirm.to] && r.cells[ui.confirm.to].state === 'differs') : missingIn(a, ui.confirm.to).length)) ui.confirm = null;
    }
    if (d.acrossNote && d.acrossNote.id !== ui.noteId) {
      ui.noteId = d.acrossNote.id;
      ui.note = d.acrossNote;
      ui.confirm = null;
    }
    if (a.accounts.length < 2) {
      return `<div class="dash-empty"><span class="dash-empty-icon" aria-hidden="true">${icon('accounts', '')}</span>
        <p><b>Only one account folder.</b></p><p>Each account in Account Hub has its own personal skills folder. Add another account in the side panel to compare and copy skills between them.</p></div>`;
    }
    if (!a.rows.length) {
      return `<div class="dash-empty"><span class="dash-empty-icon" aria-hidden="true">${icon('sparkle', '')}</span>
        <p><b>No personal skills in any account yet.</b></p><p>Personal skills are the ones you create in an account or upload to claude.ai. Once one account has some, you can copy them to the others here.</p></div>`;
    }
    return `
      ${toolbar(a, esc)}
      ${noteBar(esc, icon)}
      ${confirmBox(a, esc, icon)}
      ${table(a, esc, icon)}
      <p class="sx-foot">Copies never replace a skill without asking, and nothing is deleted. Only the skills folders of accounts in Account Hub are written. A copy of a skill from claude.ai doesn't follow later changes there. Project, plugin, company and Anthropic's own skills aren't listed here.</p>`;
  }

  function render(v) {
    view = v;
    return `<div class="sk-across">${inner(v)}</div>`;
  }

  function redraw(focus) {
    const el = document.querySelector('.dash-body .sk-across');
    if (!el || !view) return;
    el.outerHTML = render(view);
    if (focus) {
      const f = document.querySelector(focus);
      if (f) f.focus();
    }
  }

  function send(m) {
    if (!view || ui.busy) return;
    ui.busy = true;
    ui.note = null;
    view.post({ type: 'skills:copy-to', ...m });
    redraw();
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act^="across-"]');
    if (!el || !view || !view.data || !view.data.across) return;
    const a = view.data.across;
    const act = el.dataset.act;
    if (act === 'across-copy') return send({ to: el.dataset.to, names: [el.dataset.id] });
    if (act === 'across-replace') {
      ui.confirm = { kind: 'replace', name: el.dataset.id, to: el.dataset.to };
      return redraw('[data-act="across-cancel"]');
    }
    if (act === 'across-cancel') {
      ui.confirm = null;
      return redraw();
    }
    if (act === 'across-confirm') {
      const c = ui.confirm;
      if (!c) return;
      if (c.kind === 'replace') {
        const r = a.rows.find((x) => x.name === c.name);
        const x = r && r.cells[c.to];
        if (!x || x.state !== 'differs') return;
        return send({ to: c.to, names: [c.name], replace: true, expect: x.hash });
      }
      const names = missingIn(a, c.to).map((r) => r.name);
      if (names.length) send({ to: c.to, names });
      return;
    }
    if (act === 'across-only') {
      ui.only = el.dataset.id || 'all';
      return redraw();
    }
    if (act === 'across-note-close') {
      ui.note = null;
      return redraw();
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || !el.dataset || !view || !view.data || !view.data.across) return;
    if (el.dataset.act === 'across-only-pick') {
      ui.only = el.value;
      return redraw('[data-act="across-only-pick"]');
    }
    if (el.dataset.act === 'across-all') {
      if (!el.value) return;
      ui.confirm = { kind: 'all', to: el.value };
      return redraw('[data-act="across-cancel"]');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ui.confirm && view) {
      ui.confirm = null;
      redraw();
    }
  });

  window.SkillsAcross = { render };
})();
