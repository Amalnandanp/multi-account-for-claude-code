// Plugins section of the dashboard. My plugins: what the picked account has, read from its folder (src/skills.js) and,
// for the plugins built into Claude Code, from `claude plugin list`. Discover plugins: a search of the plugins Claude Code
// can install (src/plugins.js), which Claude Code keeps itself. Buttons send a plugin's `key` or a result's `id`, looked up
// here; a path or an address never comes from the webview or goes to it.
//
//   Turn on, Turn off, Update, Uninstall, Install   `claude plugin …` for that account (uninstalling keeps saved data)
//   Manage on claude.ai                             opens MANAGE_URL, for plugins that come from there
//
// Opening a result's details reads its file list on GitHub to say what it holds, unless skills.sh and GitHub are turned off
// in Discover skills. Run: npm test
'use strict';
const crypto = require('crypto');
const { words } = require('./connectors');
const { projectName } = require('./project-name');
const { appIcon } = require('./app-icons');
const { byClaude, PLUGIN_FAIL } = require('./discover');
const { searchPlugins, PLUGIN_ID, SCOPES } = require('./plugins');

/** The claude.ai page that lists your plugins (the address Claude Code itself gives for them). */
const MANAGE_URL = 'https://claude.ai/customize/plugins';
const KEEP_MS = 5 * 60000;
/** Results shown at first, and added by Show more. */
const PAGE = 30;
const OFFICIAL = 'claude-plugins-official';

const GROUPS = [
  ['claudeai', 'From claude.ai', 'Added in your claude.ai account. You turn them off or remove them there.'],
  ['added', 'Installed here', 'Installed in Claude Code for this account, or for the project that is open.'],
  ['company', 'From your organization', 'Your organization set these up, so only it can change them.'],
  ['builtin', 'Built into Claude Code', "These come with Claude Code itself. Most people never need to change them."],
];

/** What the built-in ones do, in plain words; Claude Code's own descriptions are written for plugin makers. */
const BUILT_IN = {
  'cc-plugin-agents-md@builtin': "Claude reads a project's AGENTS.md file as its instructions when the project has no CLAUDE.md.",
  'cc-plugin-flag-gate@builtin': "Feature flags are Claude Code's switches for new features. This lets only built-in and official plugins read them.",
  'cc-plugin-flag@builtin': "Feature flags are Claude Code's switches for new features. This keeps nearly all of them the same for a whole session, so plugins don't change how they work halfway.",
  'cc-plugin-plugin-authoring@builtin': 'Teaches Claude how to write, check and fix plugins for this version of Claude Code.',
  'cc-plugin-privacy@builtin': "Stops calls that would send your account's or git's email address as your ID. It also stops plugins you added from reading who is signed in.",
  'cc-plugin-telemetry@builtin': 'Lets plugins record analytics events, such as which feature was used. They are sent in batches.',
  'cc-plugin-verbs@builtin': 'The playful words shown while Claude works and when it finishes. Turned off, they read Working and Worked.',
};
const longer = (a, b) => ((b || '').length > (a || '').length ? b : a);

const keyOf = (p) => crypto.createHash('sha256').update(`${p.scope}\n${p.id}\n${p.projectPath || ''}`).digest('hex').slice(0, 16);
/** A version people can read; Claude Code uses a commit's id for a plugin without one. */
const versionOf = (v) => (typeof v === 'string' && /\d/.test(v) && !/^[0-9a-f]{7,40}$/i.test(v) ? v : '');

/** "code-review" as "Code review", with the usual spelling of names such as GitHub. */
const titleOf = (name) =>
  words(name)
    .split(' ')
    .map((w, i) => (w === 'Pr' ? 'PR' : i && /^[A-Z][a-z]+$/.test(w) ? w.toLowerCase() : w))
    .join(' ');

/** What the view shows for one plugin the account has. */
function toRow(p, { claudeIcon = '', busy = '', known = null } = {}) {
  const group = p.builtin ? 'builtin' : p.scope === 'claudeai' ? 'claudeai' : p.scope === 'managed' || p.from === 'managed' ? 'company' : 'added';
  const project = p.scope === 'project' || p.scope === 'local';
  // A project's settings can turn an account's plugin on or off; changing the account's own setting would do nothing here.
  const byProject = group === 'added' && !project && (p.from === 'project' || p.from === 'local');
  const mine = group === 'added' && SCOPES.has(p.scope) && PLUGIN_ID.test(p.id);
  return {
    key: keyOf(p),
    group,
    // The plugin's own display name, unless it only repeats its name.
    title: p.name && p.label.toLowerCase() === titleOf(p.name).toLowerCase() ? titleOf(p.name) : p.label,
    about: p.about,
    // For the details: the fullest description there is.
    full: (p.builtin && Object.prototype.hasOwnProperty.call(BUILT_IN, p.id) && BUILT_IN[p.id]) || longer(p.about, known && known.about),
    names: (known && known.names) || p.names || null,
    version: versionOf(p.version),
    on: p.enabled,
    img: p.builtin ? claudeIcon : p.icon === 'claude' ? claudeIcon : p.icon || (group === 'claudeai' || String(p.id).endsWith(`@${OFFICIAL}`) ? appIcon(p.label) : ''),
    project: project ? projectName(p.projectPath) || 'this project' : '',
    byProject,
    canSet: p.builtin ? !p.locked : mine && !byProject,
    canChange: mine,
    locked: !!p.locked,
    parts: (known && known.parts) || p.parts || null,
    tokens: known ? known.tokens : null,
    busy,
  };
}

/**
 * host: {
 *   accountPlugins(acc)     { plugins, unread } from src/skills.js, for the open workspace
 *   project()               the open project { label, base }, or null
 *   trusted(), webOn(), openUrl(url), openGitHub(url), claudeIcon?() (data: URI)
 *   claudeSync?             { state(acc) -> { at, busy, tried } or null, run(acc) }: the download from claude.ai
 *   watch?(acc, onChange)   watches the account's plugin folders; returns { dispose() }
 *   changed?()              draws the section again
 *   pluginsChanged?()       a plugin was installed, removed, updated or turned on or off
 * }
 * plugins: createPlugins() of src/plugins.js. store: { plugin(row) } of src/skill-store.js.
 */
function createPluginsSection({ host, plugins, store, now = Date.now }) {
  const idOf = (acc) => `${acc.id}\n${acc.folder || acc.configDir || ''}`;
  /** Built-in ones per account: { at, list, failed }; `asking` while Claude Code is asked. */
  const builtIns = new Map();
  const asking = new Map();
  /** knownOf() -> what Claude Code counted in that version of a plugin (null: it couldn't say). */
  const known = new Map();
  /** `<account>\n<key or result id>` -> the action that runs. */
  const busy = new Map();
  const notes = new Map();
  /** Account id -> the plugins last shown, by key. */
  const shown = new Map();
  /** The search: { account, q, popular, state, rows, total, limit, error }. */
  let found = null;
  let seq = 0;
  /** The result whose details are open: { id, state, holds }. */
  let look = null;
  let queue = Promise.resolve();
  let noteSeq = 0;

  const knownOf = (acc, p) => `${idOf(acc)}\n${keyOf(p)}\n${p.version || ''}`;
  const redraw = (dash, force) => (dash && typeof dash.load === 'function' ? dash.load('plugins', force) : undefined);
  const note = (acc, tone, text) => notes.set(acc.id, { id: ++noteSeq, tone, text });

  /** One watcher, for the account shown: plugins that Claude Code downloads or installs meanwhile appear by themselves. */
  let watcher = null;
  let watched = '';
  function watchFor(acc) {
    if (!host.watch || watched === idOf(acc)) return;
    stopWatching();
    watched = idOf(acc);
    watcher = host.watch(acc, () => host.changed && host.changed());
  }
  function stopWatching() {
    if (watcher) watcher.dispose();
    watcher = null;
    watched = '';
  }

  /** The built-in ones: asked in the background, so the rest shows at once. */
  function builtInOf(acc, force) {
    const id = idOf(acc);
    const kept = builtIns.get(id);
    if (!asking.has(id) && (force || !kept || now() - kept.at > KEEP_MS)) {
      const p = Promise.resolve()
        .then(() => plugins.builtIn(acc))
        .then((list) => ({ at: now(), list, failed: false }), () => ({ at: now(), list: (kept && kept.list) || [], failed: true }))
        .then((r) => {
          if (asking.get(id) !== p) return;
          asking.delete(id);
          builtIns.set(id, r);
          if (host.changed) return host.changed();
        });
      asking.set(id, p);
    }
    return kept || { list: [], failed: false };
  }

  const describe = (r) => ({
    id: r.id,
    title: titleOf(r.name),
    about: r.description,
    claude: byClaude(r.place),
    maker: byClaude(r.place) ? 'Anthropic' : r.place && /^anthropics\//i.test(r.place.repo) ? "A partner, in Anthropic's list" : r.place ? `${r.place.repo.split('/')[0]} on GitHub` : words(r.marketplace),
    from: r.marketplace === OFFICIAL ? "Claude Code's plugin list" : r.marketplace,
    installs: r.installs,
    github: !!r.place,
  });

  function foundData(acc, rows, claudeIcon) {
    if (!found || found.account !== acc.id) return null;
    const mine = new Map(rows.filter((r) => r.group === 'added' || r.group === 'company').map((r) => [r.pluginId, r]));
    return {
      q: found.q,
      open: found.open || null,
      popular: found.popular,
      state: found.state,
      error: found.error,
      total: found.total,
      rows: found.rows.slice(0, found.limit).map((r) => {
        const d = describe(r);
        const m = mine.get(r.id);
        return { ...d, img: d.claude ? claudeIcon : r.marketplace === OFFICIAL ? appIcon(d.title) : '', mine: m ? { key: m.key, on: m.on } : null, busy: busy.get(`${idOf(acc)}\n${r.id}`) || '' };
      }),
      look: look && { id: look.id, state: look.state, holds: look.holds },
    };
  }

  async function search(acc, m, dash) {
    const mine = ++seq;
    const popular = m.popular === true;
    const q = popular || typeof m.q !== 'string' ? '' : m.q.replace(/\s+/g, ' ').trim().slice(0, 100);
    look = null;
    found = popular || q.length > 1 ? { account: acc.id, q, popular, state: 'loading', rows: [], total: 0, limit: PAGE, error: '' } : null;
    const drawn = redraw(dash);
    if (!found) return drawn;
    let next;
    try {
      const all = (await plugins.list(acc)).plugins;
      if (!all.length) throw new Error('empty');
      const rows = popular ? all.filter((p) => !p.installed).sort((a, b) => (b.installs || 0) - (a.installs || 0) || a.name.localeCompare(b.name)).slice(0, 300) : searchPlugins(all, q, 300).rows;
      next = { ...found, state: 'done', rows, total: popular ? all.filter((p) => !p.installed).length : searchPlugins(all, q, 0).total };
    } catch (e) {
      next = { ...found, state: 'error', error: e && e.message === 'empty' ? 'Claude Code has no plugin list yet. Open /plugin in Claude Code once, then try again.' : "Claude Code couldn't list its plugins. Try again, or use /plugin in Claude Code." };
    }
    if (mine !== seq) return;
    found = next;
    return redraw(dash);
  }

  /** Shows one plugin of Claude Code's list in Discover plugins, from another section. */
  async function reveal(acc, id, name, dash) {
    await search(acc, { q: name }, dash);
    const i = found && found.account === acc.id ? found.rows.findIndex((r) => r.id === id) : -1;
    if (i < 0) return;
    found.limit = Math.max(found.limit, i + 1);
    found.open = { n: ++noteSeq, id };
    return peek(acc, id, dash);
  }

  const result = (acc, id) => (found && found.account === acc.id && typeof id === 'string' && found.rows.find((r) => r.id === id)) || null;

  /** Reads what a result holds, when its details open. */
  async function peek(acc, id, dash) {
    const r = result(acc, id);
    if (!r) return;
    if (!r.place || !host.webOn()) {
      look = { id, state: r.place ? 'off' : 'none', holds: null };
      return redraw(dash);
    }
    const mine = (look = { id, state: 'loading', holds: null });
    redraw(dash);
    const holds = await store.plugin(r).catch(() => null);
    if (look !== mine) return;
    look = { id, state: holds ? 'done' : 'failed', holds: holds && { skills: holds.skills, agents: holds.agents, hooks: holds.hooks, connectors: holds.connectors } };
    return redraw(dash);
  }

  /** Counts from Claude Code for a plugin whose details open: they include what its list entry adds, its full description, the names and the tokens. */
  async function count(acc, p, dash) {
    const id = knownOf(acc, p);
    if (p.scope === 'claudeai' || known.has(id)) return;
    const project = !p.builtin && p.scope !== 'user';
    if (project && !host.trusted()) return;
    known.set(id, null);
    const d = await plugins.details(acc, p.id, project ? { cwd: p.projectPath } : {}).catch(() => null);
    if (!d) return;
    known.set(id, d);
    return redraw(dash);
  }

  /** Runs one change, marked busy, one after another. */
  function change(acc, action, id, name, where, opts, mark, dash) {
    const b = `${idOf(acc)}\n${mark}`;
    if (busy.has(b)) return;
    busy.set(b, action);
    notes.delete(acc.id);
    redraw(dash);
    const run = queue.then(async () => {
      let out;
      try {
        out = opts.cwd && !host.trusted() ? { ok: false, reason: 'no-project' } : await plugins.act(acc, action, id, opts);
      } catch {
        out = { ok: false, reason: '', message: '' };
      }
      busy.delete(b);
      if (id.endsWith('@builtin')) {
        const kept = builtIns.get(idOf(acc));
        const p = kept && kept.list.find((x) => x.id === id);
        if (p && out.ok) p.enabled = action === 'enable';
      }
      if (out.ok && host.pluginsChanged) host.pluginsChanged();
      const next = 'It counts for Claude Code sessions you start from now on.';
      if (!out.ok) note(acc, 'error', `${name} was not changed. ${PLUGIN_FAIL[out.reason] || out.message || 'Claude Code gave no reason.'}`);
      else if (action === 'update') note(acc, 'ok', out.updated === 'up_to_date' ? `${name} is already the latest version.` : `${name} was updated${versionOf(out.to) ? ` to version ${versionOf(out.to)}` : ''}. ${next}`);
      else note(acc, 'ok', `${name} was ${{ install: 'installed in', disable: 'turned off for', enable: 'turned on for', uninstall: 'uninstalled from' }[action]} ${where}. ${action === 'uninstall' ? 'Its saved data is kept. ' : ''}${next}`);
      await redraw(dash);
      // Its details can be open: a new version, or one just turned on, is counted again.
      const p = shown.has(acc.id) && shown.get(acc.id).get(mark);
      if (p) return count(acc, p, dash);
    });
    queue = run.catch(() => {});
    return run;
  }

  return {
    reveal,
    async load(acc, { force } = {}) {
      if (force) notes.delete(acc.id); // Refresh: the last action's note has been read
      watchFor(acc);
      const [own, icon, sync] = await Promise.all([
        host.accountPlugins(acc),
        host.claudeIcon ? Promise.resolve(host.claudeIcon()).catch(() => '') : '',
        host.claudeSync ? host.claudeSync.state(acc).catch(() => null) : null,
      ]);
      const extra = builtInOf(acc, force);
      const list = [...own.plugins, ...extra.list.map((p) => ({ ...p, builtin: true, scope: 'user', label: p.title }))];
      shown.set(acc.id, new Map(list.map((p) => [keyOf(p), p])));
      const base = idOf(acc);
      const rows = list.map((p) => ({ ...toRow(p, { claudeIcon: icon, busy: busy.get(`${base}\n${keyOf(p)}`) || '', known: known.get(knownOf(acc, p)) }), pluginId: p.id }));
      rows.sort((a, b) => a.title.localeCompare(b.title));
      const project = host.project();
      const data = {
        checking: asking.has(base),
        sync,
        failed: extra.failed,
        unread: own.unread,
        groups: GROUPS.map(([id, title, tip]) => ({ id, title, tip, rows: rows.filter((r) => r.group === id).map(({ pluginId, ...r }) => r) })).filter((g) => g.rows.length),
        found: foundData(acc, rows, icon),
        project: project ? { label: project.label, trusted: !!host.trusted() } : null,
      };
      const n = notes.get(acc.id);
      if (n) data.note = n;
      return data;
    },
    async onMessage(m, acc, dash) {
      const p = typeof m.key === 'string' && shown.has(acc.id) ? shown.get(acc.id).get(m.key) : null;
      switch (m.type) {
        case 'plugins:manage':
          return host.openUrl(MANAGE_URL);
        case 'plugins:sync': {
          if (!host.claudeSync) return;
          const run = host.claudeSync.run(acc);
          await redraw(dash); // says it is downloading
          await run;
          return redraw(dash);
        }
        case 'plugins:note-close':
          notes.delete(acc.id);
          return;
        case 'plugins:ready':
          // Claude Code needs some seconds for its list: asked for when the tab opens, before the first search.
          return void plugins.list(acc).catch(() => {});
        case 'plugins:find':
          return search(acc, m, dash);
        case 'plugins:more':
          if (!found || found.account !== acc.id) return;
          found.limit += PAGE;
          return redraw(dash);
        case 'plugins:look':
          return peek(acc, m.id, dash);
        case 'plugins:open':
          return p ? count(acc, p, dash) : undefined;
        case 'plugins:github': {
          const r = result(acc, m.id);
          if (!r || !r.place) return;
          const { repo, dir, sha } = r.place;
          return host.openGitHub(`https://github.com/${repo}${dir ? `/tree/${sha || 'HEAD'}/${dir.split('/').map(encodeURIComponent).join('/')}` : ''}`);
        }
        case 'plugins:install': {
          const r = result(acc, m.id);
          const to = m.place === 'project' ? host.project() : null;
          if (!r || !['account', 'project'].includes(m.place) || (m.place === 'project' && !to)) return;
          return change(acc, 'install', r.id, titleOf(r.name), to ? to.label : acc.label, to ? { scope: 'project', cwd: to.base } : {}, r.id, dash);
        }
        case 'plugins:set':
        case 'plugins:update':
        case 'plugins:uninstall': {
          if (!p) return;
          const row = toRow(p);
          const action = m.type === 'plugins:set' ? (p.enabled ? 'disable' : 'enable') : m.type.slice(8);
          // Only what the plugin offers, and only the change the person saw.
          if (action === 'update' || action === 'uninstall' ? !row.canChange : !row.canSet || m.on === p.enabled) return;
          return change(acc, action, p.id, row.title, row.project || acc.label, p.scope === 'user' ? {} : { scope: p.scope, cwd: p.projectPath }, m.key, dash);
        }
      }
    },
    /** The dashboard tab closed. */
    onClose() {
      stopWatching();
      builtIns.clear();
      known.clear();
      notes.clear();
      shown.clear();
      found = null;
      look = null;
      seq++;
    },
  };
}

module.exports = { createPluginsSection, toRow, keyOf, versionOf, MANAGE_URL };
