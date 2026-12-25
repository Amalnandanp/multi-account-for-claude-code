// Connectors section of the dashboard: what the picked account is connected to, from `claude mcp list` (read by
// src/connectors.js), in three groups: From claude.ai, From plugins and Added by you. Buttons send a connector's `key`,
// looked up in the last list read for that account; names, addresses and commands never come from the webview, and only
// readable names and statuses go to it.
//
//   Manage on claude.ai  opens MANAGE_URL; disconnecting there removes it everywhere. A claude.ai connector that needs a
//                        sign-in has the same action, called Sign in: it is connected on that page
//   Sign in              `claude mcp login <name>`, in a terminal: Claude Code refuses to start it without one
//   Sign out             `claude mcp logout <name>`, which clears the saved sign-in
//   Remove               `claude mcp remove -s user <name>`, after the view asked
//   Add                  `claude mcp add -s user --transport <http|sse> <name> <address>`, for a result of the last search
//                        (src/connector-store.js), after the view showed the address and asked
//
// Every command runs in a new empty folder (host.run, host.login). Claude Code doesn't trust that folder, so the list
// starts no local program and a project's own connectors are not part of it. Run: npm test
'use strict';
const crypto = require('crypto');
const { parseList, readable, words, serviceOf, SAFE_NAME } = require('./connectors');
const { appIcon } = require('./app-icons');
const { createConnectorStore, shortName } = require('./connector-store');

/** The claude.ai page that lists your connectors (the address Claude Code itself gives for them). */
const MANAGE_URL = 'https://claude.ai/customize/connectors';
/** A list is checked again after this long when the section opens; Refresh always checks. */
const KEEP_MS = 5 * 60000;
const LIST_TIMEOUT_MS = 90000;

const GROUPS = [
  ['claudeai', 'From claude.ai', 'Connected in your claude.ai account. Claude uses them on every device you sign in to.'],
  ['plugin', 'From plugins', 'These come with plugins you installed in Claude Code. To lose them, remove the plugin on claude.ai if you added it there, otherwise with /plugin in Claude Code.'],
  ['added', 'Added by you', "Saved in this account's Claude Code settings, so it has them in every project."],
];
const STATUS = {
  connected: ['Connected', 'ok', ''],
  available: ['Available', 'open', "Google's server answers without a sign-in, so Claude Code can't tell if you are signed in."],
  partial: ['Connected', 'warn', "It's connected, but Claude Code couldn't read its tools."],
  'needs-auth': ['Needs sign-in', 'todo', 'Claude can use it once you sign in.'],
  'not-configured': ['Not configured', 'off', "Its plugin doesn't give it an address, so there is nothing to connect to yet."],
  'not-checked': ['Not checked', 'off', "It's a program on this computer. Claude Code starts those only in folders you trust, so it isn't started just for this list. It can still work in your projects."],
  disabled: ['Turned off', 'off', 'Turned off in Claude Code. Turn it on again with /mcp.'],
  failed: ['Failed', 'bad', "Claude Code couldn't connect to it."],
  unknown: ['Unknown', 'off', "Claude Code gave a status this version of Account Hub doesn't know. Use /mcp in Claude Code to see it."],
};
const FAIL_TEXT = {
  ECONNREFUSED: 'Nothing answered at its address.',
  ENOTFOUND: "Its address wasn't found. Check your internet connection.",
  ETIMEDOUT: 'It took too long to answer.',
  ENOENT: "Its program wasn't found on this computer.",
  CONNECTION_CLOSED: 'It closed the connection before it was ready.',
  NOT_FOUND: 'There is no connector at its address.',
};

const keyOf = (name) => crypto.createHash('sha256').update(name).digest('hex').slice(0, 16);

/** What people use the best-known connectors for, in a few words. Claude Code gives no description. */
const ABOUT = {
  airtable: 'Read and update bases',
  asana: 'Read and update tasks',
  atlassian: 'Work with Jira and Confluence',
  box: 'Find and read your files',
  canva: 'Find and create designs',
  'claude data': 'Work with dashboards in Claude',
  'claude docs': 'Work with documents in Claude',
  clickup: 'Read and update tasks',
  cloudflare: 'Work with your Cloudflare account',
  exa: 'Search the web',
  figma: 'Read and edit designs',
  github: 'Work with repositories, issues and pull requests',
  gitlab: 'Work with projects and merge requests',
  gmail: 'Read, search and draft emails',
  'google calendar': 'See and create events',
  'google docs': 'Read and write documents',
  'google drive': 'Find and read your files',
  'google sheets': 'Read and edit spreadsheets',
  'google slides': 'Read and edit presentations',
  hubspot: 'Look up contacts and deals',
  intercom: 'Read customer conversations',
  linear: 'Read and update issues',
  meetings: 'Look up your meetings',
  'monday.com': 'Read and update boards',
  notion: 'Search and edit pages',
  paypal: 'Work with payments and invoices',
  sentry: 'Look into errors',
  slack: 'Read channels and send messages',
  stripe: 'Work with payments and customers',
  supabase: 'Work with databases and projects',
  vercel: 'Look into projects and deployments',
  webflow: 'Edit sites and their content',
  xobin: 'Work with hiring tests',
  zapier: 'Run actions in other apps',
  'zoho crm': 'Work with leads, contacts and deals',
};

/**
 * Well-known connectors claude.ai offers, with other words people search for. Several (Google's) are not in the MCP
 * Registry, so Discover connectors shows a match first: otherwise only other makers' connectors would come up.
 */
const ON_CLAUDE = [
  ['Airtable'], ['Asana'], ['Atlassian', 'jira confluence'], ['Box'], ['Canva'], ['ClickUp'], ['Cloudflare'], ['Exa'], ['Figma'],
  ['Gmail', 'google mail email'], ['Google Calendar'], ['Google Docs'], ['Google Drive'], ['Google Sheets'], ['Google Slides'],
  ['HubSpot'], ['Intercom'], ['Linear'], ['monday.com'], ['Notion'], ['PayPal'], ['Sentry'], ['Slack'], ['Stripe'], ['Supabase'],
  ['Vercel'], ['Webflow'], ['Zapier'],
];
/** The titles a search means: every word starts a word of the title or its other words, or the search holds the title. */
function onClaude(q) {
  const parts = (t) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const asked = parts(q);
  if (!asked.length) return [];
  return ON_CLAUDE.filter(([title, more = '']) => {
    const name = parts(title);
    const all = [...name, ...parts(more)];
    return asked.every((w) => all.some((x) => x.startsWith(w))) || name.every((w) => asked.includes(w));
  }).map(([title]) => title);
}

/**
 * Everything a connector offers, as [{ act, label }], the one to do next first. Signing in to a claude.ai connector
 * happens on claude.ai, so it is `manage` there. noSignIn: connected, and known to have no sign-in to clear.
 */
function actionsOf(s, noSignIn) {
  const manage = { act: 'manage', label: 'Manage on claude.ai' };
  if (s.group === 'claudeai') return s.status === 'needs-auth' ? [{ act: 'manage', label: 'Sign in' }] : [manage];
  if (!SAFE_NAME.test(s.name)) return [];
  const list = [];
  if (s.transport === 'web' && s.status === 'needs-auth') list.push({ act: 'login', label: 'Sign in' });
  if (s.group === 'plugin' && s.transport === 'web' && (s.status === 'connected' || s.status === 'partial') && !noSignIn) list.push({ act: 'logout', label: 'Sign out' });
  if (s.group === 'added') list.push({ act: 'remove', label: 'Remove' });
  return list;
}

/**
 * Claude Code leaves a claude.ai connector out of its list when a plugin brings the same one. These are the titles (lower
 * case) it has had connected through claude.ai, from the names it keeps; a name can end in the start of the connector's id.
 */
const everTitles = (names) =>
  new Set([].concat(names || []).filter((n) => typeof n === 'string' && n.startsWith('claude.ai ')).map((n) => n.slice(10).replace(/ [0-9a-f]{8}$/, '').toLowerCase()));

/** What the view shows for one connector. */
function toRow(s, { icons = {}, claudeIcon = '', busy = '', noSignIn = false } = {}) {
  const { title, plugin } = readable(s.name);
  const shown = s.open && s.status === 'connected' ? 'available' : s.status;
  const [label, tone, tip] = STATUS[shown] || STATUS.unknown;
  let reason = s.status === 'failed' ? FAIL_TEXT[s.reason] || tip : tip;
  if (s.group === 'claudeai' && s.status === 'needs-auth') reason = 'You sign in to it on claude.ai. When you are done there, select Refresh here.';
  if (s.group === 'claudeai' && shown === 'available') reason = `${tip} Check your sign-in on claude.ai.`;
  const type = s.transport === 'local' ? 'Program on this computer' : s.transport === 'web' ? 'Web address' : '';
  const from = s.group === 'claudeai' ? 'claude.ai' : s.group === 'plugin' ? `${words(plugin)} plugin` : 'Added by you';
  // A name someone typed can be anything, so a connector they added is described only when its address is a known service's.
  const known = s.group === 'added' ? s.service || '' : title.toLowerCase();
  const about = Object.prototype.hasOwnProperty.call(ABOUT, known) ? ABOUT[known] : '';
  const state = s.status === 'partial' ? 'connected' : Object.prototype.hasOwnProperty.call(STATUS, shown) ? shown : 'unknown';
  // The app's own picture: by name only for claude.ai's own, else only when the address is that app's.
  const app = appIcon(s.group === 'claudeai' ? title : s.service);
  const img = app || (s.group === 'claudeai' ? claudeIcon : s.group === 'plugin' ? (icons[plugin] === 'claude' ? claudeIcon : icons[plugin] || '') : '');
  const symbol = s.group === 'claudeai' ? 'cloud' : s.group === 'added' ? (s.transport === 'local' ? 'terminal' : 'plug') : '';
  return { key: keyOf(s.name), group: s.group, title, from, about, type, img, symbol, state, label, tone, reason, actions: actionsOf(s, noSignIn), busy };
}

const oldCli = (r) => /unknown command|unknown option|too many arguments/i.test(`${r.stderr}${r.stdout}`);

/**
 * host: {
 *   run(acc, args, { timeout })   runs `claude <args>` for the account in a new empty folder: { code, stdout, stderr,
 *                                 timedOut? }, or undefined without Claude Code
 *   login(acc, name, title)       runs `claude mcp login <name>` in a terminal, resolves { code } when it ends (code
 *                                 undefined: closed by hand)
 *   everConnected?(acc)           names of connectors Claude Code has seen connected through claude.ai
 *   changed?()                    draws the section again: a list read in the background is ready
 *   signedIn(acc), openUrl(url), claudeIcon?() (data: URI), pluginIcons?(acc) ({ <plugin>: data: URI or 'claude' })
 * }
 */
function createConnectorsSection({ host, now = Date.now, store = createConnectorStore() }) {
  /** The search of Discover connectors, for the account it was made for: { account, q, state, rows, skipped, error }; all: the From claude.ai list. */
  let found = null;
  let searchSeq = 0;
  /** `<account>\n<result id>` -> the name it was added under. Results can share a short name, so the name alone doesn't say which one was added. */
  const addedAs = new Map();
  /** The result being added now, one at a time. */
  let adding = '';
  /** Account id and folder -> { at, servers, unread, icons, claudeIcon }. */
  const lists = new Map();
  const reading = new Map();
  /** `<account>\n<key>` -> 'login' | 'logout' | 'remove' while it runs. */
  const busy = new Map();
  /** Connected without a sign-in of their own (found out by Sign out), so the button doesn't come back. */
  const noSignIn = new Set();
  /** Account id -> the note after an action, sent once. */
  const notes = new Map();
  let noteSeq = 0;
  const idOf = (acc) => `${acc.id}\n${acc.folder || acc.configDir || ''}`;

  async function read(acc) {
    const r = await host.run(acc, ['mcp', 'list'], { timeout: LIST_TIMEOUT_MS });
    if (!r) throw new Error("Claude Code wasn't found. Install it, or set its path in Settings, then try again.");
    if (r.timedOut) throw new Error('Claude Code took too long to check the connectors. Try again.');
    const list = parseList(r.stdout);
    if (r.code !== 0 || !list.ok) {
      throw new Error(oldCli(r) ? 'This version of Claude Code can’t list connectors. Update Claude Code, then try again.' : "Claude Code couldn't list this account's connectors. Try again, or use /mcp in Claude Code.");
    }
    const [icons, claudeIcon] = await Promise.all([
      host.pluginIcons ? Promise.resolve(host.pluginIcons(acc)).catch(() => ({})) : {},
      host.claudeIcon ? Promise.resolve(host.claudeIcon()).catch(() => '') : '',
    ]);
    return { at: now(), servers: list.servers, unread: list.unread, icons, claudeIcon };
  }

  /** The account's list: the one kept, or a new one. Calls that come while one is read share it. */
  function listOf(acc, force) {
    const id = idOf(acc);
    const kept = lists.get(id);
    if (reading.has(id)) return kept && !force && host.changed ? Promise.resolve(kept) : reading.get(id);
    if (kept && !force && now() - Math.max(kept.at, kept.used || 0) < KEEP_MS) return Promise.resolve(kept);
    // An old list shows right away while Claude Code checks again; changed() then draws the new one.
    const behind = !!kept && !force && !!host.changed;
    const p = read(acc).then(
      (l) => {
        // A change made meanwhile forgets this read (forget()), so an old answer never replaces a newer one.
        if (reading.get(id) === p) {
          reading.delete(id);
          lists.set(id, l);
          if (behind) host.changed();
        }
        return l;
      },
      (e) => {
        if (reading.get(id) === p) {
          reading.delete(id);
          if (behind) {
            kept.used = now(); // tried: not again for a while
            host.changed();
          }
        }
        if (behind) return kept;
        throw e;
      }
    );
    reading.set(id, p);
    return behind ? Promise.resolve(kept) : p;
  }
  function forget(acc) {
    lists.delete(idOf(acc));
    reading.delete(idOf(acc));
  }

  const note = (acc, tone, text) => notes.set(acc.id, { id: ++noteSeq, tone, text });
  const redraw = (dash, force) => (dash && typeof dash.load === 'function' ? dash.load('connectors', force) : undefined);

  /** Runs one action with its row marked busy, reads the list again, then lets `say` word the result from it. */
  async function act(kind, s, acc, dash, run, say) {
    const id = `${idOf(acc)}\n${keyOf(s.name)}`;
    if (busy.has(id)) return;
    busy.set(id, kind);
    redraw(dash);
    let result;
    let after = null;
    try {
      result = await Promise.resolve()
        .then(run)
        .catch(() => undefined);
      forget(acc);
      after = await listOf(acc, true).catch(() => null);
    } finally {
      busy.delete(id);
    }
    say(result, after && (after.servers.find((x) => x.name === s.name) || null), !!after);
    return redraw(dash);
  }

  const isOn = (s) => !!s && (s.status === 'connected' || s.status === 'partial');

  function login(s, acc, dash) {
    const { title } = readable(s.name);
    return act('login', s, acc, dash, () => host.login(acc, s.name, title), (r, after) => {
      if (isOn(after)) {
        noSignIn.delete(`${idOf(acc)}\n${s.name}`);
        return note(acc, 'ok', `${title} is connected. Claude Code sessions you start from now on can use it.`);
      }
      if (!r) return note(acc, 'error', "Claude Code wasn't found, so the sign-in couldn't start.");
      if (r.code === 0) return note(acc, 'warn', `The sign-in to ${title} finished, but it isn't connected yet. Select Refresh to check again.`);
      note(acc, 'warn', `The sign-in to ${title} wasn't finished. If the terminal showed an error about the command, update Claude Code.`);
    });
  }

  function logout(s, acc, dash) {
    const { title } = readable(s.name);
    return act('logout', s, acc, dash, () => host.run(acc, ['mcp', 'logout', s.name], {}), (r, after) => {
      if (r && r.code === 0 && !isOn(after)) return note(acc, 'ok', `Signed out of ${title}. Sessions already open may keep using it until you start a new one.`);
      if (r && (r.code === 0 || /doesn't use OAuth/i.test(r.stderr + r.stdout))) {
        noSignIn.add(`${idOf(acc)}\n${s.name}`);
        return note(acc, 'info', `${title} is still connected: it works without a sign-in saved in Claude Code, so there was none to clear. To stop using it, turn off its plugin with /plugin in Claude Code.`);
      }
      note(acc, 'error', failed(r, `Couldn't sign out of ${title}.`));
    });
  }

  function remove(s, acc, dash) {
    const { title } = readable(s.name);
    return act('remove', s, acc, dash, () => host.run(acc, ['mcp', 'remove', '-s', 'user', s.name], {}), (r, after, read) => {
      if (r && r.code === 0 && !(read && after)) return note(acc, 'ok', `Removed ${title} from this account. Sessions already open may keep using it until you start a new one.`);
      if (r && r.code === 0) return note(acc, 'warn', `Removed ${title} from this account's settings, but Claude Code still gets it from somewhere else, such as your organization.`);
      if (r && /in user scope/i.test(r.stderr + r.stdout)) return note(acc, 'error', `${title} isn't in this account's own settings, so it can't be removed here. Your organization may have set it up.`);
      note(acc, 'error', failed(r, `Couldn't remove ${title}.`));
    });
  }

  /** Everything in ON_CLAUDE, without a search: nothing is asked from the internet. */
  function findAll(acc, dash) {
    searchSeq++;
    const kept = lists.get(idOf(acc));
    if (kept) kept.used = now();
    found = { account: acc.id, q: '', all: true, state: 'done', rows: [], skipped: 0, error: '' };
    return redraw(dash);
  }

  /** Searches the registry. The list of connectors that is shown stays: only the search changed. */
  async function find(q, acc, dash) {
    const words = typeof q === 'string' ? q.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
    const mine = ++searchSeq;
    const kept = lists.get(idOf(acc));
    if (kept) kept.used = now();
    found = words.length < 2 ? null : { account: acc.id, q: words, state: 'loading', rows: [], skipped: 0, error: '' };
    redraw(dash);
    if (!found) return;
    let next;
    try {
      next = { ...found, state: 'done', ...(await store.search(words)) };
    } catch (e) {
      next = { ...found, state: 'error', error: e && e.reason === 'limit' ? 'The MCP Registry is limiting requests from this computer. Try again in a while.' : "Couldn't reach the MCP Registry. Check your internet connection and try again." };
    }
    if (mine !== searchSeq) return;
    found = next;
    return redraw(dash);
  }

  /** Adds a result to the account's own settings. The address comes from the search kept here, never from the webview. */
  function add(x, name, acc, dash) {
    const s = { name };
    return act('add', s, acc, dash, () => host.run(acc, ['mcp', 'add', '-s', 'user', '--transport', x.transport, name, x.url], {}), (r, after, read) => {
      if (r && r.code === 0) addedAs.set(`${idOf(acc)}\n${x.id}`, name);
      if (r && r.code === 0 && after) return note(acc, 'ok', after.status === 'needs-auth' ? `Added ${x.title}. Select Sign in, and Claude can use it.` : `Added ${x.title}. Claude Code sessions you start from now on can use it.`);
      if (r && r.code === 0 && !read) return note(acc, 'warn', `Added ${x.title}, but the list couldn't be read again. Select Refresh.`);
      if (r && /already exists/i.test(r.stderr + r.stdout)) return note(acc, 'error', `This account already has a connector called ${name}.`);
      note(acc, 'error', failed(r, `Couldn't add ${x.title}.`));
    });
  }

  /** What Discover connectors shows, or null before a search. */
  function foundData(acc, rows, claudeIcon) {
    if (!found || found.account !== acc.id) return null;
    // Once added it is one of the account's own: the row and details then offer its Sign in, or show its status.
    const mine = new Map(rows.filter((r) => r.group === 'added').map((r) => [r.title, { key: r.key, title: r.title, state: r.state, label: r.label, tone: r.tone, reason: r.reason, actions: r.actions.filter((a) => a.act === 'login'), busy: r.busy }]));
    const titles = new Set(rows.map((r) => r.title.toLowerCase()));
    // claude.ai's own first: added there, never here. One already in the list shows its status.
    const there = new Map(rows.filter((r) => r.group === 'claudeai').map((r) => [r.title.toLowerCase(), r]));
    const first = found.state === 'loading' ? [] : (found.all ? ON_CLAUDE.map(([title]) => title) : onClaude(found.q)).map((title) => {
      const r = there.get(title.toLowerCase());
      return { id: `claude.ai ${title}`, title, about: ABOUT[title.toLowerCase()], claude: true, img: appIcon(title) || claudeIcon, mine: r ? { key: r.key, title, state: r.state, label: r.label, tone: r.tone, reason: r.reason, actions: r.actions.filter((a) => a.label === 'Sign in'), busy: '' } : null };
    });
    return {
      ...found,
      first,
      rows: found.rows.map((x) => ({ id: x.id, title: x.title, about: x.about, maker: x.maker, own: x.own, address: x.url, img: x.own ? appIcon(serviceOf(x.url)) : '', mine: mine.get(addedAs.get(`${idOf(acc)}\n${x.id}`)) || null, have: titles.has(x.title.toLowerCase()) || titles.has(x.name), busy: adding === `${idOf(acc)}\n${x.id}` ? 'add' : '' })),
    };
  }

  /** Claude Code's own words can hold paths and addresses, so they are not shown. */
  function failed(r, text) {
    if (!r) return `${text} Claude Code wasn't found.`;
    if (oldCli(r)) return `${text} Update Claude Code, then try again.`;
    return `${text} Try again, or use /mcp in Claude Code.`;
  }

  return {
    async load(acc, { force } = {}) {
      if (force) notes.delete(acc.id); // Refresh: the last action's note has been read
      const list = await listOf(acc, force);
      const prefix = idOf(acc);
      const rows = list.servers.map((s) =>
        toRow(s, { icons: list.icons, claudeIcon: list.claudeIcon, busy: busy.get(`${prefix}\n${keyOf(s.name)}`) || '', noSignIn: noSignIn.has(`${prefix}\n${s.name}`) })
      );
      const listed = new Set(rows.filter((r) => r.group === 'claudeai').map((r) => r.title.toLowerCase()));
      const ever = everTitles(host.everConnected && host.everConnected(acc));
      for (const r of rows) {
        r.maybeClaudeai = r.group === 'plugin' && ever.has(r.title.toLowerCase()) && !listed.has(r.title.toLowerCase());
        // The one from claude.ai can be connected while the plugin's own copy isn't, so say which one this is.
        if (r.maybeClaudeai && r.state === 'needs-auth') r.label = 'Plugin not signed in';
      }
      const data = {
        signedIn: !!host.signedIn(acc),
        checkedAt: list.at,
        checking: reading.has(prefix),
        total: rows.length,
        unread: list.unread,
        groups: GROUPS.map(([id, title, tip]) => ({ id, title, tip, rows: rows.filter((r) => r.group === id) })).filter((g) => g.rows.length),
      };
      data.found = foundData(acc, rows, list.claudeIcon);
      const n = notes.get(acc.id);
      if (n) data.note = n;
      return data;
    },
    async onMessage(m, acc, dash) {
      if (m.type === 'connectors:manage') return host.openUrl(MANAGE_URL);
      if (m.type === 'connectors:note-close') {
        notes.delete(acc.id);
        return;
      }
      if (m.type === 'connectors:find') return m.all === true ? findAll(acc, dash) : find(m.q, acc, dash);
      if (m.type === 'connectors:add') {
        const x = found && found.account === acc.id && found.rows.find((r) => r.id === m.id);
        const list = lists.get(idOf(acc));
        if (!x || !list || adding) return;
        const id = `${idOf(acc)}\n${x.id}`;
        const taken = (n) => list.servers.some((s) => s.name === n);
        if (addedAs.has(id) && taken(addedAs.get(id))) return;
        // The short name is taken by another connector: its maker is added, then a number.
        let name = x.name;
        for (let i = 1; taken(name) && i < 20; i++) name = i === 1 ? shortName(`${x.name} ${x.maker.replace(/ on GitHub$/, '')}`) : `${x.name}-${i}`;
        notes.delete(acc.id);
        adding = id;
        try {
          return await add(x, name, acc, dash);
        } finally {
          adding = '';
          await redraw(dash);
        }
      }
      const kind = { 'connectors:login': 'login', 'connectors:logout': 'logout', 'connectors:remove': 'remove' }[m.type];
      const list = lists.get(idOf(acc));
      if (!kind || !list || typeof m.key !== 'string') return;
      const s = list.servers.find((x) => keyOf(x.name) === m.key);
      // Only what the connector offers: a stale page can't remove a plugin's connector or sign in to a claude.ai one.
      if (!s || !actionsOf(s, noSignIn.has(`${idOf(acc)}\n${s.name}`)).some((a) => a.act === kind)) return;
      notes.delete(acc.id);
      return { login, logout, remove }[kind](s, acc, dash);
    },
    /** A plugin came, went or changed, and its connectors with it: every list is read again when it shows. */
    invalidate() {
      lists.clear();
      reading.clear();
    },
    /** The dashboard tab closed: check again when it opens. */
    onClose() {
      lists.clear();
      notes.clear();
      found = null;
      searchSeq++;
    },
  };
}

module.exports = { createConnectorsSection, toRow, onClaude, ON_CLAUDE, actionsOf, keyOf, MANAGE_URL };
