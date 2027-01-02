// The name a project goes by in the dashboard. A Git worktree's folder is often named after its branch, so a worktree goes by
// the name of the repository it belongs to. Only reads the small files Git keeps for a worktree; Git is never run.
// Run: npm test
'use strict';

const fs = require('fs');
const path = require('path');

const read = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
const real = (file) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return '';
  }
};

/** The main checkout a worktree belongs to, or '' when `root` isn't the top of a worktree. */
function mainOf(root) {
  const at = /^gitdir: (.+?)\r?\n?$/.exec(read(path.join(root, '.git')));
  if (!at) return '';
  // Both sides have to name each other, as Git writes them.
  const dir = path.resolve(root, at[1]);
  const named = (name) => {
    const t = read(path.join(dir, name)).trim();
    return t && path.resolve(dir, t);
  };
  const common = named('commondir');
  const back = named('gitdir');
  const mine = common && path.basename(common) === '.git' && path.dirname(dir) === path.join(common, 'worktrees') && back && real(back);
  return mine && mine === real(path.join(root, '.git')) ? path.dirname(common) : '';
}

const projectName = (folder) => (folder ? path.basename(mainOf(folder) || folder) : '');

module.exports = { mainOf, projectName };
