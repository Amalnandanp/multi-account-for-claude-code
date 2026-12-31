// Refresh in Skills (src/skill-sync.js, the Skills section and its view): one short `claude` run that downloads an account's
// claude.ai skills. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..');
const { createSkillsSection } = require(path.join(ROOT, 'src', 'skills-section.js'));
const { ARGS, SETTINGS, ENV, lastSync } = require(path.join(ROOT, 'src', 'skill-sync.js'));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')));
const home = path.join(tmp, 'home');
const U1 = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', U2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', ORG = '11111111-1111-1111-1111-111111111111';
const work = { id: 'work', label: 'Work', configDir: path.join(home, '.claude-work'), accountUuid: U1, active: true };
const write = (f, t) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t);
};
const bucket = (kind, u = U1) => path.join(work.configDir, kind, 'synced', `${ORG}_${u}`);
const stamp = (kind, ms, u) => {
  const f = path.join(bucket(kind, u), '.last-complete-round');
  write(f, '');
  fs.utimesSync(f, ms / 1000, ms / 1000);
};
const upload = (n) => {
  write(path.join(bucket('plugins'), n, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: n }));
  write(path.join(bucket('plugins'), n, 'skills', n, 'SKILL.md'), '---\ndescription: up\n---\nbody\n');
  write(path.join(bucket('plugins'), `${n}.meta.json`), '{"marketplace_kind":"account_uploads"}');
};
const OLD = 1766000000000;

(async () => {
  const where = { configDir: work.configDir, accountUuid: U1, home };
  assert.strictEqual(await lastSync(where), 0, 'never');
  stamp('skills', OLD + 5000);
  stamp('skills', OLD + 900000, U2);
  assert.strictEqual(await lastSync(where), OLD + 5000, "another account's sync in the same folder doesn't count");
  stamp('plugins', OLD);
  assert.strictEqual(await lastSync(where), OLD, 'plugins count first');
  assert.strictEqual(await lastSync({ configDir: '~/.claude-work', accountUuid: U1, home }), OLD);
  assert(!ARGS.includes('--safe-mode') && ARGS.includes('--strict-mcp-config') && ARGS[ARGS.indexOf('--setting-sources') + 1] === 'user' && SETTINGS.disableAllHooks === true, 'no hooks, no MCP servers, no project settings');

  upload('old');
  let signedIn = true;
  let act = () => ({ code: 0 });
  const runs = [], loads = [];
  const host = { home, managedDir: null, workspaceFolders: () => [], accounts: () => [work], openFile() {}, reveal() {}, openUrl() {}, openChat() {}, context: { run: async () => null, signedIn: () => signedIn }, syncRun: async (acc, args, opts) => (runs.push([acc.id, args, opts]), act()) };
  const section = createSkillsSection({ host, onChange() {} });
  let d;
  const dash = { load: async (id, force) => ((d = await section.load(work, { force: !!force })), loads.push(d.refreshing || ''), d) };
  const sync = () => section.refresh(work, dash);
  await dash.load();
  const before = d;
  assert.deepStrictEqual(d.sync, { at: OLD, busy: false, tried: false });

  loads.length = 0;
  act = () => {
    upload('fresh');
    fs.rmSync(path.join(bucket('plugins'), 'old'), { recursive: true });
    fs.rmSync(path.join(bucket('plugins'), 'old.meta.json'));
    for (const k of ['skills', 'plugins']) stamp(k, OLD + 1e9);
    return { code: 0 };
  };
  write(path.join(work.configDir, 'skills', 'local', 'SKILL.md'), '---\ndescription: here\n---\nbody\n');
  let early = null;
  const sync1 = act;
  act = () => ((early = d.skills.some((s) => s.name === 'local')), sync1());
  await Promise.all([sync(), sync()]);
  assert.strictEqual(early, true, 'skills on this computer show before the download');
  assert.strictEqual(runs.length, 1, 'one at a time');
  assert(runs[0][0] === 'work' && runs[0][1] === ARGS && runs[0][2].env === ENV && runs[0][2].settings === SETTINGS);
  assert(loads[0] === 'Syncing claude.ai…' && loads[loads.length - 1] === '', 'shows that it is syncing');
  assert.strictEqual(d.note.text, 'Synced with claude.ai. New: /fresh. Removed: /old.');
  assert(d.sync.at === OLD + 1e9 && d.skills.some((s) => s.name === 'fresh:fresh'));
  act = () => (stamp('skills', OLD + 2e9), stamp('plugins', OLD + 2e9), { code: 0 });
  await sync();
  assert.strictEqual(d.note, undefined, 'nothing new: no note');
  for (const [r, text] of [[undefined, "wasn't found"], [{ code: 1 }, "you're online"], [{ code: 0 }, 'syncClaudeAiSkills']]) {
    act = () => r;
    await sync();
    assert(d.note.tone === 'error' && d.note.text.startsWith('Skills on this computer are up to date. ') && d.note.text.includes(text) && !d.refreshing, text);
  }
  act = () => {
    throw new Error('x');
  };
  await sync();
  assert(d.note.tone === 'error' && !d.refreshing);
  // Ended before the sync was complete (no marker): once more.
  let n = 0;
  act = () => {
    if (n++) stamp('plugins', OLD + 3e9);
    else fs.rmSync(path.join(bucket('plugins'), '.last-complete-round'));
    return { code: 0 };
  };
  await sync();
  assert(n === 2 && d.note.tone === 'ok' && d.note.text === 'Synced with claude.ai.' && d.sync.at === OLD + 3e9, 'replaces the last failure');
  // Claude Code skipped Anthropic's own skills: still synced.
  act = () => (stamp('plugins', OLD + 4e9), { code: 0 });
  await sync();
  assert(d.note === undefined && d.sync.at === OLD + 4e9);
  // Turned off in settings: only this computer is read. Never synced: no note, the line above the list says so.
  const settings = path.join(work.configDir, 'settings.json');
  runs.length = 0;
  write(settings, '{"syncClaudeAiSkills":false}');
  await sync();
  assert(!runs.length && d.sync === null && d.note === undefined && !d.refreshing, 'turned off: no download, no note');
  fs.rmSync(settings);
  fs.renameSync(path.join(work.configDir, 'plugins'), path.join(tmp, 'plugins'));
  fs.renameSync(path.join(work.configDir, 'skills', 'synced'), path.join(tmp, 'synced'));
  act = () => ({ code: 0 });
  await sync();
  assert(runs.length === 2 && d.sync.at === 0 && d.note === undefined, 'never synced: no note');
  signedIn = false;
  runs.length = 0;
  await sync();
  await dash.load();
  assert(!runs.length && d.sync === null, 'not for a signed-out account');
  console.log('PASS Refresh syncs once, says what changed, and says why when it fails');

  const handlers = {}, posted = [];
  const sandbox = { window: { ICONS: {} }, document: { addEventListener: (n, f) => (handlers[n] = handlers[n] || []).push(f), querySelector: () => null, querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), sandbox);
  const draw = (data) => sandbox.window.DashboardSections.skills.render({ data, account: { id: 'work', label: 'Work' }, error: '', post: (m) => posted.push(m.type), esc: (v) => String(v == null ? '' : v), icon: () => '' });
  assert(/claude\.ai synced Dec \d+, 2025, \d+:\d\d [ap]m /.test(`${draw(before)} `.replace(/<\/span>/g, ' ')) && !/Sync now|skills-sync/.test(draw(before)));
  assert(draw({ ...before, sync: { at: Date.now() } }).includes('claude.ai synced today, '));
  assert(draw({ ...before, sync: { at: 0, tried: true } }).includes('claude.ai not synced yet'));
  const { refreshTip } = sandbox.window.DashboardSections.skills;
  assert(refreshTip(before).includes("downloads this account's claude.ai skills") && refreshTip(d) === '', 'the button says what it does');
  console.log('PASS the list shows the last sync, with one Refresh button');
  section.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
