// Dashboard Usage data (src/usage-stats.js): replies counted once, whose desktop sessions are whose, the hourly log
// keeping what Claude Code deletes, and no text, paths or project names in it. Run: npm test
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-stats-'));
const history = require('../src/history');
const stats = require('../src/usage-stats');
history.setFile(path.join(TMP, 'history.json'));
const LOG = path.join(TMP, 'tokens.json');
stats.setFile(LOG);
let pass = 0;
const ok = (name, fn) => Promise.resolve(fn()).then(() => (pass++, console.log(`PASS ${name}`)));
const now = Date.now();
const H = 3600000;
const line = (id, over = {}, usage = {}) => JSON.stringify({
  type: 'assistant', timestamp: new Date(now - (over.ago || 2) * H).toISOString(), requestId: `r${id}`, entrypoint: over.entry || 'claude-vscode',
  cwd: over.cwd || '/home/me/secret-shop', effort: 'high', attributionSkill: over.skill,
  message: { id: `m${id}`, model: over.model || 'claude-opus-5-6', content: [{ type: 'text', text: 'PRIVATE WORDS' }], usage: { input_tokens: 10, cache_creation_input_tokens: 100, cache_read_input_tokens: 5000, output_tokens: 50, output_tokens_details: { thinking_tokens: 20 }, ...usage } },
});
const folder = (name, files) => {
  const dir = path.join(TMP, name, 'projects', 'p');
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, lines] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), lines.join('\n') + '\n');
  return path.join(TMP, name);
};
const sum = (b, i) => b.rows.reduce((a, r) => a + r[i], 0);

(async () => {
  const a = folder('a', {
    'one.jsonl': [line(1, {}, { output_tokens: 5 }), line(1), line(2, { model: 'claude-haiku-5-5', skill: 'pdf' }), '{broken', line(9, { model: '<synthetic>' })],
    'resumed.jsonl': [line(1), line(3, { entry: 'claude-desktop', ago: 30 })],
  });
  const src = [{ folder: a }];
  await ok('a streamed or resumed reply counts once, with its largest count', async () => {
    const b = await stats.board({ id: 'A', sources: src, now });
    assert.strictEqual(sum(b, 11), 3);
    assert.strictEqual(sum(b, 9), 150);
    assert.strictEqual(sum(b, 8), 15000);
    assert.deepStrictEqual([...b.names.model].sort(), ['Haiku 5.5', 'Opus 5.6']);
    assert.deepStrictEqual(b.names.skill, ['pdf']);
  });
  await ok('the log holds no text, folder or project name, and is private', () => {
    const raw = fs.readFileSync(LOG, 'utf8');
    for (const w of ['PRIVATE', 'secret-shop', '/home', 'pdf']) assert(!raw.includes(w), w);
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(LOG).mode & 0o777, 0o600);
  });
  await ok('desktop hours stay with the account they were saved for', async () => {
    const b = await stats.board({ id: 'B', sources: [{ folder: a, only: ['claude-desktop'] }], now });
    assert.strictEqual(b.rows.length, 0);
  });
  await ok('hours stay after Claude Code deletes the session files, without a project', async () => {
    fs.rmSync(path.join(a, 'projects', 'p', 'one.jsonl'));
    const b = await stats.board({ id: 'A', sources: src, now });
    assert.strictEqual(sum(b, 11), 3);
    assert.strictEqual(sum(b, 9), 150);
    assert(b.rows.some((r) => r[3] === -1));
  });
  await ok('a skipped app is left out', async () => {
    const c = folder('c', { 'x.jsonl': [line(7), line(8, { entry: 'claude-desktop', ago: 50 })] });
    const b = await stats.board({ id: 'C', sources: [{ folder: c, skip: ['claude-desktop'] }], now });
    assert.deepStrictEqual(b.names.app, ['VS Code']);
  });
  await ok('an unreadable log is left alone and the page still works', async () => {
    fs.writeFileSync(LOG, '{oops');
    const b = await stats.board({ id: 'A', sources: src, now });
    assert.strictEqual(sum(b, 11), 2);
    assert.strictEqual(fs.readFileSync(LOG, 'utf8'), '{oops');
    fs.rmSync(LOG);
  });
  await ok('forget removes one account only', async () => {
    await stats.board({ id: 'A', sources: src, now });
    await stats.board({ id: 'D', sources: src.map((s) => ({ ...s, skip: ['claude-desktop'] })), now });
    stats.forget('A');
    assert.deepStrictEqual(Object.keys(JSON.parse(fs.readFileSync(LOG, 'utf8')).accounts), ['D']);
  });
  await ok('a chat counts for the folder it was opened in, not the subfolder Claude moved to', async () => {
    const dir = path.join(TMP, 'e', 'projects', '-w-shop');
    fs.mkdirSync(path.join(dir, 's1', 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(dir, 's1.jsonl'), [line(21, { cwd: '/w/shop' }), line(22, { cwd: '/w/shop/src/app/candidate-portal' }), line(23, { cwd: '/elsewhere/notes' })].join('\n'));
    fs.writeFileSync(path.join(dir, 's1', 'subagents', 'a.jsonl'), line(24, { cwd: '/w/shop/src/styles' }));
    const b = await stats.board({ id: 'E', sources: [{ folder: path.join(TMP, 'e') }], now });
    assert.deepStrictEqual(b.names.project, ['shop']);
    assert.strictEqual(sum(b, 11), 4);
    assert.deepStrictEqual([new Set(b.rows.map((r) => r[13])).size, b.rows.filter((r) => r[14]).length], [1, 1], 'a helper agent belongs to its chat');
    assert(!JSON.stringify(b.rows).includes('s1'), 'no chat id');
    assert.strictEqual(stats.projectOf('/x/Claude/scratch-workspaces/1/2/scratch-2026'), 'Chats without a project');
    assert.strictEqual(stats.projectOf(os.homedir()), 'Chats without a project');
    assert.strictEqual(stats.projectOf('/x/shop.worktrees/fix-2'), 'shop');
  });
  await ok('a folder inside another project counts for the outer one, unless it has its own .git', async () => {
    const w = path.join(TMP, 'w');
    const at = (...p) => path.join(w, ...p);
    for (const d of [['front', 'app', 'src'], ['front', 'tool', '.git'], ['front', '.git'], ['other', 'front']]) fs.mkdirSync(at(...d), { recursive: true });
    const g = stats.groupProjects([at('front'), at('front', 'app'), at('front', 'app', 'src'), at('front', 'tool'), at('front', '.claude', 'worktrees', 'x', 'app'), at('other', 'front'), '', os.homedir()]);
    const see = (...p) => { const x = g.get(at(...p)); return [x.project, x.inside]; };
    assert.deepStrictEqual(see('front'), ['front', '']);
    assert.deepStrictEqual(see('front', 'app'), ['front', 'app']);
    assert.deepStrictEqual(see('front', 'app', 'src'), ['front', 'app/src']);
    assert.deepStrictEqual(see('front', 'tool'), ['tool', '']);
    assert.deepStrictEqual(see('front', '.claude', 'worktrees', 'x', 'app'), ['front', '']);
    assert.strictEqual(g.get('').project, '');
    assert.deepStrictEqual(g.get(os.homedir()), { project: 'Chats without a project', place: '', inside: '' });
    // Only the inner folder was opened: it stays a project of its own.
    assert.strictEqual(stats.groupProjects([at('front', 'app')]).get(at('front', 'app')).project, 'app');
    assert.strictEqual(stats.groupProjects([path.join(os.homedir(), 'shop')]).get(path.join(os.homedir(), 'shop')).place, path.join('~', 'shop'));
    assert.deepStrictEqual(stats.groupProjects(['C:\\work\\shop', 'C:\\work\\shop\\web\\ui']).get('C:\\work\\shop\\web\\ui'), { project: 'shop', place: 'C:\\work\\shop', inside: 'web/ui' });
    const dir = path.join(TMP, 'g', 'projects');
    [at('front'), at('front', 'app'), at('other', 'front')].forEach((cwd, i) => {
      const d = path.join(dir, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 's.jsonl'), line(41 + i, { cwd }));
    });
    const b = await stats.board({ id: 'G', sources: [{ folder: path.join(TMP, 'g') }], now });
    assert.deepStrictEqual(b.names.project, ['front', 'front'], 'the same name in two places stays apart');
    assert.deepStrictEqual([...b.names.place].sort(), [at('front'), at('other', 'front')].sort());
    assert.deepStrictEqual(b.rows.map((r) => (r[12] < 0 ? '' : b.names.inside[r[12]])).sort(), ['', '', 'app']);
    assert.strictEqual(sum(b, 11), 3);
    assert(!fs.readFileSync(LOG, 'utf8').includes('front'), 'no folder in the log');
  });
  await ok('desktop chats go to the account the app lists them for, whoever is signed in now', async () => {
    const { readOwners } = require('../src/desktop-chats');
    const ME = '11111111-1111-1111-1111-111111111111', WORK = '22222222-2222-2222-2222-222222222222';
    const app = path.join(TMP, 'app');
    const chat = (acc, id) => {
      fs.mkdirSync(path.join(app, 'claude-code-sessions', acc, 'org'), { recursive: true });
      fs.writeFileSync(path.join(app, 'claude-code-sessions', acc, 'org', `${id}.json`), JSON.stringify({ cliSessionId: id, title: 'x' }));
    };
    chat(ME, 'mine');
    const D = { entry: 'claude-desktop', ago: 70 };
    const f = folder('f', { 'mine.jsonl': [line(31, D)], 'gone.jsonl': [line(32, D)], 'work.jsonl': [line(33, D)], 'code.jsonl': [line(34)] });
    const see = async (id, uuid, src) => sum(await stats.board({ id, sources: [{ ...src, accountUuid: uuid, owners: readOwners(app) }], now }), 11);
    assert.strictEqual(await see('ME', ME, { folder: f, only: ['claude-desktop'], known: true }), 3, 'one account in the app: all its chats');
    assert.strictEqual(await see('WORK', WORK, { folder: f }), 1, 'the folder owner keeps only its own');
    chat(WORK, 'work');
    stats.forget('ME');
    stats.forget('WORK');
    assert.strictEqual(await see('ME', ME, { folder: f, only: ['claude-desktop'], known: true }), 1, 'two accounts: only what is listed');
    // The Models view and the skill counts follow the same rule.
    const both = (uuid, src) => ({ ...src, accountUuid: uuid, owners: readOwners(app) });
    const week = [now - 5 * 24 * H, now + H];
    assert.strictEqual((await history.modelsView([both(ME, { folder: f, only: ['claude-desktop'], known: true })], week)).total, 160);
    assert.strictEqual((await history.modelsView([both(WORK, { folder: f })], week)).total, 480, 'its own, its code session and the unlisted one');
    const skill = (id) => JSON.stringify({ type: 'assistant', timestamp: new Date(now - H).toISOString(), entrypoint: 'claude-desktop', cwd: '/w', message: { content: [{ type: 'tool_use', id, name: 'Skill', input: { skill: 'pdf' } }] } });
    for (const id of ['mine', 'work']) fs.appendFileSync(path.join(f, 'projects', 'p', `${id}.jsonl`), skill(`t-${id}`) + '\n');
    const { readRuns } = require('../src/skill-usage');
    assert.deepStrictEqual((await readRuns([both(WORK, { folder: f })], now)).map((r) => !!r.otherAccount).sort(), [false, true]);
    assert.strictEqual((await readRuns([both(ME, { folder: f, only: ['claude-desktop'], known: true })], now)).length, 1);
    assert.strictEqual(readOwners(app).of('gone'), '');
    assert.strictEqual(readOwners(app).of('gone', `/x/scratch-workspaces/${WORK}/o/s`), WORK);
    assert.strictEqual(readOwners(path.join(TMP, 'none')).of('mine'), '');
  });
  await ok('worktrees count as their project; weeks become lines', () => {
    assert.strictEqual(stats.projectOf('/x/shop/.claude/worktrees/fix-1'), 'shop');
    assert.strictEqual(stats.projectOf('C:\\work\\shop'), 'shop');
    const reset = now + 3 * 24 * H;
    const w = stats.weeksOf([{ t: now - 9 * H, p: 10, reset, five: 20, fiveReset: now - 6 * H }, { t: now - H, p: 30, reset, five: 40, fiveReset: now + 2 * H }], now);
    assert.strictEqual(w[0].peak, 30);
    assert.deepStrictEqual(w[0].line.map((p) => p[1]), [10, 30]);
    const near = stats.weeksOf([{ t: now - 3 * H, p: 10, reset, five: 20, fiveReset: now - 2 * H }, { t: now - 2 * H - 60000, p: 13, reset, five: 30, fiveReset: now - 2 * H }, { t: now - H, p: 18, reset, five: 40, fiveReset: now + 3 * H }], now);
    const parts = near[0].days.flatMap((d) => d.parts);
    assert.deepStrictEqual([...new Set(parts.filter((p) => p.end).map((p) => p.peak))], [30, 40], 'each day is split into its 5-hour sessions');
    assert.strictEqual(Math.round(parts.reduce((a, p) => a + p.value, 0)), 18, 'and the parts add up, an unmatched one included');
  });
  {
    // Refresh on the dashboard asks for new limits before it reads them; opening the page doesn't.
    let percent = 5, asked = 0;
    const section = stats.createUsageSection({ host: { sources: () => [], usage: () => ({ fetchedAt: 1, limits: [{ kind: 'session', label: 'Session', percent, shown: Math.ceil(percent), resetsAt: '' }] }), fresh: async () => (asked++, (percent = 9.4)) } });
    const acc = { id: 'refresh-test' };
    const first = await section.load(acc);
    assert.deepStrictEqual([first.limits[0].percent, asked], [5, 0]);
    const again = await section.load(acc, { force: true });
    assert.deepStrictEqual([again.limits[0].percent, again.limits[0].shown, asked], [9.4, 10, 1]);
    pass++;
    console.log('PASS Refresh on the dashboard fetches new limits first');
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`${pass} passed`);
})().catch((e) => (console.error(e), process.exit(1)));
