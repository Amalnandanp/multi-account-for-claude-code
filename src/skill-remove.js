// Remove for a personal skill (the Skills view's details): what removing it touches, and doing it. The skill's folder
// goes to the Trash, never deleted for good. A skill can be one folder that several accounts use through links, so
// planRemove() says which accounts have it and whether only this account can drop it. Run: npm test
'use strict';
const fsp = require('fs').promises;
const path = require('path');
const { safeName } = require('./skills-across');

const real = (p) => fsp.realpath(p).catch(() => '');

/**
 * opts: { name: the skill's folder name, folder: the shown account's folder, accounts: [{ label, folder }], sharedDir:
 * the folder for skills shared by all accounts }.
 * Gives { entries: [{ path, link, mine }], labels: the accounts that have this copy, here: can only this account drop
 * it?, original: the folder to trash when removing it everywhere, or '' when it lives somewhere else and stays }, or
 * null when there is no such skill.
 */
async function planRemove({ name, folder, accounts, sharedDir }) {
  if (!safeName(name)) return null;
  const mineDir = await real(path.join(folder, 'skills'));
  const target = mineDir && (await real(path.join(mineDir, name)));
  if (!target) return null;
  const entries = new Map();
  const labels = [];
  const dirs = [];
  for (const a of [{ label: '', folder }, ...accounts]) {
    const dir = await real(path.join(a.folder, 'skills'));
    if (!dir) continue;
    dirs.push(dir);
    const at = path.join(dir, name);
    if ((await real(at)) !== target) continue;
    if (a.label && !labels.includes(a.label)) labels.push(a.label);
    // Accounts that share a skills folder share the entry in it.
    const had = entries.get(at) || { path: at, link: (await fsp.lstat(at)).isSymbolicLink(), mine: false, users: new Set() };
    if (dir === mineDir) had.mine = true;
    if (a.label) had.users.add(path.resolve(a.folder));
    entries.set(at, had);
  }
  const list = [...entries.values()];
  const mine = list.find((e) => e.mine);
  if (!mine) return null;
  const shared = await real(sharedDir);
  const known = [...dirs, ...(shared ? [shared] : [])].includes(path.dirname(target));
  return {
    entries: list.map(({ users, ...e }) => e),
    labels,
    here: mine.link && mine.users.size < 2 && labels.length > 1,
    original: known ? target : '',
  };
}

/** Removes it: `everywhere` or only from the shown account (plan.here). `trash(path)` moves a folder to the Trash. */
async function removeSkill(plan, everywhere, trash) {
  if (!everywhere && !plan.here) throw new Error('shared');
  // The folder first: if the Trash refuses it, nothing has changed.
  if (everywhere && plan.original) await trash(plan.original);
  for (const e of plan.entries) if (e.link && (everywhere || e.mine)) await fsp.unlink(e.path);
}

module.exports = { planRemove, removeSkill };
