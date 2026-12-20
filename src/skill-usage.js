// Usage per skill: how often each skill ran and when it last ran, read from the account's Claude Code session files
// (<config folder>/projects/**/*.jsonl, the same files the Models view reads). Two kinds of line count:
// - Claude started a skill: an `assistant` line with a `tool_use` block named `Skill` (its input names the skill);
// - you started one: a `user` line you typed whose text starts with Claude Code's slash-command tags
//   (`<command-name>/name</command-name>`).
// Only the skill name, the time, who started it and the folder the session ran in are kept; no text. Read only,
// nothing leaves the computer. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const history = require('./history');

const DAY = 24 * 60 * 60 * 1000;
/** The Uses column counts this far back. */
const WINDOW_DAYS = 30;
/** Last used looks this far back (Claude Code deletes old session files by itself, after 30 days unless changed). */
const LOOK_BACK_DAYS = 180;
/** A finished read is kept this long. */
const TTL = 5 * 60 * 1000;
/** A skill name as Claude Code writes it: letters, digits, `-`, `_`, `.` and `:` between parts. */
const NAME = /^[\w.-]+(?::[\w.-]+)*$/;
const COMMAND_TAG = /<command-name>\/?([^<\s]{1,200})<\/command-name>/;

/** `pdf`, `/pdf`, `/pdf some args` → `pdf`; anything that isn't a skill name → ''. */
function cleanName(v) {
  if (typeof v !== 'string') return '';
  const n = v.trim().replace(/^\//, '').split(/\s/)[0];
  return n.length <= 200 && NAME.test(n) ? n : '';
}

/** The text of a user line: a string, or its text parts joined. */
function userText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n');
}

/**
 * The skill runs on one parsed line: [{ name, by: 'claude' | 'you', id }]. `id` keeps a run from counting twice when
 * a resumed session copies earlier lines into a new file.
 */
function runsOnLine(o) {
  if (!o || typeof o !== 'object') return [];
  const m = o.message;
  if (o.type === 'assistant' && m && Array.isArray(m.content)) {
    const out = [];
    for (const b of m.content) {
      if (!b || b.type !== 'tool_use' || b.name !== 'Skill' || !b.input || typeof b.input !== 'object') continue;
      const name = cleanName(b.input.skill || b.input.command || b.input.name);
      if (name) out.push({ name, by: 'claude', id: `t:${b.id || `${o.uuid || ''}:${out.length}`}` });
    }
    return out;
  }
  // Typed by you: not Claude Code's own notes (isMeta), not a sub-agent's prompt, not a skill Claude started.
  if (o.type === 'user' && m && !o.isMeta && !o.isSidechain && !o.sourceToolUseID && !o.toolUseResult) {
    const text = userText(m.content).trimStart();
    if (!text.startsWith('<command-name>') && !text.startsWith('<command-message>')) return [];
    const hit = COMMAND_TAG.exec(text.slice(0, 2000));
    const name = hit && cleanName(hit[1]);
    return name && o.uuid ? [{ name, by: 'you', id: `u:${o.uuid}` }] : [];
  }
  return [];
}

/** Skill runs in one session file between from and to: [{ name, by, t, cwd }]. Lines are skipped unless they can hold one. */
function readFile(file, from, to, seen, keep) {
  return new Promise((resolve) => {
    const runs = [];
    let stream;
    try {
      stream = fs.createReadStream(file, { encoding: 'utf8' });
    } catch {
      return resolve(runs);
    }
    stream.on('error', () => resolve(runs));
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', (line) => {
      if (!line.includes('"Skill"') && !line.includes('command-name>')) return;
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        return;
      }
      if (!keep(typeof o.entrypoint === 'string' ? o.entrypoint : '')) return;
      const t = Date.parse(o.timestamp || '');
      if (isNaN(t) || t < from || t > to) return;
      for (const r of runsOnLine(o)) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        runs.push({ name: r.name, by: r.by, t, cwd: typeof o.cwd === 'string' ? o.cwd : '' });
      }
    });
    rl.on('close', () => resolve(runs));
  });
}

/**
 * Every skill run in an account's session files over the last LOOK_BACK_DAYS, oldest first. `sources` is the account's
 * Claude folder, or [{ folder, only?: [entrypoints], skip?: [entrypoints] }] as for the Models view.
 */
async function readRuns(sources, now = Date.now()) {
  const from = now - LOOK_BACK_DAYS * DAY;
  const seen = new Set();
  const runs = [];
  for (const src of typeof sources === 'string' ? [{ folder: sources }] : sources) {
    const keep = (e) => (!src.only || src.only.includes(e)) && !(src.skip && src.skip.includes(e));
    for (const f of history.sessionFiles(src.folder, from)) runs.push(...(await readFile(f, from, now + 60000, seen, keep)));
  }
  return runs.sort((a, b) => a.t - b.t);
}

/** True when `dir` is `root` or inside it. */
function inside(dir, root) {
  if (!dir || !root) return false;
  const rel = path.relative(root, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Uses of one skill: { uses, you, claude } over the last WINDOW_DAYS, and { last, lastBy } over all runs read.
 * `names` are the names a run may use for it; `root` limits runs to sessions in that folder (project skills).
 */
function usageOf(runs, names, { root = '', now = Date.now() } = {}) {
  const since = now - WINDOW_DAYS * DAY;
  const out = { uses: 0, you: 0, claude: 0, last: 0, lastBy: '' };
  for (const r of runs) {
    if (!names.includes(r.name) || (root && !inside(r.cwd, root))) continue;
    if (r.t >= since) {
      out.uses++;
      out[r.by]++;
    }
    if (r.t >= out.last) {
      out.last = r.t;
      out.lastBy = r.by;
    }
  }
  return out;
}

/**
 * Reads in the background and keeps each account's runs for TTL. get() returns what is known now ({ runs, at } or
 * null) and starts a read when there is none or it is old; onReady(key) runs when a read finishes.
 */
function createUsageCache({ read = readRuns, ttl = TTL, now = () => Date.now() } = {}) {
  const done = new Map();
  const reading = new Map();
  return {
    get(key, sources, onReady = () => {}, { force = false } = {}) {
      const hit = done.get(key);
      const fresh = hit && now() - hit.at < ttl && !force;
      if (!fresh && !reading.has(key)) {
        const p = Promise.resolve()
          .then(() => read(sources, now()))
          .catch(() => [])
          .then((runs) => {
            done.set(key, { runs, at: now() });
            reading.delete(key);
            onReady(key);
          });
        reading.set(key, p);
      }
      return hit || null;
    },
    /** The read in progress for `key`, if any (tests wait on it). */
    pending: (key) => reading.get(key) || null,
    clear() {
      done.clear();
    },
  };
}

module.exports = { readRuns, runsOnLine, usageOf, createUsageCache, cleanName, WINDOW_DAYS, LOOK_BACK_DAYS };
