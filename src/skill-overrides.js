// Turns skills on or off the way Claude Code reads it: the `skillOverrides` map in a settings file, keyed by the
// skill's name, with "name-only", "user-invocable-only" or "off" (no entry means on). "This account" writes the
// account's own `<config folder>/settings.json`; "This project" writes `.claude/settings.local.json` in the first
// open folder, the file Claude Code's /skills menu uses for a project.
//
// Writes keep every other key, the file's indent, line endings and final newline, go through a temporary file and a
// rename, and never touch a file that isn't valid JSON. Nothing here deletes a skill or any other file.
// Run: npm test
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const skills = require('./skills');

/** The four states the dashboard offers, and the value each writes. `on` writes nothing unless it must win over another file. */
const STATE_VALUE = { on: 'on', 'name-only': 'name-only', 'user-only': 'user-invocable-only', off: 'off' };
const STATES = Object.keys(STATE_VALUE);
const SCOPES = ['account', 'project'];

class SettingsFileError extends Error {
  constructor(file, reason) {
    super(reason);
    this.file = file;
    this.reason = reason;
  }
}

/** The file a scope writes, or null when the scope can't be used (no open folder for "This project"). */
function targetFile(scope, { configDir, projectRoot }) {
  if (scope === 'account') return path.join(configDir, 'settings.json');
  if (scope === 'project' && projectRoot) return path.join(projectRoot, '.claude', 'settings.local.json');
  return null;
}

/**
 * Why a skill's state can't be changed from the dashboard, or '' when it can. Plugin skills are managed with
 * /plugin (Claude Code ignores overrides for them), company skills and a value from managed settings belong to the
 * organization, claude.ai skills are turned on or off on claude.ai, and a hidden copy follows the copy that wins.
 */
function lockReason(s) {
  if (!s) return 'gone';
  if (s.source === 'plugin' || s.overridable === false) return 'plugin';
  if (s.source === 'enterprise') return 'enterprise';
  if (s.overrideFrom && s.overrideFrom.scope === 'managed') return 'managed';
  if (s.source === 'claudeai') return 'claudeai';
  if (s.hiddenBy) return 'hidden';
  return '';
}

/** The text and line style of a settings file, so a rewrite looks like the original. */
function styleOf(text) {
  const bom = text.charCodeAt(0) === 0xfeff;
  const body = bom ? text.slice(1) : text;
  const eol = /\r\n/.test(body) ? '\r\n' : '\n';
  const m = /\n([ \t]+)"/.exec(body);
  const indent = m ? m[1] : 2;
  const finalNewline = body.length === 0 || /\n\s*$/.test(body);
  return { bom, body, eol, indent, finalNewline };
}

/** Reads a settings file: { exists, value, style }. Throws SettingsFileError when it exists but isn't a JSON object. */
async function readSettingsFile(file) {
  let text;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { exists: false, value: {}, style: styleOf('') };
    throw new SettingsFileError(file, e.code === 'EACCES' || e.code === 'EPERM' ? 'no-access' : 'unreadable');
  }
  const style = styleOf(text);
  if (style.body.trim() === '') return { exists: true, value: {}, style };
  let value;
  try {
    value = JSON.parse(style.body);
  } catch {
    throw new SettingsFileError(file, 'not-json');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SettingsFileError(file, 'not-json');
  return { exists: true, value, style };
}

/** The new text for a settings object in the original file's style. */
function formatSettings(value, style) {
  let out = JSON.stringify(value, null, style.indent);
  if (style.eol === '\r\n') out = out.replace(/\n/g, '\r\n');
  if (style.finalNewline) out += style.eol;
  return (style.bom ? '\ufeff' : '') + out;
}

/** Writes through a temporary file beside the real one (a symlinked file keeps its link) and a rename. */
async function writeAtomic(file, text) {
  let real = file;
  try {
    real = await fsp.realpath(file);
  } catch {
    await fsp.mkdir(path.dirname(file), { recursive: true });
  }
  let mode = 0o600;
  try {
    mode = (await fsp.stat(real)).mode & 0o777;
  } catch {}
  const tmp = `${real}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(tmp, text, { mode, flag: 'wx' });
    await fsp.rename(tmp, real);
  } catch (e) {
    await fsp.unlink(tmp).catch(() => {});
    throw new SettingsFileError(file, e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EROFS' ? 'no-access' : 'not-saved');
  }
}

/** One change at a time per file, so the sections that share a settings file never overwrite each other's change. */
const writing = new Map();
function oneAtATime(file, fn) {
  const key = path.resolve(file);
  const run = (writing.get(key) || Promise.resolve()).then(fn);
  const settled = run.catch(() => {}).then(() => writing.get(key) === settled && writing.delete(key));
  writing.set(key, settled);
  return run;
}

/**
 * Changes one settings file: edit(value) gets the object in the file and returns the new one, without touching the one
 * it got. Nothing is written when that says the same, and a missing file isn't made for an empty object.
 * Returns { file, changed }.
 */
function updateSettingsFile(file, edit) {
  return oneAtATime(file, async () => {
    const { exists, value, style } = await readSettingsFile(file);
    const next = edit(value);
    if (JSON.stringify(next) === JSON.stringify(value) || (!exists && !Object.keys(next).length)) return { file, changed: false };
    await writeAtomic(file, formatSettings(next, style));
    return { file, changed: true };
  });
}

/**
 * Sets `skillOverrides[name]` in one settings file for each change ({ name, value }; value null removes the entry).
 * An empty map is removed. Returns { file, changed } (changed false when the file already said the same).
 */
function writeOverrides(file, changes) {
  return updateSettingsFile(file, (value) => {
    const before = value.skillOverrides;
    if (before !== undefined && (!before || typeof before !== 'object' || Array.isArray(before))) throw new SettingsFileError(file, 'bad-overrides');
    const map = { ...(before || {}) };
    for (const { name, value: v } of changes) {
      if (v === null || v === undefined) delete map[name];
      else map[name] = v;
    }
    if (JSON.stringify(map) === JSON.stringify(before || {})) return value;
    const next = { ...value };
    if (Object.keys(map).length) next.skillOverrides = map;
    else delete next.skillOverrides;
    return next;
  });
}

/**
 * What to write for each skill so it ends up in `state` when set in `scope`. "On" removes the entry, unless a file
 * Claude Code reads before this one (the account's settings, or a project's shared settings.json) turns the skill
 * off; then it writes "on" so this file wins.
 *
 * opts: { scope, state, names, configDir, projectRoots (as scan() gives them), managed? }
 * Returns { file, changes: [{ name, value }] }.
 */
async function plan({ scope, state, names, configDir, projectRoots = [], managed = null }) {
  if (!SCOPES.includes(scope)) throw new Error(`Unknown scope ${scope}`);
  if (!STATES.includes(state)) throw new Error(`Unknown state ${state}`);
  const projectRoot = projectRoots[0] || null;
  const file = targetFile(scope, { configDir, projectRoot });
  if (!file) throw new SettingsFileError(null, 'no-project');
  let lower = {};
  if (state === 'on') {
    const files = skills.settingsFiles(configDir, [...projectRoots].reverse(), managed);
    const at = files.findIndex((f) => path.resolve(f.file) === path.resolve(file));
    lower = (await skills.readSettings(files.slice(0, Math.max(at, 0)))).overrides;
  }
  const changes = names.map((name) => {
    if (state !== 'on') return { name, value: STATE_VALUE[state] };
    return { name, value: lower[name] && lower[name] !== 'on' ? 'on' : null };
  });
  return { file, changes };
}

/** plan() then writeOverrides(): the one call the dashboard makes. */
async function setState(opts) {
  const { file, changes } = await plan(opts);
  return writeOverrides(file, changes);
}

module.exports = { STATE_VALUE, STATES, SCOPES, SettingsFileError, targetFile, lockReason, styleOf, readSettingsFile, formatSettings, updateSettingsFile, writeOverrides, plan, setState };
