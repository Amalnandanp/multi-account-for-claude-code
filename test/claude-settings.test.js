// Claude settings in the dashboard: each setting's place in the file (src/claude-settings.js), the section
// (src/claude-settings-section.js) and its view (media/claude-settings.js), in made-up folders. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const cs = require('../src/claude-settings');
const overrides = require('../src/skill-overrides');
const { createClaudeSettingsSection } = require('../src/claude-settings-section');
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
  for (const s of cs.SETTINGS.filter((x) => x.write && x.kind !== 'advisor')) {
    const ids = s.kind === 'toggle' ? ['on', 'off'] : s.options().map((o) => o.id);
    assert.strictEqual(new Set(ids).size, ids.length, `${s.id}: no choice twice`);
    for (const id of ids) {
      const next = s.write(base, id, ctx);
      assert.strictEqual(s.read(next, ctx).id, id, `${s.id}: ${id} reads back`);
      assert.deepStrictEqual([next.env, next.permissions.allow], [base.env, ['Bash(ls)']], `${s.id}: other keys stay`);
      assert.deepStrictEqual(s.write(next, cs.DEFAULT, ctx), base, `${s.id}: the default removes the key`);
    }
    assert.strictEqual(s.read(base, ctx).isDefault === undefined ? s.read(base, ctx).id : s.read(base, ctx).isDefault, s.read(base, ctx).isDefault === undefined ? cs.DEFAULT : true, `${s.id}: nothing set is the default`);
    if (s.kind === 'choice') assert.strictEqual(s.write(base, 'made-up', ctx), null, `${s.id}: only its own choices`);
  }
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
  const opened = [];
  const section = createClaudeSettingsSection({
    watchMs: 0,
    host: {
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
  assert.strictEqual(row('advisor').other, 'Opus');
  await say({ type: 'settings:set', id: 'advisor', value: 'sonnet' });
  assert.strictEqual(saved().advisorModel, 'opus', 'the advisor can only be turned off');
  await say({ type: 'settings:reset', id: 'advisor' });
  assert.strictEqual(saved().advisorModel, undefined);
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
  assert(html.includes('Pirate &lt;b&gt;') && !html.includes('<b>Pirate') && !/\sstyle=|\son[a-z]+=/.test(html), 'nothing from a file is markup');
  for (const g of cs.GROUPS) assert(html.includes(g.title));
  assert(/This project uses Concise/.test(html) && /Set by your organization/.test(html) && !/cs-rules-list/.test(html));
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
  assert(/isn&#39;t valid JSON/.test(draw({ failed: last.failed, groups: [], note: null })));
  console.log('PASS the view: saves at once, asks before chats are deleted, rules, search');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
