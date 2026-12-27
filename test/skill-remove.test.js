// Delete for personal skills (src/skill-remove.js, the Skills section and its view): asks first, uses the Trash, and
// handles one copy that several accounts use through links. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const { createSkillsSection, viewData, UPLOADS_URL } = require(path.join(ROOT, 'src', 'skills-section.js'));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remove-')));
const home = path.join(tmp, 'home');
const skill = (dir) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\ndescription: d\n---\nbody\n');
};
const acc = (id, label) => ({ id, label, configDir: path.join(home, `.claude-${id}`) });
const work = acc('work', 'Work'), side = acc('side', 'Side');
const at = (a, n) => path.join(a.configDir, 'skills', n);
const has = (p) => fs.existsSync(p);
const link = (to, from) => {
  fs.mkdirSync(path.dirname(from), { recursive: true });
  fs.symlinkSync(to, from, process.platform === 'win32' ? 'junction' : 'dir');
};
const project = path.join(tmp, 'proj');
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
skill(path.join(project, '.claude', 'skills', 'team'));
skill(at(work, 'own'));
skill(at(side, 'own'));
const shared = (n) => path.join(home, '.claude-shared-skills', n);
for (const n of ['local', 'everywhere']) {
  skill(shared(n));
  for (const a of [work, side]) link(shared(n), at(a, n));
}
skill(path.join(tmp, 'repo', 'outside'));
link(path.join(tmp, 'repo', 'outside'), at(work, 'outside'));
skill(at(work, 'lent'));
link(at(work, 'lent'), at(side, 'lent'));

(async () => {
  const bin = path.join(tmp, 'trash');
  fs.mkdirSync(bin);
  let broken = false;
  const trashed = [], opened = [];
  const host = {
    home, managedDir: null, workspaceFolders: () => [project], accounts: () => [work, side],
    trash: async (p) => {
      if (broken) throw new Error('no trash');
      trashed.push(p);
      fs.renameSync(p, path.join(bin, path.basename(p) + trashed.length));
    },
    openFile() {}, reveal() {}, openUrl: (u) => opened.push(u), openChat() {},
  };
  const section = createSkillsSection({ host, onChange() {} });
  let d;
  const dash = { load: async () => (d = await section.load(work, { force: true })) };
  const send = (m) => section.onMessage(m, work, dash);
  const key = (n) => (d.skills.find((s) => s.name === n) || {}).key;
  const ask = (n) => send({ type: 'skills:remove-ask', key: key(n) });
  await dash.load();
  assert.deepStrictEqual(d.skills.filter((s) => s.canRemove).map((s) => s.name).sort(), ['everywhere', 'lent', 'local', 'outside', 'own'], 'project skills have no Remove');

  // Nothing happens without the question, or for anything else.
  const own = key('own');
  await send({ type: 'skills:remove', key: own, everywhere: true });
  assert(has(at(work, 'own')) && d.removing.key === own, 'asked instead');
  await send({ type: 'skills:remove', key: key('local'), everywhere: true });
  assert(d.removing.key === key('local') && !trashed.length, 'the answer to another question counts for nothing');
  await send({ type: 'skills:remove-ask' });
  assert(!d.removing, 'Cancel');
  for (const k of [key('team'), '../x', undefined]) await send({ type: 'skills:remove', key: k, everywhere: true });
  assert.strictEqual(trashed.length, 0);

  // A plain one.
  await ask('own');
  assert.deepStrictEqual(d.removing, { key: own, labels: ['Work'], here: false, stays: false });
  broken = true;
  await send({ type: 'skills:remove', key: own, everywhere: true });
  assert(d.note.tone === 'error' && has(at(work, 'own')), 'a Trash that fails changes nothing');
  broken = false;
  await ask('own');
  await send({ type: 'skills:remove', key: own, everywhere: true });
  assert(!has(at(work, 'own')) && has(at(side, 'own')) && /deleted from Work\. It's in the Trash/.test(d.note.text) && !key('own'));

  // One copy for all accounts.
  await ask('local');
  assert.deepStrictEqual([d.removing.labels, d.removing.here], [['Work', 'Side'], true]);
  await send({ type: 'skills:remove', key: key('local'), everywhere: false });
  assert(!has(at(work, 'local')) && has(at(side, 'local')) && has(shared('local')) && trashed.length === 1);
  await ask('everywhere');
  await send({ type: 'skills:remove', key: key('everywhere'), everywhere: true });
  for (const a of [work, side]) assert.throws(() => fs.lstatSync(at(a, 'everywhere')), 'no dead links left');
  assert(!has(shared('everywhere')) && /deleted from 2 accounts/.test(d.note.text));

  // The folder is this account's and another links to it: only all together.
  await ask('lent');
  assert.strictEqual(d.removing.here, false);
  await send({ type: 'skills:remove', key: key('lent'), everywhere: false });
  assert(has(at(work, 'lent')));
  await send({ type: 'skills:remove', key: key('lent'), everywhere: true });
  assert(!has(at(work, 'lent')) && !fs.readdirSync(path.join(side.configDir, 'skills')).includes('lent'));

  // A link to somewhere else: only the link goes.
  await ask('outside');
  const page = d;
  assert(d.removing.stays);
  const n = trashed.length;
  await send({ type: 'skills:remove', key: key('outside'), everywhere: true });
  assert(!has(at(work, 'outside')) && has(path.join(tmp, 'repo', 'outside', 'SKILL.md')) && trashed.length === n);
  console.log('PASS Delete: asks first, uses the Trash, keeps or clears linked copies, never touches a folder outside');

  // Which skills are on claude.ai too, and the one page that opens.
  {
    const bare = { fields: {}, kind: 'skill', source: 'personal', state: 'on', invokedBy: 'both', folder: '/x', dir: '/x' };
    const mk = (name, more) => ({ ...bare, key: name, name, folderName: name.split(':').pop(), ...more });
    const up = (name, uploaded) => mk(`${name}:${name}`, { source: 'plugin', readOnly: true, plugin: { name, id: name, scope: 'claudeai', uploaded } });
    const rows = viewData({ configDir: '/c', skills: [mk('both'), mk('mine'), mk('catalog'), up('both', true), up('only', true), up('catalog', false)] }, { home: '/h' }).skills;
    assert.deepStrictEqual(rows.filter((r) => r.onClaude).map((r) => r.key), ['both', 'both:both', 'only:only']);
    await send({ type: 'skills:uploads', url: 'https://example.com' });
    assert.deepStrictEqual(opened, [UPLOADS_URL]);
    assert.strictEqual(UPLOADS_URL, 'https://claude.ai/customize/skills');
  }

  // The view.
  const handlers = {}, posted = [];
  const sandbox = { window: { ICONS: {} }, document: { addEventListener: (t, f) => (handlers[t] = handlers[t] || []).push(f), querySelector: () => null, querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
  const view = sandbox.window.DashboardSections.skills;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const draw = (data) => view.render({ data, account: { id: 'work', label: 'Wo<rk' }, error: '', post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: () => '' });
  const click = (dataset) => handlers.click.forEach((f) => f({ target: { dataset, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) } }));
  const k = page.removing.key;
  draw(page);
  click({ act: 'skills-pick', id: k });
  let html = draw({ ...page, removing: undefined });
  assert(html.includes('data-act="skills-remove-ask"') && !html.includes('alertdialog'));
  html = draw(page);
  assert(html.includes('Delete /outside from Wo&lt;rk?') && html.includes('stays there') && html.includes('Turn off instead') && /<dialog class="sk-dialog sk-confirm"/.test(html));
  html = draw({ ...page, removing: { key: k, labels: ['Work', 'Side'], here: true, stays: false } });
  assert(html.includes('2 accounts use this one copy: Work, Side.') && html.includes('>Only Wo&lt;rk<') && html.includes('>All accounts<'));
  click({ act: 'skills-remove', do: 'here', id: k });
  assert.deepStrictEqual(posted.pop(), { type: 'skills:remove', key: k, everywhere: false });
  click({ act: 'skills-remove-off', id: k });
  assert.deepStrictEqual(posted.splice(-2).map((m) => m.type), ['skills:remove-ask', 'skills:set']);
  assert(!draw({ ...page, canRemove: false }).includes('skills-remove'));
  // On claude.ai too: a button for each copy; an upload with no local copy has only the claude.ai one.
  const as = (over, more) => draw({ ...page, removing: undefined, ...more, skills: page.skills.map((s) => (s.key === k ? { ...s, ...over } : s)) });
  assert(!as({}).includes('skills-uploads') && as({}).includes('>Delete</button>'));
  html = as({ onClaude: true });
  assert(html.includes('aria-label="Delete from this computer"') && html.includes('aria-label="Delete from claude.ai"') && html.includes('>Uploaded<') && html.includes('Sign in there as Wo&lt;rk'));
  assert(as({ onClaude: true }, { removing: page.removing }).includes('The copy on claude.ai stays.'));
  html = as({ onClaude: true, uploaded: true, canRemove: false });
  assert(!html.includes('skills-remove-ask') && html.includes('aria-label="Delete from claude.ai"') && html.includes('Then click Sync now above the list.'));
  click({ act: 'skills-uploads' });
  assert.deepStrictEqual(posted.pop(), { type: 'skills:uploads' });
  console.log('PASS the view: the button, the question for one or several accounts, Turn off instead');
  section.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
