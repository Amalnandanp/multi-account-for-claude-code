// Keeps a project's `.claude/settings.local.json` out of Git, as Claude Code does when it writes that file itself.
// Only files are read, and Git is never run: statusOf() says whether Git has the file already or ignores it, and keepOut()
// adds one line to the repository's own `.git/info/exclude`, which is on this computer only. Run: npm test
'use strict';
const fsp = require('fs').promises;
const path = require('path');
const { repoRoot } = require('./skills');

const LINE = '**/.claude/settings.local.json';
/** Lines that ignore the file, as people and Claude Code write them. Another way to write it only means one line more. */
const COVERS = /^(\*\*\/|\/)?(\.claude(\/(\*\*?)?)?|(\.claude\/)?(settings\.local\.json|settings\.local\.\*|\*\.local\.json|\*\.local\.\*))$/;
const MAX_INDEX = 64 * 1024 * 1024;

const read = (file) => fsp.readFile(file, 'utf8').catch(() => '');
/** The last line about the file decides, as in Git. */
function covers(text) {
  let yes = false;
  for (const l of text.split(/\r?\n/).map((x) => x.trim())) {
    if (COVERS.test(l)) yes = true;
    else if (l.startsWith('!') && COVERS.test(l.slice(1))) yes = false;
  }
  return yes;
}
const isReal = (p, kind) => fsp.lstat(p).then((st) => (kind === 'dir' ? st.isDirectory() : st.isFile()), () => false);

/** The repository's .git folder. A worktree's or submodule's .git is a file that names a place, so it isn't followed. */
async function gitOf(file) {
  const root = await repoRoot(path.dirname(file));
  if (!root) return null;
  const git = path.join(root, '.git');
  return { root, git: (await isReal(git, 'dir')) ? git : '' };
}
/** Git's own list for every repository, when its settings don't name another one. */
async function everywhere(home) {
  const named = await Promise.all([path.join(home, '.gitconfig'), path.join(home, '.config', 'git', 'config')].map(read));
  return named.some((t) => /excludesfile/i.test(t)) ? '' : read(path.join(home, '.config', 'git', 'ignore'));
}

/** 'none' (no repository), 'tracked' (Git has the file, so ignoring it does nothing), 'ignored' or 'open'. */
async function statusOf(file, home) {
  const at = await gitOf(file);
  if (!at) return 'none';
  const rel = path.relative(at.root, file).split(path.sep).join('/');
  if (at.git) {
    const index = path.join(at.git, 'index');
    const st = await fsp.stat(index).catch(() => null);
    if (st && st.size <= MAX_INDEX && (await fsp.readFile(index).catch(() => Buffer.alloc(0))).includes(`${rel}\0`)) return 'tracked';
  }
  const dirs = rel.split('/').slice(0, -1).map((_, i, all) => path.join(at.root, ...all.slice(0, i + 1)));
  const lists = await Promise.all([...(at.git ? [path.join(at.git, 'info', 'exclude')] : []), ...[at.root, ...dirs].map((d) => path.join(d, '.gitignore'))].map(read));
  return [...lists, await everywhere(home)].some(covers) ? 'ignored' : 'open';
}

/** Has Git ignore the file when it doesn't yet. Gives the status after that. */
async function keepOut(file, home) {
  const was = await statusOf(file, home);
  if (was !== 'open') return was;
  const { git } = await gitOf(file);
  const info = git && path.join(git, 'info');
  try {
    if (!info) return was;
    await fsp.mkdir(info).catch((e) => e.code !== 'EEXIST' && Promise.reject(e));
    const list = path.join(info, 'exclude');
    const there = await fsp.lstat(list).catch(() => null);
    // Never through a link, which could lead to another file.
    if (!(await isReal(info, 'dir')) || (there && !there.isFile())) return was;
    const text = await read(list);
    await fsp.appendFile(list, `${text && !text.endsWith('\n') ? '\n' : ''}${LINE}\n`);
  } catch {
    return was;
  }
  return statusOf(file, home);
}

module.exports = { statusOf, keepOut, LINE };
