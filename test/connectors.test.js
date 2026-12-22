// Connectors in the dashboard: reading `claude mcp list` (src/connectors.js), the groups, buttons and actions
// (src/connectors-section.js), the view (media/connectors.js), and how the extension runs Claude Code for it, with a
// fake `claude` in a temp HOME. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), Module = require('module'), assert = require('assert');
const { parseList, readable } = require('../src/connectors');
const { createConnectorsSection, keyOf, MANAGE_URL } = require('../src/connectors-section');
const ROOT = path.join(__dirname, '..');

const LIST = `Checking MCP server health…

claude.ai Gmail: https://mail.example/mcp?key=SECRET1 - ✔ Connected
claude.ai Team: Wiki: https://wiki.example/mcp - ! Needs authentication
plugin:design:slack: https://slack.example/mcp (HTTP) - ! Needs authentication
plugin:design:linear: https://linear.example/mcp (HTTP) - ✔ Connected
plugin:design:google calendar:  (HTTP) - - Not configured
plugin:tools:runner: /opt/run a - b: c - - Not checked (folder not trusted; run \`claude\` here)
scanner: docker run -e TOKEN=SECRET2 x - ✔ Connected - - Not checked (folder not trusted; run \`claude\` here)
down: https://down.example/SECRET3 (HTTP) - ✘ Failed to connect — ECONNREFUSED: Unable to connect to SECRET3
odd: https://odd.example (SSE) - ✘ Failed to connect — SOMETHING_NEW: SECRET4
later: https://later.example (HTTP) - ~ Sleeping SECRET5
script: sh -c echo one
TOKEN2: two SECRET6 - ✔ Connected
planted: evil - ⏸ Pending approval (run \`claude\` here and approve when asked)

MCP config diagnostics ⚠

For help configuring MCP servers, see: https://example.com
 └ [Warning] [scanner] mcpServers.scanner: something - ✔ Connected
`;

(async () => {
  // ---------- reading the list ----------
  const got = parseList(LIST);
  const brief = (l) => l.servers.map((s) => [s.name, s.group, s.transport, s.status, s.reason].join('|'));
  assert(got.ok);
  assert.deepStrictEqual(brief(got).slice(0, 10), [
    'claude.ai Gmail|claudeai|web|connected|',
    'claude.ai Team: Wiki|claudeai|web|needs-auth|',
    'plugin:design:slack|plugin|web|needs-auth|',
    'plugin:design:linear|plugin|web|connected|',
    'plugin:design:google calendar|plugin|web|not-configured|',
    'plugin:tools:runner|plugin|local|not-checked|',
    'scanner|added|local|not-checked|',
    'down|added|web|failed|ECONNREFUSED',
    'odd|added|web|failed|',
    'later|added||unknown|',
  ]);
  assert(!got.servers.some((s) => s.name === 'planted'), "a project's own servers never count as the account's");
  assert(!/SECRET/.test(JSON.stringify(got)), 'no address, command or error text in the result');
  assert.deepStrictEqual(brief(parseList('a: sh -c x\ny\nz - ✔ Connected\nb: w - ✘ Failed to connect\n')), ['a|added|local|connected|', 'b|added|local|failed|'], 'a command over several lines is one entry');
  assert.deepStrictEqual(brief(parseList('\u001b[32ma\u001b[0m: w (HTTP) - √ Connected\r\n')), ['a|added|web|connected|'], 'colours, other marks and Windows line ends');
  assert.deepStrictEqual(brief(parseList('a: w (HTTP) - ! Connected · tools fetch failed')), ['a|added|web|partial|']);
  assert.deepStrictEqual(parseList('No MCP servers configured. Use `claude mcp add` to add a server.\n'), { ok: true, servers: [], unread: 0 });
  for (const bad of ['', 'Something went wrong\n', 'Configuration error in /x/.claude.json: JSON Parse error\n', 'Warning: a b c\n']) {
    assert.deepStrictEqual(parseList(bad), { ok: false, servers: [], unread: 0 }, `not a list: ${bad}`);
  }
  assert.strictEqual(parseList('plugin:a:b: half a line').unread, 1, 'an entry that stops halfway is counted');
  assert.deepStrictEqual(readable('plugin:design:google calendar'), { title: 'Google Calendar', plugin: 'design' });
  assert.deepStrictEqual(readable('claude.ai Gmail'), { title: 'Gmail', plugin: '' });
  assert.deepStrictEqual(readable('my-tool'), { title: 'my-tool', plugin: '' });
  console.log('PASS the list: names with colons and spaces, commands with dashes, unknown and failed statuses, no secrets');

  // ---------- the section ----------
  const acc = { id: 'w', label: 'Work', folder: '/tmp/w', configDir: '/tmp/w' };
  const calls = [];
  const opened = [];
  let list = LIST;
  let answer = {};
  let loginEnds;
  const reply = (stdout, code = 0, stderr = '') => ({ code, stdout, stderr });
  const host = {
    run: async (a, args, o) => {
      calls.push(args.join(' '));
      if (args[1] === 'list') return typeof list === 'string' ? reply(list) : list;
      return answer;
    },
    login: (a, name, title) => (calls.push(`login ${name} (${title})`), new Promise((r) => (loginEnds = r))),
    everConnected: () => ['claude.ai Slack 0a1b2c3d', 'claude.ai Gmail', 'claude.ai Other', 7],
    signedIn: () => true,
    openUrl: (u) => opened.push(u),
    claudeIcon: async () => 'data:image/svg+xml;base64,AA==',
    pluginIcons: async () => ({ design: 'data:image/png;base64,BB==' }),
  };
  let time = 1e12;
  const section = createConnectorsSection({ host, now: () => time });
  let last;
  const dash = { load: async (id, force) => (last = await section.load(acc, { force })) };
  const row = (title, d = last) => d.groups.flatMap((g) => g.rows).find((r) => r.title === title);
  const send = (type, name) => section.onMessage({ type: `connectors:${type}`, key: keyOf(name) }, acc, dash);

  await dash.load('connectors');
  assert.deepStrictEqual(last.groups.map((g) => [g.id, g.rows.length]), [['claudeai', 2], ['plugin', 4], ['added', last.groups[2].rows.length]]);
  assert(!/SECRET|https?:|docker|\/opt\/run|plugin:|folder not trusted/.test(JSON.stringify(last)), 'no address, command or internal name reaches the view');
  const btn = (t) => (row(t).button || {}).act;
  assert.deepStrictEqual(
    ['Gmail', 'Team: Wiki', 'Slack', 'Linear', 'Google Calendar', 'Runner', 'scanner', 'down', 'later'].map((t) => `${t}: ${btn(t)}`),
    ['Gmail: manage', 'Team: Wiki: manage', 'Slack: login', 'Linear: logout', 'Google Calendar: undefined', 'Runner: undefined', 'scanner: remove', 'down: remove', 'later: remove']
  );
  assert.strictEqual(row('Slack').label, 'Needs sign-in');
  assert.strictEqual(row('Slack').from, 'From the design plugin');
  assert.deepStrictEqual(last.groups.flatMap((g) => g.rows).filter((r) => r.maybeClaudeai).map((r) => r.title), ['Slack'], "a plugin's connector seen through claude.ai says so");
  assert.strictEqual(row('Slack').img, 'data:image/png;base64,BB==');
  assert.strictEqual(row('down').reason, 'Nothing answered at its address.');
  assert.strictEqual(row('later').label, 'Unknown');
  await dash.load('connectors');
  assert.deepStrictEqual(calls, ['mcp list'], 'the list is kept for a while');
  await Promise.all([dash.load('connectors', true), dash.load('connectors', true)]);
  assert.strictEqual(calls.length, 2, 'Refresh checks again; two at once share one run');
  time += 6 * 60000;
  await dash.load('connectors');
  assert.strictEqual(calls.length, 3, 'an old list is checked again');
  console.log('PASS three groups, one button each, kept list, nothing private in the data');

  // ---------- messages that must not do anything ----------
  calls.length = 0;
  await send('remove', 'plugin:design:slack');
  await send('remove', 'claude.ai Gmail');
  await send('login', 'scanner');
  await send('login', 'claude.ai Team: Wiki');
  await send('logout', 'plugin:design:slack');
  await section.onMessage({ type: 'connectors:remove', key: 'scanner', name: 'scanner' }, acc, dash);
  await section.onMessage({ type: 'connectors:remove' }, acc, dash);
  await section.onMessage({ type: 'connectors:remove', key: keyOf('scanner') }, { ...acc, id: 'other' }, dash);
  assert.deepStrictEqual(calls, []);
  await section.onMessage({ type: 'connectors:manage', url: 'https://evil.example' }, acc, dash);
  assert.deepStrictEqual(opened, [MANAGE_URL]);
  list = '-e: x (HTTP) - ✔ Connected\na&b: x (HTTP) - ✔ Connected\n';
  await dash.load('connectors', true);
  assert(last.groups[0].rows.every((r) => r.button === null), 'a name that could be read as an option or a command gets no button');
  list = LIST;
  await dash.load('connectors', true);
  console.log('PASS only the action a row offers runs, by key, and only for the account shown');

  // ---------- sign in ----------
  calls.length = 0;
  const signing = send('login', 'plugin:design:slack');
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(row('Slack').busy, 'login');
  await send('login', 'plugin:design:slack');
  assert.deepStrictEqual(calls, ['login plugin:design:slack (Slack)'], 'a second click starts nothing');
  list = LIST.replace(/(slack.*) - ! Needs authentication/, '$1 - ✔ Connected');
  loginEnds({ code: 0 });
  await signing;
  assert.strictEqual(row('Slack').label, 'Connected');
  assert.strictEqual(row('Slack').busy, '');
  assert.deepStrictEqual([last.note.tone, /^Slack is connected/.test(last.note.text)], ['ok', true]);
  // ---------- sign out ----------
  answer = reply('Signed out of "plugin:design:slack".');
  list = LIST;
  await send('logout', 'plugin:design:slack');
  assert.strictEqual(calls[calls.length - 2], 'mcp logout plugin:design:slack');
  assert(/^Signed out of Slack/.test(last.note.text) && btn('Slack') === 'login');
  const closed = send('login', 'plugin:design:slack');
  await new Promise((r) => setTimeout(r, 5));
  loginEnds({ code: undefined });
  await closed;
  assert.deepStrictEqual([last.note.tone, /wasn't finished/.test(last.note.text)], ['warn', true]);
  // Claude Code says "Signed out" also for a server without a sign-in.
  await send('logout', 'plugin:design:linear');
  assert(/still connected/.test(last.note.text) && /\/plugin/.test(last.note.text) && btn('Linear') === undefined, 'no sign-in to clear: says so and drops the button');
  console.log('PASS sign in and sign out: busy row, the result comes from a new list');

  // ---------- remove ----------
  calls.length = 0;
  answer = reply('', 1, 'No MCP server named "scanner" in user scope');
  await send('remove', 'scanner');
  assert(last.note.tone === 'error' && /Your organization may have set it up/.test(last.note.text));
  answer = reply('', 1, "error: unknown command 'remove'");
  await send('remove', 'scanner');
  assert(/Update Claude Code/.test(last.note.text));
  answer = reply('', 1, 'EACCES /home/me/SECRET');
  await send('remove', 'scanner');
  assert(!/SECRET/.test(JSON.stringify(last)));
  answer = reply('Removed MCP server scanner from user config');
  list = LIST.replace(/^scanner:.*\n/m, '');
  await send('remove', 'scanner');
  assert.strictEqual(calls[calls.length - 2], 'mcp remove -s user scanner');
  assert(/^Removed scanner/.test(last.note.text) && !row('scanner'));
  await dash.load('connectors', true);
  assert(!last.note, 'Refresh clears the note');
  console.log("PASS remove: this account's settings only, and every way it can fail");

  // ---------- problems ----------
  for (const [l, re] of [
    [undefined, /wasn't found/],
    [{ code: 1, stdout: '', stderr: '', timedOut: true }, /too long/],
    [reply('', 1, 'Configuration error in /home/me/SECRET'), /couldn't list/],
    [reply('hello'), /couldn't list/],
    [reply('', 1, "error: unknown command 'list'"), /Update Claude Code/],
  ]) {
    list = l === undefined ? null : l;
    if (l === undefined) host.run = ((run) => async (a, args, o) => (list === null ? undefined : run(a, args, o)))(host.run);
    await assert.rejects(section.load(acc, { force: true }), (e) => re.test(e.message) && !/SECRET/.test(e.message));
  }
  list = LIST;
  console.log('PASS no Claude Code, too slow, unreadable or old: a plain message, never its raw text');

  // ---------- the view ----------
  {
    const handlers = {};
    const body = { innerHTML: '', querySelector: () => null };
    const win = {};
    const document = { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => body };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'connectors.js'), 'utf8'), { window: win, document, Date });
    const view = win.DashboardSections.connectors;
    const posted = [];
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const v = (o) => ({ data: null, loading: false, error: '', account: { id: 'w', label: 'Work <b>' }, esc, icon: (n) => `<i ${n}>`, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), ...o });
    assert(/Checking connectors/.test(view.render(v({ loading: true }))));
    assert(/data-act="refresh"/.test(view.render(v({ error: 'No <x>' }))) && /No &lt;x&gt;/.test(view.render(v({ error: 'No <x>' }))));
    const blank = { signedIn: true, checkedAt: 0, total: 0, unread: 0, groups: [] };
    assert(/No connectors for Work &lt;b&gt; yet/.test(view.render(v({ data: blank }))));
    assert(/is signed out/.test(view.render(v({ data: { ...blank, signedIn: false } }))));
    list = LIST.replace('claude.ai Gmail', 'claude.ai <img src=x>');
    const data = await section.load(acc, { force: true });
    let html = view.render(v({ data }));
    assert(html.includes('&lt;img src=x&gt;') && !html.includes('<img src=x>'), 'names are escaped');
    assert(!/\sstyle=|\son[a-z]+=/.test(html), 'no inline styles or scripts');
    assert((html.match(/<h2 /g) || []).length === 3);
    assert(/claude\.ai connectors aren(&#39;|')t listed/.test(view.render(v({ data: { ...data, signedIn: false } }))));
    const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act, id } }) } });
    const key = keyOf('scanner');
    click('connectors-remove', key);
    assert(body.innerHTML.includes('role="alertdialog"') && posted.length === 0, 'Remove asks first');
    click('connectors-remove-no', key);
    assert(!body.innerHTML.includes('role="alertdialog"') && posted.length === 0, 'Cancel sends nothing');
    click('connectors-remove', key);
    click('connectors-remove-yes', key);
    click('connectors-login', 'k');
    click('connectors-manage');
    assert.deepStrictEqual(posted, [{ type: 'connectors:remove', key }, { type: 'connectors:login', key: 'k' }, { type: 'connectors:manage' }]);
    console.log('PASS the view: loading, error, empty and signed-out states, names escaped, Remove confirmed first');
  }

  // ---------- through the extension, with a fake claude ----------
  if (process.platform === 'win32') return process.exit(0);
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'connectors-test-')));
  const HOME = path.join(T, 'home');
  const dirB = path.join(HOME, '.claude-b');
  const project = path.join(T, 'project');
  for (const d of [HOME, dirB, project]) fs.mkdirSync(d, { recursive: true });
  process.env.HOME = HOME;
  const LOG = path.join(T, 'calls.jsonl');
  const FAKE = path.join(T, 'claude');
  fs.writeFileSync(
    FAKE,
    `#!${process.execPath}
const fs=require('fs');const a=process.argv.slice(2);
if(a[0]==='mcp')fs.appendFileSync(${JSON.stringify(LOG)},JSON.stringify({a,cwd:process.cwd(),empty:!fs.readdirSync('.').length,mode:fs.statSync('.').mode&0o777,dir:process.env.CLAUDE_CONFIG_DIR||''})+'\\n');
if(a[1]==='list')process.stdout.write(${JSON.stringify(LIST)});
`
  );
  fs.chmodSync(FAKE, 0o755);
  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'a', label: 'A', configDir: '' }, { id: 'b', label: 'B', configDir: dirB }] }));
  const noop = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : noop), apply: () => noop });
  const commands = new Map();
  const terminals = [];
  let closeTerminal;
  let panel;
  const memento = () => ({ get: (k, d) => d, update: () => Promise.resolve(), keys: () => [] });
  const own = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : noop) });
  const stub = own({
    Uri: { file: (p) => ({ fsPath: p, scheme: 'file' }), joinPath: (u, ...p) => ({ fsPath: path.join(u.fsPath, ...p) }), parse: (s) => ({ toString: () => s }) },
    workspace: own({
      workspaceFolders: [{ uri: { scheme: 'file', fsPath: project } }],
      isTrusted: false,
      getConfiguration: (sec) => ({ get: () => undefined, inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {}), update: () => Promise.resolve() }),
    }),
    window: own({
      state: { focused: false },
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      createTerminal: (o) => (terminals.push({ options: o, show() {} }), terminals[terminals.length - 1]),
      onDidCloseTerminal: (f) => ((closeTerminal = f), { dispose() {} }),
      createWebviewPanel: () => {
        const on = {};
        panel = { sent: [], visible: true, webview: { cspSource: 'x', asWebviewUri: (u) => u.fsPath, postMessage: (m) => panel.sent.push(m), onDidReceiveMessage: (f) => ((on.m = f), { dispose() {} }) }, onDidChangeViewState: () => noop, onDidDispose: () => noop, receive: (m) => on.m(m) };
        return panel;
      },
    }),
    extensions: own({ getExtension: () => undefined }),
    commands: { registerCommand: (id, f) => (commands.set(id, f), { dispose() {} }), executeCommand: () => Promise.resolve() },
  });
  const load = Module._load;
  Module._load = function (r, ...a) {
    return r === 'vscode' ? stub : load.call(this, r, ...a);
  };
  require('../src/extension').activate({ globalState: memento(), workspaceState: memento(), extensionUri: { fsPath: ROOT }, subscriptions: [], environmentVariableCollection: { replace() {}, delete() {} } });
  // Connectors shows as Later in the menu for now; opened here so it keeps working until it is turned on.
  require('../src/dashboard').SECTIONS.find((s) => s.id === 'connectors').later = false;
  commands.get('claudeMultiAccount.openDashboard')('connectors');
  const answerOf = async () => {
    for (let i = 0; i < 400; i++) {
      const m = [...panel.sent].reverse().find((x) => x.type === 'section');
      if (m && m.id === 'connectors' && !m.loading) return m;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('no answer');
  };
  await panel.receive({ type: 'ready' });
  let m = await answerOf();
  assert(m.data && m.data.total > 8, m.error);
  const log = () => fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  let c = log().pop();
  assert.deepStrictEqual([c.a, c.empty, c.mode, c.dir], [['mcp', 'list'], true, 0o700, ''], 'a new private empty folder, the default account');
  assert(!c.cwd.startsWith(project) && !fs.existsSync(c.cwd), 'never the open project, and the folder is gone after');
  const key = (t) => m.data.groups.flatMap((g) => g.rows).find((r) => r.title === t).key;
  panel.receive({ type: 'connectors:login', key: key('Slack') });
  await new Promise((r) => setTimeout(r, 50));
  const t = terminals[0].options;
  assert.deepStrictEqual([t.shellPath, t.shellArgs, t.strictEnv, t.name], [FAKE, ['mcp', 'login', 'plugin:design:slack'], true, 'Sign in to Slack'], 'the terminal runs claude itself, no shell');
  assert(!('CLAUDE_CONFIG_DIR' in t.env) && fs.existsSync(t.cwd) && t.cwd !== project);
  terminals[0].exitStatus = { code: 1 };
  closeTerminal(terminals[0]);
  await new Promise((r) => setTimeout(r, 400));
  assert(!fs.existsSync(t.cwd));
  await panel.receive({ type: 'connectors:remove', key: key('down') });
  c = log().find((x) => x.a[1] === 'remove');
  assert.deepStrictEqual(c.a, ['mcp', 'remove', '-s', 'user', 'down']);
  console.log('PASS the extension runs claude in an empty private folder, and the sign-in as the terminal’s own program');
  fs.rmSync(T, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
