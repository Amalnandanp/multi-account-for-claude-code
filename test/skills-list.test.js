// Skills list in the dashboard (src/skills-section.js + media/skills.js): the data for the picked account, the
// buttons (looked up by key, never by a path from the webview), the watcher, and the view's table, search,
// filters and details. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const sk = require(path.join(__dirname, '..', 'src', 'skills.js'));
const { createSkillsSection, viewData, tilde, DOCS_URL } = require(path.join(__dirname, '..', 'src', 'skills-section.js'));

const ROOT = path.join(__dirname, '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skills-list-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (dir, header, body = 'Do the thing.\n') => write(path.join(dir, 'SKILL.md'), `---\n${header}\n---\n${body}`);

// Two accounts with their own folders, and one open project.
const work = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work') };
const side = { id: 's', label: 'Side', configDir: path.join(home, '.claude-side') };
const project = path.join(tmp, 'proj');
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
skill(path.join(work.configDir, 'skills', 'code-review'), 'description: Reviews the current changes <script>x</script>\nallowed-tools: Read Grep\nmodel: opus');
write(path.join(work.configDir, 'skills', 'code-review', 'checklist.md'), '- one\n');
skill(path.join(work.configDir, 'skills', 'deploy'), 'description: Personal deploy');
skill(path.join(work.configDir, 'skills', 'notes'), 'description: Takes notes\ndisable-model-invocation: true');
skill(path.join(work.configDir, 'skills', 'broken'), 'description: [unclosed');
write(path.join(work.configDir, 'settings.json'), JSON.stringify({ skillOverrides: { 'code-review': 'name-only', notes: 'off' } }));
skill(path.join(project, '.claude', 'skills', 'deploy'), 'description: Builds and deploys the app\nwhen_to_use: When asked to ship');
write(path.join(project, '.claude', 'commands', 'release', 'notes.md'), '---\ndescription: Writes release notes\n---\nBody\n');
skill(path.join(side.configDir, 'skills', 'only-side'), 'description: Side account skill');

(async () => {
  // ---------- the data for one account ----------
  const opened = [];
  const host = {
    workspaceFolders: () => [project],
    openFile: (f) => opened.push(['open', f]),
    reveal: (f) => opened.push(['reveal', f]),
    copy: (t) => opened.push(['copy', t]),
    openUrl: (u) => opened.push(['url', u]),
    home,
    managedDir: null,
  };
  const watchers = [];
  const fakeWatcher = (targets, onChange) => {
    const w = { targets, onChange, disposed: false, dispose() { this.disposed = true; } };
    watchers.push(w);
    return w;
  };
  let changes = 0;
  const cache = sk.createCache({ watcher: fakeWatcher });
  const section = createSkillsSection({ host, cache, onChange: () => changes++ });

  const d = await section.load(work);
  const by = (name) => d.skills.find((s) => s.name === name && s.state !== 'hidden') || d.skills.find((s) => s.name === name);
  assert.deepStrictEqual(d.skills.map((s) => s.name).sort(), ['broken', 'code-review', 'deploy', 'deploy', 'notes', 'release:notes']);
  assert(!d.skills.some((s) => s.name === 'only-side'), "another account's personal skills are not listed");
  for (const s of d.skills) {
    assert(!('path' in s) && !('dir' in s) && !('body' in s), 'rows carry no file paths or file text for the webview to send back');
  }
  const cr = by('code-review');
  assert.strictEqual(cr.state, 'name-only');
  assert.deepStrictEqual(cr.why, ["Set in this account's settings."]);
  assert.deepStrictEqual(cr.allowedTools, ['Read', 'Grep']);
  assert.deepStrictEqual(cr.details, [['Model', 'opus']]);
  assert.strictEqual(cr.files, 1, 'supporting files are counted');
  assert.strictEqual(cr.folder, path.join('~', '.claude-work', 'skills', 'code-review'), 'personal folders show with ~');
  assert.strictEqual(by('notes').state, 'off');
  assert(by('broken').parseError, 'a header that does not parse is flagged');

  const deploys = d.skills.filter((s) => s.name === 'deploy');
  const shown = deploys.find((s) => s.state !== 'hidden');
  const hidden = deploys.find((s) => s.state === 'hidden');
  assert.strictEqual(shown.source, 'personal', 'the personal copy wins over the project copy');
  assert.deepStrictEqual(hidden.hiddenBy, { name: 'deploy', source: 'personal', kind: 'skill' });
  assert.strictEqual(hidden.folder, '.claude/skills/deploy', 'project folders show relative to the project');
  assert.strictEqual(hidden.whenToUse, 'When asked to ship');
  const cmd = by('release:notes');
  assert.strictEqual(cmd.kind, 'command');
  assert.strictEqual(cmd.folder, '.claude/commands/release/notes.md');

  assert.deepStrictEqual(d.sources, ['personal', 'project']);
  assert.strictEqual(d.hasCommands, true);
  assert.strictEqual(d.summary.total, 5, 'the hidden copy is not counted');
  assert.strictEqual(d.summary.hidden, 1);
  assert.strictEqual(d.summary.limited, 2, 'off and name only');
  assert.strictEqual(d.summary.listed, 4, 'code-review (name only), deploy, broken and the command: Claude can start them');
  assert(d.summary.listingChars > 0);
  assert.strictEqual(d.personalFolder, path.join('~', '.claude-work', 'skills'));
  assert.strictEqual(d.hasWorkspace, true);
  assert.strictEqual(d.docsUrl, DOCS_URL);
  console.log('PASS the list for the picked account: sources, states and why, hidden copies, folders, summary');

  // ---------- buttons look the skill up by key ----------
  await section.onMessage({ type: 'skills:open', key: cr.key }, work);
  await section.onMessage({ type: 'skills:reveal', key: cr.key }, work);
  await section.onMessage({ type: 'skills:copy', key: cr.key }, work);
  await section.onMessage({ type: 'skills:reveal', key: cmd.key }, work);
  await section.onMessage({ type: 'skills:docs', url: 'https://evil.example' }, work);
  assert.deepStrictEqual(opened.splice(0), [
    ['open', path.join(work.configDir, 'skills', 'code-review', 'SKILL.md')],
    ['reveal', path.join(work.configDir, 'skills', 'code-review')],
    ['copy', '/code-review'],
    ['reveal', path.join(project, '.claude', 'commands', 'release', 'notes.md')],
    ['url', DOCS_URL],
  ]);
  await section.onMessage({ type: 'skills:open', key: 'personal:skill:/etc/passwd' }, work);
  await section.onMessage({ type: 'skills:open', path: '/etc/passwd' }, work);
  await section.onMessage({ type: 'skills:open', key: { toString: () => cr.key } }, work);
  await section.onMessage({ type: 'skills:open', key: cr.key }, side);
  assert.deepStrictEqual(opened, [], "unknown keys, paths, non-strings and another account's keys open nothing");
  console.log('PASS Open SKILL.md, Reveal folder, Copy /name and the docs link; nothing opens from a path the webview sends');

  // ---------- caching, Refresh and the watcher ----------
  assert.strictEqual(watchers.length, 1);
  assert(watchers[0].targets.includes(path.join(work.configDir, 'skills')) && watchers[0].targets.includes(path.join(project, '.claude', 'skills')), 'watches the account and project skills');
  skill(path.join(work.configDir, 'skills', 'fresh'), 'description: New one');
  assert(!(await section.load(work)).skills.some((s) => s.name === 'fresh'), 'a load without Refresh uses the cached list');
  assert.strictEqual(watchers.length, 1, 'the same account keeps its watcher');
  assert((await section.load(work, { force: true })).skills.some((s) => s.name === 'fresh'), 'Refresh reads the folders again');
  fs.rmSync(path.join(work.configDir, 'skills', 'fresh'), { recursive: true });
  watchers[0].onChange();
  assert.strictEqual(changes, 1, 'a file change tells the dashboard');
  assert(!(await section.load(work)).skills.some((s) => s.name === 'fresh'), 'and the next load reads the folders again');

  const ds = await section.load(side);
  assert.deepStrictEqual(ds.skills.map((s) => s.name).sort(), ['deploy', 'release:notes', 'only-side'].sort());
  assert(watchers[0].disposed && watchers.length === 2 && !watchers[1].disposed, 'another account moves the watch');
  section.onClose();
  assert(watchers[1].disposed, 'closing the tab stops watching');
  await section.load(side);
  assert.strictEqual(watchers.length, 3, 'opening it again watches again');
  section.dispose();
  console.log('PASS cached loads, Refresh, live update from the watcher, one watch for the shown account');

  // An account with nothing: the empty state's facts.
  const none = await createSkillsSection({ host: { ...host, workspaceFolders: () => [] }, cache: sk.createCache({ watcher: fakeWatcher }) }).load({ id: 'n', configDir: path.join(home, '.claude-none') });
  assert.deepStrictEqual([none.skills.length, none.hasWorkspace, none.personalFolder], [0, false, path.join('~', '.claude-none', 'skills')]);
  assert.strictEqual(tilde(path.join(tmp, 'x'), home), path.join(tmp, 'x'), 'paths outside home stay as they are');
  // The docs page passes the extension's URL check.
  const src = fs.readFileSync(path.join(ROOT, 'src', 'extension.js'), 'utf8');
  assert(/openUrl: \(url\) => safeUrl\(url\) &&/.test(src), 'the docs link goes through safeUrl()');
  assert(new URL(DOCS_URL).protocol === 'https:' && new URL(DOCS_URL).hostname.endsWith('.claude.com'));

  // ---------- the view (media/skills.js) ----------
  {
    const posted = [];
    const handlers = {};
    const sandbox = {
      window: { ICONS: {} },
      document: { addEventListener: (t, f) => ((handlers[t] = handlers[t] || []).push(f)), querySelector: () => null, querySelectorAll: () => [] },
      CSS: { escape: (x) => x },
      setTimeout: () => 0,
      clearTimeout: () => {},
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
    const view = sandbox.window.DashboardSections.skills;
    assert.strictEqual(view.title, 'Skills');
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const icon = (n) => `<i data-icon="${n}"></i>`;
    const data = viewData(await sk.scan({ account: work, workspaceFolders: [project], home, managedDir: null }), { hasWorkspace: true, home });
    const v = { data, loading: false, error: '', account: { id: 'w', label: 'Work' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon };
    const rowsOf = (html) => (html.match(/data-act="skills-pick"/g) || []).length;

    let html = view.render(v);
    assert(!/<script>/.test(html) && html.includes('&lt;script&gt;'), 'descriptions are escaped');
    assert.strictEqual(rowsOf(html), 6, 'every skill has a row');
    assert(html.includes('Listed to Claude') && />4</.test(html) && html.includes('of 5'), 'summary: listed of total');
    assert(html.includes('Turned off or name only') && html.includes('Personal 4 · Project 1'), 'summary: limited and by source');
    for (const label of ['All sources', 'Personal', 'Project', 'Commands']) assert(html.includes(`>${label}</button>`), `filter chip ${label}`);
    assert(!html.includes('>Plugin</button>'), 'no chip for a source with no skills');
    assert(html.includes('>Hidden</span>'), 'state Hidden');
    for (const st of ['on', 'name-only', 'off']) assert(html.includes(`<option value="${st}" selected>`), `state ${st} in its row's menu`);
    assert(html.includes('Hidden by the personal copy'), 'the losing copy says which one wins');
    assert(html.includes('You and Claude') && html.includes('>No one<'), 'who can start it');
    assert(html.includes('aria-selected="true"') && html.includes('Open SKILL.md') && html.includes('Reveal folder') && html.includes('Copy /broken'), 'the first skill is selected and its details show');
    assert(/aria-label="\/code-review, Personal, runs it: [^"]*, Name only"/.test(html), 'rows have a spoken label');
    const text = html.replace(/data-(id|key)="[^"]*"/g, '');
    assert(!text.includes(work.configDir) && !text.includes(project), 'no full paths shown (keys are only ids)');

    const fire = (type, e) => (handlers[type] || []).forEach((f) => f(e));
    const target = (dataset, value) => ({ dataset, value, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) });
    // Pick a row, then use its buttons: they send the key only.
    fire('click', { target: target({ act: 'skills-pick', id: cr.key }) });
    html = view.render(v);
    assert(html.includes('Details for /code-review') && html.includes('Read, Grep') && html.includes('Model') && html.includes('1 more file'), 'details: allowed tools, header fields and size');
    assert(html.includes("Set in this account&#39;s settings."), 'details: why it is in its state');
    fire('click', { target: target({ act: 'skills-open', id: cr.key }) });
    fire('click', { target: target({ act: 'skills-reveal', id: cr.key }) });
    fire('click', { target: target({ act: 'skills-copy', id: cr.key }) });
    assert.deepStrictEqual(posted.splice(0), [
      { type: 'skills:open', key: cr.key },
      { type: 'skills:reveal', key: cr.key },
      { type: 'skills:copy', key: cr.key },
    ]);
    assert(view.render(v).includes('Copied'), 'Copy shows that it copied');

    // Search name and description; filters by source and state; sort.
    fire('input', { target: { dataset: { act: 'skills-search' }, value: 'DEPLOYS' } });
    html = view.render(v);
    assert.strictEqual(rowsOf(html), 1, 'search matches descriptions, any case');
    assert(html.includes('1 of 6 skills') && html.includes('Details for /deploy'), 'the selection moves to a shown skill');
    fire('input', { target: { dataset: { act: 'skills-search' }, value: 'nothing-like-this' } });
    html = view.render(v);
    assert(rowsOf(html) === 0 && html.includes('No skills match') && !html.includes('Details for'), 'no match: a way to clear, no details');
    fire('click', { target: target({ act: 'skills-clear' }) });
    assert.strictEqual(rowsOf(view.render(v)), 6, 'Clear shows everything again');
    fire('click', { target: target({ act: 'skills-source', id: 'command' }) });
    assert.strictEqual(rowsOf(view.render(v)), 1, 'Commands filter');
    fire('click', { target: target({ act: 'skills-source', id: 'project' }) });
    assert.strictEqual(rowsOf(view.render(v)), 2, 'Project filter (the hidden copy and the command)');
    fire('click', { target: target({ act: 'skills-source', id: 'all' }) });
    fire('change', { target: { dataset: { act: 'skills-state' }, value: 'off' } });
    html = view.render(v);
    assert(rowsOf(html) === 1 && html.includes('Details for /notes'), 'state filter');
    fire('change', { target: { dataset: { act: 'skills-state' }, value: 'all' } });
    fire('change', { target: { dataset: { act: 'skills-sort' }, value: 'source' } });
    const order = [...view.render(v).matchAll(/data-act="skills-pick" data-id="([^"]+)"/g)].map((m) => m[1].split(':')[0]);
    assert.deepStrictEqual(order, ['personal', 'personal', 'personal', 'personal', 'project', 'project'], 'sort by source');

    fire('click', { target: target({ act: 'skills-docs' }) });
    assert.deepStrictEqual(posted.pop(), { type: 'skills:docs' });
    // Loading, errors and the empty state.
    assert(view.render({ ...v, data: null }).includes('Reading skills'));
    assert(view.render({ ...v, error: 'Could not <read>' }).includes('Could not &lt;read&gt;'));
    const empty = view.render({ ...v, data: { ...none } });
    assert(empty.includes('No skills for Work yet') && empty.includes('What are skills?') && empty.includes('Open a folder'), 'empty state explains how to add one');
    console.log('PASS the view: summary, table, escaping, details, buttons send keys, search, filters, sort, empty state');
  }

  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
