// Plugins in the dashboard: reading an account's plugins (src/skills.js accountPlugins), Claude Code's answers
// (src/plugins.js), the section (src/plugins-section.js) and its view (media/plugins.js), with a fake `claude` and made-up
// folders. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const { createPlugins, detailsOf } = require('../src/plugins');
const { accountPlugins } = require('../src/skills');
const { createPluginsSection, toRow, versionOf, MANAGE_URL } = require('../src/plugins-section');
const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plugins-'));
const put = (rel, data) => {
  const f = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data));
  return f;
};

const DETAILS = `tools 1.2.0
  Description: x
Component inventory
  Skills (15)  a, b
  Agents (2)
  Hooks (1)  SessionStart  (harness-only — no model context cost)
  MCP servers (3)
  LSP servers (0)

Projected token cost
  Always-on:   ~1.6k tok   added to every session
`;

(async () => {
  // ---------- Claude Code's answers ----------
  assert.deepStrictEqual(detailsOf(DETAILS), { about: 'x', names: { skills: ['a', 'b'], agents: [], hooks: ['SessionStart'], connectors: [], languages: [] }, parts: { skills: 15, agents: 2, hooks: 1, connectors: 3, languages: 0 }, tokens: 1600 });
  assert.strictEqual(detailsOf(DETAILS.replace('~1.6k', '~706')).tokens, 706);
  assert.strictEqual(detailsOf(DETAILS.replace(/Projected[\s\S]*/, '')).tokens, null);
  assert.strictEqual(detailsOf('Plugin not found'), null);
  assert.deepStrictEqual(['1.2.0', 'c9308d8f85c0', 'unknown', '', undefined].map(versionOf), ['1.2.0', '', '', '', '']);

  // ---------- an account's folder ----------
  const base = path.join(tmp, 'acc'), project = path.join(tmp, 'shop'), at = (n) => path.join(base, 'plugins', 'cache', n);
  put('acc/plugins/cache/tools/.claude-plugin/plugin.json', { name: 'tools', description: 'Tools\n for work', version: '1.2.0', mcpServers: { own: {} } });
  put('acc/plugins/cache/tools/skills/a/SKILL.md', '---\nname: a\n---\n');
  put('acc/plugins/cache/tools/skills/notes/other.md', 'no skill');
  put('acc/plugins/cache/tools/commands/go.md', 'go');
  put('acc/plugins/cache/tools/agents/x.md', 'x');
  put('acc/plugins/cache/tools/hooks/hooks.json', { description: 'd', hooks: { Stop: [], SessionStart: [] } });
  put('acc/plugins/cache/tools/.mcp.json', { mcpServers: { one: {} } });
  put('acc/plugins/cache/local/.claude-plugin/plugin.json', { name: 'local' });
  put('acc/plugins/cache/away/.claude-plugin/plugin.json', { name: 'away' });
  put('acc/plugins/cache/firm/.claude-plugin/plugin.json', { name: 'firm' });
  put('acc/plugins/synced/org_acc/design/.claude-plugin/plugin.json', { name: 'design', displayName: 'Design kit' });
  // Uploaded to claude.ai: a single skill isn't a plugin to the person; a bundle is.
  for (const n of ['coach', 'bundle']) {
    put(`acc/plugins/synced/org_acc/${n}.meta.json`, { marketplace_kind: 'account_uploads' });
    put(`acc/plugins/synced/org_acc/${n}/.claude-plugin/plugin.json`, { name: n });
    put(`acc/plugins/synced/org_acc/${n}/skills/${n}/SKILL.md`, '---\nname: x\n---\n');
  }
  put('acc/plugins/synced/org_acc/bundle/agents/a.md', 'a');
  put('shop/x', '');
  put('shop/.claude/settings.json', { enabledPlugins: { 'local@m': true, 'flip@m': false } });
  put('acc/plugins/cache/flip/.claude-plugin/plugin.json', { name: 'flip' });
  put('managed/managed-settings.json', { enabledPlugins: { 'firm@m': true } });
  put('acc/settings.json', { enabledPlugins: { 'tools@m': true, 'flip@m': true } });
  put('acc/plugins/installed_plugins.json', {
    plugins: {
      'tools@m': [{ scope: 'user', installPath: at('tools') }],
      'flip@m': [{ scope: 'user', installPath: at('flip') }],
      'firm@m': [{ scope: 'user', installPath: at('firm') }],
      'local@m': [{ scope: 'project', projectPath: fs.realpathSync(project), installPath: at('local') }],
      'away@m': [{ scope: 'project', projectPath: '/somewhere/else', installPath: at('away') }],
    },
  });
  // The project is opened through a link; Claude Code saved its real path.
  const link = path.join(tmp, 'link');
  if (process.platform !== 'win32') fs.symlinkSync(project, link);
  const open = process.platform === 'win32' ? project : link;
  const read = () => accountPlugins({ account: { configDir: base }, workspaceFolders: [open], home: tmp, managedDir: path.join(tmp, 'managed') });
  const got = await read();
  assert.deepStrictEqual(got.plugins.map((p) => p.name).sort(), ['bundle', 'design', 'firm', 'flip', 'local', 'tools'], "another project's plugin and an uploaded skill aren't listed");
  const tools = got.plugins.find((p) => p.name === 'tools');
  assert.deepStrictEqual([tools.about, tools.version, tools.enabled, tools.parts], ['Tools for work', '1.2.0', true, { skills: 2, agents: 1, hooks: 2, connectors: 2, languages: 0 }]);
  const bundle = got.plugins.find((p) => p.name === 'bundle');
  assert.deepStrictEqual([bundle.names.skills, bundle.names.agents], [['bundle'], ['a']], 'the names, from the files');
  const kind = (n) => {
    const r = toRow(got.plugins.find((p) => p.name === n));
    return [r.group, r.title, r.on, r.project && 'project', r.canSet, r.canChange].join('|');
  };
  assert.deepStrictEqual(['tools', 'design', 'firm', 'flip', 'local'].map(kind), [
    'added|Tools|true||true|true',
    'claudeai|Design kit|true||false|false',
    'company|Firm|true||false|false',
    'added|Flip|false||false|true',
    'added|Local|true|project|true|true',
  ]);

  // ---------- the section ----------
  const calls = [];
  const opened = [];
  let fail = null;
  let slowBuiltIn;
  const LIST = [
    { id: 'cc-privacy@builtin', displayName: 'Privacy', summary: 'Keeps things private', category: 'security', enabled: true },
    { id: 'cc-words@builtin', displayName: 'Spinner <words>', summary: 'Words', category: 'interface', enabled: true },
    { id: 'tools@m', enabled: true },
  ];
  const avail = (name, more) => ({ pluginId: `${name}@claude-plugins-official`, name, marketplaceName: 'claude-plugins-official', description: `${name} for code`, ...more });
  const AVAILABLE = {
    installed: [{ id: 'tools@m', enabled: true, scope: 'user' }],
    available: [
      avail('code-review', { installCount: 5, source: './plugins/code-review' }),
      avail('github', { installCount: 9, source: './external_plugins/github' }),
      avail('elsewhere', { installCount: 1, source: { url: 'https://example.com/x.git' } }),
      avail('community', { installCount: 2, source: { url: 'https://github.com/some-one/community.git' } }),
      ...Array.from({ length: 40 }, (_, i) => avail(`bulk-${i}`, { source: './x' })),
      { pluginId: 'bad id; rm', name: 'bad' },
    ],
  };
  const run = async (acc, args, o = {}) => {
    calls.push(args.join(' ') + (o.cwd ? ' (project)' : ''));
    const reply = (v) => ({ code: 0, stdout: typeof v === 'string' ? v : JSON.stringify(v), stderr: '' });
    if (args[1] === 'list') {
      if (args.includes('--available')) return reply(AVAILABLE);
      await new Promise((r) => (slowBuiltIn = r));
      return reply(LIST);
    }
    if (args[1] === 'details') return reply(DETAILS);
    return fail || reply({ outcome: 'ok', updateOutcome: 'updated', newVersion: '2.0.0' });
  };
  let looked = 0, changedElsewhere = 0, web = true, trusted = true;
  const acc = { id: 'w', label: 'Work', folder: base, configDir: base };
  let last;
  const dash = { load: async () => (last = await section.load(acc, {})) };
  const section = createPluginsSection({
    plugins: createPlugins({ run, folder: () => base }),
    store: { plugin: async () => (looked++, { updated: 1, skills: 2, agents: 0, hooks: true, connectors: false }) },
    host: {
      accountPlugins: read,
      project: () => ({ label: 'shop', base: project }),
      trusted: () => trusted,
      webOn: () => web,
      openUrl: (u) => opened.push(u),
      openGitHub: (u) => opened.push(u),
      claudeIcon: async () => 'data:claude',
      changed: () => dash.load(),
      pluginsChanged: () => changedElsewhere++,
    },
  });
  const say = (m) => section.onMessage(m, acc, dash);
  const row = (t) => last.groups.flatMap((g) => g.rows).find((r) => r.title === t);
  await dash.load();
  assert.deepStrictEqual([last.checking, last.groups.map((g) => `${g.id} ${g.rows.length}`)], [true, ['claudeai 2', 'added 3', 'company 1']], "the account's own show before Claude Code answers");
  slowBuiltIn();
  while (last.checking) await new Promise((r) => setTimeout(r, 1));
  assert.strictEqual(last.groups[3].rows.length, 2);
  assert(!JSON.stringify(last).includes(tmp) && !/tools@m|installPath/.test(JSON.stringify(last)), 'no path and no plugin id of the account reaches the view');
  assert.deepStrictEqual([row('Privacy').canSet, row('Spinner <words>').canSet, row('Spinner <words>').canChange], [false, true, false]);

  await say({ type: 'plugins:open', key: row('Tools').key });
  assert.deepStrictEqual([row('Tools').tokens, row('Tools').parts.skills], [1600, 15]);
  const n = calls.length;
  await say({ type: 'plugins:open', key: row('Tools').key });
  await say({ type: 'plugins:open', key: row('Design kit').key });
  assert.strictEqual(calls.length, n, 'counted once, and never for a claude.ai plugin');

  calls.length = 0;
  await say({ type: 'plugins:set', key: row('Tools').key, on: false });
  await say({ type: 'plugins:set', key: row('Tools').key, on: true }); // a stale page: it is already on
  await say({ type: 'plugins:update', key: row('Tools').key });
  assert.strictEqual(last.note.text, 'Tools was updated to version 2.0.0. It counts for Claude Code sessions you start from now on.');
  await say({ type: 'plugins:uninstall', key: row('Local').key });
  assert(/uninstalled from .*shop|uninstalled from .*link/.test(last.note.text), last.note.text);
  for (const t of ['Design kit', 'Firm', 'Privacy']) for (const type of ['plugins:set', 'plugins:update', 'plugins:uninstall']) await say({ type, key: row(t).key, on: false });
  await say({ type: 'plugins:uninstall', key: 'nope' });
  await say({ type: 'plugins:set', key: row('Flip').key, on: true });
  assert.deepStrictEqual(calls.filter((c) => !/details/.test(c)), [
    'plugin disable tools@m --scope user --json',
    'plugin update tools@m --scope user --json',
    'plugin uninstall local@m --scope project --keep-data --json (project)',
  ], 'only what each plugin offers');
  assert.strictEqual(changedElsewhere, 3);
  trusted = false;
  await say({ type: 'plugins:set', key: row('Local').key, on: false });
  assert(/not changed\. Open and trust the project/.test(last.note.text));
  trusted = true;
  fail = { code: 1, stdout: '{"outcome":"error","shownCommand":"curl"}', stderr: '' };
  await say({ type: 'plugins:update', key: row('Tools').key });
  assert(last.note.tone === 'error' && /runs a command of its own/.test(last.note.text));
  fail = null;
  await say({ type: 'plugins:set', key: row('Spinner <words>').key, on: false });
  assert.strictEqual(row('Spinner <words>').on, false);
  console.log('PASS my plugins: groups, counts, tokens, turning on and off, updating, uninstalling');

  // ---------- Discover plugins ----------
  await say({ type: 'plugins:find', q: ' for   code ' });
  assert.deepStrictEqual([last.found.q, last.found.rows.length, last.found.total], ['for code', 30, 44]);
  assert.deepStrictEqual(last.found.rows.slice(0, 4).map((r) => `${r.title}|${r.maker}|${r.github}`), ['Code review|Anthropic|true', 'GitHub|A partner, in Anthropic\'s list|true', 'Community|some-one on GitHub|true', 'Elsewhere|Claude Plugins Official|false']);
  await say({ type: 'plugins:more' });
  assert.strictEqual(last.found.rows.length, 44);
  await say({ type: 'plugins:look', id: 'code-review@claude-plugins-official' });
  assert.deepStrictEqual([last.found.look.state, last.found.look.holds.skills, looked], ['done', 2, 1]);
  await say({ type: 'plugins:look', id: 'elsewhere@claude-plugins-official' });
  web = false;
  await say({ type: 'plugins:look', id: 'github@claude-plugins-official' });
  assert.deepStrictEqual([last.found.look.state, looked], ['off', 1], 'GitHub is read only when it is allowed');
  await say({ type: 'plugins:github', id: 'code-review@claude-plugins-official' });
  await say({ type: 'plugins:manage' });
  assert.deepStrictEqual(opened, ['https://github.com/anthropics/claude-plugins-official/tree/HEAD/plugins/code-review', MANAGE_URL]);
  calls.length = 0;
  await say({ type: 'plugins:install', id: 'not-in-the-search@m', place: 'account' });
  await say({ type: 'plugins:install', id: 'github@claude-plugins-official', place: 'elsewhere' });
  await say({ type: 'plugins:install', id: 'github@claude-plugins-official', place: 'account' });
  await say({ type: 'plugins:install', id: 'code-review@claude-plugins-official', place: 'project' });
  assert.deepStrictEqual(calls, ['plugin install github@claude-plugins-official --scope user --json', 'plugin install code-review@claude-plugins-official --scope project --json (project)']);
  await say({ type: 'plugins:find', popular: true });
  assert.deepStrictEqual(last.found.rows.slice(0, 3).map((r) => r.title), ['GitHub', 'Code review', 'Community']);
  await section.reveal(acc, 'bulk-39@claude-plugins-official', 'bulk', dash);
  assert.strictEqual(last.found.open.id, 'bulk-39@claude-plugins-official');
  assert(last.found.rows.some((r) => r.id === last.found.open.id), 'the one asked for is always in the list shown');
  const revealed = last;
  await say({ type: 'plugins:find', q: '' });
  assert.strictEqual(last.found, null);
  console.log('PASS discover plugins: search, most installed, contents, install in the account or the project');

  // ---------- the view ----------
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const page = () => {
    const handlers = {}, win = {}, posted = [];
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'plugins.js'), 'utf8'), { window: Object.assign(win, { matchMedia: () => ({ matches: false }) }), document: { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => null, querySelectorAll: () => [] } });
    return {
      posted,
      draw: (data, o = {}) => win.DashboardSections.plugins.render({ data, loading: false, error: '', account: { id: 'w', label: 'Work' }, esc, icon: () => '', nudge() {}, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), ...o }),
      click: (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act: `plugins-${act}`, id } }) } }),
    };
  };
  const p = page();
  let html = p.draw(last);
  assert(!html.includes('Spinner') && html.includes('Built into Claude Code'), 'the built-in group starts closed');
  p.click('group', 'builtin');
  html = p.draw(last);
  assert(html.includes('Spinner &lt;words&gt;') && !html.includes('<words>') && !/\sstyle=|\son[a-z]+=/.test(html));
  p.click('pick', row('Tools').key);
  p.click('uninstall', row('Tools').key);
  html = p.draw(last);
  assert(/Tools for work<\/p>/.test(html) && !/pg-names/.test(html), 'the fuller description; what is inside starts closed');
  p.click('part', 'skills');
  assert(/aria-expanded="true"[\s\S]*pg-names"><li>a<\/li><li>b<\/li>/.test(p.draw(last)), 'a click shows the names');
  p.click('part', 'skills');
  assert(!/pg-names/.test(p.draw(last)));
  assert(/Uninstall Tools from Work\?/.test(html) && !p.posted.some((m) => m.type === 'plugins:uninstall'), 'Uninstall asks first');
  p.click('uninstall-yes', row('Tools').key);
  assert.deepStrictEqual(p.posted.pop(), { type: 'plugins:uninstall', key: row('Tools').key });
  const only = { ...last, groups: last.groups.filter((g) => g.id === 'builtin') };
  const alone = page().draw(only);
  assert(!/plugins-source/.test(alone) && /plugins-source/.test(p.draw(last)), 'one source: no source filters');
  assert(alone.includes('Spinner') && !/dc-art|All sources/.test(alone), 'only built-in ones: just their list, open');
  const q = page();
  html = q.draw(revealed);
  assert(/Discover plugins<\/button>/.test(html) && /<h2>Bulk 39<\/h2>/.test(html), 'opened from Discover skills: its details show');
  q.click('install', 'bulk-39@claude-plugins-official');
  html = q.draw(revealed);
  assert(/<dialog[\s\S]*Install Bulk 39/.test(html) && !q.posted.some((m) => m.type === 'plugins:install'), 'Install asks where first');
  q.click('install-yes', 'bulk-39@claude-plugins-official');
  assert.deepStrictEqual(q.posted.pop(), { type: 'plugins:install', id: 'bulk-39@claude-plugins-official', place: 'account' });
  console.log('PASS the view: groups, questions first, nothing from a file is markup');
  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
