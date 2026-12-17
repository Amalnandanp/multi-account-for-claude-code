// history.js: saved readings, the Week and Day views built from them, and model use from session files. Run: npm test
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const h = require(path.join(__dirname, '..', 'src', 'history.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'history-'));
h.setFile(path.join(tmp, 'history.json'));
const { DAY, HOUR, WEEK } = h;
const iso = (t) => new Date(t).toISOString();
const usage = (t, p, reset, five = 10, fiveReset = t + 2 * HOUR) => ({
  fetchedAt: t,
  limits: [{ kind: 'session', percent: five, resetsAt: iso(fiveReset) }, { kind: 'weekly_all', percent: p, resetsAt: iso(reset) }],
});
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, `${msg}: ${a} vs ${b}`);

// --- saving readings ---
const now = Date.UTC(2026, 11, 10, 12, 0, 0);
const reset = now + 2.5 * DAY;
const start = reset - WEEK;
assert.ok(h.record('a', usage(now - 3 * HOUR, 5, reset), now));
assert.ok(!h.record('a', usage(now - 3 * HOUR, 6, reset), now), 'the same saved copy is not added twice');
assert.ok(!h.record('a', { fetchedAt: now, limits: [] }, now), 'no weekly limit, nothing saved');
assert.ok(!h.record('a', usage(now - 11 * WEEK, 5, reset), now), 'older than the newest reading');
assert.strictEqual(h.readingsOf('a').length, 1);
assert.strictEqual((fs.statSync(path.join(tmp, 'history.json')).mode & 0o777).toString(8), '600', 'only you can read the file');
h.forget('a');
assert.strictEqual(h.readingsOf('a').length, 0, 'removing an account removes its readings');
console.log('PASS readings are saved once per saved copy, privately, and removed with the account');

// --- Week view ---
// Times are set from local midnights so the calendar days are the same in any time zone.
const day0 = new Date(2026, 11, 10).getTime(); // today, local midnight
const at = (d, hr) => new Date(2026, 11, 10 + d, hr).getTime();
const wnow = at(0, 12);
const wreset = at(3, 6); // the week runs from 06:00 four days ago to 06:00 in three days
const wstart = wreset - WEEK;
assert.strictEqual(wstart, at(-4, 6));
const b = h.weekBounds(wstart, wreset);
assert.deepStrictEqual(b, [at(-4, 6), at(-3, 0), at(-2, 0), at(-1, 0), day0, at(1, 0), at(2, 0), at(3, 0), wreset], 'calendar days, with part days at each end');
assert.deepStrictEqual(h.weekBounds(at(-4, 23), at(3, 23)).length, 8, 'a part day under two hours joins the next day');
// One reading in the evening of each day: 8, +3, +14, +18, then today +9 = 52%.
[8, 11, 25, 43].forEach((p, i) => h.record('w', usage(at(-4 + i, 20), p, wreset), wnow));
h.record('w', usage(at(0, 11), 52, wreset), wnow);
let w = h.weekView(h.readingsOf('w'), 0, wnow);
assert.deepStrictEqual(w.slots.slice(0, 5).map((s) => s.value), [8, 3, 14, 18, 9], 'each day holds what was used on that calendar day');
assert.deepStrictEqual(w.slots.map((s) => s.kind), ['past', 'past', 'past', 'past', 'today', 'future', 'future', 'future']);
assert.deepStrictEqual([w.slots[0].part, w.slots[7].part], ['from', 'until']);
assert.strictEqual(w.total, 52);
near(w.average, 52 / 4.25, 'average per day');
assert.strictEqual(w.most.value, 18);
assert.ok(w.canForecast && w.forecast && w.forecast.hitAt === null, 'this pace stays under the limit');
near(w.forecast.end, 52 + (w.average * (wreset - wnow)) / DAY, 'where the week ends at this pace');
near(w.slots[7].predicted, w.average / 4, 'the last part day (6 hours) expects a quarter of a day');
assert.ok(!w.hasPrev && !w.hasNext);
console.log('PASS Week: one bar per calendar day, average, most used day and the end-of-week forecast');

h.record('w', usage(at(0, 11) + HOUR / 2, 90, wreset), wnow);
w = h.weekView(h.readingsOf('w'), 0, wnow);
assert.ok(w.forecast.hitAt > wnow && w.forecast.hitAt < wreset, 'a fast week reaches 100% before the reset');
assert.ok(w.forecast.end <= 100, 'the forecast never goes past 100%');
assert.deepStrictEqual(w.slots.slice(5).map((s) => s.kind), ['limit', 'limit', 'limit'], 'days after the limit is hit get no predicted bars');
assert.ok(w.slots.every((s) => s.predicted === null || s.predicted > 0));
console.log('PASS Week: the forecast says when 100% is reached and predicts nothing after it');

// 99.8% shows as 99% (rounded down); the limit counts as reached at 100%, from the first reading at that level.
h.record('w', usage(at(0, 11) + 40 * 60000, 99.8, wreset), wnow);
h.record('w', usage(at(0, 11) + 50 * 60000, 100, wreset), wnow);
w = h.weekView(h.readingsOf('w'), 0, wnow);
assert.ok(w.forecast.reached && w.forecast.hitAt === null, 'a limit shown as 100% is reached, not predicted');
assert.strictEqual(w.forecast.reachedAt, at(0, 11) + 50 * 60000, 'reached at the first reading that shows 100%');
assert.deepStrictEqual(w.slots.slice(5).map((s) => [s.kind, s.predicted]), [['limit', null], ['limit', null], ['limit', null]], 'no bars for the days until the reset');
console.log('PASS Week: a limit shown as 100% is reached, with the time it was reached');

// 5-hour sessions: each day's use split by session; one crossing midnight is in both days and counts once.
{
  const rec = (d, hr, mi, p, five, fd, fhr, fmi = 0) => h.record('s', usage(at(d, hr) + mi * 60000, p, wreset, five, at(fd, fhr) + fmi * 60000), wnow);
  rec(-3, 9, 0, 1, 5, -3, 14); // the first reading ever: what came before can't be split
  rec(-3, 10, 0, 3, 20, -3, 14); // session A (9:00 am – 2:00 pm): +2
  rec(-3, 13, 0, 6, 40, -3, 14); // A: +3
  rec(-3, 15, 0, 8, 15, -3, 20); // session B (3:00 pm – 8:00 pm): +2
  rec(-3, 19, 0, 11, 35, -3, 20); // B: +3
  rec(-3, 23, 30, 12, 10, -2, 4, 30); // session C (11:30 pm – 4:30 am): +1 before midnight
  rec(-2, 1, 0, 14, 30, -2, 4, 30); // C: +2 after midnight
  rec(-1, 20, 0, 30, 12, -1, 22); // 43 hours later, +16 is far more than a 12% session can add: not split
  const sw = h.weekView(h.readingsOf('s'), 0, wnow);
  const brief = (list) => list.map((x) => (x.unknown ? ['?', x.value] : [x.peak, x.value, x.total]));
  assert.deepStrictEqual(brief(sw.slots[1].sessions), [[40, 5, 5], [35, 5, 5], [30, 1, 3], ['?', 1]], 'A, B, the evening part of C, and the first reading unsplit');
  assert.deepStrictEqual(brief(sw.slots[2].sessions), [[30, 2, 3]], 'the rest of C after midnight');
  assert.deepStrictEqual(brief(sw.slots[3].sessions), [['?', 16]], 'growth after a long gap that no session can explain stays unsplit');
  assert.strictEqual(sw.sessionCount, 3, 'a session over midnight counts once');
  near(sw.fullSession, (13 / 105) * 100, 'a full session, from sessions that reached 10% or more');
  const d1 = h.dayView(h.readingsOf('s'), 3, wnow);
  assert.deepStrictEqual(d1.sessions.filter((x) => !x.unknown).map((x) => [x.peak, x.from, x.continues]), [[40, false, false], [35, false, false], [30, false, true]]);
  const d2 = h.dayView(h.readingsOf('s'), 2, wnow);
  assert.deepStrictEqual(d2.sessions.map((x) => [x.value, x.total, x.from]), [[2, 3, true]], 'the next day shows where the session came from');
  // A morning reading after a quiet night joins its session when the growth fits in that session's own %.
  h.record('s', usage(at(0, 9), 31, wreset, 8, at(0, 13)), wnow);
  assert.deepStrictEqual(brief(h.weekView(h.readingsOf('s'), 0, wnow).slots[4].sessions), [[8, 1, 1]]);
  // Just after a session ends, the next window still reads 0%: the growth is the end of the session that ended.
  h.record('s', usage(at(0, 12, 50) - 2 * 60 * 60000 + 50 * 60000, 33, wreset, 20, at(0, 13)), wnow); // 11:40, +2 to the 9:00 session
  h.record('s', usage(at(0, 11) + 26 * 60000 + 2 * 60 * 60000, 33.5, wreset, 0, at(0, 18)), at(0, 14)); // 13:26, new window at 0%
  const after = h.weekView(h.readingsOf('s'), 0, at(0, 14)).slots[4].sessions;
  assert.deepStrictEqual(brief(after), [[20, 3.5, 3.5]], 'growth read at 0% goes to the session that just ended');
  console.log('PASS Sessions: each day split by 5-hour session, over midnight counted once, unknown use left unsplit');
}

// Use before the reset time on a calendar day belongs to that day (here: today at 10:00, the week reset at 16:30 yesterday).
h.forget('w');
const r2 = at(6, 16) + 30 * 60000;
h.record('m', usage(at(0, 10), 4.5, r2), at(0, 18));
w = h.weekView(h.readingsOf('m'), 0, at(0, 18));
assert.strictEqual(w.slots[1].kind, 'today');
assert.strictEqual(w.slots[1].value, 4.5, 'today shows what was used today');
h.forget('m');
console.log('PASS Week: a day shows its own use when the week resets in the afternoon');

// First days: history began yesterday, so earlier days are unknown and no forecast yet.
h.record('n', usage(wnow - 20 * HOUR, 20, wreset), wnow);
h.record('n', usage(wnow - HOUR, 30, wreset), wnow);
w = h.weekView(h.readingsOf('n'), 0, wnow);
assert.deepStrictEqual(w.slots.map((s) => s.kind), ['none', 'none', 'none', 'past', 'today', 'none', 'none', 'none']);
assert.ok(w.firstDays && !w.forecast, 'no forecast before two days of history');
console.log('PASS Week: in the first days, unknown days stay empty and the forecast waits');
assert.strictEqual(w.forecastFrom, wnow - 20 * HOUR + 2 * DAY, 'the forecast starts two days after history began');

// Early in the week: the forecast starts 24 hours in, or at once from a full past week.
{
  const er = at(7, 6); // this week runs from 06:00 today
  const enow = at(0, 9);
  h.record('e', usage(at(-3, 20), 5, at(0, 6)), enow); // history began partway through last week
  h.record('e', usage(at(0, 8), 2, er), enow);
  let ew = h.weekView(h.readingsOf('e'), 0, enow);
  assert.ok(!ew.forecast, 'no pace in the first 24 hours');
  assert.strictEqual(ew.forecastFrom, at(1, 6), 'with no full past week, the forecast starts 24 hours into the week');
  h.forget('e');
  // A full past week: 07:00 on its first day, then one reading each evening.
  [1, 4, 4, 10, 12, 12, 15].forEach((p, i) => h.record('e', usage(at(-7 + i, i ? 20 : 7), p, at(0, 6)), enow));
  h.record('e', usage(at(0, 8), 2, er), enow);
  ew = h.weekView(h.readingsOf('e'), 0, enow);
  const last = h.weekView(h.readingsOf('e'), 1, enow).slots.map((s) => s.value);
  assert.ok(ew.forecast && ew.forecast.basis === 'lastWeek' && ew.forecastFrom === null, 'one full past week gives a forecast at once');
  ew.slots.slice(1).forEach((s, i) => near(s.predicted, last[i + 1], `day ${i + 1} expects what last week used that day`));
  h.forget('e');
}
console.log('PASS Week: the forecast says when it starts, and uses a full past week in the first 24 hours');

// Last week: compared at the same point of its week, and ‹ goes back to it.
h.forget('n');
const prev = wreset - WEEK;
h.record('c', usage(prev - WEEK + 2 * HOUR, 1, prev), wnow);
h.record('c', usage(prev - WEEK + (wnow - wstart) - HOUR, 30, prev), wnow);
h.record('c', usage(prev - 2 * HOUR, 60, prev), wnow);
h.record('c', usage(wnow - HOUR, 40, wreset), wnow);
w = h.weekView(h.readingsOf('c'), 0, wnow);
near(w.compare, 10, 'ten points more than last week by now');
assert.ok(w.hasPrev);
const last = h.weekView(h.readingsOf('c'), 1, wnow);
assert.strictEqual(last.total, 60);
assert.ok(!last.current && last.hasNext && last.slots.every((s) => s.kind === 'past'));
console.log('PASS Week: compared with last week, and a past week can be shown');

// --- Day view ---
h.forget('c');
const midnight = new Date(now);
midnight.setHours(0, 0, 0, 0);
const t0 = midnight.getTime();
const dnow = t0 + 11 * HOUR + 30 * 60000;
h.record('d', usage(t0 - 2 * DAY, 1, reset), dnow);
h.record('d', usage(t0 + 9 * HOUR + 5 * 60000, 3, reset, 20, t0 + 13 * HOUR), dnow);
h.record('d', usage(t0 + 9 * HOUR + 40 * 60000, 4.5, reset, 30, t0 + 13 * HOUR), dnow);
h.record('d', usage(t0 + 11 * HOUR + 10 * 60000, 6, reset, 50, t0 + 13 * HOUR), dnow);
const d = h.dayView(h.readingsOf('d'), 0, dnow);
near(d.hours[9].value, 3.5, '9–10 holds both readings');
near(d.hours[11].value, 1.5, '11–12');
near(d.total, 5, 'today');
assert.strictEqual(d.hours[11].kind, 'today');
assert.strictEqual(d.windows.length, 1, 'one 5-hour window');
assert.strictEqual(d.windows[0].start, t0 + 8 * HOUR);
assert.ok(d.hasPrev && !d.hasNext);
console.log('PASS Day: one bar per hour, and the 5-hour windows of the day');

// Day at the weekly limit: past days give usual hours, but nothing is predicted once the week shows 100%.
for (let k = 3; k >= 1; k--) h.record('f', usage(t0 - k * DAY + 15 * HOUR, 20 * (4 - k) / 4, reset), dnow);
h.record('f', usage(t0 + 9 * HOUR, 60, reset), dnow);
assert.ok(h.dayView(h.readingsOf('f'), 0, dnow).hours.some((x) => x.kind === 'future'), 'usual hours before the limit');
h.record('f', usage(t0 + 10 * HOUR, 100, reset), dnow);
const full = h.dayView(h.readingsOf('f'), 0, dnow);
assert.ok(!full.hours.some((x) => x.kind === 'future' || x.predicted), 'no usual hours at the limit');
console.log('PASS Day: no predicted hours once the weekly limit is reached');

// --- models ---
assert.strictEqual(h.modelName('claude-opus-5-5'), 'Opus 5.5');
assert.strictEqual(h.modelName('claude-opus-4-5-20251101'), 'Opus 4.5');
assert.strictEqual(h.modelName('claude-3-5-sonnet-20241022'), 'Sonnet 3.5');
assert.strictEqual(h.modelName('claude-sonnet-4-20250514[1m]'), 'Sonnet 4');
assert.strictEqual(h.tokensOf({ input_tokens: 0, output_tokens: 0, iterations: [{ input_tokens: 2, output_tokens: 8, cache_read_input_tokens: 99 }] }), 10);
const folder = path.join(tmp, 'acct');
fs.mkdirSync(path.join(folder, 'projects', 'p', 'sess', 'subagents'), { recursive: true });
const reply = (id, model, out, t, extra = {}) =>
  JSON.stringify({ type: 'assistant', timestamp: iso(t), requestId: `r${id}`, message: { id, model, usage: { input_tokens: 0, output_tokens: out }, content: [{ type: 'text', text: 'secret' }] }, ...extra });
fs.writeFileSync(
  path.join(folder, 'projects', 'p', 'a.jsonl'),
  [
    reply('m1', 'claude-opus-5-5', 50, start + HOUR),
    reply('m1', 'claude-opus-5-5', 60, start + HOUR), // the same reply written again while streaming
    reply('m2', 'claude-sonnet-5-5', 30, start + DAY + HOUR),
    JSON.stringify({ type: 'user', timestamp: iso(start + HOUR), message: { content: 'usage' } }),
    reply('m3', 'claude-opus-5-5', 999, start - HOUR), // before this week
    'not json',
  ].join('\n')
);
fs.writeFileSync(path.join(folder, 'projects', 'p', 'sess', 'subagents', 'b.jsonl'), [reply('m4', 'claude-haiku-5-5', 5, start + DAY), reply('m5', 'claude-fable-5-2', 3, start + DAY), reply('m6', '<synthetic>', 40, start + DAY)].join('\n'));
h.modelsView(folder, h.weekBounds(start, reset)).then((m) => {
  assert.strictEqual(m.total, 98, 'each reply once, with its largest count; other weeks and synthetic replies left out');
  assert.deepStrictEqual(m.models.map((x) => x.name), ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Others (1)']);
  near(m.models[0].share, (60 / 98) * 100, 'Opus share');
  const bs = h.weekBounds(start, reset);
  const dayOf = (t) => bs.findIndex((x, i) => t >= x && t < bs[i + 1]);
  assert.strictEqual(m.days.length, bs.length - 1, 'one entry per calendar day of the week');
  const sumDay = (t) => m.days[dayOf(t)].parts.reduce((a, b) => a + b, 0);
  near(sumDay(start + DAY) + (dayOf(start + DAY) === dayOf(start + DAY + HOUR) ? 0 : sumDay(start + DAY + HOUR)), (38 / 98) * 100, 'the replies a day later');
  assert.ok(!JSON.stringify(m).includes('secret'), 'no text is kept');
  console.log('PASS Models: tokens per model and day from session files, nothing else kept');
  // Sessions of the Claude desktop app (entrypoint claude-desktop) in the default folder can belong to another account.
  const other = path.join(tmp, 'other');
  fs.mkdirSync(path.join(other, 'projects', 'q'), { recursive: true });
  fs.writeFileSync(
    path.join(other, 'projects', 'q', 'c.jsonl'),
    [reply('d1', 'claude-opus-5-5', 7, start + HOUR, { entrypoint: 'claude-desktop' }), reply('d2', 'claude-opus-5-5', 11, start + HOUR, { entrypoint: 'claude-vscode' })].join('\n')
  );
  return Promise.all([
    h.modelsView([{ folder: other, skip: ['claude-desktop'] }], h.weekBounds(start, reset)),
    h.modelsView([{ folder }, { folder: other, only: ['claude-desktop'] }], h.weekBounds(start, reset)),
  ]);
}).then(([own, desk]) => {
  assert.strictEqual(own.total, 11, 'desktop app sessions left out of the folder\'s own account');
  assert.strictEqual(desk.total, 98 + 7, 'and added to the account the desktop app is signed in as');
  console.log('PASS Models: desktop app sessions count for the account it is signed in as');
  fs.rmSync(tmp, { recursive: true, force: true });
});

// fastUse(): weekly use far above the usual pace, only when sure.
{
  const now = Date.UTC(2026, 11, 17, 15), reset = now + 3 * DAY, R = (t, p) => ({ t, p, reset, five: 10, fiveReset: t + HOUR });
  // Usual: 1% per hour of use over 8 earlier hours (one reading per hour), then 15% in the last hour.
  const usual = Array.from({ length: 9 }, (_, i) => R(now - 2 * DAY + i * HOUR, 20 + i));
  const fast = usual.concat(R(now - 61 * 60000, 30), R(now - 2 * 60000, 45));
  const f = h.fastUse(fast, now);
  assert.ok(f && f.used === 15 && f.times >= 3, 'fast use found: 15% in an hour, many times the usual');
  assert.ok(f.runsOutAt && f.runsOutAt < reset, 'says when 100% would be reached before the reset');
  assert.strictEqual(h.fastUse(usual.concat(R(now - 61 * 60000, 30), R(now - 2 * 60000, 36)), now), null, 'under 10% in the hour: nothing');
  assert.strictEqual(h.fastUse(fast, now + 30 * 60000), null, 'no fresh reading: nothing');
  assert.strictEqual(h.fastUse(fast.slice(6), now), null, 'too little history to know the usual pace: nothing');
  const busy = Array.from({ length: 9 }, (_, i) => R(now - 2 * DAY + i * HOUR, i * 6)).concat(R(now - 61 * 60000, 60), R(now - 2 * 60000, 72));
  assert.strictEqual(h.fastUse(busy, now), null, 'fast, but not 3 times the usual: nothing');
  console.log('PASS fast use: 10% in an hour at 3 times the usual pace, only with fresh readings and enough history');
}
