// Claude settings in the dashboard: each setting's place in the file (src/claude-settings.js), the section
// (src/claude-settings-section.js) and its view (media/claude-settings.js), in made-up folders. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const cs = require('../src/claude-settings');
const overrides = require('../src/skill-overrides');
const { createClaudeSettingsSection } = require('../src/claude-settings-section');
const { createModelGuide, check, adviceOn, URL_NOW, KEY } = require('../src/model-guide');
const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'));
const put = (rel, data) => {
  const f = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return f;
};
const by = (id) => cs.SETTINGS.find((s) => s.id === id);

(async () => {
  // ---------- every setting: write a choice, read it back, go back to the default ----------
  const base = { env: { A: '1' }, permissions: { allow: ['Bash(ls)'] } };
  const ctx = { model: 'claude-opus-5-6' };
  for (const s of cs.SETTINGS.filter((x) => x.write && x.id !== 'planner')) {
    const ids = s.kind === 'toggle' ? ['on', 'off'] : s.options().map((o) => o.id);
    assert.strictEqual(new Set(ids).size, ids.length, `${s.id}: no choice twice`);
    for (const id of ids) {
      const next = s.write(base, id, ctx);
      assert.strictEqual(s.read(next, ctx).id, id, `${s.id}: ${id} reads back`);
      assert.deepStrictEqual([next.env.A, next.permissions.allow], ['1', ['Bash(ls)']], `${s.id}: other keys stay`);
      assert.deepStrictEqual(s.write(next, cs.DEFAULT, ctx), base, `${s.id}: the default removes the key`);
    }
    assert.strictEqual(s.read(base, ctx).isDefault === undefined ? s.read(base, ctx).id : s.read(base, ctx).isDefault, s.read(base, ctx).isDefault === undefined ? cs.DEFAULT : true, `${s.id}: nothing set is the default`);
    if (s.kind === 'choice') assert.strictEqual(s.write(base, 'made-up', ctx), null, `${s.id}: only its own choices`);
  }
  // "opusplan" is Sonnet with an Opus planner.
  const planner = by('planner'), model = by('model');
  for (const [main, plans] of [['sonnet', 'opusplan'], ['sonnet[1m]', 'opusplan[1m]']]) {
    assert.deepStrictEqual([planner.write({ model: main }, 'opus'), planner.write({ model: plans }, 'default')], [{ model: plans }, { model: main }]);
    assert.deepStrictEqual([planner.read({ model: main }).id, planner.read({ model: plans }).id], ['default', 'opus']);
  }
  assert.deepStrictEqual([model.read({ model: 'opusplan' }).id, model.write({ model: 'opusplan' }, 'sonnet'), model.write({ model: 'opusplan' }, 'haiku'), model.write({ model: 'opusplan' }, 'default')], ['sonnet', { model: 'opusplan' }, { model: 'haiku' }, {}]);
  assert.deepStrictEqual([{}, { model: 'opus' }, { model: 'haiku' }].map((v) => [planner.write(v, 'opus'), !!planner.options(v)[1].off]), [[null, true], [null, true], [null, true]], 'an Opus planner needs Sonnet');
  assert(!planner.options({ model: 'sonnet' })[1].off);
  const helped = { env: { A: '1', CLAUDE_CODE_SUBAGENT_MODEL: 'haiku', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' } };
  assert.deepStrictEqual([by('helpers').read(helped).id, by('every').read(helped).id, by('helpers').write(helped, 'default')], ['haiku', 'on', { env: { A: '1' } }]);
  assert.deepStrictEqual([by('every').hidden({}), by('every').hidden(helped)], [true, false]);
  // Setups: what they write, and when one is on.
  const plan = { model: 'opusplan', mode: 'plan' }, save = { model: 'sonnet', effort: 'low', helpers: 'haiku' };
  const on = cs.applySetup({ theme: 'dark', env: { A: '1' }, permissions: { allow: ['x'] } }, plan);
  assert.deepStrictEqual(on, { theme: 'dark', env: { A: '1' }, permissions: { allow: ['x'], defaultMode: 'plan' }, model: 'opusplan' });
  assert.deepStrictEqual(cs.applySetup(on, save), { theme: 'dark', env: { A: '1', CLAUDE_CODE_SUBAGENT_MODEL: 'haiku' }, permissions: { allow: ['x'] }, model: 'sonnet' }, 'leaving Plan mode');
  assert.strictEqual(cs.applySetup({ permissions: { defaultMode: 'acceptEdits' } }, save).permissions.defaultMode, 'acceptEdits', 'any other mode stays');
  assert.deepStrictEqual([cs.fits(on, plan, ctx), cs.fits(on, save, ctx), cs.fits({ model: 'opus', modelSettings: { 'claude-opus-5-6': { effortLevel: 'max' } } }, { model: 'opus' }, ctx)], [true, false, false]);
  assert.deepStrictEqual(cs.setupOf({ permissions: { defaultMode: 'bypassPermissions' } }, ctx), {}, 'a mode without checks is never kept');
  assert.deepStrictEqual([cs.setupAbout(plan), cs.setupAbout(save), cs.setupAbout({})], ['Opus plans, Sonnet builds', 'Sonnet, low effort, Haiku helpers', 'Default model']);
  assert.deepStrictEqual(base, { env: { A: '1' }, permissions: { allow: ['Bash(ls)'] } }, 'the object read from the file is never changed');
  const effort = by('effort');
  const dated = { modelSettings: { 'claude-opus-5-6-20260901': { effortLevel: 'low', maxEffortLevel: 'high' }, 'claude-haiku-5-5': { effortLevel: 'high' } } };
  assert.strictEqual(effort.read(dated, ctx).id, 'low');
  assert.deepStrictEqual(effort.write(dated, 'high', ctx).modelSettings, { 'claude-opus-5-6-20260901': { effortLevel: 'high', maxEffortLevel: 'high' }, 'claude-haiku-5-5': { effortLevel: 'high' } }, 'the entry that is there, with its other fields');
  assert.deepStrictEqual(effort.write(dated, 'default', ctx).modelSettings['claude-opus-5-6-20260901'], { maxEffortLevel: 'high' });
  assert.strictEqual(effort.write({}, 'high', {}), null, 'no model, no change');
  assert.deepStrictEqual(['claude-opus-5-6[1m]', 'claude-opus-4-5-20251101', 'opus', '__proto__', ''].map(cs.canonical), ['claude-opus-5-6', 'claude-opus-4-5', '', '', '']);
  assert.deepStrictEqual(by('model').read({ model: 'claude-opus-5-5[1m]' }), { id: 'other', label: 'Opus 5.5 (1M context)' });
  assert.deepStrictEqual(by('credit').read({ includeCoAuthoredBy: false }).id, 'off');
  assert.deepStrictEqual(by('credit').read({ attribution: { commit: 'By me' } }), { id: 'other', label: 'Your own text' });
  assert.throws(() => by('mode').write({ permissions: 'x' }, 'plan'), /bad-value/);
  console.log('PASS every setting reads back what it writes, and the default leaves nothing behind');

  // ---------- the model guide ----------
  const packaged = require('../src/model-guide.json');
  const good0 = check(packaged);
  assert.deepStrictEqual([good0.setups.length, good0.models.length, good0.advice.length], [packaged.setups.length, packaged.models.length, packaged.advice.length], 'the packaged guide passes its own check');
  assert.deepStrictEqual(['2026-12-24', '2026-12-26', '2027-01-06'].map((d) => !!adviceOn(good0, d)), [false, true, false], 'advice goes away by itself');
  assert.strictEqual(adviceOn(good0, '2026-12-26', [packaged.advice[0].id]), null);
  const evil = check({ ...packaged, setups: [{ id: 'x1', title: 'A', about: 'b', set: { model: 'opus', mode: 'bypassPermissions' } }, { id: 'x2', title: 'A', about: 'b', set: { model: 'rm -rf' } }, { id: 'x3', title: 'Fine', about: 'b', set: { model: 'opus', env: { A: 1 } } }], advice: [{ id: 'a1', from: '2026-01-01', until: '2028-01-01', text: 'Hi', url: 'https://evil.example/' }, { id: 'a2', from: 'x', until: 'y', text: 'Hi' }] });
  assert.deepStrictEqual([evil.setups, evil.advice.map((a) => [a.id, a.url])], [[{ id: 'x3', title: 'Fine', about: 'b', set: { model: 'opus' } }], [['a1', '']]], 'only what is known gets in');
  assert.deepStrictEqual([null, [], { version: 2 }, { ...packaged, models: [] }].map(check), [null, null, null, null]);
  const kept = new Map(), state0 = { get: (k) => kept.get(k), update: async (k, v) => void kept.set(k, v) };
  let clock = Date.parse('2026-12-26T12:00:00Z'), fetched = [], answer = { ...packaged, updated: '2027-02-01', models: [...packaged.models, { id: 'nova', label: 'Nova', note: 'New.' }] }, told = 0;
  const g0 = createModelGuide({ state: state0, now: () => clock, fetch: async (u) => (fetched.push(u), { status: 200, body: Buffer.from(JSON.stringify(answer)) }) });
  await g0.refresh(() => told++);
  await g0.refresh(() => told++);
  assert.deepStrictEqual([fetched, told, g0.current().models.length], [[URL_NOW], 1, packaged.models.length + 1], 'read once a day, and the newer guide wins');
  answer = { version: 1, updated: 'x' };
  clock += 25 * 3600e3;
  await g0.refresh();
  assert.deepStrictEqual([fetched.length, g0.current().updated], [2, '2027-02-01'], 'a bad answer changes nothing');
  assert(cs.withChoices([], g0.current().models).find((s) => s.id === 'model').options().some((o) => o.id === 'nova'), 'a new model needs no new version');
  assert.strictEqual(createModelGuide({ state: { get: () => ({ at: 1, guide: { ...packaged, updated: '2020-01-01' } }) } }).current().updated, packaged.updated);
  console.log('PASS the model guide: checked, dated, read once a day');

  // ---------- permission rules ----------
  assert.deepStrictEqual(
    [['command', ' npm test * '], ['command', 'a\nb'], ['command', ''], ['read', '/Users/x/a'], ['read', '.env'], ['edit', 'C:\\a\\b'], ['site', 'https://GitHub.com/x?y'], ['site', 'not a site'], ['own', 'WebSearch'], ['own', 'a b'], ['nope', 'x']].map(([k, t]) => cs.makeRule(k, t)),
    ['Bash(npm test *)', null, null, 'Read(//Users/x/a)', 'Read(.env)', 'Edit(//c/a/b)', 'WebFetch(domain:github.com)', null, 'WebSearch', null, null]
  );
  assert.deepStrictEqual(['Bash(ls:*)', 'Bash', 'Read(//a/b)', 'Read', 'WebFetch(domain:x.com)', 'mcp__github__create_issue', 'Skill(x)'].map(cs.ruleText), ['Run ls *', 'Run any command', 'Read /a/b', 'Read any file', 'Open x.com', 'Use create_issue from github', 'Skill(x)']);
  console.log('PASS permission rules: written for Claude Code, shown in plain words');

  // ---------- two sections writing the same file ----------
  const shared = put('shared/settings.json', {});
  await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? overrides.writeOverrides(shared, [{ name: `s${i}`, value: 'off' }]) : overrides.updateSettingsFile(shared, (v) => ({ ...v, [`k${i}`]: i })))));
  const all = JSON.parse(fs.readFileSync(shared, 'utf8'));
  assert.deepStrictEqual([Object.keys(all.skillOverrides).length, Object.keys(all).filter((k) => /^k/.test(k)).length], [6, 6], 'no change is lost');

  // ---------- the section ----------
  const acc = { id: 'w', label: 'Work', folder: path.join(tmp, 'acc') }, project = path.join(tmp, 'shop');
  const file = put('acc/settings.json', '{\n    "theme": "dark",\n    "permissions": {\n        "allow": ["Bash(npm test)"]\n    }\n}');
  put('acc/output-styles/pirate.md', '---\nname: Pirate <b>\ndescription: Talks like one\n---\nArr');
  put('shop/.claude/settings.json', { outputStyle: 'Explanatory', language: 'french', permissions: { defaultMode: 'plan' } });
  put('shop/.claude/settings.local.json', { outputStyle: 'Concise' });
  put('managed/managed-settings.json', { autoMemoryEnabled: false });
  let asked = 0, redraws = 0, signedIn = true, folder = project;
  const opened = [], urls = [];
  const mem = new Map([[KEY, { at: Date.now() }]]), state = { get: (k) => mem.get(k), update: async (k, v) => void mem.set(k, v) };
  const other = path.join(tmp, 'crm');
  put('crm/.claude/settings.local.json', { outputStyle: 'Learning' });
  let today = Date.parse('2026-12-26T12:00:00');
  const section = createClaudeSettingsSection({
    watchMs: 0,
    now: () => today,
    guide: createModelGuide({ state, fetch: async () => ({ status: 404 }) }),
    host: {
      state, projects: () => [project, other, path.join(tmp, 'gone'), 'not/absolute'], openUrl: (u) => urls.push(u),
      projectFolder: () => folder, managedDir: path.join(tmp, 'managed'), signedIn: () => signedIn, openFile: (f) => opened.push(f), changed: () => redraws++,
      run: async (a) => (asked++, assert.strictEqual(a, acc), { code: 0, stdout: JSON.stringify({ result: '**Model:** claude-opus-5-6[1m]\n**Tokens:** 10k / 1m (1%)' }) }),
    },
  });
  let last;
  const dash = { load: async () => (last = await section.load(acc)) };
  const say = (m) => section.onMessage(m, acc, dash);
  const row = (id) => last.groups.flatMap((g) => g.rows).find((r) => r.id === id);
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  await dash.load();
  assert.deepStrictEqual([row('effort').off, asked], [true, 0 + asked], 'effort waits for the model');
  await section.pending();
  await dash.load();
  assert(asked === 1 && redraws === 1 && !row('effort').off && /Opus 5\.6/.test(row('effort').about));
  assert.deepStrictEqual(last.groups.map((g) => g.id), cs.GROUPS.map((g) => g.id));
  assert.deepStrictEqual([row('theme').value, row('theme').changed, row('vim').changed, row('advisor')], ['dark', true, false, undefined]);
  assert.deepStrictEqual([row('style').project, row('language').project, row('mode').project], ['Concise', 'French', 'Plan in a terminal'], 'what the open project changes');
  assert.deepStrictEqual(row('style').elsewhere, [{ name: 'crm', style: 'Learning' }], 'a style that was saved in another project');
  assert.deepStrictEqual([row('memory').locked, row('memory').value], [true, 'off'], 'set by the organization');
  assert(row('style').options.some((o) => o.id === 'Pirate <b>' && o.note === 'Talks like one'));
  assert(!JSON.stringify(last).includes(tmp), 'no path reaches the page');

  const first = fs.readFileSync(file, 'utf8');
  await say({ type: 'settings:set', id: 'style', value: 'Learning' });
  assert.strictEqual(saved().outputStyle, 'Learning');
  assert(/^\{\n {4}"theme"/.test(fs.readFileSync(file, 'utf8')), 'the file keeps its indent');
  assert.deepStrictEqual([last.note.text, last.note.undo], ['Output style is now Learning for Work.', true]);
  const undo = last.note.id;
  await say({ type: 'settings:undo', id: undo + 7 });
  assert.strictEqual(saved().outputStyle, 'Learning', 'only the change that is shown can be undone');
  await say({ type: 'settings:undo', id: undo });
  assert.deepStrictEqual(saved(), JSON.parse(first));
  await say({ type: 'settings:set', id: 'effort', value: 'high' });
  assert.deepStrictEqual(saved().modelSettings, { 'claude-opus-5-6': { effortLevel: 'high' } });
  await say({ type: 'settings:reset', id: 'effort' });
  await say({ type: 'settings:set', id: 'credit', value: 'off' });
  const n = last.note.id;
  fs.writeFileSync(file, JSON.stringify({ ...saved(), attribution: { commit: 'Mine' } }));
  await say({ type: 'settings:undo', id: n });
  assert.deepStrictEqual([saved().attribution, last.note.tone], [{ commit: 'Mine' }, 'error'], 'a newer change is never undone');
  const before = fs.readFileSync(file, 'utf8');
  for (const m of [{ type: 'settings:set', id: 'memory', value: 'on' }, { type: 'settings:set', id: 'style', value: 'made-up' }, { type: 'settings:set', id: 'nope', value: 'on' }, { type: 'settings:set', id: 'style' }, { type: 'settings:set', id: 'rules', value: 'x' }, { type: 'settings:rule-add', list: 'defaultMode', kind: 'command', text: 'x' }, { type: 'settings:rule-remove', list: 'deny', rule: 'x' }, { type: 'evil' }]) await say(m);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before, 'locked, unknown and bad messages change nothing');

  await say({ type: 'settings:rule-add', list: 'deny', kind: 'command', text: 'rm -rf *' });
  assert.deepStrictEqual(saved().permissions, { allow: ['Bash(npm test)'], deny: ['Bash(rm -rf *)'] });
  assert.deepStrictEqual(row('rules').lists[2].rules, [{ rule: 'Bash(rm -rf *)', text: 'Run rm -rf *' }]);
  await say({ type: 'settings:rule-add', list: 'deny', kind: 'command', text: 'rm -rf *' });
  assert(/already/.test(last.note.text));
  await say({ type: 'settings:rule-add', list: 'allow', kind: 'site', text: 'no site' });
  assert.strictEqual(last.note.tone, 'error');
  await say({ type: 'settings:rule-remove', list: 'deny', rule: 'Bash(rm -rf *)' });
  assert.deepStrictEqual(saved().permissions, { allow: ['Bash(npm test)'] });

  fs.writeFileSync(file, JSON.stringify({ ...saved(), advisorModel: 'opus' }));
  await dash.load();
  assert.deepStrictEqual([row('advisor').value, row('advisor').options.map((o) => !!o.off)], ['opus', [false, true, false, false]], 'an advisor below the main model is off');
  assert(/Turns off on January 5, 2027/.test(row('advisor').warn) && /costs more/.test(row('advisor').options[2].note));
  await say({ type: 'settings:set', id: 'advisor', value: 'sonnet' });
  assert.strictEqual(saved().advisorModel, 'opus', 'a weaker advisor is not saved');
  await say({ type: 'settings:set', id: 'advisor', value: 'fable' });
  assert.strictEqual(saved().advisorModel, 'fable');
  today = Date.parse('2027-01-05T12:00:00');
  await dash.load();
  assert(/Turned off by Claude Code since/.test(row('advisor').warn));
  today = Date.parse('2026-12-26T12:00:00');
  await say({ type: 'settings:reset', id: 'advisor' });
  assert.deepStrictEqual([saved().advisorModel, row('advisor'), last.note.text], [undefined, undefined, 'The advisor is now off for Work.']);

  // Setups: one click, the effort for the right model, one Undo.
  const was = saved();
  await say({ type: 'settings:setup', id: 'hard' });
  assert.deepStrictEqual([saved().model, saved().modelSettings['claude-opus-5-6'].effortLevel], ['opus', 'high']);
  assert.deepStrictEqual([last.setups.find((x) => x.on).id, last.guided, row('model').recommended, row('effort').recommended], ['hard', 'Hard problems', 'opus', 'high']);
  await say({ type: 'settings:setup-save', title: ' My  reviews ' });
  assert.deepStrictEqual([last.setups[last.setups.length - 1].title, last.setups[last.setups.length - 1].about, last.setups.find((x) => x.on).own], ['My reviews', 'Opus, high effort', true]);
  await say({ type: 'settings:setup-save', title: 'my reviews' });
  assert.strictEqual(last.note.tone, 'error', 'no name twice');
  const mine = last.setups.find((x) => x.own).id;
  await say({ type: 'settings:setup', id: 'plan' });
  assert.deepStrictEqual([saved().model, saved().permissions.defaultMode, saved().modelSettings, row('planner').value], ['opusplan', 'plan', undefined, 'opus']);
  await say({ type: 'settings:setup', id: mine });
  assert.deepStrictEqual([saved().model, saved().permissions.defaultMode], ['opus', undefined]);
  await say({ type: 'settings:undo', id: last.note.id });
  assert.deepStrictEqual([saved().model, saved().permissions.defaultMode, saved().modelSettings], ['opusplan', 'plan', undefined], 'one Undo for the whole setup');
  await say({ type: 'settings:setup-remove', id: mine });
  await say({ type: 'settings:setup-remove', id: 'plan' });
  assert(!last.setups.some((x) => x.own) && last.setups.some((x) => x.id === 'plan'));
  await say({ type: 'settings:setup', id: 'nope' });
  // Reset to default: everyday choices or everything, never the rules, and one Undo.
  const full = { theme: 'light', model: 'opusplan', outputStyle: 'Learning', cleanupPeriodDays: 365, env: { A: '1', CLAUDE_CODE_SUBAGENT_MODEL: 'haiku', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' }, modelSettings: { 'claude-opus-5-6': { effortLevel: 'high', maxEffortLevel: 'high' }, 'claude-sonnet-5-6': { effortLevel: 'low' } }, permissions: { defaultMode: 'plan', deny: ['Read(.env)'] }, hooks: {} };
  fs.writeFileSync(file, JSON.stringify(full));
  const rest = { env: { A: '1' }, modelSettings: { 'claude-opus-5-6': { maxEffortLevel: 'high' } }, permissions: { deny: ['Read(.env)'] }, hooks: {}, cleanupPeriodDays: 365 };
  await say({ type: 'settings:reset-all', scope: 'everyday' });
  assert.deepStrictEqual(saved(), { ...rest, theme: 'light' });
  await say({ type: 'settings:undo', id: last.note.id });
  assert.deepStrictEqual(saved(), full);
  await say({ type: 'settings:reset-all', scope: 'all' });
  assert.deepStrictEqual(saved(), rest, 'chats kept longer stay');
  await say({ type: 'settings:reset-all', scope: 'all' });
  assert(/already/.test(last.note.text));
  fs.writeFileSync(file, JSON.stringify(was, null, 2));
  assert(last.advice.link && !/http/.test(JSON.stringify(last.advice)));
  await say({ type: 'settings:advice-open', id: last.advice.id });
  assert.deepStrictEqual(urls, ['https://code.claude.com/docs/en/advisor']);
  await dash.load();
  await say({ type: 'settings:open' });
  assert.deepStrictEqual(opened, [file]);
  const good = last;

  signedIn = false;
  await dash.load();
  assert(row('effort').off && /sign in/.test(row('effort').about));
  folder = tmp; // the account's own folder is this "project"'s .claude
  acc.folder = path.join(tmp, '.claude');
  await dash.load();
  assert(row('theme').value === 'default' && !fs.existsSync(acc.folder), 'no settings file: the defaults, and looking makes nothing');
  await say({ type: 'settings:set', id: 'tips', value: 'off' });
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'settings.json'), 'utf8')), { spinnerTipsEnabled: false });
  assert.strictEqual(row('tips').project, undefined);
  put('.claude/settings.json', '{ "theme": ');
  await say({ type: 'settings:set', id: 'tips', value: 'on' });
  assert(last.failed && last.note.tone === 'error' && fs.readFileSync(path.join(tmp, '.claude', 'settings.json'), 'utf8') === '{ "theme": ', 'a broken file is left alone');
  console.log('PASS the section: set, reset, undo, rules, project and organization settings, a broken file');

  // ---------- the view ----------
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const handlers = {}, win = { DashboardSections: {} }, posted = [];
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'claude-settings.js'), 'utf8'), { window: win, document: { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => null } });
  const draw = (data) => win.DashboardSections.claude.render({ data, loading: false, error: '', account: { id: 'w', label: 'Work' }, esc, icon: () => '', post: (m) => posted.push(JSON.parse(JSON.stringify(m))) });
  const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act: `cs-${act}`, id } }) } });
  const change = (act, id, value, checked) => handlers.change({ target: { value, checked, dataset: { act: `cs-${act}`, id } } });
  let html = draw(good);
  assert(/Latest advice from the Claude docs/.test(html) && !/advice/.test(draw({ ...good, advice: null })), 'no advice, no box');
  assert(/New chats use <b>the default model<\/b>/.test(html) && /<b>Learning<\/b> is set only in the project crm/.test(html));
  assert(/The open project uses its own: <b>Concise<\/b>/.test(html));
  click('pick', 'style:Learning');
  click('pick', 'planner:opus');
  click('setup', 'hard');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:set', id: 'style', value: 'Learning' }, { type: 'settings:setup', id: 'hard' }], 'a choice that would not work sends nothing');
  const hard = { ...good, guided: 'Hard problems', groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((x) => (x.id === 'effort' ? { ...x, recommended: 'high' } : x)) })) };
  assert(/<span>High<\/span><small>\(recommended\)<\/small>/.test(draw(hard)) && !/\(recommended\)/.test(draw(good)));
  click('name');
  handlers.input({ target: { value: 'Mine', dataset: { act: 'cs-title' } } });
  click('name-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:setup-save', title: 'Mine' }]);
  click('tab', 'all');
  html = draw(good);
  assert(html.includes('Pirate &lt;b&gt;') && !html.includes('<b>Pirate') && !/\sstyle=|\son[a-z]+=/.test(html), 'nothing from a file is markup');
  for (const g of cs.GROUPS) assert(html.includes(g.title));
  assert(/The open project uses its own/.test(html) && /Set by your organization/.test(html) && !/cs-rules-list/.test(html));
  change('set', 'style', 'Learning');
  change('check', 'compact', 'on', false);
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:set', id: 'style', value: 'Learning' }, { type: 'settings:set', id: 'compact', value: 'off' }]);
  change('set', 'keep', '90');
  assert.strictEqual(posted.splice(0).length, 1, 'keeping chats longer saves at once');
  change('set', 'keep', '7');
  html = draw(good);
  assert(!posted.length && /Keep old chats for only 7 days\?/.test(html), 'a shorter time asks first');
  click('ask-no', 'keep');
  assert(!/Keep old chats for only/.test(draw(good)) && !posted.length);
  change('set', 'keep', '7');
  click('ask-yes', 'keep');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:set', id: 'keep', value: '7' }]);
  click('rules');
  click('add', 'deny');
  handlers.input({ target: { value: 'rm -rf *', dataset: { act: 'cs-rule', id: 'deny' } } });
  click('add-yes', 'deny');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:rule-add', list: 'deny', kind: 'command', text: 'rm -rf *' }]);
  assert(/value="rm -rf \*"/.test(draw({ ...good, note: { id: 98, tone: 'error', text: 'No' } })), 'a refused rule stays in the form');
  click('add-yes', 'deny');
  assert(!/class="cs-form"/.test(draw({ ...good, note: { id: 99, tone: 'ok', text: 'Added' } })));
  click('rule-remove', 'allow:0');
  assert.deepStrictEqual(posted.pop(), { type: 'settings:rule-remove', list: 'allow', rule: 'Bash(npm test)' });
  handlers.input({ target: { value: 'vim', dataset: { act: 'cs-search' } } });
  html = draw(good);
  assert(/Vim keys/.test(html) && !/Output style/.test(html));
  click('tab', 'changed');
  html = draw(good);
  posted.length = 0;
  click('reset-all');
  assert(!posted.length && /to Claude Code's default\?/.test(draw(good)), 'asks first');
  click('reset-all-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:reset-all', scope: 'all' }]);
  assert(/>Theme</.test(html) && !/Vim keys/.test(html), 'only what was changed');
  assert(/isn&#39;t valid JSON/.test(draw({ failed: last.failed, groups: [], note: null })));
  console.log('PASS the view: saves at once, asks before chats are deleted, rules, search');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
