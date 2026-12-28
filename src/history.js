// Usage history for the Usage view. Two sources, both already on this computer:
// - readings of each account's weekly and 5-hour % that Claude Code saves in .claude.json (`cachedUsageUtilization`),
//   kept by the extension in ~/.claude-multi-account-history.json each time Claude Code saves a new value;
// - for the Models view, the model name, token counts and time of each reply in Claude Code's session files
//   (<config folder>/projects/**/*.jsonl). Nothing else is read from those files and nothing leaves the computer.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { belongs } = require('./desktop-chats');

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** Readings older than this are dropped. */
const KEEP_MS = 10 * WEEK;
/** Reset times this close together belong to the same limit window (Claude Code reports them to the microsecond). */
const SAME_WINDOW = HOUR;
/** Readings whose 5-hour reset times are this close belong to the same session. */
const SAME_SESSION = 10 * MIN;
const FIVE_HOURS = 5 * HOUR;
/** The most of the weekly % a session can add per point of its own 5-hour % (real sessions add about 0.1–0.2). */
const FITS_IN_SESSION = 0.35;
/** A weekly % counts as the limit reached at 100% (the exact value, not the one shown, which is rounded up as in Claude). */
const REACHED = 100;

let historyFile = path.join(os.homedir(), '.claude-multi-account-history.json');
/** Tests point the history at a temp file. */
const setFile = (f) => {
  historyFile = f;
  cache = undefined;
};

// ---------- the readings file ----------

/** { key, data: { version, accounts: { id: [[t, weekly, weeklyReset, five, fiveReset], …] } } } */
let cache;

function load() {
  try {
    const st = fs.statSync(historyFile);
    const key = `${st.mtimeMs}:${st.size}`;
    if (cache && cache.key === key) return cache.data;
    const data = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
    const ok = data && typeof data === 'object' && data.accounts && typeof data.accounts === 'object';
    cache = { key, data: ok ? data : { version: 1, accounts: {} } };
  } catch {
    cache = { key: '', data: { version: 1, accounts: {} } };
  }
  return cache.data;
}

function save(data) {
  const text = JSON.stringify(data) + '\n';
  const tmp = `${historyFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, historyFile);
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* nothing to clean up */
    }
    return;
  }
  cache = undefined;
}

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const ms = (iso) => {
  const t = Date.parse(iso || '');
  return isNaN(t) ? null : t;
};

/** The all-models weekly limit and the 5-hour limit from usageOf(). */
function pickLimits(usage) {
  const limits = (usage && usage.limits) || [];
  const weekly = limits.find((l) => l.kind === 'seven_day' || l.kind === 'weekly_all');
  const five = limits.find((l) => l.kind === 'five_hour' || l.kind === 'session');
  return { weekly, five };
}

/**
 * Saves a new reading when Claude Code has saved a newer copy of the account's usage. `usage` is usageOf().
 * Returns true when a reading was added.
 */
function record(accountId, usage, now = Date.now()) {
  if (!accountId || !usage) return false;
  const t = num(usage.fetchedAt);
  const { weekly, five } = pickLimits(usage);
  const reset = weekly && ms(weekly.resetsAt);
  if (!t || !weekly || !reset || t > now + MIN) return false;
  const data = load();
  const list = Array.isArray(data.accounts[accountId]) ? data.accounts[accountId] : [];
  const last = list[list.length - 1];
  if (last && last[0] >= t) return false;
  const row = [t, Math.max(0, num(weekly.percent) || 0), reset];
  const fiveReset = five && ms(five.resetsAt);
  if (five && fiveReset) row.push(Math.max(0, num(five.percent) || 0), fiveReset);
  const kept = list.filter((r) => Array.isArray(r) && r[0] >= now - KEEP_MS);
  kept.push(row);
  data.version = 1;
  data.accounts[accountId] = kept;
  save(data);
  return true;
}

/** Removes an account's readings (when the account is removed). */
function forget(accountId) {
  const data = load();
  if (!data.accounts[accountId]) return;
  delete data.accounts[accountId];
  save(data);
}

/** Readings of one account, oldest first: { t, p, reset, five, fiveReset }. */
function readingsOf(accountId) {
  const list = load().accounts[accountId];
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => Array.isArray(r) && num(r[0]) && num(r[1]) !== null && num(r[2]))
    .map((r) => ({ t: r[0], p: r[1], reset: r[2], five: num(r[3]), fiveReset: num(r[4]) }))
    .sort((a, b) => a.t - b.t);
}

// ---------- from readings to use over time ----------

/** Groups readings by weekly window (same reset time). Oldest first: [{ reset, readings }]. */
function windowsOf(readings) {
  const out = [];
  for (const r of readings) {
    let w = out.find((x) => Math.abs(x.reset - r.reset) < SAME_WINDOW);
    if (!w) out.push((w = { reset: r.reset, readings: [] }));
    w.readings.push(r);
  }
  return out.sort((a, b) => a.reset - b.reset);
}

/**
 * Turns readings into amounts used at a time: each reading adds what the weekly % grew since the previous
 * reading of the same window (the first reading of a window adds all of it). { t, inc, reset }.
 */
function eventsOf(readings) {
  const events = [];
  const first = readings.length ? readings[0].t : 0;
  for (const w of windowsOf(readings)) {
    let prev = 0;
    // Before the first reading of a window: its start, if history already ran then.
    let prevT = first <= w.reset - WEEK ? w.reset - WEEK : null;
    let prevR = null;
    for (const r of w.readings) {
      const inc = r.p - prev;
      // The growth goes to this reading's 5-hour session when that session began less than 5 hours after the
      // previous reading (no whole session can hide in between), or when it is small enough to fit in what this
      // session has used so far (a 5-hour session adds well under a third of its own % to the week). Otherwise
      // it may come from sessions without a reading, so it stays unsplit.
      const near = prevT !== null && r.fiveReset - FIVE_HOURS - prevT < FIVE_HOURS;
      const fits = prevT !== null && inc <= r.five * FITS_IN_SESSION;
      let fiveReset = r.fiveReset && r.five > 0 && (near || fits) ? r.fiveReset : null;
      // A new 5-hour window still at 0% has used nothing: the growth is the end of the session the previous
      // reading was in, when that session ended between the two readings.
      if (!(r.five > 0) && prevR && prevR.five > 0 && prevR.fiveReset && prevR.fiveReset <= r.t + MIN && r.t - prevR.t < FIVE_HOURS) {
        fiveReset = prevR.fiveReset;
      }
      if (inc > 0) events.push({ t: r.t, inc, reset: w.reset, fiveReset });
      prev = Math.max(prev, r.p);
      prevT = r.t;
      prevR = r;
    }
  }
  return events.sort((a, b) => a.t - b.t);
}

/**
 * The 5-hour sessions in the readings, oldest first: { start, end, peak } where end is the session's reset and
 * peak the highest 5-hour % seen. Readings whose reset times are within 10 minutes belong to the same session.
 */
function sessionsOf(readings) {
  const out = [];
  for (const r of readings) {
    if (!r.fiveReset || !(r.five > 0) || r.t > r.fiveReset) continue;
    let s = out.find((x) => Math.abs(x.end - r.fiveReset) < SAME_SESSION);
    if (!s) out.push((s = { start: r.fiveReset - FIVE_HOURS, end: r.fiveReset, peak: 0 }));
    s.peak = Math.max(s.peak, r.five);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Splits the use between from and to into sessions: [{ start, end, peak, value, total }] in time order, where value
 * is the part inside from..to and total the whole session's weekly %. Use that can't be given to a session is one
 * { unknown: true, value } entry at the end.
 */
function sessionParts(events, sessions, from, to) {
  const find = (e) => (e.fiveReset ? sessions.find((s) => Math.abs(s.end - e.fiveReset) < SAME_SESSION) : null);
  const parts = new Map();
  let unknown = 0;
  for (const e of events) {
    if (e.t < from || e.t >= to) continue;
    const s = find(e);
    if (!s) {
      unknown += e.inc;
      continue;
    }
    if (!parts.has(s)) parts.set(s, 0);
    parts.set(s, parts.get(s) + e.inc);
  }
  const totals = new Map();
  for (const e of events) {
    const s = find(e);
    if (s && parts.has(s)) totals.set(s, (totals.get(s) || 0) + e.inc);
  }
  const list = [...parts.entries()]
    .sort((a, b) => a[0].start - b[0].start)
    .map(([s, value]) => ({ start: s.start, end: s.end, peak: s.peak, value, total: totals.get(s) }));
  if (unknown > 0) list.push({ unknown: true, value: unknown });
  return list;
}

const sum = (arr) => arr.reduce((a, b) => a + b, 0);

const FAST_MIN_UP = 10;
const FAST_TIMES = 3;
const FAST_FRESH = 15 * MIN;
const USUAL_DAYS = 14;
const USUAL_MIN_HOURS = 5;

/**
 * Weekly use far above the usual pace: at least 10% of the week within about the last hour (comparing the newest
 * reading with one 45 to 90 minutes older, in the same week), at a rate at least 3 times the usual one. Usual =
 * weekly % per hour that had any use, over the two weeks before. Only with a fresh reading and at least 5 such
 * hours, otherwise null (never a guess). { used, times, runsOutAt } where runsOutAt is set when 100% would be
 * reached before the week resets.
 */
function fastUse(readings, now = Date.now()) {
  const last = readings[readings.length - 1];
  if (!last || now - last.t > FAST_FRESH) return null;
  const start = readings
    .filter((r) => Math.abs(r.reset - last.reset) < SAME_WINDOW && r.t <= last.t - 45 * MIN && r.t >= last.t - 90 * MIN)
    .pop();
  if (!start) return null;
  const up = last.p - start.p;
  if (up < FAST_MIN_UP) return null;
  const rate = up / ((last.t - start.t) / HOUR);
  const before = eventsOf(readings).filter((e) => e.t < start.t && e.t >= now - USUAL_DAYS * DAY);
  const hours = new Set(before.map((e) => Math.floor(e.t / HOUR))).size;
  if (hours < USUAL_MIN_HOURS) return null;
  const usual = sum(before.map((e) => e.inc)) / hours;
  if (!(usual > 0) || rate < FAST_TIMES * usual) return null;
  const out = last.t + ((100 - last.p) / rate) * HOUR;
  return { used: Math.floor(up), times: Math.round(rate / usual), runsOutAt: last.p < 100 && out < last.reset ? Math.round(out) : null };
}

/** The weekly windows that can be shown, newest first: the current one (even without readings yet), then older ones. */
function weekList(readings, now = Date.now()) {
  const wins = windowsOf(readings).map((w) => w.reset);
  if (!wins.length) return [];
  let current = wins[wins.length - 1];
  // The newest saved window has reset already: the current week starts where it ended.
  while (current <= now) current += WEEK;
  const list = wins.filter((r) => r <= now && Math.abs(r - current) >= SAME_WINDOW);
  return [current, ...list.reverse()];
}

const startOfDay = (t) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const addDays = (t, n) => {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
};

/**
 * The calendar days of a weekly window, as boundaries: [start, next midnight, …, reset]. The week rarely starts at
 * midnight, so the first and last days are part days (e.g. Sun from 16:30, then Sun until 16:30). A part of under
 * two hours joins the day next to it.
 */
function weekBounds(start, reset) {
  const b = [start];
  for (let t = addDays(startOfDay(start), 1); t < reset; t = addDays(t, 1)) b.push(t);
  b.push(reset);
  if (b.length > 2 && b[1] - b[0] < 2 * HOUR) b.splice(1, 1);
  if (b.length > 2 && b[b.length - 1] - b[b.length - 2] < 2 * HOUR) b.splice(b.length - 2, 1);
  return b;
}
const slotOf = (bounds, t) => {
  if (t < bounds[0]) return 0; // saved just before the window opened (clock drift)
  for (let i = 0; i < bounds.length - 1; i++) if (t < bounds[i + 1]) return i;
  return bounds.length - 2;
};

/** Use in each day of a window, from the events of that window. */
function slotValues(events, reset, bounds) {
  const values = Array(bounds.length - 1).fill(0);
  for (const e of events) if (Math.abs(e.reset - reset) < SAME_WINDOW) values[slotOf(bounds, e.t)] += e.inc;
  return values;
}

/** The weekly % at a time inside a window: the newest reading of that window at or before it. */
function valueAt(readings, reset, t) {
  let v = null;
  for (const r of readings) if (Math.abs(r.reset - reset) < SAME_WINDOW && r.t <= t) v = Math.max(v || 0, r.p);
  return v;
}

/**
 * The Week view: one bar per calendar day from one weekly reset to the next. offset 0 is the current week.
 * Returns null when nothing has been saved for this account yet.
 */
function weekView(readings, offset = 0, now = Date.now()) {
  const list = weekList(readings, now);
  if (!list.length) return null;
  const idx = Math.max(0, Math.min(offset, list.length - 1));
  const reset = list[idx];
  const start = reset - WEEK;
  const bounds = weekBounds(start, reset);
  const n = bounds.length - 1;
  const len = (i) => bounds[i + 1] - bounds[i];
  const current = idx === 0;
  const historyStart = readings[0].t;
  const events = eventsOf(readings);
  const values = slotValues(events, reset, bounds);
  const inWindow = readings.filter((r) => Math.abs(r.reset - reset) < SAME_WINDOW);
  const total = inWindow.length ? Math.max(...inWindow.map((r) => r.p)) : 0;
  const todayIdx = current ? slotOf(bounds, now) : n;
  const firstIdx = historyStart > start ? (historyStart >= reset ? n : slotOf(bounds, historyStart)) : 0;

  // Other weeks line up day by day when their days match this week's (same reset time).
  const daysOf = (r) => {
    const b = weekBounds(r - WEEK, r);
    return b.length === bounds.length ? slotValues(events, r, b) : null;
  };
  // Last week: the window that reset when this one opened.
  const prevReset = list.find((r) => Math.abs(r - (reset - WEEK)) < 2 * HOUR);
  const prevKnown = prevReset !== undefined && historyStart <= prevReset - WEEK + HOUR;
  const lastWeek = prevReset !== undefined && prevKnown ? daysOf(prevReset) : null;

  // Forecast: the average day so far, or the usual amount for each weekday once two full past weeks are saved
  // (from the start of the week when at least one full past week is saved).
  const elapsedDays = Math.max((now - start) / DAY, 1);
  const average = current ? total / elapsedDays : total / 7;
  const fullWeeks = list
    .slice(1)
    .filter((r) => r - WEEK >= historyStart - HOUR && Math.abs(r - reset) >= SAME_WINDOW)
    .slice(0, 4)
    .map(daysOf)
    .filter(Boolean);
  const pattern = fullWeeks.length ? Array.from({ length: n }, (_, i) => sum(fullWeeks.map((w) => w[i])) / fullWeeks.length) : null;
  // In the first 24 hours of the week there is no pace yet: one or more full past weeks give the forecast instead.
  const early = current && now - start < DAY && pattern !== null;
  const daily = early || fullWeeks.length >= 2 ? pattern : null;
  /** What a whole day is expected to hold, scaled to the day's length (the part days at each end are shorter). */
  const expect = (i) => (daily ? daily[i] : (average * len(i)) / DAY);
  const canForecast = current && (early || (now - start >= DAY && now - historyStart >= 2 * DAY));
  // What an early forecast is based on: last week, or the usual week (two or more past weeks); later it follows this week's pace.
  const basis = early ? (fullWeeks.length === 1 ? 'lastWeek' : 'usual') : 'pace';
  // The limit is reached once the % shows as 100%; nothing more can be used until the reset.
  const reached = total >= REACHED;
  const reachedAt = reached ? Math.min(...inWindow.filter((r) => r.p >= REACHED).map((r) => r.t)) : null;
  const predicted = Array(n).fill(null);
  let forecast = null;
  let limitFrom = null;
  if (current && reached) {
    forecast = { hitAt: null, end: 100, reached: true, reachedAt };
    limitFrom = todayIdx + 1;
  } else if (canForecast) {
    // Walk forward from now: the rest of today at the day's pace, then each predicted day,
    // never past 100%: the day the limit is hit gets only what is left, and the days after it nothing.
    let used = total;
    let hitAt = null;
    const todayRate = Math.max(daily ? daily[todayIdx] / len(todayIdx) : 0, average / DAY);
    const restToday = todayRate * (bounds[todayIdx + 1] - now);
    if (used + restToday >= 100 && todayRate > 0) hitAt = now + (100 - used) / todayRate;
    used = Math.min(100, used + restToday);
    if (used >= 100) limitFrom = todayIdx + 1;
    for (let i = todayIdx + 1; i < n; i++) {
      const p = Math.min(expect(i), 100 - used);
      if (hitAt === null && p > 0 && used + expect(i) >= 100) hitAt = bounds[i] + (p / expect(i)) * len(i);
      if (used >= 100) break;
      predicted[i] = p;
      used += p;
      if (used >= 100 && i + 1 < n) limitFrom = i + 1;
    }
    forecast = { hitAt, end: used, reached: false, reachedAt: null, basis };
  }

  // 5-hour sessions in each day; a session that crosses midnight is in both days, each with its own part.
  const weekEvents = events.filter((e) => Math.abs(e.reset - reset) < SAME_WINDOW);
  const sessions = sessionsOf(readings);
  const daySessions = bounds.slice(0, -1).map((b, i) => sessionParts(weekEvents, sessions, b, bounds[i + 1]));
  const inWeek = sessionParts(weekEvents, sessions, start, reset).filter((x) => !x.unknown);
  // How much of the week a full (100%) 5-hour session uses, from this week's sessions that reached at least 10%.
  const big = inWeek.filter((x) => x.peak >= 10);
  const fullSession = big.length >= 3 ? (sum(big.map((x) => x.total)) / sum(big.map((x) => x.peak))) * 100 : null;

  const slots = values.map((v, i) => {
    let kind = 'past';
    if (current && i === todayIdx) kind = 'today';
    else if (current && i > todayIdx) kind = limitFrom !== null && i >= limitFrom ? 'limit' : predicted[i] !== null ? 'future' : 'none';
    else if (i < firstIdx) kind = 'none';
    return {
      start: bounds[i],
      end: bounds[i + 1],
      // The part days at each end: the time the week starts or ends.
      part: len(i) < 22 * HOUR ? (i === 0 ? 'from' : 'until') : '',
      value: kind === 'future' || kind === 'none' || kind === 'limit' ? null : v,
      predicted: predicted[i],
      lastWeek: lastWeek ? lastWeek[i] : null,
      sessions: kind === 'future' || kind === 'none' || kind === 'limit' ? [] : daySessions[i],
      kind,
    };
  });
  const known = slots.filter((s) => s.value !== null);
  const most = known.length ? known.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  // Compared with last week at the same point of its week.
  let compare = null;
  if (current && prevReset !== undefined) {
    const sameTime = prevReset - WEEK + (now - start);
    const then = historyStart <= sameTime ? valueAt(readings, prevReset, sameTime) : null;
    if (then !== null) compare = total - then;
  }
  return {
    start,
    reset,
    bounds,
    current,
    total,
    slots,
    forecast,
    canForecast,
    firstDays: current && !canForecast && now - historyStart < 2 * DAY,
    // When the forecast starts: 24 hours into the week, and two days after history began (null once it can, or not this week).
    forecastFrom: current && !canForecast && !reached && Math.max(start + DAY, historyStart + 2 * DAY) < reset ? Math.max(start + DAY, historyStart + 2 * DAY) : null,
    average,
    most: most && most.value > 0 ? { start: most.start, end: most.end, value: most.value } : null,
    compare,
    sessionCount: inWeek.length,
    fullSession,
    hasPrev: idx < list.length - 1,
    hasNext: idx > 0,
    offset: idx,
  };
}

const hourStarts = (day) =>
  Array.from({ length: 25 }, (_, h) => {
    const d = new Date(day);
    d.setHours(h, 0, 0, 0);
    return d.getTime();
  });

/** The Day view: one bar per hour of a day (offset 0 is today), with the 5-hour windows that day. */
function dayView(readings, offset = 0, now = Date.now()) {
  if (!readings.length) return null;
  const historyDay = startOfDay(readings[0].t);
  const maxOffset = Math.max(0, Math.round((startOfDay(now) - historyDay) / DAY));
  const idx = Math.max(0, Math.min(offset, maxOffset));
  const day = addDays(startOfDay(now), -idx);
  const bounds = hourStarts(day);
  const events = eventsOf(readings);
  const hourly = (d) => {
    const b = hourStarts(d);
    const v = Array(24).fill(0);
    for (const e of events) {
      if (e.t < b[0] || e.t >= b[24]) continue;
      let h = 0;
      while (h < 23 && e.t >= b[h + 1]) h++;
      v[h] += e.inc;
    }
    return v;
  };
  const values = hourly(day);
  const today = idx === 0;
  // Coming hours today: the usual amount for that hour over the past days (at least two days saved).
  const pastDays = [];
  for (let k = 1; k <= 7; k++) {
    const d = addDays(day, -k);
    if (d >= historyDay) pastDays.push(hourly(d));
  }
  const nowHour = today ? bounds.findIndex((b, h) => h < 24 && now >= b && now < bounds[h + 1]) : 24;
  // Once the weekly limit is reached (shown as 100%), nothing more can be used until it resets: no coming hours.
  const last = readings[readings.length - 1];
  const atLimit = today && last.reset > now && last.p >= REACHED;
  const hours = values.map((v, h) => {
    const future = today && h > nowHour;
    const pred = future && !atLimit && pastDays.length >= 2 ? sum(pastDays.map((d) => d[h])) / pastDays.length : null;
    return {
      start: bounds[h],
      value: future ? null : bounds[h] < readings[0].t - HOUR ? null : v,
      predicted: pred && pred > 0 ? pred : null,
      kind: future ? (pred ? 'future' : 'none') : today && h === nowHour ? 'today' : 'past',
    };
  });
  // 5-hour windows that overlap this day.
  const windows = [];
  for (const r of readings) {
    if (!r.fiveReset || !(r.five > 0)) continue;
    const from = r.fiveReset - 5 * HOUR;
    if (r.fiveReset <= bounds[0] || from >= bounds[24]) continue;
    if (windows.some((w) => Math.abs(w.end - r.fiveReset) < 10 * MIN)) continue;
    windows.push({ start: from, end: r.fiveReset });
  }
  windows.sort((a, b) => a.start - b.start);
  // The day's sessions: started the day before (from), going on past midnight (continues), or running now.
  const sessions = sessionParts(events, sessionsOf(readings), bounds[0], bounds[24]).map((x) =>
    x.unknown ? x : { ...x, from: x.start < bounds[0], continues: x.end > bounds[24], now: x.start <= now && now < x.end }
  );
  const known = hours.filter((h) => h.value !== null);
  const most = known.length ? known.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  return {
    day,
    today,
    total: sum(values),
    hours,
    windows,
    sessions,
    most: most && most.value > 0 ? { start: most.start, value: most.value } : null,
    hasPrev: idx < maxOffset,
    hasNext: idx > 0,
    offset: idx,
  };
}

// ---------- models, from Claude Code's session files ----------

const FAMILIES = ['opus', 'sonnet', 'haiku', 'fable'];

/** "claude-opus-5-5" → "Opus 5.5", "claude-3-5-sonnet-20241022" → "Sonnet 3.5", "claude-sonnet-4-20250514" → "Sonnet 4". */
function modelName(id) {
  const raw = String(id || '').split('[')[0].trim();
  const parts = raw.replace(/^claude-/, '').split('-').filter((p) => p && !/^\d{8}$/.test(p));
  const fam = parts.find((p) => FAMILIES.includes(p));
  if (!fam) return raw || 'Other';
  const nums = parts.filter((p) => /^\d{1,2}$/.test(p));
  return `${fam[0].toUpperCase()}${fam.slice(1)}${nums.length ? ` ${nums.join('.')}` : ''}`;
}

/** Tokens of one reply: input, cache writes and output (cache reads are left out: they are a re-read of earlier text). */
function tokensOf(u) {
  if (!u || typeof u !== 'object') return 0;
  const one = (x) => (num(x.input_tokens) || 0) + (num(x.cache_creation_input_tokens) || 0) + (num(x.output_tokens) || 0);
  const top = one(u);
  if (top > 0 || !Array.isArray(u.iterations)) return top;
  return sum(u.iterations.filter((x) => x && typeof x === 'object').map(one));
}

/** Session files changed since `since`, under projects/ (two levels of subfolders for sub-agent files). No links followed. */
function sessionFiles(folder, since) {
  const root = path.join(folder, 'projects');
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) {
        try {
          if (fs.statSync(p).mtimeMs >= since) out.push(p);
        } catch {
          /* gone meanwhile */
        }
      }
    }
  };
  walk(root, 0);
  return out;
}

/**
 * Reads replies (time, model, tokens) from one file. Only lines with usage are parsed; text is never kept.
 * `keep(entrypoint, cwd)` picks lines by the app that wrote them ('claude-vscode', 'claude-desktop', 'cli', …).
 */
function readReplies(file, from, to, seen, keep = () => true) {
  return new Promise((resolve) => {
    const replies = [];
    let stream;
    try {
      stream = fs.createReadStream(file, { encoding: 'utf8' });
    } catch {
      return resolve(replies);
    }
    stream.on('error', () => resolve(replies));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        return;
      }
      const m = o && o.type === 'assistant' && o.message;
      if (!m || typeof m.model !== 'string' || m.model.startsWith('<')) return;
      if (!keep(typeof o.entrypoint === 'string' ? o.entrypoint : '', typeof o.cwd === 'string' ? o.cwd : '')) return;
      const t = ms(o.timestamp);
      if (!t || t < from || t >= to) return;
      const tokens = tokensOf(m.usage);
      if (!tokens) return;
      // A reply can be written several times while it streams: count each message once, with its largest count.
      const key = `${m.id || ''}:${o.requestId || ''}`;
      if (m.id && seen.has(key)) {
        const r = seen.get(key);
        r.tokens = Math.max(r.tokens, tokens);
        return;
      }
      const r = { t, model: modelName(m.model), tokens };
      if (m.id) seen.set(key, r);
      replies.push(r);
    });
    rl.on('close', () => resolve(replies));
  });
}

/**
 * The Models view for one weekly window (its day boundaries from weekBounds): each day's tokens split by model (top three by name, the rest as Others),
 * and each model's share of the week. `sources` is the account's Claude folder, or a list of
 * { folder, only?: [entrypoints], skip?: [entrypoints] } when sessions in a folder belong to different accounts.
 */
async function modelsView(sources, bounds) {
  const start = bounds[0];
  const reset = bounds[bounds.length - 1];
  const seen = new Map();
  const replies = [];
  for (const src of typeof sources === 'string' ? [{ folder: sources }] : sources) {
    for (const f of sessionFiles(src.folder, start)) replies.push(...(await readReplies(f, start, reset, seen, (entry, cwd) => belongs(src, entry, f, cwd).mine)));
  }
  const total = sum(replies.map((r) => r.tokens));
  const byModel = new Map();
  for (const r of replies) byModel.set(r.model, (byModel.get(r.model) || 0) + r.tokens);
  const ranked = [...byModel.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 3).map(([name]) => name);
  const others = ranked.slice(3);
  const models = ranked.slice(0, 3).map(([name, t]) => ({ name, share: total ? (t / total) * 100 : 0 }));
  if (others.length) models.push({ name: `Others (${others.length})`, share: total ? (sum(others.map((o) => o[1])) / total) * 100 : 0, others: true });
  const days = bounds.slice(0, -1).map((b) => ({ start: b, parts: Array(models.length).fill(0) }));
  for (const r of replies) {
    const i = slotOf(bounds, r.t);
    const m = top.indexOf(r.model);
    const k = m >= 0 ? m : models.length - 1;
    days[i].parts[k] += total ? (r.tokens / total) * 100 : 0;
  }
  return { total, models, days };
}

module.exports = {
  setFile,
  record,
  forget,
  readingsOf,
  windowsOf,
  eventsOf,
  sessionsOf,
  sessionParts,
  fastUse,
  weekList,
  weekView,
  weekBounds,
  dayView,
  modelsView,
  sessionFiles,
  modelName,
  tokensOf,
  WEEK,
  DAY,
  HOUR,
};
