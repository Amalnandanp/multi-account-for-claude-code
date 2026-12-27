// Use in chat for a skill of an account that isn't active (src/skills-section.js and its view): opens at once when the
// active account has the same skill, otherwise asks to copy it there, use that account's own, or switch. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const { createSkillsSection } = require(path.join(ROOT, 'src', 'skills-section.js'));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'use-')));
const home = path.join(tmp, 'home');
const acc = (id, label, uuid, active) => ({ id, label, configDir: path.join(home, `.claude-${id}`), accountUuid: uuid, active });
const U1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', U2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', ORG = '11111111-1111-1111-1111-111111111111';
const work = acc('work', 'Work', U1, false), side = acc('side', 'Si<de', U2, true);
const write = (f, t) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
};
const own = (a, n, text = 'd') => write(path.join(a.configDir, 'skills', n, 'SKILL.md'), `---\ndescription: ${text}\n---\nbody\n`);
const anthropic = (a, n) => write(path.join(a.configDir, 'skills', 'synced', `${ORG}_${a.accountUuid}`, n, 'SKILL.md'), '---\ndescription: d\n---\nbody\n');
const upload = (a, n) => {
  const b = path.join(a.configDir, 'plugins', 'synced', `${ORG}_${a.accountUuid}`);
  write(path.join(b, n, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: n }));
  write(path.join(b, n, 'skills', n, 'SKILL.md'), '---\ndescription: up\n---\nbody\n');
  write(path.join(b, `${n}.meta.json`), '{"marketplace_kind":"account_uploads"}');
};
own(work, 'alone');
own(work, 'gone');
for (const a of [work, side]) own(a, 'twin');
own(work, 'split', 'one');
own(side, 'split', 'two');
for (const a of [work, side]) own(a, 'quiet');
write(path.join(side.configDir, 'settings.json'), '{"skillOverrides":{"quiet":"off"}}');
for (const a of [work, side]) anthropic(a, 'pdf');
anthropic(work, 'widget');
upload(work, 'mentor');

(async () => {
  let accounts = [work, side];
  const chats = [], switched = [];
  const host = { home, managedDir: null, workspaceFolders: () => [], accounts: () => accounts, openFile() {}, reveal() {}, openUrl() {}, trash: async () => {}, openChat: (p) => chats.push(p), switchTo: (id) => switched.push(id) };
  const section = createSkillsSection({ host, onChange() {} });
  let d;
  const dash = { load: async (id, force) => (d = await section.load(work, { force: !!force })) };
  const send = (m) => section.onMessage(m, work, dash);
  await dash.load();
  const key = (n) => (d.skills.find((s) => s.name === n) || {}).key;
  const use = (n) => send({ type: 'skills:use', key: key(n) });
  const how = (n, h) => send({ type: 'skills:use-how', key: key(n), how: h });
  const sideHas = (n) => fs.existsSync(path.join(side.configDir, 'skills', n, 'SKILL.md'));
  assert(d.skills.every((s) => s.chatBlock === '' && s.chatOn === 'Si<de'), 'nothing is disabled because of the account');

  // Both accounts have it: no question.
  await use('twin');
  await use('anthropic-skills:pdf');
  assert.deepStrictEqual(chats.splice(0), ['/twin ', '/anthropic-skills:pdf ']);
  assert(!d.using);
  console.log('PASS a skill both accounts have opens the chat at once');

  // Not there: copy only after the answer.
  await how('alone', 'copy');
  assert(!sideHas('alone') && !chats.length, 'no answer without the question');
  await use('alone');
  assert.deepStrictEqual(d.using, { key: key('alone'), label: 'Si<de', state: 'missing', canSwitch: true });
  const missing = d;
  await how('gone', 'copy');
  assert(!sideHas('gone') && !d.using, 'the answer to another question counts for nothing');
  await use('alone');
  await how('alone', 'cancel');
  assert(!d.using && !sideHas('alone') && !chats.length);
  await use('alone');
  await how('alone', 'copy');
  assert(sideHas('alone') && /copied to Si<de/.test(d.note.text) && d.note.tone === 'ok');
  await use('anthropic-skills:widget');
  assert.strictEqual(d.using.state, 'none');
  await how('anthropic-skills:widget', 'copy');
  assert.deepStrictEqual(chats.splice(0), ['/alone '], "Anthropic's skills are never copied");
  // An upload is copied as a personal skill.
  await use('mentor:mentor');
  assert.strictEqual(d.using.state, 'missing');
  await how('mentor:mentor', 'copy');
  assert(sideHas('mentor'));
  await use('mentor:mentor');
  assert.deepStrictEqual(chats.splice(0), ['/mentor ', '/mentor '], 'and used from there the next time');

  // Another version there, or turned off there.
  await use('split');
  assert.strictEqual(d.using.state, 'differs');
  const differs = d;
  await how('split', 'copy');
  assert(fs.readFileSync(path.join(side.configDir, 'skills', 'split', 'SKILL.md'), 'utf8').includes('two') && !chats.length, 'never replaced');
  await use('split');
  await how('split', 'theirs');
  assert.deepStrictEqual(chats.splice(0), ['/split ']);
  await use('quiet');
  assert.strictEqual(d.using.state, 'off');
  await how('quiet', 'theirs');
  assert(!chats.length && !switched.length);
  await use('quiet');
  await how('quiet', 'switch');
  assert.deepStrictEqual(switched, ['work']);

  // A failed copy says why; an account switched meanwhile is not copied into by surprise.
  await use('gone');
  own(side, 'gone', 'new meanwhile');
  await how('gone', 'copy');
  assert(d.note.tone === 'error' && !chats.length);
  own(work, 'late');
  await dash.load('skills', true);
  await use('late');
  accounts = [{ ...work, active: true }, { ...side, active: false }];
  await how('late', 'copy');
  assert(!sideHas('late') && !d.using);
  await use('late');
  assert.deepStrictEqual(chats.splice(0), ['/late '], 'the active account: straight to the chat');
  // One question at a time.
  accounts = [work, side];
  await use('late');
  await send({ type: 'skills:remove-ask', key: key('late') });
  assert(d.removing && !d.using);
  await use('late');
  assert(!d.removing && d.using);
  console.log('PASS otherwise it asks: copy, use that version, switch, or cancel');

  // The view.
  const handlers = {}, posted = [];
  const sandbox = { window: { ICONS: {} }, document: { addEventListener: (n, f) => (handlers[n] = handlers[n] || []).push(f), querySelector: () => null, querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
  const view = sandbox.window.DashboardSections.skills;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]);
  const draw = (data) => view.render({ data, account: { id: 'work', label: 'Work' }, error: '', post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: () => '' });
  const click = (dataset) => handlers.click.forEach((f) => f({ target: { dataset, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) } }));
  draw(missing);
  click({ act: 'skills-pick', id: missing.using.key });
  let html = draw(missing);
  assert(/<dialog class="sk-dialog sk-confirm"[^>]*data-key="use"/.test(html) && html.includes('How do you want to use /alone?') && html.includes('>Copy to Si&lt;de</button>') && html.includes('>Switch to Work</button>') && !/data-act="skills-use"[^>]*disabled/.test(html));
  click({ act: 'skills-pick', id: differs.using.key });
  html = draw(differs);
  assert(html.includes('Which /split do you want to use?') && html.includes('>Use Si&lt;de&#39;s</button>') && !html.includes('data-do="copy"'));
  html = draw({ ...differs, using: { ...differs.using, state: 'none' } });
  assert(html.includes('can&#39;t be copied') && !html.includes('data-do="copy"'));
  html = draw({ ...differs, using: { ...differs.using, state: 'off' } });
  assert(html.includes('Switch to Work to use /split?') && !html.includes('data-do="theirs"'));
  posted.length = 0;
  click({ act: 'skills-use', id: differs.using.key });
  click({ act: 'skills-use-how', do: 'copy', id: 'k' });
  assert.deepStrictEqual(posted, [{ type: 'skills:use', key: differs.using.key }, { type: 'skills:use-how', key: 'k', how: 'copy' }]);
  const up = d.skills.find((s) => s.name === 'mentor:mentor');
  click({ act: 'skills-pick', id: up.key });
  html = draw(d);
  assert(up.lockText.startsWith('You uploaded this skill to claude.ai') && html.includes('Review gives a report only.') && !html.includes('Plugin skills are turned on'));
  console.log('PASS the view: the question in each case, and one note for an upload');
  section.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
