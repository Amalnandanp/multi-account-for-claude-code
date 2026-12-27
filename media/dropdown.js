// One menu design for every drop-down in the dashboard: a <select> keeps its value, label and `change` event, but opens
// our own .menu (as the account picker does) instead of the system's list. An option's data-tip becomes its tooltip, and its
// data-note a second line that says what the choice does.
(function () {
  'use strict';
  const EDGE = 8;
  /** The open menu and its select. */
  let menu = null;
  let owner = null;

  const items = () => (menu ? [...menu.querySelectorAll('button:not(:disabled)')] : []);

  function close(refocus) {
    if (!menu) return;
    const sel = owner;
    menu.remove();
    menu = owner = null;
    if (refocus && sel.isConnected) sel.focus();
  }

  function pick(value) {
    const sel = owner;
    close(true);
    if (!sel.isConnected || sel.value === value) return;
    sel.value = value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function place() {
    const r = owner.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    menu.style.minWidth = `${Math.round(r.width)}px`;
    const below = vh - EDGE - r.bottom - 4;
    const above = r.top - 4 - EDGE;
    const up = menu.offsetHeight > below && above > below;
    menu.style.maxHeight = `${Math.max(80, up ? above : below)}px`;
    menu.style.top = `${Math.round(up ? r.top - 4 - menu.offsetHeight : r.bottom + 4)}px`;
    menu.style.left = `${Math.round(Math.max(EDGE, Math.min(r.left, vw - EDGE - menu.offsetWidth)))}px`;
  }

  function open(sel, byKey) {
    close(false);
    owner = sel;
    menu = document.createElement('div');
    menu.className = 'menu dd-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', sel.getAttribute('aria-label') || '');
    menu.tabIndex = -1;
    for (const o of sel.options) {
      if (!o.value) continue; // "Set state…": what the closed control says, not a choice
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(o.selected));
      b.dataset.value = o.value;
      b.disabled = o.disabled;
      if (o.dataset.tip) {
        b.dataset.tip = o.dataset.tip;
        b.dataset.tipWide = '';
      }
      b.textContent = o.textContent;
      if (o.dataset.note) {
        const n = document.createElement('span');
        n.className = 'dd-note';
        n.textContent = o.dataset.note;
        b.appendChild(n);
      }
      menu.appendChild(b);
    }
    document.body.appendChild(menu);
    place();
    const current = menu.querySelector('[aria-selected="true"]');
    if (current && current.offsetTop + current.offsetHeight > menu.clientHeight) menu.scrollTop = current.offsetTop - 4; // a long list opens at the choice
    // With the mouse nothing looks pointed at yet; with the keyboard the current choice has the focus.
    (byKey ? menu.querySelector('[aria-selected="true"]') || items()[0] || menu : menu).focus({ preventScroll: true });
  }

  const selectOf = (e) => (e.target && e.target.closest ? e.target.closest('select') : null);

  document.addEventListener(
    'mousedown',
    (e) => {
      const sel = selectOf(e);
      if (sel) {
        e.preventDefault(); // no system list
        if (sel.disabled || e.button) return;
        if (owner === sel) close(true);
        else open(sel, false);
      } else if (menu && !menu.contains(e.target)) close(false);
    },
    true
  );

  document.addEventListener(
    'click',
    (e) => {
      if (!menu || !menu.contains(e.target)) return;
      e.stopPropagation();
      const b = e.target.closest('button');
      if (b) pick(b.dataset.value);
    },
    true
  );

  /** Moves to an item by its place, round the ends. */
  function go(i) {
    const list = items();
    if (list.length) list[(i + list.length) % list.length].focus();
  }
  /** The next item starting with this letter. */
  function jump(letter) {
    const list = items();
    const at = list.indexOf(document.activeElement);
    const after = [...list.slice(at + 1), ...list.slice(0, at + 1)];
    const hit = after.find((b) => b.textContent.trim().toLowerCase().startsWith(letter.toLowerCase()));
    if (hit) hit.focus();
  }

  document.addEventListener(
    'keydown',
    (e) => {
      const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
      const letter = plain && e.key.length === 1 && e.key !== ' ';
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (menu) {
        const list = items();
        let at = list.indexOf(document.activeElement);
        const current = list.findIndex((b) => b.getAttribute('aria-selected') === 'true');
        if (e.key === 'Escape') close(true);
        else if (e.key === 'Tab') return close(true);
        else if (e.key === 'ArrowDown') go(at < 0 ? current + 1 : at + 1);
        else if (e.key === 'ArrowUp') go(at < 0 ? (current < 0 ? -1 : current - 1) : at - 1);
        else if (e.key === 'Home') go(0);
        else if (e.key === 'End') go(-1);
        else if (e.key === 'Enter' || e.key === ' ') {
          if (at >= 0) pick(list[at].dataset.value);
        } else if (letter) jump(e.key);
        else return;
        return stop();
      }
      const sel = selectOf(e);
      if (!sel || sel.disabled) return;
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key) || letter) {
        stop();
        open(sel, true);
        if (letter) jump(e.key);
      } else if (['Home', 'End', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) stop(); // never change a setting unseen
    },
    true
  );

  // The menu floats over the page: anything that moves or redraws the page under it closes it.
  document.addEventListener('scroll', (e) => menu && !menu.contains(e.target) && close(false), true);
  window.addEventListener('resize', () => close(false));
  window.addEventListener('blur', () => close(false));
  new MutationObserver(() => owner && !owner.isConnected && close(false)).observe(document.getElementById('app'), { childList: true, subtree: true });
})();
