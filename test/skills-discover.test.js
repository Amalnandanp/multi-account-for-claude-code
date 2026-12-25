// Discover skills (src/discover.js, src/plugins.js, src/skill-store.js, media/skills-discover.js): the two searches,
// reading and installing a skill, plugins through Claude Code, and the view. No test uses the network or a real
// `claude`: both are fakes. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const { EventEmitter } = require('events');
const ROOT = path.join(__dirname, '..');
const store = require(path.join(ROOT, 'src', 'skill-store.js'));
const plugins = require(path.join(ROOT, 'src', 'plugins.js'));
const { WEB_KEY, PLUGINS_KEY, byClaude } = require(path.join(ROOT, 'src', 'discover.js'));
const { createSkillsSection } = require(path.join(ROOT, 'src', 'skills-section.js'));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'discover-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const posix = process.platform !== 'win32';
const SHA = 'a'.repeat(40);

/** A fake skills.sh and GitHub. repos: { 'owner/name': { stars, files: { path: text | { text, mode, type } } } } */
function fakeWeb(repos, found) {
  const web = { calls: [], down: new Set(), tamper: '' };
  const answer = (status, body) => ({ status, headers: {}, body: Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
  web.fetch = async (url) => {
    web.calls.push(url);
    const u = new URL(url);
    if (web.down.has(u.hostname)) throw new store.StoreError('offline');
    if (u.hostname === 'skills.sh') return answer(200, { skills: found });
    if (u.pathname === '/search/repositories') {
      const want = u.searchParams.get('q').split(' ').map((x) => x.replace('repo:', ''));
      return answer(200, { items: Object.entries(repos).filter(([k]) => want.includes(k.toLowerCase())).map(([k, r]) => ({ full_name: k, stargazers_count: r.stars, owner: { id: 77 } })) });
    }
    if (u.hostname === 'raw.githubusercontent.com') {
      const [, owner, name, , ...rest] = u.pathname.split('/');
      const p = decodeURIComponent(rest.join('/'));
      const f = (repos[`${owner}/${name}`] || { files: {} }).files[p];
      return f === undefined ? answer(404, '') : answer(200, Buffer.from((f.text || f) + (web.tamper === p ? 'x' : '')));
    }
    const m = /^\/repos\/([^/]+\/[^/]+)\/(git\/trees|commits)/.exec(u.pathname);
    const r = m && repos[m[1]];
    if (!r) return answer(404, {});
    if (m[2] === 'commits') return answer(200, [{ sha: SHA, commit: { committer: { date: '2026-11-14T10:00:00Z' } } }]);
    return answer(200, { tree: Object.entries(r.files).map(([p, f]) => ({ path: p, type: f.type || 'blob', mode: f.mode || '100644', size: Buffer.byteLength(f.text || f), sha: store.blobSha(Buffer.from(f.text || f)) })) });
  };
  return web;
}

const MD = '---\nname: changelog-writer\ndescription: Writes a changelog\nmetadata:\n  category: writing\n---\n# Steps\n<script>alert(1)</script>\n';
const repos = {
  'acme/skills': {
    stars: 1820,
    files: {
      'README.md': 'x',
      'skills/changelog-writer/SKILL.md': MD,
      'skills/changelog-writer/scripts/collect.sh': { text: '#!/bin/sh\necho hi\n', mode: '100755' },
      'skills/changelog-writer/link': { text: '/etc/passwd', mode: '120000' },
      'other/folder/SKILL.md': '---\nname: renamed-skill\ndescription: d\n---\nbody\n',
      'bad/evil/SKILL.md': '---\nname: evil\ndescription: d\n---\nbody\n',
      'bad/evil/a\\..\\b.md': 'x',
    },
  },
  'acme/release-tools': { stars: 50, files: { 'skills/notes/SKILL.md': MD, 'agents/a.md': 'x', 'hooks/hooks.json': '{}' } },
};
const found = [
  { skillId: 'changelog-writer', source: 'acme/skills', installs: 41315 },
  { skillId: 'renamed-skill', source: 'acme/skills', installs: 5 },
  { skillId: 'evil', source: 'acme/skills', installs: 4 },
  { skillId: 'gone-changelog', source: 'gone/repo', installs: 3 },
  { skillId: 'site-skill', source: 'example.com', installs: 2 },
  { skillId: '../../x', source: 'acme/skills', installs: 1 },
];
const available = [
  { pluginId: 'release-tools@official', name: 'release-tools', description: 'Changelog and release notes', marketplaceName: 'official', source: { source: 'url', url: 'https://github.com/acme/release-tools.git' }, installCount: 12 },
  { pluginId: 'git-helper@official', name: 'git-helper', description: 'Commits and changelog', marketplaceName: 'official', source: './x' },
  { pluginId: '--bad@official', name: 'changelog bad', description: 'changelog' },
];

(async () => {
  // ---------- the network code ----------
  {
    for (const bad of ['http://skills.sh/x', 'https://evil.example/x', 'https://github.com.evil.example/', 'https://user@skills.sh/x', 'https://skills.sh:444/x']) {
      await assert.rejects(store.get(bad, { request: () => assert.fail('must not connect') }), { reason: 'refused' });
    }
    const seen = [];
    const fakeRequest = (answers) => (u, opts, cb) => {
      seen.push([u.href, opts.headers]);
      const a = answers.shift();
      const res = Object.assign(new EventEmitter(), { statusCode: a.status, headers: a.headers || {}, resume() {} });
      setImmediate(() => { cb(res); if (a.body) res.emit('data', Buffer.from(a.body)); res.emit('end'); });
      return Object.assign(new EventEmitter(), { end() {}, destroy() {} });
    };
    const r = await store.get('https://skills.sh/a', { request: fakeRequest([{ status: 308, headers: { location: 'https://www.skills.sh/a' } }, { status: 200, body: 'ok' }]) });
    assert.strictEqual(r.body.toString(), 'ok');
    assert(!seen.some(([, h]) => 'Cookie' in h || 'Authorization' in h), 'no sign-in is sent');
    await assert.rejects(store.get('https://skills.sh/a', { request: fakeRequest([{ status: 302, headers: { location: 'https://evil.example/' } }]) }), { reason: 'refused' }, 'a redirect to another site is not followed');
    await assert.rejects(store.get('https://skills.sh/a', { max: 3, request: fakeRequest([{ status: 200, body: 'too long' }]) }), { reason: 'too-big' });
    for (const ok of ['SKILL.md', 'a/b c.txt']) assert(store.safeRel(ok));
    for (const bad of ['../x', '/x', 'a//b', '.git/config', 'a\\b', 'c:x', 'nul.txt', 'a/', 'x.', 'a\u0000b']) assert(!store.safeRel(bad), bad);
    console.log('PASS network: known hosts only, no sign-in sent, redirects and size limited, unsafe file names refused');
  }

  // ---------- plugins through Claude Code ----------
  {
    const place = (source, marketplaceName = 'm') => plugins.placeOf({ source, marketplaceName });
    assert.deepStrictEqual(place({ url: 'https://github.com/a/b.git', path: 'p/q', sha: SHA }), { repo: 'a/b', dir: 'p/q', sha: SHA });
    assert.strictEqual(place({ url: 'https://gitlab.com/a/b' }), null);
    assert.strictEqual(place({ url: 'https://github.com/a/b', path: '../x' }).dir, '');
    const list = [['big', 'changelog', 9], ['changelog', '', 1], ['my-changelog', '', 5], ['none', 'x', 99]].map(([name, description, installs]) => ({ name, description, installs }));
    assert.deepStrictEqual(plugins.searchPlugins(list, 'Changelog').rows.map((p) => p.name), ['changelog', 'my-changelog', 'big'], 'the name first, then installs');
    assert.deepStrictEqual([plugins.searchPlugins(list, 'changelog', 1).rows.length, plugins.searchPlugins(list, 'changelog', 1).total], [1, 3]);
    const calls = [];
    const p = plugins.createPlugins({ run: async (acc, args, o) => (calls.push([args, o]), { code: 1, stdout: 'noise\n{"outcome":"failed","message":"No  such\\nplugin"}\n' }) });
    for (const [a, id, o] of [['install', '--scope@x'], ['install', 'a b@x'], ['remove', 'a@b'], ['install', 'a@b', { scope: 'managed' }]]) assert.strictEqual((await p.act({ id: 'w' }, a, id, o)).reason, 'refused');
    assert.strictEqual((await p.act({ id: 'w' }, 'install', 'a@b', { scope: 'project' })).reason, 'no-project');
    assert.strictEqual(calls.length, 0, 'nothing was run');
    assert.deepStrictEqual(await p.act({ id: 'w' }, 'uninstall', 'a@b'), { ok: false, reason: 'failed', message: 'No such plugin' });
    assert.deepStrictEqual(calls[0][0], ['plugin', 'uninstall', 'a@b', '--scope', 'user', '--keep-data', '--json']);
    assert.deepStrictEqual(
      [{ repo: 'anthropics/skills' }, { repo: 'anthropics/claude-plugins-official', dir: 'plugins/a' }, { repo: 'anthropics/claude-plugins-official', dir: 'external_plugins/b' }, { repo: 'anthropics-x/skills' }, { repo: '' }, null].map(byClaude),
      [true, true, false, false, false, false],
      "the Claude icon is for Anthropic's own, not a partner's plugin in its marketplace"
    );
    console.log('PASS plugins: checked ids and scopes, search order, Claude Code answers');
  }

  // ---------- the tab, host side ----------
  const work = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work') };
  const side = { id: 's', label: 'Side', configDir: path.join(home, '.claude-side') };
  const project = path.join(tmp, 'shop-app');
  fs.mkdirSync(path.join(project, '.git'), { recursive: true });
  for (const a of [work, side]) write(path.join(a.configDir, 'settings.json'), '{}');
  write(path.join(work.configDir, 'plugins', 'marketplaces', 'official', '.claude-plugin', 'marketplace.json'), JSON.stringify({ plugins: [{ name: 'release-tools', category: 'development' }, { name: 'git-helper', category: '<b>' }] }));
  // An installed plugin that is on, one that is off, and one the company added.
  const plug = (id, more = {}) => {
    const dir = path.join(work.configDir, 'plugins', 'cache', id);
    write(path.join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: id }));
    write(path.join(dir, 'skills', 'one', 'SKILL.md'), '---\ndescription: One\n---\nx\n');
    write(path.join(dir, 'skills', 'two', 'SKILL.md'), '---\ndescription: Two\n---\nx\n');
    write(path.join(dir, 'agents', 'helper.md'), 'x');
    return [{ scope: 'user', installPath: dir, ...more }];
  };
  write(path.join(work.configDir, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'design@m': plug('design'), 'tests@m': plug('tests'), 'corp@m': plug('corp') } }));
  write(path.join(work.configDir, 'settings.json'), JSON.stringify({ enabledPlugins: { 'design@m': true, 'tests@m': false } }));
  const managed = path.join(tmp, 'managed');
  write(path.join(managed, 'managed-settings.json'), JSON.stringify({ enabledPlugins: { 'corp@m': true } }));

  const web = fakeWeb(repos, found);
  const runs = [];
  let trusted = true;
  let failList = false;
  const run = async (acc, args, o = {}) => {
    runs.push([acc.id, args.join(' '), o.cwd || '']);
    if (args[1] === 'list') return failList ? undefined : { code: 0, stdout: JSON.stringify({ installed: [{ id: 'git-helper@official', enabled: false, scope: 'user' }, { id: 'x@builtin', enabled: true }], available }) };
    return { code: 0, stdout: '{"outcome":"ok"}\n' };
  };
  const state = new Map();
  const opened = [];
  const host = {
    home,
    managedDir: managed,
    workspaceFolders: () => [project],
    accounts: () => [work, side],
    run,
    trusted: () => trusted,
    state: { get: (k) => state.get(k), update: async (k, v) => void state.set(k, v) },
    openGitHub: (u) => opened.push(u),
    openChat: (t) => opened.push(t),
    openFile() {}, reveal() {}, openUrl() {},
  };
  const patches = [];
  let drawn = 0;
  const section = createSkillsSection({ host, onChange: () => drawn++, onPatch: (m) => patches.push(m), discoverParts: { store: store.createStore({ fetch: web.fetch }) } });
  let last = null;
  const dash = { load: async () => (last = await section.load(work, { force: true })) };
  const send = async (m) => {
    await section.onMessage(m, work, dash);
    return (await dash.load()).discover;
  };
  const skillId = 'skill:acme/skills/changelog-writer';

  await dash.load();
  assert(!last.discover && last.canPlugins, 'nothing is read before the tab opens');
  let d = await send({ type: 'skills:tab', tab: 'discover' });
  assert.deepStrictEqual([d.q, d.sources, d.plugins, d.skills], ['', { plugins: true, web: true }, null, null], 'both sources are ticked from the start');
  assert(runs.length === 0 && web.calls.length === 0, 'opening the tab searches nothing and sends nothing');
  d = await send({ type: 'discover:source', source: 'web', on: false });
  assert(!d.sources.web && state.get(WEB_KEY) === false && web.calls.length === 0, 'unticked, and remembered');

  d = await send({ type: 'discover:search', q: '  changelog ' });
  assert.deepStrictEqual(d.plugins.rows.map((r) => [r.name, r.by, r.state, r.tag, r.owner]), [['release-tools', 'acme', '', 'Development', 0], ['git-helper', 'official', 'off', '', 0]], 'the tag is the one the marketplace gives; no picture without the tick');
  assert.strictEqual(d.skills, null);
  await send({ type: 'discover:pick', id: 'plugin:release-tools@official' });
  assert.strictEqual(web.calls.length, 0, 'nothing goes to the internet while the box is not ticked');

  d = await send({ type: 'discover:source', source: 'plugins', on: false });
  assert(d.sources.plugins && !state.has(PLUGINS_KEY), 'the only ticked source stays ticked');
  d = await send({ type: 'discover:source', source: 'web', on: true });
  assert.strictEqual(state.get(WEB_KEY), true, 'the tick is remembered');
  assert.deepStrictEqual(d.skills.rows.map((r) => [r.name, r.stars, r.state]), [['changelog-writer', 1820, ''], ['renamed-skill', 1820, ''], ['evil', 1820, ''], ['gone-changelog', null, '']], 'a name that is not a plain folder name, or a skill that is not on GitHub, is dropped');
  assert(d.skills.rows.every((r) => r.pending) && d.skills.total === 4 && d.plugins.rows[0].owner === 77);
  assert(!web.calls.some((u) => u.includes('raw.githubusercontent.com')), 'descriptions wait until a row is on screen');
  assert(web.calls.every((u) => !/Work|Side|shop-app|home/.test(u)), 'only the search words and repository names are sent');
  d = await send({ type: 'discover:pick', id: 'plugin:release-tools@official' });
  assert.deepStrictEqual({ ...d.picked.holds, updated: 0 }, { updated: 0, skills: 1, agents: 1, hooks: true, connectors: false });

  // One source failing never hides the other.
  web.down.add('skills.sh');
  web.calls.length = 0;
  d = await send({ type: 'discover:search', q: 'changelog' });
  assert.deepStrictEqual([d.plugins.state, d.plugins.rows.length, d.skills.state], ['ok', 2, 'error']);
  assert.strictEqual(web.calls.filter((u) => u.startsWith('https://skills.sh/')).length, 2, 'skills.sh is tried twice before it counts as failed');
  // Try again loads only the list that failed.
  web.down.clear();
  runs.length = web.calls.length = 0;
  d = await send({ type: 'discover:again', source: 'plugins' });
  assert.deepStrictEqual([runs.length, web.calls.length, d.skills.state], [0, 0, 'error'], 'a list that did not fail is left alone');
  await send({ type: 'discover:pick', id: 'plugin:git-helper@official' });
  d = await send({ type: 'discover:again', source: 'web' });
  assert.deepStrictEqual([d.plugins.state, d.skills.state, d.skills.rows.length, runs.length, d.picked.name], ['ok', 'ok', 4, 0, 'git-helper'], 'the plugins are not read again and the open details stay');
  failList = true;
  // Another account starts without a saved plugin list.
  await section.onMessage({ type: 'discover:search', q: 'changelog' }, side, dash);
  let other = (await section.load(side)).discover;
  assert.deepStrictEqual([other.plugins.state, other.skills.state, other.skills.rows.length], ['error', 'ok', 4]);
  failList = false;
  web.calls.length = 0;
  await section.onMessage({ type: 'discover:again', source: 'plugins' }, side, dash);
  other = (await section.load(side)).discover;
  assert.deepStrictEqual([other.plugins.state, other.skills.rows.length, web.calls.filter((u) => u.includes('skills.sh')).length], ['ok', 4, 0], 'skills.sh is not asked again');
  d = await send({ type: 'discover:search', q: 'changelog' });
  console.log('PASS search: nothing sent before Search or without the tick, both lists, one failing keeps the other');

  // Descriptions of the rows on screen, and skills that can't be installed.
  web.calls.length = 0;
  patches.length = drawn = 0;
  d = await send({ type: 'discover:see', ids: [skillId, 'nope', 5] });
  assert.deepStrictEqual([drawn, patches], [0, [{ type: 'discover:rows', gone: [], rows: [{ id: skillId, description: 'Writes a changelog', tag: 'Writing', pending: false, stars: 1820, owner: 77 }] }]], 'only the row changes; the page is not drawn again');
  assert.deepStrictEqual(d.skills.rows.map((r) => [r.name, r.description, r.tag, r.pending]).slice(0, 2), [['changelog-writer', 'Writes a changelog', 'Writing', false], ['renamed-skill', '', '', true]]);
  assert.strictEqual(web.calls.length, 1, 'only the row on screen, from its usual folder');
  d = await send({ type: 'discover:see', ids: d.skills.rows.map((r) => r.id) });
  assert.deepStrictEqual(d.skills.rows.map((r) => [r.name, r.description]), [['changelog-writer', 'Writes a changelog'], ['renamed-skill', 'd']], "skills that are gone or can't be saved safely leave the list");
  assert.strictEqual(d.skills.total, 2);
  assert(drawn === 0 && patches.flatMap((p) => p.gone).length === 2);
  assert(web.calls.filter((u) => u.includes('/git/trees/')).length <= 2, 'one file list for each repository');
  web.calls.length = 0;
  await send({ type: 'discover:see', ids: [skillId] });
  assert.strictEqual(web.calls.length, 0, 'read once');
  {
    // Not found in the usual folders and no file list left: unknown, so it stays. A lost connection hides nothing.
    const w3 = fakeWeb(repos, found);
    const st = store.createStore({ fetch: w3.fetch });
    assert.strictEqual(await st.about({ id: 'a', repo: 'gone/repo', name: 'x' }), null);
    {
      // GitHub's last requests of the hour are kept for reading and installing.
      const low = fakeWeb(repos, found);
      const few = store.createStore({ fetch: async (u) => ({ ...(await low.fetch(u)), headers: { 'x-ratelimit-remaining': '10' } }) });
      await few.skill({ id: 'k', repo: 'acme/skills', name: 'changelog-writer' });
      assert.strictEqual(await few.about({ id: 'r', repo: 'acme/skills', name: 'renamed-skill' }, () => true), null);
    }
    w3.down.add('raw.githubusercontent.com');
    await assert.rejects(st.about({ id: 'b', repo: 'acme/skills', name: 'changelog-writer' }), { reason: 'offline' });
    w3.down.clear();
    assert.strictEqual((await st.about({ id: 'b', repo: 'acme/skills', name: 'changelog-writer' })).tag, 'Writing');
  }
  assert.deepStrictEqual(['ui-design', ' testing ', '<b>', '', 5, ['a'], 'x'.repeat(40)].map(store.tagOf), ['Ui design', 'Testing', '', '', '', '', '']);
  d = await send({ type: 'discover:source', source: 'plugins', on: false });
  assert.deepStrictEqual([d.sources, d.plugins, d.skills.state], [{ plugins: false, web: true }, null, 'ok']);
  d = await send({ type: 'discover:source', source: 'web', on: false });
  assert(d.sources.web, 'the only ticked source stays ticked');
  d = await send({ type: 'discover:source', source: 'plugins', on: true });
  d = await send({ type: 'discover:see', ids: d.skills.rows.map((r) => r.id).filter((id) => !/evil|gone/.test(id)) });
  console.log('PASS list: descriptions and tags of rows on screen, uninstallable skills left out, one source always ticked');

  // Reading one.
  d = await send({ type: 'discover:pick', id: skillId });
  assert.deepStrictEqual([d.picked.skill.files, d.picked.skill.scripts, d.picked.skill.skipped, d.picked.skill.updated], [2, ['scripts/collect.sh'], 1, Date.parse('2026-11-14T10:00:00Z')]);
  assert(!JSON.stringify(d).includes(tmp), 'no paths reach the view');
  d = await send({ type: 'discover:pick', id: 'skill:gone/repo/gone-changelog' });
  assert(d.picked.error.gone && !d.picked.error.again && !d.skills.rows.some((r) => r.name === 'gone-changelog'), 'the details say why, and it leaves the list');
  d = await send({ type: 'discover:pick', id: 'skill:acme/skills/evil' });
  assert(/can't be saved safely/.test(d.picked.error.text));
  d = await send({ type: 'discover:pick', id: 'skill:acme/skills/renamed-skill' });
  assert.strictEqual(d.picked.skill.files, 1, 'found by the name in its header');
  await send({ type: 'discover:pick', id: skillId });
  await send({ type: 'discover:github', id: skillId });
  assert.strictEqual(opened.pop(), `https://github.com/acme/skills/tree/${SHA}/skills/changelog-writer`);
  await send({ type: 'discover:review', id: skillId });
  const reviewed = /(\S*account-hub-review-\S*SKILL\.md)/.exec(opened[opened.length - 1].replace(/[`"]/g, ' '))[1];
  assert(fs.existsSync(reviewed) && /don't change any file or offer to/.test(opened.pop()), 'Review reads a private copy and only reports');
  fs.rmSync(path.dirname(path.dirname(reviewed)), { recursive: true, force: true });

  // Installing.
  const skillsOf = (a) => path.join(a.configDir, 'skills');
  for (const m of [{ id: 'nope', place: 'account' }, { id: skillId, place: '/etc' }, { id: skillId }, { id: skillId, place: '__proto__' }]) await send({ type: 'discover:install', ...m });
  assert(!fs.existsSync(skillsOf(work)), 'an unknown result or place does nothing');
  d = await send({ type: 'discover:install', id: skillId, place: 'account' });
  const put = path.join(skillsOf(work), 'changelog-writer');
  assert.deepStrictEqual(fs.readdirSync(put).sort(), ['SKILL.md', 'scripts'], 'links are left out');
  assert.strictEqual(fs.readFileSync(path.join(put, 'SKILL.md'), 'utf8'), MD);
  if (posix) assert(fs.statSync(path.join(put, 'scripts', 'collect.sh')).mode & 0o100);
  assert(d.note.tone === 'ok' && last.skills.some((s) => s.key === d.note.key && s.name === 'changelog-writer'), 'the note links to the new skill');
  assert.strictEqual(d.skills.rows[0].state, 'installed');
  assert.deepStrictEqual(fs.readdirSync(path.join(skillsOf(work), '.account-hub')), [], 'nothing left behind');
  write(path.join(put, 'SKILL.md'), 'mine');
  d = await send({ type: 'discover:install', id: skillId, place: 'account' });
  assert(d.note.tone === 'error' && fs.readFileSync(path.join(put, 'SKILL.md'), 'utf8') === 'mine', 'a skill that is there is never replaced');
  await send({ type: 'discover:install', id: skillId, place: 'project' });
  assert(fs.existsSync(path.join(project, '.claude', 'skills', 'changelog-writer', 'SKILL.md')));
  if (posix) {
    d = await send({ type: 'discover:install', id: 'skill:acme/skills/renamed-skill', place: 'local' });
    for (const a of [work, side]) assert(fs.lstatSync(path.join(skillsOf(a), 'renamed-skill')).isSymbolicLink());
    assert(/for 2 accounts/.test(d.note.text), d.note.text);
    // A project whose skills folder is a link to somewhere else gets nothing.
    const out = path.join(tmp, 'outside');
    const trap = path.join(tmp, 'trap');
    fs.mkdirSync(out);
    fs.mkdirSync(path.join(trap, '.claude'), { recursive: true });
    fs.symlinkSync(out, path.join(trap, '.claude', 'skills'));
    const files = [{ rel: 'SKILL.md', data: Buffer.from('x') }];
    await assert.rejects(store.installSkill({ name: 'a', files, skillsDir: path.join(trap, '.claude', 'skills'), base: trap }), { reason: 'no-folder' });
    assert.deepStrictEqual(fs.readdirSync(out), []);
    await assert.rejects(store.installSkill({ name: 'a', files: [{ rel: '../b', data: Buffer.from('x') }], skillsDir: skillsOf(side), base: side.configDir }));
    assert(!fs.existsSync(path.join(skillsOf(side), 'a')) && !fs.existsSync(path.join(skillsOf(side), 'b')));
  }
  for (const name of ['..', 'synced', 'con', 'a/b', '.account-hub']) await assert.rejects(store.installSkill({ name, files: [], skillsDir: skillsOf(side), base: side.configDir }), { reason: 'bad-name' }, name);
  {
    // A file that isn't the one GitHub listed.
    const w2 = fakeWeb(repos, found);
    w2.tamper = 'skills/changelog-writer/SKILL.md';
    await assert.rejects(store.createStore({ fetch: w2.fetch }).skill({ id: 'x', repo: 'acme/skills', name: 'changelog-writer' }), { reason: 'changed' });
  }
  console.log('PASS skills: read, checked against GitHub, installed in the account, the project or all accounts, never over one that is there');

  // Plugins.
  runs.length = 0;
  await send({ type: 'discover:install', id: 'plugin:release-tools@official', place: 'local' });
  assert(!runs.some((r) => r[1].includes('install')), 'a plugin has no Local');
  await send({ type: 'discover:install', id: 'plugin:release-tools@official', place: 'account' });
  await send({ type: 'discover:install', id: 'plugin:release-tools@official', place: 'project' });
  assert.deepStrictEqual(runs.filter((r) => r[1].includes('install')), [['w', 'plugin install release-tools@official --scope user --json', ''], ['w', 'plugin install release-tools@official --scope project --json', project]]);
  trusted = false;
  runs.length = 0;
  d = await send({ type: 'discover:install', id: 'plugin:release-tools@official', place: 'project' });
  assert(d.note.tone === 'error' && !runs.length, 'not in a project that is not trusted');
  trusted = true;
  await send({ type: 'discover:enable', id: 'plugin:git-helper@official' });
  assert(runs.some((r) => r[1] === 'plugin enable git-helper@official --scope user --json'));

  await send({ type: 'skills:tab', tab: 'list' });
  const of = (n) => last.skills.find((s) => s.name === `${n}:one`);
  assert.deepStrictEqual([of('design').pluginControl, of('design').pluginParts.agents, of('corp').pluginControl], ['yes', 1, 'company']);
  assert.deepStrictEqual(last.pluginsOff, [{ id: 'tests@m', label: 'Tests' }], 'a plugin that is off is named');
  runs.length = 0;
  await section.onMessage({ type: 'skills:plugin', action: 'uninstall', key: of('corp').key }, work, dash);
  await section.onMessage({ type: 'skills:plugin', action: 'uninstall', key: 'nope' }, work, dash);
  await section.onMessage({ type: 'skills:plugin', action: 'enable', id: 'design@m' }, work, dash);
  assert.strictEqual(runs.length, 0, "a company plugin can't be removed here");
  await section.onMessage({ type: 'skills:plugin', action: 'disable', key: of('design').key }, work, dash);
  assert(last.note.tone === 'ok' && /Design plugin was turned off for Work/.test(last.note.text), JSON.stringify(last.note));
  await section.onMessage({ type: 'skills:plugin', action: 'uninstall', key: of('design').key }, work, dash);
  await section.onMessage({ type: 'skills:plugin', action: 'enable', id: 'tests@m' }, work, dash);
  assert.deepStrictEqual(runs.filter((r) => r[1] !== 'plugin list --available --json').map((r) => r[1]), ['plugin disable design@m --scope user --json', 'plugin uninstall design@m --scope user --keep-data --json', 'plugin enable tests@m --scope user --json']);
  console.log('PASS plugins: install, turn off, turn on, uninstall; company plugins and untrusted projects refused');

  // ---------- the view ----------
  {
    const handlers = {};
    const posted = [];
    const sandbox = { window: { ICONS: {} }, document: { addEventListener: (t, f) => (handlers[t] = handlers[t] || []).push(f), querySelector: () => null, querySelectorAll: () => [] }, CSS: { escape: (x) => x }, setTimeout: () => 0, clearTimeout() {} };
    vm.createContext(sandbox);
    for (const f of ['skills.js', 'skills-across.js', 'markdown.js', 'skills-discover.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'media', f), 'utf8'), sandbox);
    const view = sandbox.window.DashboardSections.skills;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const v = (data) => ({ data, account: work, error: '', post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon: (n) => `<i data-icon="${n}"></i>` });
    const click = (dataset) => handlers.click.forEach((f) => f({ target: { dataset, closest: (sel) => (sel === `[data-act^="${dataset.act.split('-')[0]}-"]` || sel === '[data-act]' || sel.startsWith('[data-act^="skills') && dataset.act.startsWith('skills') ? { dataset } : null) } }));
    // Plugin skills in All skills.
    let html = view.render(v(last));
    assert(html.includes('>Discover skills</button>') || html.includes('Discover skills'), 'the tab');
    assert(html.includes('Tests plugin <button') && html.includes('data-do="enable"'), 'Turn on for a plugin that is off');
    click({ act: 'skills-pick', id: of('design').key });
    html = view.render(v(last));
    assert(html.includes('Turn off plugin') && html.includes('Uninstall plugin'));
    click({ act: 'skills-plugin-ask', id: of('design').key });
    html = view.render(v(last));
    assert(html.includes('Uninstall the Design plugin from Work?') && html.includes('Other accounts keep it.') && html.includes('2 skills: one, two') && html.includes('<li>1 agent</li>') && html.includes('Turn off instead'), 'asks first and names everything that goes');
    assert(!posted.some((m) => m.type === 'skills:plugin'));
    click({ act: 'skills-plugin', do: 'uninstall', id: of('design').key });
    assert.deepStrictEqual(posted.pop(), { type: 'skills:plugin', action: 'uninstall', key: of('design').key });
    // The tab itself.
    click({ act: 'skills-tab', id: 'discover' });
    assert.deepStrictEqual(posted.pop(), { type: 'skills:tab', tab: 'discover' });
    d = await send({ type: 'skills:tab', tab: 'discover' });
    d = await send({ type: 'discover:pick', id: skillId });
    html = view.render(v({ ...last, discover: { ...d, picked: { ...d.picked, description: '<script>', skill: { ...d.picked.skill, description: '<script>Writes a changelog' } } } }));
    assert(!html.includes('<script>') && html.includes('&lt;script&gt;'), 'text from the web is escaped');
    for (const t of ['results for “changelog”', 'Claude Code plugins', 'skills.sh', '41,315', '1.8K', '1,820', '14 Nov 2026', 'Has a file Claude can run: scripts/collect.sh', 'Open on GitHub', 'Turn on', 'Writes a changelog', '>Writing<', '>Development<', 'Anyone can publish there, so read a skill', 'data-icon="search"', 'src="https://avatars.githubusercontent.com/u/77?s=40"']) assert(html.includes(t), t);
    assert(html.indexOf('Single skills') < html.indexOf('A plugin can hold several skills</span></th>'), 'skills.sh comes first');
    // A picture that can't load leaves the letter.
    const img = { tagName: 'IMG', dataset: { owner: '77' }, remove() { this.gone = true; }, classList: { add() {} } };
    handlers.error.forEach((f) => f({ target: img }));
    assert(img.gone && !view.render(v(last)).includes('avatars.githubusercontent.com/u/77'));
    const none = { ...last, discover: { ...d, q: 'zzz', plugins: { state: 'ok', total: 0, rows: [] }, skills: null, picked: null, sources: { plugins: true, web: false } } };
    html = view.render(v(none));
    assert(html.includes('No skills found for “zzz”.') && html.includes('Tick skills.sh to look at more skills.') && html.includes('Keep at least one ticked') && !html.includes('avatars.'));
    html = view.render(v({ ...last, discover: { ...d, skills: { state: 'error', total: 0, rows: [] } } }));
    assert(html.includes("Couldn&#39;t reach skills.sh. Check your internet connection and try again. The results below are from Claude Code&#39;s own list.") && html.includes('data-act="discover-again" data-id="web"') && html.includes('release-tools'));
    // With no plugin results to point at, only the connection is mentioned.
    html = view.render(v({ ...last, discover: { ...d, plugins: null, skills: { state: 'error', total: 0, rows: [] }, picked: null } }));
    assert(html.includes('Couldn&#39;t reach skills.sh. Check your internet connection and try again.') && !html.includes('The results below'));
    // Before the first search: quick searches; a click searches for that word.
    html = view.render(v({ ...last, discover: { ...d, q: '', plugins: null, skills: null, picked: null } }));
    const quick = [...html.matchAll(/data-act="discover-quick" data-id="([^"]+)"/g)].map((m) => m[1]);
    assert(quick.length === 10 && quick.includes('UI design') && !view.render(v(last)).includes('discover-quick'), 'ten quick searches, only before a search');
    click({ act: 'discover-quick', id: 'UI design' });
    assert.deepStrictEqual(posted.pop(), { type: 'discover:search', q: 'UI design' });
    const sent = posted.length;
    click({ act: 'discover-quick', id: 'something else' });
    assert.strictEqual(posted.length, sent, 'only the words on the page');
    // An emptied box goes back to the quick searches, and the last word doesn't come back.
    const again = { ...last, discover: { ...d } };
    view.render(v(again));
    handlers.input.forEach((f) => f({ target: { value: '', dataset: { act: 'discover-q' }, closest: () => null } }));
    assert.deepStrictEqual(posted.pop(), { type: 'discover:search', q: '' });
    html = view.render(v(again));
    assert(html.includes('discover-quick') && /data-act="discover-q"[^>]*value=""/.test(html));
    // Leaving the tab after a search that found nothing does the same; results stay.
    const leave = () => { const n = posted.length; sandbox.document.querySelector = () => ({}); handlers.click[handlers.click.findIndex((f) => /data-act="nav"/.test(f))]({ target: { closest: () => ({ dataset: { act: 'nav', id: 'connectors' } }) } }); sandbox.document.querySelector = () => null; return posted.splice(n); };
    const empty = { ...last, discover: { ...d, q: 'zzz', plugins: { state: 'ok', total: 0, rows: [] }, skills: null, picked: null } };
    view.render(v(empty));
    assert.deepStrictEqual(leave(), [{ type: 'discover:search', q: '' }]);
    assert(view.render(v(empty)).includes('discover-quick'));
    view.render(v(last));
    assert.deepStrictEqual(leave(), []);
    // SKILL.md: a closed row; a click opens the formatted file and changes only that row.
    html = view.render(v(last));
    assert(html.includes('Read SKILL.md') && html.includes('aria-expanded="false"') && !html.includes('md-h1') && !html.includes('# Steps'));
    const row = { focus() {}, scrollIntoView(o) { this.block = o.block; } };
    const box = { outerHTML: '', parentElement: { querySelector: () => row } };
    const read = () => handlers.click.forEach((f) => f({ target: { closest: (sel) => (sel === '[data-act^="discover-"]' ? { dataset: { act: 'discover-read', id: d.picked.id }, closest: () => box } : null) } }));
    read();
    assert(row.block === 'start' && box.outerHTML.includes('aria-expanded="true"') && box.outerHTML.includes('md-h1') && box.outerHTML.includes('<dt>name</dt><dd>changelog-writer</dd>') && box.outerHTML.includes('&lt;script&gt;') && !box.outerHTML.includes('<script>'));
    assert(view.render(v(last)).includes('md-h1'), 'it stays open when the page is drawn again');
    assert(!view.render(v({ ...last, discover: { ...d, picked: { ...d.picked, id: 'skill:other' } } })).includes('md-h1'), 'another skill starts closed');
    html = view.render(v({ ...last, discover: { ...d, picked: { ...d.picked, skill: { ...d.picked.skill, lines: 9000 } } } }));
    assert(html.includes('only its first part is shown'));
    read();
    assert(row.block === 'nearest' && !box.outerHTML.includes('md-h1') && !box.outerHTML.includes('only its first part'));
    // The name's click area stays inside its cell: without a positioned cell it covers the whole page.
    const css = fs.readFileSync(path.join(ROOT, 'media', 'dashboard.css'), 'utf8');
    assert(/\.dc-table \.dc-name \{ position: relative;/.test(css));
    // The results and the details scroll separately in a wide window.
    assert(/min-width: 901px[^@]*\.dc-split \.dc-wrap \{[^}]*overflow: auto/.test(css) && /min-width: 901px[^@]*\.sk-split \.sk-table-wrap \{[^}]*overflow: auto/.test(css) && html.includes('data-scroll="discover-list"'));
    // Also in a low one, with a terminal under the editor.
    for (const t of ['.sk-on-all', '.sk-on-discover']) assert(css.includes(`  ${t} { container-type: normal; height: 100%; overflow: auto; }`), t);
    assert(html.includes('data-scroll="discover-page"'));
    // The install pop-up.
    view.render(v({ ...last, discover: { ...d, picked: { ...d.picked, id: 'skill:x', name: 'x', state: '' } } }));
    click({ act: 'discover-install', id: 'skill:x' });
    html = view.render(v({ ...last, discover: { ...d, picked: { ...d.picked, id: 'skill:x', name: 'x', state: '' } } }));
    assert(html.includes('Install /x') && html.includes('Work only') && html.includes('shop-app only') && html.includes('all 2 of your accounts'));
    click({ act: 'discover-go' });
    assert.deepStrictEqual(posted.pop(), { type: 'discover:install', id: 'skill:x', place: 'account' });
    console.log('PASS the view: results, details, install pop-up, plugin buttons, everything escaped');
  }

  // Without `claude` there is no tab.
  const plain = createSkillsSection({ host: { ...host, run: undefined } });
  assert.strictEqual((await plain.load(work)).canPlugins, false);
  const src = fs.readFileSync(path.join(ROOT, 'src', 'extension.js'), 'utf8');
  assert(/openGitHub: \(url\) => gitHubUrl\(url\) &&/.test(src) && /x\.host === 'github\.com'/.test(src), 'Open on GitHub opens github.com only');
  // Only one file talks to the internet; the page itself may only show GitHub's profile pictures.
  assert(/img-src \$\{webview\.cspSource\} data: https:\/\/avatars\.githubusercontent\.com;/.test(fs.readFileSync(path.join(ROOT, 'src', 'dashboard.js'), 'utf8')));
  for (const f of fs.readdirSync(path.join(ROOT, 'src'))) if (f !== 'skill-store.js') assert(!/require\('(node:)?https?'\)|\bfetch\(['"`]http/.test(fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')), f);
  section.dispose();
  plain.dispose();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('all passed');
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
