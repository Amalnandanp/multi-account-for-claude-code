// Rules & instructions in the dashboard: which rules get a mark (src/rule-risks.js), what is read from the account and the
// project (src/project-files.js), the section (src/rules-section.js) and its view (media/rules.js), in made-up folders.
// Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const { riskOf } = require('../src/rule-risks');
const pf = require('../src/project-files');
const { createRulesSection } = require('../src/rules-section');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rules-')));
const put = (rel, data) => {
  const f = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return f;
};

(async () => {
  // ---------- risky rules ----------
  const level = (r) => (riskOf(r) || { level: '' }).level;
  const all = (rules, want) => rules.forEach((r) => assert.strictEqual(level(r), want, `${r} is ${want || 'not marked'}`));
  all(['Bash', 'Bash(*)', 'Bash(:*)', 'PowerShell', 'PowerShell(*)', 'Bash(* --version)', 'Bash(python *)', 'Bash(python*)', 'Bash(python3.12:*)', 'Bash(/usr/bin/python3 *)', 'Bash(python -c *)', 'Bash(python -m *)', 'Bash(node *)', 'Bash(FOO=1 node *)', 'Bash(bash -c *)', 'Bash(npx *)', 'Bash(npm exec *)', 'Bash(pnpm dlx *)', 'Bash(timeout *)', 'Bash(env *)', 'Bash(uv run *)', 'Bash(docker *)', 'Bash(docker exec *)', 'Bash(ssh host *)', 'Bash(sudo *)', 'Edit', 'Write', 'Read', 'Edit(//**)', 'Read(~/**)'], 'wide');
  all(['Bash(git *)', 'Bash(git*)', 'Bash(git push *)', 'Bash(git push:*)', 'Bash(git push*)', 'Bash(git push origin *)', 'Bash(git reset *)', 'Bash(git clean *)', 'Bash(rm *)', 'Bash(rm -rf *)', 'Bash(sudo apt *)', 'Bash(curl *)', 'Bash(gh *)', 'Bash(gh api *)', 'Bash(npm *)', 'Bash(npm publish *)', 'Bash(kubectl delete *)', 'PowerShell(Remove-Item *)'], 'harm');
  all(['Bash(npm test)', 'Bash(npm run *)', 'Bash(git push)', 'Bash(git status *)', 'Bash(git push --dry-run *)', 'Bash(npx prettier *)', 'Bash(npx prettier*)', 'Bash(python scripts/*)', 'Bash(python -m pytest *)', 'Bash(uv run pytest *)', 'Bash(gh pr view *)', 'Bash(ls *)', 'Bash(rmate *)', 'Edit(*)', 'Edit(docs/**)', 'Read(docs/**)', 'Read(//tmp/a/**)', 'WebSearch', 'mcp__github__*', 'nonsense(', ''], '');
  console.log('PASS risky rules: too wide, can do harm, and narrow ones without a mark');

  // ---------- what is read ----------
  const home = path.join(tmp, 'home'), project = path.join(home, 'work', 'shop'), managed = path.join(tmp, 'managed');
  const lines = (n) => 'x\n'.repeat(n);
  put('acc/CLAUDE.md', `${lines(200)}`);
  put('acc/rules/style/writing.md', 'Short words.\n');
  put('home/.claude/CLAUDE.md', 'default account');
  put('home/.claude/agents/other.md', '---\nname: other\ndescription: x\n---\n');
  put('home/work/CLAUDE.md', 'team\n');
  put('home/work/shop/.git/HEAD', '');
  put('home/work/shop/CLAUDE.md', `${lines(200)}See @docs/extra.md and mail a@b.c, \`@docs/code.md\`\n\`\`\`\n@docs/fence.md\n\`\`\`\n@missing.md\n`);
  for (const f of ['extra', 'code', 'fence']) put(`home/work/shop/docs/${f}.md`, 'x');
  put('home/work/shop/CLAUDE.local.md', 'mine');
  put('home/work/shop/AGENTS.md', 'agents\n');
  put('home/work/shop/.claude/rules/api.md', '---\npaths:\n  - "src/api/**"\n---\nBe strict.\n');
  put('managed/CLAUDE.md', 'company');
  const mine = await pf.accountInstructions(path.join(tmp, 'acc'), { home, managed });
  assert.deepStrictEqual(mine.map((d) => [d.name, d.kind, d.lines, d.long, !!d.org]), [['CLAUDE.md', 'main', 1, '', true], ['CLAUDE.md', 'main', 200, '', false], ['style/writing.md', 'extra', 1, '', false]], '200 lines is not too long');
  let theirs = await pf.projectInstructions(project, { home });
  assert.deepStrictEqual(theirs.map((d) => [d.name, d.kind, d.from || '', d.long, d.imports, d.read]), [['CLAUDE.md', 'main', '', 'lines', 1, undefined], ['CLAUDE.local.md', 'local', '', '', 0, undefined], ['api.md', 'extra', '', '', 0, undefined], ['AGENTS.md', 'agents', '', '', 0, 'no'], ['CLAUDE.md', 'main', 'work', '', 0, undefined]], "never the default account's own folder");
  assert.deepStrictEqual(theirs[2].paths, ['src/api/**']);
  put('home/work/shop/CLAUDE.md', '@AGENTS.md\n');
  assert.strictEqual((await pf.projectInstructions(project, { home })).find((d) => d.kind === 'agents').read, 'through');
  put('home/solo/AGENTS.md', 'x');
  assert.strictEqual((await pf.projectInstructions(path.join(home, 'solo'), { home })).find((d) => d.kind === 'agents').read, 'yes');
  put('home/solo/CLAUDE.md', 'y'.repeat(40001));
  assert.strictEqual((await pf.projectInstructions(path.join(home, 'solo'), { home }))[0].long, 'chars');
  const hooks = pf.hooksOf({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/check.sh' }, 5] }, null], Stop: [{ hooks: [{ type: 'http', url: 'https://example.com/x?key=secret' }] }], NewOne: [{ matcher: '*', hooks: [{ type: 'prompt', prompt: 'Is it\ndone?' }] }], Bad: 'x' } });
  assert.deepStrictEqual(hooks, [
    { when: 'Before Claude uses a tool', only: 'Bash', runs: 'Runs: check.sh', canStop: true },
    { when: 'When Claude finishes', only: '', runs: 'Sends it to example.com', canStop: false },
    { when: 'NewOne', only: '', runs: 'Asks a model: Is it done?', canStop: false },
  ], 'a key in an address is never shown');
  assert.deepStrictEqual([pf.hooksOf({}), pf.hooksOf({ hooks: [] }), pf.hooksOf(null)], [[], [], []]);
  put('acc/agents/a/reviewer.md', '---\nname: reviewer\ndescription: Checks code\nmodel: opus\ntools: Read, Grep\n---\nGo\n');
  put('acc/agents/noname.md', '---\ndescription: x\n---\n');
  put('acc/agents/README.md', '# About these\n');
  put('home/work/shop/.claude/agents/reviewer.md', '---\nname: reviewer\ndescription: Checks this project\ntools:\n  - Bash\n---\n');
  const agents = await pf.agentsIn(path.join(tmp, 'acc', 'agents'));
  assert.deepStrictEqual(agents.map((a) => [a.name, a.model, a.tools, !!a.skipped]), [['reviewer', 'opus', ['Read', 'Grep'], false], ['noname.md', '', [], true]]);
  console.log('PASS reads instructions, hooks and agents as Claude Code does');

  // ---------- the section ----------
  const file = put('acc/settings.json', '{\n    "theme": "dark",\n    "permissions": {\n        "allow": ["Bash(npm test)", "Bash(git push *)", "Bash(python *)"]\n    },\n    "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "say done"}]}]}\n}');
  const local = put('home/work/shop/.claude/settings.local.json', { permissions: { allow: ['Bash(npx *)', 'Bash(npm run build)'], deny: ['Agent(reviewer)'] } });
  put('home/work/shop/.claude/settings.json', { permissions: { allow: ['Bash(npm run build)'] }, disableAllHooks: true });
  const acc = { id: 'w', label: 'Work', folder: path.join(tmp, 'acc') };
  const mem = new Map(), opened = [];
  let folder = project, last;
  const section = createRulesSection({ watchMs: 0, host: { home, managedDir: managed, projectFolder: () => folder, openFile: (f) => opened.push(f), changed() {}, state: { get: (k) => mem.get(k), update: async (k, v) => void mem.set(k, v) } } });
  const dash = { load: async () => (last = await section.load(acc)) };
  const say = (m) => section.onMessage(m, acc, dash);
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  await dash.load();
  assert(!JSON.stringify(last).includes(tmp), 'no path reaches the page');
  const marks = (side) => last[side].lists[0].rules.map((r) => [r.text, r.risk || '', !!r.kept]);
  assert.deepStrictEqual(marks('account'), [['Run npm test', '', false], ['Run git push *', 'harm', false], ['Run python *', 'wide', false]]);
  assert.deepStrictEqual([last.project.name, marks('project')], ['shop', [['Run npx *', 'wide', false], ['Run npm run build', '', false]]], 'a rule in both files shows once');
  assert.deepStrictEqual(last.project.files.map((f) => [f.name, f.own]), [['settings.local.json', true], ['settings.json', false]]);
  assert.deepStrictEqual([last.hooksOff, last.account.hooks.length], ['off', 1]);
  assert.deepStrictEqual([last.project.agents[0].off, !!last.project.agents[0].hidden, last.account.agents[0].hidden], [true, false, true], "the project's agent comes first");
  const untouched = [local, path.join(project, '.claude/settings.json')].map((f) => fs.readFileSync(f, 'utf8'));

  await say({ type: 'rules:ask', rule: 'Bash(git push *)' });
  assert.deepStrictEqual(saved().permissions, { allow: ['Bash(npm test)', 'Bash(python *)'], ask: ['Bash(git push *)'] });
  assert(/^\{\n {4}"theme"/.test(fs.readFileSync(file, 'utf8')) && last.note.text === 'Moved to Always ask for Work: Run git push *.' && last.note.undo);
  await say({ type: 'rules:undo', id: last.note.id });
  assert.deepStrictEqual(saved().permissions, { allow: ['Bash(npm test)', 'Bash(git push *)', 'Bash(python *)'] });
  const before = fs.readFileSync(file, 'utf8');
  for (const m of [{ type: 'rules:ask', rule: 'Bash(python *)' }, { type: 'rules:ask', rule: 'Bash(rm *)' }, { type: 'rules:ask' }, { type: 'rules:add', list: 'defaultMode', kind: 'command', text: 'x' }, { type: 'rules:add', list: 'deny', kind: 'nope', text: 'x' }, { type: 'rules:remove', list: 'deny', rule: 'x' }, { type: 'rules:remove', list: '__proto__', rule: 'x' }, { type: 'rules:open', key: file }, { type: 'evil' }]) await say(m);
  assert(fs.readFileSync(file, 'utf8') === before && !opened.length, 'bad messages change and open nothing');
  await say({ type: 'rules:add', list: 'deny', kind: 'command', text: 'rm -rf *' });
  assert.deepStrictEqual(saved().permissions.deny, ['Bash(rm -rf *)']);
  await say({ type: 'rules:add', list: 'deny', kind: 'command', text: 'rm -rf *' });
  assert(/already/.test(last.note.text));
  await say({ type: 'rules:add', list: 'allow', kind: 'site', text: 'no site' });
  assert.strictEqual(last.note.tone, 'error');
  await say({ type: 'rules:remove', list: 'deny', rule: 'Bash(rm -rf *)' });
  assert.strictEqual(saved().permissions.deny, undefined);
  await say({ type: 'rules:keep', rule: 'Bash(python *)', project: false });
  await say({ type: 'rules:keep', rule: 'Bash(npx *)', project: true });
  assert.deepStrictEqual([marks('account')[2][2], marks('project')[0][2]], [true, true]);
  assert(!JSON.stringify([...mem]).includes(tmp), 'the project is kept by a hash, not its path');
  await say({ type: 'rules:check', rule: 'Bash(python *)', project: false });
  await say({ type: 'rules:check', rule: 'Bash(npx *)', project: true });
  assert.deepStrictEqual([marks('account')[2][2], mem.get('rules.kept')], [false, {}]);
  await say({ type: 'rules:open', key: last.project.files[0].key });
  await say({ type: 'rules:open', key: last.project.docs[0].key });
  assert.deepStrictEqual(opened, [local, path.join(project, 'CLAUDE.md')]);
  assert.deepStrictEqual([local, path.join(project, '.claude/settings.json')].map((f) => fs.readFileSync(f, 'utf8')), untouched, "the project's files are never changed");
  const good = last;
  folder = '';
  await dash.load();
  const alone = last;
  assert.deepStrictEqual([last.project, last.hooksOff, !!last.account.agents[0].hidden], [null, '', false]);
  await say({ type: 'rules:keep', rule: 'Bash(npx *)', project: true });
  assert.deepStrictEqual(mem.get('rules.kept'), {}, 'nothing to keep without a project');
  folder = home;
  await dash.load();
  assert.strictEqual(last.project, null, 'the home folder is not a project');
  fs.writeFileSync(file, '{ broken');
  await dash.load();
  assert(/isn't valid JSON/.test(last.failed) && last.account.docs.length === 3, 'the other tabs still work');
  await say({ type: 'rules:add', list: 'deny', kind: 'command', text: 'x' });
  assert(last.note.tone === 'error' && fs.readFileSync(file, 'utf8') === '{ broken');
  const broken = last;
  console.log('PASS the section: rules change with Undo, marks can be closed, project files are only read');

  // ---------- the view ----------
  const handlers = {}, posted = [];
  const win = { DashboardSections: {} };
  const document = { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => null };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'media', 'rules.js'), 'utf8'), { window: win, document });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const draw = (data) => win.DashboardSections.rules.render({ data, error: '', account: { id: 'w', label: 'Work <b>' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: () => '', sync() {} });
  const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act: `ri-${act}`, id } }) } });
  let html = draw(good);
  assert(/Work &#60;b&#62;/.test(html) && !/<b>Work|\sstyle=|\son[a-z]+=/.test(html));
  assert(/It guides Claude, but it blocks nothing/.test(html) && /CLAUDE\.local\.md/.test(html) && /Extra file, read when Claude works on src\/api\/\*\*/.test(html) && />200 lines</.test(html));
  assert(/2 rules to check|3 rules to check/.test(html), 'the Rules tab says there is something to check');
  click('tab', 'rules');
  html = draw(good);
  assert(/Too wide/.test(html) && /Can do harm/.test(html) && html.match(/data-act="ri-ask"/g).length === 1 && html.match(/data-act="ri-remove"/g).length === 3, 'Ask each time only for a harmful rule, and nothing to remove in a project');
  click('ask', 'a:allow:1');
  click('keep', 'p:allow:0');
  click('remove', 'a:allow:0');
  click('remove', 'p:allow:0');
  click('remove', 'a:allow:9');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:ask', rule: 'Bash(git push *)' }, { type: 'rules:keep', rule: 'Bash(npx *)', project: true }, { type: 'rules:remove', list: 'allow', rule: 'Bash(npm test)' }]);
  const keptOne = JSON.parse(JSON.stringify(good));
  keptOne.account.lists[0].rules[2].kept = true;
  assert(/Kept by you<\/span><button[^>]*data-act="ri-check"/.test(draw(keptOne)));
  click('add', 'deny');
  handlers.input({ target: { value: 'rm -rf *', dataset: { act: 'ri-rule', id: 'deny' } } });
  click('add-yes', 'deny');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:add', list: 'deny', kind: 'command', text: 'rm -rf *' }]);
  assert(/value="rm -rf \*"/.test(draw({ ...good, note: { id: 98, tone: 'error', text: 'No' } })), 'a refused rule stays in the form');
  click('add-yes', 'deny');
  assert(!/class="cs-form"/.test(draw({ ...good, note: { id: 99, tone: 'ok', text: 'Added' } })));
  assert(/isn&#39;t valid JSON/.test(draw(broken)) && /No project is open/.test(draw(alone)));
  click('tab', 'hooks');
  html = draw(good);
  assert(/When Claude finishes/.test(html) && /Runs: say done/.test(html) && /turned off in a settings file/.test(html) && /This project runs nothing/.test(html));
  click('tab', 'agents');
  html = draw(good);
  assert(/Model: Opus · Tools: Read, Grep/.test(html) && /a rule under Never blocks it/.test(html) && /It has no name/.test(html) && /another agent with this name comes first|blocks it/.test(html));
  posted.length = 0;
  click('open', good.settingsKey);
  assert.deepStrictEqual(posted, [{ type: 'rules:open', key: good.settingsKey }]);
  console.log('PASS the view: four tabs, account and project side by side, marks and their buttons');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
