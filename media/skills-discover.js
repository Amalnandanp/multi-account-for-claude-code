// Skills › Discover skills: one search over the ticked sources, Claude Code's plugins and skills.sh; a details panel to
// read a result first; and the install pop-up. Data is `data.discover` from src/discover.js. Messages name a result by
// its id and a place by 'account' | 'project' | 'local', never a path or an address: discover:search { q },
// discover:source { source, on }, discover:see { ids } (rows on screen without a description), discover:pick | review | github | plugins | enable { id }, discover:install { id, place }, discover:again { source } (the list that failed).
(function () {
  'use strict';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** What the person has typed and opened (`read`: the skill whose SKILL.md is open); kept while the tab is open. */
  const ui = { q: null, install: '', place: 'account', closed: 0, read: '' };
  /** The last SKILL.md formatted for the preview: { text, html }. */
  let formatted = null;
  let view = null;
  /** GitHub pictures by the owner's number: true once loaded, false when there is none. */
  const pictures = new Map();
  let watcher = null;
  /** Rows on screen that still wait for a description, and the timer that asks for them. */
  const onScreen = new Set();
  let asking = 0;

  const count = (n) => Number(n || 0).toLocaleString('en-US');
  const plural = (n, one) => `${count(n)} ${one}${n === 1 ? '' : 's'}`;
  /** 41,300 as "41.3K", for the Stars column. */
  const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : String(n)).replace('.0', '');
  /** "14 Nov 2026 · 5 weeks ago" */
  function updated(at, now = Date.now()) {
    if (!at) return '';
    const d = new Date(at);
    const days = Math.max(0, Math.floor((now - at) / 86400000));
    const ago = days === 0 ? 'today' : days < 14 ? `${plural(days, 'day')} ago` : days < 60 ? `${Math.floor(days / 7)} weeks ago` : days < 730 ? `${Math.floor(days / 30.44)} months ago` : `${Math.floor(days / 365.25)} years ago`;
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} · ${ago}`;
  }
  const nameOf = (r) => (r.kind === 'skill' ? `/${r.name}` : r.name);

  const info = (text, { esc, icon }) => `<span class="info" tabindex="0" aria-label="${esc(text)}">${icon('info', 'xs')}<span class="tipbox" role="tooltip">${esc(text)}</span></span>`;
  /** The Claude icon for Anthropic's own, else the maker's first letter; their GitHub picture takes its place when the row comes on screen and it has loaded. */
  function avatar(r, { esc, data }) {
    const claude = r.claude && data && data.icons && data.icons.claudeai;
    if (claude) return `<span class="dc-av claude" aria-hidden="true"><img class="on" src="${esc(claude)}" alt=""></span>`;
    const pic = r.owner && pictures.get(r.owner) !== false;
    return `<span class="dc-av" aria-hidden="true">${esc((/[A-Za-z0-9]/.exec(r.by) || ['?'])[0].toUpperCase())}${pic ? `<img class="${pictures.get(r.owner) ? 'on' : ''}" src="https://avatars.githubusercontent.com/u/${Number(r.owner)}?s=40" alt="" width="20" height="20" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-owner="${Number(r.owner)}">` : ''}</span>`;
  }

  function action(r, d, { esc, icon }) {
    if (d.busy === r.id) return `<span class="dc-state">${icon('spinner', 'xs')}Working…</span>`;
    if (r.state === 'installed') return `<span class="dc-state ok"${r.kind === 'skill' ? ` data-tip="${esc(`This account already has a skill named /${r.name}.`)}" data-tip-wide` : ''}>${icon('check', 'xs')}Installed</span>`;
    const off = d.busy ? ' disabled' : '';
    if (r.state === 'off') return `<button type="button" class="sx-btn" data-act="discover-enable" data-id="${esc(r.id)}"${off}>Turn on</button>`;
    return `<button type="button" class="sx-btn" data-act="discover-install" data-id="${esc(r.id)}" aria-label="Install ${esc(nameOf(r))}"${off}>${icon('add', 'xs')}Install</button>`;
  }

  function group(title, hint, g, d, v, fail) {
    const { esc, icon } = v;
    const cols = d.sources.web ? 5 : 4;
    const n = g.state === 'ok' ? ` <span class="sk-chip-n" data-n="${esc(title)}">${g.total > g.rows.length ? `${count(g.rows.length)} of ${count(g.total)}` : count(g.total)}</span>` : '';
    const line = (html) => `<tr><td class="dc-line" colspan="${cols}">${html}</td></tr>`;
    const body =
      g.state === 'loading'
        ? line(`<span class="dc-wait">${icon('spinner', 'xs')}Searching…</span>`)
        : g.state === 'error'
          ? line(`<span class="dc-fail">${icon('alert', 'xs')}<span>${esc(fail)}</span><button type="button" class="sx-btn" data-act="discover-again" data-id="${g === d.plugins ? 'plugins' : 'web'}">${icon('refresh', 'xs')}Try again</button></span>`)
          : g.rows.length
            ? g.rows
                .map((r) => {
                  const on = !!d.picked && d.picked.id === r.id;
                  return `
          <tr class="dc-row${on ? ' on' : ''}" data-id="${esc(r.id)}"${r.pending ? ' data-pending' : ''}>
            <td class="dc-name"><button type="button" class="sk-name" data-act="discover-pick" data-id="${esc(r.id)}" aria-current="${on}">${esc(nameOf(r))}</button>${tagHtml(r, esc)}${descHtml(r, esc)}</td>
            <td class="dc-by"><span class="dc-maker" data-tip="${esc(r.by)}">${avatar(r, v)}<span class="dc-maker-name">${esc(r.by)}</span></span></td>
            <td class="dc-n dc-installs">${r.installs == null ? '<span class="faint">–</span>' : count(r.installs)}</td>
            ${d.sources.web ? `<td class="dc-n dc-star">${starsHtml(r, v)}</td>` : ''}
            <td class="dc-act">${action(r, d, v)}</td>
          </tr>`;
                })
                .join('')
            : line('<span class="muted">Nothing found here.</span>');
    return `<tbody><tr><th class="dc-group" scope="rowgroup" colspan="${cols}">${esc(title)}${n}<span class="muted">${esc(hint)}</span></th></tr>${body}</tbody>`;
  }

  function countLine(d) {
    const gs = [d.skills, d.plugins].filter(Boolean);
    return gs.some((g) => g.state === 'loading') ? 'Searching…' : `${plural(gs.reduce((n, g) => n + (g.total || 0), 0), 'result')} for “${d.q}”`;
  }

  const descHtml = (r, esc) => (r.pending ? '<div class="dc-desc dc-ghost" aria-hidden="true"><i></i><i></i></div>' : `<div class="dc-desc${r.description ? '' : ' faint'}">${esc(r.description || 'No description')}</div>`);
  const tagHtml = (r, esc) => (r.tag ? `<span class="dc-tag">${esc(r.tag)}</span>` : '');
  const starsHtml = (r, { esc, icon }) => (r.stars == null ? '<span class="faint">–</span>' : `<span class="dc-stars">${icon('star-outline', 'xs')}${esc(short(r.stars))}</span>`);

  /**
   * Descriptions, tags, stars and pictures arrive after the list shows: only those parts of their rows change, so
   * scrolling stays smooth and a click never lands on a page that is being replaced.
   */
  function patch(m) {
    const d = live();
    if (!d || !Array.isArray(m.rows) || !Array.isArray(m.gone)) return;
    const root = document.querySelector('.dash-body .dc');
    const tr = (id) => root && root.querySelector(`.dc-row[data-id="${CSS.escape(id)}"]`);
    const all = new Map([d.skills, d.plugins].filter(Boolean).flatMap((g) => g.rows).map((r) => [r.id, r]));
    for (const next of m.rows) {
      const r = all.get(next.id);
      if (!r) continue;
      const was = { ...r };
      Object.assign(r, next);
      if (d.picked && d.picked.id === r.id) Object.assign(d.picked, { stars: r.stars, owner: r.owner, tag: r.tag });
      const el = tr(r.id);
      if (!el) continue;
      if (was.pending !== r.pending || was.description !== r.description || was.tag !== r.tag) {
        el.toggleAttribute('data-pending', r.pending);
        const old = el.querySelector('.dc-tag');
        if (old) old.remove();
        el.querySelector('.sk-name').insertAdjacentHTML('afterend', tagHtml(r, view.esc));
        el.querySelector('.dc-desc').outerHTML = descHtml(r, view.esc);
      }
      const stars = el.querySelector('.dc-star');
      if (stars && was.stars !== r.stars) stars.innerHTML = starsHtml(r, view);
      if (was.owner !== r.owner) el.querySelector('.dc-av').outerHTML = avatar(r, view);
    }
    if (!m.gone.length || !d.skills) return;
    const gone = new Set(m.gone);
    d.skills.rows = d.skills.rows.filter((r) => !gone.has(r.id));
    d.skills.total = d.skills.rows.length;
    if (!root) return;
    if (!d.skills.rows.length) return redraw();
    m.gone.map(tr).forEach((el) => el && el.remove());
    const line = root.querySelector('.sk-count');
    const chip = root.querySelector('[data-n="skills.sh"]');
    if (line) line.textContent = countLine(d);
    if (chip) chip.textContent = count(d.skills.total);
  }

  /** Before the first search: a few common words to start with. A click searches for that word. */
  const QUICK = ['Architecture', 'UI design', 'Testing', 'Code review', 'Security', 'Documentation', 'Debugging', 'Performance', 'Accessibility', 'Data analysis'];
  /** Three skill cards and a magnifying glass, drawn in the theme's colours (classes in dashboard.css). */
  const ART = `
    <svg class="dc-art" viewBox="0 0 240 150" width="240" height="150" aria-hidden="true" focusable="false">
      <ellipse class="glow" cx="120" cy="78" rx="104" ry="64"/>
      <g transform="rotate(-9 62 78)"><rect class="card back" x="24" y="40" width="82" height="76" rx="9"/><rect class="chip" x="34" y="51" width="18" height="18" rx="5"/><path class="line" d="M34 82h52M34 93h38"/></g>
      <g transform="rotate(9 178 78)"><rect class="card back" x="134" y="40" width="82" height="76" rx="9"/><rect class="chip" x="188" y="51" width="18" height="18" rx="5"/><path class="line" d="M154 82h52M168 93h38"/></g>
      <rect class="card" x="70" y="22" width="100" height="98" rx="11"/>
      <rect class="chip on" x="83" y="35" width="26" height="26" rx="7"/>
      <path class="spark" d="M96 40.5l2.1 5.4 5.4 2.1-5.4 2.1-2.1 5.4-2.1-5.4-5.4-2.1 5.4-2.1z"/>
      <path class="line strong" d="M118 43h38"/><path class="line" d="M118 54h24M83 75h73M83 87h60M83 99h32"/>
      <circle class="lens" cx="150" cy="97" r="22"/><path class="handle" d="M166.5 113.5l15 15"/>
      <path class="tick" d="M141 97.5l6.5 6.5 12-13"/>
      <path class="star" d="M36 18l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9zM206 10l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"/>
      <circle class="star" cx="222" cy="36" r="2"/><circle class="star" cx="18" cy="44" r="2"/>
    </svg>`;
  function start({ esc }) {
    const row = (words) => `<div class="dc-quick-row">${words.map((w) => `<button type="button" class="sk-chip" data-act="discover-quick" data-id="${esc(w)}">${esc(w)}</button>`).join('')}</div>`;
    return `
      <div class="dc-start">
        ${ART}
        <p><b>Find a skill for your next task</b></p>
        <p>Type what it should do, or start with one of these.</p>
        <div class="dc-quick" role="group" aria-label="Quick searches">${row(QUICK.slice(0, 5))}${row(QUICK.slice(5))}</div>
      </div>`;
  }

  function results(d, v) {
    const { esc } = v;
    if (!d.q) return start(v);
    if (d.q.length < 2) return '<div class="sk-none"><p>Type at least two letters.</p></div>';
    const gs = [d.skills, d.plugins].filter(Boolean);
    if (gs.every((g) => g.state === 'ok' && !g.rows.length)) {
      return `<div class="sk-none"><p><b>No skills found for “${esc(d.q)}”.</b></p><p>Check the spelling or try fewer words.${d.sources.web ? '' : ' Tick skills.sh to look at more skills.'}</p></div>`;
    }
    const webFail = "Couldn't reach skills.sh. Check your internet connection and try again.";
    return `<div class="sk-count" role="status">${esc(countLine(d))}</div><div class="dc-wrap" data-scroll="discover-list"><table class="dc-table${d.sources.web ? '' : ' no-stars'}">
      <thead><tr><th scope="col" class="dc-name">Name</th><th scope="col" class="dc-by"><span class="dc-maker-name">Made by</span></th><th scope="col" class="dc-n dc-installs">Installs</th>${d.sources.web ? '<th scope="col" class="dc-n dc-star">Stars</th>' : ''}<th scope="col" class="dc-act"><span class="sr-only">Install</span></th></tr></thead>
      ${d.skills ? group('skills.sh', 'Single skills', d.skills, d, v, d.plugins && d.plugins.state === 'ok' ? `${webFail} The results below are from Claude Code's own list.` : webFail) : ''}
      ${d.plugins ? group('Claude Code plugins', 'A plugin can hold several skills', d.plugins, d, v, "Claude Code's plugin list couldn't be read.") : ''}
    </table></div>`;
  }

  /** "3 skills and 1 agent" */
  function holds(h) {
    const parts = [h.skills && plural(h.skills, 'skill'), h.agents && plural(h.agents, 'agent'), h.hooks && 'hooks', h.connectors && 'connectors'].filter(Boolean);
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] || '';
  }
  /** What to know before installing: [text]. */
  function warnings(p) {
    const out = [];
    if (p.skill) {
      const n = p.skill.scripts.length;
      if (n) out.push(`Has ${n === 1 ? 'a file' : `${count(n)} files`} Claude can run: ${p.skill.scripts.slice(0, 4).join(', ')}${n > 4 ? ` and ${n - 4} more` : ''}`);
      for (const s of p.skill.safety) out.push(`${s.label}. ${s.text}`);
      if (p.skill.skipped) out.push(`${plural(p.skill.skipped, 'link')} to other places will be left out.`);
    }
    if (p.holds && p.holds.hooks) out.push('Has hooks: commands that run by themselves while you use Claude Code.');
    if (p.holds && p.holds.connectors) out.push('Adds connectors: programs or services Claude can use.');
    return out;
  }

  /** SKILL.md: a closed row that opens the formatted file under it. */
  function file(p, { esc, icon }) {
    const k = p.skill;
    const open = ui.read === p.id;
    if (open && (!formatted || formatted.text !== k.text)) formatted = { text: k.text, html: window.Markdown.html(k.text, esc) };
    return `<section class="dc-file">
          <button type="button" class="dc-read${open ? ' open' : ''}" data-act="discover-read" data-id="${esc(p.id)}" aria-expanded="${open}">${icon('chevron-right', 'xs')}<span>Read SKILL.md</span><span class="muted">${esc(plural(k.lines, 'line'))}</span></button>
          ${open ? `<div class="dc-md">${formatted.html}</div>${k.lines > k.text.split('\n').length ? `<p class="sk-callout">${icon('info', 'xs')}<span>This file is long, so only its first part is shown. Open it on GitHub to read the rest.</span></p>` : ''}` : ''}
        </section>`;
  }

  function details(d, v) {
    const { esc, icon } = v;
    const p = d.picked;
    if (!p) return '';
    const row = (k, val) => (val ? `<dt>${esc(k)}</dt><dd>${val}</dd>` : '');
    const k = p.skill;
    const desc = k ? k.description : p.description;
    const warn = warnings(p).map((t) => `<p class="sk-callout warn">${icon('alert', 'xs')}<span>${esc(t)}</span></p>`).join('');
    const can = !p.loading && !p.error && !d.busy;
    const main =
      p.state === 'installed' || p.state === 'gone' || (p.error && p.error.gone)
        ? ''
        : p.state === 'off'
          ? `<button type="button" class="btn" data-act="discover-enable" data-id="${esc(p.id)}"${d.busy ? ' disabled' : ''}>Turn on</button>`
          : `<button type="button" class="btn" data-act="discover-install" data-id="${esc(p.id)}"${can ? '' : ' disabled'}>${icon('add', 'xs')}Install</button>`;
    return `
      <aside class="sk-details" aria-label="Details for ${esc(nameOf(p))}">
        <h2>${esc(nameOf(p))}</h2>
        ${desc ? `<p class="sk-full">${esc(desc)}</p>` : p.loading ? '' : '<p class="sk-full faint">No description.</p>'}
        <dl class="sk-dl">
          ${row('Made by', `<span class="dc-maker">${avatar(p, v)}<span>${esc(p.by)}</span></span>`)}
          ${row('Tag', p.tag ? esc(p.tag) : '')}
          ${row('From', p.kind === 'plugin' ? esc(p.marketplace) : 'skills.sh')}
          ${row('Installs', p.installs == null ? '' : count(p.installs))}
          ${row('GitHub stars', p.stars == null ? '' : count(p.stars))}
          ${row('Last updated', esc(updated((k && k.updated) || (p.holds && p.holds.updated))))}
          ${row('Size', k ? `${esc(plural(k.lines, 'line'))}, ${esc(plural(k.files, 'file'))}` : '')}
          ${row('Holds', p.holds ? esc(holds(p.holds)) : '')}
          ${p.state === 'installed' || p.state === 'off' ? row('State', p.state === 'off' ? 'Installed, turned off' : 'Installed') : ''}
        </dl>
        ${p.loading ? `<p class="dc-wait">${icon('spinner', 'xs')}Reading it from GitHub…</p>` : ''}
        ${p.error ? `<p class="sk-callout error">${icon('alert', 'xs')}<span>${esc(p.error.text)}</span></p>` : ''}
        ${p.kind === 'plugin' && !p.holds && !p.loading ? `<p class="sk-callout">${icon('info', 'xs')}<span>${p.github ? 'Open it on GitHub to see what it holds before you install it.' : 'Claude Code downloads it when you install it.'}</span></p>` : ''}
        ${warn ? `<h3 class="dc-h">Look at this first</h3>${warn}` : ''}
        <div class="btns">
          ${p.error && p.error.again ? `<button type="button" class="btn" data-act="discover-pick" data-id="${esc(p.id)}">${icon('refresh', 'xs')}Try again</button>` : main}
          ${k ? `<span data-tip="Opens a Claude chat that reviews this skill before you install it. Nothing is sent until you send it." data-tip-wide><button type="button" class="btn ghost" data-act="discover-review" data-id="${esc(p.id)}">${icon('book', 'xs')}Review</button></span>` : ''}
          ${p.github ? `<button type="button" class="btn ghost" data-act="discover-github" data-id="${esc(p.id)}">${icon('open-external', 'xs')}Open on GitHub</button>` : ''}
          ${p.kind === 'plugin' ? `<button type="button" class="btn ghost" data-act="discover-plugins" data-id="${esc(p.id)}">${icon('package', 'xs')}Open in Plugins</button>` : ''}
        </div>
        ${k ? file(p, v) : ''}
      </aside>`;
  }

  function dialog(d, v) {
    const { esc, icon } = v;
    const p = d.picked;
    if (!ui.install || !p || p.id !== ui.install) return '';
    const plugin = p.kind === 'plugin';
    const pl = d.places;
    const place = (id, title, where, off) => `
      <label class="sk-place${ui.place === id ? ' on' : ''}${off ? ' off' : ''}">
        <input type="radio" name="dc-place" data-act="discover-place" data-id="${id}" value="${id}"${ui.place === id ? ' checked' : ''}${off ? ' disabled' : ''}>
        <span><span class="sk-place-h"><b>${title}</b></span><span class="sk-place-where">${esc(where)}</span></span>
      </label>`;
    const project = pl.project;
    const noProject = !project || (plugin && !project.trusted);
    const ready = !p.loading && !p.error;
    const warn = warnings(p).map((t) => `<p class="sk-callout warn">${icon('alert', 'xs')}<span>${esc(t)}</span></p>`).join('');
    return `
      <dialog class="sk-dialog" data-own="discover" aria-labelledby="dc-title">
        <h2 id="dc-title">Install ${plugin ? `the ${esc(p.name)} plugin` : esc(nameOf(p))}</h2>
        ${plugin && p.holds && holds(p.holds) ? `<p class="muted">${esc(holds(p.holds))}. They are added together.</p>` : ''}
        <div class="sk-places" role="radiogroup" aria-label="Where to install">
          ${place('account', 'Account', `${pl.account.label} only`, false)}
          ${place('project', 'Project', !project ? 'Open a folder first' : plugin && !project.trusted ? 'Trust this project in VS Code first' : `${project.label} only`, noProject)}
          ${plugin ? '' : place('local', 'Local', `One copy for ${pl.local.count > 1 ? `all ${pl.local.count} of your accounts` : 'your accounts'} on this computer`, false)}
        </div>
        ${p.loading ? `<p class="dc-wait">${icon('spinner', 'xs')}Reading it from GitHub…</p>` : ''}
        ${p.error ? `<p class="sk-callout error">${icon('alert', 'xs')}<span>${esc(p.error.text)}</span></p>` : ''}
        ${warn}
        ${plugin ? `<p class="sk-callout">${icon('info', 'xs')}<span>Claude Code installs it, the same as /plugin.</span></p>` : ''}
        <div class="btns sk-dialog-btns">
          <button type="button" class="btn ghost" data-act="discover-cancel">Cancel</button>
          <button type="button" class="btn" data-act="discover-go"${ready ? '' : ' disabled'}>Install</button>
        </div>
      </dialog>`;
  }

  function noteBar(d, { esc, icon }) {
    const n = d.note;
    if (!n || n.id === ui.closed) return '<div class="sk-note-bar" role="status" aria-live="polite"></div>';
    return `
      <div class="sk-note-bar" role="status" aria-live="polite">
        <p class="sk-change sk-change-${esc(n.tone)}">${icon(n.tone === 'error' ? 'alert' : n.tone === 'warn' ? 'info' : 'check', 'xs')}<span>${esc(n.text)}
          ${n.key ? `<button type="button" class="link" data-act="skills-goto" data-id="${esc(n.key)}">Show it</button><button type="button" class="link" data-act="skills-review" data-id="${esc(n.key)}">Review</button>` : ''}</span>
          <button type="button" class="icon-btn" data-act="discover-note-close" aria-label="Close note">${icon('close', 'xs')}</button></p>
      </div>`;
  }

  /** The two sources. The only ticked one can't be unticked. */
  function sources(d, v) {
    const { esc } = v;
    const box = (id, label, tip) => {
      const on = d.sources[id];
      const only = on && !d.sources[id === 'web' ? 'plugins' : 'web'];
      return `<span class="dc-src"><label${only ? ' data-tip="Keep at least one ticked"' : ''}><input type="checkbox" data-act="discover-source" data-id="${id}"${on ? ' checked' : ''}${only ? ' disabled' : ''}><span>${esc(label)}</span></label>${info(tip, v)}</span>`;
    };
    return `<div class="dc-srcs" role="group" aria-label="Show results from"><span class="muted">Show results from</span>
      ${box('plugins', 'Claude Code plugins', "Claude Code's own plugin list. A plugin can hold several skills.")}
      ${box('web', 'skills.sh', 'Sends your search words to skills.sh and gets stars, descriptions, pictures and files from GitHub. Anyone can publish there, so read a skill before you install it.')}</div>`;
  }

  function render(v) {
    view = v;
    const { esc, icon } = v;
    const d = v.data.discover;
    if (!d) return `<div class="dash-empty" aria-busy="true"><span class="spin">${icon('spinner')}</span><p>Opening Discover skills…</p></div>`;
    // A new page starts with the last search's word, unless that search found nothing. After that the box is the person's.
    if (ui.q === null) {
      ui.q = d.q;
      if (nothing(d)) clear(d);
    }
    const side = details(d, v);
    return `
      <div class="dc">
        <form class="dc-search" role="search">
          <span class="sk-search-box">${icon('search', 'sm')}<input type="search" class="sk-search" data-act="discover-q" placeholder="Search skills" aria-label="Search for skills to install" value="${esc(ui.q)}" maxlength="100" spellcheck="false"></span>
          <button type="button" class="btn" data-act="discover-search">Search</button>
        </form>
        ${sources(d, v)}
        ${noteBar(d, v)}
        <div class="sk-split dc-split${side ? '' : ' no-details'}">
          <div class="sk-list">${results(d, v)}</div>
          <div class="sk-side" data-scroll="discover-side">${side}</div>
        </div>
        ${dialog(d, v)}
      </div>`;
  }

  const nothing = (d) => {
    const gs = [d.skills, d.plugins].filter(Boolean);
    return !!d.q && gs.every((g) => g.state === 'ok' && !g.rows.length);
  };
  /** Back to the quick searches: the search is forgotten here and in the host. A word typed since then stays in the box. */
  function clear(d) {
    if ((ui.q || '').replace(/\s+/g, ' ').trim() === d.q) ui.q = '';
    Object.assign(d, { q: '', skills: null, plugins: null, picked: null });
    view.post({ type: 'discover:search', q: '' });
  }

  function redraw(focus) {
    const el = document.querySelector('.dash-body .dc');
    if (!el || !view) return;
    const scrolls = [...el.querySelectorAll('[data-scroll]')].map((x) => [x.dataset.scroll, x.scrollTop]);
    el.outerHTML = render(view);
    for (const [name, top] of scrolls) {
      const x = document.querySelector(`.dash-body .dc [data-scroll="${name}"]`);
      if (x) x.scrollTop = top;
    }
    mounted(document.querySelector('.dash-body'));
    const f = focus && document.querySelector(focus);
    if (f) f.focus({ preventScroll: true });
  }

  function close() {
    const id = ui.install;
    ui.install = '';
    redraw(`[data-act="discover-pick"][data-id="${CSS.escape(id)}"]`);
  }

  function ask() {
    const rows = [...onScreen].filter((el) => el.isConnected);
    onScreen.clear();
    rows.forEach((el) => watcher && watcher.unobserve(el));
    if (rows.length) view.post({ type: 'discover:see', ids: rows.map((el) => el.dataset.id) });
  }

  /** Asks for the descriptions of the rows that come on screen. */
  function watch(root) {
    if (watcher) watcher.disconnect();
    watcher = null;
    onScreen.clear();
    const rows = root && root.querySelectorAll ? [...root.querySelectorAll('.dc-row[data-pending]')] : [];
    if (!rows.length || typeof IntersectionObserver !== 'function') return;
    watcher = new IntersectionObserver((seen) => {
      for (const x of seen) onScreen[x.isIntersecting ? 'add' : 'delete'](x.target);
      clearTimeout(asking);
      // Rows that only fly past while scrolling are not asked for.
      if (onScreen.size) asking = setTimeout(ask, 150);
    }, { rootMargin: '150px 0px', scrollMargin: '150px 0px' });
    rows.forEach((el) => watcher.observe(el));
  }

  /** Opens the install pop-up as a modal, after every draw. */
  function mounted(root) {
    watch(root);
    const el = root && root.querySelector && root.querySelector('.sk-dialog[data-own="discover"]');
    if (!el || el.open) return;
    el.showModal();
    el.addEventListener('cancel', (e) => {
      e.preventDefault(); // Escape
      close();
    });
    el.addEventListener('mousedown', (e) => {
      const b = el.getBoundingClientRect();
      if (e.target === el && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) close();
    });
  }

  function search() {
    const list = document.querySelector('.dash-body .dc-wrap');
    if (list) list.scrollTop = 0; // New results are read from the top.
    view.post({ type: 'discover:search', q: ui.q || '' });
  }
  const live = () => view && view.data && view.data.discover;

  if (window.addEventListener) window.addEventListener('message', ({ data }) => data && data.type === 'discover:rows' && patch(data));

  document.addEventListener('submit', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('dc-search')) e.preventDefault();
  });

  // Leaving the tab: a search that found nothing isn't waiting there when the person comes back. Runs before
  // media/dashboard.js opens another section: messages go to the section that is open.
  document.addEventListener('click', (e) => {
    const to = e.target.closest && e.target.closest('[data-act="nav"], [data-act="skills-tab"]');
    if (!to || to.dataset.id === 'discover' || !document.querySelector('.dash-body .dc-srcs')) return;
    if (live() && ui.q !== null && nothing(live())) clear(live());
  }, true);

  document.addEventListener('click', (e) => {
    if (!live()) return;
    const el = e.target.closest('[data-act^="discover-"]');
    if (!el) {
      const row = e.target.closest('.dc-row');
      if (row && !e.target.closest('a, button, input')) view.post({ type: 'discover:pick', id: row.dataset.id });
      return;
    }
    const act = el.dataset.act;
    const id = el.dataset.id;
    if (act === 'discover-search') return search();
    if (act === 'discover-quick') {
      if (!QUICK.includes(id)) return;
      ui.q = id;
      redraw('[data-act="discover-q"]');
      return search();
    }
    if (act === 'discover-again') return view.post({ type: 'discover:again', source: id });
    if (act === 'discover-pick') return view.post({ type: 'discover:pick', id });
    if (act === 'discover-review') return view.post({ type: 'discover:review', id });
    if (act === 'discover-github') return view.post({ type: 'discover:github', id });
    if (act === 'discover-enable') return view.post({ type: 'discover:enable', id });
    if (act === 'discover-plugins') return view.post({ type: 'discover:plugins', id });
    if (act === 'discover-install') {
      ui.install = id;
      ui.place = 'account';
      const p = view.data.discover.picked;
      // Its files are read before the pop-up's Install button works, so it can say what it holds.
      if (!p || p.id !== id) return view.post({ type: 'discover:pick', id });
      return redraw('[data-act="discover-place"]:checked');
    }
    if (act === 'discover-read') {
      // Only the file's row changes, so the list and the rest of the panel stay as they are.
      const box = el.closest('.dc-file');
      const p = view.data.discover.picked;
      if (!box || !p || !p.skill || p.id !== id) return;
      ui.read = ui.read === id ? '' : id;
      const panel = box.parentElement;
      box.outerHTML = file(p, view);
      const row = panel.querySelector('.dc-read');
      row.focus({ preventScroll: true });
      // Open: start reading at the top. Closed from far down: come back to the row.
      return row.scrollIntoView({ block: ui.read ? 'start' : 'nearest' });
    }
    if (act === 'discover-cancel') return close();
    if (act === 'discover-go') {
      const to = ui.install;
      ui.install = '';
      view.post({ type: 'discover:install', id: to, place: ui.place });
      return redraw();
    }
    if (act === 'discover-note-close') {
      ui.closed = view.data.discover.note ? view.data.discover.note.id : 0;
      return redraw();
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target && e.target.dataset && e.target.dataset.act === 'discover-q') {
      ui.q = e.target.value;
      // An emptied box goes back to the quick searches.
      if (!ui.q && live() && live().q) {
        clear(live());
        redraw('[data-act="discover-q"]');
      }
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!live() || !el || !el.dataset) return;
    if (el.dataset.act === 'discover-source') return view.post({ type: 'discover:source', source: el.dataset.id, on: !!el.checked });
    if (el.dataset.act === 'discover-place') {
      ui.place = el.value;
      return redraw('[data-act="discover-place"]:checked');
    }
  });

  // `load` and `error` don't bubble, so they are caught on the way down. A picture that fails leaves the letter.
  for (const type of ['load', 'error']) {
    document.addEventListener(type, (e) => {
      const el = e.target;
      const owner = el && el.dataset && el.tagName === 'IMG' && Number(el.dataset.owner);
      if (!owner) return;
      pictures.set(owner, type === 'load');
      if (type === 'load') el.classList.add('on');
      else el.remove();
    }, true);
  }

  document.addEventListener('keydown', (e) => {
    if (!live() || !e.target || !e.target.dataset || e.target.dataset.act !== 'discover-q' || e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    search();
  });

  window.SkillsDiscover = { render, mounted };
})();
