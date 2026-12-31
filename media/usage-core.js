// What the Usage sections share: adding up the rows of src/usage-stats.js for a range, texts for times and changes,
// and the small pieces of the page (range buttons, legends, cards). Loaded after usage-charts.js.
(function () {
  'use strict';
  const C = window.UsageCharts;
  const { num, pct, esc } = C;
  const HOUR = 3600000, DAY = 24 * HOUR, WEEK = 7 * DAY;
  const COL = { input: 6, write: 7, read: 8, output: 9, thinking: 10, replies: 11 };
  /** The columns with the folder inside the project, the chat and whether a helper agent wrote it. */
  const INSIDE = 12, CHAT = 13, HELPER = 14;
  const DIM = { model: 1, app: 2, project: 3, skill: 4, effort: 5 };
  /** Tokens = input + cache writes + output, as in the Models view. Cache reads are counted on their own. */
  const MEASURES = {
    tokens: { label: 'Tokens', of: (r) => r[6] + r[7] + r[9], tip: 'Input, cache writes and output. Text Claude reads again from its cache is counted separately, as Cache reads.' },
    output: { label: 'Output', of: (r) => r[9], tip: 'Tokens Claude wrote, thinking included.' },
    thinking: { label: 'Thinking', of: (r) => r[10], tip: 'The part of the output Claude used to think before it answered.' },
    read: { label: 'Cache reads', of: (r) => r[8], tip: 'Earlier text of the chat that Claude read again from its cache. Not part of Tokens.' },
    replies: { label: 'Replies', of: (r) => r[11], tip: "Claude's replies, including each step while it works." },
  };
  const RANGES = [['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days']];

  const dayStart = (t) => new Date(t).setHours(0, 0, 0, 0);
  const addDays = (t, n) => {
    const d = new Date(t);
    d.setDate(d.getDate() + n);
    return d.getTime();
  };
  const clock = (t) => {
    const d = new Date(t);
    return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  };
  const hourName = (h) => `${h % 12 || 12} ${h % 24 < 12 ? 'am' : 'pm'}`;
  const wd = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'short' });
  const md = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const when = (t) => `${wd(t)} ${clock(t)}`;
  /** A time to come: with its date when the weekday alone could mean today. */
  const ahead = (t, now) => (t - now > 6 * DAY ? `${wd(t)}, ${md(t)}, ${clock(t)}` : when(t));
  /** "2h 10m", "3d 4h" */
  function left(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 60) return `${m}m`;
    if (m < 48 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
    return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
  }

  /** The time slots of a range: hours for today, days, or weeks for 90 days. { from, to, prev, slots: [{ from, to, label, title }] } */
  function slotsOf(range, now) {
    const today = dayStart(now);
    const slots = [];
    if (range === 'today') {
      for (let h = 0; h < 24; h++) {
        const t = new Date(today).setHours(h);
        slots.push({ from: t, to: t + HOUR, label: hourName(h), title: `${hourName(h)} to ${hourName(h + 1)}` });
      }
      return { from: today, to: now, prevFrom: addDays(today, -1), prevTo: now - DAY, slots, unit: 'hour', prevName: 'yesterday by now', name: 'today' };
    }
    const days = Number(range);
    const from = addDays(today, 1 - days);
    if (days <= 30) for (let i = 0; i < days; i++) slots.push({ from: addDays(from, i), to: addDays(from, i + 1), label: days <= 7 ? wd(addDays(from, i)) : md(addDays(from, i)), title: `${wd(addDays(from, i))}, ${md(addDays(from, i))}` });
    else for (let i = 12; i >= 0; i--) {
      const a = addDays(today, -7 * i - 6);
      slots.push({ from: a, to: addDays(a, 7), label: md(a), title: `${md(a)} to ${md(addDays(a, 6))}` });
    }
    const start = slots[0].from;
    return { from: start, to: now, prevFrom: addDays(start, -days), prevTo: now - days * DAY, slots, unit: days <= 30 ? 'day' : 'week', prevName: `the ${days} days before`, name: `in ${days} days` };
  }

  const pick = (data, from, to, keep) => data.rows.filter((r) => r[0] >= from && r[0] < to && (!keep || keep(r)));
  /** The rows of the time before a range, or none when what is saved doesn't reach back that far: never half a comparison. */
  const before = (data, span) => (data.rows.length && data.rows[0][0] <= span.prevFrom + DAY ? pick(data, span.prevFrom, span.prevTo) : []);
  const total = (rows, m) => rows.reduce((a, r) => a + MEASURES[m].of(r), 0);

  /**
   * The fixed colours of a dimension: its biggest names over all the data get c0…c3 for good, so a name never changes
   * colour with the range; everything else is grey "Other".
   */
  function coloursOf(data, dim, max = 4) {
    const sums = new Map();
    for (const r of data.rows) sums.set(r[DIM[dim]], (sums.get(r[DIM[dim]]) || 0) + MEASURES.tokens.of(r));
    const top = [...sums].filter(([i]) => i >= 0).sort((a, b) => b[1] - a[1]).slice(0, max).map(([i]) => i);
    return new Map(top.map((i, k) => [i, `c${k}`]));
  }
  /** Rows added up by a dimension, biggest first: [{ i, name, v, cls }]. */
  function byName(data, rows, dim, m, colours = coloursOf(data, dim)) {
    const sums = new Map();
    for (const r of rows) sums.set(r[DIM[dim]], (sums.get(r[DIM[dim]]) || 0) + MEASURES[m].of(r));
    return [...sums]
      .filter(([, v]) => v > 0)
      .map(([i, v]) => ({ i, name: i < 0 ? { project: 'Not known', skill: 'No skill', effort: 'Not set' }[dim] || 'Not known' : data.names[dim][i], place: (dim === 'project' && i >= 0 && data.names.place && data.names.place[i]) || '', v, cls: colours.get(i) || 'cx' }))
      .sort((a, b) => b.v - a.v);
  }
  /**
   * Project `i` opened: { own, inside }, or null when no chat was opened in a folder inside it. `own` is what was used in
   * the project's own folder, `inside` the folders in it, biggest first; each { name, place, v, has(row) }.
   */
  function foldersOf(data, rows, i, m) {
    if (i < 0) return null;
    const sums = new Map([[-1, 0]]);
    for (const r of rows) if (r[DIM.project] === i) sums.set(r[INSIDE], (sums.get(r[INSIDE]) || 0) + MEASURES[m].of(r));
    const top = (data.names.place && data.names.place[i]) || '';
    const part = (k) => ({ name: data.names[k < 0 ? 'project' : 'inside'][k < 0 ? i : k], place: k < 0 || !top ? top : top.includes('\\') ? `${top}\\${data.names.inside[k].replace(/\//g, '\\')}` : `${top}/${data.names.inside[k]}`, v: sums.get(k), has: (r) => r[DIM.project] === i && r[INSIDE] === k });
    const inside = [...sums.keys()].filter((k) => k >= 0 && sums.get(k) > 0).map(part).sort((a, b) => b.v - a.v);
    return inside.length ? { own: part(-1), inside } : null;
  }
  /** Tokens by chat: { chats, tokens, top: what the biggest `n` used, helpers }. Hours without their chats left are not in it. */
  function chatsOf(rows, n) {
    const sums = new Map();
    let helpers = 0;
    for (const r of rows) {
      if (!(r[CHAT] >= 0)) continue;
      const v = MEASURES.tokens.of(r);
      sums.set(r[CHAT], (sums.get(r[CHAT]) || 0) + v);
      if (r[HELPER]) helpers += v;
    }
    const all = [...sums.values()].filter((v) => v > 0).sort((a, b) => b - a);
    const add = (list) => list.reduce((a, v) => a + v, 0);
    return { chats: all.length, tokens: add(all), top: add(all.slice(0, n)), helpers };
  }
  /** Stacked columns for a range: the coloured names of a dimension, the rest as Other. */
  function stack(data, span, rows, dim, m) {
    const colours = coloursOf(data, dim);
    const list = byName(data, rows, dim, m, colours);
    const own = list.filter((x) => x.cls !== 'cx').sort((a, b) => a.cls.localeCompare(b.cls));
    const rest = list.filter((x) => x.cls === 'cx');
    const series = [...own.map((x) => ({ name: x.name, cls: x.cls, v: x.v })), ...(rest.length ? [{ name: rest.length === 1 ? rest[0].name : `Other (${rest.length})`, cls: 'cx', v: rest.reduce((a, x) => a + x.v, 0) }] : [])];
    const at = new Map(own.map((x, k) => [x.i, k]));
    const buckets = span.slots.map((s) => ({ ...s, v: series.map(() => 0) }));
    for (const r of rows) {
      const b = buckets.find((x) => r[0] >= x.from && r[0] < x.to);
      if (b) b.v[at.has(r[DIM[dim]]) ? at.get(r[DIM[dim]]) : series.length - 1] += MEASURES[m].of(r);
    }
    for (const b of buckets) {
      const sum = b.v.reduce((a, c) => a + c, 0);
      b.tip = [b.title, ...series.map((s, k) => [b.v[k], `${s.cls}|${s.name}|${num(b.v[k])}`]).filter((x) => x[0]).map((x) => x[1]), sum ? `none|Total|${num(sum)}` : b.from > data.now ? 'Not yet' : 'Nothing used'].join('\n');
    }
    return { series, buckets };
  }
  /** Weekday by hour, averaged over nothing: plain sums. */
  function heat(rows, m) {
    const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const r of rows) {
      const d = new Date(r[0]);
      grid[(d.getDay() + 6) % 7][d.getHours()] += MEASURES[m].of(r);
    }
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    return grid.map((v, i) => ({ label: names[i], v, tip: v.map((x, h) => `${names[i]} ${hourName(h)} to ${hourName(h + 1)}\n${x ? `none|${MEASURES[m].label}|${num(x)}` : 'Nothing used'}`) }));
  }
  /** Every day from `from` to today, a column per week (Monday first): days before the data starts are -1, days outside null. */
  function days(data, rows, from, m) {
    const today = dayStart(data.now);
    const begins = data.rows.length ? dayStart(data.rows[0][0]) : today;
    const sums = new Map();
    for (const r of rows) sums.set(dayStart(r[0]), (sums.get(dayStart(r[0])) || 0) + MEASURES[m].of(r));
    const first = addDays(from, -((new Date(from).getDay() + 6) % 7));
    const weeks = [];
    for (let t = first; t <= today; t = addDays(t, 7)) weeks.push(t);
    const grid = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => {
      const at = weeks.map((t) => addDays(t, i));
      const v = at.map((t) => (t < from || t > today ? null : t < begins ? -1 : sums.get(t) || 0));
      return { label, v, tip: at.map((t, k) => `${wd(t)}, ${md(t)}\n${v[k] < 0 ? 'No data from this day' : v[k] ? `none|${MEASURES[m].label}|${num(v[k])}` : 'Nothing used'}`) };
    });
    const every = weeks.length > 7 ? 2 : 1;
    return { rows: grid, ticks: weeks.map((t, k) => [k, md(Math.max(t, from))]).filter(([k]) => k % every === 0) };
  }
  /** "↑ 24% vs the 7 days before", or '' without anything to compare with. */
  function change(now, before, name) {
    if (!before) return '';
    const p = Math.round(((now - before) / before) * 100);
    const text = p > 999 ? 'much more than' : p === 0 ? 'same as' : `${p > 0 ? '↑' : '↓'} ${Math.abs(p)}% vs`;
    return `${text} ${name}`;
  }
  /** Running totals of a range and of the time before it, slot by slot: { now: [], before: [] } (now stops at the present). */
  function running(data, span, rows, prev, m) {
    let a = 0, b = 0;
    const shift = span.from - span.prevFrom;
    const out = { now: [], before: [] };
    span.slots.forEach((s) => {
      a += total(rows.filter((r) => r[0] >= s.from && r[0] < s.to), m);
      b += total(prev.filter((r) => r[0] + shift >= s.from && r[0] + shift < s.to), m);
      if (s.from <= data.now) out.now.push(a);
      out.before.push(b);
    });
    return out;
  }
  const isWeekly = (l) => l.kind === 'seven_day' || l.kind === 'weekly_all';
  const isFive = (l) => l.kind === 'five_hour' || l.kind === 'session';
  /** A limit whose reset time has passed holds nothing yet. */
  const livePct = (l, now) => (l && l.reset && l.reset <= now ? 0 : l ? (Number.isInteger(l.shown) ? l.shown : l.percent) : 0);
  const legend = (series) => `<ul class="ub-legend">${series.map((s) => `<li><i class="key ${s.cls}"></i>${esc(s.name)}</li>`).join('')}</ul>`;
  const chips = (act, list, cur, label) => `<div class="ub-seg" role="group" aria-label="${esc(label)}">${list.map(([k, l]) => `<button type="button" data-act="${act}" data-id="${esc(k)}" aria-pressed="${k === cur}">${esc(l)}</button>`).join('')}</div>`;
  const bar = (share, cls) => `<svg class="ub-bar" aria-hidden="true"><rect class="track" width="100%" height="6" rx="3"/><rect class="${cls}" width="${(share > 0 ? Math.max(0.8, Math.min(100, share)) : 0).toFixed(2)}%" height="6" rx="3"/></svg>`;
  const card = (cls, title, body, side = '') => `<section class="ub-card ${cls}"><header><h2>${title}</h2>${side}</header>${body}</section>`;

  // ---------- moving to a new choice ----------

  const GLIDE = { duration: 280, easing: 'cubic-bezier(.2, 0, 0, 1)' };
  const calm = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** The page before it is drawn again: the cards' heights, what each chart showed and how far the page was scrolled. */
  function look(box) {
    const scrolled = [];
    for (let el = box; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop]);
    return {
      heights: [...box.querySelectorAll('.ub-card')].map((el) => el.getBoundingClientRect().height),
      charts: new Map([...box.querySelectorAll('[data-uc]')].map((el) => [el.dataset.uc, el.innerHTML])),
      scrolled,
    };
  }
  /** Cards grow or shrink to their new height, and only charts that changed come in: columns rise, lines run in, the rest fades. */
  function glide(box, was, specs) {
    if (calm() || !box.animate) return;
    const cards = [...box.querySelectorAll('.ub-card')];
    const heights = cards.map((el) => el.getBoundingClientRect().height);
    if (cards.length === was.heights.length) {
      cards.forEach((el, i) => {
        if (Math.abs(heights[i] - was.heights[i]) > 1) el.animate([{ height: `${was.heights[i]}px`, overflow: 'hidden' }, { height: `${heights[i]}px`, overflow: 'hidden' }], GLIDE);
      });
    }
    box.querySelectorAll('[data-uc]').forEach((el) => {
      if (was.charts.get(el.dataset.uc) === el.innerHTML) return;
      const kind = (specs[el.dataset.uc] || {}).kind;
      const from = kind === 'cols' ? 'inset(100% 0 0 0)' : kind === 'week' || kind === 'race' ? 'inset(0 100% 0 0)' : '';
      el.animate(from ? [{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }] : [{ opacity: 0 }, { opacity: 1 }], { ...GLIDE, duration: from ? 420 : 280 });
    });
    was.scrolled.forEach(([el, top]) => (el.scrollTop = top));
  }

  /**
   * Makes a section: view(data, ui, chart) returns the page; chart(id, cls, spec) places a chart. `ui` keeps what is
   * picked; a data-act="ub-<key>" button sets ui[key] to its data-id.
   */
  function section(id, title, ui, view) {
    let last = null;
    let specs = {};
    const chart = (name, cls, spec) => {
      specs[name] = spec;
      return `<div class="uc ${cls}" data-uc="${name}"></div>`;
    };
    function html(v) {
      specs = {};
      if (!v.data) return v.error ? `<div class="dash-empty"><p>${esc(v.error)}</p></div>` : `<div class="dash-empty"><span class="dash-empty-icon">${v.icon('spinner', 'sm spin')}</span><p>Adding up this account's sessions. The first time can take a few seconds.</p></div>`;
      if (!v.data.rows.length && !v.data.weeks.length) return `<div class="dash-empty"><span class="dash-empty-icon">${v.icon('usage', '')}</span><p>Nothing used yet. Charts show here after the first chat with this account.</p></div>`;
      return `<div class="ub" id="ub-${id}">${view(v.data, ui, chart)}</div>`;
    }
    const mount = (root) => {
      if (!root) return;
      root.querySelectorAll('[data-uc]').forEach((el) => C.draw(el, specs[el.dataset.uc]));
    };
    document.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('[data-act^="ub-"]') : null;
      const root = document.getElementById(`ub-${id}`);
      if (!b || !root || !root.contains(b) || !last) return;
      const key = b.dataset.act.slice(3);
      const fresh = typeof ui[key] === 'function' ? ui[key](b.dataset.id, last.data) : (ui[key] = b.dataset.id);
      if (fresh === false) return;
      const box = root.parentElement;
      const was = look(box);
      box.innerHTML = html(last);
      mount(box);
      glide(box, was, specs);
      const again = [...box.querySelectorAll(`[data-act="${b.dataset.act}"]`)].find((x) => x.dataset.id === b.dataset.id);
      if (again) again.focus({ preventScroll: true });
    });
    // Columns that open something work with the keyboard too.
    document.addEventListener('keydown', (e) => {
      const b = (e.key === 'Enter' || e.key === ' ') && e.target.closest ? e.target.closest('g[data-act^="ub-"]') : null;
      if (!b || !document.getElementById(`ub-${id}`) || !document.getElementById(`ub-${id}`).contains(b)) return;
      e.preventDefault();
      b.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    window.DashboardSections[id] = {
      title,
      render: (v) => {
        if (last && last.account && v.account && last.account.id !== v.account.id && ui.fresh) ui.fresh();
        return html((last = v));
      },
      mounted: mount,
    };
  }

  window.UsageCore = { HOUR, DAY, WEEK, MEASURES, RANGES, COL, DIM, dayStart, addDays, clock, hourName, wd, md, when, ahead, left, slotsOf, pick, before, total, coloursOf, byName, foldersOf, chatsOf, stack, heat, days, change, running, isWeekly, isFive, livePct, legend, chips, bar, card, section };
})();
