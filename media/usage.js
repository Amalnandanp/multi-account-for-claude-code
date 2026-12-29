// Usage view: a chart of one account's use over time. Row 1: the account picker (only with two or more signed-in
// accounts) and the Day | Week | Models pill. Row 2: the period with ‹ ›. Then the chart (Week splits each day into its
// 5-hour sessions) with its key, one card with the total and the prediction (the shares in Models) that opens the
// dashboard's Usage page, which has the rest, and when the numbers were last updated.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  if (window.Look) window.Look.report((m) => vscode.postMessage(m));
  // Only one tooltip in the whole sidebar: the extension tells the other views to close theirs.
  window.addEventListener('tip-shown', () => vscode.postMessage({ type: 'tipShown' }));
  const app = document.getElementById('app');
  document.body.classList.add('usage-view');
  const ICONS = window.ICONS || {};
  let state = { account: null };
  let menuOpen = false;

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, cls = '') =>
    `<span class="i ${cls}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;
  const chevron = (dir) => {
    const d = { left: 'M9.5 4L5.5 8L9.5 12', right: 'M6.5 4L10.5 8L6.5 12', down: 'M4.5 6.5L8 10L11.5 6.5' }[dir];
    return `<svg class="chev" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  };
  const initial = (label) => ((String(label).match(/[\p{L}\p{N}]/u) || ['?'])[0] || '?').toUpperCase();

  // ---------- numbers and dates ----------

  const MIN = 60000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  /** 0.4 → "<1%", 1.63 → "1.6%", 18.2 → "18%". */
  function pct(v) {
    if (v == null) return '';
    if (v > 0 && v < 1) return '<1%';
    if (v < 10) return `${Math.round(v * 10) / 10}%`;
    return `${Math.round(v)}%`;
  }
  /** A share of the week with its sign: "+6.4%", or "under 1%" for tiny amounts. */
  const plus = (v) => (v > 0 && v < 1 ? 'under 1%' : `+${pct(v)}`);
  /** How much of a limit is used, as Claude shows it: rounded up. */
  const whole = (v) => `${Math.ceil((Number(v) || 0) - 1e-6)}%`;
  const weekday = (t) => new Date(t).toLocaleDateString([], { weekday: 'short' });
  const date = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const shortDate = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
  // Every time in the extension is am/pm ("5:29 pm"), whatever the system's clock setting.
  const clock = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };
  // Hours on the Day chart, its tooltips and the forecast: always am/pm ("3 pm", "3–4 pm", "11 am–12 pm").
  const hour = (t) => {
    const h = new Date(t).getHours();
    return `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
  };
  const hourRange = (t) => {
    const a = hour(t);
    const b = hour(t + HOUR);
    return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
  };
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

  function ago(ms) {
    const d = Date.now() - ms;
    if (d < MIN) return 'just now';
    if (d < HOUR) return `${Math.round(d / MIN)} min ago`;
    if (d < DAY) return `${Math.round(d / HOUR)} hr ago`;
    const days = Math.round(d / DAY);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  }
  /** The top of the scale: a round number a little above the tallest bar. */
  function scale(max) {
    const steps = [2, 4, 10, 20, 30, 40, 50, 60, 80, 100];
    return steps.find((s) => s >= max * 1.1) || Math.ceil(max / 10) * 10;
  }

  // ---------- chart ----------

  /**
   * cols: [{ h: 0..1 or null, cls, tip, parts?: [{ h: 0..1, cls, tip }] }]; x: [{ text, short, pos?, now? }].
   * Heights and positions are set through the CSSOM after rendering (the CSP blocks inline styles).
   */
  function chart({ cols, top, x, bands = [], kind }) {
    const ticks = [0, top / 2, top].map((v, i) => ({ pos: i / 2, text: `${Math.round(v * 10) / 10}%` }));
    const col = (c) => {
      const inner = c.parts
        ? `<div class="bar stack ${c.cls || ''}" data-h="${c.h}">${c.parts
            .map((p) => `<i class="part ${p.cls}" data-h="${p.h}" data-tip="${esc(p.tip)}"></i>`)
            .join('')}</div>`
        : `<div class="bar ${c.cls}" ${c.h != null ? `data-h="${c.h}"` : ''}></div>`;
      return `<div class="col" ${c.tip ? `data-tip="${esc(c.tip)}" tabindex="0" aria-label="${esc(c.tip.replace(/\n/g, ' · '))}"` : ''}>${inner}</div>`;
    };
    const xs = x
      .map((l) => `<span class="${l.now ? 'now' : ''}" ${l.pos != null ? `data-l="${l.pos}"` : ''}><span class="long">${esc(l.text)}</span><span class="short">${esc(l.short || l.text)}</span></span>`)
      .join('');
    return `
      <div class="chart ${kind}">
        <div class="yaxis" aria-hidden="true">${ticks.map((t) => `<span data-b="${t.pos}">${esc(t.text)}</span>`).join('')}</div>
        <div class="plot">
          ${ticks.map((t) => `<i class="gridline" data-b="${t.pos}"></i>`).join('')}
          ${bands.map((b) => `<i class="band" data-l="${b.l}" data-w="${b.w}"></i>`).join('')}
          <div class="cols">${cols.map(col).join('')}</div>
        </div>
        <div class="xaxis ${x.some((l) => l.pos != null) ? 'placed' : ''}" aria-hidden="true">${xs}</div>
      </div>`;
  }

  /** Under the chart: what each look of its blocks means, only for those in the chart. items: [look, text, tooltip]. */
  function chartKey(items) {
    const mark = (look) => (look === 'sess' ? [1, 2, 3, 4].map((n) => `<i class="part lv${n}"></i>`).join('') : `<i class="${look}"></i>`);
    const list = items.filter(Boolean).map(([look, text, tip]) => `<li data-tip="${esc(tip)}"><span class="mark ${look === 'sess' ? 'wide' : ''}" aria-hidden="true">${mark(look)}</span>${esc(text)}</li>`);
    return list.length ? `<ul class="chart-key" aria-label="What the chart shows">${list.join('')}</ul>` : '';
  }

  const both = (long, short) => `<span class="long">${esc(long)}</span><span class="short">${esc(short == null ? long : short)}</span>`;
  const totalLine = (value, text) => `<span class="total"><b>${esc(value)}</b><span>${esc(text)}</span></span>`;
  /** A line in the card; `full` is the whole sentence, as its tooltip. */
  const line = (text, full, cls = '') => `<span class="note ${cls}"${full ? ` data-tip="${esc(full)}" data-tip-wide` : ''}>${esc(text)}</span>`;
  /** The card under the chart: the figures, and a click opens the dashboard's Usage page (tokens, projects and the rest). */
  const card = (parts) => `
        <button type="button" class="dash-card" data-act="details">
          <span class="dash-card-text">${parts.filter(Boolean).join('')}</span>
          <span class="dash-card-go"><span class="sr">Open the Usage dashboard</span><span class="long" aria-hidden="true">Dashboard</span>${chevron('right')}</span>
        </button>`;

  // ---------- views ----------

  function weekHeading(w) {
    if (w.current) return 'This week';
    if (w.offset === 1) return 'Last week';
    return `${shortDate(w.start)} – ${shortDate(w.reset)}`;
  }
  const weekDates = (w) => [`${date(w.start)} ${clock(w.start)} – ${date(w.reset)} ${clock(w.reset)}`, `${shortDate(w.start)} – ${shortDate(w.reset)}`];

  /** The prediction: where this week is heading, or when it resets once the limit is reached. */
  function forecastLine(w) {
    if (!w.current) return '';
    const f = w.forecast;
    if (f && f.reached) {
      const at = f.reachedAt;
      const when = at ? `${sameDay(at, state.now) ? 'today' : `on ${weekday(at)}`} at ${clock(at)}` : '';
      return line(
        `Resets ${weekday(w.reset)} ${clock(w.reset)}`,
        `You reached the weekly limit${when ? ` ${when}` : ''}. It resets ${date(w.reset)} at ${clock(w.reset)}.`,
        'accent'
      );
    }
    // In the first 24 hours of the week the forecast goes by past weeks; after that, by this week's pace.
    const by = f && f.basis === 'lastWeek' ? 'Going by last week,' : f && f.basis === 'usual' ? 'Going by your usual week,' : 'At this pace';
    if (f && f.hitAt) {
      const when = sameDay(f.hitAt, state.now) ? 'today' : `on ${weekday(f.hitAt)}`;
      return line(`100% ${sameDay(f.hitAt, state.now) ? 'today' : weekday(f.hitAt)} around ${hour(f.hitAt)}`, `${by} you’ll hit 100% ${when} around ${hour(f.hitAt)}.`, 'accent');
    }
    if (f) return line(`About ${whole(f.end)} when it resets`, `${by} you’ll be at about ${whole(f.end)} when the week resets.`, 'accent');
    if (w.forecastFrom) {
      const day = sameDay(w.forecastFrom, state.now) ? 'today' : weekday(w.forecastFrom);
      return line(`Forecast from ${day === 'today' ? '' : `${day} `}${clock(w.forecastFrom)}`, '', 'muted');
    }
    return line('No forecast this week', 'Not enough days yet for a forecast this week.', 'muted');
  }
  /** What an empty future day says: when the forecast starts. */
  const notYet = (w) =>
    w.forecastFrom ? `forecast from ${sameDay(w.forecastFrom, state.now) ? '' : `${weekday(w.forecastFrom)} `}${clock(w.forecastFrom)}` : 'no forecast this week';

  // ---------- 5-hour sessions ----------

  /** "Wed 8:20 am – 1:20 pm", with both days when the session runs past midnight ("Thu 11:39 pm – Fri 4:39 am"). */
  const span = (x) => `${weekday(x.start)} ${clock(x.start)} – ${sameDay(x.start, x.end) ? '' : `${weekday(x.end)} `}${clock(x.end)}`;
  /** A session's tooltip: time, 5-hour peak and its share of the week (and of the day when it crosses midnight). */
  function sessionTip(x, day) {
    if (x.unknown) return `${day} · no session\n${pct(x.value)} couldn’t be matched to a session (used before history started, or while no readings were saved)`;
    const onDay = Math.abs(x.total - x.value) >= 0.05 ? ` (${pct(x.value)} on ${day})` : '';
    return `${span(x)}\n5-hour ${whole(x.peak)} · ${plus(x.total)} of the week${onDay}`;
  }
  /** How hard a session pushed its 5-hour limit, as a shade: 1 under 25%, 2 under 50%, 3 under 80%, 4 from 80%. */
  const level = (peak) => (peak >= 80 ? 4 : peak >= 50 ? 3 : peak >= 25 ? 2 : 1);
  /** A day's bar split into its sessions, oldest at the bottom; darker blocks used more of their 5-hour limit. */
  function dayParts(s, today, split) {
    const list = s.sessions || [];
    if (!split || !list.length || !(s.value > 0)) return null;
    const day = weekday(s.start);
    return list.map((x) => ({
      h: x.value / s.value,
      cls: `sess ${x.unknown ? 'sess-u' : `lv${level(x.peak)}`} ${today ? 'on' : ''}`,
      tip: sessionTip(x, day),
    }));
  }

  function weekView(w) {
    const vals = w.slots.map((s) => (s.value != null ? s.value : s.predicted || 0));
    const top = scale(Math.max(...vals, w.current ? 0 : 1, 1));
    // Without any session (a plan with no 5-hour limit) the bars stay whole.
    const split = w.slots.some((s) => (s.sessions || []).some((x) => !x.unknown));
    const cols = w.slots.map((s) => {
      // The first and last days are part days: the week starts and ends at its reset time.
      const d = `${date(s.start)}${s.part === 'from' ? ` from ${clock(s.start)}` : s.part === 'until' ? ` until ${clock(s.end)}` : ''}`;
      if (s.kind === 'future') return { h: s.predicted / top, cls: 'pred', tip: `${d}\npredicted ~${pct(s.predicted)}` };
      if (s.kind === 'limit') {
        const why = w.forecast && w.forecast.reached ? 'limit reached' : 'likely at the limit';
        return { h: null, cls: 'none limit', tip: `${d}\n${why} · resets ${weekday(w.reset)} ${clock(w.reset)}` };
      }
      if (s.kind === 'none') return { h: null, cls: 'none', tip: `${d}\n${s.start > state.now ? notYet(w) : 'before history started'}` };
      const last = s.lastWeek != null ? ` · last week ${pct(s.lastWeek)}` : '';
      const n = (s.sessions || []).filter((x) => !x.unknown).length;
      const tip = `${d}\n${pct(s.value)}${s.kind === 'today' ? ' so far' : ''}${n ? ` · ${n} session${n === 1 ? '' : 's'}` : ''}${last}`;
      const parts = dayParts(s, s.kind === 'today', split);
      if (parts) return { h: s.value / top, parts, cls: s.kind === 'today' ? 'today' : 'past', tip };
      return { h: s.value / top, cls: `${s.kind === 'today' ? 'today' : 'past'} ${s.value > 0 ? '' : 'zero'}`, tip };
    });
    const x = w.slots.map((s) => ({ text: weekday(s.start), short: weekday(s.start).slice(0, 1), now: s.kind === 'today' }));
    const blocks = cols.flatMap((c) => c.parts || []);
    const key = chartKey([
      blocks.some((p) => /\blv/.test(p.cls)) && ['sess', 'Session', 'Each block is one 5-hour session.\nThe stronger the colour, the more of its 5-hour limit was used.'],
      cols.some((c) => !c.parts && /past|today/.test(c.cls) && c.h > 0) && ['bar past', 'Used', 'How much of the weekly limit was used that day.'],
      blocks.some((p) => /sess-u/.test(p.cls)) && ['sess-u', 'No session', 'Use that couldn’t be matched to a 5-hour session, such as before history started or while no readings were saved.'],
      cols.some((c) => c.cls === 'pred' && c.h > 0) && ['bar pred', 'Prediction', 'What you’re likely to use on the days ahead.'],
    ]);
    return {
      heading: weekHeading(w),
      dates: weekDates(w),
      body: `<div>${chart({ cols, top, x, kind: 'week' })}${key}</div>`,
      card: card([
        totalLine(whole(w.total), w.current ? 'used this week' : 'used that week'),
        forecastLine(w),
      ]),
    };
  }

  function dayView(d, week) {
    // Once the weekly limit is reached, nothing more can be used today: no "usually" bars.
    const atLimit = d.today && week && week.current && week.forecast && week.forecast.reached;
    if (atLimit) d = { ...d, hours: d.hours.map((h) => (h.kind === 'future' ? { ...h, kind: 'none', predicted: null } : h)) };
    const vals = d.hours.map((h) => (h.value != null ? h.value : h.predicted || 0));
    const top = scale(Math.max(...vals, 1));
    const cols = d.hours.map((h) => {
      const r = hourRange(h.start);
      if (h.kind === 'future') return { h: h.predicted / top, cls: 'pred', tip: `${r}\nusually ~${pct(h.predicted)}` };
      if (h.kind === 'none' || h.value == null) return { h: null, cls: 'blank' };
      return { h: h.value / top, cls: `${h.kind === 'today' ? 'today' : 'past'} ${h.value > 0 ? '' : 'zero'}`, tip: `${r}\n${pct(h.value)} of the weekly limit` };
    });
    const x = [0, 6, 12, 18].map((h) => ({ text: hour(d.day + h * HOUR), pos: h / 24 }));
    const bands = d.windows.map((w) => {
      const l = Math.max(0, (w.start - d.day) / DAY);
      const r = Math.min(1, (w.end - d.day) / DAY);
      return { l, w: Math.max(0, r - l) };
    });
    const key = chartKey([
      cols.some((c) => c.h > 0 && c.cls !== 'pred') && [`bar ${d.today ? 'today' : 'past'}`, 'Used', 'How much of the weekly limit was used in that hour.'],
      bands.length && ['band', 'Session', 'The shaded hours are your 5-hour sessions.'],
      cols.some((c) => c.cls === 'pred' && c.h > 0) && ['bar pred', 'Prediction', 'What you usually use in that hour.'],
    ]);
    const heading = d.today ? 'Today' : d.offset === 1 ? 'Yesterday' : weekday(d.day);
    return {
      heading,
      dates: [date(d.day), date(d.day)],
      body: `<div>${chart({ cols, top, x, bands, kind: 'day' })}${key}</div>`,
      card: card([
        // At the limit, lead with that and when it resets (as Week does), not with today's 0%.
        atLimit ? totalLine('100%', 'used this week') : totalLine(pct(d.total) || '0%', 'of the weekly limit'),
        atLimit ? forecastLine(week) : '',
      ]),
    };
  }

  function modelsView(w, m) {
    const head = { heading: weekHeading(w), dates: ['Claude Code on this computer', 'On this computer'] };
    const x = w.slots.map((s) => ({ text: weekday(s.start), short: weekday(s.start).slice(0, 1), now: s.kind === 'today' }));
    const empty = (text) => ({
      ...head,
      body: chart({ cols: w.slots.map(() => ({ h: null, cls: 'none' })), top: 10, x, kind: 'week' }),
      card: card([line(text, '', 'muted')]),
    });
    if (!m) return empty('Reading Claude Code’s files on this computer…');
    if (!m.total) return empty('No Claude Code replies on this computer in this week.');
    const sums = m.days.map((d) => d.parts.reduce((a, b) => a + b, 0));
    const top = scale(Math.max(...sums, 1));
    // Others is always the last legend entry: give it the faintest shade.
    const shade = (md, i) => `s${md.others ? 3 : i}`;
    const cols = m.days.map((d, i) => {
      const future = w.current && w.slots[i].kind !== 'past' && w.slots[i].kind !== 'today';
      if (future) return { h: null, cls: 'none' };
      const tot = sums[i];
      if (!tot) return { h: 0, cls: 'past zero', tip: `${date(d.start)}\nno replies` };
      const used = m.models.map((md, k) => ({ md, k, v: d.parts[k] || 0 })).filter((p) => p.v > 0);
      const parts = used.map(({ md, k, v }) => ({ h: v / tot, cls: shade(md, k), tip: `${md.name}\n${date(d.start)} · ${pct(v)} of the week’s tokens` }));
      return { h: tot / top, parts, tip: `${date(d.start)} · ${pct(tot)} of the week’s tokens\n${used.map((p) => `${p.md.name} ${pct(p.v)}`).join(', ')}` };
    });
    const legend = m.models
      .map((md, i) => `<span class="stat"><span class="label"><i class="swatch ${shade(md, i)}"></i>${esc(md.name)}</span><span class="value">${esc(pct(md.share))}</span></span>`)
      .join('');
    return { ...head, body: chart({ cols, top, x, kind: 'week models' }), card: card([`<span class="stats">${legend}</span>`]) };
  }

  // ---------- page ----------

  function picker() {
    const list = state.accounts || [];
    if (list.length < 2) return '';
    const a = state.account;
    const items = list
      .map(
        (x) => `<button type="button" role="menuitemradio" aria-checked="${x.id === a.id}" data-act="pick" data-id="${esc(x.id)}">
          <span class="av" aria-hidden="true">${esc(initial(x.label))}</span><span class="nm">${esc(x.label)}</span>${x.active ? '<span class="tag-active">Active</span>' : ''}</button>`
      )
      .join('');
    return `
      <div class="picker">
        <button type="button" class="acct-pick" data-act="menu" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-label="Account: ${esc(a.label)}">
          <span class="av" aria-hidden="true">${esc(initial(a.label))}</span><span class="nm" data-tip-trunc>${esc(a.label)}</span>${chevron('down')}
        </button>
        ${menuOpen ? `<div class="menu pick-menu" role="menu" data-menu>${items}</div>` : ''}
      </div>`;
  }

  function pill() {
    const v = state.view;
    const seg = (id, text) =>
      `<button type="button" role="tab" aria-selected="${v === id}" class="${v === id ? 'on' : ''}" data-act="view" data-view="${id}">${text}</button>`;
    return `<div class="seg" role="tablist" aria-label="Show usage by">${seg('day', 'Day')}<i></i>${seg('week', 'Week')}<i></i>${seg('models', 'Models')}</div>`;
  }

  function updated() {
    const u = state.usage;
    if (!u || !u.fetchedAt) return '';
    const old = !u.updating && Date.now() - u.fetchedAt > 2 * HOUR;
    const note = u.updating ? ' · updating…' : old ? '. Couldn’t update it: check you’re online, then press refresh.' : '';
    return `<p class="updated ${old ? 'old' : ''}" aria-live="polite">Updated ${esc(ago(u.fetchedAt))}${esc(note)}</p>`;
  }

  function render() {
    const a = state.account;
    if (!state.anySignedIn && (!a || !a.signedIn)) {
      app.innerHTML = `<p class="empty">Usage appears here after you sign in.</p>`;
      return;
    }
    if (!a) {
      app.innerHTML = `<p class="empty">The active Claude account is not in your list.</p>`;
      return;
    }
    const top = `<div class="hist-top ${(state.accounts || []).length < 2 ? 'solo' : ''}">${picker()}${pill()}</div>`;
    if (!a.signedIn) {
      app.innerHTML = `<div class="hist">${top}<p class="muted">Not signed in. Sign in from Accounts to see its usage.</p></div>`;
      return;
    }
    let v;
    if (state.view === 'day' && state.day) v = { ...dayView(state.day, state.week), nav: state.day, unit: 'day' };
    else if (state.view === 'models' && state.week) v = { ...modelsView(state.week, state.models), nav: state.week, unit: 'week' };
    else if (state.week) v = { ...weekView(state.week), nav: state.week, unit: 'week' };
    if (!v) {
      const msg = state.usage && state.usage.updating ? 'Getting usage from Claude Code…' : state.usage && state.usage.noWeek ? 'Claude Code gives no weekly limit for this account, so there is no week to show.' : 'No usage saved yet. Press refresh, or use Claude Code with this account.';
      app.innerHTML = `<div class="hist">${top}<p class="muted">${msg}</p></div>`;
      return;
    }
    const nav = `
      <div class="nav">
        <button type="button" class="nav-btn" data-act="nav" data-dir="-1" aria-label="Previous ${v.unit}" ${v.nav.hasPrev ? '' : 'disabled'}>${chevron('left')}</button>
        <button type="button" class="nav-btn" data-act="nav" data-dir="1" aria-label="Next ${v.unit}" ${v.nav.hasNext ? '' : 'disabled'}>${chevron('right')}</button>
      </div>`;
    app.innerHTML = `
      <div class="hist">
        ${top}
        <div class="hist-head">
          <div class="period"><div class="title">${esc(v.heading)}</div><div class="dates">${both(v.dates[0], v.dates[1])}</div></div>
          ${nav}
        </div>
        ${v.body}
        <div class="hist-foot">${v.card}
        ${updated()}</div>
      </div>`;
    // Sizes go through the CSSOM because the webview's CSP blocks inline style attributes.
    app.querySelectorAll('[data-h]').forEach((el) => (el.style.height = `${Math.max(0, Math.min(1, Number(el.dataset.h))) * 100}%`));
    app.querySelectorAll('[data-b]').forEach((el) => (el.style.bottom = `${Number(el.dataset.b) * 100}%`));
    app.querySelectorAll('[data-l]').forEach((el) => (el.style.left = `${Number(el.dataset.l) * 100}%`));
    app.querySelectorAll('[data-w]').forEach((el) => (el.style.width = `${Number(el.dataset.w) * 100}%`));
  }

  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) {
      if (menuOpen && !e.target.closest('[data-menu]')) {
        menuOpen = false;
        render();
      }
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
    menuOpen = false;
    if (act === 'details') return vscode.postMessage({ type: 'details' });
    if (act === 'pick') vscode.postMessage({ type: 'pick', id: el.dataset.id });
    else if (act === 'view') vscode.postMessage({ type: 'view', view: el.dataset.view });
    else if (act === 'nav') vscode.postMessage({ type: 'nav', dir: Number(el.dataset.dir) });
    render();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuOpen) {
      menuOpen = false;
      render();
      const b = app.querySelector('.acct-pick');
      if (b) b.focus();
    }
    if (menuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = [...app.querySelectorAll('[data-menu] button')];
      const i = items.indexOf(document.activeElement);
      const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) next.focus();
      e.preventDefault();
    }
  });

  window.addEventListener('message', ({ data: m }) => {
    if (m.type === 'state') {
      state = m;
      render();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
