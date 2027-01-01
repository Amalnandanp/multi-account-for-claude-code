// Every question the dashboard asks before it does something ("Uninstall…?", "Delete…?") is one pop-up over the page. A
// section draws <dialog class="sk-dialog sk-confirm" data-own="ask" data-key="…"> with an <h2>, its text and its buttons,
// the one that changes nothing marked `data-cancel`, for as long as it asks. This opens it as a modal, turns Escape and
// a click beside it into that button, and puts the keyboard back where it was once it is gone.
(function () {
  'use strict';
  const ASK = 'dialog.sk-confirm';
  /** The pop-up on the page now, its key, and the button in it that last had the keyboard. */
  let shown = null;
  let key = '';
  let inside = '';
  /** The control that had the keyboard before it opened. */
  let from = '';

  const selectorOf = (el) => {
    const c = el && el.closest && el.closest('[data-act]');
    return c ? `[data-act="${CSS.escape(c.dataset.act)}"]${c.dataset.id ? `[data-id="${CSS.escape(c.dataset.id)}"]` : ''}${c.dataset.do ? `[data-do="${CSS.escape(c.dataset.do)}"]` : ''}` : '';
  };
  const focus = (el) => el && el.focus({ preventScroll: true });
  function cancel() {
    const b = shown && shown.isConnected && shown.querySelector('[data-cancel]');
    if (b) b.click();
  }

  function check() {
    const el = document.querySelector(ASK);
    if (!el) {
      if (!shown) return;
      shown = null;
      key = inside = '';
      // The page was drawn without the pop-up: the keyboard goes back, unless the section has put it somewhere.
      if ((!document.activeElement || document.activeElement === document.body) && from) focus(document.querySelector(from));
      return;
    }
    if (el.open && el.matches(':modal')) {
      shown = el;
      return;
    }
    // Drawn again while it was open: the same button keeps the keyboard. A new question starts at Cancel, a form at its `data-first`.
    const again = el.dataset.key === key && inside;
    shown = el;
    key = el.dataset.key || '';
    el.removeAttribute('open');
    el.showModal();
    focus((again && el.querySelector(again)) || el.querySelector('[data-first]') || el.querySelector('[data-cancel]'));
  }

  document.addEventListener('focusin', (e) => {
    const sel = selectorOf(e.target);
    if (e.target.closest && e.target.closest(ASK)) inside = sel;
    else if (sel && !document.querySelector(ASK)) from = sel;
  });
  const used = (e) => {
    const sel = !document.querySelector(ASK) && selectorOf(e.target);
    if (sel) from = sel;
  };
  document.addEventListener('click', used, true);
  document.addEventListener('change', used, true);
  // Before the sections' own keys: Escape answers the question and nothing else.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !shown || !shown.isConnected) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cancel();
  }, true);
  document.addEventListener('cancel', (e) => {
    if (e.target !== shown) return;
    e.preventDefault();
    cancel();
  }, true);
  // A click on the dimmed page lands on the dialog itself.
  document.addEventListener('mousedown', (e) => {
    if (!shown || e.target !== shown) return;
    const b = shown.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) cancel();
  });
  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });
})();
