// Rules & instructions in the dashboard: which rules get a mark (src/rule-risks.js), what is read from the account and the
// project (src/project-files.js), the section (src/rules-section.js) and its view (media/rules.js), in made-up folders.
// Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const { riskOf, insteadOf } = require('../src/rule-risks');
const pf = require('../src/project-files');
const { createRulesSection, createPrompt, shortenPrompt, hookPrompt, HOOK_IDEAS, agentPrompt, AGENT_IDEAS, canAudit } = require('../src/rules-section');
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
  all(['Bash(python3 -)', 'Bash(python3)', 'Bash(bash -s)', 'Bash(/bin/sh)', 'Bash', 'Bash(*)', 'Bash(:*)', 'PowerShell', 'PowerShell(*)', 'Bash(* --version)', 'Bash(python *)', 'Bash(python*)', 'Bash(python3.12:*)', 'Bash(/usr/bin/python3 *)', 'Bash(python -c *)', 'Bash(python -m *)', 'Bash(node *)', 'Bash(FOO=1 node *)', 'Bash(bash -c *)', 'Bash(npx *)', 'Bash(npm exec *)', 'Bash(pnpm dlx *)', 'Bash(timeout *)', 'Bash(env *)', 'Bash(uv run *)', 'Bash(docker *)', 'Bash(docker exec *)', 'Bash(ssh host *)', 'Bash(sudo *)', 'Edit', 'Write', 'Read', 'Edit(//**)', 'Read(~/**)'], 'wide');
  all(['Bash(git stash *)', 'Bash(git stash:*)', 'Bash(git stash drop *)', 'Bash(git *)', 'Bash(git*)', 'Bash(git push *)', 'Bash(git push:*)', 'Bash(git push*)', 'Bash(git push origin *)', 'Bash(git reset *)', 'Bash(git clean *)', 'Bash(rm *)', 'Bash(rm -rf *)', 'Bash(sudo apt *)', 'Bash(curl *)', 'Bash(gh *)', 'Bash(gh api *)', 'Bash(npm *)', 'Bash(npm publish *)', 'Bash(kubectl delete *)', 'PowerShell(Remove-Item *)'], 'harm');
  all(['Bash(python3 --version)', 'Bash(node test/a.test.js)', 'Bash(git stash)', 'Bash(git stash list *)', 'Bash(git stash push *)', 'Bash(npm test)', 'Bash(npm run lint *)', 'Bash(find *)', 'Bash(make test *)', 'Bash(docker compose ps *)', 'Write(//**)', 'mcp__github__get_issue', 'Bash(git push)', 'Bash(git status *)', 'Bash(git push --dry-run *)', 'Bash(npx prettier *)', 'Bash(npx prettier*)', 'Bash(python scripts/*)', 'Bash(python -m pytest *)', 'Bash(uv run pytest *)', 'Bash(gh pr view *)', 'Bash(ls *)', 'Bash(rmate *)', 'Edit(*)', 'Edit(docs/**)', 'Read(docs/**)', 'Read(//tmp/a/**)', 'WebSearch', 'nonsense(', ''], '');
  all(['Bash(npm run *)', 'Bash(make *)', 'Bash(docker compose down *)', 'mcp__github', 'mcp__github__*', 'mcp__claude_ai_Gmail__*'], 'harm');
  all(['Bash(docker compose *)', 'Bash(docker-compose exec *)'], 'wide');
  assert.deepStrictEqual(['Bash', 'Bash(* x)', 'Edit(//**)', 'Bash(python *)', 'Bash(rm *)', 'mcp__a__*'].map((r) => !!riskOf(r).ask), [false, false, false, true, true, true], 'asking about a whole tool would be asking about everything');
  assert.deepStrictEqual(['Write(a/**)', 'NotebookEdit(a)', 'Grep(a)', 'Glob(**/.env)', 'Write', 'Write(*)', 'Edit(a)', 'Bash(x)'].map(insteadOf), ['Edit(a/**)', 'Edit(a)', 'Read(a)', 'Read(**/.env)', '', '', '', '']);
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
  assert.deepStrictEqual(hooks.map(({ at, forWhat, does, ...h }) => h), [
    { when: 'Before Claude uses a tool', only: 'Bash', runs: 'Runs: check.sh', canStop: true },
    { when: 'When Claude finishes', only: '', runs: 'Sends it to example.com', canStop: false },
    { when: 'NewOne', only: '', runs: 'Asks a model: Is it done?', canStop: false },
  ], 'a key in an address is never shown');
  const said = (command, matcher) => pf.hooksOf({ hooks: { PreToolUse: [{ matcher, hooks: [{ type: 'command', command }] }] } }).map((h) => [h.does, h.forWhat])[0];
  assert.deepStrictEqual([said('afplay /System/Library/Sounds/Glass.aiff'), said(`osascript -e 'display notification "x"'`, 'Bash'), said('npx prettier --write .', 'Edit|Write'), said('"/a b/check.sh" --all', 'Read|Edit'), said('say done', 'constructor'), said('essay x', 'mcp__a__b'), said('notes.shx')], [
    ['Plays a sound', ''], ['Shows a notification', 'Only when Claude runs a command.'], ['Tidies up or checks the code', 'Only when Claude changes a file.'], ['Runs the script check.sh', 'Only when Claude reads a file or changes a file.'], ['Says something aloud', ''], ['Runs a command', ''], ['Runs a command', ''],
  ], 'plain words only when they are sure');
  assert.deepStrictEqual([pf.hooksOf({}), pf.hooksOf({ hooks: [] }), pf.hooksOf(null)], [[], [], []]);
  {
    const two = { theme: 'x', hooks: { Stop: [{ hooks: [{ command: 'a' }, { command: 'b' }] }], Setup: [{ matcher: 'm', hooks: [{ command: 'c' }] }] } };
    const at = pf.hooksOf(two).map((h) => h.at);
    const less = pf.withoutHook(two, at[2]);
    assert.deepStrictEqual(less, { theme: 'x', hooks: { Stop: two.hooks.Stop } }, 'an empty group and event go too');
    assert.deepStrictEqual(pf.withoutHook(pf.withoutHook(less, at[1]), at[0]), { theme: 'x' });
    assert.deepStrictEqual([pf.withoutHook(less, at[2]), pf.withoutHook({ hooks: { Stop: [{ hooks: [{ command: 'z' }] }] } }, at[0]), pf.withoutHook({}, at[0])], [null, null, null], 'another hook in its place is never removed');
  }
  put('home/deep/CLAUDE.md', '@one.md');
  put('home/deep/one.md', '@AGENTS.md');
  put('home/deep/AGENTS.md', 'x');
  put('home/deep/.claude/AGENTS.md', 'x');
  assert.deepStrictEqual((await pf.projectInstructions(path.join(home, 'deep'), { home })).filter((d) => d.kind === 'agents').map((d) => [d.name, d.read]), [['AGENTS.md', 'through'], ['.claude/AGENTS.md', 'no']], 'read through a second file');
  put('home/linked/AGENTS.md', 'x');
  fs.symlinkSync('AGENTS.md', path.join(home, 'linked', 'CLAUDE.md'));
  assert.strictEqual((await pf.projectInstructions(path.join(home, 'linked'), { home })).find((d) => d.kind === 'agents').read, 'through', 'a CLAUDE.md that is a link to it');
  const { ruleText } = require('../src/claude-settings');
  assert.deepStrictEqual(['Edit(/src/**)', 'Edit(//src/**)', 'Edit(src/**)'].map(ruleText), ['Edit(/src/**)', 'Edit /src/**', 'Edit src/**'], 'a place next to the settings file is not a full path');
  put('acc/agents/a/reviewer.md', '---\nname: reviewer\ndescription: Checks code\nmodel: opus\ntools: Read, Grep\n---\nGo\n');
  put('acc/agents/noname.md', '---\ndescription: x\n---\n');
  put('acc/agents/README.md', '# About these\n');
  put('home/work/shop/.claude/agents/reviewer.md', '---\nname: reviewer\ndescription: Checks this project\ntools:\n  - Bash\n---\n');
  const agents = await pf.agentsIn(path.join(tmp, 'acc', 'agents'));
  assert.deepStrictEqual(agents.map((a) => [a.name, a.model, a.tools, !!a.skipped]), [['reviewer', 'opus', ['Read', 'Grep'], false], ['noname.md', '', [], true]]);
  {
    const at = (rel) => path.join(tmp, 'plug', rel);
    put('plug/one/.claude-plugin/plugin.json', { name: 'one' });
    put('plug/one/agents/fix.md', '---\nname: fixer\ndescription: Fixes\npermissionMode: bypassPermissions\nhooks:\n  Stop: []\n---\n');
    put('plug/one/agents/review/security.md', '---\ndescription: Looks for holes\n---\n');
    put('plug/one/agents/notes.md', '# Not an agent\n');
    assert.deepStrictEqual((await pf.pluginAgents({ name: 'one', label: 'One', installPath: at('one') })).agents.map((a) => [a.name, a.mode, a.hasHooks, a.plugin]), [['one:fixer', '', false, 'One'], ['one:review:security', '', false, 'One']], 'a plugin agent has its plugin and subfolders in its name, and no powers');
    put('plug/two/.claude-plugin/plugin.json', { name: 'two', agents: ['./custom/deep/a.md', '../one/agents/fix.md'] });
    put('plug/two/custom/deep/a.md', '---\ndescription: A\n---\n');
    put('plug/two/agents/b.md', '---\ndescription: B\n---\n');
    assert.deepStrictEqual((await pf.pluginAgents({ name: 'two', installPath: at('two') })).agents.map((a) => a.name), ['two:a'], 'its own list replaces the folder, and never leads outside the plugin');
    assert.deepStrictEqual(await pf.pluginAgents({ name: 'gone', installPath: at('gone') }), { agents: [], unread: 0 });
    put('plug/three/.claude-plugin/plugin.json', { name: 'three', agents: './missing.md' });
    fs.mkdirSync(at('three/agents'), { recursive: true });
    assert.deepStrictEqual(await pf.pluginAgents({ name: 'three', installPath: at('three') }), { agents: [], unread: 1 }, 'a listed file that is missing is not "no agents"');
    if (process.platform !== 'win32') {
      put('plug/four/.claude-plugin/plugin.json', { name: 'four' });
      fs.mkdirSync(at('four/agents'), { recursive: true });
      fs.symlinkSync(at('one/agents/fix.md'), at('four/agents/out.md'));
      assert.deepStrictEqual((await pf.pluginAgents({ name: 'four', installPath: at('four') })).agents, [], 'a link out of the plugin is not followed');
    }

    // The section: every account has the built-in ones; an own agent with the same name takes its place.
    for (const id of ['mine', 'plain']) fs.mkdirSync(path.join(tmp, 'extra', id), { recursive: true });
    put('extra/mine/agents/Explore.md', '---\nname: Explore\ndescription: Mine\nmodel: haiku\n---\n');
    put('extra/mine/settings.json', { permissions: { deny: ['Agent(Plan)', 'Agent(one:fixer)'] } });
    put('extra/plain/settings.json', { env: { CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: '1' } });
    const accounts = ['mine', 'plain'].map((id) => ({ id, label: id, folder: path.join(tmp, 'extra', id) }));
    const plugins = async (acc) => {
      if (acc.id === 'plain') throw new Error('unreadable');
      return { plugins: [{ name: 'one', label: 'One', installPath: at('one'), enabled: true }, { name: 'two', label: 'Two', installPath: at('two'), enabled: false }], unread: 0 };
    };
    let panel = {};
    const extra = createRulesSection({ host: { home: path.join(tmp, 'extra'), managedDir: '', projectFolder: () => '', accounts: () => accounts, plugins, panelEnv: () => panel, openFile: () => {}, openChat: () => {}, changed: () => {}, state: { get: () => undefined, update: () => {} } } });
    const mine = await extra.load(accounts[0], {});
    const of = (d) => Object.fromEntries(d.extraAgents.map((a) => [a.name, a]));
    const state = (a) => [!!a.builtIn, !!a.hidden, !!a.off];
    assert.deepStrictEqual([state(of(mine).Explore), state(of(mine).Plan), state(of(mine)['general-purpose']), state(of(mine)['one:fixer']), of(mine)['two:a']], [[true, true, false], [true, false, true], [true, false, false], [false, false, true], undefined]);
    assert.deepStrictEqual([mine.account.agents[0].replaces, mine.pluginsUnread], [true, false]);
    panel = { CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: 'true' };
    assert.strictEqual(of(await extra.load(accounts[0], {})).Plan.offBy, 'env', 'the variable set for the panel counts too');
    panel = {};
    assert(!JSON.stringify(mine.extraAgents).includes(tmp), 'no path reaches the page');
    const other = await extra.load(accounts[1], {});
    assert.strictEqual(other.pluginsUnread, true, "plugins that can't be read are not \"no plugins\"");
    assert.deepStrictEqual([other.account.agents, other.extraAgents.length, of(other).Explore.offBy, state(of(other).claude)], [[], pf.BUILT_IN.length, 'env', [true, false, false]], 'an account without agents shows them too, also when its plugins can\'t be read');
  }
  console.log('PASS reads instructions, hooks and agents as Claude Code does');

  // ---------- the section ----------
  const file = put('acc/settings.json', '{\n    "theme": "dark",\n    "permissions": {\n        "allow": ["Bash(npm test)", "Bash(git push *)", "Bash(python *)"]\n    },\n    "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "say done"}]}]}\n}');
  const local = put('home/work/shop/.claude/settings.local.json', { permissions: { allow: ['Bash(npx *)', 'Bash(npm run build)'], deny: ['Agent(reviewer)'] } });
  put('home/work/shop/.claude/settings.json', { permissions: { allow: ['Bash(npm run build)'] }, disableAllHooks: true });
  const acc = { id: 'w', label: 'Work', folder: path.join(tmp, 'acc') };
  const mem = new Map(), opened = [];
  let folder = project, last, bin = false;
  const trashed = [], shown = [];
  const section = createRulesSection({ watchMs: 0, host: { home, managedDir: managed, get trash() { return bin ? async (f) => void trashed.push(f) : undefined; }, projectFolder: () => folder, openFile: (f) => opened.push(f), reveal: (f) => shown.push(f), changed() {}, state: { get: (k) => mem.get(k), update: async (k, v) => void mem.set(k, v) } } });
  const dash = { load: async () => (last = await section.load(acc)) };
  const say = (m) => section.onMessage(m, acc, dash);
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  // Where an instruction file is, is the only path the page gets, to show it.
  const paths = (data) => JSON.stringify(data, (k, x) => (k === 'at' ? '' : x));
  await dash.load();
  assert(!paths(last).includes(tmp), 'no path reaches the page');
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
  const kept = fs.readFileSync(file, 'utf8');
  await say({ type: 'rules:move', list: 'allow', to: 'deny', rule: 'Bash(git push *)' });
  assert.deepStrictEqual([saved().permissions, last.note.text], [{ allow: ['Bash(npm test)', 'Bash(python *)'], deny: ['Bash(git push *)'] }, 'Moved to Never for Work: Run git push *.']);
  await say({ type: 'rules:move', list: 'deny', to: 'allow', rule: 'Bash(git push *)' });
  assert.deepStrictEqual([saved().permissions, last.note.text], [{ allow: ['Bash(npm test)', 'Bash(python *)', 'Bash(git push *)'] }, 'Moved to Always allowed for Work: Run git push *.'], 'the list it left is not called stricter');
  await say({ type: 'rules:undo', id: last.note.id });
  await say({ type: 'rules:move', list: 'deny', to: 'ask', rule: 'Bash(git push *)' });
  await say({ type: 'rules:undo', id: last.note.id });
  fs.writeFileSync(file, kept);
  await dash.load();
  const before = fs.readFileSync(file, 'utf8');
  for (const m of [{ type: 'rules:move', list: 'allow', to: 'allow', rule: 'Bash(npm test)' }, { type: 'rules:move', list: 'allow', to: 'x', rule: 'Bash(npm test)' }, { type: 'rules:move', list: 'deny', to: 'ask', rule: 'Bash(npm test)' }, { type: 'rules:ask', rule: 'Bash' }, { type: 'rules:fix', list: 'allow', rule: 'Bash(npm test)' }, { type: 'rules:fix', list: 'deny', rule: 'Write(x)' }, { type: 'rules:fix', list: 'x', rule: 'Write(x)' }, { type: 'rules:ask', rule: 'Bash(rm *)' }, { type: 'rules:ask' }, { type: 'rules:add', list: 'defaultMode', kind: 'command', text: 'x' }, { type: 'rules:add', list: 'deny', kind: 'nope', text: 'x' }, { type: 'rules:remove', list: 'deny', rule: 'x' }, { type: 'rules:remove', list: '__proto__', rule: 'x' }, { type: 'rules:open', key: file }, { type: 'evil' }]) await say(m);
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
  assert.deepStrictEqual([local, path.join(project, '.claude/settings.json')].map((f) => fs.readFileSync(f, 'utf8')), untouched, "the project's files stay as they are when the account's rules change");
  const good = last;
  // ---------- the project's own rules ----------
  {
    const team = path.join(project, '.claude/settings.json');
    const both = () => [local, team].map((f) => JSON.parse(fs.readFileSync(f, 'utf8')).permissions);
    const was = both();
    assert.deepStrictEqual(good.project.lists[0].rules.map((r) => !!r.shared), [false, true]);
    await say({ type: 'rules:add', project: true, list: 'ask', kind: 'command', text: 'npm publish *' });
    assert.deepStrictEqual([both(), last.note.text], [[{ ...was[0], ask: ['Bash(npm publish *)'] }, was[1]], 'Added to Always ask for shop: Run npm publish *. Git now ignores this settings file.'], "new rules go to the person's own file");
    await say({ type: 'rules:undo', id: last.note.id });
    assert.deepStrictEqual(both(), was);
    await say({ type: 'rules:add', project: true, list: 'allow', kind: 'command', text: 'npm run build' });
    assert(/already/.test(last.note.text) && !last.note.undo);
    await say({ type: 'rules:remove', project: true, list: 'allow', rule: 'Bash(npm run build)' });
    assert.deepStrictEqual(both().map((p) => p && p.allow), [['Bash(npx *)'], undefined], 'taken out of every file that has it');
    await say({ type: 'rules:undo', id: last.note.id });
    assert.deepStrictEqual(both(), was, 'with one Undo');
    await say({ type: 'rules:add', project: true, list: 'allow', kind: 'command', text: 'git push *' });
    await say({ type: 'rules:ask', project: true, rule: 'Bash(git push *)' });
    assert.deepStrictEqual([both()[0].allow, both()[0].ask], [was[0].allow, ['Bash(git push *)']]);
    await say({ type: 'rules:remove', project: true, list: 'ask', rule: 'Bash(git push *)' });
    assert.deepStrictEqual(both(), was);
    // Rules Claude Code ignores: not added, and written the right way in every file that has one.
    await say({ type: 'rules:add', project: true, list: 'deny', kind: 'own', text: 'Write(secrets/**)' });
    assert(last.note.tone === 'error' && /Write Edit\(secrets\/\*\*\) instead/.test(last.note.text));
    assert.deepStrictEqual(both(), was);
    fs.writeFileSync(local, JSON.stringify({ permissions: { ...was[0], deny: ['Grep(.env)', 'Agent(reviewer)'] } }));
    await dash.load();
    assert.strictEqual(last.project.lists[2].rules[0].instead, 'Read(.env)');
    await say({ type: 'rules:fix', project: true, list: 'deny', rule: 'Grep(.env)' });
    assert.deepStrictEqual([both()[0].deny, last.note.text], [['Agent(reviewer)', 'Read(.env)'], 'Changed under Never for shop: Read .env.']);
    fs.writeFileSync(local, untouched[0]);
    const sub = path.join(project, 'app');
    fs.mkdirSync(sub);
    folder = sub;
    await say({ type: 'rules:add', project: true, list: 'deny', kind: 'read', text: '.env' });
    assert(both()[0].deny.includes('Read(.env)') && !fs.existsSync(path.join(sub, '.claude')), 'a folder inside a repository saves at its top');
    await say({ type: 'rules:remove', project: true, list: 'deny', rule: 'Read(.env)' });
    folder = path.join(home, 'fresh');
    fs.mkdirSync(folder);
    await say({ type: 'rules:add', project: true, list: 'deny', kind: 'read', text: '.env' });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(folder, '.claude/settings.local.json'), 'utf8')), { permissions: { deny: ['Read(.env)'] } }, 'a project without rules can get its first one');
  }
  // ---------- which file a project's own rules are in ----------
  {
    const addTo = async (dir) => {
      folder = dir;
      await say({ type: 'rules:add', project: true, list: 'deny', kind: 'read', text: 'secret' });
    };
    const has = (dir) => fs.existsSync(path.join(dir, '.claude/settings.local.json')) && /secret/.test(fs.readFileSync(path.join(dir, '.claude/settings.local.json'), 'utf8'));
    const main = path.join(home, 'main'), tree = path.join(home, 'tree'), fake = path.join(home, 'fake');
    put('home/main/.git/worktrees/tree/commondir', '../..\n');
    put('home/main/.git/worktrees/tree/gitdir', `${tree}/.git\n`);
    put('home/tree/.git', `gitdir: ${main}/.git/worktrees/tree\n`);
    put('home/fake/.git', `gitdir: ${main}/.git/worktrees/tree\n`);
    await addTo(tree);
    assert.deepStrictEqual([has(main), has(tree)], [true, false], "a worktree saves in the main checkout's file");
    const { projectName } = require('../src/project-name');
    assert.deepStrictEqual([main, tree, path.join(path.dirname(tree), 'fake'), path.join(tree, 'src'), ''].map(projectName), ['main', 'main', 'fake', 'src', ''], "a worktree goes by its repository's name, not its branch's");
    assert(last.project.lists[2].rules.some((r) => r.rule === 'Read(secret)'), 'and shows what is there');
    await addTo(fake);
    assert.deepStrictEqual([has(fake), last.project.lists[2].rules.length], [true, 1], 'a folder that only claims to be one keeps its own');
    put('home/.git/HEAD', '');
    const inner = path.join(home, 'plain', 'app');
    fs.mkdirSync(inner, { recursive: true });
    await addTo(inner);
    assert.deepStrictEqual([has(inner), has(path.join(home, 'plain')), has(home)], [true, false, false], 'a repository in the home folder does not count');
    fs.rmSync(path.join(home, '.git'), { recursive: true });
  }
  // ---------- kept out of Git ----------
  {
    const git = require('../src/git-ignore');
    const repo = path.join(home, 'repo'), own = path.join(repo, '.claude/settings.local.json'), list = path.join(repo, '.git/info/exclude');
    fs.mkdirSync(path.join(home, 'nogit'));
    assert.strictEqual(await git.keepOut(path.join(home, 'nogit/.claude/settings.local.json'), home), 'none');
    put('home/repo/.git/HEAD', '');
    assert.deepStrictEqual([await git.statusOf(own, home), await git.keepOut(own, home), fs.readFileSync(list, 'utf8')], ['open', 'ignored', `${git.LINE}\n`]);
    await git.keepOut(own, home);
    assert.strictEqual(fs.readFileSync(list, 'utf8'), `${git.LINE}\n`, 'one line, once');
    fs.writeFileSync(list, '# mine');
    for (const l of ['.claude', '.claude/', '/.claude/*', '*.local.json', '.claude/settings.local.json']) {
      put('home/repo/.gitignore', `${l}\r\n`);
      assert.strictEqual(await git.statusOf(own, home), 'ignored', l);
    }
    put('home/repo/.gitignore', '.claude/*\n!.claude/settings.local.json\n#.claude\n.claude-x\n');
    assert.strictEqual(await git.statusOf(own, home), 'open');
    put('home/.config/git/ignore', `${git.LINE}\n`);
    assert.strictEqual(await git.statusOf(own, home), 'ignored', "Git's list for every repository");
    put('home/.gitconfig', '[core]\n  excludesFile = ~/other\n');
    assert.strictEqual(await git.statusOf(own, home), 'open', 'not when Git uses another list');
    await git.keepOut(own, home);
    assert.strictEqual(fs.readFileSync(list, 'utf8'), `# mine\n${git.LINE}\n`);
    put('home/repo/.git/index', `DIRC..app/.claude/settings.local.json\0`);
    assert.strictEqual(await git.statusOf(own, home), 'tracked');
    fs.unlinkSync(path.join(repo, '.git/index'));
    const other = put('home/other.txt', 'x');
    fs.unlinkSync(list);
    fs.symlinkSync(other, list);
    assert.deepStrictEqual([await git.keepOut(own, home), fs.readFileSync(other, 'utf8')], ['open', 'x'], 'never through a link');
    put('home/claims/.git', `gitdir: ${repo}/.git\n`);
    assert.strictEqual(await git.keepOut(path.join(home, 'claims/.claude/settings.local.json'), home), 'open');
    for (const f of ['.config', '.gitconfig']) fs.rmSync(path.join(home, f), { recursive: true });
  }
  // ---------- the mode new chats start in ----------
  {
    folder = project;
    const was = [file, local].map((f) => fs.readFileSync(f, 'utf8'));
    const start = async (mine, theirs, org) => {
      fs.writeFileSync(file, JSON.stringify({ permissions: { defaultMode: mine } }));
      fs.writeFileSync(local, JSON.stringify({ permissions: { defaultMode: theirs } }));
      if (org) put('managed/managed-settings.json', { permissions: { defaultMode: org } });
      await dash.load();
      return [last.start.mode, last.start.by];
    };
    assert.deepStrictEqual([await start(), await start('manual'), await start('bypassPermissions'), await start('plan', 'bypassPermissions'), await start('plan', 'dontAsk'), await start('plan', 'dontAsk', 'default')], [['', ''], ['default', 'account'], ['bypassPermissions', 'account'], ['plan', 'account'], ['dontAsk', 'project'], ['default', 'org']]);
    fs.rmSync(path.join(managed, 'managed-settings.json'));
    [file, local].forEach((f, i) => fs.writeFileSync(f, was[i]));
  }
  // ---------- hooks and agents ----------
  {
    put('powers/a.md', '---\nname: a\ndescription: x\npermissionMode: acceptEdits\nmcpServers:\n  - github\n  - slack:\n      url: https://example.com/?key=secret\nhooks:\n  Stop:\n    - hooks:\n        - type: command\n          command: x\n---\n');
    const [power] = await pf.agentsIn(path.join(tmp, 'powers'));
    assert.deepStrictEqual([power.mode, power.connectors, power.hasHooks], ['acceptEdits', ['github', 'slack'], true], 'names only');
    folder = project;
    const was = fs.readFileSync(file, 'utf8');
    await dash.load();
    const { id } = last.account.hooks[0];
    await say({ type: 'rules:hook-remove', id: 'x' });
    assert.strictEqual(fs.readFileSync(file, 'utf8'), was);
    await say({ type: 'rules:hook-remove', id });
    assert.deepStrictEqual([saved().hooks, last.account.hooks.length, last.note.text], [undefined, 0, 'Removed a hook for Work: When Claude finishes.']);
    await say({ type: 'rules:undo', id: last.note.id });
    assert.deepStrictEqual(saved(), JSON.parse(was));
    fs.writeFileSync(file, was.replace('say done', 'say other'));
    await section.onMessage({ type: 'rules:hook-remove', id }, acc, dash);
    assert(last.note.tone === 'error' && saved().hooks.Stop.length === 1, 'not the hook that was shown');
    fs.writeFileSync(file, was);

    // Turning one hook off keeps it in a file of our own, and puts it back as it was.
    {
      const mine = { type: 'command', command: 'mine' }, teamHook = { type: 'command', command: 'team' };
      const team = path.join(project, '.claude/settings.json'), held = [local, team].map((f) => fs.readFileSync(f, 'utf8'));
      const list = path.join(home, '.claude-multi-account-hooks.json'), J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
      const two = { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [mine, { command: 'other' }] }] } };
      fs.writeFileSync(local, JSON.stringify(two));
      fs.writeFileSync(team, JSON.stringify({ hooks: { Stop: [{ hooks: [teamHook] }] } }));
      await dash.load();
      assert.deepStrictEqual(last.project.hooks.map((h) => !!h.canOff), [true, true, false], 'not one a team may share');
      await say({ type: 'rules:hook-off', id: last.project.hooks[2].id });
      assert(!fs.existsSync(list));
      const old = last.project.hooks[0].id;
      await say({ type: 'rules:hook-off', id: old });
      assert.deepStrictEqual([J(local).hooks.PreToolUse[0].hooks, J(list).paused.length, last.project.hooks.map((h) => !!h.off), fs.statSync(list).mode & 0o777], [[{ command: 'other' }], 1, [false, true, false], 0o600]);
      assert(!paths(last).includes(tmp) && /^Turned off a hook for shop/.test(last.note.text));
      await say({ type: 'rules:undo', id: last.note.id });
      assert.deepStrictEqual([J(local), J(list).paused], [two, undefined], 'one Undo for both files');
      await say({ type: 'rules:hook-off', id: last.project.hooks[0].id });
      await say({ type: 'rules:hook-on', id: last.project.hooks.find((h) => h.off).id });
      assert.deepStrictEqual([J(local).hooks.PreToolUse, J(list).paused], [[{ matcher: 'Bash', hooks: [{ command: 'other' }] }, { matcher: 'Bash', hooks: [mine] }], []]);
      const { id: stale } = last.project.hooks[0];
      fs.writeFileSync(local, '{}');
      await section.onMessage({ type: 'rules:hook-off', id: stale }, acc, dash);
      assert.deepStrictEqual([last.note.tone, J(list).paused], ['error', []], 'nothing is kept of a hook that changed');
      fs.writeFileSync(local, JSON.stringify(two));
      fs.writeFileSync(list, '{ broken');
      await dash.load();
      await say({ type: 'rules:hook-off', id: last.project.hooks[0].id });
      assert.deepStrictEqual([last.note.tone, J(local)], ['error', two], 'a hook stays when it can\'t be kept');
      fs.unlinkSync(list);
      await dash.load();
      await say({ type: 'rules:hook-off', id: last.project.hooks[0].id });
      await say({ type: 'rules:hook-remove', id: last.project.hooks.find((h) => h.off).id });
      assert.deepStrictEqual([J(list).paused, last.note.undo], [[], true]);
      fs.unlinkSync(list);
      [local, team].forEach((f, i) => fs.writeFileSync(f, held[i]));
    }

    await dash.load();
    const theirs = last.project.agents[0], ours = last.account.agents.find((a) => a.name === 'reviewer');
    assert.deepStrictEqual([theirs.canOn, ours.canOn, ours.canOff], [true, false, true]);
    await say({ type: 'rules:agent-on', key: theirs.key });
    assert.deepStrictEqual([JSON.parse(fs.readFileSync(local, 'utf8')).permissions.deny, last.project.agents[0].off], [undefined, false]);
    await say({ type: 'rules:agent-off', key: theirs.key });
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(local, 'utf8')).permissions.deny, ['Agent(reviewer)']);
    await say({ type: 'rules:agent-off', key: last.account.agents.find((a) => a.skipped).key });
    await say({ type: 'rules:agent-remove', key: ours.key });
    assert.deepStrictEqual([fs.readFileSync(file, 'utf8'), trashed], [was, []], 'an unused agent has no switch; nothing is deleted without a Trash');
    bin = true;
    await say({ type: 'rules:agent-remove', key: 'x' });
    await say({ type: 'rules:agent-remove', key: ours.key });
    assert.deepStrictEqual([trashed, last.note.text], [[path.join(tmp, 'acc/agents/a/reviewer.md')], 'reviewer is in the Trash.']);
    const doc = last.account.docs.find((x) => !x.org), company = last.account.docs.find((x) => x.org);
    for (const key of ['x', last.settingsKey, company && company.key]) await say({ type: 'rules:doc-remove', key });
    assert.strictEqual(trashed.length, 1, 'only an instruction file of the account or the project');
    await say({ type: 'rules:doc-remove', key: doc.key });
    assert.deepStrictEqual([trashed.pop(), last.note.text], [path.join(tmp, 'acc', doc.name), `${doc.name} is in the Trash.`]);
    await say({ type: 'rules:reveal', key: 'x' });
    await say({ type: 'rules:reveal', key: doc.key });
    assert.deepStrictEqual(shown, [path.join(tmp, 'acc', doc.name)]);
    await say({ type: 'rules:add', list: 'allow', project: true, kind: 'own', text: 'Agent(reviewer)' });
    assert(/It is also under Never, and that one wins\.$/.test(last.note.text));
    await say({ type: 'rules:undo', id: last.note.id });

    const team = path.join(project, '.claude/settings.json'), held = fs.readFileSync(team, 'utf8');
    fs.writeFileSync(team, '{ broken');
    await say({ type: 'rules:remove', project: true, list: 'allow', rule: 'Bash(npm run build)' });
    assert(/^Only part of it was changed/.test(last.note.text) && !/nothing was changed/.test(last.note.text) && last.note.undo);
    assert.deepStrictEqual(last.project.bad.map((b) => b.name), ['settings.json']);
    await say({ type: 'rules:open', key: last.project.bad[0].key });
    assert.strictEqual(opened.pop(), team, 'a project file that can\'t be read can be opened');
    await say({ type: 'rules:undo', id: last.note.id });
    fs.writeFileSync(team, held);
    put('managed/managed-settings.json', { allowManagedPermissionRulesOnly: true, permissions: { deny: ['WebSearch'] }, hooks: { Stop: [{ hooks: [{ command: 'log' }] }] } });
    await dash.load();
    assert.deepStrictEqual([last.orgRulesOnly, last.orgHooksRun, last.account.lists[2].rules[0]], [true, true, { rule: 'WebSearch', text: 'Search the web', org: true }]);
    await say({ type: 'rules:hook-remove', id: last.account.hooks[0].id });
    assert(last.account.hooks.length === 2, "the organization's hook can't be removed");
    fs.rmSync(path.join(managed, 'managed-settings.json'));
  }
  folder = '';
  await dash.load();
  const alone = last;
  assert.deepStrictEqual([last.project, last.hooksOff, !!last.account.agents[0].hidden], [null, '', false]);
  await say({ type: 'rules:keep', rule: 'Bash(npx *)', project: true });
  assert.deepStrictEqual(mem.get('rules.kept'), {}, 'nothing to keep without a project');
  folder = home;
  await dash.load();
  assert.deepStrictEqual([last.project, last.homeOpen], [null, true], 'the home folder is not a project');
  fs.writeFileSync(file, '{ broken');
  await dash.load();
  assert(/isn't valid JSON/.test(last.failed) && last.account.docs.length === 3, 'the other tabs still work');
  await say({ type: 'rules:add', list: 'deny', kind: 'command', text: 'x' });
  assert(last.note.tone === 'error' && fs.readFileSync(file, 'utf8') === '{ broken');
  const broken = last;
  console.log('PASS the section: rules change with Undo, marks can be closed, a project\'s rules go to the right file');

  // ---------- copying, creating and shortening ----------
  {
    const J = (rel) => JSON.parse(fs.readFileSync(path.join(tmp, rel), 'utf8'));
    put('one/CLAUDE.md', `Mine\n@more.md\n${lines(250)}`);
    put('one/settings.json', { permissions: { allow: ['Bash(npm test)', 'Bash(ls *)'], ask: ['Bash(git push *)', 'WebSearch'], deny: ['Read(.env)', 'Bash(rm *)'] } });
    put('two/settings.json', { theme: 'dark', permissions: { allow: ['Read(.env)', 'Bash(git push *)'], deny: ['WebSearch', 'Bash(npm test)'] } });
    put('three/CLAUDE.md', 'theirs');
    put('three/settings.json', '{ broken');
    fs.symlinkSync(path.join(tmp, 'one'), path.join(tmp, 'same'));
    const list = ['one', 'two', 'three', 'same', 'gone'].map((id) => ({ id, label: id.toUpperCase(), folder: path.join(tmp, id) }));
    const one = list[0], chats = [];
    let open = '', now, version = '2.1.358';
    assert.deepStrictEqual(['2.1.282', '2.1.283', '2.2.0', '3.0.0', '1.9.999', '2.0.400', ''].map(canAudit), [false, true, true, true, false, false, true]);
    const s = createRulesSection({ watchMs: 0, host: { home: tmp, managedDir: null, claudeVersion: () => version, projectFolder: () => open, accounts: () => list, openFile() {}, openChat: (t) => chats.push(t), changed() {}, state: { get() {}, update() {} } } });
    const d = { load: async () => (now = await s.load(one)) };
    const tell = (m) => s.onMessage(m, one, d);
    await d.load();
    assert.deepStrictEqual(now.others, [{ id: 'two', label: 'TWO', hasDoc: false }, { id: 'three', label: 'THREE', hasDoc: true }], 'not itself, a linked copy of itself, or a folder that is gone');
    assert(!JSON.stringify(now, (k, x) => (k === 'at' ? '' : x)).includes(tmp));
    const was = J('two/settings.json');
    const every = (...lists) => lists.flatMap((list) => (J('one/settings.json').permissions[list] || []).map((rule) => ({ list, rule })));
    await tell({ type: 'rules:copy', rules: every('ask', 'deny'), to: ['two'] });
    assert.deepStrictEqual(J('two/settings.json'), { theme: 'dark', permissions: { allow: ['Read(.env)', 'Bash(git push *)'], deny: ['WebSearch', 'Bash(npm test)', 'Read(.env)', 'Bash(rm *)'], ask: ['Bash(git push *)'] } }, 'only added, and never where a stricter rule is');
    assert.deepStrictEqual([now.note.text, now.note.undo], ['Copied 3 rules to TWO.', true]);
    await tell({ type: 'rules:undo', id: now.note.id });
    assert.deepStrictEqual([J('two/settings.json'), now.note.text], [was, 'Undone.']);
    await tell({ type: 'rules:copy', rules: every('allow'), to: ['two', 'three'] });
    assert.deepStrictEqual(J('two/settings.json').permissions.allow, ['Read(.env)', 'Bash(git push *)', 'Bash(ls *)'], 'a rule under Never there is not allowed');
    assert(now.note.tone === 'error' && /Copied 1 rule to TWO\. THREE: .*isn't valid JSON/.test(now.note.text) && now.note.undo && fs.readFileSync(path.join(tmp, 'three/settings.json'), 'utf8') === '{ broken');
    await tell({ type: 'rules:undo', id: now.note.id });
    assert.deepStrictEqual(J('two/settings.json'), was, 'what was written can still be undone');
    await tell({ type: 'rules:copy', rules: every('deny'), to: ['two'] });
    await tell({ type: 'rules:copy', rules: every('deny'), to: ['two'] });
    assert.deepStrictEqual([now.note.text, now.note.undo], ['TWO already has these rules.', false]);
    const held = fs.readFileSync(path.join(tmp, 'two/settings.json'), 'utf8');
    for (const m of [{ rules: every('deny'), to: ['one', 'same', 'gone', 'x', path.join(tmp, 'two')] }, { rules: [{ list: 'nope', rule: 'x' }, { list: 'allow', rule: 'Bash(not there)' }, null], to: ['two'] }, { rules: 'deny', to: ['two'] }, { rules: every('allow') }]) await tell({ type: 'rules:copy', ...m });
    assert.strictEqual(fs.readFileSync(path.join(tmp, 'two/settings.json'), 'utf8'), held);
    assert.deepStrictEqual(J('one/settings.json').permissions.allow, ['Bash(npm test)', 'Bash(ls *)']);

    {
      const was = fs.readFileSync(path.join(tmp, 'one/settings.json'), 'utf8'), twoWas = J('two/settings.json');
      const a = { type: 'command', command: 'a' }, b = { type: 'command', command: 'b' };
      fs.writeFileSync(path.join(tmp, 'one/settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [a, b] }] } }));
      put('two/settings.json', { theme: 'dark', hooks: { Stop: [{ hooks: [b] }] } });
      put('one/agents/x/helper.md', '---\nname: helper\ndescription: d\n---\nmine');
      put('one/agents/second.md', '---\nname: second\ndescription: d\n---\n');
      put('two/agents/other.md', '---\nname: helper\ndescription: d\n---\ntheirs');
      await d.load();
      const ids = now.account.hooks.map((h) => h.id), keys = now.account.agents.map((x) => x.key);
      await tell({ type: 'rules:copy-hooks', ids: [...ids, 'x'], to: ['two', 'three'] });
      assert.deepStrictEqual(J('two/settings.json'), { theme: 'dark', hooks: { Stop: [{ hooks: [b] }, { hooks: [a] }] } }, 'only added, and not twice');
      assert(/Copied 1 hook to TWO\. THREE: /.test(now.note.text) && now.note.undo);
      await tell({ type: 'rules:undo', id: now.note.id });
      assert.deepStrictEqual(J('two/settings.json').hooks.Stop.length, 1);
      for (const m of [{ ids, to: ['one', 'same', 'x'] }, { ids: ['x'], to: ['two'] }, { ids: 'x', to: ['two'] }]) await tell({ type: 'rules:copy-hooks', ...m });
      assert.deepStrictEqual(J('two/settings.json').hooks.Stop.length, 1);
      await tell({ type: 'rules:copy-agents', keys: [...keys, 'x'], to: ['two'] });
      assert.deepStrictEqual(fs.readdirSync(path.join(tmp, 'two/agents')).sort(), ['other.md', 'second.md'], 'an agent with the same name stays');
      assert.strictEqual(now.note.text, 'Copied 1 agent to TWO. TWO already has helper, so it was left as it is.');
      fs.writeFileSync(path.join(tmp, 'one/settings.json'), was);
      put('two/settings.json', twoWas);
      await d.load();
    }
    await tell({ type: 'rules:copy-doc', to: ['two', 'three'] });
    assert.deepStrictEqual([fs.readFileSync(path.join(tmp, 'two/CLAUDE.md'), 'utf8').slice(0, 4), fs.readFileSync(path.join(tmp, 'three/CLAUDE.md'), 'utf8')], ['Mine', 'theirs'], 'never over a CLAUDE.md that is there');
    assert(/Copied CLAUDE\.md to TWO\. THREE has its own/.test(now.note.text));

    await tell({ type: 'rules:create', project: false });
    assert(!chats.length, 'nothing to create when it is there');
    await tell({ type: 'rules:create', project: true });
    assert(!chats.length, 'no project');
    await tell({ type: 'rules:shorten', key: now.settingsKey });
    await tell({ type: 'rules:shorten', key: 'x' });
    assert(!chats.length, 'only a long instruction file');
    await tell({ type: 'rules:shorten', key: now.account.docs[0].key });
    assert.deepStrictEqual(chats.splice(0), [shortenPrompt('~/one/CLAUDE.md')]);
    assert(/Don't change any file yet/.test(shortenPrompt('x')) && !/\n.*evil/.test(shortenPrompt('a\nevil').split('\n').slice(1).join('\n')) && /a evil/.test(shortenPrompt('a\nevil')), 'a file name cannot add a line');
    for (const key of [undefined, 'x', now.settingsKey]) await tell({ type: 'rules:audit', key });
    assert(!chats.length, 'only an instruction file on the page');
    await tell({ type: 'rules:audit', key: now.account.docs[0].key });
    assert.deepStrictEqual(chats.splice(0), ['/doctor prompt-audit ~/one/CLAUDE.md'], 'the file by name');
    for (const idea of ['x', 'constructor', undefined]) await tell({ type: 'rules:hook', project: false, idea });
    await tell({ type: 'rules:hook', project: true, idea: 'own' });
    await tell({ type: 'rules:agent', project: false, idea: 'constructor' });
    await tell({ type: 'rules:agent', project: true, idea: 'own' });
    assert(!chats.length, 'only a known idea, and nothing without a project');
    await tell({ type: 'rules:agent', project: false, idea: 'review' });
    assert.deepStrictEqual(chats.splice(0), [agentPrompt('review', '~/one/agents', false)]);
    assert(Object.keys(AGENT_IDEAS).every((i) => /before I say yes, and never replace/.test(agentPrompt(i, 'x', true))) && !/\nevil/.test(agentPrompt('own', 'a\nevil', true)));
    const before = fs.readFileSync(path.join(tmp, 'one/settings.json'), 'utf8');
    await tell({ type: 'rules:hook', project: false, idea: 'notify' });
    assert.deepStrictEqual(chats.splice(0), [hookPrompt('notify', '~/one/settings.json', false)]);
    assert(fs.readFileSync(path.join(tmp, 'one/settings.json'), 'utf8') === before, 'the page writes no hook itself');
    assert(Object.keys(HOOK_IDEAS).every((i) => /before I say yes/.test(hookPrompt(i, 'x', true))) && /ask me what should happen/.test(hookPrompt('own', 'x', true)) && !/\nevil/.test(hookPrompt('own', 'a\nevil', true)));
    fs.unlinkSync(path.join(tmp, 'one/CLAUDE.md'));
    open = path.join(tmp, 'one-project');
    fs.mkdirSync(open);
    await d.load();
    assert.deepStrictEqual([now.account.noDoc, now.project.noDoc], [true, true]);
    await tell({ type: 'rules:create', project: false });
    await tell({ type: 'rules:create', project: true });
    assert.deepStrictEqual(chats.splice(0), [createPrompt('~/one/CLAUDE.md'), '/init']);
    await tell({ type: 'rules:hook', project: true, idea: 'format' });
    await tell({ type: 'rules:agent', project: true, idea: 'tests' });
    assert.deepStrictEqual(chats, [hookPrompt('format', '~/one-project/.claude/settings.local.json', true), agentPrompt('tests', '~/one-project/.claude/agents', true)]);
    chats.length = 0;
    fs.mkdirSync(path.join(open, '.claude/rules'), { recursive: true });
    for (const f of ['CLAUDE.md', 'AGENTS.md', '.claude/CLAUDE.md', '.claude/rules/a.md']) fs.writeFileSync(path.join(open, f), 'Use tabs.\n');
    await d.load();
    for (const x of now.project.docs) await tell({ type: 'rules:audit', key: x.key });
    assert.deepStrictEqual([chats.splice(0).sort(), now.audit], [['.claude/CLAUDE.md', '.claude/rules/a.md', 'CLAUDE.md'].map((f) => `/doctor prompt-audit ~/one-project/${f}`), true], 'each file on its own, not one Claude skips');
    version = '2.1.200';
    await tell({ type: 'rules:audit', key: now.project.docs[0].key });
    await d.load();
    assert.deepStrictEqual([chats.length, now.audit], [0, false], 'not for a Claude Code without it');
    console.log('PASS copying only adds, never loosens or replaces; create and shorten only fill in a chat');
  }

  // ---------- the view ----------
  const handlers = {}, posted = [];
  const win = { DashboardSections: {} };
  const document = { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => null };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'media', 'rules.js'), 'utf8'), { window: win, document });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const draw = (data) => win.DashboardSections.rules.render({ data, error: '', account: { id: 'w', label: 'Work <b>' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: () => '', sync() {} });
  const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act: `ri-${act}`, id } }) } });
  /** Draws with the entry of that name picked, so its details show. */
  const open = (data, name) => {
    const rows = [...draw(data).matchAll(/data-act="ri-pick" data-id="([^"]+)" aria-current="(\w+)">([^<]*)</g)];
    const x = rows.find((m) => m[3] === name);
    assert(x, `${name} is in the list`);
    if (x[2] === 'false') click('pick', x[1]);
    return draw(data);
  };
  const names = (data) => [...draw(data).matchAll(/data-act="ri-pick"[^>]*>([^<]*)</g)].map((m) => m[1]);
  let html = draw(good);
  assert(/Work &#60;b&#62;/.test(html) && !/<b>Work|\sstyle=|\son[a-z]+=/.test(html));
  assert((html.match(/class="ri-tab"[^]*?class="info" tabindex="0"[^]*?class="tipbox"><p>/g) || []).length === 4 && !/ri-foot|<thead|Every chat</.test(html) && /data-act="ri-open"/.test(html) && /CLAUDE\.local\.md/.test(html) && /Some files/.test(html) && /no-details/.test(html));
  assert(/aria-label="Permissions, \d+, [23] to check" data-tip="[23] rules to check"><span class="ri-warn">[^]{0,900}?<\/span>Permissions<span class="sk-tab-count">\d+<\/span><\/button>/.test(html), 'the Permissions tab says there is something to check');
  click('tab', 'rules');
  html = draw(good);
  assert(/Too wide/.test(html) && /Can do harm/.test(html) && /no-details/.test(html) && /class="icon-btn ri-bin" data-act="ri-remove"/.test(html), 'a rule is removed from its row, without opening its details');
  {
    // Two groups, the account and the project; the filter shows either one, or what needs a look.
    assert.deepStrictEqual([...html.matchAll(/data-act="ri-group" data-id="(\w)" aria-expanded="(\w+)"/g)].map((m) => m[1] + m[2]), ['atrue', 'ptrue']);
    const both = names(good), chips = [...html.matchAll(/data-act="ri-from" data-id="(\w+)"[^>]*>[^<]*<span[^>]*>(\d+)</g)].map((m) => [m[1], Number(m[2])]);
    assert.deepStrictEqual(chips.map(([x]) => x), ['all', 'a', 'p', 'check']);
    for (const [from, n] of chips) {
      click('from', from);
      assert.strictEqual(names(good).length, n, from);
    }
    click('from', 'p');
    assert(names(good).includes('Run npm run build') && !names(good).includes('Run npm test') && both.length > names(good).length);
    assert(!/data-act="ri-from" data-id="p"/.test(draw(alone)) && /No project is open/.test(draw(alone)), 'without a project there is nothing to filter');
    const side = (s) => ({ ...good[s], lists: good[s].lists.map((l) => ({ ...l, rules: [] })) });
    const shownFilters = (d) => [...draw(d).matchAll(/data-act="ri-from" data-id="(\w+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(shownFilters({ ...good, account: side('account') }).filter((x) => x === 'a' || x === 'p'), [], 'one side with rules: no filter for it');
    assert.deepStrictEqual(shownFilters({ ...good, account: side('account'), project: side('project') }), [], 'no rules: no filters');
    click('from', 'all');
    html = open(good, 'Run git push *');
    assert(/class="sk-split"/.test(html) && /<dt>Used in<\/dt><dd>Every project, with the account Work/.test(html) && /<code>Bash\(git push \*\)<\/code>/.test(html) && /data-act="ri-ask" data-id="a:allow:1"/.test(html));
    click('group', 'a');
    assert(!names(good).includes('Run git push *') && names(good).includes('Run npm run build') && /no-details/.test(draw(good)), 'a closed group hides its rules and their details, and leaves the other open');
    click('tab', 'hooks');
    assert(/data-id="a" aria-expanded="true"/.test(draw(good)), 'the other tabs keep their own');
    click('tab', 'rules');
    click('group', 'a');
    open(good, 'Run git push *');
    click('pick', 'a:allow:1');
    assert(/no-details/.test(draw(good)), 'a second click closes the details');
  }
  click('ask', 'a:allow:1');
  click('keep', 'p:allow:0');
  click('remove', 'a:allow:0');
  assert(posted.length === 2 && /data-key="off"[^]*Remove this rule from Always allowed\?[^]*Run npm test/.test(draw(good)), 'removing a rule asks first');
  click('off-no');
  assert(posted.length === 2 && !/<dialog/.test(draw(good)));
  for (const id of ['a:allow:0', 'p:allow:0', 'a:allow:9']) {
    click('remove', id);
    click('off-yes');
  }
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:ask', project: false, rule: 'Bash(git push *)' }, { type: 'rules:keep', rule: 'Bash(npx *)', project: true }, { type: 'rules:remove', project: false, list: 'allow', rule: 'Bash(npm test)' }, { type: 'rules:remove', project: true, list: 'allow', rule: 'Bash(npx *)' }]);
  click('remove', 'p:allow:1');
  assert(!posted.length && /<dialog[^>]*data-key="team"[^]*Run npm run build is in the project's settings\.json/.test(draw(good)), 'a rule a team may share asks first');
  click('team-no');
  assert(!posted.length && !/<dialog/.test(draw(good)));
  click('remove', 'p:allow:1');
  click('team-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:remove', project: true, list: 'allow', rule: 'Bash(npm run build)' }]);
  assert(/after you trust this folder/.test(open(good, 'Run npm run build')));
  {
    // The last line of a group opens suggestions for that side; they stay while picking, without the ones that are there.
    const bare = (side) => ({ ...side, lists: side.lists.map((l) => ({ ...l, rules: [] })) });
    const none = { ...good, failed: '', account: bare(good.account), project: bare(good.project) };
    const offered = (d) => [...draw(d).matchAll(/data-act="ri-first" data-id="([^"]+)"/g)].map((m) => m[1]);
    assert(offered(none).length === 0 && /data-act="ri-tips" data-id="a" aria-expanded="false"/.test(draw(none)) && /data-act="ri-tips" data-id="p"/.test(draw(none)), 'closed at first');
    click('tips', 'a');
    assert.deepStrictEqual(offered(none), ['a:0', 'a:1', 'a:2']);
    // A side without anything stays in the list, as a box that says so, with the button that adds to it.
    const half = { ...good, project: bare(good.project) };
    assert(/data-key="none-p"[^]*No rules yet[^]*data-act="ri-add" data-id="p"/.test(draw(half)) && !/data-key="none-a"/.test(draw(half)));
    const addsOf = (h) => [...h.matchAll(/data-act="ri-add" data-id="(\w)"/g)].map((m) => m[1]);
    assert(addsOf(draw(half)).join('') === 'ap' && /class="ri-group">(?:(?!<\/div>)[^])*data-act="ri-add" data-id="a"/.test(draw(half)), 'with rules there, the button is on the group line');
    click('add', 'p');
    assert(/data-act="ri-where" data-id="p" aria-pressed="true"/.test(draw(half)));
    click('add-no');
    click('tips', 'p');
    assert.deepStrictEqual(offered(none), ['a:0', 'a:1', 'a:2', 'p:0', 'p:1', 'p:3']);
    click('tips', 'p');
    click('first', 'a:0');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:add', project: false, list: 'deny', kind: 'read', text: '.env' }]);
    none.account.lists[2] = { ...none.account.lists[2], rules: [{ rule: 'Read(.env)', text: 'Read .env' }] };
    assert.deepStrictEqual(offered(none), ['a:1', 'a:2']);
    click('tips', 'a');
    assert.deepStrictEqual(offered(none), []);
    assert(/data-act="ri-protect" data-id="a"/.test(open(none, 'Read .env')));
    click('protect', 'a');
    assert(/data-key="ideas"[^]*Add a hook[^]*data-act="ri-hook" data-id="a:protect"/.test(draw(none)), 'the link opens the ideas for a hook');
    click('tab', 'rules');
  }
  {
    // A rule that does nothing, and a question before something leaves Never.
    const with2 = (rules, more) => ({ ...good, ...more, account: { ...good.account, lists: good.account.lists.map((l) => (l.id === 'deny' ? { ...l, rules } : l)) } });
    const dead = with2([{ rule: 'Write(a)', text: 'Write(a)', instead: 'Edit(a)' }, { rule: 'Read(.env)', text: 'Read .env' }]);
    html = open(dead, 'Write(a)');
    assert(/Has no effect/.test(html) && /protects nothing/.test(html) && />Use Edit\(a\)</.test(html) && !/can still get to these/.test(html) && /can still get to these/.test(open(dead, 'Read .env')));
    click('fix', 'a:deny:0');
    click('remove', 'a:deny:0');
    assert(/This rule has no effect/.test(draw(dead)));
    click('off-yes');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:fix', project: false, list: 'deny', rule: 'Write(a)' }, { type: 'rules:remove', project: false, list: 'deny', rule: 'Write(a)' }]);
    click('remove', 'a:deny:1');
    assert(!posted.length && /data-key="off"[^]*from Never\?[^]*Read \.env/.test(draw(dead)));
    click('off-no');
    click('remove', 'a:deny:1');
    click('off-yes');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:remove', project: false, list: 'deny', rule: 'Read(.env)' }]);
    const begins = (mode, panel, by = 'account') => (/data-key="start">([^<]*)/.exec(draw({ ...good, start: { mode, by, panel } })) || [])[1];
    assert.deepStrictEqual([begins('', ''), begins('plan', 'acceptEdits'), begins('plan', 'bypassPermissions', 'org')], [undefined, undefined, undefined], 'no line about the starting mode');
    assert(/^New chats start in Bypass/.test(begins('bypassPermissions', '')) && /^New chats in the Claude Code panel start in Bypass/.test(begins('plan', 'bypassPermissions')), 'unless rules hardly count in it');
    assert(/so your team can get these rules too/.test(draw({ ...good, project: { ...good.project, git: 'tracked' } })));
  }
  {
    // The drop-down on a rule: a stricter list right away, a looser or a shared one after a question.
    const move = (id, to, from) => {
      const target = { value: to, dataset: { act: 'ri-move', id } };
      handlers.change({ target });
      assert.strictEqual(target.value, from, 'it shows the old list until the new one is saved');
    };
    const d = { ...good, account: { ...good.account, lists: good.account.lists.map((l) => (l.id === 'deny' ? { ...l, rules: [{ rule: 'Read(.env)', text: 'Read .env' }] } : l)) } };
    posted.length = 0;
    html = draw(d);
    assert(/data-act="ri-open"[^>]*>Open<\/button><span class="ri-kind allow"><select(?:(?!<\/td>)[^])*<\/select><\/span><button[^>]*data-act="ri-remove"/.test(html), 'a row: Open, its list, then the bin');
    assert(/<select[^>]*data-act="ri-move" data-id="a:Read\(\.env\)"[^>]*>[^]*?<option value="deny" selected>Never</.test(html));
    move('a:Bash(npm test)', 'deny', 'allow');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:move', project: false, list: 'allow', to: 'deny', rule: 'Bash(npm test)' }]);
    move('a:Read(.env)', 'allow', 'deny');
    assert(!posted.length && /data-key="off"[^]*from Never to Always allowed\?[^]*>Move</.test(draw(d)), 'letting Claude do more asks first');
    click('off-no');
    move('a:Read(.env)', 'ask', 'deny');
    click('off-yes');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:move', project: false, list: 'deny', to: 'ask', rule: 'Read(.env)' }]);
    move('p:Bash(npm run build)', 'deny', 'allow');
    assert(!posted.length && /data-key="team"[^]*Move to Never/.test(draw(d)));
    click('team-yes');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:move', project: true, list: 'allow', to: 'deny', rule: 'Bash(npm run build)' }]);
  }
  const type = (text) => handlers.input({ target: { value: text, dataset: { act: 'ri-rule', id: 'rule' } } });
  click('add');
  click('where', 'p');
  click('list', 'ask');
  type('npm publish');
  html = draw(good);
  assert(/<dialog[^>]*data-key="add"[^]*Saved in settings\.local\.json, for you only/.test(html) && /data-act="ri-list" data-id="ask" aria-pressed="true"/.test(html));
  click('add-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:add', project: true, list: 'ask', kind: 'command', text: 'npm publish' }]);
  click('add-no');
  const keptOne = JSON.parse(JSON.stringify(good));
  keptOne.account.lists[0].rules[2].kept = true;
  html = open(keptOne, keptOne.account.lists[0].rules[2].text);
  assert(/Kept by you/.test(html) && /data-act="ri-check" data-id="a:allow:2"/.test(html));
  click('add');
  click('list', 'deny');
  type('rm -rf *');
  click('add-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:add', project: false, list: 'deny', kind: 'command', text: 'rm -rf *' }]);
  assert(/value="rm -rf \*"[^]*role="alert">Nope</.test(draw({ ...good, note: { id: 98, tone: 'error', text: 'Nope' } })), 'a refused rule stays in the form, with the reason');
  click('add-yes');
  assert(!/<dialog/.test(draw({ ...good, note: { id: 99, tone: 'ok', text: 'Added' } })));
  posted.length = 0;
  assert(/isn&#39;t valid JSON/.test(draw(broken)) && /No project is open/.test(draw(alone)));
  click('tab', 'hooks');
  {
    const none = { ...good, hooksOff: '', failed: '', account: { ...good.account, hooks: [] }, project: { ...good.project, hooks: [] } };
    const some = { ...none, account: { ...none.account, hooks: [{ when: 'When Claude finishes', only: '', runs: 'say done', key: 'k' }] } };
    const offered = (d) => [...draw(d).matchAll(/data-act="ri-hook" data-id="([^"]+)"/g)].map((m) => m[1]);
    const sides = (d, f) => { click('tips', 'a'); click('tips', 'p'); draw(d); const out = f(d); click('tips', 'a'); click('tips', 'p'); return out; };
    assert.deepStrictEqual(sides(none, offered), ['a:notify', 'a:protect', 'a:own', 'p:protect', 'p:format', 'p:own']);
    assert([...new Set(sides(none, offered).map((x) => x.slice(2)))].every((x) => x in HOOK_IDEAS));
    assert.deepStrictEqual([sides({ ...none, hooksOff: 'org' }, offered), sides({ ...none, failed: 'x' }, offered)], [[], ['p:protect', 'p:format', 'p:own']]);
    assert(offered(some).length === 0 && /data-act="ri-ideas"/.test(draw(some)) && !/data-act="ri-ideas"/.test(draw({ ...some, hooksOff: 'org' })), 'next to hooks that are there, one button');
    click('ideas');
    assert(offered(some).length === 3 && /<dialog[^>]*data-key="ideas"/.test(draw(some)));
    click('hook', 'p:format');
    assert.deepStrictEqual(posted.pop(), { type: 'rules:hook', project: true, idea: 'format' });
    assert(!/<dialog/.test(draw(some)));
    click('tab', 'agents');
    const agentsOf = (d) => [...draw(d).matchAll(/data-act="ri-agent" data-id="([^"]+)"/g)].map((m) => m[1]);
    const bare = { ...none, account: { ...none.account, agents: [] }, project: { ...none.project, agents: [] } };
    assert.deepStrictEqual(sides(bare, agentsOf), ['a:review', 'a:bug', 'a:own', 'p:review', 'p:tests', 'p:own']);
    assert(agentsOf(bare).every((x) => x.slice(2) in AGENT_IDEAS));
    const theirs = { ...good.account.agents[0], key: 'pk', org: false, skipped: '' };
    assert(!/data-act="ri-copy"/.test(draw({ ...bare, others: [{ id: 'b', label: 'B' }], project: { ...bare.project, agents: [theirs] } })), "a project's agents have no copy button");
    click('agent', 'a:bug');
    assert.deepStrictEqual(posted.pop(), { type: 'rules:agent', project: false, idea: 'bug' });
    click('tab', 'hooks');
  }
  html = open(good, 'When Claude finishes');
  assert(/<code>say done<\/code>/.test(html) && /turned off in a settings file/.test(html));
  {
    const d = { ...good, others: [{ id: 'b', label: 'B', hasDoc: false }], account: { ...good.account, hooks: [{ id: 'on', key: 'k', when: 'W', runs: 'Runs: x', does: 'Plays a sound', forWhat: '', canOff: true }, { id: 'off', key: 'k', when: 'V', runs: 'y', off: true }] } };
    posted.length = 0;
    html = open(d, 'W');
    assert(/Plays a sound\./.test(html) && /data-act="ri-hook-off" data-id="on"/.test(html));
    html = open(d, 'V');
    assert(/data-act="ri-hook-on" data-id="off"/.test(html) && !/ri-hook-off/.test(html));
    click('hook-off', 'on');
    click('hook-on', 'off');
    assert(/ri-copy" data-act="ri-copy" data-id="on"/.test(draw(d)) && !/data-act="ri-copy" data-id="off"/.test(draw(d)));
    click('copy', 'on');
    assert(/data-key="copy-hooks"[^]*Which hooks/.test(draw(d)));
    click('copy-yes');
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:hook-off', id: 'on' }, { type: 'rules:hook-on', id: 'off' }, { type: 'rules:copy-hooks', ids: ['on'], to: ['b'] }]);
  }
  const theirHook = { ...good, project: { ...good.project, hooks: [{ id: 'h2', when: 'When Claude finishes', only: '', runs: 'x', key: 'k', own: false }] } };
  posted.length = 0;
  html = draw(theirHook);
  click('hook-remove', good.account.hooks[0].id);
  assert(!posted.length && /data-key="off"[^]*Remove this hook\?/.test(draw(theirHook)), 'removing a hook asks first');
  click('off-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:hook-remove', id: good.account.hooks[0].id }]);
  click('hook-remove', 'h2');
  assert(!posted.length && /data-key="team"/.test(draw(theirHook)), 'a hook a team may share asks first');
  click('team-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:hook-remove', id: 'h2' }]);
  assert(/isn&#39;t valid JSON/.test(draw(broken)) && !/No hooks yet/.test(draw(broken)), 'hooks that can\'t be read are not "none"');
  click('tab', 'agents');
  {
    const bin = { ...good, canTrash: true };
    const { key } = good.project.agents[0];
    draw(bin);
    click('pick', 'p:agents:0');
    html = draw(bin);
    assert(/data-act="ri-agent-on"/.test(html) && /ri-agent-remove/.test(html) && !/ri-agent-remove/.test(draw(good)));
    click('agent-remove', key);
    assert(!posted.length && /data-key="gone"[^]*Delete reviewer\?/.test(draw(bin)));
    click('gone-no');
    assert(!/<dialog/.test(draw(bin)));
    click('agent-remove', key);
    click('gone-yes');
    click('agent-on', key);
    assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:agent-remove', key }, { type: 'rules:agent-on', key }]);
  }
  {
    const extraAgents = [
      { key: 'pl', name: 'one:<b>', about: 'x', model: '', tools: [], plugin: 'One<b>' },
      { key: 'built-in:Explore', name: 'Explore', about: 'Searches', model: '', tools: [], without: ['Edit'], builtIn: true, fixed: true, hidden: true },
      { key: 'built-in:claude', name: 'claude', about: 'Any job', model: '', tools: [], without: [], builtIn: true },
    ];
    const d = { ...good, canTrash: true, helperModel: true, others: [{ id: 'b', label: 'B' }], extraAgents, account: { ...good.account, agents: [] } };
    html = draw(d);
    assert(/From plugins and Claude Code/.test(html) && /No agents of your own yet/.test(html) && !/Built in</.test(html) && />Plugin</.test(html) && /Replaced</.test(html) && /Your own Explore is used instead\./.test(html) && !/one:<b>/.test(html));
    html = open(d, 'Explore');
    assert(/Your own agent with this name is used instead/.test(html) && /<dt>Model<\/dt><dd>Same as the chat/.test(html) && /<dd>Claude Code<\/dd>/.test(html));
    assert(!/ri-agent-(off|on|remove)" data-id="built-in/.test(html) && !/data-act="ri-open" data-id="built-in/.test(html), 'a built-in agent can only be looked at');
    extraAgents[1].off = true;
    html = draw(d);
    assert(/>Off</.test(html) && !/is used instead/.test(html), 'a rule that blocks the name blocks your own agent too');
    extraAgents[1].off = false;
    extraAgents[1].hidden = false;
    Object.assign(extraAgents[1], { when: 'To find <b>', ask: 'Use Explore.' });
    html = open(d, 'Explore');
    assert(/<dt>When it's used<\/dt><dd>To find &#60;b&#62;/.test(html) && /Ask in a chat: "Use Explore\."/.test(html) && /Helpers you already have/.test(html) && !/couldn't be read/.test(html));
    assert(/Some plugin files couldn't be read/.test(draw({ ...d, pluginsUnread: true })));
    assert(pf.BUILT_IN.every((x) => x.about && x.when));
    html = open(d, 'claude');
    assert(/The one for helpers in Claude settings/.test(html));
    click('pick', 'c:agents:0');
    assert(/data-act="ri-open" data-id="pl"/.test(draw(d)) && !/data-act="ri-copy" data-id="pl"/.test(draw(d)));
    click('group', 'c');
    assert(!/Any job/.test(draw(d)));
    click('group', 'c');
    click('from', 'p');
    assert(!/From plugins and Claude Code/.test(draw(d)));
    click('from', 'all');
  }
  {
    const each = names(good).map((n) => open(good, n)).join('');
    assert(/<dt>Model<\/dt><dd>Opus<\/dd><dt>Tools<\/dt><dd>Read, Grep/.test(each) && /a rule under Never blocks it/.test(each) && /It has no name/.test(each));
  }
  {
    const strong = { ...good, account: { ...good.account, agents: [{ ...good.account.agents[0], skipped: '', mode: 'acceptEdits', hasHooks: true, connectors: ['<b>'] }] } };
    assert(/edits files without asking\. It runs its own hooks\. It uses its own connectors: &#60;b&#62;/.test(open(strong, strong.account.agents[0].name)));
    click('tab', 'docs');
    assert(!/ri-foot/.test(draw({ ...good, excludes: false })) && /ri-foot[^]*claudeMdExcludes/.test(draw({ ...good, excludes: true })), 'nothing under the files but what matters');
  }
  // Copying to other accounts asks first, in a pop-up; without another account there is no button.
  posted.length = 0;
  click('tab', 'rules');
  assert(!/"ri-copy"/.test(draw(good)));
  const more = { ...good, others: [{ id: 'b', label: 'B <i>', hasDoc: true }, { id: 'c', label: 'C', hasDoc: false }] };
  more.account = { ...good.account, lists: good.account.lists.map((l) => (l.id === 'deny' ? { ...l, rules: [{ rule: 'Read(.env)', text: 'Read .env' }] } : l)) };
  assert(/"ri-copy"/.test(draw(more)) && !/<dialog/.test(draw(more)));
  assert(!/class="sk-filters"/.test(draw(more)), 'no button above the list');
  click('copy', 'deny:Read(.env)');
  html = draw(more);
  assert(/<dialog[^>]*data-key="copy-rules"/.test(html) && /B &#60;i&#62;/.test(html) && /data-id="deny:Read\(\.env\)" checked/.test(html) && !/data-id="allow:[^"]*" checked/.test(html) && />Tick all</.test(html) && /data-act="ri-copy-yes" disabled/.test(html));
  click('copy-yes');
  assert(!posted.length);
  handlers.change({ target: { checked: true, dataset: { act: 'ri-copy-to', id: 'b' } } });
  click('copy-yes');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:copy', rules: [{ list: 'deny', rule: 'Read(.env)' }], to: ['b'] }]);
  assert(!/<dialog/.test(draw(more)));
  click('tab', 'docs');
  draw(more);
  click('copy');
  html = draw(more);
  assert(/data-key="copy-docs"/.test(html) && /data-id="b" disabled/.test(html) && /data-id="c" checked/.test(html), 'an account with its own CLAUDE.md cannot be picked');
  click('copy-no');
  assert(!posted.length && !/<dialog/.test(draw(more)));
  const mains = [...draw(more).matchAll(/data-act="ri-pick" data-id="((\w):docs:\d+)"/g)];
  for (const side of ['a', 'p']) {
    const i = (side === 'a' ? more.account : more.project).docs.findIndex((x) => !x.org);
    click('pick', mains.find((m) => m[1] === `${side}:docs:${i}`)[1]);
  }
  const some = { ...more, audit: true, account: { ...more.account, docs: [{ ...more.account.docs.find((x) => !x.org), key: 'c1', canCheck: true }, { ...more.account.docs.find((x) => !x.org), key: 'c2', canCheck: false }] } };
  assert(/"ri-audit" data-id="c1"/.test(draw(some)) && !/"ri-audit" data-id="c2"/.test(draw(some)) && !/"ri-audit"/.test(draw({ ...some, audit: false })), 'one button for each file that can be checked');
  assert(/data-act="ri-open" data-id="c1"[^>]*>Open<\/button><button[^>]*data-act="ri-audit" data-id="c1"/.test(draw(some)), 'Open first, then the check');
  click('pick', 'a:docs:0');
  assert(draw(some).split('"ri-audit" data-id="c1"').length === 3 && draw(some).split('"ri-open" data-id="c1"').length === 3, "the row's buttons are in the details too");
  assert(!/ri-group-about|in every project<\/span>/.test(draw(some)));
  assert(!/ri-doc-remove|ri-reveal/.test(draw({ ...some, canTrash: false, canShow: false })) && /ri-doc-remove/.test(draw({ ...some, canTrash: true })));
  {
    const full = { ...some, canTrash: true, canShow: true, account: { ...some.account, docs: some.account.docs.map((x) => ({ ...x, at: '~/<b>' })) } };
    const h = draw(full), card = h.slice(h.indexOf('aria-label="Where it is"'));
    assert(/~\/&lt;b&gt;|~\/&#60;b&#62;/.test(card) && /ri-reveal[^]*ri-doc-remove/.test(card), 'the details: the folder, Show and Delete');
    assert(/class="icon-btn ri-bin" data-act="ri-doc-remove" data-id="c1"/.test(h), 'and the bin at the end of the row');
  }
  click('doc-remove', 'c1');
  assert(!posted.length && /data-key="gone"[^]*goes to the Trash, and Claude no longer reads it with this account\./.test(draw(some)));
  click('gone-yes');
  click('reveal', 'c1');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:doc-remove', key: 'c1' }, { type: 'rules:reveal', key: 'c1' }]);
  click('audit', 'c1');
  assert.deepStrictEqual(posted.splice(0), [{ type: 'rules:audit', key: 'c1' }]);
  const without = { ...more, account: { ...more.account, docs: [], noDoc: true } };
  assert(/No CLAUDE\.md yet[^]*data-act="ri-create" data-id="account"/.test(draw(without)) && !/"ri-copy"/.test(draw(without)));
  const longDoc = { ...good.account.docs[1], long: 'lines', key: 'k1' };
  assert(/data-act="ri-shorten" data-id="k1"/.test(draw({ ...more, account: { ...more.account, docs: [longDoc] }, project: null })) && !/data-act="ri-shorten"/.test(draw({ ...more, account: { ...more.account, docs: [{ ...longDoc, org: true }] }, project: null })));
  posted.length = 0;
  click('open', good.settingsKey);
  assert.deepStrictEqual(posted, [{ type: 'rules:open', key: good.settingsKey }]);
  console.log('PASS the view: four tabs, two groups with a filter and details, marks and their buttons');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
