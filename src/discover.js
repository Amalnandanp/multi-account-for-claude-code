// Discover skills (a tab of the Skills section): one search over the ticked sources, Claude Code's own plugin list
// (src/plugins.js, ticked by default) and skills.sh with GitHub's stars and dates (src/skill-store.js, ticked by default). At
// least one stays ticked. Descriptions of skills.sh results are read when their row is on screen. The two run side by side, so one that fails never hides the other. The webview names a result by its `id`, looked up in
// the last search, and a place by 'account' | 'project' | 'local'; it never sends a path or an address. Run: npm test
'use strict';
const path = require('path');
const { searchPlugins, createPlugins } = require('./plugins');
const { createStore, installSkill, reviewCopy, NEVER, LIMITS } = require('./skill-store');

/** globalState: is skills.sh ticked? On until the person unticks it. */
const WEB_KEY = 'discover.web';
/** globalState: are Claude Code plugins ticked? On until the person unticks them. */
const PLUGINS_KEY = 'discover.plugins';
/** Descriptions that arrive close together are drawn together. */
const DRAW_MS = 200;
const AT_ONCE = 6;
const MAX_QUERY = 100;

const WEB_FAIL = {
  limit: 'GitHub is limiting requests from this computer. Try again in a while.',
  gone: "It's no longer on GitHub, so it can't be installed.",
  'too-big': 'It is too big to read here. Look at it on GitHub instead.',
  'bad-files': "It has file names that can't be saved safely, so it can't be installed here.",
  changed: 'It changed on GitHub while it was being read. Try again.',
  offline: "Couldn't reach GitHub. Check your internet connection and try again.",
};
const INSTALL_FAIL = {
  exists: 'a skill with that name is already there. Rename or remove that one first.',
  'bad-name': "its name can't be used for a skill folder.",
  'no-folder': "the folder to put it in doesn't exist, or it links to somewhere else.",
  'not-saved': "its files couldn't be written.",
};
const PLUGIN_FAIL = {
  refused: "Claude Code can't change this plugin from here.",
  'no-project': 'Open and trust the project first.',
  'no-claude': "Claude Code wasn't found on this computer.",
  timeout: 'Claude Code took too long. Check /plugin in Claude Code to see if it finished.',
  command: 'This plugin runs a command of its own to install. Use /plugin in Claude Code, where you can read that command first.',
};
const PLUGIN_DONE = { install: 'installed in', disable: 'turned off for', enable: 'turned on for', uninstall: 'uninstalled from' };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Anthropic's own: in its GitHub account, but not a partner's plugin kept in its marketplace. */
const byClaude = (place) => !!place && /^anthropics\//i.test(place.repo || '') && !/^external_plugins(\/|$)/.test(place.dir || '');

/**
 * host: the Skills section's host, with run(account, args, opts) for `claude`, state (a Memento), trusted(), openGitHub(url)
 * and openChat(prompt). changed(): draw the section again. patch(message): change some rows of
 * the open page in place, without drawing it again. places(acc): { account: { label, base, dir }, project: { label,
 * base, dir } | null, local: { base, dir, links } }. reviewPrompt(file, kind).
 */
function createDiscover({ host, changed, patch = changed, places, reviewPrompt, plugins = createPlugins({ run: host.run, folder: (acc) => places(acc).account.base }), store = createStore() }) {
  let accountId = '';
  let seq = 0;
  let noteSeq = 0;
  let s = blank();
  /** Descriptions being read now, over every batch of rows, and those that wait for their turn. */
  let reading = 0;
  const waiting = [];
  /** Changes run one after another, so two quick clicks never run two installs at once. */
  let queue = Promise.resolve();

  function blank() {
    return { q: '', plugins: null, web: null, stars: new Map(), about: new Map(), asked: new Set(), listed: new Set(), hidden: new Set(), picked: '', detail: null, busy: '', note: null };
  }
  const webOn = () => !!(host.state && host.state.get(WEB_KEY) !== false);
  const pluginsOn = () => !webOn() || host.state.get(PLUGINS_KEY) !== false;
  const allRows = () => [...((s.plugins && s.plugins.rows) || []), ...((s.web && s.web.rows) || [])];
  const find = (id) => (typeof id === 'string' ? allRows().find((r) => r.id === id) || null : null);

  /** Shows the picked account: its own plugins and skills folder, so another account starts empty. */
  function show(acc) {
    if (accountId === acc.id) return;
    const q = s.q;
    accountId = acc.id;
    seq++;
    s = blank();
    if (q) search(acc, q);
  }

  function search(acc, q, { force = false } = {}) {
    const words = String(q || '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
    const mine = ++seq;
    s = { ...blank(), note: s.note, q: words };
    if (words.length < 2) return changed();
    s.plugins = pluginsOn() ? { state: 'loading', rows: [], total: 0 } : null;
    s.web = webOn() ? { state: 'loading', rows: [], total: 0 } : null;
    changed();
    const live = () => mine === seq;
    const own = s.plugins ? loadPlugins(acc, live, force) : null;
    const web = s.web ? loadWeb(live) : null;
    return Promise.all([own, web]).then(() => (live() && webOn() ? loadStars(live) : undefined));
  }

  /** Try again: loads only the list that failed; the other one, and the details that are open, stay as they are. */
  async function again(acc, source) {
    const failed = (g) => !!g && g.state === 'error';
    const mine = seq;
    const live = () => mine === seq;
    const loading = { state: 'loading', rows: [], total: 0 };
    if (source === 'plugins' && failed(s.plugins)) {
      s.plugins = loading;
      changed();
      await loadPlugins(acc, live, true);
    } else if (source === 'web' && failed(s.web)) {
      s.web = loading;
      changed();
      await loadWeb(live);
    } else return;
    if (live() && webOn()) await loadStars(live);
  }

  async function loadPlugins(acc, live, force = false) {
    let next;
    try {
      const { plugins: list } = await plugins.list(acc, { force });
      const hit = searchPlugins(list, s.q);
      next = { state: 'ok', total: hit.total, rows: hit.rows.map((p) => ({ ...p, kind: 'plugin', plugin: p.id, id: `plugin:${p.id}` })) };
    } catch {
      next = { state: 'error', rows: [], total: 0 };
    }
    if (!live()) return;
    s.plugins = next;
    changed();
  }

  async function loadWeb(live) {
    let next;
    try {
      const { rows } = await store.search(s.q);
      next = { state: 'ok', total: rows.length, rows: rows.map((r) => ({ ...r, kind: 'skill', id: `skill:${r.id}` })) };
    } catch {
      next = { state: 'error', rows: [], total: 0 };
    }
    if (!live()) return;
    s.web = next;
    changed();
  }

  /** Runs `job` when fewer than AT_ONCE others are running. */
  async function inTurn(job) {
    if (reading >= AT_ONCE) await new Promise((r) => waiting.push(r));
    else reading++;
    try {
      return await job();
    } finally {
      // The place goes straight to the next one.
      if (waiting.length) waiting.shift()();
      else reading--;
    }
  }

  /** What is read after the list shows, for one row. */
  const later = (r) => {
    const about = r.kind === 'skill' ? s.about.get(r.id) : null;
    const repo = repoOf(r).toLowerCase();
    return {
      id: r.id,
      description: (about ? about.description : r.description) || '',
      tag: (about ? about.tag : r.tag) || '',
      pending: r.kind === 'skill' && !!r.repo && !about,
      stars: webOn() ? (s.stars.has(repo) ? s.stars.get(repo) : null) : undefined,
      owner: webOn() ? store.ownerOf(repo) : 0,
    };
  };
  const patchRows = (rows) => patch({ type: 'discover:rows', rows: rows.filter((r) => !s.hidden.has(r.id)).map(later), gone: rows.filter((r) => s.hidden.has(r.id)).map((r) => r.id) });

  /** Reads the descriptions of the skills.sh results that are on screen, a few at a time. */
  async function see(ids) {
    const mine = seq;
    const at = s;
    const live = () => mine === seq && at === s;
    const todo = ids.map(find).filter((r) => r && r.kind === 'skill' && r.repo && !at.asked.has(r.id));
    for (const r of todo) at.asked.add(r.id);
    let timer = null;
    let ready = [];
    const draw = () => {
      timer = null;
      const rows = ready;
      ready = [];
      if (live() && rows.length) patchRows(rows);
    };
    const read = async (rows, last) => {
      const queue = [...rows];
      const unknown = [];
      const work = async () => {
        for (let r = queue.shift(); r && live(); r = queue.shift()) {
          let got = { description: '', tag: '' }; // Not reached: it can still be opened, which says why.
          try {
            got = await inTurn(() => (live() ? store.about({ id: r.id, repo: r.repo, name: r.name }, (repo) => at.listed.has(repo)) : null));
          } catch {}
          if (!got && !last) {
            unknown.push(r);
            continue;
          }
          at.about.set(r.id, got || { description: '', tag: '' });
          if (got && got.reason) at.hidden.add(r.id);
          ready.push(r);
          if (!timer) timer = setTimeout(draw, DRAW_MS);
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      return unknown;
    };
    // In none of the usual folders: read the file lists of the repositories that hold the most of these. GitHub answers 60
    // of those an hour, so a search uses only a few.
    const left = await read(todo, false);
    const holds = new Map();
    for (const r of left) if (!at.listed.has(r.repo)) holds.set(r.repo, (holds.get(r.repo) || 0) + 1);
    for (const [repo] of [...holds].sort((a, b) => b[1] - a[1]).slice(0, Math.max(0, LIMITS.trees - at.listed.size))) at.listed.add(repo);
    await read(left, true);
    if (timer) {
      clearTimeout(timer);
      draw();
    }
  }

  const repoOf = (r) => (r.kind === 'plugin' ? (r.place && r.place.repo) || '' : r.repo);
  async function loadStars(live) {
    const got = await store.starsFor(allRows().map(repoOf));
    if (!live()) return;
    s.stars = got;
    patchRows(allRows());
  }

  /** Reads what a result holds, for the details panel and before installing. */
  async function open(id) {
    const row = find(id);
    if (!row) return;
    s.picked = row.id;
    // A plugin's contents are on GitHub: looked up only when the person allowed the web.
    if (row.kind === 'plugin' && !(webOn() && row.place)) {
      s.detail = { id: row.id, state: 'ok' };
      return changed();
    }
    if (row.kind === 'skill' && !row.repo) {
      s.detail = { id: row.id, state: 'error', text: "It isn't on GitHub, so it can't be read or installed here.", gone: true };
      return changed();
    }
    const at = seq;
    s.detail = { id: row.id, state: 'loading' };
    changed();
    let detail;
    try {
      detail = { id: row.id, state: 'ok', ...(row.kind === 'plugin' ? { holds: await store.plugin(row) } : { skill: await store.skill(row) }) };
    } catch (e) {
      const reason = (e && e.reason) || 'offline';
      if (at === seq && row.kind === 'skill' && NEVER.has(reason)) s.hidden.add(row.id);
      detail = row.kind === 'plugin' ? { id: row.id, state: 'ok' } : { id: row.id, state: 'error', text: WEB_FAIL[reason] || WEB_FAIL.offline, gone: reason === 'gone', again: reason !== 'gone' && reason !== 'bad-files' && reason !== 'too-big' };
    }
    if (at !== seq || s.picked !== row.id) return;
    s.detail = detail;
    changed();
  }

  const note = (tone, text, more = {}) => (s.note = { id: ++noteSeq, tone, text, ...more });

  function install(acc, id, place) {
    const row = find(id);
    const to = ['account', 'project', 'local'].includes(place) ? places(acc)[place] : null;
    if (!row || !to || s.busy || (row.kind === 'plugin' && place === 'local')) return;
    const own = accountId;
    s.busy = row.id;
    s.note = null;
    changed();
    const run = queue.then(async () => {
      try {
        if (row.kind === 'plugin') await installPlugin(acc, row, place, to);
        else await installOne(row, place, to);
      } finally {
        if (own === accountId) s.busy = '';
        changed(true);
      }
    });
    queue = run.catch(() => {});
    return run;
  }

  async function installOne(row, place, to) {
    let got;
    try {
      got = await store.skill(row);
    } catch (e) {
      return note('error', `/${row.name} was not installed. ${WEB_FAIL[e && e.reason] || WEB_FAIL.offline}`);
    }
    try {
      const out = await installSkill({ name: row.name, files: got.files, skillsDir: to.dir, base: to.base, linkInto: place === 'local' ? to.links : [] });
      const where = place === 'local' ? `for ${plural(out.linked, 'account')}` : `in ${to.label}`;
      const left = out.kept ? ` ${plural(out.kept, 'account')} already had a skill with that name or no folder yet, so nothing changed there.` : '';
      note(out.kept ? 'warn' : 'ok', `/${row.name} installed ${where}. Claude Code sessions you start from now on can use it.${left}`, { path: out.path });
    } catch (e) {
      note('error', `/${row.name} was not installed: ${INSTALL_FAIL[e && e.reason] || INSTALL_FAIL['not-saved']}`);
    }
  }

  async function installPlugin(acc, row, place, to) {
    const project = place === 'project';
    if (project && !host.trusted()) return note('error', PLUGIN_FAIL['no-project']);
    const out = await plugins.act(acc, 'install', row.plugin, project ? { scope: 'project', cwd: to.base } : {});
    pluginNote(out, 'install', row.name, project ? to.label : acc.label);
    await refreshRows(acc);
  }

  const pluginNote = (out, action, name, where) =>
    out.ok
      ? note('ok', `The ${name} plugin was ${PLUGIN_DONE[action]} ${where}. ${action === 'uninstall' ? 'Its saved data is kept. ' : ''}It counts for Claude Code sessions you start from now on.`)
      : note('error', `The ${name} plugin was not changed. ${PLUGIN_FAIL[out.reason] || out.message || 'Claude Code gave no reason.'}`);

  /** Reads the plugin list again after a change, keeping the search on screen. */
  async function refreshRows(acc) {
    if (!s.q || accountId !== acc.id) return;
    const at = seq;
    await loadPlugins(acc, () => at === seq);
  }

  /**
   * Turns off, turns on or uninstalls an installed plugin: { id, name, scope, cwd } from the scan, never from the
   * webview. Gives the note to show.
   */
  function change(acc, action, p) {
    const run = queue.then(async () => {
      const out = p.scope !== 'user' && !host.trusted() ? { ok: false, reason: 'no-project' } : await plugins.act(acc, action, p.id, { scope: p.scope, cwd: p.cwd });
      const n = pluginNote(out, action, p.name, p.scope === 'user' ? acc.label : 'this project');
      s.note = null;
      await refreshRows(acc);
      return { ...n, ok: out.ok };
    });
    queue = run.catch(() => {});
    return run;
  }

  /** What the view shows. `have(name)` says whether the account can already use a personal or project skill of that name. */
  function view(acc, { have, keyAt }) {
    show(acc);
    const web = webOn();
    const row = (r) => ({
      ...later(r),
      kind: r.kind,
      name: r.name,
      by: r.kind === 'plugin' ? (r.place ? r.place.repo.split('/')[0] : r.marketplace) : r.by,
      claude: byClaude(r.kind === 'plugin' ? r.place : { repo: r.repo }),
      installs: r.installs,
      state: r.kind === 'plugin' ? (r.installed ? (r.enabled ? 'installed' : 'off') : '') : have(r.name) ? 'installed' : r.repo ? '' : 'gone',
      github: !!repoOf(r),
    });
    const group = (g) => g && { state: g.state, total: g.total, rows: g.rows.map(row) };
    // Skills that can't be installed are not listed.
    const can = s.web && s.web.rows.filter((r) => r.repo && !s.hidden.has(r.id));
    const picked = find(s.picked);
    const d = s.detail && s.detail.id === s.picked ? s.detail : null;
    const k = d && d.skill;
    const to = places(acc);
    return {
      q: s.q,
      sources: { plugins: pluginsOn(), web },
      plugins: group(s.plugins),
      skills: s.web && group({ ...s.web, total: can.length, rows: can }),
      picked: picked && {
        ...row(picked),
        marketplace: picked.marketplace || '',
        loading: !!d && d.state === 'loading',
        error: d && d.state === 'error' ? { text: d.text, gone: !!d.gone, again: !!d.again } : null,
        holds: (d && d.holds) || null,
        skill: k ? { description: k.description, updated: k.updated, lines: k.lines, files: k.files.length, text: k.text, scripts: k.scripts, safety: k.safety, skipped: k.skipped } : null,
      },
      busy: s.busy,
      note: s.note && { id: s.note.id, tone: s.note.tone, text: s.note.text, key: s.note.path ? keyAt(s.note.path) : '' },
      places: {
        account: { label: to.account.label },
        project: to.project ? { label: to.project.label, trusted: !!host.trusted() } : null,
        local: { count: to.local.links.length },
      },
    };
  }

  async function onMessage(m, acc) {
    show(acc);
    switch (m.type) {
      case 'discover:search':
        return typeof m.q === 'string' ? search(acc, m.q) : undefined;
      case 'discover:source':
        if (!host.state || typeof m.on !== 'boolean' || !['plugins', 'web'].includes(m.source)) return;
        // One of the two always stays ticked.
        if (!m.on && !(m.source === 'web' ? pluginsOn() : webOn())) return changed();
        await host.state.update(m.source === 'web' ? WEB_KEY : PLUGINS_KEY, m.on);
        return s.q ? search(acc, s.q) : changed();
      case 'discover:see':
        return Array.isArray(m.ids) ? see(m.ids.slice(0, LIMITS.results)) : undefined;
      case 'discover:pick':
        return open(m.id);
      case 'discover:again':
        return again(acc, m.source);
      case 'discover:install':
        return install(acc, m.id, m.place);
      case 'discover:enable': {
        const row = find(m.id);
        if (!row || row.kind !== 'plugin' || !row.installed || row.enabled || s.busy) return;
        const to = places(acc).project;
        s.busy = row.id;
        changed();
        const n = await change(acc, 'enable', { id: row.plugin, name: row.name, scope: row.scope, cwd: row.scope === 'user' ? '' : to && to.base });
        s.busy = '';
        s.note = n;
        return changed(true);
      }
      case 'discover:review': {
        const row = find(m.id);
        if (!row || row.kind !== 'skill' || typeof host.openChat !== 'function') return;
        try {
          return host.openChat(reviewPrompt(await reviewCopy(await store.skill(row)), 'report'));
        } catch (e) {
          note('error', `/${row.name} can't be reviewed now. ${WEB_FAIL[e && e.reason] || WEB_FAIL.offline}`);
          return changed();
        }
      }
      case 'discover:plugins': {
        const row = find(m.id);
        return row && row.kind === 'plugin' && typeof host.showPlugin === 'function' ? host.showPlugin(acc, row.plugin, row.name) : undefined;
      }
      case 'discover:github': {
        const row = find(m.id);
        const repo = row && repoOf(row);
        if (!repo || typeof host.openGitHub !== 'function') return;
        const k = s.detail && s.detail.id === row.id && s.detail.skill;
        const at = row.kind === 'plugin' ? { dir: row.place.dir, sha: row.place.sha } : { dir: k ? k.dir : '', sha: k ? k.sha : '' };
        const deep = at.dir && `/tree/${at.sha || 'HEAD'}/${at.dir.split('/').map(encodeURIComponent).join('/')}`;
        return host.openGitHub(`https://github.com/${repo}${deep || ''}`);
      }
    }
  }

  return { view, onMessage, change, search };
}

module.exports = { WEB_KEY, PLUGINS_KEY, PLUGIN_FAIL, createDiscover, byClaude };
