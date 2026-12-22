// Skills checks (src/skills-checks.js) and the Checks tab (media/skills.js): which copy wins on a name clash,
// SKILL.md problems, the skill list's room, and skills that run commands or skip prompts. Read only: the test also
// checks that no skill file changes. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const sk = require(path.join(__dirname, '..', 'src', 'skills.js'));
const ck = require(path.join(__dirname, '..', 'src', 'skills-checks.js'));
const { createSkillsSection, viewData } = require(path.join(__dirname, '..', 'src', 'skills-section.js'));

const ROOT = path.join(__dirname, '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skills-checks-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (dir, header, body = 'Do the thing.\n') => write(path.join(dir, 'SKILL.md'), `---\n${header}\n---\n${body}`);

const acc = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work') };
const managed = path.join(tmp, 'managed');
const project = path.join(tmp, 'proj');
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
const personal = (n) => path.join(acc.configDir, 'skills', n);
const proj = (n) => path.join(project, '.claude', 'skills', n);

// Same name in three places, and a command that a skill hides.
skill(path.join(managed, '.claude', 'skills', 'deploy'), 'description: Company deploy');
skill(personal('deploy'), 'description: Personal deploy');
skill(proj('deploy'), 'description: Project deploy');
skill(proj('review'), 'description: Project review');
write(path.join(acc.configDir, 'commands', 'review.md'), '---\ndescription: Old review command\n---\nReview it.\n');
// Problems.
skill(personal('no-desc'), 'model: opus', '# Tidy up\nSteps.\n');
skill(personal('broken'), 'description: [unclosed');
skill(personal('quotes'), 'description: Deploys: staging first');
skill(personal('long-desc'), `description: ${'a'.repeat(1400)}\nwhen_to_use: ${'b'.repeat(300)}`);
skill(personal('long-file'), 'description: Long one', Array.from({ length: 620 }, (_, i) => `line ${i}`).join('\n'));
skill(personal('bad\u200bname'), 'description: Has a zero-width space');
skill(proj('synced'), 'description: Reserved folder name');
skill(personal('anthropic-skills'), 'description: Reserved for claude.ai');
skill(personal('ship'), 'description: My ship');
skill(personal('renamed'), 'name: deploy\ndescription: Wants the deploy name');
// Safety.
skill(proj('runner'), 'description: Runs things\nallowed-tools: Bash(npm run *) Bash(git push *)\nhooks:\n  PreToolUse:\n    - matcher: Bash', 'Status: !`git status`\nNot a command: x!`nope`\n```!\nnode --version\n```\n');
skill(path.join(managed, '.claude', 'skills', 'company-tool'), 'description: Company tool\nallowed-tools: Read');

// Settings: a second account with a fixed budget and shell commands off.
const acc2 = { id: 's', label: 'Side', configDir: path.join(home, '.claude-side') };
skill(path.join(acc2.configDir, 'skills', 'runner'), 'description: Runs things', '!`ls`\n');
write(path.join(acc2.configDir, 'settings.json'), JSON.stringify({ disableSkillShellExecution: true, skillListingMaxDescChars: 100, env: { SLASH_COMMAND_TOOL_CHAR_BUDGET: '50' } }));

const snapshot = () => {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[p] = fs.readFileSync(p, 'utf8') + fs.statSync(p).mtimeMs;
    }
  };
  walk(tmp);
  return out;
};

(async () => {
  const before = snapshot();
  const result = await sk.scan({ account: acc, workspaceFolders: [project], home, managedDir: managed });
  const all = ck.checkAll(result);
  const one = (name, source) => result.skills.find((s) => s.name === name && (!source || s.source === source));
  const probs = (s) => all.byKey.get(s.key).problems.map((p) => p.id);
  const safe = (s) => all.byKey.get(s.key).safety.map((x) => x.id);

  // ---------- names that clash ----------
  const deploy = all.clashes.find((c) => c.name === 'deploy');
  assert.strictEqual(deploy.winner, one('deploy', 'enterprise').key, 'the company copy wins');
  assert.deepStrictEqual(deploy.hidden.sort(), [one('deploy', 'personal').key, one('deploy', 'project').key].sort(), 'personal and project copies are hidden');
  const review = all.clashes.find((c) => c.name === 'review');
  assert.strictEqual(result.skills.find((s) => s.key === review.winner).kind, 'skill', 'a skill beats an older command, even a personal one');
  assert.deepStrictEqual(probs(one('renamed')), ['header-name-taken'], 'a name: line that another skill already uses');
  console.log('PASS same-name copies: which one Claude Code uses and which are hidden');

  // ---------- problems ----------
  assert.deepStrictEqual(probs(one('no-desc')), ['no-description']);
  assert.deepStrictEqual(probs(one('broken')), ['header'], 'a header that does not parse');
  assert.strictEqual(all.byKey.get(one('broken').key).problems[0].level, 'error');
  assert.deepStrictEqual(probs(one('quotes')), ['header-warning'], 'an unquoted ": " is advice');
  assert.deepStrictEqual(probs(one('long-desc')), ['long-description'], 'description and when_to_use over 1,536 characters');
  assert(all.byKey.get(one('long-desc').key).problems[0].text.includes('1,700'));
  assert.deepStrictEqual(probs(one('long-file')), ['long-file'], 'over 500 lines');
  assert.deepStrictEqual(probs(one('bad\u200bname')), ['name-refused'], 'a zero-width space in the folder name');
  assert.deepStrictEqual(probs(one('synced')), ['name-reserved'], 'a project folder named synced');
  assert.deepStrictEqual(probs(one('anthropic-skills')), ['name-reserved']);
  assert.deepStrictEqual(probs(one('ship')), ['name-built-in']);
  assert.deepStrictEqual(probs(one('deploy', 'personal')), [], 'a clean skill has no problems');
  for (const [name, why] of [
    ['ok-name', ''],
    ['two words', ''],
    ['a<b', '<'],
    ['tab\there', 'blank'],
    ['nbsp\u00a0here', 'blank'],
    ['two  spaces', 'two spaces'],
    [' lead', 'space'],
    ['rtl\u202eflip', 'direction'],
    ['icon\ue001', 'private-use'],
    ['ctrl\u0007', 'control'],
  ]) {
    const got = ck.refusedName(name);
    assert(why ? got.includes(why) : got === '', `${JSON.stringify(name)}: ${got}`);
  }
  // Plugin and claude.ai names are not the person's, so their names are not checked.
  assert.deepStrictEqual(ck.problemsOf({ source: 'plugin', kind: 'skill', name: 'p:a<b', folderName: 'a<b', description: 'x', descriptionChars: 1 }), []);
  console.log('PASS problems: no description, bad header, long description and file, refused and reserved names');

  // ---------- safety ----------
  const runner = one('runner');
  assert.strictEqual(runner.body.shellCommands, 2, 'an inline command after a blank and a ```! block; not x!`...`');
  assert.deepStrictEqual(safe(runner), ['shell', 'tools', 'hooks']);
  assert(all.byKey.get(runner.key).safety[1].text.includes('Bash(npm run *), Bash(git push *)'));
  assert.deepStrictEqual(safe(one('company-tool')), [], 'company skills get no safety notes');
  console.log('PASS safety: runs shell commands, skips permission prompts, has hooks (personal and project only)');

  // ---------- the skill list's room ----------
  const b = all.budget;
  assert.deepStrictEqual(b.budgets, { '200k': 8000, '400k': 16000, '1m': 40000 }, '1% of the context window at about 4 characters a token');
  const listed = result.skills.filter((s) => !s.hiddenBy && (s.invokedBy === 'both' || s.invokedBy === 'claude'));
  assert.strictEqual(b.entries, listed.length);
  assert.strictEqual(b.cut, 1, 'one description is cut');
  const longEntry = b.top.find((t) => t.key === one('long-desc').key);
  assert.strictEqual(longEntry.chars, 'long-desc'.length + 1536 + 4, 'a long description counts up to the cap');
  assert.strictEqual(b.top[0].key, one('long-desc').key, 'biggest entries first');
  const nd = ck.listingBudget([one('no-desc')], {});
  assert.strictEqual(nd.used, 'no-desc'.length + '# Tidy up'.length + 4, 'no description: the first line counts instead');
  assert.deepStrictEqual(ck.listingBudget([], { listingBudgetFraction: 0.02 }).budgets, { '200k': 16000, '400k': 32000, '1m': 80000 }, 'skillListingBudgetFraction');
  const r2 = await sk.scan({ account: acc2, workspaceFolders: [], home, managedDir: null });
  const all2 = ck.checkAll(r2);
  assert.deepStrictEqual(all2.budget.budgets, { '200k': 50, '400k': 50, '1m': 50 }, 'SLASH_COMMAND_TOOL_CHAR_BUDGET wins over the share');
  assert.strictEqual(all2.budget.maxDesc, 100, 'skillListingMaxDescChars');
  const off = all2.byKey.get(r2.skills[0].key).safety[0];
  assert(off.off && off.text.includes('turn these off'), 'shell commands turned off in settings');
  console.log('PASS room in the skill list: 1% of the context, settings that change it, biggest entries');

  // ---------- the section's data and the context window choice ----------
  const kept = new Map();
  const state = { get: (k) => kept.get(k), update: (k, v) => kept.set(k, v) };
  const host = { workspaceFolders: () => [project], openFile() {}, reveal() {}, copy() {}, openUrl() {}, home, managedDir: managed, state };
  const section = createSkillsSection({ host, cache: sk.createCache({ watcher: () => ({ dispose() {} }) }) });
  let d = await section.load(acc);
  assert.strictEqual(d.checks.contextWindow, '200k');
  await section.onMessage({ type: 'skills:context', value: '1m' }, acc);
  await section.onMessage({ type: 'skills:context', value: 'constructor' }, acc);
  await section.onMessage({ type: 'skills:context', value: { toString: () => '1m' } }, acc);
  assert.deepStrictEqual([...kept], [['skills.contextWindow', '1m']], 'only a known size is kept');
  d = await section.load(acc);
  assert.strictEqual(d.checks.contextWindow, '1m', 'the picked size is remembered');
  const row = d.skills.find((s) => s.name === 'runner');
  assert(row.problems && row.safety.length === 3 && !('path' in row), 'rows carry their checks, still no paths');
  assert.strictEqual(d.checks.count, 9, 'the Checks tab counts clashes, problems worth fixing and skills that run things (not advice)');
  section.dispose();

  // ---------- the view ----------
  const handlers = {};
  let body = null;
  const sandbox = {
    window: { ICONS: {} },
    document: { addEventListener: (t, f) => ((handlers[t] = handlers[t] || []).push(f)), querySelector: (sel) => (sel === '.dash-body' ? body : null), querySelectorAll: () => [] },
    CSS: { escape: (x) => x },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
  const view = sandbox.window.DashboardSections.skills;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (n) => `<i data-icon="${n}"></i>`;
  const posted = [];
  const data = viewData(result, { hasWorkspace: true, home });
  const v = { data, loading: false, error: '', account: { id: 'w', label: 'Work' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon };
  const fire = (type, e) => (handlers[type] || []).forEach((f) => f(e));
  const target = (dataset, value) => ({ dataset, value, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) });
  body = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };

  let html = view.render(v);
  assert(html.includes('>All skills<') && html.includes('>Checks<'), 'two tabs');
  const pct = Math.round((data.checks.budget.used / 8000) * 100);
  assert(html.includes(`<b>${pct}%</b>`) && / of [\d.k]+ characters · <button[^>]*data-act="skills-tab" data-id="checks"/.test(html) && html.includes(`data-pct="${Math.min(pct, 100)}"`), 'the size tile shows how full the list is');
  assert(html.includes('>Runs shell commands<') && html.includes('>No description<') && html.includes('Name won&#39;t load'), 'rows show their flags');
  assert(!/style=/.test(html), 'no inline styles (the page allows none)');

  // Details: the safety note for the runner.
  fire('click', { target: target({ act: 'skills-pick', id: runner.key }) });
  html = view.render(v);
  assert(html.includes('class="sk-safety"') && html.includes('Skips permission prompts') && html.includes('Has hooks'), 'details show safety notes');

  // The Checks tab.
  fire('click', { target: target({ act: 'skills-tab', id: 'checks' }) });
  html = body.innerHTML;
  assert(html.includes('Room in the skill list') && html.includes('Same name, more than one copy') && html.includes('Problems in skill files') && html.includes('Runs commands or skips prompts'), 'the Checks tab draws its cards');
  assert(!html.includes('sk-table'), 'no table on the Checks tab');
  const by = data.checks.budget.bySource;
  assert.strictEqual(Object.values(by).reduce((x, y) => x + y, 0), data.checks.budget.used, 'the room split by source adds up to the whole list');
  assert(html.includes('sk-meter-split') && html.includes('sk-room-yours') && html.includes('class="sk-room-keys"') && html.includes('>Yours <'), 'the room meter is split by who it goes to, with a legend');
  assert(!/style=|title=/.test(html), 'no inline styles or native tooltips on the Checks tab');
  const roomPct = Number((html.match(/class="sk-room"><b>(\d+)%/) || [])[1]);
  const shares = [...html.split('class="sk-room-keys"')[1].split('</div>')[0].matchAll(/<span class="muted">(\d+)%<\/span>/g)].map((m) => Number(m[1]));
  assert.strictEqual(shares.reduce((x, y) => x + y, 0), roomPct, 'the legend shares are % of the room and add up to the total');
  assert(html.includes('Uses the') && html.includes('company copy'), 'clash: which copy is used');
  fire('change', { target: { dataset: { act: 'skills-context' }, value: '1m' } });
  assert.deepStrictEqual(posted.pop(), { type: 'skills:context', value: '1m' });
  assert(body.innerHTML.includes('of 40,000 characters'), 'the estimate follows the picked size');
  fire('change', { target: { dataset: { act: 'skills-context' }, value: 'constructor' } });
  assert.strictEqual(posted.length, 0, 'an unknown size is ignored');
  // A skill named on the Checks tab opens in All skills, even when a search hid it.
  fire('click', { target: target({ act: 'skills-tab', id: 'all' }) });
  fire('input', { target: { dataset: { act: 'skills-search' }, value: 'nothing-matches' } });
  fire('click', { target: target({ act: 'skills-tab', id: 'checks' }) });
  fire('click', { target: target({ act: 'skills-goto', id: one('broken').key }) });
  html = body.innerHTML;
  assert(html.includes('sk-table') && html.includes('Details for /broken') && html.includes('Header can&#39;t be read'), 'go to a skill from Checks');

  // Nothing to report.
  const calm = viewData({ ...result, skills: [one('deploy', 'personal')].map((s) => ({ ...s, hiddenBy: null })) }, { home });
  fire('click', { target: target({ act: 'skills-tab', id: 'checks' }) });
  assert(view.render({ ...v, data: calm }).includes('No name clashes'), 'all clear');
  console.log('PASS the view: tabs, size meter, row flags, safety notes, Checks cards, context size, go to a skill');

  assert.deepStrictEqual(snapshot(), before, 'no file was written or changed');
  console.log('PASS read only: no skill or settings file changed');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
