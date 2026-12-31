// Numbers for the dashboard's Usage section, from what Claude Code already saves on this computer:
// - token counts of every reply in the session files (<config folder>/projects/**/*.jsonl), split by hour, model, app,
//   project, skill and effort. Text is never kept;
// - the weekly and 5-hour % readings of src/history.js.
// Claude Code deletes old session files (after 30 days unless changed), so the hourly totals by model and app are also
// kept in ~/.claude-multi-account-tokens.json. Project, skill and effort are never saved there.
// Nothing leaves the computer. Run: npm test
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const history = require('./history');
const { belongs, sessionOf, DESKTOP_ENTRY } = require('./desktop-chats');

const { HOUR, DAY, WEEK } = history;
/** The views go back this far. */
const LOOK_BACK = 13 * WEEK;
/** Saved hours older than this are dropped. */
const KEEP = 400 * DAY;
const TTL = 5 * 60000;

let logFile = path.join(os.homedir(), '.claude-multi-account-tokens.json');
/** Tests point the log at a temp file. */
const setFile = (f) => (logFile = f);

const DESKTOP = 'Desktop app';
const APPS = { 'claude-vscode': 'VS Code', 'claude-desktop': DESKTOP, cli: 'Terminal' };
const appOf = (e) => (Object.prototype.hasOwnProperty.call(APPS, e) ? APPS[e] : 'Other');
const n = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
const text = (v) => (typeof v === 'string' ? v.slice(0, 120) : '');

const NO_PROJECT = 'Chats without a project';
const HOME = os.homedir();

/** The desktop app's own folders for chats that were not opened in one, and the home folder itself. */
const isNoProject = (folder) => /[\\/]scratch-workspaces[\\/]/.test(folder) || path.relative(HOME, folder) === '';
/** A worktree counts as the project it belongs to. */
const mainFolder = (folder) => folder.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0].replace(/\.worktrees[\\/].*$/, '');

/** Where a folder is, as text: ~/work/shop. */
const placeOf = (folder) => (folder.startsWith(HOME) && /^[\\/]/.test(folder.slice(HOME.length)) ? `~${folder.slice(HOME.length)}` : folder);

/** The name of the project a chat was opened in: its folder's name. */
function projectOf(folder) {
  if (typeof folder !== 'string' || !folder) return '';
  if (isNoProject(folder)) return NO_PROJECT;
  return mainFolder(folder).split(/[\\/]/).filter(Boolean).pop() || '';
}

/**
 * Chats opened in a folder inside another project's folder count for the outer project: a Map from each opened folder
 * to { project, place, inside }: `place` is where the outer folder is (~ for the home folder), `inside` the way from the
 * outer folder to it ('' for the outer folder itself).
 * A folder with a .git of its own, or below one, is a project of its own.
 */
function groupProjects(folders, hasGit = (dir) => fs.existsSync(path.join(dir, '.git'))) {
  const opened = new Set(folders.filter((f) => f && !isNoProject(f)).map(mainFolder));
  const outer = (folder) => {
    let top = folder;
    for (let p = folder; p && !hasGit(p); ) {
      const up = p.replace(/[\\/][^\\/]*$/, '');
      if (up === p) break;
      p = up;
      if (opened.has(p)) top = p;
    }
    return top;
  };
  const out = new Map();
  for (const f of new Set(folders)) {
    if (!f || isNoProject(f)) {
      out.set(f, { project: projectOf(f), place: '', inside: '' });
      continue;
    }
    const main = mainFolder(f);
    const top = outer(main);
    out.set(f, { project: projectOf(top), place: placeOf(top), inside: main.slice(top.length).replace(/^[\\/]+/, '').replace(/\\/g, '/') });
  }
  return out;
}

/**
 * The folder a chat was opened in. Claude moves into subfolders while it works, and each line has the folder of that
 * moment; the session file's place (projects/<the opened folder, with - for every other character>/) says which of
 * the folders above it was the opened one. '' when none matches.
 */
function openedIn(cwd, file) {
  const parts = file.split(/[\\/]/);
  const slug = parts[parts.lastIndexOf('projects') + 1];
  for (let p = cwd; p; ) {
    if (p.replace(/[^a-zA-Z0-9]/g, '-') === slug) return p;
    const up = p.replace(/[\\/][^\\/]*$/, '');
    if (up === p) return '';
    p = up;
  }
  return '';
}

/** Input, cache write, cache read, output and thinking tokens of one reply (thinking is part of output). */
function countsOf(u) {
  const one = (x) => [
    n(x.input_tokens),
    n(x.cache_creation_input_tokens),
    n(x.cache_read_input_tokens),
    n(x.output_tokens),
    n(x.output_tokens_details && x.output_tokens_details.thinking_tokens),
  ];
  const top = one(u);
  if (top.some(Boolean) || !Array.isArray(u.iterations)) return top;
  return u.iterations.filter((x) => x && typeof x === 'object').map(one).reduce((a, b) => a.map((v, i) => v + b[i]), [0, 0, 0, 0, 0]);
}

/** One reply from a session line, or null: { id, t, entry, model, app, project, skill, effort, c: counts }. */
function replyOf(line) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  const m = o && o.type === 'assistant' && o.message;
  if (!m || !m.usage || typeof m.usage !== 'object' || typeof m.model !== 'string' || m.model.startsWith('<')) return null;
  const t = Date.parse(o.timestamp || '');
  const c = countsOf(m.usage);
  if (isNaN(t) || !c.some(Boolean)) return null;
  const entry = text(o.entrypoint);
  return {
    id: m.id ? `${m.id}:${o.requestId || ''}` : '',
    t,
    entry,
    model: history.modelName(m.model),
    app: appOf(entry),
    cwd: typeof o.cwd === 'string' ? o.cwd : '',
    folder: '',
    skill: text(o.attributionSkill),
    effort: text(o.effort),
    c,
  };
}

function readFile(file) {
  return new Promise((resolve) => {
    // A reply is written once per part while it streams: one entry each, with the largest counts.
    const byId = new Map();
    const loose = [];
    const done = () => {
      const all = [...byId.values(), ...loose];
      const opened = new Map();
      for (const r of all) if (!opened.has(r.cwd)) opened.set(r.cwd, openedIn(r.cwd, file));
      // A chat that went on in a folder outside the opened one still belongs to where it was opened.
      const start = [...opened.values()].find(Boolean) || (all[0] ? all[0].cwd : '');
      for (const r of all) {
        const from = opened.get(r.cwd) || start;
        r.folder = from;
        r.chat = sessionOf(file);
        // Helper agents Claude starts have files of their own, in the chat's folder.
        r.helper = /[\\/]subagents[\\/]/.test(file);
        // Only a desktop app chat needs its folder later, to tell whose it is.
        r.cwd = r.entry === DESKTOP_ENTRY ? from : '';
      }
      resolve(all);
    };
    const stream = fs.createReadStream(file, { encoding: 'utf8' });
    stream.on('error', done);
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    rl.on('line', (line) => {
      const r = replyOf(line);
      if (!r) return;
      if (!r.id) return loose.push(r);
      const was = byId.get(r.id);
      if (!was) return byId.set(r.id, r);
      was.c = was.c.map((v, i) => Math.max(v, r.c[i]));
      was.skill = was.skill || r.skill;
    });
    rl.on('close', done);
  });
}

/** Session files already read, by path: only files that changed are read again. */
const files = new Map();

/** Every reply of an account since `from`. `sources` as for the Models view; `guess` marks a desktop app chat without a known owner. */
async function readReplies(sources, from) {
  const seen = new Set();
  const out = [];
  for (const src of sources) {
    for (const f of history.sessionFiles(src.folder, from)) {
      let key;
      try {
        const st = fs.statSync(f);
        key = `${st.mtimeMs}:${st.size}`;
      } catch {
        continue;
      }
      let hit = files.get(f);
      if (!hit || hit.key !== key) files.set(f, (hit = { key, replies: await readFile(f) }));
      for (const r of hit.replies) {
        if (r.t < from) continue;
        const { mine, guess } = belongs(src, r.entry, f, r.cwd);
        if (!mine) continue;
        r.guess = guess;
        // A resumed session copies earlier lines into its new file.
        if (r.id && seen.has(r.id)) continue;
        if (r.id) seen.add(r.id);
        out.push(r);
      }
    }
  }
  return out;
}

const LOG_VERSION = 2;
// ---------- the hourly log: { version, accounts: { id: { "hour|model|app": [input, write, read, output, thinking, replies] } } } ----------

function loadLog() {
  let raw;
  try {
    raw = fs.readFileSync(logFile, 'utf8');
  } catch (e) {
    return e.code === 'ENOENT' ? { version: LOG_VERSION, accounts: {} } : null;
  }
  try {
    const d = JSON.parse(raw);
    if (!d || !d.accounts || typeof d.accounts !== 'object') return null;
    // Version 1 (test builds only) could hold another account's desktop app chats: counted again from the session files.
    return d.version === LOG_VERSION ? d : { version: LOG_VERSION, accounts: {} };
  } catch {
    return null;
  }
}

function saveLog(data) {
  const tmp = `${logFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, logFile);
  } catch {
    fs.rmSync(tmp, { force: true });
  }
}

const hourOf = (t) => Math.floor(t / HOUR) * HOUR;

/**
 * Merges what the session files hold now into the account's saved hours and returns those hours. The fuller count of
 * an hour wins, so hours whose files are gone stay. Desktop app chats without a known owner belong to the account
 * their hour was first saved for: the app may be signed in to another account later. An unreadable log is left alone.
 */
function mergeLog(id, replies, now) {
  const data = loadLog();
  const taken = new Set();
  for (const [other, rows] of Object.entries(data ? data.accounts : {}))
    if (other !== id) for (const k of Object.keys(rows)) if (k.endsWith(`|${DESKTOP}`)) taken.add(k.split('|')[0]);
  const live = {};
  for (const r of replies) {
    if (r.guess && taken.has(String(hourOf(r.t)))) continue;
    const k = `${hourOf(r.t)}|${r.model}|${r.app}`;
    const row = live[k] || (live[k] = [0, 0, 0, 0, 0, 0]);
    r.c.forEach((v, i) => (row[i] += v));
    row[5]++;
  }
  if (!data) return live;
  const mine = data.accounts[id] || {};
  const size = (r) => r[0] + r[1] + r[2] + r[3];
  let changed = !data.accounts[id];
  for (const [k, row] of Object.entries(live)) {
    if (!mine[k] || size(row) > size(mine[k])) {
      mine[k] = row;
      changed = true;
    }
  }
  for (const k of Object.keys(mine)) {
    if (Number(k.split('|')[0]) >= now - KEEP) continue;
    delete mine[k];
    changed = true;
  }
  data.accounts[id] = mine;
  if (changed) saveLog(data);
  return mine;
}

/** Removes an account's saved hours (when the account is removed). */
function forget(id) {
  const data = loadLog();
  if (!data || !data.accounts[id]) return;
  delete data.accounts[id];
  saveLog(data);
}

/**
 * The rows the views add up, one per hour and combination:
 * [hour, model, app, project, skill, effort, input, write, read, output, thinking, replies, inside, chat, helper]; the
 * names are indexes into `names` (-1: not known, for hours that are only in the log). `inside` is the folder in the
 * project the chat was opened in (-1: the project's own folder), `chat` a number per chat (-1: not known; its id is left
 * out) and `helper` 1 for a helper agent. `names.place` has the location of each project in `names.project`; projects
 * with the same name in two places stay apart.
 */
function factsOf(replies, saved, from) {
  const names = { model: [], app: [], project: [], skill: [], effort: [], inside: [], place: [] };
  const groups = groupProjects(replies.map((r) => r.folder));
  const idx = (dim, v) => {
    if (!v) return -1;
    const i = names[dim].indexOf(v);
    return i >= 0 ? i : names[dim].push(v) - 1;
  };
  const projectIdx = (name, place) => {
    if (!name) return -1;
    const i = names.project.findIndex((x, k) => x === name && names.place[k] === place);
    if (i >= 0) return i;
    names.place.push(place);
    return names.project.push(name) - 1;
  };
  const chats = new Map();
  const rows = new Map();
  const live = {};
  for (const r of replies) {
    const h = hourOf(r.t);
    const lk = `${h}|${r.model}|${r.app}`;
    // An hour of the desktop app that was saved for another account.
    if (!saved[lk]) continue;
    const { project, place, inside } = groups.get(r.folder);
    const within = idx('inside', inside);
    const head = [h, idx('model', r.model), idx('app', r.app), projectIdx(project, place), idx('skill', r.skill), idx('effort', r.effort)];
    if (!chats.has(r.chat)) chats.set(r.chat, chats.size);
    const tail = [within, chats.get(r.chat), r.helper ? 1 : 0];
    const k = [...head, ...tail].join('|');
    const row = rows.get(k) || [...head, 0, 0, 0, 0, 0, 0, ...tail];
    const sum = live[lk] || (live[lk] = [0, 0, 0, 0, 0, 0]);
    [...r.c, 1].forEach((v, i) => {
      row[6 + i] += v;
      sum[i] += v;
    });
    rows.set(k, row);
  }
  const out = [...rows.values()];
  for (const [k, row] of Object.entries(saved)) {
    const [h, model, app] = k.split('|');
    if (Number(h) < from) continue;
    const rest = row.map((v, i) => Math.max(0, v - (live[k] ? live[k][i] : 0)));
    if (rest.some(Boolean)) out.push([Number(h), idx('model', model), idx('app', app), -1, -1, -1, ...rest, -1, -1, 0]);
  }
  return { names, rows: out.sort((a, b) => a[0] - b[0]) };
}

/** Weekly windows, newest first, as lines: { start, reset, current, peak, line: [[t, %]], forecast: [[t, %]], hitAt, end, compare, average, most, fullSession, days }. */
function weeksOf(readings, now) {
  const wins = history.windowsOf(readings);
  return history.weekList(readings, now).map((reset, i) => {
    const v = history.weekView(readings, i, now);
    const w = wins.find((x) => Math.abs(x.reset - reset) < HOUR);
    const line = [];
    for (const r of w ? w.readings : []) {
      const last = line[line.length - 1];
      const p = Math.max(r.p, last ? last[1] : 0);
      // A flat stretch needs only its two ends.
      if (line.length > 1 && last[1] === p && line[line.length - 2][1] === p) last[0] = r.t;
      else line.push([r.t, p]);
    }
    const forecast = [];
    const f = v.forecast;
    if (f && !f.reached) {
      forecast.push([now, v.total]);
      const ahead = v.slots.filter((s) => s.predicted !== null);
      let p = f.end - ahead.reduce((a, s) => a + s.predicted, 0);
      const today = v.slots.find((s) => s.kind === 'today');
      if (f.hitAt) forecast.push([f.hitAt, 100]);
      else {
        if (today) forecast.push([today.end, p]);
        for (const s of ahead) forecast.push([s.end, (p += s.predicted)]);
      }
    }
    return { start: v.start, reset, current: v.current, peak: v.total, line, forecast, hitAt: f ? f.hitAt : null, basis: (f && f.basis) || '', end: f ? f.end : null, reachedAt: f ? f.reachedAt : null, compare: v.compare, average: v.average, most: v.most && { start: v.most.start, value: v.most.value }, fullSession: v.fullSession,
      // Each calendar day of the week, split into its 5-hour sessions (an unknown part has no session).
      days: v.slots.map((x) => ({ start: x.start, value: x.value, parts: x.sessions.map((p) => (p.unknown ? { value: p.value } : { start: p.start, end: p.end, peak: p.peak, value: p.value, week: p.total })) })) };
  });
}

/** Everything the Usage section shows for one account. */
async function board({ id, sources, usage, now = Date.now() }) {
  const from = now - LOOK_BACK;
  const replies = await readReplies(sources, from);
  const saved = mergeLog(id, replies, now);
  const readings = history.readingsOf(id);
  return {
    now,
    fetchedAt: (usage && usage.fetchedAt) || 0,
    limits: ((usage && usage.limits) || []).map((l) => ({ kind: l.kind, label: l.label, percent: l.percent, shown: l.shown, reset: Date.parse(l.resetsAt || '') || 0 })),
    spend: (usage && usage.spend) || null,
    weeks: weeksOf(readings, now),
    ...factsOf(replies, saved, from),
  };
}

/** The dashboard's provider. host: { sources(acc), usage(acc), fresh?(acc) }; fresh gets new limits before a Refresh reads them. A read is kept for 5 minutes per account. */
function createUsageSection({ host, now = () => Date.now() }) {
  const kept = new Map();
  return {
    async load(acc, { force } = {}) {
      const hit = kept.get(acc.id);
      if (hit && !force && now() - hit.at < TTL) return hit.data;
      if (force && host.fresh) await host.fresh(acc).catch(() => {});
      const data = await board({ id: acc.id, sources: host.sources(acc), usage: host.usage(acc), now: now() });
      kept.set(acc.id, { at: now(), data });
      return data;
    },
    onClose() {
      kept.clear();
      files.clear();
    },
    dispose() {
      this.onClose();
    },
  };
}

module.exports = { openedIn, board, createUsageSection, readReplies, mergeLog, factsOf, weeksOf, replyOf, projectOf, groupProjects, forget, setFile, LOOK_BACK };
