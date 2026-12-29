// The key under the side panel's Usage chart: it names only the kinds of blocks the chart shows. Run: npm test
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const DAY = 86400000, now = new Date(2026, 11, 23, 15).getTime(), start = new Date(2026, 11, 21).getTime();
const app = { innerHTML: '', addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
const on = {};
const window = { addEventListener: (t, f) => (on[t] = f), ICONS: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'media', 'usage.js'), 'utf8'), {
  window, acquireVsCodeApi: () => ({ postMessage() {} }),
  document: { getElementById: () => app, body: { classList: { add() {} } }, addEventListener() {} },
});
const session = (value, peak) => ({ start: start + DAY / 2, end: start + DAY / 2 + 5 * 3600000, value, total: value, peak });
const stray = (value) => ({ unknown: true, value });
const slot = (i, o) => ({ start: start + i * DAY, end: start + (i + 1) * DAY, ...o });
const week = (slots, over = {}) => ({ current: true, offset: 0, start, reset: start + 7 * DAY, total: 30, slots, forecast: { end: 60 }, ...over });
const show = (o) => {
  on.message({ data: { type: 'state', anySignedIn: true, now, accounts: [], account: { id: 'a', label: 'Work', signedIn: true }, view: 'week', ...o } });
  const key = /<ul class="chart-key"[\s\S]*?<\/ul>/.exec(app.innerHTML);
  assert(!/ style="/.test(app.innerHTML));
  return key ? [...key[0].matchAll(/<\/span>([^<]+)<\/li>/g)].map((m) => m[1]) : [];
};
const past = (sessions) => slot(0, { kind: 'past', value: 12, sessions });
const ahead = slot(4, { kind: 'future', predicted: 8 });
assert.deepStrictEqual(show({ week: week([past([session(8, 60), stray(4)]), ahead]) }), ['Session', 'No session', 'Prediction']);
assert.deepStrictEqual(show({ week: week([past([session(12, 60)])], { current: false, offset: 1 }) }), ['Session'], 'an earlier week has no prediction');
assert.deepStrictEqual(show({ week: week([past([]), ahead]) }), ['Used', 'Prediction'], 'a plan without a 5-hour limit has whole bars');
const hours = [{ start, kind: 'past', value: 3 }, { start: start + 3600000, kind: 'future', predicted: 2 }];
assert.deepStrictEqual(show({ view: 'day', day: { day: start, today: true, offset: 0, total: 3, hours, windows: [{ start, end: start + 5 * 3600000 }] }, week: week([past([])]) }), ['Used', 'Session', 'Prediction']);
assert.deepStrictEqual(show({ view: 'day', day: { day: start, offset: 2, total: 0, hours: [{ start, kind: 'none' }], windows: [] }, week: null }), [], 'nothing to explain, no key');
// One card under the chart: the figures and the prediction, and it opens the dashboard.
const cardOf = (o) => (show(o), /<button type="button" class="dash-card" data-act="details">[\s\S]*?<\/button>/.exec(app.innerHTML)[0]);
const words = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const soFar = [past([session(12, 60)]), ahead];
assert.strictEqual(words(cardOf({ week: week(soFar) })), '30% used this week About 60% when it resets Open the Usage dashboard Dashboard');
assert(cardOf({ week: week(soFar) }).includes('data-tip="At this pace you’ll be at about 60% when the week resets."'), 'the whole sentence is the tooltip');
assert(/100% Sat around 3 pm/.test(cardOf({ week: week(soFar, { forecast: { end: 100, hitAt: new Date(2026, 11, 26, 15).getTime() } }) })));
assert(/Resets Mon 12:00 am/.test(cardOf({ week: week(soFar, { total: 100, forecast: { reached: true, reachedAt: now - 3600000 } }) })));
assert(/^30% used that week Open/.test(words(cardOf({ week: week(soFar, { current: false, offset: 1 }) }))), 'an earlier week has only its total');
assert(/^3% of the weekly limit Open/.test(words(cardOf({ view: 'day', day: { day: start, today: true, offset: 0, total: 3, hours, windows: [] }, week: week(soFar) }))));
assert.strictEqual((app.innerHTML.match(/data-act="details"/g) || []).length, 1);
console.log('PASS the card under the chart shows the figures and opens the dashboard');
console.log('PASS the key under the Usage chart names only what the chart shows');
