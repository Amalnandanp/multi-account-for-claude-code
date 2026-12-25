// Discover connectors: searches the MCP Registry (registry.modelcontextprotocol.io) and turns its answer into results
// that `claude mcp add` can take. Only connectors reached over https are offered: one that runs a program on this computer,
// needs a key first or has an unusual address is counted, not shown. The registry checks who may publish a name:
// `com.notion/…` needs control of notion.com, `io.github.name/…` that GitHub account. Run: npm test
'use strict';
const { get, StoreError } = require('./skill-store');

const URL_BASE = 'https://registry.modelcontextprotocol.io/v0.1/servers';
const MAX_ROWS = 40;
/** Plain addresses only: nothing a Windows command line could read as more than text, and no place for a key. */
const ADDRESS = /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[A-Za-z0-9._~\/@-]*)?$/;
const plain = (t, max) => (typeof t === 'string' ? t.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Names that say nothing by themselves, as in `com.notion/mcp`. */
const GENERIC = /^(mcp|server|mcp-server|connector|api|remote|main|default|public)$/i;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/** Who the registry says published a name: { maker, domain, label }. */
function makerOf(name) {
  const [space, rest = ''] = name.split('/');
  const parts = space.split('.');
  if (parts[0] === 'io' && parts[1] === 'github' && parts[2]) return { maker: `${parts.slice(2).join('.')} on GitHub`, domain: '', label: '', rest };
  // The whole checked name, not its last two parts: for `uk.co.name` those would match every .co.uk address.
  const domain = parts.slice().reverse().join('.').toLowerCase();
  return { maker: domain, domain, label: (parts[1] || '').toLowerCase(), rest };
}

/** The short name Claude Code saves it under. */
const shortName = (title) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');

/** One registry entry as a result, or null when it can't be offered. */
function toResult(entry) {
  const s = entry && entry.server;
  const official = ((entry && entry._meta) || {})['io.modelcontextprotocol.registry/official'] || {};
  if (!s || typeof s.name !== 'string' || !/^[A-Za-z0-9.-]+\/[A-Za-z0-9._-]+$/.test(s.name) || (official.status && official.status !== 'active')) return null;
  const usable = (r) => r && typeof r.url === 'string' && r.url.length <= 300 && ADDRESS.test(r.url) && !(Array.isArray(r.headers) && r.headers.some((h) => h && h.isRequired));
  const remotes = Array.isArray(s.remotes) ? s.remotes : [];
  const r = remotes.find((x) => usable(x) && x.type === 'streamable-http') || remotes.find((x) => usable(x) && x.type === 'sse');
  if (!r) return null;
  const { maker, domain, label, rest } = makerOf(s.name);
  const title = plain(s.title, 80).replace(/\s+MCP(\s+server)?$/i, '') || cap(GENERIC.test(rest) ? label || rest : rest.replace(/[-_]+/g, ' '));
  const name = shortName(title);
  if (!name) return null;
  const host = new URL(r.url).hostname;
  return { id: s.name, title, name, about: plain(s.description, 300), maker, label, host, url: r.url, transport: r.type === 'sse' ? 'sse' : 'http', own: !!domain && (host === domain || host.endsWith(`.${domain}`)) };
}

/** Best first: a maker whose web address is the app's own name, then a title that matches, then the registry's order. */
function rank(r, q) {
  const words = q.toLowerCase();
  const joined = words.replace(/[^a-z0-9]+/g, '');
  if (r.own && r.label.replace(/-/g, '') === joined) return 0;
  if (r.title.toLowerCase() === words) return r.own ? 1 : 2;
  if (r.title.toLowerCase().includes(words)) return r.own ? 3 : 4;
  return 5;
}

/** search(q) gives { rows, skipped }, or throws a StoreError. fetch: get() of skill-store.js; tests pass their own. */
function createConnectorStore({ fetch = get } = {}) {
  return {
    async search(q) {
      const r = await fetch(`${URL_BASE}?search=${encodeURIComponent(q)}&version=latest&limit=100`, { max: 5 * 1024 * 1024 });
      if (r.status === 429) throw new StoreError('limit');
      let list;
      try {
        list = r.status === 200 ? JSON.parse(r.body.toString('utf8')).servers : null;
      } catch {}
      if (!Array.isArray(list)) throw new StoreError('offline');
      const seen = new Set();
      const all = list.map(toResult).filter((x) => x && !seen.has(x.url) && seen.add(x.url));
      const rows = all.map((x, i) => [rank(x, q), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
      return { rows: rows.slice(0, MAX_ROWS), skipped: list.length - all.length };
    },
  };
}

module.exports = { createConnectorStore, toResult, shortName, ADDRESS };
