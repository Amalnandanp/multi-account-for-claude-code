// Turning skills on or off (src/skill-overrides.js, the `skills:set` message in src/skills-section.js and the
// controls in media/skills.js): what is written where, that every other setting and the file's style stay, that
// an unreadable file is never overwritten, which skills can't be changed, and the note after a change.
// Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const sk = require(path.join(__dirname, '..', 'src', 'skills.js'));
const ov = require(path.join(__dirname, '..', 'src', 'skill-overrides.js'));
const { createSkillsSection, viewData } = require(path.join(__dirname, '..', 'src', 'skills-section.js'));

const ROOT = path.join(__dirname, '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skill-overrides-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const read = (file) => fs.readFileSync(file, 'utf8');
const json = (file) => JSON.parse(read(file));
const skill = (dir, header) => write(path.join(dir, 'SKILL.md'), `---\n${header}\n---\nBody\n`);
/** Every SKILL.md under a folder with its text, to show that no skill file is touched. */
const skillFiles = (dir) => {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'SKILL.md' || p.includes(`${path.sep}commands${path.sep}`)) out[p] = read(p);
    }
  };
  walk(dir);
  return out;
};

const work = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work') };
const side = { id: 's', label: 'Side', configDir: path.join(home, '.claude-side') };
const project = path.join(tmp, 'proj');
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
skill(path.join(work.configDir, 'skills', 'code-review'), 'description: Reviews changes');
skill(path.join(work.configDir, 'skills', 'deploy'), 'description: Personal deploy');
skill(path.join(work.configDir, 'skills', 'notes'), 'description: Takes notes\ndisable-model-invocation: true');
skill(path.join(project, '.claude', 'skills', 'deploy'), 'description: Project deploy (hidden by the personal one)');
skill(path.join(project, '.claude', 'skills', 'api-docs'), 'description: API conventions');
write(path.join(project, '.claude', 'commands', 'release', 'notes.md'), '---\ndescription: Release notes\n---\nBody\n');
skill(path.join(work.configDir, 'skills', 'synced', 'bucket', 'pdf'), 'description: Reads PDFs');
skill(path.join(side.configDir, 'skills', 'code-review'), 'description: Side copy');
// The account's settings: other keys, tab indent, CRLF line endings, a model choice that must survive.
const workSettings = path.join(work.configDir, 'settings.json');
write(workSettings, '{\r\n\t"model": "opus",\r\n\t"permissions": {\r\n\t\t"allow": ["Bash(ls)"]\r\n\t},\r\n\t"skillOverrides": {\r\n\t\t"code-review": "name-only"\r\n\t}\r\n}\r\n');

(async () => {
  // ---------- the writer ----------
  {
    const f = path.join(tmp, 'w1', 'settings.json');
    write(f, '{\n    "theme": "dark",\n    "env": { "A": "1" }\n}');
    await ov.writeOverrides(f, [{ name: 'deploy', value: 'off' }]);
    assert.strictEqual(read(f), '{\n    "theme": "dark",\n    "env": {\n        "A": "1"\n    },\n    "skillOverrides": {\n        "deploy": "off"\n    }\n}', 'keeps other keys and the 4-space indent, no final newline added');
    assert.strictEqual((await ov.writeOverrides(f, [{ name: 'deploy', value: 'off' }])).changed, false, 'the same value writes nothing');
    await ov.writeOverrides(f, [{ name: 'deploy', value: null }]);
    assert.deepStrictEqual(json(f), { theme: 'dark', env: { A: '1' } }, 'setting back to On removes the entry, and the empty map');

    const missing = path.join(tmp, 'w2', '.claude', 'settings.local.json');
    assert.strictEqual((await ov.writeOverrides(missing, [{ name: 'x', value: null }])).changed, false);
    assert(!fs.existsSync(missing), 'On for a file that does not exist creates nothing');
    await ov.writeOverrides(missing, [{ name: 'x', value: 'user-invocable-only' }]);
    assert.strictEqual(read(missing), '{\n  "skillOverrides": {\n    "x": "user-invocable-only"\n  }\n}\n', 'a new file gets 2 spaces and a final newline');

    const bad = path.join(tmp, 'w3', 'settings.json');
    write(bad, '{ "model": "opus", // a comment\n}');
    await assert.rejects(ov.writeOverrides(bad, [{ name: 'x', value: 'off' }]), (e) => e instanceof ov.SettingsFileError && e.reason === 'not-json' && e.file === bad);
    assert.strictEqual(read(bad), '{ "model": "opus", // a comment\n}', 'a file that is not valid JSON is left exactly as it was');
    write(bad, '[1, 2]');
    await assert.rejects(ov.writeOverrides(bad, [{ name: 'x', value: 'off' }]), (e) => e.reason === 'not-json');
    write(bad, '{ "skillOverrides": ["x"] }');
    await assert.rejects(ov.writeOverrides(bad, [{ name: 'x', value: 'off' }]), (e) => e.reason === 'bad-overrides');
    assert.strictEqual(read(bad), '{ "skillOverrides": ["x"] }');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(bad)), ['settings.json'], 'no temporary files are left behind');

    // A settings file that is a link (dotfiles) stays a link; the real file changes.
    const real = path.join(tmp, 'dotfiles', 'settings.json');
    write(real, '{"a": 1}\n');
    const link = path.join(tmp, 'w4', 'settings.json');
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(real, link);
    await ov.writeOverrides(link, [{ name: 'x', value: 'off' }]);
    assert(fs.lstatSync(link).isSymbolicLink() && json(real).skillOverrides.x === 'off', 'a linked settings file keeps its link');
    console.log('PASS the writer keeps other settings and the file style, removes the entry for On, never overwrites an unreadable file');
  }

  // ---------- which file each scope writes, and On over another file ----------
  {
    const roots = [project];
    const p1 = await ov.plan({ scope: 'account', state: 'off', names: ['deploy'], configDir: work.configDir, projectRoots: roots });
    assert.deepStrictEqual(p1, { file: workSettings, changes: [{ name: 'deploy', value: 'off' }] });
    const p2 = await ov.plan({ scope: 'project', state: 'user-only', names: ['deploy'], configDir: work.configDir, projectRoots: roots });
    assert.deepStrictEqual(p2, { file: path.join(project, '.claude', 'settings.local.json'), changes: [{ name: 'deploy', value: 'user-invocable-only' }] }, 'This project writes settings.local.json like /skills');
    const p3 = await ov.plan({ scope: 'project', state: 'on', names: ['code-review', 'deploy'], configDir: work.configDir, projectRoots: roots });
    assert.deepStrictEqual(p3.changes, [{ name: 'code-review', value: 'on' }, { name: 'deploy', value: null }], 'On in the project writes "on" only where the account sets another state');
    const p4 = await ov.plan({ scope: 'account', state: 'on', names: ['code-review'], configDir: work.configDir, projectRoots: roots });
    assert.deepStrictEqual(p4.changes, [{ name: 'code-review', value: null }], 'On for the account removes the entry');
    await assert.rejects(ov.plan({ scope: 'project', state: 'off', names: ['x'], configDir: work.configDir, projectRoots: [] }), (e) => e.reason === 'no-project');
    await assert.rejects(ov.plan({ scope: 'account', state: 'maybe', names: ['x'], configDir: work.configDir }));
    await assert.rejects(ov.plan({ scope: '../etc', state: 'off', names: ['x'], configDir: work.configDir }));
    console.log('PASS This account writes the account settings.json, This project writes .claude/settings.local.json');
  }

  // ---------- the section: skills:set ----------
  const before = { ...skillFiles(home), ...skillFiles(project) };
  const host = { workspaceFolders: () => [project], openFile() {}, reveal() {}, copy() {}, openUrl() {}, home, managedDir: null };
  const cache = sk.createCache({ watcher: () => ({ dispose() {} }) });
  const section = createSkillsSection({ host, cache });
  const loads = [];
  const dash = { load: async (id, force) => loads.push(await section.load(work, { force })) };
  let d = await section.load(work);
  const key = (name, src) => d.skills.find((s) => s.name === name && (!src || s.source === src)).key;
  const row = (data, name, src) => data.skills.find((s) => s.name === name && (!src || s.source === src));

  assert.strictEqual(row(d, 'code-review').lock, '');
  assert.strictEqual(row(d, 'code-review').overrideScope, 'account');
  assert.strictEqual(row(d, 'deploy', 'project').lock, 'hidden', 'a hidden copy follows the copy that wins');
  assert.strictEqual(row(d, 'anthropic-skills:pdf').lock, 'claudeai');
  assert(row(d, 'anthropic-skills:pdf').lockText.includes('claude.ai'));
  assert.deepStrictEqual(d.files, { account: path.join('~', '.claude-work', 'settings.json'), project: '.claude/settings.local.json' });

  // One skill off for the account.
  await section.onMessage({ type: 'skills:set', keys: [key('deploy', 'personal')], state: 'off', scope: 'account' }, work, dash);
  d = loads.pop();
  assert.strictEqual(row(d, 'deploy', 'personal').state, 'off', 'the list reads the new state back');
  assert.deepStrictEqual(json(workSettings).skillOverrides, { 'code-review': 'name-only', deploy: 'off' });
  assert.strictEqual(json(workSettings).model, 'opus');
  assert(read(workSettings).includes('\r\n\t"model"'), 'CRLF and tabs stay');
  assert.strictEqual(d.note.tone, 'ok');
  assert.strictEqual(d.note.text, `/deploy set to Off in ${path.join('~', '.claude-work', 'settings.json')}. Claude Code sessions you start from now on use it.`);
  assert(!('note' in (await section.load(work))), 'the note comes once');

  // Name only for the project, in bulk, with a skill that can't be changed in the list.
  await section.onMessage({ type: 'skills:set', keys: [key('api-docs'), key('release:notes'), key('anthropic-skills:pdf'), 'personal:skill:/etc/passwd'], state: 'name-only', scope: 'project' }, work, dash);
  d = loads.pop();
  const local = path.join(project, '.claude', 'settings.local.json');
  assert.deepStrictEqual(json(local), { skillOverrides: { 'api-docs': 'name-only', 'release:notes': 'name-only' } }, 'commands are set by their /name; locked and unknown keys are left out');
  assert.strictEqual(row(d, 'api-docs').state, 'name-only');
  assert.strictEqual(row(d, 'api-docs').overrideScope, 'project');
  assert.strictEqual(d.note.tone, 'warn');
  assert(d.note.text.startsWith('2 skills set to Name only in .claude/settings.local.json') && d.note.text.includes("1 skipped: their state can't be changed here."), d.note.text);

  // Account On while the project file says otherwise: saved, and the note says what wins.
  await section.onMessage({ type: 'skills:set', keys: [key('api-docs')], state: 'on', scope: 'account' }, work, dash);
  d = loads.pop();
  assert.strictEqual(row(d, 'api-docs').state, 'name-only');
  assert(d.note.tone === 'warn' && d.note.text.includes("/api-docs is Name only: the project's .claude/settings.local.json sets it, and that wins."), d.note.text);

  // On in the project while the account turns it off: writes "on" so the project wins.
  await section.onMessage({ type: 'skills:set', keys: [key('deploy', 'personal')], state: 'on', scope: 'project' }, work, dash);
  d = loads.pop();
  assert.strictEqual(json(local).skillOverrides.deploy, 'on');
  assert.strictEqual(row(d, 'deploy', 'personal').state, 'on');
  assert.strictEqual(json(workSettings).skillOverrides.deploy, 'off', "the account's own setting is left alone");

  // A state the SKILL.md itself limits: saved, and the note says why it still differs.
  await section.onMessage({ type: 'skills:set', keys: [key('notes')], state: 'on', scope: 'account' }, work, dash);
  d = loads.pop();
  assert(d.note.text.includes('/notes is You only: its SKILL.md says only you start it'), d.note.text);

  // Back to On everywhere: entries go, other settings stay.
  await section.onMessage({ type: 'skills:set', keys: [key('deploy', 'personal')], state: 'on', scope: 'account' }, work, dash);
  await section.onMessage({ type: 'skills:set', keys: [key('deploy', 'personal'), key('api-docs'), key('release:notes')], state: 'on', scope: 'project' }, work, dash);
  d = loads.pop();
  assert.deepStrictEqual(json(workSettings), { model: 'opus', permissions: { allow: ['Bash(ls)'] }, skillOverrides: { 'code-review': 'name-only' } });
  assert.deepStrictEqual(json(local), {}, 'the project file keeps no empty map');
  assert(['deploy', 'api-docs', 'release:notes'].every((n) => row(d, n).state === 'on'));

  // Another account's file is never touched, and nothing is sent for another account's keys.
  const sideBefore = fs.existsSync(path.join(side.configDir, 'settings.json'));
  await section.onMessage({ type: 'skills:set', keys: [key('code-review')], state: 'off', scope: 'account' }, side, dash);
  assert.strictEqual(fs.existsSync(path.join(side.configDir, 'settings.json')), sideBefore, "a key from another account's list changes nothing");
  for (const bad of [{ keys: 'x', state: 'off', scope: 'account' }, { keys: [key('code-review')], state: 'gone', scope: 'account' }, { keys: [key('code-review')], state: 'off', scope: '/tmp' }]) {
    loads.length = 0;
    await section.onMessage({ type: 'skills:set', ...bad }, work, dash);
    assert.strictEqual(loads.length, 0, 'bad messages are ignored');
  }
  assert.strictEqual(json(workSettings).skillOverrides['code-review'], 'name-only');

  // An unreadable account settings file: nothing saved, the note says so, the file stays.
  const goodText = read(workSettings);
  write(workSettings, '{ broken');
  await section.onMessage({ type: 'skills:set', keys: [key('code-review')], state: 'off', scope: 'account' }, work, dash);
  d = loads.pop();
  assert.strictEqual(read(workSettings), '{ broken');
  assert(d.note.tone === 'error' && d.note.text.startsWith(`Nothing was saved: ${path.join('~', '.claude-work', 'settings.json')} isn't valid JSON.`), d.note.text);
  write(workSettings, goodText);

  // Two quick changes run one after the other.
  await Promise.all([
    section.onMessage({ type: 'skills:set', keys: [key('api-docs')], state: 'off', scope: 'project' }, work, dash),
    section.onMessage({ type: 'skills:set', keys: [key('release:notes')], state: 'user-only', scope: 'project' }, work, dash),
  ]);
  assert.deepStrictEqual(json(local).skillOverrides, { 'api-docs': 'off', 'release:notes': 'user-invocable-only' }, 'neither change is lost');

  assert.deepStrictEqual({ ...skillFiles(home), ...skillFiles(project) }, before, 'no skill or command file was changed or deleted');
  console.log('PASS skills:set saves per account or per project, reads the state back, says what wins, skips locked skills, leaves skill files alone');

  // ---------- locks ----------
  assert.strictEqual(ov.lockReason({ source: 'plugin', overridable: false }), 'plugin');
  assert.strictEqual(ov.lockReason({ source: 'enterprise', overridable: true }), 'enterprise');
  assert.strictEqual(ov.lockReason({ source: 'personal', overridable: true, overrideFrom: { scope: 'managed' } }), 'managed');
  assert.strictEqual(ov.lockReason({ source: 'personal', overridable: true, hiddenBy: 'x' }), 'hidden');
  assert.strictEqual(ov.lockReason({ source: 'project', overridable: true, overrideFrom: { scope: 'local' } }), '');
  console.log('PASS plugin, company, organization-set, claude.ai and hidden copies are read only');

  // ---------- the view ----------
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
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const icon = (n) => `<i data-icon="${n}"></i>`;
    const data = viewData(await sk.scan({ account: work, workspaceFolders: [project], home, managedDir: null }), { hasWorkspace: true, home });
    const v = { data, loading: false, error: '', account: { id: 'w', label: 'Work' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon };
    const fire = (type, e) => (handlers[type] || []).forEach((f) => f(e));
    const target = (dataset, value, checked) => ({ dataset, value, checked, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) });
    const k = (name, src) => data.skills.find((s) => s.name === name && (!src || s.source === src)).key;

    view.render(v);
    fire('change', { target: { dataset: { act: 'skills-sort' }, value: 'name' } }); // one flat list
    let html = view.render(v);
    assert(html.includes('State</th>'), 'the column is named as in the design');
    assert.strictEqual((html.match(/data-act="skills-set"/g) || []).length, 5, 'a state menu on every skill that can change (not the hidden copy or the claude.ai skill)');
    assert(html.includes(`aria-label="State of /code-review"`), 'each menu has a spoken name');
    assert(html.includes("claude.ai skills are turned on or off in your claude.ai settings."), 'a locked row says why');
    assert(html.includes('Tick all 5 shown'), 'a box to tick every skill shown');

    // A row's menu: saved where its own setting already is (code-review is set for the account).
    fire('change', { target: target({ act: 'skills-set', id: k('code-review') }, 'off') });
    assert.deepStrictEqual(posted.pop(), { type: 'skills:set', keys: [k('code-review')], state: 'off', scope: 'account' });
    // Picking the same state sends nothing.
    fire('change', { target: target({ act: 'skills-set', id: k('code-review') }, 'name-only') });
    assert.strictEqual(posted.length, 0);

    // Details: the four states and where to save.
    fire('click', { target: target({ act: 'skills-pick', id: k('api-docs') }) });
    html = view.render(v);
    for (const label of ['On', 'Name only', 'You only', 'Off']) assert(html.includes(`>${label}</button>`), `segment ${label}`);
    assert(html.includes('This account') && html.includes('This project') && html.includes(`Saved in .claude/settings.local.json.`), 'scope and file: api-docs is set in the project');
    fire('change', { target: target({ act: 'skills-scope', id: 'account' }, 'account') });
    html = view.render(v);
    assert(html.includes(`Saved in ${esc(path.join('~', '.claude-work', 'settings.json'))}.`), 'picking This account shows its file');
    fire('click', { target: target({ act: 'skills-seg', id: 'user-only' }) });
    assert.deepStrictEqual(posted.pop(), { type: 'skills:set', keys: [k('api-docs')], state: 'user-only', scope: 'account' });

    // Bulk: tick two, set them in one go.
    fire('change', { target: target({ act: 'skills-tick', id: k('deploy', 'personal') }, undefined, true) });
    fire('change', { target: target({ act: 'skills-tick', id: k('release:notes') }, undefined, true) });
    html = view.render(v);
    assert(html.includes('2 ticked') && html.includes('Set state…'), 'the bulk bar shows');
    fire('change', { target: target({ act: 'skills-bulk-scope' }, 'project') });
    fire('change', { target: target({ act: 'skills-bulk-set' }, 'off') });
    assert.deepStrictEqual(posted.pop(), { type: 'skills:set', keys: [k('deploy', 'personal'), k('release:notes')], state: 'off', scope: 'project' });
    assert(!view.render(v).includes('ticked'), 'ticks clear after a bulk change');
    fire('change', { target: target({ act: 'skills-tick-all' }, undefined, true) });
    assert(view.render(v).includes('5 ticked'), 'tick all ticks every skill shown that can change');
    fire('click', { target: target({ act: 'skills-uncheck' }) });
    assert(!view.render(v).includes('ticked'));

    // The note after a change, once.
    html = view.render({ ...v, data: { ...data, note: { id: 7, tone: 'warn', text: 'Still <different>' } } });
    assert(html.includes('sk-change-warn') && html.includes('Still &lt;different&gt;'), 'the note shows, escaped');
    fire('click', { target: target({ act: 'skills-note-close' }) });
    assert(!view.render({ ...v, data: { ...data, note: { id: 7, tone: 'warn', text: 'Still' } } }).includes('sk-change-warn'), 'a closed note does not come back');

    // No open folder: This project can't be picked.
    const noProj = viewData(await sk.scan({ account: work, workspaceFolders: [], home, managedDir: null }), { hasWorkspace: false, home });
    fire('click', { target: target({ act: 'skills-pick', id: noProj.skills.find((s) => s.name === 'deploy').key }) });
    html = view.render({ ...v, data: noProj });
    assert(/value="project" disabled/.test(html) && html.includes('Open a folder to save a state for one project.'), 'This project is off without a folder');
    console.log('PASS the view: a state menu per row, the details block with scope, bulk change, the note, locked rows');
  }

  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
