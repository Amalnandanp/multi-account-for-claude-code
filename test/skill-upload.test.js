// Upload to claude.ai (src/skill-upload.js, the Skills section and its view): the checks, the ZIP, and that the only
// thing opened is the fixed page. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), zlib = require('zlib'), assert = require('assert');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const { createSkillsSection, UPLOADS_URL } = require(path.join(ROOT, 'src', 'skills-section.js'));
const { zip, checkUpload, makeZip } = require(path.join(ROOT, 'src', 'skill-upload.js'));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'upload-')));
const home = path.join(tmp, 'home');
const work = { id: 'work', label: 'Wo<rk', configDir: path.join(home, '.claude-work'), accountUuid: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' };
const at = (n) => path.join(work.configDir, 'skills', n);
const write = (f, text) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
/** The files in a ZIP made by zip(): { name: { text, mode } }, read from its directory at the end. */
function unzip(buf) {
  const end = buf.length - 22;
  assert.strictEqual(buf.readUInt32LE(end), 0x06054b50);
  const out = {};
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    assert.strictEqual(buf.readUInt32LE(p), 0x02014b50);
    const size = buf.readUInt32LE(p + 20), n = buf.readUInt16LE(p + 28), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + n);
    assert.strictEqual(buf.readUInt32LE(local), 0x04034b50);
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    out[name] = { text: zlib.inflateRawSync(buf.subarray(from, from + size)).toString('utf8'), mode: (buf.readUInt32LE(p + 38) >>> 16) & 0o777 };
    p += 46 + n;
  }
  return out;
}

(async () => {
  fs.mkdirSync(path.join(home, 'Downloads'), { recursive: true });
  const good = '---\nname: notes\ndescription: Writes notes é\n---\nbody\n';
  write(path.join(at('notes'), 'SKILL.md'), good);
  write(path.join(at('notes'), 'scripts', 'run.sh'), 'echo hi\n');
  fs.chmodSync(path.join(at('notes'), 'scripts', 'run.sh'), 0o755);
  write(path.join(at('notes'), '.env'), 'A=1');
  write(path.join(at('notes'), '.env.example'), 'A=');
  write(path.join(at('notes'), '.git', 'config'), 'x');
  write(path.join(tmp, 'outside.txt'), 'private');
  if (process.platform !== 'win32') fs.symlinkSync(path.join(tmp, 'outside.txt'), path.join(at('notes'), 'link.txt'));
  write(path.join(at('bare'), 'SKILL.md'), 'no header\n');
  write(path.join(at('long'), 'SKILL.md'), `---\nname: ${'n'.repeat(65)}\ndescription: ${'d'.repeat(1310)}\n---\nbody\n`);
  const bucket = path.join(work.configDir, 'plugins', 'synced', `11111111-1111-1111-1111-111111111111_${work.accountUuid}`);
  write(path.join(at('there'), 'SKILL.md'), good);
  write(path.join(bucket, 'there', '.claude-plugin', 'plugin.json'), '{"name":"there"}');
  write(path.join(bucket, 'there', 'skills', 'there', 'SKILL.md'), good);
  write(path.join(bucket, 'there.meta.json'), '{"marketplace_kind":"account_uploads"}');

  // The checks.
  const labels = async (fields, dir = at('notes'), parseError = '') => (await checkUpload({ dir, folderName: 'notes', fields, parseError })).problems.map((p) => p.label);
  assert.deepStrictEqual(await labels({ name: 'n'.repeat(64), description: 'd'.repeat(1024) }), []);
  assert.deepStrictEqual(await labels({ name: 'n'.repeat(65), description: 'd'.repeat(1025) }), ['Name too long', 'Description too long']);
  assert.deepStrictEqual(await labels({}), ['No name', 'No description']);
  assert.deepStrictEqual(await labels({}, at('notes'), 'bad'), ["The header can't be read"]);
  assert.deepStrictEqual(await labels({ name: 'a', description: 'b' }, path.join(at('notes'), 'scripts')), ['No SKILL.md']);
  const c = await checkUpload({ dir: at('notes'), folderName: 'notes', fields: { name: 'a', description: 'b' } });
  assert.deepStrictEqual([c.files, c.private], [4, ['.env']]);
  if (process.platform !== 'win32') assert.strictEqual(c.skipped, 1);
  assert.strictEqual(await checkUpload({ dir: at('notes'), folderName: '../x', fields: {} }), null);
  await assert.rejects(makeZip({ dir: at('notes'), folderName: '../x', home }));
  console.log('PASS the checks: name, description, SKILL.md, files that may hold a key');

  // The section: asks, packs, opens the one page.
  const opened = [], shown = [];
  const host = { home, managedDir: null, workspaceFolders: () => [], accounts: () => [work], trash: async () => {}, openFile() {}, reveal: (p) => shown.push(p), openUrl: (u) => opened.push(u), openChat() {} };
  const section = createSkillsSection({ host, onChange() {} });
  let d;
  const dash = { load: async () => (d = await section.load(work, { force: true })) };
  const send = (m) => section.onMessage(m, work, dash);
  await dash.load();
  const key = (n) => d.skills.find((s) => s.name === n).key;
  assert.deepStrictEqual(d.skills.filter((s) => s.canUpload).map((s) => s.name).sort(), ['bare', 'long', 'notes']);
  const down = () => fs.readdirSync(path.join(home, 'Downloads')).sort();
  await send({ type: 'skills:upload', key: key('notes') });
  assert(d.uploading && !d.uploading.zip && !opened.length && !down().length, 'never without the question');
  assert.deepStrictEqual([d.uploading.name, d.uploading.files, d.uploading.private], ['notes', 4, ['.env']]);
  const asked = d;
  await send({ type: 'skills:upload-show' });
  assert(!shown.length);
  await send({ type: 'skills:upload', key: key('notes'), path: '/etc' });
  assert.deepStrictEqual([d.uploading.zip, d.uploading.folder, down(), opened.splice(0)], ['notes.zip', path.join('~', 'Downloads'), ['notes.zip'], [UPLOADS_URL]]);
  assert(!JSON.stringify({ ...d.uploading, key: '' }).includes(home), 'no full paths go to the view (keys are only ids)');
  const ready = d;
  await send({ type: 'skills:upload-show' });
  assert.deepStrictEqual(shown.splice(0), [path.join(home, 'Downloads', 'notes.zip')]);
  const file = path.join(home, 'Downloads', 'notes.zip');
  const got = unzip(fs.readFileSync(file));
  assert.deepStrictEqual(Object.keys(got).sort(), ['notes/.env', 'notes/.env.example', 'notes/SKILL.md', 'notes/scripts/run.sh']);
  assert.strictEqual(got['notes/SKILL.md'].text, good);
  if (process.platform !== 'win32') assert.strictEqual(got['notes/scripts/run.sh'].mode, 0o755);
  // Another program agrees, where there is one (it also checks each file's CRC).
  const t = spawnSync('unzip', ['-t', file], { encoding: 'utf8' });
  if (!t.error) assert.strictEqual(t.status, 0, t.stdout + t.stderr);
  // Again: never over the first one.
  const first = fs.readFileSync(file);
  await send({ type: 'skills:upload', key: key('notes') });
  assert.strictEqual(d.uploading.zip, 'notes-2.zip');
  assert(first.equals(fs.readFileSync(file)));
  opened.length = 0;
  await send({ type: 'skills:upload-ask' });
  assert(!d.uploading, 'Done closes it');
  // What claude.ai would refuse, and skills that can't be uploaded.
  await send({ type: 'skills:upload-ask', key: key('long') });
  assert.deepStrictEqual(d.uploading.problems.map((p) => p.label), ['Name too long', 'Description too long']);
  const refused = d;
  await send({ type: 'skills:upload', key: key('long') });
  assert(!d.uploading.zip && !opened.length);
  for (const k of [key('there'), '../x', undefined]) {
    await send({ type: 'skills:upload-ask', key: k });
    assert(!d.uploading);
  }
  await send({ type: 'skills:remove-ask', key: key('notes') });
  await send({ type: 'skills:upload-ask', key: key('notes') });
  assert(d.uploading && !d.removing, 'one question at a time');
  await send({ type: 'skills:remove-ask', key: key('notes') });
  assert(!d.uploading && d.removing);
  // No Downloads folder: the home folder.
  fs.renameSync(path.join(home, 'Downloads'), path.join(home, 'Other'));
  assert.strictEqual(await makeZip({ dir: at('notes'), folderName: 'notes', home }), path.join(home, 'notes.zip'));
  assert.strictEqual(unzip(zip([{ name: 'é.txt', data: Buffer.alloc(0), mtimeMs: 0 }]))['é.txt'].text, '');
  console.log('PASS the ZIP: the skill folder as its root, never over a file, only the fixed page opens');

  // The view.
  const handlers = {}, posted = [];
  const sandbox = { window: { ICONS: {} }, document: { addEventListener: (n, f) => (handlers[n] = handlers[n] || []).push(f), querySelector: () => null, querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
  const view = sandbox.window.DashboardSections.skills;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]);
  const draw = (data) => view.render({ data, account: { id: 'work', label: 'Wo<rk' }, error: '', post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: () => '' });
  const click = (dataset) => handlers.click.forEach((f) => f({ target: { dataset, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) } }));
  draw(asked);
  click({ act: 'skills-pick', id: key('notes') });
  let html = draw({ ...asked, uploading: undefined });
  assert(html.includes('Not there yet') && html.includes('data-act="skills-upload-ask"'));
  assert(draw({ ...asked, uploading: undefined, signedOut: { syncedAt: 0 } }).includes('Not there at the last sync'));
  html = draw(asked);
  assert(html.includes('Upload /notes to claude.ai?') && html.includes('Sign in there as <b>Wo&lt;rk</b>') && html.includes('hold a password or key: .env.') && html.includes('All 4 files go') && /<dialog class="sk-dialog sk-confirm"/.test(html));
  html = draw(ready);
  assert(html.includes('notes.zip is ready') && html.includes('data-act="skills-upload-show"') && html.includes('>Done<'));
  assert(draw({ ...asked, uploading: { ...asked.uploading, failed: true } }).includes("The ZIP couldn&#39;t be made"));
  click({ act: 'skills-pick', id: key('long') });
  html = draw(refused);
  assert(html.includes('Fix this before you upload') && html.includes('up to 1,024 characters. This one has 1,310.') && !html.includes('data-act="skills-upload"'));
  posted.length = 0;
  click({ act: 'skills-upload-ask', id: 'k' });
  click({ act: 'skills-upload', id: 'k' });
  click({ act: 'skills-upload-show' });
  click({ act: 'skills-upload-cancel' });
  assert.deepStrictEqual(posted, [{ type: 'skills:upload-ask', key: 'k' }, { type: 'skills:upload', key: 'k' }, { type: 'skills:upload-show' }, { type: 'skills:upload-ask' }]);
  console.log('PASS the view: the steps, the ZIP that is ready, what to fix first');
  section.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
