// One tooltip for every view. It floats over the page (never adds a scroll bar), opens below its element when
// there is room and above it when there is not, and always stays inside the visible area.
// Sources: an element's data-tip text, or the hidden .tipbox / .tip child of an .info icon or a usage meter.
(function () {
  'use strict';
  const SEL = '[data-tip], .info, .meter';
  const EDGE = 8;
  const DELAY = 300;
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
    if (el.dataset.tip) {
      box.textContent = el.dataset.tip;
      box.classList.remove('wide');
      return true;
    }
    const src = el.querySelector(':scope > .tipbox, :scope > .tip');
    if (!src) return false;
    box.replaceChildren(...[...src.childNodes].map((n) => n.cloneNode(true)));
    box.classList.add('wide');
    return true;
  }

  function place() {
    if (!cur || !cur.isConnected) return hide();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    box.style.maxWidth = `${Math.max(120, Math.min(box.classList.contains('wide') ? 236 : Infinity, vw - 2 * EDGE))}px`;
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
    cur = el;
    box.hidden = false;
    place();
  }

  function hide() {
    clearTimeout(timer);
    cur = null;
    box.hidden = true;
  }

  // Hover waits a moment (like native tooltips) unless a tooltip is already open; keyboard focus shows it at once.
  function hover(el) {
    if (el === cur) return;
    clearTimeout(timer);
    if (!el) return hide();
    if (cur) return show(el);
    timer = setTimeout(() => {
      // The view may have redrawn while waiting: use the element now under the pointer.
      const live = el.isConnected ? el : mouse && target(document.elementFromPoint(mouse.x, mouse.y));
      if (live) show(live);
    }, DELAY);
  }

  const target = (n) => (n && n.closest ? n.closest(SEL) : null);
  document.addEventListener('mouseover', (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    hover(target(e.target));
  });
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) hover(null);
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
  window.addEventListener('scroll', place, { passive: true });
  window.addEventListener('resize', place);

  // The views redraw often: keep the tooltip on whatever now sits under the pointer, or close it.
  new MutationObserver(() => {
    if (!cur || cur.isConnected) return cur && place();
    const under = mouse && target(document.elementFromPoint(mouse.x, mouse.y));
    if (under) show(under);
    else hide();
  }).observe(document.body, { childList: true, subtree: true });
})();
