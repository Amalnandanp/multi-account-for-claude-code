// The dashboard's Usage section, drawn from src/usage-stats.js. First the limits of one week (its dates and ‹ › are above
// them): the weekly limit with its forecast and figures, and each day split into its 5-hour sessions. Then the tokens: pick a
// number (tokens, output, thinking, cache reads, replies) and a time, split it by model, project, app, skill or effort, and select a name to see only that one.
// Limits (warmer as they fill) and totals are lilac; models and other names have their own fixed colours, never lilac.
(function () {
  'use strict';
  const C = window.UsageCharts;
  const U = window.UsageCore;
  const { num, pct, used: usedPct, esc } = C;
  const { HOUR, WEEK, MEASURES } = U;

  /** A part of a whole, rounded so a list adds up to about 100%. */
  const share = (v, sum) => {
    const p = sum ? (100 * v) / sum : 0;
    return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`;
  };
  const info = (text) => `<span class="info" tabindex="0" role="note" aria-label="${esc(text)}"><span class="i sm" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${(window.ICONS || {}).info || ''}</svg></span><span class="tipbox">${esc(text)}</span></span>`;
  const nothing = (text) => `<p class="ub-none">${text}</p>`;
  const NO_TOKENS = 'No tokens on this computer in this time.';
  /** Under Tokens: whose numbers these are. The limits come from Claude and count everything; tokens come from files here. */
  const onlyHere = (limits) => `<p class="ub-here"><svg class="i xs" viewBox="0 0 16 16" fill="none" aria-hidden="true">${window.ICONS.info || ''}</svg><span><b>This computer only.</b> Claude has no official way to get these numbers from your other computers or claude.ai.${limits ? ' Your limits above count your use everywhere.' : ''}</span></p>`;

  /** Both limits as they are now: { p, reset, live } or null when this account has none saved. */
  function limitsNow(d) {
    const one = (l) => (l ? { p: U.livePct(l, d.now), reset: l.reset, live: l.reset > d.now } : null);
    return { five: one(d.limits.find(U.isFive)), week: one(d.limits.find(U.isWeekly)), others: d.limits.filter((l) => !U.isFive(l) && !U.isWeekly(l) && l.reset > d.now) };
  }
  /** What the week's pace means, in one line. */
  function outlook(w) {
    if (!w) return '';
    if (w.reachedAt) return `Limit reached ${U.when(w.reachedAt)}`;
    // On the first day of a week the forecast follows the weeks before it, not this one.
    const by = { lastWeek: 'Going by last week', usual: 'Going by your usual weeks' }[w.basis] || 'At this pace';
    if (w.hitAt) return `${by}, it runs out ${U.when(w.hitAt)}`;
    if (w.forecast.length) return `${by}, it ends at about ${pct(w.end)}`;
    return w.current ? 'The forecast starts a day into the week' : '';
  }

  function dayTicks(from, to) {
    const out = [[from, U.wd(from)]];
    for (let t = U.addDays(U.dayStart(from), 1); t < to; t = U.addDays(t, 1)) out.push([t, U.wd(t)]);
    return out;
  }
  const at = (line, t) => {
    let v = null;
    for (const p of line) if (p[0] <= t) v = p[1];
    return v;
  };
  function weekChart(d, i, more) {
    const w = d.weeks[i];
    const before = d.weeks[i + 1];
    const prev = before && Math.abs(before.reset - (w.reset - WEEK)) < 2 * HOUR ? before.line.map(([t, v]) => [t + w.reset - before.reset, v]) : [];
    const ahead = (t) => {
      const k = w.forecast.findIndex((p) => p[0] >= t);
      if (k < 1) return null;
      const [a, b] = [w.forecast[k - 1], w.forecast[k]];
      return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
    };
    const tip = (t) => {
      const rows = [U.when(t)];
      if (!w.current || t <= d.now) rows.push(`lim|${w.current ? 'This week' : 'Used'}|${usedPct(at(w.line, t))}`);
      else if (ahead(t) !== null) rows.push(`lim|Forecast|about ${pct(ahead(t))}`);
      if (prev.length) rows.push(`prev|Week before|${usedPct(at(prev, t))}`);
      return rows.join('\n');
    };
    return { kind: 'week', name: `Weekly limit, ${usedPct(w.peak)} used`, start: w.start, reset: w.reset, now: w.current ? d.now : 0, line: w.line, prev, forecast: w.forecast, ticks: dayTicks(w.start, w.reset), tip, ...more };
  }
  /** How full a session got its 5-hour limit, as a shade. */
  const FULLNESS = [[25, 'q1', 'Under 25%'], [50, 'q2', '25–50%'], [80, 'q3', '50–80%'], [Infinity, 'q4', '80%+']];
  /** Sessions under this % of the 5-hour limit are left out of the average. */
  const BARELY = 5;
  const shade = (p) => FULLNESS.find(([to]) => p < to)[1];
  function partTip(p, day) {
    if (!p.end) return `${U.wd(day)}\nqx|Not matched to a session|${pct(p.value)}`;
    const other = Math.abs(p.week - p.value) >= 0.05 ? `\nnone|On ${U.wd(day)}|${pct(p.value)}` : '';
    return `${U.when(p.start)} to ${U.clock(p.end)}\n${shade(p.peak)}|5-hour limit|${usedPct(p.peak)}\nlim|Of the week|${pct(p.week)}${other}`;
  }

  const money = (v, cur) => {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD' }).format(v);
    } catch {
      return `${v} ${cur || ''}`;
    }
  };
  const fact = (label, value, tip = '') => `<div><dt>${label}${tip ? ` ${info(tip)}` : ''}</dt><dd>${value}</dd></div>`;

  const figures = (list) => `<dl class="ub-facts across">${list.join('')}</dl>`;

  /** The weekly limit and the 5-hour limit for week `i` (0 is this week). */
  function limits(d, i, chart) {
    const w = d.weeks[i];
    const lim = limitsNow(d);
    // Known for now only: other weeks keep their place, empty.
    const nowOnly = [
      ...lim.others.map((l) => fact(esc(l.label), usedPct(U.livePct(l, d.now)))),
      d.spend ? fact('Extra usage', d.spend.limit != null ? `${money(d.spend.used, d.spend.currency)} <small>of ${money(d.spend.limit, d.spend.currency)}</small>` : money(d.spend.used, d.spend.currency)) : '',
    ].filter(Boolean);
    // No 5-hour or weekly limit (a plan billed by use): what is known, if anything.
    if (!w && !lim.five && !lim.week) return nowOnly.length ? U.card('', 'Usage now', figures(nowOnly)) : '';
    const ringed = (id, l) => `<div class="ub-now">${chart(id, 'ring', { kind: 'ring', p: l.p, name: `${usedPct(l.p)} used` })}<div><b>${l.head}</b><p>${l.text}</p></div></div>`;
    const now = (l) => ({ p: l.p, head: l.live ? `Resets in ${U.left(l.reset - d.now)}` : 'Not started', text: l.live ? U.ahead(l.reset, d.now) : 'Starts with your next message' });
    const range = (x) => `${U.md(x.start)} – ${U.md(x.reset)}`;
    const named = !w || w.current ? 'this week' : d.now - w.reset < WEEK ? 'last week' : '';
    const title = named || range(w);

    // One session can be in two days: count it once.
    const sess = w ? [...new Map(w.days.flatMap((x) => x.parts.filter((p) => p.end)).map((p) => [p.end, p])).values()] : [];
    // A plan without a 5-hour limit (Ultra): no sessions card, except for weeks that still had sessions.
    const noFive = !lim.five && !!lim.week && !sess.length;
    const top = sess.reduce((a, s) => (!a || s.peak > a.peak ? s : a), null);
    // Barely used sessions would pull the average down: they count only when there is nothing else.
    const used = sess.filter((s) => s.peak >= BARELY);
    const counted = used.length ? used : sess;
    const average = counted.length ? counted.reduce((a, s) => a + s.peak, 0) / counted.length : 0;
    // The ring is the session of now, or the average one when that isn't known (earlier weeks).
    const live = !i && !!lim.five;
    // This week's days without use yet show the week before as outlines, so the chart is never just empty.
    const last = w && w.current ? d.weeks[i + 1] : null;
    const lastName = last && Math.abs(last.reset - (w.reset - WEEK)) < 2 * HOUR ? 'Last week' : last ? range(last) : '';
    const lastSess = last ? last.days.flatMap((x) => x.parts.filter((p) => p.end)) : [];
    const outline = (x, k) => {
      if (!last || x.parts.length || (sess.length && U.addDays(U.dayStart(x.start), 1) <= d.now)) return null;
      // A week starts and ends in the middle of a day, so its first weekday comes twice.
      const same = last.days.filter((y) => U.wd(y.start) === U.wd(x.start));
      const day = same.length > 1 && k ? same[same.length - 1] : same[0];
      return day && day.parts.length ? day : null;
    };
    const buckets = (w ? w.days : []).map((x, k) => {
      const was = outline(x, k);
      const from = was || x;
      const own = x.value === null ? 'none|Nothing yet|' : `lim|Of the week|${pct(x.value)}\nnone|Sessions|${x.parts.filter((p) => p.end).length}`;
      return {
        label: U.wd(x.start),
        tip: `${U.wd(x.start)}, ${U.md(x.start)}\n${own}${was ? `\nwas|${lastName}|${pct(was.value || 0)}` : ''}`,
        v: from.parts.map((p) => p.value),
        cls: from.parts.map((p) => (was ? 'was' : p.end ? shade(p.peak) : 'qx')),
        tips: from.parts.map((p) => (was ? `${lastName}\n${partTip(p, was.start)}` : partTip(p, x.start))),
      };
    });
    const outlined = buckets.some((b) => b.cls.includes('was'));
    const split = w ? { kind: 'cols', name: `Weekly limit used each day, split into 5-hour sessions, ${title}`, fmt: pct, colors: [], pad: 14, max: buckets.some((b) => b.v.some((v) => v > 0)) ? 0 : 100, buckets } : null;
    const keys = [...(sess.length ? FULLNESS.map(([, cls, name]) => ({ name, cls })) : []), ...(outlined ? [{ name: lastName, cls: 'was' }] : [])];
    const lastOne = lastSess[lastSess.length - 1];
    const lastTop = lastSess.reduce((a, s) => (!a || s.peak > a.peak ? s : a), null);
    // Always four figures here and in the other card, so nothing moves when another week is shown.
    const of = (s) => (s ? `${usedPct(s.peak)} <small>${U.md(s.start)}</small>` : '–');
    const full = (sess.length ? w : last || {}).fullSession;
    const fiveFacts = [
      fact('Sessions', sess.length),
      !live ? fact('Hit the limit', sess.filter((s) => s.peak >= 100).length, 'Sessions that used up their 5-hour limit.')
        : sess.length ? fact('Average session', `${Math.round(average)}%`, `Sessions under ${BARELY}% are not counted.`)
        : fact('Last session', of(lastOne)),
      sess.length ? fact('Fullest session', of(top)) : fact('Fullest before', of(lastTop)),
      fact('A full session', full ? `≈ ${pct(full)}` : '–', 'How much of the weekly limit one 5-hour session takes when it is used up, going by the sessions of that week.'),
    ];
    // One line here as in the Weekly limit card, so both charts are the same height.
    const heavy = sess.filter((s) => s.peak >= 80).length;
    const room = full && w && w.current ? Math.floor((100 - w.peak) / full) : null;
    const fiveSay = w && w.current && w.peak >= 100 ? 'No room left until the weekly limit resets'
      : room !== null ? (room ? `Room for about ${room} more full session${room === 1 ? '' : 's'} this week` : 'Less than one full session left this week')
      : sess.length ? `${heavy || 'No'} session${heavy === 1 ? '' : 's'} went past 80% of the 5-hour limit`
      : `No sessions ${named || 'that week'}`;
    const five = `
      <div class="ub-weekrow">${live ? ringed('five', now(lim.five)) : ringed('five', { p: Math.round(average), head: sess.length ? 'Average session' : 'No sessions', text: sess.length ? `${counted.length} session${counted.length === 1 ? '' : 's'} ${used.length ? `of ${BARELY}%+` : `under ${BARELY}%`}` : '' })}
        <div class="ub-weekchart">${split ? `${keys.length ? U.legend(keys) : ''}${chart('sess', 'h150 grow', split)}` : nothing(`No sessions ${named || `in ${title}`}.`)}</div></div>
      ${figures(fiveFacts)}
      <p class="ub-say end" data-tip-trunc>${esc(fiveSay)}</p>`;
    const fiveCard = U.card('', `5-hour sessions ${info('How much of the weekly limit each day used. Each block is one 5-hour session: the stronger the colour, the more of its 5-hour limit it used.')}`, five);

    if (!w) return noFive ? '' : `<div class="ub-row half">${fiveCard}${nowOnly.length ? U.card('', 'Usage now', figures(nowOnly)) : ''}</div>`;
    const wk = w.current && lim.week ? now(lim.week) : { p: w.peak, head: w.current ? 'Used this week' : 'Used that week', text: !w.current ? `Reset ${U.md(w.reset)}` : `Resets ${U.ahead(w.reset, d.now)}` };
    const c = w.compare;
    const before = d.weeks[i + 1] && Math.abs(d.weeks[i + 1].reset - (w.reset - WEEK)) < 2 * HOUR ? d.weeks[i + 1] : null;
    const diff = w.current ? c : before ? w.peak - before.peak : null;
    const usedDays = new Set(w.days.filter((x) => x.value > 0).map((x) => U.dayStart(x.start))).size;
    const facts = [
      fact('Average a day', w.average > 0 ? pct(w.average) : '–'),
      fact('Most used day', w.most ? `${U.wd(w.most.start)} <small>${pct(w.most.value)}</small>` : '–'),
      fact('Days used', usedDays),
      fact('Week before', diff == null ? '–' : Math.abs(diff) < 0.5 ? 'About the same' : `${pct(Math.abs(diff))} <small>${diff > 0 ? 'more' : 'less'}</small>`, w.current ? 'This week against the week before at the same point.' : 'That week against the one before it.'),
      ...(i ? nowOnly.map((x) => x.replace('<div>', '<div class="hold" aria-hidden="true">')) : nowOnly),
    ];
    const say = w.current ? outlook(w) : w.peak >= 100 ? 'The limit was reached that week' : `${100 - Math.ceil(w.peak - 1e-6)}% was left when it reset`;
    const spec = weekChart(d, i);
    const legend = U.legend([{ name: i ? 'That week' : 'This week', cls: 'lim' }, ...(spec.prev.length ? [{ name: 'The week before', cls: 'prev' }] : []), ...(w.forecast.length > 1 ? [{ name: 'Forecast', cls: 'fcast' }] : [])]);
    const arrow = (to, label, cls, off) => `<button type="button" class="icon-btn ${cls}" data-act="ub-week" data-id="${to}" aria-label="${label}" ${off ? 'disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true"><path d="M6.5 4L10.5 8L6.5 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    // The week both cards show: its name (older weeks go by their dates), from when to when, and ‹ › at the right end.
    const moment = (t) => `${U.wd(t)} ${U.md(t)}, ${U.clock(t)}`;
    const dates = `${moment(w.start)} – ${moment(w.reset)}`;
    const head = `<div class="ub-weekhead" role="group" aria-label="Week shown">
      <h2 aria-live="polite">${named ? `${named[0].toUpperCase()}${named.slice(1)} <small>${dates}</small>` : dates}</h2>
      <div class="ub-weeknav">${arrow('back', 'Previous week', 'back', i >= d.weeks.length - 1)}${arrow('next', 'Next week', '', !i)}</div></div>`;
    return `${head}<div class="ub-row${noFive ? '' : ' half'}">
      ${noFive ? '' : fiveCard}
      ${U.card('', 'Weekly limit', `
        <div class="ub-weekrow">${ringed('wk', wk)}<div class="ub-weekchart">${legend}${chart('week', 'h150 grow', spec)}</div></div>
        ${figures(facts)}
        <p class="ub-say end${w.current && (w.hitAt || w.reachedAt) ? ' warn' : ''}" data-tip-trunc>${esc(say)}</p>`)}
    </div>`;
  }

  /** "3 more" under a shortened list: opens the rest, then closes it again. */
  const moreButton = (id, open, text) => `<button type="button" class="link" data-act="ub-more" data-id="${id}" aria-expanded="${open}">${open ? 'Show less' : text}</button>`;
  /** Names with their share, next to a donut: the list is its legend. */
  const shareList = (list, sum, max, open) => {
    const long = list.length > max + 1;
    const top = long && !open ? list.slice(0, max) : list;
    const rest = list.slice(top.length);
    const rows = [...top, ...(rest.length ? [{ more: `${rest.length} more`, cls: 'cx', v: rest.reduce((a, x) => a + x.v, 0) }] : [])];
    return `<ul class="ub-share">${rows.map((x) => `<li><i class="key ${x.cls}"></i>${x.more ? `<span>${moreButton('share', false, x.more)}</span>` : `<span data-tip-trunc>${esc(x.name)}</span>`}<b>${share(x.v, sum)}</b></li>`).join('')}</ul>${long && open ? `<p class="ub-foot">${moreButton('share', true)}</p>` : ''}`;
  };
  /** The middle names the biggest part: the total is already on the page. */
  const donut = (list, sum, label) => ({
    kind: 'donut',
    name: `Share: ${list.map((x) => `${x.name} ${share(x.v, sum)}`).join(', ')}`,
    big: share(list[0].v, sum),
    small: list[0].name.length > 16 ? `${list[0].name.slice(0, 15)}…` : list[0].name,
    parts: list.map((x) => ({ v: x.v, cls: x.cls, tip: `${x.name}\n${x.cls}|${label}|${num(x.v)}\nnone|Share|${share(x.v, sum)}` })),
  });
  /** Pointing at a project's name shows the name with its location under it; other names only when they are cut off. */
  const tipOf = (x) => (x.place ? `data-tip="${esc(`${x.name}\n${x.place}`)}"` : 'data-tip-trunc');
  const title = (x) => `<span ${tipOf(x)}>${esc(x.name)}</span>`;
  /** The arrow after a project's name that opens it to show the folders inside. `before` is on the button too. */
  const opener = (i, open, name, before = '') => `<button type="button" class="ub-open" data-act="ub-more" data-id="in${i}" aria-expanded="${open}"${before ? '' : ` aria-label="Folders in ${esc(name)}"`}>${before}<svg class="i xs" viewBox="0 0 16 16" fill="none" aria-hidden="true">${window.ICONS['chevron-right'] || ''}</svg></button>`;
  /**
   * Ranked names with a bar each, in one grey: the length says it all. inside(x) gives the folders in a project: opened,
   * the project counts only its own folder, and the folders inside have the rest.
   */
  const ranked = (list, max, opened, inside) => {
    const open = !!opened.rank;
    const amount = (x) => `<b>${num(x.v)}</b>${U.bar((100 * x.v) / list[0].v, 'amount')}`;
    const row = (x) => {
      const sub = inside(x);
      if (!sub) return `<li>${title(x)}${amount(x)}</li>`;
      const on = !!opened[`in${x.i}`];
      return `<li>${opener(x.i, on, x.name, title(x))}${amount(on ? sub.own : x)}</li>${on ? sub.inside.map((s) => `<li class="in">${title(s)}${amount(s)}</li>`).join('') : ''}`;
    };
    return `<ul class="ub-rank">${list
      .slice(0, open ? list.length : max)
      .map(row)
      .join('')}</ul>${list.length > max ? `<p class="ub-foot">${moreButton('rank', open, `and ${list.length - max} more`)}</p>` : ''}`;
  };

  const DIMS = [['model', 'Model'], ['project', 'Project'], ['app', 'App'], ['skill', 'Skill'], ['effort', 'Effort']];
  /** Next to the lists of projects: other computers' projects are not in them. */
  const LOCAL = 'On this computer only';
  /** How many chats count as the biggest ones. */
  const BIG = 5;
  const LATE = ['project', 'skill', 'effort'];
  U.section('usage', 'Usage', {
    range: '30', m: 'tokens', by: 'model', only: null, i: 0, opened: {}, heat: 'hours',
    /** ‹ › above the two limit cards. */
    week(id, d) {
      this.i = Math.max(0, Math.min(d.weeks.length - 1, this.i + (id === 'back' ? 1 : -1)));
    },
    /** Another account starts at this week, without a filter. */
    fresh() {
      this.i = 0;
      this.only = null;
      this.opened = {};
    },
    /** Another split starts without a filter. */
    dim(id) {
      this.by = id;
      this.only = null;
      this.opened = {};
    },
    more(id) {
      this.opened = { ...this.opened, [id]: !this.opened[id] };
    },
    focus(id) {
      this.only = id === '' || Number(id) === this.only ? null : Number(id);
    },
  }, (d, ui, chart) => {
    const span = U.slotsOf(ui.range, d.now);
    const all = U.pick(d, span.from, d.now + HOUR);
    const allPrev = U.before(d, span);
    const compared = allPrev.length > 0;
    const col = U.DIM[ui.by];
    const keep = (r) => ui.only === null || r[col] === ui.only;
    const rows = all.filter(keep);
    const prev = allPrev.filter(keep);
    const M = MEASURES[ui.m];
    const sum = U.total(rows, ui.m);
    const colours = U.coloursOf(d, ui.by);
    const st = U.stack(d, span, rows, ui.by, ui.m);
    const list = U.byName(d, all, ui.by, ui.m, colours);
    const full = U.total(all, ui.m);
    const max = list.length ? list[0].v : 1;
    const known = U.pick(d, 0, Infinity).find((r) => r[3] >= 0);
    const late = LATE.includes(ui.by) && known && span.from < U.dayStart(known[0]);
    const name = ui.only === null ? '' : (list.find((x) => x.i === ui.only) || { name: 'Nothing' }).name;
    const run = U.running(d, span, rows, prev, ui.m);

    // A line under each number that puts it in context.
    const got = Object.fromEntries(Object.keys(MEASURES).map((k) => [k, U.total(rows, k)]));
    const fresh = rows.reduce((a, r) => a + r[6] + r[7], 0);
    const active = new Set(rows.map((r) => (ui.range === 'today' ? r[0] : U.dayStart(r[0])))).size;
    const facts = {
      tokens: ui.range === 'today' ? `in ${active} hour${active === 1 ? '' : 's'} of use` : `${num(got.tokens / (active || 1))} per day of use`,
      output: `${share(got.output, got.tokens)} of tokens`,
      thinking: `${share(got.thinking, got.output)} of output`,
      read: `${share(got.read, got.read + fresh)} of all reading`,
      replies: `${num(got.tokens / (got.replies || 1))} tokens each`,
    };
    const tiles = Object.entries(MEASURES)
      .map(([k, m]) => {
        const v = got[k];
        const by = span.slots.map((s) => U.total(rows.filter((r) => r[0] >= s.from && r[0] < s.to), k));
        return `<button type="button" class="ub-tile" data-act="ub-m" data-id="${k}" aria-pressed="${k === ui.m}" aria-description="${esc(m.tip)}"><span>${m.label} ${info(m.tip).replace(' tabindex="0" role="note"', ' aria-hidden="true"')}</span><b>${num(v)}</b><small data-tip-trunc>${v ? facts[k] : '–'}</small>${chart(`t-${k}`, 'h20', { kind: 'spark', v: by, cls: k === ui.m ? 'lit' : 'amount' })}</button>`;
      })
      .join('');
    // One line of the table: x is a name or, under an opened project, a folder inside it (`has` picks its rows).
    const line = (x, id, has, head, cls) => {
      const mine = all.filter(has);
      const was = U.total(allPrev.filter(has), ui.m);
      const p = was ? Math.round(((x.v - was) / was) * 100) : null;
      const by = span.slots.map((s) => U.total(mine.filter((r) => r[0] >= s.from && r[0] < s.to), ui.m));
      return `<tr class="${cls}">
        <th scope="row">${head}</th>
        <td class="t">${chart(`r${id}`, 'h20', { kind: 'spark', v: by, cls: x.cls })}</td>
        <td class="n">${num(x.v)}</td>
        <td class="s">${U.bar((100 * x.v) / max, x.cls)}</td>
        <td class="n">${share(x.v, full)}</td>
        ${!compared ? '' : `<td class="n ch">${p === null ? 'new' : p === 0 ? '0%' : p > 999 ? '↑ 10x or more' : `${p > 0 ? '↑' : '↓'} ${Math.abs(p)}%`}</td>`}</tr>`;
    };
    const table = list
      .slice(0, 40)
      .map((x) => {
        const sub = ui.by === 'project' ? U.foldersOf(d, all, x.i, ui.m) : null;
        const on = !!sub && !!ui.opened[`in${x.i}`];
        const head = `<div class="ub-name"><button type="button" data-act="ub-focus" data-id="${x.i}" aria-pressed="${ui.only === x.i}" ${x.place ? tipOf(x) : ''}><i class="key ${x.cls}"></i>${x.place ? `<span>${esc(x.name)}</span>` : title(x)}</button>${sub ? opener(x.i, on, x.name) : ''}</div>`;
        const cls = ui.only === x.i ? 'on' : '';
        if (!on) return line(x, x.i, (r) => r[col] === x.i, head, cls);
        return [line({ ...x, v: sub.own.v }, x.i, sub.own.has, head, cls), ...sub.inside.map((s, k) => line({ ...s, cls: x.cls }, `${x.i}-${k}`, s.has, `<div class="ub-in">${title(s)}</div>`, 'in'))].join('');
      })
      .join('');
    const tokens = U.total(rows, 'tokens');
    // Where the tokens went, as one bar, and what the chats used.
    const kinds = [['input', 6], ['write', 7], ['think', 10], ['answer', 9]].map(([k, i]) => [k, rows.reduce((a, r) => a + r[i], 0)]);
    const val = Object.fromEntries(kinds);
    val.answer = Math.max(0, val.answer - val.think);
    const made = [
      { name: 'Reading your messages and files', cls: 'm0', v: val.input + val.write, tip: 'Your messages, files and command results, read for the first time (input and cache writes). Text read again is in Cache reads.' },
      { name: 'Thinking', cls: 'm1', v: val.think, tip: 'Output Claude used to think before it answered.' },
      { name: 'Answers and code', cls: 'm2', v: val.answer, tip: 'The rest of the output.' },
    ];
    let x = 0;
    const madeBar = `<svg class="ub-made" role="img" aria-label="${esc(made.map((m) => `${m.name} ${share(m.v, tokens)}`).join(', '))}">${made.map((m) => {
      const s = `<rect class="${m.cls}" x="${x.toFixed(2)}%" width="${Math.max(0, (100 * m.v) / tokens - 0.4).toFixed(2)}%" height="14" data-ct="${esc(`${m.name}\n${m.cls}|Tokens|${num(m.v)}`)}"/>`;
      x += (100 * m.v) / tokens;
      return s;
    }).join('')}</svg>`;
    const some = U.chatsOf(rows, BIG);
    const few = some.chats <= BIG;
    const month = 'Known while Claude Code keeps the chat files, about 30 days.';
    const chatFacts = !some.chats ? '' : `<dl class="ub-facts boxed">${[
      fact('Average chat', `${num(some.tokens / some.chats)} <small>of ${some.chats} chat${some.chats === 1 ? '' : 's'}</small>`, `Tokens of one chat in this time. ${month}`),
      few ? fact('Biggest chat', share(U.chatsOf(rows, 1).top, some.tokens), `Its share of the tokens of all chats. ${month}`)
        : fact(`${BIG} biggest chats`, share(some.top, some.tokens), `Their share of the tokens of all chats. When it is high, a new chat for each task can save tokens. ${month}`),
      fact("Claude's helpers", share(some.helpers, some.tokens), `The share used by helper agents, which Claude starts for side tasks. ${month}`),
    ].join('')}</dl>`;
    const dimName = DIMS.find(([k]) => k === ui.by)[1];
    // While the page is split by project, the small list shows the apps instead of the same projects again.
    const second = ui.by === 'project' ? 'app' : 'project';
    const secondList = U.byName(d, rows.filter((r) => r[U.DIM[second]] >= 0), second, ui.m);
    const suffix = name ? `: ${esc(name)}` : '';
    // A longer time than there is data for looks the same as a shorter one: say where the data starts.
    const begins = d.rows.length && span.from < U.dayStart(d.rows[0][0]) ? `Data starts ${U.md(d.rows[0][0])}` : '';
    // Up to 7 days, weekday by hour shows every day already. Longer: each day of the time picked, or the hours added up.
    const long = ui.range === '30' || ui.range === '90';
    const byDay = long && ui.heat === 'days';
    const change = U.change(sum, U.total(prev, ui.m), span.prevName);
    return `
      ${limits(d, Math.min(ui.i, Math.max(0, d.weeks.length - 1)), chart)}
      <div class="ub-bar-row"><h2 class="ub-h">Tokens</h2>${U.chips('ub-range', U.RANGES, ui.range, 'Time shown')}</div>
      ${onlyHere(d.limits.length)}
      <div class="ub-tiles" role="group" aria-label="Number shown">${tiles}</div>
      <div class="ub-row wide">
        ${U.card('', `${M.label}${suffix} ${info(M.tip)}`, `
          ${sum ? `${chart('main', 'h190 grow', { kind: 'cols', name: `${M.label} ${span.name}`, buckets: st.buckets, colors: st.series.map((s) => s.cls) })}` : `<div class="h190 grow">${nothing(full ? 'Nothing in this time.' : NO_TOKENS)}</div>`}
          <p class="ub-say end">${esc(change)}</p>`,
          `<span class="ub-grow"></span>${ui.only === null ? '' : '<button type="button" class="link" data-act="ub-focus" data-id="">Show all</button>'}${U.chips('ub-dim', DIMS, ui.by, 'Split by')}`)}
        ${U.card('', `By ${dimName.toLowerCase()}`, full ? chart('donut', 'h150', donut(list, full, M.label)) + shareList(list, full, ui.by === 'model' ? list.length : 5, !!ui.opened.share) : nothing('Nothing to split.'))}
      </div>
      ${full ? U.card('', `${dimName === 'Effort' ? 'Effort levels' : `${dimName}s`} compared`, `<div class="ub-scroll" tabindex="0" role="group" aria-label="${dimName}, compared"><table class="ub-table"><thead><tr><th>${dimName}</th><th class="t">Trend</th><th class="n">${M.label}</th><th class="s"></th><th class="n">Share</th>${compared ? '<th class="n ch">Change</th>' : ''}</tr></thead><tbody>${table}</tbody></table></div>`, `<span class="ub-hint">${ui.by === 'project' ? `${LOCAL} · ` : ''}Select a name to see only that one${late ? ` · known since ${U.md(known[0])}` : ''}</span>${late ? info('Claude Code deletes old session files. Projects, skills and effort are known from this day; earlier use shows as Not known.') : ''}`) : ''}
      ${sum ? `<div class="ub-row half">
        ${U.card('', `When you use Claude${suffix}`, chart('heat', 'h170 grow', byDay ? { kind: 'heat', name: `${M.label} on each day ${span.name}`, ...U.days(d, rows, span.from, ui.m) } : { kind: 'heat', name: `${M.label} by weekday and hour`, rows: U.heat(rows, ui.m), ticks: [0, 6, 12, 18].map((h) => [h, U.hourName(h)]) }), `${begins ? `<span class="ub-hint">${begins}</span>` : ''}${long ? `<span class="ub-grow"></span>${U.chips('ub-heat', [['hours', 'Hours'], ['days', 'Days']], ui.heat, 'Show by')}` : ''}`)}
        ${U.card('', `Running total${suffix}`, `${U.legend([{ name: ui.range === 'today' ? 'Today' : `Last ${ui.range} days`, cls: 'ink' }, ...(run.before.some(Boolean) ? [{ name: ui.range === 'today' ? 'Yesterday' : `The ${ui.range} days before`, cls: 'prev' }] : [])])}${chart('race', 'h150 grow', { kind: 'race', name: `Running total of ${M.label}`, slots: span.slots, ...run, tip: (i) => [span.slots[i].title, i < run.now.length ? `ink|So far|${num(run.now[i])}` : '', run.before.some(Boolean) ? `prev|Before|${num(run.before[i])}` : ''].filter(Boolean).join('\n') })}`)}
      </div>
      <div class="ub-row half">
        ${U.card('', `${second === 'app' ? 'Apps' : 'Projects'}${suffix}`, secondList.length ? ranked(secondList, 5, ui.opened, (x) => (second === 'project' ? U.foldersOf(d, rows, x.i, ui.m) : null)) : nothing('Known for about the last 30 days only.'), second === 'project' ? `<span class="ub-hint">${LOCAL}</span>` : '')}
        ${tokens ? U.card('', `Where your tokens went${suffix}`, `${madeBar}<ul class="ub-share">${made.map((m) => `<li><i class="key ${m.cls}"></i><span>${m.name}</span>${info(m.tip)}<small>${num(m.v)}</small><b>${share(m.v, tokens)}</b></li>`).join('')}</ul>${chatFacts}`) : ''}
      </div>` : ''}`;
  });
})();
