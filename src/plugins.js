// Plugins through Claude Code's own commands: the list of plugins that can be installed, and installing, turning off,
// turning on, updating and uninstalling one (`claude plugin …`), always for one account's folder. Nothing here writes a file or
// uses the network itself: Claude Code does both. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');
const { tagOf } = require('./skill-store');

/** `name@marketplace`. Checked before every command: the ids come from Claude Code's list and go on a command line. */
const PLUGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}@[A-Za-z0-9][A-Za-z0-9._-]{0,100}$/;
/** Scopes a person can change; `managed` belongs to the company and synced plugins to claude.ai. */
const SCOPES = new Set(['user', 'project', 'local']);
const GITHUB_REPO = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;
/** Marketplaces whose plugins can sit in the marketplace's own repository (`source` is then a path in it). */
const HOME_REPO = { 'claude-plugins-official': 'anthropics/claude-plugins-official' };
const LIST_AGE = 10 * 60 * 1000;
const MAX_MARKETPLACE = 20 * 1024 * 1024;

/** Where a plugin's files are on GitHub: { repo: 'owner/name', dir, sha }, or null when it isn't there. */
function placeOf(p) {
  const s = p.source;
  if (typeof s === 'string') {
    const repo = HOME_REPO[p.marketplaceName];
    return repo && s.startsWith('./') ? { repo, dir: cleanDir(s), sha: '' } : null;
  }
  if (!s || typeof s !== 'object') return null;
  const m = typeof s.url === 'string' ? GITHUB_REPO.exec(s.url) : null;
  const repo = m ? `${m[1]}/${m[2]}` : typeof s.repo === 'string' && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(s.repo) ? s.repo : '';
  return repo ? { repo, dir: cleanDir(s.path), sha: /^[0-9a-f]{40}$/.test(s.sha || '') ? s.sha : '' } : null;
}
const cleanDir = (d) => (typeof d === 'string' && !d.split('/').includes('..') ? d.replace(/^\.?\/+|\/+$/g, '') : '');

/** Claude Code's `--json` answer: the first line that is a JSON object with an outcome. */
function answerOf(out) {
  for (const line of String((out && out.stdout) || '').split('\n')) {
    try {
      const v = JSON.parse(line);
      if (v && typeof v === 'object' && typeof v.outcome === 'string') return v;
    } catch {}
  }
  return null;
}

/**
 * `claude plugin details`: { about, parts: { skills, agents, hooks, connectors, languages }, names: { the same: [name] },
 * tokens }, or null when it reads differently.
 */
function detailsOf(text) {
  const names = {};
  const n = (label, key) => {
    const m = new RegExp(`^[ \\t]*${label} \\((\\d+)\\)(.*)$`, 'm').exec(text);
    // After the names comes a remark in brackets, such as "(harness-only …)".
    names[key] = m ? m[2].replace(/\s+\(.*$/, '').split(',').map((x) => x.trim().slice(0, 80)).filter(Boolean).slice(0, 60) : [];
    return m ? Number(m[1]) : null;
  };
  const parts = { skills: n('Skills', 'skills'), agents: n('Agents', 'agents'), hooks: n('Hooks', 'hooks'), connectors: n('MCP servers', 'connectors'), languages: n('LSP servers', 'languages') };
  if (parts.skills === null) return null;
  const t = /^\s*Always-on:\s*~?([\d.,]+)(k?)\s+tok/m.exec(text);
  const about = /^[ \t]*Description:[ \t]*(\S.*)$/m.exec(text);
  return { about: about ? about[1].trim().slice(0, 1000) : '', names, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v || 0])), tokens: t ? Math.round(Number(t[1].replace(/,/g, '')) * (t[2] ? 1000 : 1)) : null };
}

/** Rows for a search: every word is in the name or description; names first, then the most installed. */
function searchPlugins(list, q, limit = 30) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { rows: [], total: 0 };
  const score = (p) => {
    const name = p.name.toLowerCase().replace(/[-_]+/g, ' ');
    if (name === words.join(' ')) return 3;
    return words.every((w) => name.includes(w)) ? 2 : words.some((w) => name.includes(w)) ? 1 : 0;
  };
  const hits = list.filter((p) => {
    const text = `${p.name} ${p.name.replace(/[-_]+/g, ' ')} ${p.description}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  hits.sort((a, b) => score(b) - score(a) || (b.installs || 0) - (a.installs || 0) || a.name.localeCompare(b.name));
  return { rows: hits.slice(0, limit), total: hits.length };
}

/**
 * host.run(account, args, { timeout, maxBuffer, cwd? }) runs `claude` for one account and gives { code, stdout, stderr },
 * or undefined when Claude Code isn't installed. folder(account) is the account's folder: a marketplace saved there can
 * give its plugins a category.
 */
function createPlugins({ run, folder = () => '', now = Date.now }) {
  const lists = new Map();

  /** { plugins: [{ id, name, description, marketplace, installs, place, tag, installed, enabled, scope }] }, kept 10 minutes. */
  async function list(acc, { force = false } = {}) {
    const had = lists.get(acc.id);
    if (!force && had && now() - had.at < LIST_AGE) return had.promise;
    const promise = read(acc);
    lists.set(acc.id, { at: now(), promise });
    try {
      return await promise;
    } catch (e) {
      if (lists.get(acc.id) && lists.get(acc.id).promise === promise) lists.delete(acc.id);
      throw e;
    }
  }

  /** Categories a marketplace gives its plugins, from the copy Claude Code keeps: Map(plugin name -> tag). */
  async function categories(acc, marketplace) {
    const out = new Map();
    const base = folder(acc);
    if (!base) return out;
    try {
      const file = path.join(base, 'plugins', 'marketplaces', marketplace, '.claude-plugin', 'marketplace.json');
      if ((await fs.promises.stat(file)).size > MAX_MARKETPLACE) return out;
      for (const p of JSON.parse(await fs.promises.readFile(file, 'utf8')).plugins) {
        const tag = p && typeof p.name === 'string' && tagOf(p.category);
        if (tag) out.set(p.name, tag);
      }
    } catch {} // No saved copy: its plugins have no tag.
    return out;
  }

  async function read(acc) {
    const out = await run(acc, ['plugin', 'list', '--available', '--json'], { timeout: 45000, maxBuffer: 64 * 1024 * 1024 });
    let v;
    try {
      v = JSON.parse(out.stdout);
    } catch {
      throw new Error('no-list');
    }
    const installed = new Map();
    for (const p of Array.isArray(v.installed) ? v.installed : []) if (p && PLUGIN_ID.test(p.id) && !p.id.endsWith('@builtin')) installed.set(p.id, p);
    const rows = [];
    const seen = new Set();
    for (const p of Array.isArray(v.available) ? v.available : []) {
      if (!p || !PLUGIN_ID.test(p.pluginId) || seen.has(p.pluginId)) continue;
      seen.add(p.pluginId);
      const mine = installed.get(p.pluginId);
      rows.push({
        id: p.pluginId,
        name: String(p.name || p.pluginId.split('@')[0]),
        description: typeof p.description === 'string' ? p.description : '',
        marketplace: p.pluginId.split('@')[1],
        installs: Number.isFinite(p.installCount) ? p.installCount : null,
        place: placeOf(p),
        installed: !!mine,
        enabled: !!mine && mine.enabled === true,
        scope: mine ? mine.scope || 'user' : '',
      });
    }
    // Claude Code can leave installed plugins out of the available ones.
    for (const [id, p] of installed) {
      if (seen.has(id)) continue;
      rows.push({ id, name: id.split('@')[0], description: String(p.description || p.summary || ''), marketplace: id.split('@')[1], installs: null, place: null, installed: true, enabled: p.enabled === true, scope: p.scope || 'user' });
    }
    const tags = new Map();
    for (const m of [...new Set(rows.map((r) => r.marketplace))].slice(0, 30)) tags.set(m, await categories(acc, m));
    for (const r of rows) r.tag = (tags.get(r.marketplace) && tags.get(r.marketplace).get(r.id.split('@')[0])) || '';
    return { plugins: rows };
  }

  /**
   * action: 'install' | 'update' | 'disable' | 'enable' | 'uninstall'. `cwd` is the project folder for the project and local
   * scopes. Uninstalling keeps the plugin's saved data. Returns { ok, reason, message, updated? }:
   * updated is Claude Code's own word after an update ('up_to_date' when there was nothing newer), with the version `to`.
   */
  async function act(acc, action, id, { scope = 'user', cwd = '' } = {}) {
    if (!['install', 'update', 'disable', 'enable', 'uninstall'].includes(action) || typeof id !== 'string' || !PLUGIN_ID.test(id) || !SCOPES.has(scope)) return { ok: false, reason: 'refused', message: '' };
    if (scope !== 'user' && !cwd) return { ok: false, reason: 'no-project', message: '' };
    lists.delete(acc.id);
    const args = ['plugin', action, id, '--scope', scope, ...(action === 'uninstall' ? ['--keep-data'] : []), '--json'];
    const out = await run(acc, args, { timeout: 180000, ...(scope === 'user' ? {} : { cwd }) });
    lists.delete(acc.id);
    if (!out) return { ok: false, reason: 'no-claude', message: '' };
    if (out.timedOut) return { ok: false, reason: 'timeout', message: '' };
    const a = answerOf(out);
    if (a && a.outcome === 'ok') return { ok: true, reason: '', message: '', ...(action === 'update' ? { updated: String(a.updateOutcome || ''), to: String(a.newVersion || '') } : {}) };
    // A plugin that runs a command of its own to install needs the person to read that command in Claude Code first.
    if (a && a.shownCommand) return { ok: false, reason: 'command', message: '' };
    return { ok: false, reason: 'failed', message: String((a && a.message) || '').replace(/\s+/g, ' ').slice(0, 300) };
  }

  /** The plugins built into Claude Code: [{ id, title, about, enabled, locked }]. They are only in Claude Code's own list. */
  async function builtIn(acc) {
    const out = await run(acc, ['plugin', 'list', '--json'], { timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
    const all = JSON.parse(out.stdout);
    return (Array.isArray(all) ? all : [])
      .filter((p) => p && PLUGIN_ID.test(p.id) && p.id.endsWith('@builtin'))
      // Security ones are changed in Claude Code, which explains what each one protects.
      .map((p) => ({ id: p.id, title: String(p.displayName || p.id.split('@')[0]).slice(0, 80), about: String(p.summary || p.description || '').slice(0, 300), enabled: p.enabled === true, locked: !!p.lock || p.category === 'security' }));
  }

  /** What Claude Code counts in an installed plugin (detailsOf), or null. */
  async function details(acc, id, { cwd = '' } = {}) {
    if (typeof id !== 'string' || !PLUGIN_ID.test(id)) return null;
    const out = await run(acc, ['plugin', 'details', id], { timeout: 45000, ...(cwd ? { cwd } : {}) });
    return out && out.code === 0 ? detailsOf(out.stdout) : null;
  }

  return { list, act, builtIn, details, forget: (acc) => lists.delete(acc.id) };
}

module.exports = { PLUGIN_ID, SCOPES, placeOf, answerOf, detailsOf, searchPlugins, createPlugins };
