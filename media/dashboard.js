// Dashboard tab: the left menu, the header with the account picker and refresh, and the open section.
// A section draws itself through window.DashboardSections[id] = { title, render(view), actions?(view), mounted?(bodyElement) } where
// view is { data, loading, error, account, post, esc, icon, sync, nudge }; without one, the section shows a short placeholder.
// render() returns HTML (it is drawn when loading starts only if the view has showsLoading or nothing to show yet); mounted() runs after each draw. Elements marked data-scroll="<name>" keep their scroll
// position across redraws.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  if (window.Look) window.Look.report((m) => vscode.postMessage(m));
  const app = document.getElementById('app');
  const ICONS = window.ICONS || {};
  window.DashboardSections = window.DashboardSections || {};
  let state = null;
  /** The open section's last answer: { id, accountId, data, loading, error }. */
  let section = null;
  let menuOpen = false;
  /** Refresh: '' | 'busy' | 'done' | 'error'. A read can take a moment or none, so it spins at least SPIN_MS. */
  let refreshing = '';
  let refreshAt = 0;
  let refreshTimer = null;
  const SPIN_MS = 600;
  const DONE_MS = 2500;
  /** A sync may take two tries of 45 seconds. */
  const LONG_MS = 100000;

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, size = 'sm') =>
    `<span class="i ${size}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;
  const post = (m) => vscode.postMessage(m);

  /** The bottom of the left menu, on every page: the few links people come back to, and the version. */
  function help() {
    const h = state.help;
    if (!h) return '';
    // › stays in the editor, ↗ opens the browser.
    const link = (what, iconName, label, outside, extra = '') =>
      `<button type="button" class="help-link" data-act="help" data-id="${what}"${outside ? ' aria-describedby="nav-outside"' : ''}>${icon(iconName)}<span class="help-text">${label}</span>${extra}${icon(outside ? 'open-external' : 'chevron-right', 'xs')}</button>`;
    const fresh = h.updated && h.updated.fresh ? `<span class="badge-updated fresh" data-tip="${esc(h.updated.text)}">New</span>` : '';
    return `
        <section class="nav-help" aria-label="Help">
          <span id="nav-outside" class="sr">Opens in your browser</span>
          ${link('readme', 'book', 'How switching works', false)}
          ${link('changelog', 'sparkle', "What's new", false, fresh)}
          ${link('issue', 'alert', 'Report a problem', true)}
          ${link('rate', 'star-outline', 'Rate the extension', true)}
          ${link('github', 'github', 'View on GitHub', true)}
          <button type="button" class="btn ghost coffee" data-act="help" data-id="coffee" aria-describedby="nav-outside">${icon('coffee')}Buy me a coffee${icon('open-external', 'xs')}</button>
          ${h.version ? `<span class="version">Version ${esc(h.version)}</span>` : ''}
        </section>`;
  }

  function nav() {
    const items = (foot) => state.sections
      .filter((s) => !!s.foot === foot)
      .map((s) => {
        const cur = s.id === state.section;
        return `<li><button type="button" class="nav-item${cur ? ' on' : ''}" data-act="nav" data-id="${esc(s.id)}" aria-label="${esc(s.label)}"${cur ? ' aria-current="page"' : ''}>
          ${icon(s.icon)}<span class="nav-label">${esc(s.label)}</span></button></li>`;
      })
      .join('');
    return `
      <nav class="dash-nav" aria-label="Dashboard" data-scroll="dash-nav">
        <div class="brand"><span class="logo" aria-hidden="true">${icon('accounts')}</span><span class="brand-name">Account Hub</span></div>
        <ul>${items(false)}</ul>
        <ul class="nav-foot">${items(true)}</ul>
        ${help()}
      </nav>`;
  }

  function picker() {
    const list = state.accounts;
    const a = list.find((x) => x.id === state.accountId);
    // One account: nothing to pick, and everything here is its own.
    if (!a || list.length < 2) return '';
    // Which account is shown, not which one Claude Code uses: no Active pill here, the shown one is shaded in the menu.
    const row = (x) =>
      `<span class="av" aria-hidden="true">${esc(x.initials)}</span><span class="nm">${esc(x.label)}</span>`;
    const items = list
      .map((x) => `<button type="button" role="menuitemradio" aria-checked="${x.id === a.id}" data-act="pick" data-id="${esc(x.id)}">${row(x)}</button>`)
      .join('');
    return `
      <div class="dash-picker">
        <button type="button" class="dash-pick" data-act="menu" aria-haspopup="menu" aria-expanded="${menuOpen}"
          aria-label="Account: ${esc(a.label)}">
          ${row(a)}<span class="chev">${icon('chevron-right', 'xs')}</span>
        </button>
        ${menuOpen ? `<div class="menu dash-menu" role="menu" aria-label="Show account" data-menu>${items}</div>` : ''}
      </div>`;
  }

  function placeholder(s) {
    return `
      <div class="dash-empty">
        <span class="dash-empty-icon" aria-hidden="true">${icon(s.icon, '')}</span>
        <p>${esc(s.label)} for this account will show here.</p>
      </div>`;
  }

  // ---------- changing only what differs ----------
  const KEYS = ['data-key', 'data-act', 'data-scroll', 'data-id'];
  const same = (a, b) => a.nodeName === b.nodeName && (a.nodeType !== 1 || (a.classList[0] === b.classList[0] && KEYS.every((k) => a.getAttribute(k) === b.getAttribute(k))));
  function syncNode(a, b) {
    if (a.isEqualNode(b)) return;
    if (a.nodeType !== 1) {
      a.nodeValue = b.nodeValue;
      return;
    }
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(name === 'open' && a.nodeName === 'DIALOG')) a.removeAttribute(name); // an open pop-up stays open
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    const value = b.value; // before its options move
    syncChildren(a, b);
    if (a.nodeName === 'SELECT' && a.value !== value) a.value = value;
  }
  function syncChildren(a, b) {
    let cur = a.firstChild;
    for (const n of [...b.childNodes]) {
      let m = cur;
      while (m && !same(m, n)) m = m.nextSibling;
      if (!m) {
        a.insertBefore(n, cur);
        continue;
      }
      // What stands before the match is gone from the new page.
      while (cur !== m) {
        const gone = cur;
        cur = cur.nextSibling;
        gone.remove();
      }
      cur = m.nextSibling;
      syncNode(m, n);
    }
    while (cur) {
      const gone = cur;
      cur = cur.nextSibling;
      gone.remove();
    }
  }
  /**
   * Makes `el` hold `html`, touching only the elements that differ: pictures don't load again, the scroll position and
   * keyboard focus stay, and a click never lands on a button that is being replaced.
   */
  /** Puts the cursor in a search box and lights it up: a Discover button used while its tab is already open. */
  function nudge(sel) {
    const box = document.querySelector(sel);
    if (!box) return;
    box.focus();
    box.scrollIntoView({ block: 'nearest' });
    box.classList.remove('sk-nudge');
    void box.offsetWidth; // starts the animation again on a second click
    box.classList.add('sk-nudge');
  }

  function sync(el, html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    syncChildren(el, document.importNode(t.content, true));
    // A text box shows what was typed, not its attribute, so clearing or filling it is done here.
    el.querySelectorAll('input[type="search"]').forEach((i) => {
      const v = i.getAttribute('value') || '';
      if (i.value !== v) i.value = v;
    });
  }
  /** `<section>\n<account>` on the page now. */
  let drawn = '';

  /** What a section draws from: its data for the shown account, and whether that is still loading. */
  function viewOf(s) {
    const account = state.accounts.find((x) => x.id === state.accountId) || null;
    const mine = section && section.id === s.id && section.accountId === state.accountId ? section : null;
    return { data: mine ? mine.data : null, loading: !mine || !!mine.loading, error: mine ? mine.error : '', account, post, esc, icon, sync, nudge };
  }

  function body(s, v) {
    const view = window.DashboardSections[s.id];
    if (!v.account && !s.foot) return `<div class="dash-empty"><p>Add an account in the side panel to get started.</p></div>`;
    if (!view || typeof view.render !== 'function') return placeholder(s);
    return view.render(v);
  }

  function render() {
    if (!state) return;
    const s = state.sections.find((x) => x.id === state.section) || state.sections[0];
    const view = window.DashboardSections[s.id];
    const title = (view && view.title) || s.label;
    const v = viewOf(s);
    // A section's own buttons come first on the title line, then refresh and the account.
    const actions = view && typeof view.actions === 'function' ? view.actions(v) : '';
    const html = `
      <div class="dash">
        ${nav()}
        <main class="dash-main" aria-labelledby="dash-title">
          <header class="dash-head">
            <h1 id="dash-title">${esc(title)}</h1>
            ${view && view.note ? `<span class="dash-note">${esc(view.note)}</span>` : ''}
            <span class="dash-spacer"></span>
            <span class="dash-refreshed${refreshing === 'error' ? ' bad' : ''}" role="status">${(refreshing === 'busy' && v.data && esc(v.data.refreshing)) || REFRESH_TEXT[refreshing] || ''}</span>
            ${actions}
            ${view && view.noRefresh ? '' : `<button type="button" class="icon-btn${refreshing === 'done' ? ' done' : ''}" data-act="refresh" data-tip="${esc((v.data && view && view.refreshTip && view.refreshTip(v.data)) || 'Refresh')}" data-tip-wide aria-label="Refresh"${refreshing === 'busy' ? ' aria-busy="true"' : ''}>${icon(refreshing === 'done' ? 'check' : 'refresh', refreshing === 'busy' ? 'sm spin' : 'sm')}</button>`}
            ${s.foot ? '' : picker()}
          </header>
          <div class="dash-body" aria-live="polite">${body(s, v)}</div>
        </main>
      </div>`;
    // A section with `keeps` changes only what differs while it stays open; the others are drawn again.
    const now = `${s.id}\n${state.accountId}`;
    if (view && view.keeps && drawn === now) sync(app, html);
    else app.innerHTML = html;
    drawn = now;
    // Remember the open section for the tab VS Code restores after a reload.
    vscode.setState({ section: state.section });
    // A section that wires up its own controls does it here, after every draw.
    if (view && typeof view.mounted === 'function') view.mounted(app.querySelector('.dash-body'));
  }

  /**
   * Keeps keyboard focus (and the caret in a text box) on the same control when the page redraws, and the scroll
   * position of every element marked `data-scroll="<name>"`.
   */
  function redraw() {
    const f = document.activeElement;
    const d = f && f.dataset ? f.dataset : {};
    const sel = d.act ? `[data-act="${d.act}"]${d.id ? `[data-id="${CSS.escape(d.id)}"]` : ''}` : '';
    const caret = f && typeof f.selectionStart === 'number' ? [f.selectionStart, f.selectionEnd] : null;
    const scrolls = [...app.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollTop]);
    render();
    for (const [name, top] of scrolls) {
      const el = app.querySelector(`[data-scroll="${CSS.escape(name)}"]`);
      if (el) el.scrollTop = top;
    }
    if (sel) {
      const again = app.querySelector(sel);
      if (again) {
        again.focus({ preventScroll: true });
        if (caret && typeof again.setSelectionRange === 'function') {
          try {
            again.setSelectionRange(caret[0], caret[1]);
          } catch {}
        }
      }
    }
  }

  const REFRESH_TEXT = { busy: 'Refreshing…', done: 'Updated just now', error: "Couldn't refresh" };
  function setRefresh(to, then, ms) {
    clearTimeout(refreshTimer);
    refreshing = to;
    refreshTimer = then === undefined ? null : setTimeout(() => {
      setRefresh(then, then ? '' : undefined, DONE_MS);
      redraw();
    }, ms);
  }
  /** The section answered: say so once the button has spun long enough to be seen. */
  function refreshed(error) {
    if (refreshing === 'busy') setRefresh('busy', error ? 'error' : 'done', Math.max(0, SPIN_MS - (Date.now() - refreshAt)));
  }

  /** The list is in, but the section is still busy (`data.refreshing` says with what): keep spinning until its next answer. */
  function stillBusy() {
    if (refreshing !== 'busy') refreshAt = Date.now();
    setRefresh('busy', 'error', LONG_MS);
  }

  function closeMenu(focusPicker) {
    menuOpen = false;
    render();
    if (focusPicker) {
      const b = app.querySelector('.dash-pick');
      if (b) b.focus();
    }
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !app.querySelector('.dash').contains(el)) {
      if (menuOpen && !e.target.closest('[data-menu]')) closeMenu(false);
      return;
    }
    const act = el.dataset.act;
    if (act === 'menu') {
      menuOpen = !menuOpen;
      render();
      if (menuOpen) {
        const first = app.querySelector('[data-menu] [aria-checked="true"]') || app.querySelector('[data-menu] button');
        if (first) first.focus();
      }
      return;
    }
    if (act === 'pick') {
      menuOpen = false;
      state.accountId = el.dataset.id;
      section = null;
      setRefresh('');
      render();
      const b = app.querySelector('.dash-pick');
      if (b) b.focus();
      return post({ type: 'pick', id: el.dataset.id });
    }
    if (act === 'nav') {
      if (el.getAttribute('aria-disabled') === 'true') return;
      setRefresh('');
      return post({ type: 'nav', id: el.dataset.id });
    }
    if (act === 'help') return post({ type: 'help', what: el.dataset.id });
    if (act === 'refresh') {
      if (refreshing === 'busy') return;
      refreshAt = Date.now();
      // If nothing answers, stop spinning and say so.
      setRefresh('busy', 'error', 30000);
      redraw();
      return post({ type: 'refresh' });
    }
  });

  // Arrow keys, Home and End move between the tabs of a section.
  document.addEventListener('keydown', (e) => {
    const tab = e.target && e.target.closest && e.target.closest('[role="tab"]');
    if (!tab || e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const all = [...tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')];
    const i = all.indexOf(tab);
    const next = all[e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length];
    e.preventDefault();
    const { act, id } = next.dataset;
    next.click();
    // The click may have drawn the tabs again.
    const now = [...app.querySelectorAll('[role="tab"]')].find((x) => x.dataset.act === act && x.dataset.id === id);
    if (now) now.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (!menuOpen) return;
    if (e.key === 'Escape') return closeMenu(true);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = [...app.querySelectorAll('[data-menu] button')];
      const i = items.indexOf(document.activeElement);
      const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) next.focus();
      e.preventDefault();
    }
  });
  window.addEventListener('blur', () => menuOpen && closeMenu(false));

  window.addEventListener('message', ({ data: m }) => {
    if (!m) return;
    if (m.type === 'state') {
      if (state && state.accountId !== m.accountId) section = null;
      state = m;
      redraw();
    } else if (m.type === 'section') {
      // While a section reloads, keep showing what it had, so a refresh after a change doesn't flash a spinner.
      const kept = m.loading && !m.data && section && section.id === m.id && section.accountId === m.accountId && !!section.data;
      if (kept) m = { ...m, data: section.data };
      section = m;
      // Drawing the same page again would throw away the button under a click.
      const v = window.DashboardSections[m.id];
      if (kept && v && !v.showsLoading) return;
      if (!m.loading) m.data && m.data.refreshing ? stillBusy() : refreshed(m.error);
      if (state && m.id === state.section) redraw();
    }
  });

  // ---------- confirmations go away by themselves ----------
  // Every section's message ("Everyday coding is on…") closes after 10 seconds, a long one a little later, as if its ×
  // was clicked. It waits while the mouse or the keyboard is on it, and while the mouse moves, so nothing shifts under a
  // click. Warnings and errors stay until they are closed.
  const NOTE_MS = 10000;
  let noteShown = '';
  let noteTimer = null;
  let movedAt = 0;
  const okNote = () => app.querySelector('.sk-note-bar .sk-change-ok');
  function noteCheck() {
    const n = okNote();
    if (!n) return;
    if (n.matches(':hover') || n.contains(document.activeElement) || Date.now() - movedAt < 800) {
      noteTimer = setTimeout(noteCheck, 1000);
      return;
    }
    const close = n.querySelector('[data-act$="note-close"]');
    if (close) close.click();
  }
  function noteWatch() {
    const n = okNote();
    const undo = n && n.querySelector('[data-id]');
    const now = n ? `${n.textContent.trim()}\n${undo ? undo.dataset.id : ''}` : '';
    if (now === noteShown) return;
    noteShown = now;
    clearTimeout(noteTimer);
    noteTimer = n ? setTimeout(noteCheck, Math.min(20000, Math.max(NOTE_MS, now.length * 80))) : null;
  }
  document.addEventListener('pointermove', () => (movedAt = Date.now()), { passive: true });
  if (window.MutationObserver) new window.MutationObserver(noteWatch).observe(app, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-id'] });

  // Section scripts load after this one, so say ready once they have all run.
  document.addEventListener('DOMContentLoaded', () => post({ type: 'ready' }));
})();
