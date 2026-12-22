// The context window of the model an account starts with, for "Room in the skill list" on the dashboard's Checks tab.
// The size depends on the account and the model together, so it is never guessed from a list: Claude Code says it.
// `claude -p /context` is answered by the CLI itself (no model call, nothing used from your limits). The caller runs it
// in a new empty folder; safe mode keeps hooks, plugins and MCP servers from starting, and only the account's own
// settings are read. Run: npm test
'use strict';
const { modelName } = require('./history');

const ARGS = ['-p', '/context', '--output-format', 'json', '--safe-mode', '--setting-sources', 'user', '--no-session-persistence'];
/** The models "Other models" asks about, by the short names Claude Code knows. */
const MODELS = ['fable', 'opus', 'sonnet', 'haiku'];
/** A reading is kept this long; Refresh reads again, but not within RETRY of the last read. */
const TTL = 5 * 60 * 1000;
const RETRY = 15 * 1000;

/** "200k" -> 200000, "1m" -> 1000000, "1.5m" -> 1500000; 0 for anything else. */
function tokensOf(text) {
  const m = /^([\d,]+(?:\.\d+)?)\s*([km])?$/i.exec(String(text || '').trim());
  if (!m) return 0;
  const n = Number(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1);
  return Number.isFinite(n) && n >= 1000 && n <= 1e9 ? Math.round(n) : 0;
}

/** { model, tokens } from what `claude -p /context --output-format json` printed, or null when it doesn't say. */
function parseContext(stdout) {
  let text;
  try {
    const out = JSON.parse(String(stdout || ''));
    if (!out || out.is_error || typeof out.result !== 'string') return null;
    text = out.result;
  } catch {
    return null;
  }
  const model = /^\*\*Model:\*\*[ \t]*(\S+)/m.exec(text);
  const size = /^\*\*Tokens:\*\*[^\n/]*\/[ \t]*([\d.,]+[ \t]*[km]?)(?=\s|\(|$)/im.exec(text);
  const tokens = size ? tokensOf(size[1]) : 0;
  return model && tokens ? { model: model[1].slice(0, 100), name: modelName(model[1]).slice(0, 100), tokens } : null;
}

/**
 * Keeps each account's reading. run(account, args): Promise<{ code, stdout } | undefined> runs `claude`;
 * signedIn(account) says whether to ask at all (signed out, Claude Code still answers, with a size that may be wrong).
 */
function createContextSizes({ run, signedIn = () => true, ttl = TTL, retry = RETRY, now = () => Date.now() }) {
  const done = new Map();
  const reading = new Map();
  const keyOf = (acc, what) => `${what}\n${acc.id}\n${acc.folder || acc.configDir || ''}`;

  async function ask(acc, args) {
    const r = await run(acc, args);
    return r && r.code === 0 ? parseContext(r.stdout) : null;
  }
  const readers = {
    own: (acc) => ask(acc, ARGS),
    // A short name this Claude Code doesn't know comes back as it was sent, with a size that means nothing.
    others: async (acc) => {
      const all = await Promise.all(MODELS.map((m) => ask(acc, [...ARGS, '--model', m]).then((c) => (c && c.model !== m ? c : null), () => null)));
      return all.filter((c, i) => c && all.findIndex((o) => o && o.model === c.model) === i);
    },
  };

  /** The last reading at once ({ state: 'ready', value }), or { state: 'reading' | 'unknown' }; onReady() after a change. */
  function get(what, acc, onReady, force) {
    if (!signedIn(acc)) return { state: 'signed-out' };
    const key = keyOf(acc, what);
    const hit = done.get(key);
    const age = hit ? now() - hit.at : Infinity;
    if (!reading.has(key) && (force ? age >= retry : age >= ttl)) {
      const p = Promise.resolve()
        .then(() => readers[what](acc))
        .catch(() => null)
        .then((value) => {
          const same = hit && JSON.stringify(hit.value) === JSON.stringify(value);
          done.set(key, { value, at: now() });
          reading.delete(key);
          if (!same) onReady();
        });
      reading.set(key, p);
    }
    if (!hit) return { state: 'reading' };
    return hit.value && (what === 'own' || hit.value.length) ? { state: 'ready', value: hit.value } : { state: 'unknown' };
  }

  return {
    own: (acc, onReady = () => {}, { force = false } = {}) => get('own', acc, onReady, force),
    others: (acc, onReady = () => {}, { force = false } = {}) => get('others', acc, onReady, force),
    /** The reads in progress (tests wait on them). */
    pending: () => Promise.all(reading.values()),
  };
}

module.exports = { ARGS, MODELS, tokensOf, parseContext, createContextSizes };
