// Every Claude plan: its name, and which limits show. Ultra (once called Max 20x) has no 5-hour limit. Run: npm test
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), Module = require('module'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'extension.js');
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-home-'));
const stub = { workspace: { getConfiguration: () => ({ get: () => undefined, inspect: () => ({}) }) }, window: { state: { focused: true } }, env: { appName: 'Visual Studio Code' }, extensions: { getExtension: () => undefined }, commands: { executeCommand: () => Promise.resolve() } };
const load = Module._load;
Module._load = function (r, ...a) { return r === 'vscode' ? stub : load.call(this, r, ...a); };
const m = new Module(SRC, null);
m.filename = SRC;
m.paths = Module._nodeModulePaths(path.dirname(SRC));
m._compile(`${fs.readFileSync(SRC, 'utf8')}\nmodule.exports.__t={planName,accountInfo,usageOf,cardUsage,topLimit,statusUsage,noLimitsNote,canUse,resetAlerts,resetName,loginState};`, SRC);
const { planName, accountInfo, usageOf, cardUsage, topLimit, statusUsage, noLimitsNote, resetAlerts, resetName, loginState } = m.exports.__t;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-'));
const acc = { id: 'x', label: 'X', configDir: dir };
const at = (h) => new Date(Date.now() + h * 36e5).toISOString();
let n = 0;
const write = (type, tier, limits, more = {}) => {
  const f = path.join(dir, '.claude.json');
  fs.writeFileSync(f, JSON.stringify({ oauthAccount: { emailAddress: 'a@example.com', accountUuid: 'u', organizationType: type, organizationRateLimitTier: tier }, cachedUsageUtilization: { fetchedAtMs: Date.now(), utilization: { limits, ...more } } }));
  const t = new Date(Date.now() + ++n * 1000);
  fs.utimesSync(f, t, t);
  const info = accountInfo(acc);
  return { info, usage: usageOf(acc, info), card: cardUsage(acc, info) };
};
const session = (percent, resets_at) => ({ kind: 'session', percent, resets_at });
const week = { kind: 'weekly_all', percent: 40, resets_at: at(70) };
const fable = { kind: 'weekly_scoped', percent: 60, resets_at: at(70), scope: { model: { id: null, display_name: 'Fable' }, surface: null } };

for (const [type, tier, name] of [
  ['claude_pro', 'default_claude_ai', 'Pro'],
  ['claude_max', 'default_claude_max_5x', 'Max'],
  ['claude_max', '', 'Max'],
  ['claude_max', 'default_claude_max_20x', 'Ultra'],
  ['claude_ultra', '', 'Ultra'],
  ['claude_team', 'default_claude_max_20x', 'Team'],
  ['claude_enterprise', 'x', 'Enterprise'],
  ['claude_free', '', 'Free'],
]) assert.strictEqual(write(type, tier, []).info.plan, name, `${type} ${tier}`);
assert.strictEqual(planName('max', 'max_20x'), 'Ultra', 'from claude auth status');
assert.strictEqual(planName('max', 'max'), 'Max');
console.log('PASS every plan has its own name; Ultra is told from Max by its tier');

const ULTRA = ['claude_max', 'default_claude_max_20x'];
for (const limits of [[week, fable], [session(0, null), week, fable]]) {
  const { usage, card } = write(...ULTRA, limits);
  assert(card.five === null && card.weekly.percent === 40, 'Ultra: the weekly limit only');
  assert.deepStrictEqual(usage.limits.map((l) => l.label), ['Current week (all models)', 'Current week (Fable)']);
  assert.strictEqual(statusUsage(topLimit(usage)), 'Fable week 60%');
}
const old = write(...ULTRA, undefined, { five_hour: null, seven_day: { utilization: 40, resets_at: at(70) } });
assert(old.card.five === null && old.card.weekly.percent === 40, 'the older form of the saved numbers');
assert.strictEqual(write(...ULTRA, [session(30, at(2)), week]).card.five.percent, 30, 'an Ultra account with a temporary limit shows it');
for (const type of ['claude_pro', 'claude_max', 'claude_team', 'claude_enterprise']) assert.strictEqual(write(type, '', [session(0, null), week]).card.five.percent, 0, `${type}: a session that has not started still shows`);
console.log('PASS Ultra shows no 5-hour limit unless Claude Code gives one; other plans keep it');

// Every mix of limits a plan can have, through the card's own drawing code.
const names = (c) => c && [c.five && 'five', c.weekly && 'weekly', ...c.others.map((l) => l.name)].filter(Boolean);
const teamWeek = { kind: 'team_weekly', percent: 100, resets_at: at(50) };
const teamDay = { kind: 'team_daily', percent: 80, resets_at: at(5) };
for (const [who, type, limits, want] of [
  ['Free, session only', 'claude_free', [session(20, at(2))], ['five']],
  ['Pro', 'claude_pro', [session(20, at(2)), week], ['five', 'weekly']],
  ['Max with Fable', 'claude_max', [session(20, at(2)), week, fable], ['five', 'weekly', 'Weekly Fable limit']],
  ['Team with shared limits', 'claude_team', [session(20, at(2)), week, teamWeek, teamDay], ['five', 'weekly', 'Weekly team limit', 'Team daily limit']],
  ['Enterprise with seats', 'claude_enterprise', [session(20, at(2)), week, fable], ['five', 'weekly', 'Weekly Fable limit']],
  ['only a model limit', 'claude_enterprise', [fable], ['Weekly Fable limit']],
  ['billed by use', 'claude_enterprise', [], null],
]) assert.deepStrictEqual(names(write(type, '', limits).card), want, who);
let r = write('claude_enterprise', '', []);
assert.strictEqual(noLimitsNote(acc, r.info), 'Claude Code gives no usage limits for this plan.');
r = write('claude_pro', '', [week]);
assert.strictEqual(noLimitsNote(acc, r.info), '');
loginState.set('x', { signedInWith: { value: 'API key' } });
assert(/Claude subscriptions/.test(noLimitsNote(acc, r.info)), 'an API key has no plan limits');
loginState.delete('x');
const full = [{ ...fable, percent: 100 }, { ...fable, percent: 100, scope: { model: { display_name: 'Opus' } } }, teamDay];
const { record } = resetAlerts({}, write('claude_max', '', full).usage.limits);
assert.deepStrictEqual(Object.keys(record).map(resetName), ['weekly Fable limit', 'weekly Opus limit'], 'two model limits are kept apart');
assert.strictEqual(resetName('team_daily'), 'team daily limit');
assert.strictEqual(resetName('session'), '5-hour limit');
console.log('PASS Free, Pro, Max, Team, Enterprise and API key accounts each show the limits they have');

// The dashboard's Usage page and the card, drawn from the same numbers.
const draw = (five, sessions, byUse) => {
  const NOW = Date.now(), DAY = 864e5, reset = NOW + 3 * DAY, start = reset - 7 * DAY;
  const el = () => ({ addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} });
  const win = { ICONS: {}, DashboardSections: {}, addEventListener() {}, matchMedia: () => ({ matches: true, addEventListener() {} }) };
  const box = { window: win, document: { ...el(), createElement: el, body: el(), documentElement: el() }, Intl, setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: () => 0, ResizeObserver: class { observe() {} disconnect() {} }, MutationObserver: class { observe() {} disconnect() {} }, console };
  vm.createContext(box);
  for (const f of ['usage-charts.js', 'usage-core.js', 'usage-board.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'media', f), 'utf8'), box);
  const part = sessions ? { start: NOW - DAY, end: NOW - DAY + 5 * 36e5, peak: 50, value: 10, week: 10 } : { value: 10 };
  const days = [...Array(7)].map((_, i) => ({ start: start + i * DAY, value: i === 3 ? 10 : null, parts: i === 3 ? [part] : [] }));
  const data = {
    now: NOW, rows: [], names: { model: [], project: [], app: [], skill: [], effort: [] }, spend: null, since: start,
    limits: [...(five ? [{ kind: 'session', label: 'Current session', percent: 20, shown: 20, reset: NOW + 36e5 }] : []), { kind: 'weekly_all', label: 'Current week (all models)', percent: 40, shown: 40, reset }],
    weeks: [{ start, reset, current: true, peak: 40, line: [[start, 0], [NOW, 40]], forecast: [], hitAt: null, end: null, compare: null, average: 10, most: null, fullSession: null, days }],
  };
  if (byUse === 'core') return win.UsageCore;
  if (byUse) Object.assign(data, { limits: [], weeks: [], rows: [[NOW - (NOW % 36e5), 0, 0, 0, 0, 0, 10, 0, 100, 50, 0, 1]], names: { model: ['Opus'], app: ['VS Code'], project: ['p'], skill: ['s'], effort: ['high'] }, spend: { used: 12, limit: 50, currency: 'USD' } });
  return win.DashboardSections.usage.render({ data, account: { id: 'x', label: 'X' }, error: '', icon: () => '', esc: String, post() {}, nudge() {} });
};
assert(draw(true, true).includes('5-hour sessions'), 'with a 5-hour limit: the sessions card');
const ultra = draw(false, false);
assert(!/5-hour|[Ss]ession/.test(ultra) && ultra.includes('Weekly limit') && !ultra.includes('ub-row half"><section'), 'without one: the weekly card alone');
assert(draw(false, true).includes('5-hour sessions'), 'a week that still had sessions keeps its card');
assert(/class="ub-here"><svg/.test(ultra) && ultra.includes('This computer only.') && ultra.includes('Your limits above count your use everywhere.'), 'tokens say they are from this computer only');
const none = draw(false, false, true);
assert(none.includes('This computer only.') && !none.includes('Your limits above'), 'no word about limits on a plan without them');
assert(!/5-hour|Weekly limit/.test(none) && none.includes('Usage now') && none.includes('Extra usage'), 'billed by use: only what it spent');
{
  // When you use Claude, by day: all 90 days are there, empty ones before the data starts.
  const U = draw(false, false, 'core');
  const now = new Date(2026, 11, 30, 15).getTime(), start = new Date(2026, 11, 3, 10).getTime();
  const data = { now, rows: [[start, 0, 0, 0, 0, 0, 10, 0, 0, 5, 0, 1, -1]] };
  const cells = U.days(data, data.rows, U.slotsOf('90', now).from, 'tokens').rows.flatMap((r) => [...r.v]).filter((v) => v !== null);
  assert.deepStrictEqual([cells.length, cells.filter((v) => v < 0).length, cells.filter((v) => v === 15).length], [91, 63, 1]);
  // A project opened counts its own folder; the folders inside have the rest.
  const p = { names: { project: ['front'], inside: ['app'], place: ['~/front'] } };
  const used = (v, inside) => [now, 0, 0, 0, 0, 0, v, 0, 0, 0, 0, 1, inside];
  const open = U.foldersOf(p, [used(96, -1), used(100, 0), used(14, 0)], 0, 'tokens');
  assert.deepStrictEqual([open.own.v, open.own.name, open.inside.map((x) => `${x.name} ${x.v} ${x.place}`).join()], [96, 'front', 'app 114 ~/front/app']);
  const chat = (v, id, helper = 0) => [now, 0, 0, 0, 0, 0, v, 0, 0, 0, 0, 1, -1, id, helper];
  assert.deepStrictEqual({ ...U.chatsOf([chat(50, 0), chat(10, 0, 1), chat(30, 1), chat(10, 2), chat(900, -1)], 2) }, { chats: 3, tokens: 100, top: 90, helpers: 10 });
  assert.strictEqual(U.foldersOf(p, [used(96, -1)], 0, 'tokens'), null);
  assert(/data-act="ub-heat" data-id="hours" aria-pressed="true".*data-act="ub-heat" data-id="days" aria-pressed="false"/s.test(none) && none.includes('Data starts'), 'the hours first and picked, then the days, and where the data starts');
  console.log('PASS the days of the time picked are all shown, also those without data');
}
console.log('PASS the Usage dashboard leaves out the sessions card on a plan without a 5-hour limit');
