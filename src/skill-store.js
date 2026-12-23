// skills.sh and GitHub for the Discover skills tab. The only file in the extension that uses the network, and only
// after the person ticks "Also search skills.sh": it sends the search words to skills.sh, and asks GitHub for stars,
// dates and the files of a skill they open. Four fixed hosts, https, no cookies or sign-in, answers with a size limit.
//
// A skill is read at one commit, and every file is checked against the hash GitHub's file list gives for it, so what is
// installed is what was shown. installSkill() writes a skill's files into a skills folder: never over one that is
// there, first into Account Hub's own folder, then moved into place in one step. Run: npm test
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const skills = require('./skills');
const checks = require('./skills-checks');
const { WORK_DIR, CopyError, safeName } = require('./skills-across');

const HOSTS = new Set(['skills.sh', 'www.skills.sh', 'api.github.com', 'raw.githubusercontent.com']);
const LIMITS = { files: 200, bytes: 5 * 1024 * 1024, answer: 20 * 1024 * 1024, text: 40000, results: 30, headers: 20 };
const REPO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const SKILL_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
/** Names Windows keeps for devices. */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
/** Files that hold text for Claude to read; anything else in a skill can be run or isn't readable here. */
const PLAIN = /\.(md|mdx|txt|json|ya?ml|csv|tsv|xml|html?|css|svg|png|jpe?g|gif|webp|pdf|toml|lock|ttf|otf|woff2?)$/i;

class StoreError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

/** GET one https address on a known host. Gives { status, headers, body: Buffer }; follows redirects between known hosts. */
function get(url, { timeout = 12000, max = LIMITS.answer, hops = 3, request = https.request } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.port || u.username || u.password) return reject(new StoreError('refused'));
    let done = false;
    const end = (f, v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      f(v);
    };
    const req = request(u, { method: 'GET', headers: { 'User-Agent': 'account-hub', Accept: 'application/json, text/plain, */*' } }, (res) => {
      const to = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && to) {
        res.resume();
        if (!hops) return end(reject, new StoreError('offline'));
        let next;
        try {
          next = new URL(to, u).href;
        } catch {
          return end(reject, new StoreError('offline'));
        }
        return end(resolve, get(next, { timeout, max, hops: hops - 1, request }));
      }
      const parts = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > max) {
          req.destroy();
          return end(reject, new StoreError('too-big'));
        }
        parts.push(c);
      });
      res.on('end', () => end(resolve, { status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
      res.on('error', () => end(reject, new StoreError('offline')));
    });
    // One limit for the whole answer, so a slow drip can't hold it open.
    const timer = setTimeout(() => {
      req.destroy();
      end(reject, new StoreError('offline'));
    }, timeout);
    req.on('error', () => end(reject, new StoreError('offline')));
    req.end();
  });
}

/** The hash git gives a file's contents. */
const blobSha = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9._]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
/** May this path from a repository be written inside a skill folder? */
function safeRel(rel) {
  return rel.length <= 400 && rel.split('/').every((s) => s && s !== '.' && s !== '..' && s.toLowerCase() !== '.git' && !/[\\:*?"<>|\u0000-\u001f\u007f]/.test(s) && !/[. ]$/.test(s) && !DEVICE.test(s));
}

/** fetch(url, options) is get() above; tests pass their own. */
function createStore({ fetch = get, now = Date.now } = {}) {
  const stars = new Map();
  const read = new Map();

  async function json(url) {
    const r = await fetch(url);
    if (r.status === 404 || r.status === 409 || r.status === 451) throw new StoreError('gone');
    if (r.status === 403 || r.status === 429) throw new StoreError('limit');
    if (r.status !== 200) throw new StoreError('offline');
    try {
      return JSON.parse(r.body.toString('utf8'));
    } catch {
      throw new StoreError('offline');
    }
  }

  /** skills.sh results: { rows: [{ id, name, repo, installs }] }. `repo` is '' when it isn't a GitHub repository. */
  async function search(q) {
    const v = await json(`https://skills.sh/api/search?q=${encodeURIComponent(q)}&limit=${LIMITS.results}`);
    if (!v || !Array.isArray(v.skills)) throw new StoreError('offline');
    const rows = [];
    const seen = new Set();
    for (const s of v.skills) {
      if (!s || typeof s.skillId !== 'string' || !SKILL_ID.test(s.skillId) || typeof s.source !== 'string') continue;
      const id = `${s.source}/${s.skillId}`;
      if (seen.has(id) || rows.length >= LIMITS.results) continue;
      seen.add(id);
      rows.push({ id, name: s.skillId, by: s.source.slice(0, 140), repo: REPO.test(s.source) ? s.source : '', installs: Number.isFinite(s.installs) ? s.installs : null });
    }
    return { rows };
  }

  /** Stars for repositories, in one request for many: Map(repo in lower case -> number). Kept an hour; missing ones are left out. */
  async function starsFor(repos) {
    const want = [...new Set(repos.filter((r) => REPO.test(r)).map((r) => r.toLowerCase()))];
    const ask = want.filter((r) => !stars.has(r) || now() - stars.get(r).at > 3600000);
    for (let i = 0; i < ask.length; i += 20) {
      const part = ask.slice(i, i + 20);
      try {
        const v = await json(`https://api.github.com/search/repositories?per_page=50&q=${encodeURIComponent(part.map((r) => `repo:${r}`).join(' '))}`);
        for (const r of part) stars.set(r, { at: now(), n: null });
        for (const it of v.items || []) if (it && typeof it.full_name === 'string') stars.set(it.full_name.toLowerCase(), { at: now(), n: it.stargazers_count });
      } catch {
        break; // Stars are extra: the list is still useful without them.
      }
    }
    const out = new Map();
    for (const r of want) if (stars.has(r) && Number.isFinite(stars.get(r).n)) out.set(r, stars.get(r).n);
    return out;
  }

  /** Every file of a repository at `ref`: [{ path, sha, size, mode }]. */
  async function tree(repo, ref = 'HEAD') {
    const v = await json(`https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`);
    if (!Array.isArray(v.tree)) throw new StoreError('offline');
    if (v.truncated) throw new StoreError('too-big');
    return v.tree.filter((t) => t && typeof t.path === 'string' && t.type !== 'tree');
  }

  /** The newest commit that changed `dir`: { sha, at }. */
  async function lastChange(repo, dir, ref = '') {
    const v = await json(`https://api.github.com/repos/${repo}/commits?per_page=1${dir ? `&path=${encodeURIComponent(dir)}` : ''}${ref ? `&sha=${ref}` : ''}`);
    const c = Array.isArray(v) && v[0];
    if (!c || !/^[0-9a-f]{40}$/.test(c.sha)) throw new StoreError('gone');
    return { sha: c.sha, at: Date.parse(c.commit && c.commit.committer && c.commit.committer.date) || 0 };
  }

  async function file(repo, ref, p, max) {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/${ref}/${encPath(p)}`, { max });
    if (r.status === 404) throw new StoreError('changed');
    if (r.status !== 200) throw new StoreError(r.status === 429 || r.status === 403 ? 'limit' : 'offline');
    return r.body;
  }

  /** The folder of `skillId` in a repository's file list ('' is the top folder), or null. */
  async function folderOfSkill(repo, files, skillId) {
    const dirs = files.filter((f) => /(^|\/)SKILL\.md$/.test(f.path)).map((f) => f.path.slice(0, -'SKILL.md'.length).replace(/\/$/, ''));
    const depth = (d) => (d ? d.split('/').length : 0);
    dirs.sort((a, b) => depth(a) - depth(b) || a.localeCompare(b));
    const byFolder = dirs.find((d) => d.split('/').pop().toLowerCase() === skillId.toLowerCase());
    if (byFolder !== undefined) return byFolder;
    // The folder has another name: look for the skill's name in the headers.
    for (const d of dirs.slice(0, LIMITS.headers)) {
      const text = (await file(repo, 'HEAD', d ? `${d}/SKILL.md` : 'SKILL.md', LIMITS.bytes)).toString('utf8');
      if (slug((skills.parseFrontmatter(text).fields || {}).name) === slug(skillId)) return d;
    }
    return null;
  }

  /**
   * Reads one skill: { name, repo, dir, sha, updated, description, lines, text, files: [{ rel, data, exec }], scripts,
   * safety, skipped }. Kept while the tab is open, so installing uses exactly what was read.
   */
  function skill(row, { force = false } = {}) {
    if (!force && read.has(row.id)) return read.get(row.id);
    const p = readSkill(row);
    read.set(row.id, p);
    p.catch((e) => {
      if (e.reason !== 'gone') read.delete(row.id);
    });
    if (read.size > 40) read.delete(read.keys().next().value);
    return p;
  }

  async function readSkill({ repo, name }) {
    if (!REPO.test(repo) || !SKILL_ID.test(name)) throw new StoreError('gone');
    const all = await tree(repo);
    const dir = await folderOfSkill(repo, all, name);
    if (dir === null) throw new StoreError('gone');
    const { sha, at } = await lastChange(repo, dir);
    const under = all.filter((f) => !dir || f.path.startsWith(`${dir}/`)).map((f) => ({ ...f, rel: dir ? f.path.slice(dir.length + 1) : f.path }));
    // Links and repositories inside the repository are left out: they can point anywhere.
    const plain = under.filter((f) => f.type === 'blob' && f.mode !== '120000');
    if (plain.length > LIMITS.files || plain.reduce((n, f) => n + (f.size || 0), 0) > LIMITS.bytes) throw new StoreError('too-big');
    const lower = new Set();
    for (const f of plain) {
      // Two names that differ only in upper and lower case would be one file on most computers.
      if (!safeRel(f.rel) || lower.has(f.rel.toLowerCase())) throw new StoreError('bad-files');
      lower.add(f.rel.toLowerCase());
    }
    const files = [];
    for (let i = 0; i < plain.length; i += 8) {
      files.push(
        ...(await Promise.all(
          plain.slice(i, i + 8).map(async (f) => {
            const data = await file(repo, sha, f.path, LIMITS.bytes);
            if (blobSha(data) !== f.sha) throw new StoreError('changed');
            return { rel: f.rel, data, exec: f.mode === '100755' };
          })
        ))
      );
    }
    const main = files.find((f) => f.rel === 'SKILL.md');
    if (!main) throw new StoreError('changed');
    const text = main.data.toString('utf8');
    const { fields = {} } = skills.parseFrontmatter(text);
    const body = skills.bodyStats(skills.splitFrontmatter(text).body || '');
    const scripts = files.filter((f) => f.exec || (!PLAIN.test(f.rel) && !/(^|\/)(license|notice|readme|\.gitignore)$/i.test(f.rel))).map((f) => f.rel);
    return {
      name,
      repo,
      dir,
      sha,
      updated: at,
      description: typeof fields.description === 'string' ? fields.description : '',
      lines: text.split('\n').length,
      text: text.slice(0, LIMITS.text),
      files,
      scripts,
      safety: checks.safetyOf({ source: 'personal', kind: 'skill', fields, body }).map((x) => ({ label: x.label, text: x.text })),
      skipped: under.length - plain.length,
    };
  }

  /** What a plugin on GitHub holds: { updated, skills, agents, hooks, connectors }. */
  function plugin(row) {
    const key = `plugin ${row.id}`;
    if (read.has(key)) return read.get(key);
    const p = (async () => {
      const { repo, dir, sha } = row.place;
      const [all, change] = await Promise.all([tree(repo, sha || 'HEAD'), lastChange(repo, dir, sha)]);
      const rel = all.filter((f) => !dir || f.path.startsWith(`${dir}/`)).map((f) => (dir ? f.path.slice(dir.length + 1) : f.path));
      const n = (re) => rel.filter((r) => re.test(r)).length;
      return { updated: change.at, skills: n(/^skills\/[^/]+\/SKILL\.md$/) + n(/^commands\/.+\.md$/), agents: n(/^agents\/.+\.md$/), hooks: n(/^hooks\/hooks\.json$/) > 0, connectors: n(/^\.mcp\.json$/) > 0 };
    })();
    read.set(key, p);
    p.catch(() => read.delete(key));
    return p;
  }

  return { search, starsFor, skill, plugin };
}

const lstat = (p) => fsp.lstat(p).catch(() => null);

/** Writes a skill's files into a new folder `into`/`name`. */
async function writeFiles(into, name, files) {
  const root = path.join(into, name);
  await fsp.mkdir(root);
  for (const f of files) {
    if (!safeRel(f.rel)) throw new CopyError('not-saved', 'bad file name');
    const to = path.join(root, ...f.rel.split('/'));
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.writeFile(to, f.data, { flag: 'wx', mode: f.exec ? 0o755 : 0o644 });
  }
  return root;
}

/**
 * Installs a skill that was read into `skillsDir`/<name>. `base` is a folder that must exist and must hold skillsDir
 * once links are followed (an account folder, a project), so a link in a project can't send the files elsewhere.
 * `linkInto` lists more skills folders that each get a link to it; those that already have the name are left alone.
 * Gives { path, linked, kept } (counts); throws CopyError 'exists', 'bad-name', 'no-folder' or 'not-saved'.
 */
async function installSkill({ name, files, skillsDir, base, linkInto = [] }) {
  if (!safeName(name) || !SKILL_ID.test(name) || DEVICE.test(name) || name.endsWith('.') || checks.reservedSync(name)) throw new CopyError('bad-name');
  let realBase;
  try {
    realBase = await fsp.realpath(base);
    if (!(await fsp.stat(realBase)).isDirectory()) throw new Error();
  } catch {
    throw new CopyError('no-folder');
  }
  const target = path.join(skillsDir, name);
  let tmp = '';
  try {
    // Before anything is made: the nearest folder that exists must already be inside `base`.
    let near = skillsDir;
    while (!(await lstat(near)) && path.dirname(near) !== near) near = path.dirname(near);
    const inBase = (p) => p === realBase || p.startsWith(realBase + path.sep);
    if (!inBase(await fsp.realpath(near))) throw new CopyError('no-folder');
    if (await lstat(target)) throw new CopyError('exists');
    const work = path.join(skillsDir, WORK_DIR);
    await fsp.mkdir(work, { recursive: true });
    if (!inBase(await fsp.realpath(work))) throw new CopyError('no-folder');
    tmp = await fsp.mkdtemp(path.join(work, 'copying-'));
    const staged = await writeFiles(tmp, name, files);
    if (await lstat(target)) throw new CopyError('exists');
    await fsp.rename(staged, target);
  } catch (e) {
    if (tmp) await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw e instanceof CopyError ? e : new CopyError('not-saved', (e && e.code) || '');
  }
  await fsp.rmdir(tmp).catch(() => {});
  let linked = 0;
  let kept = 0;
  for (const dir of linkInto) {
    try {
      if (!(await fsp.stat(path.dirname(dir))).isDirectory()) throw new Error();
      await fsp.mkdir(dir, { recursive: true });
      await fsp.symlink(target, path.join(dir, name), process.platform === 'win32' ? 'junction' : 'dir');
      linked++;
    } catch {
      kept++;
    }
  }
  return { path: target, linked, kept };
}

/** Puts a skill's files in a new private temp folder, so Review can read them before anything is installed. Gives SKILL.md's path. */
async function reviewCopy({ name, files }) {
  if (!safeName(name) || !SKILL_ID.test(name)) throw new CopyError('bad-name');
  return path.join(await writeFiles(await fsp.mkdtemp(path.join(os.tmpdir(), 'account-hub-review-')), name, files), 'SKILL.md');
}

module.exports = { LIMITS, HOSTS, StoreError, get, blobSha, safeRel, createStore, installSkill, reviewCopy };
