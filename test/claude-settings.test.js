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

/** What Claude Code answers when it is asked which models an account can pick (src/context-size.js, LIST_INPUT). */
const VERSIONS = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' };
const listAnswer = (ids = Object.keys(VERSIONS), main = 'opus') => ({ code: 0, stdout: `${JSON.stringify({ type: 'control_response', response: { response: { account: { email: 'someone@example.com' }, models: [{ value: 'default', resolvedModel: VERSIONS[main], supportsAutoMode: true }, ...ids.map((id) => ({ value: id, resolvedModel: VERSIONS[id], ...(id !== 'haiku' && { supportsAutoMode: true }) })), { value: 'foo', resolvedModel: 'foo' }] } } })}\n` });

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
  const ultra = cs.SETTINGS.find((x) => x.id === 'ultracode');
  assert.deepStrictEqual([ultra.read({}), ultra.write({}, 'on'), ultra.write({ ultracode: true }, 'off'), cs.resetAll({ ultracode: true, a: 1 }, ['ultracode'])], [{ id: 'off', isDefault: true }, { ultracode: true }, {}, { a: 1 }], 'Ultracode is off unless picked');
  assert(/limit faster/.test(ultra.warn) && !cs.EVERYDAY.includes('ultracode'), 'says what it costs, and is only in All settings');
  assert.deepStrictEqual(cs.SETTINGS.find((x) => x.id === 'mode').options({}).map((o) => o.label).slice(1), ['Manual', 'Accept edits', 'Plan', 'Auto'], 'named and ordered as in the Claude Code panel');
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
  assert.deepStrictEqual(['2026-12-20', '2026-12-26', '2027-01-06'].map((d) => adviceOn(good0, d).length > 0), [false, true, false], 'advice goes away by itself');
  assert.deepStrictEqual(adviceOn(good0, '2026-12-26', good0.advice.map((a) => a.id)), []);
  const feed = { advice: ['2026-12-01', '2026-12-20', '2026-12-10', '2026-12-30'].map((from, i) => ({ id: `t${i}`, from, until: '2027-02-01' })) };
  assert.deepStrictEqual(adviceOn(feed, '2026-12-26', []).map((a) => a.id), ['t1', 't2', 't0'], 'newest first, none before its day');
  const evil = check({ ...packaged, setups: [{ id: 'x1', title: 'A', about: 'b', set: { model: 'opus', mode: 'bypassPermissions' } }, { id: 'x2', title: 'A', about: 'b', set: { model: 'rm -rf' } }, { id: 'x3', title: 'Fine', about: 'b', set: { model: 'opus', env: { A: 1 } } }], advice: [{ id: 'a1', title: 'T', from: '2026-01-01', until: '2028-01-01', text: 'Hi', url: 'https://evil.example/' }, { id: 'a2', title: 'T', from: 'x', until: 'y', text: 'Hi' }, { id: 'a3', from: '2026-01-01', until: '2028-01-01', text: 'No name' }] });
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
  assert.strictEqual(createModelGuide({ state: { get: (k) => k !== KEY ? undefined : ({ at: 1, guide: { ...packaged, updated: '2020-01-01' } }) } }).current().updated, packaged.updated);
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
  let version = '2.1.358', asked = 0, redraws = 0, signedIn = true, folder = project;
  const opened = [], urls = [];
  const mem = new Map([[KEY, { at: Date.now() }]]), state = { get: (k) => mem.get(k), update: async (k, v) => void mem.set(k, v) };
  let today = Date.parse('2026-12-26T12:00:00');
  const section = createClaudeSettingsSection({
    watchMs: 0,
    now: () => today,
    guide: createModelGuide({ state, fetch: async () => ({ status: 404 }) }),
    host: {
      state, openUrl: (u) => urls.push(u),
      projectFolder: () => folder, managedDir: path.join(tmp, 'managed'), signedIn: () => signedIn, openFile: (f) => opened.push(f), changed: () => redraws++, version: () => version,
      run: async (a, args, opts) => (asked++, assert.strictEqual(a, acc), assert(args.includes('--safe-mode') && /initialize/.test(opts.input)), listAnswer()),
    },
  });
  let last;
  const dash = { load: async () => (last = await section.load(acc)) };
  const say = (m) => section.onMessage(m, acc, dash);
  const row = (id) => last.groups.flatMap((g) => g.rows).find((r) => r.id === id);
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  await dash.load();
  assert.deepStrictEqual([row('effort').off, row('effort').loading, asked], [true, true, 1], 'effort waits for the model, and says so');
  await section.pending();
  await dash.load();
  assert(asked === 1 && redraws === 1 && !row('effort').off && !row('effort').loading && /Opus 5\.6/.test(row('effort').about));
  // The same answer has the versions, and is kept for an hour.
  await dash.load();
  const versionsOf = (id) => row(id).options.map((o) => `${o.label} ${o.version || '-'}`);
  assert.deepStrictEqual([asked, versionsOf('model'), versionsOf('planner'), versionsOf('helpers').slice(0, 4)], [1, ['Default -', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5', 'Fable 5.2'], ['Same as main -', 'Opus 5.6'], ['Same as main -', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5']], 'versions as Claude Code names them');
  assert(row('effort').options.every((o) => !o.version));
  const means = (id) => row(id).options[0].means;
  assert.deepStrictEqual([means('model'), means('planner'), means('helpers'), means('effort'), last.setups[0].about], ['Opus 5.6', 'Opus 5.6', 'Opus 5.6', 'Medium', 'Recommended by Claude: Opus 5.6, medium effort'], 'what Default stands for now');
  const asItWas = fs.readFileSync(file, 'utf8');
  const modeWith = async (v, extra) => ((version = v), put('acc/settings.json', { ...JSON.parse(asItWas), ...extra }), await dash.load(), means('mode'));
  assert.deepStrictEqual([await modeWith('2.1.358'), await modeWith('2.1.358', { model: 'haiku' }), await modeWith('2.1.358', { disableAutoMode: 'disable' }), await modeWith('2.1.282'), await modeWith(''), await modeWith('3.0.0')], ['Auto', 'Manual', 'Manual', undefined, undefined, 'Auto'], 'the mode new chats start in by themselves, only when it is known');
  version = '2.1.358';
  fs.writeFileSync(file, asItWas);
  await dash.load();
  assert.strictEqual(means('style'), 'Standard');
  assert(['model', 'effort'].every((id) => row(id).value === 'default') && !saved().model, 'and nothing is saved for it');
  assert.deepStrictEqual(last.groups.map((g) => g.id), cs.GROUPS.map((g) => g.id));
  assert.deepStrictEqual([row('theme').value, row('theme').changed, row('vim').changed, row('advisor')], ['dark', true, false, undefined]);
  assert.deepStrictEqual([row('style').project, row('language').project, row('mode').project], ['Concise', 'French', 'Plan in a terminal'], 'what the open project changes');
  assert.deepStrictEqual([row('memory').locked, row('memory').value], [true, 'off'], 'set by the organization');
  assert(row('style').options.some((o) => o.id === 'Pirate <b>' && o.note === 'Talks like one'));
  assert(!JSON.stringify(last).includes(tmp) && !/example\.com/.test(JSON.stringify(last)), 'no path or email reaches the page');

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
  assert.strictEqual(last.unmatched, false);
  await say({ type: 'settings:set', id: 'mode', value: 'plan' });
  assert.deepStrictEqual([last.setups.some((x) => x.on), last.unmatched, last.near], [false, true, 'Hard problems'], 'only the starting mode differs');
  await say({ type: 'settings:undo', id: last.note.id });
  await say({ type: 'settings:set', id: 'helpers', value: 'haiku' });
  assert.deepStrictEqual([last.setups.some((x) => x.on), last.unmatched, last.near, last.guided], [false, true, '', 'Hard problems']);
  assert.strictEqual(last.now, 'Opus, high effort, Haiku helpers');
  await say({ type: 'settings:setup', id: 'everyday' });
  await say({ type: 'settings:setup', id: 'hard' });
  assert.deepStrictEqual([last.setups.find((x) => x.on).id, last.unmatched], ['hard', false]);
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
  assert(last.tips[0].link && last.tips[0].title && /^[A-Z][a-z]+ \d+, 20\d\d$/.test(last.tips[0].date) && !/http/.test(JSON.stringify(last.tips)));
  await say({ type: 'settings:advice-open', id: last.tips[0].id });
  assert.deepStrictEqual(urls, [require('../src/model-guide.json').advice.find((a) => a.id === last.tips[0].id).url]);
  await dash.load();
  await say({ type: 'settings:open' });
  assert.deepStrictEqual(opened, [file]);
  await say({ type: 'settings:tips-fold', folded: true });
  await dash.load();
  assert(last.tipsFolded, 'a closed list stays closed');
  await say({ type: 'settings:tips-fold', folded: false });
  await dash.load();
  assert(!last.tipsFolded);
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

  // ---------- a Claude Code that takes its time ----------
  {
    const slow = { id: 's', label: 'Slow', folder: path.join(tmp, 'slow') };
    const f = put('slow/settings.json', { model: 'sonnet', modelSettings: { 'claude-sonnet-5-6': { effortLevel: 'medium' } } });
    let waiting = [];
    const release = async () => {
      while (waiting.length) {
        waiting.splice(0).forEach((go) => go());
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    const kept = new Map([[KEY, { at: Date.now() }]]);
    const sec = createClaudeSettingsSection({
      watchMs: 0,
      guide: createModelGuide({ state: { get: (k) => kept.get(k), update: async (k, v) => void kept.set(k, v) }, fetch: async () => ({ status: 404 }) }),
      host: {
        state: { get: () => undefined, update: async () => {} }, openUrl() {}, projectFolder: () => '', managedDir: path.join(tmp, 'none'), signedIn: () => true, openFile() {}, changed() {},
        run: async () => {
          await new Promise((go) => waiting.push(go));
          return listAnswer();
        },
      },
    });
    let got;
    const d = { load: async () => (got = await sec.load(slow)) };
    const now = () => [(got.setups.find((x) => x.on) || {}).id, got.unmatched, got.groups.flatMap((g) => g.rows).find((r) => r.id === 'effort').value];
    const send = (m) => sec.onMessage(m, slow, d);
    const soon = () => new Promise((r) => setTimeout(r, 40));
    await d.load();
    assert.deepStrictEqual([now()[0], now()[1], got.checking], [undefined, false, true], 'a saved effort: nothing is said before the model is known');
    const first = send({ type: 'settings:setup', id: 'hard' });
    await soon();
    assert.deepStrictEqual(now(), ['hard', false, 'high'], 'the picked setup shows while Claude Code is still asked');
    const second = send({ type: 'settings:setup', id: 'design' });
    await soon();
    assert.deepStrictEqual(now(), ['design', false, 'medium']);
    await release();
    await Promise.all([first, second]);
    const at = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.deepStrictEqual([now(), at.model, at.modelSettings['claude-opus-5-6']], [['design', false, 'medium'], 'opus', { effortLevel: 'medium' }], 'the last pick wins');
    await release();
    await sec.pending();
    waiting = [];
    await send({ type: 'settings:setup', id: 'save' });
    assert.deepStrictEqual([now(), waiting.length], [['save', false, 'low'], 0], 'known models need no question');
    await send({ type: 'settings:set', id: 'helpers', value: 'opus' });
    assert.deepStrictEqual(now(), [undefined, true, 'low']);
    const reset = send({ type: 'settings:reset-all', scope: 'everyday' });
    await soon();
    assert.deepStrictEqual(now().slice(0, 2), ['default', false], 'Reset to default picks Default at once');
    await release();
    await reset;
    console.log('PASS a slow Claude Code: the pick shows at once, the last pick wins, nothing wrongly unmatched');
  }

  // ---------- models an account can't use, and a Claude Code that doesn't list them ----------
  let limited;
  {
    const f = put('few/settings.json', { model: 'fable' });
    const few = { id: 'f', label: 'Few', folder: path.dirname(f) };
    let answers = () => listAnswer(['sonnet', 'haiku'], 'sonnet'), asks = [];
    const make = () => createClaudeSettingsSection({
      watchMs: 0, guide: createModelGuide({ state, fetch: async () => ({ status: 404 }) }),
      host: { state: { get: () => undefined, update: async () => {} }, openUrl() {}, projectFolder: () => '', managedDir: path.join(tmp, 'none'), signedIn: () => true, openFile() {}, changed() {}, run: async (a, args) => (asks.push(args), answers(args)) },
    });
    let sec = make(), got;
    const d = { load: async () => (got = await sec.load(few)) };
    const r = (id) => got.groups.flatMap((g) => g.rows).find((x) => x.id === id);
    const text = () => JSON.parse(fs.readFileSync(f, 'utf8'));
    await d.load();
    assert(r('model').options.every((o) => !o.none) && got.setups.every((x) => !x.off), 'nothing is called unavailable before the answer');
    await sec.pending();
    await d.load();
    assert.deepStrictEqual([r('model').options.filter((o) => o.none).map((o) => o.id), r('helpers').options.filter((o) => o.none).map((o) => o.id)], [['opus', 'fable'], ['opus', 'fable']]);
    assert(/doesn't offer Fable to Few/.test(r('model').missing) && !r('helpers').missing, 'a saved model that is not available is said');
    assert.deepStrictEqual(got.setups.filter((x) => x.off).map((x) => x.id), ['plan', 'hard', 'design'], 'a setup needs its models');
    await sec.onMessage({ type: 'settings:setup', id: 'hard' }, few, d);
    await sec.onMessage({ type: 'settings:set', id: 'model', value: 'opus' }, few, d);
    assert.deepStrictEqual(text(), { model: 'fable' }, 'none of them can be saved');
    await sec.onMessage({ type: 'settings:set', id: 'model', value: 'sonnet' }, few, d);
    assert.deepStrictEqual([text().model, r('model').missing, r('effort').loading, r('effort').off], ['sonnet', undefined, undefined, undefined], 'another model, and Effort does not wait');
    limited = got;
    assert.deepStrictEqual([r('helpers').options[0].means, got.setups[0].about], ['Sonnet 5.6', 'What Claude Code picks: Sonnet 5.6, medium effort'], 'only the model the docs recommend is called recommended');
    const n = asks.length;
    await sec.onMessage({ type: 'settings:set', id: 'model', value: 'default' }, few, d);
    assert(/Sonnet 5\.6/.test(r('effort').about) && asks.length === n, 'nor for Default');
    // An older Claude Code doesn't answer: nothing is called unavailable, and the model is asked for on its own.
    answers = (args) => (args.includes('/context') ? { code: 0, stdout: JSON.stringify({ result: '**Model:** claude-opus-5-6\n**Tokens:** 10k / 200k (1%)' }) } : { code: 1, stdout: '' });
    sec = make();
    for (let i = 0; i < 3; i++) {
      await d.load();
      await sec.pending();
    }
    assert.strictEqual(got.setups[0].about, 'What Claude Code picks');
    assert(/Opus 5\.6/.test(r('effort').about) && !r('effort').off && r('model').options.every((o) => !o.none));
    console.log('PASS models an account can\'t use are marked and never saved; an older Claude Code still works');
  }

  // ---------- the view ----------
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let listShown = false, timer = null;
  const handlers = {}, win = { DashboardSections: {} }, posted = [];
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'claude-settings.js'), 'utf8'), { window: win, document: { addEventListener: (t, f) => (handlers[t] = f), querySelector: (q) => (q === '.cs-tips ul' && listShown ? {} : null) }, setTimeout: (f) => (timer = f), clearTimeout: () => (timer = null) });
  const drawn = (data) => win.DashboardSections.claude.render({ data, loading: false, error: '', account: { id: 'w', label: 'Work' }, esc, icon: () => '', post: (m) => posted.push(JSON.parse(JSON.stringify(m))) });
  const draw = (data) => drawn({ ...data }); // new data, as each message from the host is
  const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act: `cs-${act}`, id } }) } });
  const change = (act, id, value, checked) => handlers.change({ target: { value, checked, dataset: { act: `cs-${act}`, id } } });
  let html = draw(good);
  const pair = { ...good, tips: [{ id: 'b', title: 'Name <i>', text: 'New <b>', link: true, date: 'December 20, 2026' }, { id: 'a', title: 'Older', text: 'Old', link: false, date: 'December 1, 2026' }] };
  const two = draw(pair);
  assert(/aria-expanded="true"[^]*Claude tips<[^]*2 tips</.test(two) && />Claude tip<\/span><span class="cs-tips-arrow">/.test(draw({ ...good, tips: pair.tips.slice(0, 1) })) && !/cs-tips/.test(draw({ ...good, tips: [] })), 'open at first, with the count only for several; no tips, no row');
  assert(/<p><b>Name &lt;i&gt;<\/b> <span class="cs-hint">\(December 20, 2026\)<\/span> New &lt;b&gt;<\/p><button[^>]*><span>Read more</.test(two) && two.indexOf('December 20') < two.indexOf('December 1,') && two.match(/Read more/g).length === 1, 'each tip on one line: its name, its day, its text, and its link last');
  assert(!/tips-close/.test(two), 'the list folds; tips can\'t be removed here');
  const mounted = () => win.DashboardSections.claude.mounted(null);
  draw({ ...pair, tips: pair.tips.map((t) => ({ ...t, unread: true })) });
  mounted();
  assert.strictEqual(timer, null, 'a folded list is not read');
  listShown = true;
  mounted();
  listShown = false;
  timer();
  assert(!posted.some((m) => m.type === 'settings:tips-read'), 'nor one that was left at once');
  listShown = true;
  mounted();
  timer();
  assert.deepStrictEqual(posted.pop(), { type: 'settings:tips-read', ids: ['b', 'a'] }, 'open on screen for a moment: all of them are read');
  timer = null;
  mounted();
  assert.strictEqual(timer, null, 'said once');
  draw(pair);
  click('tips');
  assert.deepStrictEqual(posted.pop(), { type: 'settings:tips-fold', folded: true }, 'closing the list is remembered');
  assert(!/December 20/.test(draw(pair)));
  click('tab', 'all');
  assert(/aria-expanded="true"[^]*December 20/.test(draw({ ...pair, showTips: 5 })), 'opened from the side panel: on Everyday, with the tips open');
  click('tips');
  assert(!/December 20/.test(draw({ ...pair, showTips: 5 })), 'once');
  click('tips');
  posted.length = 0;
  html = draw(good);
  assert(!/New chats use/.test(html));
  html = draw(good);
  assert(/data-id="model:opus"[^>]*><span>Opus 5\.6<\/span>/.test(html) && />Fable 5\.2<\/option>/.test(html) && /<span>Opus, high effort</.test(html), 'the version on the model choices, not on the setups');
  assert(/class="cs-seg cs-extra" data-act="cs-pick" data-id="model:fable"/.test(html) && /<select class="cs-seg cs-more/.test(html), 'every choice is a button, with More for when they do not fit');
  {
    const seg = (need, role) => {
      const set = new Set(['tight']);
      return { set, clientWidth: 400, closest: () => role || null, get scrollWidth() { return set.has('tight') ? 300 : need; }, classList: { add: (c) => set.add(c), remove: (c) => set.delete(c) } };
    };
    const [wide, narrow, main, helpers] = [seg(400), seg(520), seg(390, 'roles'), seg(420, 'roles')];
    win.DashboardSections.claude.mounted({ querySelectorAll: () => [wide, narrow, main, helpers] });
    assert(!wide.set.has('tight') && narrow.set.has('tight'), 'More only where the buttons do not fit');
    assert(main.set.has('tight') && helpers.set.has('tight'), 'the model rows change together');
  }
  assert(/The open project uses its own: <b>Concise<\/b>/.test(html));
  click('pick', 'style:Learning');
  click('pick', 'planner:opus');
  click('setup', 'hard');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:set', id: 'style', value: 'Learning' }, { type: 'settings:setup', id: 'hard' }], 'a choice that would not work sends nothing');
  const hard = { ...good, guided: 'Hard problems', groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((x) => (x.id === 'effort' ? { ...x, recommended: 'high' } : x)) })) };
  // A click shows at once, while the host still has the old data; new data from the host replaces it.
  {
    const sent = { ...good, unmatched: false, setups: good.setups.map((x) => ({ ...x, on: x.id === 'everyday' })) };
    drawn(sent);
    click('setup', 'hard');
    const now = drawn(sent);
    assert(/data-id="hard" aria-pressed="true"/.test(now) && /data-id="everyday" aria-pressed="false"/.test(now) && /data-id="model:opus" aria-pressed="true"/.test(now) && /data-id="effort:high" aria-pressed="true"/.test(now) && /Hard problems sets this/.test(now) && !/<b>Custom</.test(now), 'the setup and its choices');
    click('pick', 'helpers:haiku');
    assert(/data-id="helpers:haiku" aria-pressed="true"/.test(drawn(sent)));
    assert(/data-id="everyday" aria-pressed="true"/.test(drawn({ ...sent })), 'the host has the last word');
    posted.length = 0;
  }
  const none = (d, unmatched) => ({ ...d, unmatched, now: 'Mix <i>', setups: d.setups.map((x) => ({ ...x, on: false })) });
  assert(/<span>High<\/span><small>\(recommended\)<\/small>/.test(draw(none(hard, true))) && !/\(recommended\)/.test(draw(none(good, true))));
  {
    const own = draw(none(good, true));
    assert(!/Custom|cs-setup on|aria-pressed="true"[^>]*><span class="cs-dot"/.test(own) && /Your own choices<\/h2>/.test(own) && /Create your setup/.test(own), 'choices that match no setup: none is picked, and they can be saved');
  }
  assert(good.setups[0].id === 'default' && /aria-pressed="true"[^]*<b>Default<[^]*<h2>Claude Code&#39;s defaults/.test(draw({ ...good, unmatched: false, setups: good.setups.map((x) => ({ ...x, on: x.id === 'default' })) })), 'Default is always the first setup');
  const matched = draw({ ...good, unmatched: false, setups: good.setups.map((x) => ({ ...x, on: x.id === 'hard' })) });
  assert(/Hard problems sets this/.test(matched) && !/data-key="unmatched"/.test(matched) && !/\(recommended\)/.test(matched));
  const off = (n) => ({ ...good, groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((x) => (x.id === 'planner' ? { ...x, value: 'default', options: [{ id: 'default', label: 'Same as main' }, { id: 'opus', label: 'Opus', ...(n && { off: 'Why <b>' }) }] } : x)) })) });
  assert(/<div class="cs-cover"><div inert>[^]*?<p class="cs-info"><span>Why &lt;b&gt;</.test(draw(off(true))) && !/cs-cover/.test(draw(off(false))), 'a row with nothing to pick is covered by the reason');
  {
    const no = draw(limited);
    assert(/class="cs-setup off"[^>]*><button[^>]*data-id="hard"[^>]*aria-disabled="true" data-tip="Claude Code doesn&#39;t offer Opus to Few\."/.test(no) && /data-id="model:opus"[^>]*aria-disabled="true"[^>]*><span>Opus<\/span><small>\(unavailable\)/.test(no) && / disabled>Fable \(unavailable\)<\/option>/.test(no));
    click('setup', 'hard');
    click('pick', 'model:opus');
    assert(!posted.length, 'and cannot be picked');
    const wait = draw({ ...good, groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((x) => (x.id === 'effort' ? { ...x, off: true, loading: true } : x)) })) });
    assert(/data-key="effort">[^]*cs-cover[^]*role="status"><span class="spin">[^]*Checking the model…/.test(wait) && !/class="spin"/.test(draw(good)), 'a spinner while Effort waits');
  }
  assert(/data-id="model:default"[^>]*><span>Default<\/span><small>Opus 5\.6<\/small>/.test(draw(good)) && /<span>Recommended by Claude: Opus 5\.6, medium effort</.test(draw(good)));
  html = draw(good);
  assert(/<h2>Quick setup<\/h2>[^]*class="cs-setups"[^]*data-act="cs-name">Create your setup<\/button><\/div>/.test(html), 'Create your setup is a link under the setups');
  assert(!/"cs-reset"/.test(html), 'no Reset per setting');
  const noText = { ...good, groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((x) => (x.id === 'credit' ? { ...x, value: 'off' } : x)) })) };
  click('tab', 'all');
  assert(/data-act="cs-reset" data-id="credit"/.test(draw(good)) && draw(good).match(/"cs-reset"/g).length === 1 && !/"cs-reset"/.test(draw(noText)), "only for a switch with the person's own text");
  click('tab', 'everyday');
  click('name');
  html = draw(good);
  assert(/class="cs-setups"[^]*data-act="cs-title"[^]*data-act="cs-name-yes"[^>]* disabled/.test(html) && !/data-act="cs-name"/.test(html), 'the name is typed in the list');
  handlers.input({ target: { value: ' hard  Problems', dataset: { act: 'cs-title' } } });
  click('name-yes');
  assert(!posted.length && /already a setup with this name/.test(draw(good)), 'no name twice');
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
  const top = (data) => win.DashboardSections.claude.actions({ data, error: '', account: { id: 'w' } });
  assert(/data-act="cs-reset-all">Reset to default</.test(top(good)) && !/"cs-reset-all"/.test(html), 'Reset to default is on the title line, not in the page');
  const plain = { ...good, groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((x) => ({ ...x, changed: false })) })) };
  assert(/ disabled>/.test(top(plain)) && / disabled>/.test(top(null)), 'nothing to reset, nothing to click');
  const bare = { ...plain, groups: plain.groups.map((g) => ({ ...g, rows: g.rows.map((x) => (x.lists ? { ...x, lists: x.lists.map((l) => ({ ...l, rules: [] })) } : x)) })) };
  const empty = draw(bare);
  assert(/class="dc-art"/.test(empty) && />Nothing changed yet</.test(empty) && />Changed by you</.test(empty) && !/cs-foot|cs-search/.test(empty), 'a picture instead of the search and the bottom line; the tab stays');
  assert(/class="cs-foot"/.test(draw(good)) && !/dc-art/.test(draw(good)), 'with a change, the page is as before');
  click('reset-all');
  assert(!posted.length && /<dialog class="sk-dialog sk-confirm"[^>]*data-key="reset-all"[^]*to Claude Code's default\?<\/h2>/.test(draw(good)), 'asks first, in a pop-up');
  click('reset-all-no');
  assert(!posted.length && !/<dialog/.test(draw(good)));
  click('reset-all');
  click('reset-all-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:reset-all', scope: 'all' }]);
  assert(/>Theme</.test(html) && !/Vim keys/.test(html), 'only what was changed');
  assert(/isn&#39;t valid JSON/.test(draw({ failed: last.failed, groups: [], note: null })));
  const panel = (p) => draw({ ...good, groups: good.groups.map((g) => ({ ...g, rows: g.rows.map((r) => (r.id === 'mode' ? { ...r, panel: p } : r)) })) });
  click('tab', 'everyday');
  assert(/starts &lt;b&gt;[^]*data-act="cs-panel-mode">Use Plan there too</.test(panel({ text: 'starts <b>', use: 'Use Plan there too' })) && !/cs-panel-mode/.test(panel({ text: 'x' })) && !/cs-panel-mode/.test(panel(null)));
  posted.length = 0;
  click('panel-mode');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'settings:panel-mode' }]);
  console.log('PASS the view: saves at once, asks before chats are deleted, rules, search');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
