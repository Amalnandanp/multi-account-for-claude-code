// One tooltip for every view. It floats over the page (never adds a scroll bar), opens below its element when
// there is room and above it when there is not, and always stays inside the visible area.
// Sources: an element's data-tip text (data-tip-wide lets it wrap), the hidden .tipbox of an .info icon, or data-tip-trunc: the element's full
// text (or the attribute's value), shown only while the text is cut off.
(function () {
  'use strict';
  const SEL = '[data-tip], [data-tip-trunc], .info';
  const EDGE = 8;
  const DELAY = 600;
  const box = document.createElement('div');
  box.className = 'float-tip';
  box.setAttribute('role', 'tooltip');
  box.id = 'float-tip';
  box.hidden = true;
  document.body.appendChild(box);

  let cur = null;
  let timer = 0;
  let mouse = null;
  let byFocus = false;

  function fill(el) {
    if (el.hasAttribute('data-tip-trunc')) {
      if (el.scrollWidth <= el.clientWidth + 1) return false;
      box.textContent = el.getAttribute('data-tip-trunc') || el.textContent.trim();
      box.classList.remove('wide', 'lines');
      return true;
    }
    if (el.dataset.tip) {
      box.textContent = el.dataset.tip;
      // data-tip-wide: a sentence that may wrap, styled like the ⓘ tooltips.
      box.classList.toggle('wide', el.hasAttribute('data-tip-wide'));
      // A line break in the text: a title line, then the numbers.
      box.classList.toggle('lines', el.dataset.tip.includes('\n'));
      return true;
    }
    const src = el.querySelector(':scope > .tipbox');
    if (!src) return false;
    box.replaceChildren(...[...src.childNodes].map((n) => n.cloneNode(true)));
    box.classList.add('wide');
    box.classList.remove('lines');
    return true;
  }

  function place() {
    if (!cur || !cur.isConnected) return hide();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    box.style.maxWidth = `${Math.max(120, Math.min(box.classList.contains('wide') ? 236 : box.classList.contains('lines') ? 280 : Infinity, vw - 2 * EDGE))}px`;
    const r = cur.getBoundingClientRect();
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const gap = box.classList.contains('wide') ? 6 : 4;
    let top = r.bottom + gap;
    if (top + h > vh - EDGE) top = r.top - gap - h >= EDGE ? r.top - gap - h : Math.max(EDGE, vh - EDGE - h);
    const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - w / 2, vw - EDGE - w));
    box.style.top = `${Math.round(top)}px`;
    box.style.left = `${Math.round(left)}px`;
  }

  function show(el, focus = false) {
    clearTimeout(timer);
    byFocus = focus;
    if (el.getAttribute('aria-expanded') === 'true' || !fill(el)) return hide();
    const was = cur;
    cur = el;
    box.hidden = false;
    place();
    // Accounts, Usage and Settings are separate pages: tell the others to close theirs, so only one shows.
    if (!was) window.dispatchEvent(new CustomEvent('tip-shown'));
  }

  function hide() {
    clearTimeout(timer);
    cur = null;
    box.hidden = true;
  }

  // Info icons open at once. Other tooltips wait a moment, so they don't pop up while the pointer passes by,
  // unless a tooltip is already open. Keyboard focus shows it at once.
  function hover(el) {
    if (el === cur) return;
    clearTimeout(timer);
    if (!el) return hide();
    if (cur || el.classList.contains('info')) return show(el);
    timer = setTimeout(() => {
      // Show only what is under the pointer now: the view may have redrawn, or the pointer may have left it.
      const live = mouse && target(document.elementFromPoint(mouse.x, mouse.y));
      if (live && (live === el || !el.isConnected)) show(live);
    }, DELAY);
  }

  const target = (n) => (n && n.closest ? n.closest(SEL) : null);
  document.addEventListener('mouseover', (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    hover(target(e.target));
  });
  document.addEventListener('mousemove', (e) => {
    mouse = { x: e.clientX, y: e.clientY };
  }, { passive: true });
  // The pointer left this view (into another section, the editor or a sash): close and forget it.
  const away = () => {
    mouse = null;
    if (!byFocus) hide();
  };
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) away();
  });
  document.documentElement.addEventListener('mouseleave', away);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => document.hidden && hide());
  // Another view opened a tooltip.
  window.addEventListener('message', ({ data }) => {
    if (data && data.type === 'hideTip') hide();
  });
  document.addEventListener('mousedown', hide);
  document.addEventListener('focusin', (e) => {
    const el = target(e.target);
    if (el && e.target.matches(':focus-visible')) show(el, true);
  });
  document.addEventListener('focusout', () => {
    if (byFocus) hide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  window.addEventListener('scroll', place, { passive: true, capture: true }); // also a list that scrolls by itself
  window.addEventListener('resize', place);

  // The views redraw often: keep the tooltip on whatever now sits under the pointer, or close it.
  new MutationObserver(() => {
    if (!cur || cur.isConnected) return cur && place();
    const under = mouse && target(document.elementFromPoint(mouse.x, mouse.y));
    if (under) show(under);
    else hide();
  }).observe(document.body, { childList: true, subtree: true });
})();
