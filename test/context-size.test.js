// The account's model and context size (src/context-size.js) and how the Checks tab shows them: read with
// `claude -p /context`, kept per account, not asked while signed out, a size to pick only when none can be read.
// Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const cs = require(path.join(ROOT, 'src', 'context-size.js'));
const sk = require(path.join(ROOT, 'src', 'skills.js'));
const { createSkillsSection } = require(path.join(ROOT, 'src', 'skills-section.js'));

const answer = (model, size) => ({ code: 0, stdout: JSON.stringify({ is_error: false, result: `## Context Usage\n\n**Model:** ${model}  \n**Tokens:** 30.1k / ${size} (3%)\n\n| Category | Tokens |\n` }) });
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'context-size-')));
const home = path.join(tmp, 'home');
const tick = async (s) => { await s.pending(); await new Promise((r) => setImmediate(r)); };

(async () => {
  // ---------- reading the answer ----------
  assert.deepStrictEqual(['200k', '1m', '1.5M', '1,000,000', '0', 'lots', ''].map(cs.tokensOf), [200000, 1000000, 1500000, 1000000, 0, 0, 0]);
  assert.deepStrictEqual(cs.parseContext(answer('claude-opus-5-5', '1m').stdout), { model: 'claude-opus-5-5', name: 'Opus 5.5', tokens: 1000000 });
  assert.deepStrictEqual(cs.parseContext(answer('claude-sonnet-4-5-20250929[1m]', '200k').stdout).name, 'Sonnet 4.5');
  for (const bad of ['', 'not json', '{}', 'null', JSON.stringify({ is_error: true, result: answer('claude-opus-5-5', '1m').stdout }), JSON.stringify({ result: '**Model:** claude-opus-5-5' }), JSON.stringify({ result: '**Tokens:** 1k / 200k (1%)' })]) assert.strictEqual(cs.parseContext(bad), null);
  assert(cs.ARGS.includes('--safe-mode') && cs.ARGS.join(' ').includes('--setting-sources user') && cs.ARGS.includes('--no-session-persistence'), 'runs like the usage refresh');
  console.log('PASS the size and model Claude Code prints');

  // ---------- keeping it ----------
  let t = 1e6, size = '200k', calls = [], ready = 0, signedIn = true;
  const sizes = cs.createContextSizes({
    now: () => t,
    signedIn: () => signedIn,
    run: async (acc, args) => {
      calls.push([acc.id, args[args.indexOf('--model') + 1]]);
      const m = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'opus';
      return answer(m === 'fable' ? 'fable' : `claude-${m}-5-5`, size);
    },
  });
  const a = { id: 'a', folder: '/a' }, b = { id: 'b', folder: '/b' };
  const on = () => ready++;
  assert.deepStrictEqual(sizes.own(a, on), { state: 'reading' });
  sizes.own(a, on);
  await tick(sizes);
  assert.strictEqual(calls.length, 1, 'one read at a time');
  assert.strictEqual(ready, 1);
  assert.strictEqual(sizes.own(a, on).value.tokens, 200000);
  assert.strictEqual(sizes.own(b, on).state, 'reading', 'each account has its own');
  await tick(sizes);
  sizes.own(a, on, { force: true });
  assert.strictEqual(calls.length, 2, 'not again right after a read');
  t += 20 * 1000;
  ready = 0;
  sizes.own(a, on, { force: true });
  await tick(sizes);
  assert.deepStrictEqual([calls.length, ready], [3, 0], 'the same answer redraws nothing');
  t += 6 * 60 * 1000;
  size = '1m';
  assert.strictEqual(sizes.own(a, on).value.tokens, 200000, 'the old size shows while it is read again');
  await tick(sizes);
  assert.deepStrictEqual([sizes.own(a, on).value.tokens, ready], [1000000, 1]);
  sizes.others(a, on);
  await tick(sizes);
  assert.deepStrictEqual(sizes.others(a, on).value.map((c) => c.name), ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5'], 'a short name Claude Code does not know is left out');
  signedIn = false;
  calls = [];
  assert.deepStrictEqual(sizes.own(a, on), { state: 'signed-out' });
  assert.strictEqual(calls.length, 0, 'never asked while signed out');
  for (const r of [undefined, { code: 1, stdout: answer('claude-opus-5-5', '1m').stdout }]) {
    const none = cs.createContextSizes({ run: async () => r });
    none.own(a);
    await tick(none);
    assert.deepStrictEqual(none.own(a), { state: 'unknown' }, 'no CLI, or one without /context');
  }
  console.log('PASS kept per account, read again when old, not asked while signed out');

  // ---------- the section and the view ----------
  const acc = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work') };
  fs.mkdirSync(path.join(acc.configDir, 'skills', 'one'), { recursive: true });
  fs.writeFileSync(path.join(acc.configDir, 'skills', 'one', 'SKILL.md'), `---\ndescription: ${'x'.repeat(993)}\n---\nDo it.\n`);
  let reply = (m) => answer(`claude-${m || 'opus'}-5-5`, m === 'haiku' ? '200k' : '1m');
  let asked = [];
  let changed = () => {};
  const make = (context) =>
    createSkillsSection({
      host: { workspaceFolders: () => [], openFile() {}, reveal() {}, copy() {}, openUrl() {}, home, managedDir: null, context },
      cache: sk.createCache({ watcher: () => ({ dispose() {} }) }),
      onChange: () => changed(),
    });
  const run = async (_, args) => {
    const m = args.includes('--model') ? args[args.indexOf('--model') + 1] : '';
    asked.push(m);
    return reply(m);
  };
  const next = () => new Promise((r) => (changed = r));

  const handlers = {};
  let body = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const sandbox = { window: { ICONS: {} }, document: { addEventListener: (k, f) => (handlers[k] = handlers[k] || []).push(f), querySelector: (s) => (s === '.dash-body' ? body : null), querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
  const view = sandbox.window.DashboardSections.skills;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const posted = [];
  const draw = (data) => view.render({ data, loading: false, error: '', account: { id: 'w', label: 'Work' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: (n) => `<i data-icon="${n}"></i>` });
  const click = (dataset) => handlers.click.forEach((f) => f({ target: { dataset, closest: (s) => (s.startsWith('[data-act') ? { dataset } : null) } }));

  const section = make({ run, signedIn: () => true });
  let wait = next();
  let d = await section.load(acc);
  assert.strictEqual(d.checks.context.state, 'reading');
  draw(d);
  click({ act: 'skills-tab', id: 'checks' });
  let html = draw(d);
  assert(html.includes('Reading the context size…') && html.includes('<b>…</b>') && !html.includes('skills-context') && !html.includes('of the room'), 'no number is shown before the size is known');
  await wait;
  d = await section.load(acc);
  assert.deepStrictEqual(d.checks.context, { state: 'ready', model: 'Opus 5.5', tokens: 1000000, budget: 40000 });
  html = draw(d);
  assert(html.includes('Opus 5.5 · 1M tokens') && html.includes('of 40,000 characters') && !html.includes('skills-context'), 'model and size as text, no drop-down');
  assert(/1,000 characters · 3% of the room/.test(html), 'each big entry says its share of the room');
  assert(html.includes('aria-expanded="false"') && html.includes('Other models'));
  assert.deepStrictEqual(asked, [''], 'other models are not read until opened');

  click({ act: 'skills-models', id: '' });
  assert.deepStrictEqual(posted.pop(), { type: 'skills:models', open: true });
  assert(body.innerHTML.includes('Reading the other models…'));
  wait = next();
  let loads = 0;
  await section.onMessage({ type: 'skills:models', open: true }, acc, { load: async () => { loads++; d = await section.load(acc); } });
  assert.strictEqual(loads, 1);
  await wait;
  d = await section.load(acc);
  assert.deepStrictEqual(d.checks.others.list.map((o) => [o.model, o.budget]), [['Fable 5.5', 40000], ['Sonnet 5.5', 40000], ['Haiku 5.5', 8000]], "the account's own model is not repeated");
  html = draw(d);
  assert(html.includes('Haiku 5.5') && html.includes('200k tokens · the list takes 13% of 8,000 characters'));
  assert(!/style=/.test(html), 'no inline styles');
  section.dispose();

  // Can't be read, or signed out: a size to pick, marked as the person's choice.
  for (const [context, why] of [[{ run: async () => undefined, signedIn: () => true }, 'didn&#39;t say'], [{ run, signedIn: () => false }, 'isn&#39;t signed in']]) {
    const s = make(context);
    asked = [];
    wait = next();
    d = await s.load(acc);
    if (d.checks.context.state === 'reading') {
      await wait;
      d = await s.load(acc);
    }
    html = draw(d);
    assert(html.includes('Your choice:') && html.includes('400k tokens') && html.includes(why) && !html.includes('Other models'), why);
    assert.deepStrictEqual(asked, []);
    s.dispose();
  }
  console.log('PASS the Checks tab: model and size, share of the room, other models on demand, a size to pick otherwise');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
