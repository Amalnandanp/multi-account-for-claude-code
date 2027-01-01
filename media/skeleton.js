// What the dashboard shows while a page is read: grey shapes in the form of that page, instead of a spinner.
// window.Skeleton.html(shape, text, slow) -> HTML. shape: 'list' (tabs, chips and rows), 'rows' (rows only, under tabs that are
// there already) or 'cards'. text is for screen readers; slow is a line that appears when it takes longer than a moment.
(function () {
  'use strict';
  /** A page that is ready within this time shows no shapes at all (also the delay of .dash-load in media/dashboard.css). */
  const WAIT_MS = 150;
  // The first page (src/dashboard.js) starts with shapes of its own.
  let since = Date.now() - performance.now();
  const many = (n, html) => html.repeat(n);
  function html(shape, text, slow = '') {
    const shown = document.querySelector('.dash-load');
    if (!shown) since = Date.now();
    // Shapes that were on screen stay, so drawing the page again while it loads doesn't make them blink.
    const now = shown && Date.now() - since > WAIT_MS ? ' now' : '';
    const rows = `<div class="ld-rows">${many(6, '<div><i></i><i></i></div>')}</div>`;
    const body = shape === 'cards' ? `<div class="ld-cards">${many(3, '<div><i></i><i></i><i></i></div>')}</div>` : shape === 'rows' ? rows : `<div class="ld-tabs">${many(3, '<i></i>')}</div><div class="ld-chips">${many(3, '<i></i>')}</div>${rows}`;
    return `<div class="dash-load${now}" aria-busy="true"><p class="sr">${text}</p><div class="ld" aria-hidden="true">${body}</div>${slow ? `<p class="ld-slow">${slow}</p>` : ''}</div>`;
  }
  window.Skeleton = { html };
})();
