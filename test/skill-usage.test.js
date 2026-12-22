// Usage per skill (src/skill-usage.js, src/skills-section.js, media/skills.js): runs read from fake Claude Code
// session files of two accounts, who started them, the 30-day count, last used, project skills counted only in their
// project, copies of resumed sessions counted once, and the Used column, tile, sort, filter and details. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const sk = require(path.join(__dirname, '..', 'src', 'skills.js'));
const su = require(path.join(__dirname, '..', 'src', 'skill-usage.js'));
const { createSkillsSection, viewData, runNames } = require(path.join(__dirname, '..', 'src', 'skills-section.js'));

const ROOT = path.join(__dirname, '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-usage-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (dir, header) => write(path.join(dir, 'SKILL.md'), `---\n${header}\n---\nBody\n`);

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 20, 10, 0, 0);
const iso = (daysAgo, h = 0) => new Date(NOW - daysAgo * DAY - h * 3600000).toISOString();

// Lines as Claude Code writes them (only the fields the reader looks at, plus some text that must not be kept).
let n = 0;
const claudeRun = (name, daysAgo, cwd, extra = {}) =>
  JSON.stringify({
    type: 'assistant',
    uuid: `a${++n}`,
    timestamp: iso(daysAgo),
    cwd,
    entrypoint: 'claude-vscode',
    message: { id: `m${n}`, role: 'assistant', content: [{ type: 'text', text: 'SECRET reply text' }, { type: 'tool_use', id: `toolu_${n}`, name: 'Skill', input: { skill: name } }] },
    ...extra,
  });
const youRun = (name, daysAgo, cwd, extra = {}) =>
  JSON.stringify({
    type: 'user',
    uuid: `u${++n}`,
    timestamp: iso(daysAgo),
    cwd,
    entrypoint: 'claude-vscode',
    message: { role: 'user', content: `<command-message>${name} is running…</command-message>\n<command-name>/${name}</command-name>\n<command-args>SECRET args</command-args>` },
    ...extra,
  });

const work = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work') };
const side = { id: 's', label: 'Side', configDir: path.join(home, '.claude-side') };
const project = path.join(tmp, 'proj');
const other = path.join(tmp, 'other-proj');
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
skill(path.join(work.configDir, 'skills', 'code-review'), 'description: Reviews changes');
skill(path.join(work.configDir, 'skills', 'notes'), 'description: Takes notes');
skill(path.join(work.configDir, 'skills', 'deploy'), 'description: Personal deploy');
skill(path.join(work.configDir, 'skills', 'old-one'), 'description: Ran long ago');
skill(path.join(project, '.claude', 'skills', 'deploy'), 'description: Project deploy');
skill(path.join(project, '.claude', 'skills', 'ship'), 'description: Ships the app');
skill(path.join(work.configDir, 'skills', 'synced', 'b1', 'pdf'), 'name: pdf\ndescription: Reads PDFs');
write(path.join(work.configDir, 'skills', 'synced', 'b1', 'manifest.json'), JSON.stringify({ skills: [{ name: 'pdf' }] }));

const session = (acc, dir, id, lines) => write(path.join(acc.configDir, 'projects', dir, `${id}.jsonl`), lines.join('\n') + '\n');
const firstCopy = [
  claudeRun('code-review', 1, project),
  claudeRun('code-review', 2, project),
  youRun('code-review', 3, project),
  youRun('notes', 0.1, other),
  // Claude Code's own lines that must not count as yours:
  youRun('code-review', 1, project, { isMeta: true }),
  youRun('code-review', 1, project, { sourceToolUseID: 'toolu_x' }),
  youRun('code-review', 1, project, { isSidechain: true }),
  JSON.stringify({ type: 'user', uuid: 'pasted', timestamp: iso(1), cwd: project, message: { role: 'user', content: 'Look at this: <command-name>/code-review</command-name>' } }),
  youRun('clear', 1, project),
  '{ not json "Skill"',
  // A project skill: runs here count for the project copy, runs elsewhere don't.
  claudeRun('ship', 4, path.join(project, 'src')),
  claudeRun('ship', 4, other),
  // Two copies of deploy: the personal one wins, so its runs are the personal copy's.
  claudeRun('deploy', 3, project),
  // Older than 30 days: last used, not counted.
  youRun('old-one', 45, other),
  // The claude.ai skill, by its full name and by its bare name.
  claudeRun('anthropic-skills:pdf', 5, other),
  youRun('pdf', 6, other),
];
session(work, '-proj', 's1', firstCopy);
// A resumed session copies earlier lines into a new file: they count once.
session(work, '-proj', 's2', [firstCopy[0], firstCopy[2], claudeRun('code-review', 0.5, project)]);
// A sub-agent file two folders down still counts (Claude started the skill).
session(work, path.join('-proj', 's1', 'subagents'), 'agent-1', [claudeRun('notes', 2, other, { isSidechain: true })]);
// An old file (not changed in half a year) is not read.
session(work, '-old', 's0', [youRun('notes', 200, other)]);
fs.utimesSync(path.join(work.configDir, 'projects', '-old', 's0.jsonl'), new Date(NOW - 200 * DAY), new Date(NOW - 200 * DAY));
// The other account's runs stay with it.
session(side, '-proj', 's9', [claudeRun('code-review', 1, project), claudeRun('code-review', 1, project)]);
// Desktop app sessions in a folder, for the only/skip filter.
session(side, '-desk', 'd1', [claudeRun('notes', 1, other, { entrypoint: 'claude-desktop' })]);

(async () => {
  // ---------- one line at a time ----------
  assert.deepStrictEqual(su.runsOnLine(JSON.parse(claudeRun('x', 0, project))).map((r) => [r.name, r.by]), [['x', 'claude']]);
  assert.deepStrictEqual(su.runsOnLine(JSON.parse(youRun('a:b', 0, project))).map((r) => [r.name, r.by]), [['a:b', 'you']]);
  const old = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Skill', input: { command: '/legacy args here' } }] } };
  assert.deepStrictEqual(su.runsOnLine(old).map((r) => r.name), ['legacy'], 'an older input field and a leading / with arguments');
  const array = { type: 'user', uuid: 'q', message: { content: [{ type: 'text', text: '<command-name>/notes</command-name>' }] } };
  assert.deepStrictEqual(su.runsOnLine(array).map((r) => r.name), ['notes'], 'text parts');
  for (const bad of ['', '../x', 'a b', 'x'.repeat(201), '<x>', null, 5]) assert.strictEqual(su.cleanName(bad), bad === 'a b' ? 'a' : '', `name ${String(bad).slice(0, 10)}`);
  assert.deepStrictEqual(su.runsOnLine({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { skill: 'x' } }] } }), []);
  console.log('PASS lines: Skill tool calls are Claude, typed slash commands are you; meta, sub-agent and pasted text are not');

  // ---------- an account's runs ----------
  const runs = await su.readRuns(work.configDir, NOW);
  const names = runs.map((r) => `${r.name}:${r.by}`);
  assert.strictEqual(names.filter((x) => x === 'code-review:claude').length, 3, 'two runs, one copied into the resumed file, one new there');
  assert.strictEqual(names.filter((x) => x === 'code-review:you').length, 1, "Claude Code's own lines and pasted text are not yours");
  assert(names.includes('notes:claude') && names.includes('notes:you') && names.includes('clear:you'));
  assert(!runs.some((r) => r.t < NOW - 180 * DAY), 'files older than the look-back are not read');
  for (const r of runs) assert.deepStrictEqual(Object.keys(r).sort(), ['app', 'by', 'cwd', 'name', 't'], 'only name, time, who, app and folder are kept');
  assert(!JSON.stringify(runs).includes('SECRET'), 'no text is kept');
  const desk = await su.readRuns([{ folder: side.configDir, skip: ['claude-desktop'] }], NOW);
  assert.strictEqual(su.usageOf(desk, ['notes'], { now: NOW }).uses, 0, 'desktop sessions can be left out of an account');
  const folderSkill = su.usageOf(desk, ['notes'], { personal: true, now: NOW });
  assert.deepStrictEqual([folderSkill.uses, folderSkill.apps], [1, { desktop: 1 }], "but they count for the folder's own personal skill");
  const deskOnly = await su.readRuns([{ folder: side.configDir, only: ['claude-desktop'] }], NOW);
  assert.deepStrictEqual(deskOnly.map((r) => r.name), ['notes']);
  assert.strictEqual(su.usageOf(deskOnly, ['notes'], { now: NOW }).uses, 1, 'the account the desktop app is signed in to gets them');
  assert.strictEqual(su.usageOf(deskOnly, ['notes'], { personal: true, now: NOW }).uses, 0, "not for its own personal copy, which wasn't the one that ran");
  const apps = ['claude-vscode', 'claude-vscode', 'claude-desktop', 'cli', 'sdk-cli', 'constructor'].map((entrypoint, k) => claudeRun('apps', 1 + k / 100, other, { entrypoint }));
  session({ configDir: path.join(tmp, 'apps') }, '-p', 'a1', apps);
  assert.deepStrictEqual(su.usageOf(await su.readRuns(path.join(tmp, 'apps'), NOW), ['apps'], { now: NOW }).apps, { other: 2, terminal: 1, desktop: 1, vscode: 2 }, 'where each run happened');
  const fig = { name: 'figma:use', source: 'plugin' };
  assert.deepStrictEqual(runNames(fig, [fig], ['plugin_design_figma:use', 'plugin_x_notfigma:use2', 'x_figma:use', 'figma:use']), ['figma:use', 'plugin_design_figma:use'], "a plugin skill served by the plugin's server counts for it");
  console.log('PASS an account reads its own session files: resumed copies once, sub-agents, old files skipped, desktop filter');

  // ---------- per skill ----------
  const cr = su.usageOf(runs, ['code-review'], { now: NOW });
  assert.deepStrictEqual([cr.uses, cr.you, cr.claude, cr.lastBy], [4, 1, 3, 'claude']);
  assert.strictEqual(cr.last, Date.parse(iso(0.5)));
  const oldOne = su.usageOf(runs, ['old-one'], { now: NOW });
  assert.deepStrictEqual([oldOne.uses, oldOne.last > 0], [0, true], 'older than 30 days: not counted, still last used');
  assert.strictEqual(su.usageOf(runs, ['ship'], { root: project, now: NOW }).uses, 1, 'a project skill counts runs in its project only');
  assert.strictEqual(su.usageOf(runs, ['nothing'], { now: NOW }).last, 0);
  console.log('PASS per skill: uses in 30 days split by you and Claude, last used, project skills in their project');

  // ---------- the section: list first, numbers when read ----------
  const watcher = () => ({ dispose() {} });
  let changes = 0;
  const reads = [];
  const usageCache = su.createUsageCache({
    read: (sources, now) => (reads.push(sources), su.readRuns(sources, now)),
    now: () => NOW,
  });
  const host = { workspaceFolders: () => [project], openFile() {}, reveal() {}, copy() {}, openUrl() {}, home, managedDir: null, usageSources: (acc) => acc.configDir };
  const section = createSkillsSection({ host, cache: sk.createCache({ watcher }), usageCache, onChange: () => changes++ });
  let d = await section.load(work);
  assert.deepStrictEqual(d.usage, { available: true, ready: false, days: 30 }, 'the list shows before the sessions are read');
  assert(d.skills.every((s) => s.usage === null));
  await usageCache.pending('w');
  assert.strictEqual(changes, 1, 'the dashboard is told when the numbers are in');
  d = await section.load(work);
  assert.strictEqual(reads.length, 1, 'kept 5 minutes');
  assert.strictEqual(d.usage.ready, true);
  const row = (name, src) => d.skills.find((s) => s.name === name && (!src || s.source === src));
  assert.deepStrictEqual(row('code-review').usage, { uses: 4, you: 1, claude: 3, last: Date.parse(iso(0.5)), lastBy: 'claude', apps: { vscode: 4 } });
  assert.strictEqual(row('deploy', 'project').state, 'hidden', 'the personal copy wins');
  assert.strictEqual(row('deploy', 'project').usage, null, 'the hidden copy shows no numbers');
  assert.strictEqual(row('deploy', 'personal').usage.uses, 1, 'its runs are the copy that is used');
  assert.strictEqual(row('ship').usage.uses, 1, 'a project skill counts runs in its project only');
  assert.strictEqual(row('anthropic-skills:pdf').usage.uses, 2, 'a claude.ai skill counts its full and bare name');
  assert.strictEqual(row('old-one').usage.uses, 0);
  assert(!JSON.stringify(d).includes(other) && !JSON.stringify(d).includes('cwd'), 'session folders are not sent to the view');
  await section.load(work, { force: true });
  await usageCache.pending('w');
  assert.strictEqual(reads.length, 2, 'Refresh reads the sessions again');
  const ds = await section.load(side);
  await usageCache.pending('s');
  assert.deepStrictEqual(reads[2], side.configDir, 'each account reads its own folder');
  const noUsage = await createSkillsSection({ host: { ...host, usageSources: undefined }, cache: sk.createCache({ watcher }) }).load(work);
  assert.deepStrictEqual(noUsage.usage, { available: false, ready: false, days: 30 });
  assert(ds && section.dispose() === undefined);
  console.log('PASS the Skills section: list at once, numbers when read, cached, Refresh, per account, hidden copies');

  // ---------- extension wiring ----------
  const ext = fs.readFileSync(path.join(ROOT, 'src', 'extension.js'), 'utf8');
  assert(/usageSources: \(acc\) => \{[\s\S]{0,200}modelSources\(full\)/.test(ext), 'usage uses the Models view sources (desktop app sessions)');

  // ---------- the view (media/skills.js) ----------
  {
    const handlers = {};
    const sandbox = {
      window: { ICONS: {} },
      document: { addEventListener: (t, f) => ((handlers[t] = handlers[t] || []).push(f)), querySelector: () => null, querySelectorAll: () => [] },
      CSS: { escape: (x) => x },
      setTimeout: () => 0,
      clearTimeout: () => {},
      Date,
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
    const view = sandbox.window.DashboardSections.skills;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const icon = (x) => `<i data-icon="${x}"></i>`;
    const now = Date.now();
    const result = await sk.scan({ account: work, workspaceFolders: [project], home, managedDir: null });
    // Times relative to the real clock, since the view reads Date.now().
    const live = runs.map((r) => ({ ...r, t: r.t - NOW + now }));
    const data = viewData(result, { hasWorkspace: true, home, runs: live, now });
    const v = { data, loading: false, error: '', account: { id: 'w', label: 'Work' }, post() {}, esc, icon };
    const names = (html) => [...html.matchAll(/data-act="skills-pick" data-id="[^"]*"[^>]*>\/([^<]+)</g)].map((m) => m[1]);

    let html = view.render(v);
    assert(html.includes('>Runs<') && html.includes('In the last 30 days. How often') && html.includes('without its skill isn&#39;t counted'), 'the Skill runs column and what it counts');
    assert(!html.includes('skills-unused'), 'no filter for skills without runs: the sort covers it');
    assert(/sk-used-n[^>]*data-tip="You 1 · Claude 3 in the last 30 days\. VS Code 4\. Last run [A-Z][a-z]{2} \d+(, \d{4})? at \d{1,2}:\d\d (am|pm), by Claude\."[^>]*>4</.test(html), 'uses with who started them in the tooltip');
    assert(html.includes('>No runs</span><span class="sk-used-when">'), 'none in 30 days');
    assert(html.includes('Runs of /deploy count for the copy that is used.'), 'the hidden copy');
    const mixed = { ...data, skills: data.skills.map((s) => (s.name === 'code-review' ? { ...s, usage: { ...s.usage, apps: { terminal: 1, vscode: 3 } } } : s)) };
    assert(view.render({ ...v, data: mixed }).includes('in the last 30 days. VS Code 3 · Terminal 1. Last run'), 'where the runs happened');
    for (const s of ['Sort: Most used', 'Sort: Last used']) assert(html.includes(s), s);

    const fire = (type, e) => (handlers[type] || []).forEach((f) => f(e));
    const target = (dataset, value) => ({ dataset, value, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) });
    fire('change', { target: { dataset: { act: 'skills-sort' }, value: 'used' } });
    html = view.render(v);
    assert.deepStrictEqual(names(html).slice(0, 2), ['code-review', 'notes'], 'most used first, ties by last used');
    fire('change', { target: { dataset: { act: 'skills-sort' }, value: 'last' } });
    assert.deepStrictEqual(names(view.render(v)).slice(0, 2), ['notes', 'code-review'], 'last used first');

    assert.strictEqual(names(view.render(v)).filter((n) => ['notes', 'code-review', 'old-one'].includes(n)).pop(), 'old-one', 'no runs in 30 days comes after the ones that ran');
    fire('click', { target: target({ act: 'skills-pick', id: data.skills.find((s) => s.name === 'old-one').key }) });
    html = view.render(v);
    assert(/<dt>Last used<\/dt><dd>[A-Z][a-z]{2} \d+(, \d{4})?, \d{1,2}:\d\d (am|pm) · 0 times in 30 days</.test(html), 'details: last used with am/pm');

    // While the sessions are read, the list shows with a placeholder.
    const reading = view.render({ ...v, data: viewData(result, { hasWorkspace: true, home, runs: null, usageAvailable: true }) });
    assert(reading.includes('<span class="faint">…</span>'));

    // Short times.
    const at = (y, mo, dd, h, mi) => new Date(y, mo, dd, h, mi).getTime();
    const ref = at(2026, 11, 20, 15, 0);
    assert.strictEqual(view.ago(ref - 20 * 1000, ref), 'Just now');
    assert.strictEqual(view.ago(ref - 5 * 60000, ref), '5 min ago');
    assert.strictEqual(view.ago(ref - 60 * 60000, ref), '1 hour ago');
    assert.strictEqual(view.ago(ref - 2 * 3600000, ref), '2 hours ago');
    assert.strictEqual(view.ago(at(2026, 11, 20, 1, 0), ref), 'Today');
    assert.strictEqual(view.ago(at(2026, 11, 19, 23, 0), ref), 'Yesterday');
    assert.strictEqual(view.ago(at(2026, 11, 17, 9, 0), ref), '3 days ago');
    assert.strictEqual(view.ago(at(2026, 11, 2, 9, 0), ref), 'Dec 2');
    assert.strictEqual(view.ago(at(2025, 10, 2, 9, 0), ref), 'Nov 2, 2025');
    console.log('PASS the view: Used column, tooltip split, Not used tile and filter, sorts, details, short times');
  }

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('All skill usage tests passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
