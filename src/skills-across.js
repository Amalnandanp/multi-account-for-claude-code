// Skills across accounts: which of the accounts in Account Hub have each personal skill, and copying a skill folder
// from one account to another.
//
// Each account has its own personal skills folder (`<config folder>/skills`, `~/.claude/skills` for the default
// account), so a skill added under one account is missing in the others. `matrix()` lists every personal skill folder
// of every account and compares the copies by a hash of their files. `copySkill()` copies one folder into another
// account's skills folder. It only ever writes inside `<account folder>/skills` of an account in the list, never
// replaces a skill unless asked to (and then only the copy the view showed), and never deletes one: a copy it
// replaces is moved to `skills/.account-hub/replaced/`. Skills the person uploaded to claude.ai count as personal too:
// Claude Code keeps a copy of each in the account's folder, which can be copied to other accounts but is never written.
// Plugin, company and Anthropic's claude.ai skills are not personal skills and are left out. Run: npm test
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const skills = require('./skills');

const LIMITS = {
  /** Files and bytes read (and copied) per skill folder; a bigger folder is shown but not copied. */
  files: 2000,
  bytes: 50 * 1024 * 1024,
  depth: 16,
  /** Skill folders read per account. */
  skills: 500,
  /** Header bytes read for the description. */
  header: 64 * 1024,
};
/** Account Hub's own folder inside a skills folder: copies in progress and copies that were replaced. */
const WORK_DIR = '.account-hub';
/** Folder names Claude Code keeps for itself in a personal skills folder. */
const RESERVED = new Set(['synced']);
/** Files that are never compared or copied. */
const IGNORED = new Set(['.DS_Store', 'Thumbs.db']);

class CopyError extends Error {
  constructor(reason, detail = '') {
    super(`${reason}${detail ? `: ${detail}` : ''}`);
    this.reason = reason;
  }
}

/** A skill folder name Account Hub will write: one plain name, no path, not hidden, not reserved. */
function safeName(n) {
  return typeof n === 'string' && n.length > 0 && n.length <= 200 && !n.startsWith('.') && !/[\\/\0:]/.test(n) && !RESERVED.has(n);
}

async function realOrNull(p) {
  try {
    return await fsp.realpath(p);
  } catch {
    return null;
  }
}
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);

/**
 * Every file of a skill folder, sorted by relative path. A link inside the folder is followed only when it points
 * somewhere inside the same skill folder; others are counted in `skipped` and left out. Stops at the limits.
 */
async function walk(root) {
  const realRoot = await fsp.realpath(root);
  const out = { files: [], skipped: 0, bytes: 0, mtimeMs: 0, tooBig: false };
  const seen = new Set([realRoot]);
  const stack = [{ abs: realRoot, rel: '', depth: 0 }];
  while (stack.length && !out.tooBig) {
    const d = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(d.abs, { withFileTypes: true });
    } catch {
      out.skipped++;
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (IGNORED.has(e.name)) continue;
      const abs = path.join(d.abs, e.name);
      const rel = d.rel ? `${d.rel}/${e.name}` : e.name;
      let target = abs;
      let st;
      try {
        st = await fsp.lstat(abs);
        if (st.isSymbolicLink()) {
          const real = await realOrNull(abs);
          if (!real || !inside(real, realRoot)) {
            out.skipped++;
            continue;
          }
          target = real;
          st = await fsp.stat(real);
        }
      } catch {
        out.skipped++;
        continue;
      }
      if (st.isDirectory()) {
        const real = target === abs ? abs : target;
        if (seen.has(real)) continue;
        seen.add(real);
        if (d.depth + 1 > LIMITS.depth) {
          out.skipped++;
          continue;
        }
        stack.push({ abs: real, rel, depth: d.depth + 1 });
      } else if (st.isFile()) {
        out.files.push({ rel, abs: target, size: st.size, mtimeMs: st.mtimeMs });
        out.bytes += st.size;
        if (st.mtimeMs > out.mtimeMs) out.mtimeMs = st.mtimeMs;
        if (out.files.length > LIMITS.files || out.bytes > LIMITS.bytes) out.tooBig = true;
      } else out.skipped++;
      if (out.tooBig) break;
    }
  }
  out.files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

/** File hashes by path, size and modified time, so an unchanged file isn't read again. */
const fileHashes = new Map();
async function fileHash(f) {
  const key = `${f.abs}\n${f.size}\n${f.mtimeMs}`;
  if (fileHashes.has(key)) return fileHashes.get(key);
  const h = crypto.createHash('sha256').update(await fsp.readFile(f.abs)).digest('hex');
  if (fileHashes.size > 5000) fileHashes.clear();
  fileHashes.set(key, h);
  return h;
}

/** A hash of a skill folder's files (names and contents), its newest file time and its size. */
async function hashFolder(dir) {
  const w = await walk(dir);
  const h = crypto.createHash('sha256');
  for (const f of w.files) h.update(`${f.rel}\0${await fileHash(f)}\n`);
  return { hash: h.digest('hex'), mtimeMs: w.mtimeMs, files: w.files.length, bytes: w.bytes, skipped: w.skipped, tooBig: w.tooBig };
}

/** A skill's description from its SKILL.md header, or ''. */
async function description(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(LIMITS.header);
    const { bytesRead } = await fh.read(buf, 0, LIMITS.header, 0);
    const f = skills.parseFrontmatter(buf.subarray(0, bytesRead).toString('utf8')).fields || {};
    return typeof f.description === 'string' ? f.description : '';
  } catch {
    return '';
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

/**
 * The personal skills in one account folder: [{ name, description, hash, mtimeMs, files, tooBig, symlink }]. Only
 * `<folder>/skills/<name>/SKILL.md` counts (the folders Claude Code reads); hidden folders and claude.ai's `synced`
 * folder are left out.
 */
const personalSkills = (folder) => skillsIn(path.join(folder, 'skills'));

/** The skill folders directly inside `root`, as personalSkills() describes them. */
async function skillsIn(root) {
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const realRoot = await realOrNull(root);
  const out = [];
  const names = entries.filter((e) => !e.name.startsWith('.') && !RESERVED.has(e.name)).sort((a, b) => a.name.localeCompare(b.name));
  for (const e of names.slice(0, LIMITS.skills)) {
    const dir = path.join(root, e.name);
    const symlink = e.isSymbolicLink();
    const real = await realOrNull(dir);
    if (!real) continue;
    // A link back into a folder that holds this skills folder would loop (the scanner skips it too).
    if (symlink && realRoot && inside(realRoot, real)) continue;
    try {
      if (!(await fsp.stat(real)).isDirectory() || !(await fsp.stat(path.join(dir, 'SKILL.md'))).isFile()) continue;
    } catch {
      continue;
    }
    const h = await hashFolder(dir);
    out.push({ name: e.name, description: await description(path.join(dir, 'SKILL.md')), symlink, ...h });
  }
  return out;
}

/**
 * The skills an account uploaded to claude.ai, from the copies Claude Code keeps in `<folder>/plugins/synced`, each
 * with `uploaded: true` and the folder it is in (`dir`). `accountUuid` picks the account's own uploads.
 */
async function uploadedSkills(folder, accountUuid) {
  const out = [];
  for (const p of (await skills.syncedPlugins(folder, accountUuid)).filter((x) => x.uploaded)) {
    for (const root of (await skills.pluginInfo(p)).folders) {
      for (const s of await skillsIn(root)) if (!out.some((x) => x.name === s.name)) out.push({ ...s, uploaded: true, dir: path.join(root, s.name) });
    }
  }
  return out;
}

/** Everything the person made in an account: its skills folder, then its uploads that have no copy there. */
async function ownSkills(folder, accountUuids) {
  const out = await personalSkills(folder);
  for (const id of accountUuids) for (const s of await uploadedSkills(folder, id)) if (!out.some((x) => x.name === s.name)) out.push(s);
  return out;
}

/** Two letters for an account's avatar, as the side panel draws them. */
function initials(label) {
  const words = String(label || '')
    .trim()
    .split(/\s+/)
    .map((w) => w.match(/[\p{L}\p{N}]/gu) || [])
    .filter((w) => w.length);
  if (!words.length) return '?';
  const pair = words.length > 1 ? [words[0][0], words[1][0]] : words[0].slice(0, 2);
  return pair.join('').toUpperCase();
}

/** The folder Account Hub reads and writes for an account: `folder` from the account list, else from configDir. */
const folderOf = (acc, home) => path.resolve(acc.folder || skills.folderOf(acc, home || os.homedir()));

/**
 * One column per account folder (two accounts that share a folder share a column), in the list's order.
 * [{ id, label, active, also: [labels], ids: [account ids], folder, exists }]
 */
async function columns(accounts, home) {
  const cols = [];
  const byFolder = new Map();
  for (const a of accounts) {
    const folder = folderOf(a, home);
    const real = (await realOrNull(folder)) || folder;
    const same = byFolder.get(real);
    if (same) {
      same.also.push(a.label);
      same.ids.push(a.id);
      same.uuids.add(a.accountUuid || '');
      if (a.active) same.active = true;
      continue;
    }
    const col = { id: a.id, label: a.label, initials: initials(a.label), active: !!a.active, also: [], ids: [a.id], uuids: new Set([a.accountUuid || '']), folder, exists: (await realOrNull(folder)) !== null };
    byFolder.set(real, col);
    cols.push(col);
  }
  return cols;
}

/**
 * The across-accounts view for the account shown (`picked`):
 * {
 *   accounts: [{ id, label, initials, active, picked, also, exists }],
 *   rows: [{ name, description, from, cells: { [accountId]: { state: 'has' | 'missing' | 'differs', hash?, tooBig?, uploaded? } } }],
 *   counts: { skills, missing, differs },
 * }
 * Each row is compared with one copy, `from`: the shown account's copy when it has one, else the newest copy. Copies
 * with the same files are 'has'; others 'differs'. `uploaded` marks a copy that is on claude.ai, not in the skills
 * folder. The shown account's skills come first. No paths are included.
 */
async function matrix({ accounts, picked, home }) {
  const cols = await columns(accounts, home);
  const pickedCol = cols.find((c) => c.ids.includes(picked)) || null;
  const lists = new Map();
  for (const c of cols) lists.set(c.id, await ownSkills(c.folder, c.uuids));
  const mine = new Set(pickedCol ? lists.get(pickedCol.id).map((s) => s.name) : []);
  const names = [...new Set([...lists.values()].flat().map((s) => s.name))].sort((a, b) => mine.has(b) - mine.has(a) || a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const rows = [];
  let missing = 0;
  let differs = 0;
  for (const name of names) {
    const copies = new Map();
    for (const c of cols) {
      const s = lists.get(c.id).find((x) => x.name === name);
      if (s) copies.set(c.id, s);
    }
    let from = pickedCol && copies.has(pickedCol.id) ? pickedCol.id : '';
    if (!from) {
      let best = -1;
      for (const [id, s] of copies) if (s.mtimeMs > best) [best, from] = [s.mtimeMs, id];
    }
    const ref = copies.get(from);
    const cells = {};
    for (const c of cols) {
      const s = copies.get(c.id);
      if (!s) {
        cells[c.id] = { state: 'missing' };
        missing++;
      } else {
        const same = s.hash === ref.hash;
        if (!same) differs++;
        cells[c.id] = { state: same ? 'has' : 'differs', hash: s.hash, tooBig: s.tooBig, files: s.files, uploaded: !!s.uploaded };
      }
    }
    rows.push({ name, description: ref.description, from, tooBig: ref.tooBig, cells });
  }
  return {
    accounts: cols.map((c) => ({ id: c.id, label: c.label, initials: c.initials, active: c.active, picked: !!pickedCol && c.id === pickedCol.id, also: c.also, exists: c.exists })),
    rows,
    counts: { skills: rows.length, missing, differs },
  };
}

/** `name-2026-12-20-1430` (and `-2`, `-3`… when that is taken) for a replaced copy. */
async function backupPath(dir, name, now) {
  const d = new Date(now);
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  for (let i = 1; i < 1000; i++) {
    const p = path.join(dir, `${name}-${stamp}${i > 1 ? `-${i}` : ''}`);
    try {
      await fsp.lstat(p);
    } catch {
      return p;
    }
  }
  throw new CopyError('not-saved', 'no free backup name');
}

async function exists(p) {
  try {
    await fsp.lstat(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copies the personal skill `name` from one account folder to another.
 * opts: { name, fromFolder, fromDir?: the skill's folder when it isn't in fromFolder's skills folder, toFolder, replace = false, expect?: hash of the copy being replaced, now? }
 * Returns { replaced: boolean, backup: path or '', skipped: number of links left out }.
 * Throws CopyError with reason: 'bad-name', 'no-source', 'no-folder', 'same-folder', 'exists', 'changed', 'too-big',
 * 'not-saved'.
 */
async function copySkill({ name, fromFolder, fromDir = '', toFolder, replace = false, expect = '', now = Date.now() }) {
  if (!safeName(name)) throw new CopyError('bad-name');
  const srcSkills = path.join(fromFolder, 'skills');
  const dstSkills = path.join(toFolder, 'skills');
  const src = fromDir || path.join(srcSkills, name);
  try {
    if (!(await fsp.stat(path.join(src, 'SKILL.md'))).isFile()) throw new Error();
  } catch {
    throw new CopyError('no-source');
  }
  try {
    if (!(await fsp.stat(toFolder)).isDirectory()) throw new Error();
  } catch {
    throw new CopyError('no-folder');
  }
  await fsp.mkdir(dstSkills, { recursive: true });
  const realDst = await fsp.realpath(dstSkills);
  const realSrcSkills = await realOrNull(srcSkills);
  if (!fromDir && realSrcSkills && realSrcSkills === realDst) throw new CopyError('same-folder');
  const realSrc = await fsp.realpath(src);
  // Never copy a folder into itself.
  if (inside(realDst, realSrc)) throw new CopyError('same-folder');

  const target = path.join(dstSkills, name);
  const had = await exists(target);
  if (had && !replace) throw new CopyError('exists');
  if (had && expect) {
    const cur = await hashFolder(target).catch(() => null);
    if (!cur || cur.hash !== expect) throw new CopyError('changed');
  }

  const w = await walk(src);
  if (w.tooBig) throw new CopyError('too-big');

  // Copy into Account Hub's own folder first, then move the finished copy into place in one step.
  const work = path.join(dstSkills, WORK_DIR);
  await fsp.mkdir(work, { recursive: true });
  const tmp = await fsp.mkdtemp(path.join(work, 'copying-'));
  const staged = path.join(tmp, name);
  let backup = '';
  try {
    await fsp.mkdir(staged);
    for (const f of w.files) {
      const to = path.join(staged, ...f.rel.split('/'));
      if (!inside(to, staged)) throw new CopyError('not-saved', 'bad file name');
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.copyFile(f.abs, to, fs.constants.COPYFILE_EXCL);
    }
    if (had) {
      const replacedDir = path.join(work, 'replaced');
      await fsp.mkdir(replacedDir, { recursive: true });
      backup = await backupPath(replacedDir, name, now);
      await fsp.rename(target, backup);
    }
    // Something may have appeared there since; never move over it.
    if (await exists(target)) throw new CopyError('exists');
    await fsp.rename(staged, target);
  } catch (e) {
    // Put a moved copy back if the new one didn't land.
    if (backup && !(await exists(target))) await fsp.rename(backup, target).catch(() => {});
    if (backup && (await exists(target)) && !(await exists(backup))) backup = '';
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    if (e instanceof CopyError) throw e;
    throw new CopyError('not-saved', e && e.code ? e.code : '');
  }
  await fsp.rmdir(tmp).catch(() => {});
  return { replaced: had, backup, skipped: w.skipped };
}

/**
 * The view's helper: a short-lived cache of the matrix, and copies by account id (looked up in the account list,
 * never a path from the webview).
 */
function createAcross({ home, maxAgeMs = 20000, now = Date.now } = {}) {
  let cached = null;
  return {
    async view(accounts, picked, { force = false } = {}) {
      const key = JSON.stringify([picked, accounts.map((a) => [a.id, a.label, folderOf(a, home), !!a.active, a.accountUuid || ''])]);
      if (!force && cached && cached.key === key && now() - cached.at < maxAgeMs) return cached.data;
      const data = await matrix({ accounts, picked, home });
      cached = { key, at: now(), data };
      return data;
    },
    invalidate() {
      cached = null;
    },
    /** { name, from, to, replace?, expect? } with account ids. */
    async copy(accounts, { name, from, to, replace = false, expect = '' }) {
      const src = accounts.find((a) => a.id === from);
      const dst = accounts.find((a) => a.id === to);
      if (!src || !dst) throw new CopyError('no-folder');
      cached = null;
      if (!safeName(name)) throw new CopyError('bad-name');
      // The same copy the view showed: the skills folder first, else the account's upload.
      const fromFolder = folderOf(src, home);
      const col = (await columns(accounts, home)).find((c) => c.ids.includes(from));
      const own = (await ownSkills(fromFolder, col ? col.uuids : [src.accountUuid || ''])).find((s) => s.name === name);
      return copySkill({ name, fromFolder, fromDir: own && own.uploaded ? own.dir : '', toFolder: folderOf(dst, home), replace, expect, now: now() });
    },
  };
}

module.exports = { LIMITS, WORK_DIR, CopyError, safeName, walk, hashFolder, personalSkills, uploadedSkills, columns, matrix, copySkill, createAcross, folderOf };
