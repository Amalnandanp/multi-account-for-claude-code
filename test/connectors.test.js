// Connectors in the dashboard: reading `claude mcp list` (src/connectors.js), the groups, buttons and actions
// (src/connectors-section.js), the view (media/connectors.js), and how the extension runs Claude Code for it, with a
// fake `claude` in a temp HOME. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), Module = require('module'), assert = require('assert');
const { parseList, readable } = require('../src/connectors');
const { createConnectorsSection, toRow, onClaude, ON_CLAUDE, keyOf, MANAGE_URL } = require('../src/connectors-section');
const { appIcon } = require('../src/app-icons');
const { createConnectorStore, toResult } = require('../src/connector-store');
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
mine: https://mine.example/SECRET7 (HTTP) - ! Needs authentication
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
  const svc = (address) => parseList(`x: ${address} (HTTP) - ✔ Connected`).servers[0].service;
  assert.deepStrictEqual(
    ['https://mcp.notion.com/mcp', 'https://notion.com.evil.example/mcp', 'https://evilnotion.com/mcp', 'http://mcp.notion.com/mcp', 'https://notion.com@evil.example/', 'https://constructor/', 'npx notion.com'].map(svc),
    ['notion', undefined, undefined, undefined, undefined, undefined, undefined],
    "a service is known only by its own domain"
  );
  assert.strictEqual(toRow({ name: 'my notes', group: 'added', transport: 'web', status: 'connected', service: 'notion' }).about, 'Search and edit pages');
  assert.strictEqual(toRow({ name: 'notion', group: 'added', transport: 'local', status: 'connected' }).about, '', 'a typed name alone says nothing');
  // Google's servers answer without a sign-in: reached, but not known to be signed in.
  const google = (line) => toRow(parseList(line).servers[0]);
  assert.deepStrictEqual(
    ['claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ✔ Connected', 'mail: https://gmailmcp.googleapis.com/mcp/v1 (HTTP) - ✔ Connected', 'claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ! Needs authentication', 'claude.ai Gmail: https://googleapis.com.evil.example/ - ✔ Connected', 'x: run https://a.googleapis.com - ✔ Connected'].map((l) => `${google(l).state} ${google(l).label}`),
    ['available Available', 'available Available', 'needs-auth Needs sign-in', 'connected Connected', 'connected Connected']
  );
  assert(/on claude\.ai/.test(google('claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ✔ Connected').reason));
  assert.deepStrictEqual(
    ['gmail', ' GMAIL connector', 'email', 'jira', 'google', 'google cal', 'goo', 'notes', 'app', '…', 'box office <b>'].map((q) => onClaude(q).join()),
    ['Gmail', 'Gmail', 'Gmail', 'Atlassian', 'Gmail,Google Calendar,Google Docs,Google Drive,Google Sheets,Google Slides', 'Google Calendar', 'Gmail,Google Calendar,Google Docs,Google Drive,Google Sheets,Google Slides', '', '', '', 'Box']
  );
  const linear = parseList(LIST).servers.find((s) => s.name === 'plugin:design:linear');
  assert.deepStrictEqual([{ design: 'claude' }, { design: 'data:own' }, {}].map((icons) => toRow(linear, { icons, claudeIcon: 'data:claude' }).img), ['data:claude', 'data:own', '']);
  assert.strictEqual(toRow(linear, { icons: { design: 'claude' } }).img, '', 'no Claude icon found: a letter');
  // The app's own picture: every app claude.ai offers has one; elsewhere only when the address is that app's.
  assert(onClaude('google').concat(['Notion', 'monday.com']).every((t) => appIcon(t).startsWith('data:image/png;base64,')) && appIcon('../icon') === '' && appIcon('') === '');
  assert.deepStrictEqual(ON_CLAUDE.filter(([t]) => !appIcon(t)), []);
  const pic = (line) => toRow(parseList(line).servers[0], { claudeIcon: 'data:claude', icons: { design: 'data:own' } }).img;
  assert.strictEqual(pic('claude.ai Gmail: https://gmailmcp.googleapis.com/mcp/v1 - ✔ Connected'), appIcon('gmail'));
  assert.strictEqual(pic('claude.ai Meetings: https://x.example/mcp - ✔ Connected'), 'data:claude', 'one without a picture shows the Claude icon');
  assert.strictEqual(pic('plugin:design:slack: https://mcp.slack.com/mcp (HTTP) - ✔ Connected'), appIcon('slack'));
  assert.strictEqual(pic('plugin:design:slack: https://slack.example/mcp (HTTP) - ✔ Connected'), 'data:own', "a name alone doesn't give the picture");
  assert.strictEqual(pic('mail: https://gmailmcp.googleapis.com/mcp/v1 (HTTP) - ✔ Connected'), appIcon('gmail'));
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
  const btn = (t) => row(t).actions.map((a) => `${a.act} (${a.label})`).join(', ');
  assert.deepStrictEqual(
    ['Gmail', 'Team: Wiki', 'Slack', 'Linear', 'Google Calendar', 'Runner', 'scanner', 'down', 'later', 'mine'].map((t) => `${t}: ${btn(t)}`),
    ['Gmail: manage (Manage on claude.ai)', 'Team: Wiki: manage (Sign in)', 'Slack: login (Sign in)', 'Linear: logout (Sign out)', 'Google Calendar: ', 'Runner: ', 'scanner: remove (Remove)', 'down: remove (Remove)', 'later: remove (Remove)', 'mine: login (Sign in), remove (Remove)']
  );
  for (const r of last.groups.flatMap((g) => g.rows)) assert.strictEqual(r.actions.some((a) => a.label === 'Sign in'), r.state === 'needs-auth', `${r.title}: Sign in exactly where one is needed`);
  assert.strictEqual(row('Slack').label, 'Plugin not signed in', "the claude.ai one may be connected, so the plugin's says it is the plugin's");
  assert.strictEqual(row('Team: Wiki').label, 'Needs sign-in');
  assert(/on claude\.ai.*Refresh/.test(row('Team: Wiki').reason));
  assert.strictEqual(row('Slack').from, 'Design plugin');
  assert.deepStrictEqual([row('Slack').about, row('Team: Wiki').about, row('scanner').about, row('scanner').type], ['Read channels and send messages', '', '', 'Program on this computer']);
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
  console.log('PASS three groups, what each connector offers, kept list, nothing private in the data');

  // ---------- messages that must not do anything ----------
  calls.length = 0;
  await send('remove', 'plugin:design:slack');
  await send('remove', 'claude.ai Gmail');
  await send('login', 'scanner');
  await send('login', 'down');
  await send('logout', 'mine');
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
  assert(last.groups[0].rows.every((r) => r.actions.length === 0), 'a name that could be read as an option or a command offers nothing');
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
  assert(/^Signed out of Slack/.test(last.note.text) && btn('Slack') === 'login (Sign in)');
  const closed = send('login', 'plugin:design:slack');
  await new Promise((r) => setTimeout(r, 5));
  loginEnds({ code: undefined });
  await closed;
  assert.deepStrictEqual([last.note.tone, /wasn't finished/.test(last.note.text)], ['warn', true]);
  // Claude Code says "Signed out" also for a server without a sign-in.
  await send('logout', 'plugin:design:linear');
  assert(/still connected/.test(last.note.text) && /\/plugin/.test(last.note.text) && btn('Linear') === '', 'no sign-in to clear: says so and drops the button');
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
    const win = {};
    const document = { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => null, querySelectorAll: () => [] };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'connectors.js'), 'utf8'), { window: Object.assign(win, { matchMedia: () => ({ matches: false }), Skeleton: { html: (shape, text) => text } }), document, Date });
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
    // A new section: the one above learned that Linear has no sign-in to clear.
    const data = await createConnectorsSection({ host }).load(acc, { force: true });
    const draw = (o) => view.render(v({ data, ...o }));
    const total = data.groups.reduce((n, g) => n + g.rows.length, 0) - 1; // Google Calendar can't be used
    let html = draw();
    assert(html.includes('&lt;img src=x&gt;') && !html.includes('<img src=x>'), 'names are escaped');
    assert(!/\sstyle=|\son[a-z]+=/.test(html), 'no inline styles or scripts');
    assert(/claude\.ai connectors aren(&#39;|')t listed/.test(draw({ data: { ...data, signedIn: false } })));
    assert(view.actions(v({ data })).includes('Discover connectors</button>') && / disabled>/.test(view.actions(v())) && view.actions(v({ error: 'x' })) === '');

    assert(/data-act="connectors-source"/.test(html) && !/data-act="connectors-source"/.test(draw({ data: { ...data, groups: data.groups.slice(0, 1) } })), 'one source: no source filters');
    const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act, id } }) } });
    const table = (h) => h.slice(h.indexOf('<table'), h.indexOf('</table>'));
    const side = (h) => h.slice(h.indexOf('class="sk-side"'));
    const names = (h) => [...h.matchAll(/data-act="connectors-pick"[^>]*>([^<]*)</g)].map((m) => m[1]);
    // The list has a Sign in button on every connector that needs one, and no other button.
    assert.strictEqual(names(html).length, total);
    const inList = [...table(html).matchAll(/data-act="connectors-(login|logout|remove|manage)" data-id="([^"]*)" aria-label="([^"]*)"/g)].map((m) => m[3]);
    assert.deepStrictEqual(inList, ['Sign in to Team: Wiki on claude.ai', 'Sign in: Slack', 'Sign in: mine']);
    // A row shows Sign in or its status, never both; what can't be used isn't shown.
    const rowOf = (h, t) => table(h).split('<tr').find((x) => x.includes(`>${t}</button>`));
    assert(!/cn-state/.test(rowOf(html, 'Slack')) && /cn-state cn-ok/.test(rowOf(html, 'Linear')) && /cn-state cn-bad/.test(rowOf(html, 'down')));
    assert(!rowOf(html, 'Google Calendar') && !/can't be used/.test(html));
    const status = (value) => handlers.change({ target: { dataset: { act: 'connectors-state' }, value } });
    status('needs-auth');
    assert.deepStrictEqual(names(draw()), ['Team: Wiki', 'Slack', 'mine']);
    click('connectors-source', 'plugin');
    assert.deepStrictEqual(names(draw()), ['Slack']);
    const type = (q) => handlers.input({ target: { dataset: { act: 'connectors-search' }, value: q } });
    type('nothing like this <b>');
    html = draw();
    assert(/No connectors match/.test(html) && /no-details/.test(html) && !html.includes('like this <b>'));
    click('connectors-clear');
    type('READ CHANNELS');
    assert.deepStrictEqual(names(draw()), ['Slack'], 'the search reads what a connector is for, too');
    click('connectors-clear');
    assert.strictEqual(names(draw()).length, total);
    // A closed group hides its rows, but never a match.
    click('connectors-group', 'plugin');
    assert(!names(draw()).includes('Slack') && names(draw()).includes('scanner'));
    type('slack');
    assert.deepStrictEqual(names(draw()), ['Slack']);
    click('connectors-clear');
    click('connectors-group', 'plugin');
    // The details open on a click only, and close with a second click or their own button.
    const closed = () => /no-details/.test(draw()) && !/cn-details/.test(draw()) && !/aria-current="true"/.test(draw());
    assert(closed(), 'nothing is picked at first');
    const slack = keyOf('plugin:design:slack');
    click('connectors-pick', slack);
    assert(!closed());
    click('connectors-pick', slack);
    assert(closed());
    click('connectors-pick', slack);
    click('connectors-close');
    assert(closed());
    // The details: what it is, why, and the actions the list leaves out.
    click('connectors-pick', keyOf('plugin:design:slack'));
    assert(/Plugin not signed in/.test(side(draw())) && /own copy of Slack/.test(side(draw())) && /Check on claude\.ai/.test(side(draw())) && /Design plugin/.test(side(draw())));
    click('connectors-pick', keyOf('plugin:design:linear'));
    assert(/connectors-logout/.test(side(draw())) && !/connectors-logout/.test(table(draw())));
    click('connectors-pick', keyOf('down'));
    assert(/Nothing answered at its address/.test(side(draw())) && /Check again/.test(side(draw())) && /connectors-remove/.test(side(draw())));
    // Remove asks first; picking another connector drops the question.
    const key = keyOf('scanner');
    const asks = () => draw().includes('role="alertdialog"');
    click('connectors-pick', key);
    click('connectors-remove', `${key}:d`);
    assert(asks() && posted.length === 0, 'Remove asks first');
    click('connectors-remove-no', key);
    assert(!asks() && posted.length === 0, 'Cancel sends nothing');
    click('connectors-remove', `${key}:d`);
    click('connectors-pick', keyOf('down'));
    click('connectors-pick', key);
    assert(!asks());
    click('connectors-remove', `${key}:d`);
    click('connectors-remove-yes', key);
    click('connectors-login', 'k:d');
    click('connectors-login', 'k');
    click('connectors-manage', 'group');
    assert.deepStrictEqual(posted, [{ type: 'connectors:remove', key }, { type: 'connectors:login', key: 'k' }, { type: 'connectors:login', key: 'k' }, { type: 'connectors:manage' }]);
    // Another account starts without the last one's search and filters.
    type('slack');
    assert.strictEqual(names(draw({ account: { id: 'z', label: 'Z' } })).length, total);
    console.log('PASS the view: every state, search, filters, groups, details, Sign in where needed, Remove confirmed first');
  }

  // ---------- an old list shows at once, the new one follows ----------
  {
    let t = 0;
    let changed = 0;
    let release;
    let out = LIST;
    let code = 0;
    const slow = createConnectorsSection({
      now: () => t,
      host: { ...host, changed: () => changed++, run: async () => (await new Promise((r) => (release = r)), { code, stdout: code ? '' : out, stderr: '' }) },
    });
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const first = slow.load(acc);
    await tick();
    release();
    const one = await first;
    assert.deepStrictEqual([one.checking, one.checkedAt, changed], [false, 0, 0]);
    t = 6 * 60 * 1000;
    out = LIST.replace('scanner:', 'extra: https://x.example/mcp (HTTP) - ✔ Connected\nscanner:');
    const old = await slow.load(acc);
    assert.deepStrictEqual([old.checking, old.checkedAt, old.total], [true, 0, one.total], 'the old list, without waiting');
    assert.strictEqual((await slow.load(acc)).checking, true, 'still without waiting while it checks');
    await tick();
    release();
    await tick();
    assert.strictEqual(changed, 1);
    const fresh = await slow.load(acc);
    assert.deepStrictEqual([fresh.checking, fresh.checkedAt, fresh.total], [false, t, one.total + 1]);
    // A check that fails keeps the list and doesn't start over at once.
    t += 6 * 60 * 1000;
    code = 1;
    await slow.load(acc);
    await tick();
    release();
    await tick();
    assert.deepStrictEqual([changed, (await slow.load(acc)).checking], [2, false]);
    console.log('PASS an old list shows right away while Claude Code checks again, and a failed check does not loop');
  }

  // ---------- the group's whole line opens and closes it ----------
  {
    const handlers = {};
    const win = {};
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'connectors.js'), 'utf8'), { window: Object.assign(win, { matchMedia: () => ({ matches: false }), Skeleton: { html: (shape, text) => text } }), document: { addEventListener: (type, f) => (handlers[type] = f), querySelector: () => null, querySelectorAll: () => [] }, Date });
    const cn = win.DashboardSections.connectors;
    assert.strictEqual(cn.keeps, true, 'only what differs is drawn');
    const sect = createConnectorsSection({ host });
    list = LIST;
    const data = await sect.load(acc);
    const posted = [];
    const draw = () => cn.render({ data, loading: false, error: '', account: { id: 'w', label: 'Work' }, esc: String, icon: () => '', post: (m) => posted.push(m.type) });
    const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act, id } }) } });
    const open = (h) => [...h.matchAll(/data-act="connectors-group" data-id="(\w+)" aria-expanded="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`)[0];
    assert(/<div class="cn-group can" data-act="connectors-head" data-id="claudeai">/.test(draw()));
    assert.strictEqual(open(draw()), 'claudeai true');
    click('connectors-head', 'claudeai');
    assert.strictEqual(open(draw()), 'claudeai false');
    click('connectors-manage', 'group');
    assert.deepStrictEqual([open(draw()), posted], ['claudeai false', ['connectors:manage']], 'Manage on claude.ai leaves the group as it is');
    console.log('PASS a click anywhere on a group\'s line opens or closes it, except Manage on claude.ai');
  }

  // ---------- Discover connectors ----------
  {
    const entry = (name, url, more = {}, meta = {}) => ({ server: { name, remotes: [{ type: 'streamable-http', url }], ...more }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', ...meta } } });
    const rejects = ['http://a.example/mcp', 'https://a.example/mcp?key=1', 'https://a.example/{id}/mcp', 'https://a.example/a&calc', 'https://a.example:8443/mcp', 'https://user@a.example/mcp', 'https://localhost/mcp', 'https://a.example/"x', 'https://a.example/a b', 'https://a.example/%41', '-e', 'file:///etc/passwd'];
    for (const u of rejects) assert.strictEqual(toResult(entry('com.a/x', u)), null, `never offered: ${u}`);
    assert.strictEqual(toResult(entry('com.a/x', 'https://a.example/mcp', { remotes: [{ type: 'streamable-http', url: 'https://a.example/mcp', headers: [{ name: 'Authorization', isRequired: true }] }] })), null, 'one that needs a key first');
    assert.strictEqual(toResult(entry('com.a/x', 'https://a.example/mcp', { remotes: undefined, packages: [{ registryType: 'npm' }] })), null, 'one that runs a program');
    assert.strictEqual(toResult(entry('com.a/x', 'https://a.example/mcp', {}, { status: 'deleted' })), null);
    for (const bad of [null, {}, { server: {} }, { server: { name: 7 } }, entry('no slash', 'https://a.example/mcp')]) assert.strictEqual(toResult(bad), null);
    const own = (n, u) => toResult(entry(n, u)).own;
    assert.deepStrictEqual([own('com.app/mcp', 'https://mcp.app.com/mcp'), own('com.app/mcp', 'https://notapp.com/mcp'), own('uk.co.app/mcp', 'https://evil.co.uk/mcp'), own('io.github.app/mcp', 'https://mcp.github.io/mcp')], [true, false, false, false]);
    assert.deepStrictEqual([toResult(entry('com.app/mcp', 'https://mcp.app.com/mcp')).maker, toResult(entry('io.github.me/app-x', 'https://x.example/mcp')).maker], ['app.com', 'me on GitHub']);
    assert.strictEqual(toResult(entry('com.a/x', 'https://a.example/mcp', { title: '--scope "x" & calc' })).name, 'scope-x-calc', 'the saved name is letters, digits and dashes');

    const asked = [];
    let reply200 = { servers: [entry('io.github.other/app', 'https://other.example/mcp', { title: 'App' }), entry('com.app/mcp', 'https://mcp.app.com/mcp', { description: 'Does <b>things</b>\u202e' }), entry('com.key/app', 'https://k.example/mcp?key=1')] };
    let status = 200;
    const store = createConnectorStore({ fetch: async (u) => (asked.push(u), { status, headers: {}, body: Buffer.from(typeof reply200 === 'string' ? reply200 : JSON.stringify(reply200)) }) });
    calls.length = 0;
    list = LIST;
    answer = reply('Added HTTP MCP server app');
    const s2 = createConnectorsSection({ host, store });
    let d2;
    const dash2 = { load: async (id, force) => (d2 = await s2.load(acc, { force })) };
    const say = (m, a = acc) => s2.onMessage(m, a, dash2);
    await dash2.load('connectors');
    assert.strictEqual(d2.found, null);
    await say({ type: 'connectors:find', q: ' a ' });
    assert.strictEqual(asked.length, 0, 'one letter is not searched');
    await say({ type: 'connectors:find', q: '  app & co ' });
    await say({ type: 'connectors:find', q: 'app' });
    await new Promise((r) => setTimeout(r, 5));
    assert(asked[0].includes('search=app%20%26%20co&') && asked.every((u) => new URL(u).host === 'registry.modelcontextprotocol.io'));
    assert.deepStrictEqual(d2.found.rows.map((r) => `${r.maker} ${r.own}`), ['app.com true', 'other on GitHub false'], "the app's own comes first");
    assert.strictEqual(d2.found.skipped, 1);
    assert.deepStrictEqual(calls, ['mcp list'], 'a search does not check the connectors again');
    // Only a result of the last search can be added, for the account it was made for, with the address kept here.
    await say({ type: 'connectors:add', id: 'com.evil/x', address: 'https://evil.example', url: 'https://evil.example' });
    await say({ type: 'connectors:add', id: 'com.app/mcp' }, { ...acc, id: 'other' });
    assert.deepStrictEqual(calls, ['mcp list']);
    list = LIST.replace('scanner:', 'app: https://mcp.app.com/mcp (HTTP) - ! Needs authentication\nscanner:');
    await say({ type: 'connectors:add', id: 'com.app/mcp', url: 'https://evil.example' });
    assert.strictEqual(calls[1], 'mcp add -s user --transport http app https://mcp.app.com/mcp');
    assert(d2.note.tone === 'ok' && /Select Sign in/.test(d2.note.text));
    assert.deepStrictEqual([d2.found.rows[0].mine.key, d2.found.rows[0].mine.actions.map((a) => a.label), d2.found.rows[1].mine], [keyOf('app'), ['Sign in'], null]);
    const added = d2.found;
    const signs = say({ type: 'connectors:login', key: keyOf('app') });
    await new Promise((r) => setTimeout(r, 5));
    assert.strictEqual(d2.found.rows[0].mine.busy, 'login');
    list = list.replace(/(\napp: .*) - ! Needs authentication/, '$1 - ✔ Connected');
    loginEnds({ code: 0 });
    await signs;
    assert.deepStrictEqual([d2.found.rows[0].mine.label, d2.found.rows[0].mine.actions], ['Connected', []]);
    const joined = d2.found;
    await say({ type: 'connectors:add', id: 'com.app/mcp' });
    assert.strictEqual(calls.filter((c) => c.startsWith('mcp add')).length, 1, 'not added twice');
    list = LIST;
    await dash2.load('connectors', true);
    answer = reply('', 1, 'MCP server app already exists in user config /home/me/SECRET');
    await say({ type: 'connectors:add', id: 'com.app/mcp' });
    assert(d2.note.tone === 'error' && /already has/.test(d2.note.text) && !/SECRET/.test(JSON.stringify(d2)));
    // Another result with the same short name gets its maker's name too, and only that one counts as added.
    list = LIST.replace('scanner:', 'app: https://mcp.app.com/mcp (HTTP) - ✔ Connected\nscanner:');
    await dash2.load('connectors', true);
    answer = reply('Added');
    await say({ type: 'connectors:add', id: 'io.github.other/app' });
    assert.strictEqual(calls.filter((c) => c.startsWith('mcp add')).pop(), 'mcp add -s user --transport http app-other https://other.example/mcp');
    list = list.replace('scanner:', 'app-other: https://other.example/mcp (HTTP) - ! Needs authentication\nscanner:');
    await dash2.load('connectors', true);
    assert.deepStrictEqual(d2.found.rows.map((r) => r.mine && r.mine.label), ['Connected', 'Needs sign-in']);
    list = LIST;
    await dash2.load('connectors', true);
    const found = d2.found;
    for (const [st, body, re] of [[429, '{}', /limiting/], [500, '{}', /Couldn't reach/], [200, 'nope', /Couldn't reach/], [200, '{"servers":5}', /Couldn't reach/]]) {
      status = st;
      reply200 = body;
      await say({ type: 'connectors:find', q: 'app' });
      assert(d2.found.state === 'error' && re.test(d2.found.error));
    }

    // claude.ai's own come first, also when the registry can't be reached, and are never added from here.
    const before = calls.length;
    await say({ type: 'connectors:find', q: 'gmail' });
    assert.deepStrictEqual([d2.found.state, d2.found.first.map((r) => [r.id, r.mine.label])], ['error', [['claude.ai Gmail', 'Connected']]]);
    const gmail = d2.found;
    await say({ type: 'connectors:find', q: 'slack' });
    assert.deepStrictEqual(d2.found.first.map((r) => [r.title, r.mine]), [['Slack', null]], "a plugin's copy isn't the one on claude.ai");
    const slack = d2.found;
    await say({ type: 'connectors:add', id: 'claude.ai Slack' });
    assert.strictEqual(calls.length, before);

    // From claude.ai: everything in the list, and the registry isn't asked.
    const asks = asked.length;
    await say({ type: 'connectors:find', all: true });
    assert.deepStrictEqual([d2.found.state, d2.found.all, d2.found.q, d2.found.rows.length, d2.found.first.map((r) => r.title).join()], ['done', true, '', 0, ON_CLAUDE.map(([t]) => t).join()]);
    assert(d2.found.first.every((r) => r.img && r.about) && d2.found.first.find((r) => r.title === 'Gmail').mine.label === 'Connected');
    const all = d2.found;
    assert.strictEqual(asked.length, asks);
    await say({ type: 'connectors:find', all: 'yes' });
    assert.strictEqual(d2.found, null);

    // The tab.
    const handlers = {};
    const win = {};
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'media', 'connectors.js'), 'utf8'), { window: Object.assign(win, { matchMedia: () => ({ matches: false }), Skeleton: { html: (shape, text) => text } }), document: { addEventListener: (t, f) => (handlers[t] = f), querySelector: () => null, querySelectorAll: () => [] }, Date });
    const posted = [];
    const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const draw = (o) => win.DashboardSections.connectors.render({ data: { ...d2, note: undefined, found: null, ...o }, loading: false, error: '', account: { id: 'w', label: 'Work' }, esc, icon: () => '', nudge: (sel) => nudged.push(sel), post: (m) => posted.push(JSON.parse(JSON.stringify(m))) });
    const nudged = [];
    const click = (act, id) => handlers.click({ target: { closest: () => ({ dataset: { act, id } }) } });
    draw();
    click('connectors-new');
    assert(/>Discover connectors<\/button>/.test(win.DashboardSections.connectors.actions({ data: {}, account: {}, icon: () => '' })), 'the button stays on the tab it opens');
    assert.strictEqual(nudged.length, 0);
    click('connectors-new');
    assert.deepStrictEqual(nudged, ['[data-act="connectors-find"]'], 'on its own tab it points at the search box');
    assert.strictEqual((draw().match(/connectors-quick/g) || []).length, 10);
    assert(/dc-art[\s\S]*Find a connector for Claude/.test(draw()) && !/dc-art/.test(draw({ found })), 'the picture shows until a search');
    click('connectors-quick', 'Notion');
    assert(/Searching/.test(draw({ found: { ...found, state: 'loading', rows: [] } })) && /Try again/.test(draw({ found: { ...found, state: 'error', error: 'x', rows: [] } })));
    let html = draw({ found });
    assert(/no-details/.test(html) && !/cn-details/.test(html), 'a search opens no details');
    click('connectors-result', 'com.app/mcp');
    html = draw({ found });
    assert(html.includes('&lt;b&gt;things') && !html.includes('<b>things') && !/\sstyle=|\son[a-z]+=/.test(html) && !html.includes('\u202e'));
    assert(/https:\/\/mcp\.app\.com\/mcp/.test(html) && /app\.com/.test(html));
    assert(!/isn't on its maker/.test(html));
    // After Add: Sign in in the row and in the details, then its status.
    const signIns = (h) => (h.match(/data-act="connectors-login"/g) || []).length;
    assert.deepStrictEqual([signIns(draw({ found: added })), signIns(draw({ found: joined })), (draw({ found: joined }).match(/cn-state cn-ok/g) || []).length], [2, 0, 2]);
    click('connectors-result', 'io.github.other/app');
    assert(/isn't on its maker/.test(draw({ found })), 'an address elsewhere is pointed out');
    click('connectors-add', 'com.app/mcp');
    assert(/role="alertdialog"/.test(draw({ found })), 'Add asks first');
    click('connectors-add-no', 'com.app/mcp');
    assert(!/role="alertdialog"/.test(draw({ found })));
    click('connectors-add', 'com.app/mcp');
    click('connectors-add-yes', 'com.app/mcp');
    assert.deepStrictEqual(posted, [{ type: 'connectors:find', q: 'Notion' }, { type: 'connectors:add', id: 'com.app/mcp' }]);
    let h = draw({ found: slack });
    assert(h.includes(`<img src="${appIcon('slack')}" alt="">`), "claude.ai's own show the app's picture");
    assert(!/<img/.test(draw({ found: null })), 'quick searches are words only');
    assert(/On claude\.ai/.test(h) && /Add on claude\.ai<\/button>/.test(h) && /Couldn&#39;t reach/.test(h) && !/data-act="connectors-add"/.test(h));
    click('connectors-result', 'claude.ai Slack');
    assert(/You add it on claude\.ai/.test(draw({ found: slack })));
    click('connectors-result', 'claude.ai Gmail');
    h = draw({ found: gmail });
    assert(/Manage on claude\.ai<\/button>/.test(h) && !/Add on claude\.ai/.test(h), 'already there: its status');
    h = draw({ found: { ...slack, state: 'done', rows: found.rows } });
    assert(h.indexOf('claude.ai Slack') < h.indexOf('com.app/mcp') && /3 results/.test(h));
    // From claude.ai opens the whole list; Back to quick searches closes it.
    posted.length = 0;
    assert(/data-act="connectors-all"[^>]*>From claude\.ai</.test(draw()));
    click('connectors-all');
    h = draw({ found: all });
    assert(h.includes(`${ON_CLAUDE.length} connectors from claude.ai`) && /See all on claude\.ai/.test(h) && !/results? for/.test(h) && /data-act="connectors-find"[^>]*value=""/.test(h));
    click('connectors-back');
    assert.deepStrictEqual(posted, [{ type: 'connectors:find', all: true }, { type: 'connectors:find', q: '' }]);
    // A search that found nothing is gone after leaving the tab; an emptied box stays empty.
    const finds = () => posted.splice(0).filter((m) => m.type === 'connectors:find').map((m) => m.q);
    const box = (html) => /data-act="connectors-find"[^>]*value="([^"]*)"/.exec(html)[1];
    const type = (value) => handlers.input({ target: { value, dataset: { act: 'connectors-find' } } });
    const none = () => ({ found: { ...found, q: 'zzz', state: 'done', first: [], rows: [] } });
    finds();
    type('zzz');
    assert(/No connectors for/.test(draw(none())));
    click('connectors-tab', 'mine');
    assert.deepStrictEqual(finds(), ['']);
    click('connectors-tab', 'discover');
    assert(box(draw()) === '' && /dc-art/.test(draw()));
    type('app');
    draw({ found });
    click('connectors-tab', 'mine');
    click('connectors-tab', 'discover');
    assert(finds().length === 0 && box(draw({ found })) === 'app', 'results stay');
    type('');
    assert.deepStrictEqual(finds(), ['']);
    assert.strictEqual(box(draw({ found })), '', 'the last word is not put back');
    list = LIST;
    console.log('PASS Discover connectors: safe addresses only, who made it, Add asked first and only from the last search');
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
if(a[0]==='mcp'||a[0]==='plugin')fs.appendFileSync(${JSON.stringify(LOG)},JSON.stringify({a,cwd:process.cwd(),empty:!fs.readdirSync('.').length,mode:fs.statSync('.').mode&0o777,dir:process.env.CLAUDE_CONFIG_DIR||''})+'\\n');
if(a[0]==='plugin')process.stdout.write(JSON.stringify([{id:'cc-words@builtin',displayName:'Words',enabled:true}]));
else if(a[1]==='list')process.stdout.write(${JSON.stringify(LIST)});
`
  );
  fs.chmodSync(FAKE, 0o755);
  fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'a@example.com', accountUuid: 'u' } }));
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
  await commands.get('claudeMultiAccount.openDashboard')('connectors');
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
  // The Plugins section, from the same menu.
  await panel.receive({ type: 'nav', id: 'plugins' });
  const words = () => [...panel.sent].reverse().find((x) => x.type === 'section' && x.id === 'plugins' && x.data && x.data.groups.length);
  for (let i = 0; i < 400 && !words(); i++) await new Promise((r) => setTimeout(r, 25));
  assert.strictEqual(words().data.groups[0].rows[0].title, 'Words');
  assert.strictEqual(words().data.project.trusted, false);
  c = log().pop();
  assert.deepStrictEqual([c.a, c.empty, c.dir], [['plugin', 'list', '--json'], true, ''], 'asked in an empty private folder too');
  console.log('PASS Plugins opens in the extension');
  fs.rmSync(T, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
