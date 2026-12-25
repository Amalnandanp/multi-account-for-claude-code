// Claude settings section of the dashboard: what a person can set in a Claude Code chat, for the picked account, saved in
// that account's own `<config folder>/settings.json` (src/claude-settings.js knows each setting, src/skill-overrides.js
// writes the file). Buttons send a setting's id and one of its choices, or a rule that is in the file; never a path.
//
//   settings:set, settings:reset                one setting; Undo (settings:undo) puts back what the last change replaced
//   settings:rule-add, settings:rule-remove     permission rules
//   settings:open                               opens the account's settings file
//
// A project's settings win over the account's, so a setting the open project changes says so; managed settings lock it.
// The files are watched while the section shows. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');
const { SettingsFileError, readSettingsFile, updateSettingsFile } = require('./skill-overrides');
const { createContextSizes } = require('./context-size');
const { managedDir } = require('./skills');
const { modelName } = require('./history');
const cs = require('./claude-settings');

const FAIL = {
  'not-json': "The settings file isn't valid JSON, so nothing was changed. Open the file to fix it, then select Refresh.",
  'no-access': "The settings file can't be changed: this computer doesn't allow it.",
  'bad-value': 'The settings file has something unexpected in this place, so nothing was changed. Open the file to look at it.',
};
const READ_FAIL = {
  'not-json': "This account's settings file isn't valid JSON, so Claude Code can't read it either. Open the file to fix it, then select Refresh.",
  'no-access': "This account's settings file can't be read: this computer doesn't allow it.",
};
const LIST_NAMES = { allow: 'Always allowed', ask: 'Always ask', deny: 'Never' };
const BAD_RULE = { site: 'Write a website such as github.com.', own: 'Write a rule such as WebSearch or Bash(npm run *).' };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * host: { projectFolder(): string, run(account, args), signedIn(account), openFile(file), changed(), managedDir? }
 * (run asks `claude` which model the account starts with, as the Skills section does; changed() draws the section again.)
 */
function createClaudeSettingsSection({ host, watchMs = 2000 }) {
  const fileOf = (acc) => path.join(acc.folder, 'settings.json');
  const managed = host.managedDir === undefined ? managedDir() : host.managedDir;
  // The answer depends on the model that is set, so each one is asked about on its own.
  const sizes = createContextSizes({ run: (a, args) => host.run(a.real, args), signedIn: (a) => host.signedIn(a.real) });
  /** account id -> { id, tone, text, undo? } */
  const notes = new Map();
  let noteId = 0;
  let watched = [];

  /** What a file says, or {} for a missing or unreadable one. */
  const quiet = async (file) => (await readSettingsFile(file).catch(() => null) || { value: {} }).value;
  function projectFiles(acc) {
    const folder = host.projectFolder();
    if (!folder) return [];
    const dir = path.join(folder, '.claude');
    // The home folder open as a project: its .claude is the account's own folder.
    if (path.resolve(dir) === path.resolve(acc.folder)) return [];
    return [path.join(dir, 'settings.local.json'), path.join(dir, 'settings.json')];
  }

  function unwatch() {
    for (const [f, fn] of watched) fs.unwatchFile(f, fn);
    watched = [];
  }
  function watch(files) {
    if (same(watched.map(([f]) => f), files)) return;
    unwatch();
    if (!watchMs) return;
    watched = files.map((f) => {
      const fn = (a, b) => (a.mtimeMs !== b.mtimeMs || a.size !== b.size) && host.changed();
      fs.watchFile(f, { interval: watchMs, persistent: false }, fn);
      return [f, fn];
    });
  }

  /** The model Effort is about: the one the account starts with. { state: 'ready' | 'reading' | 'unknown' | 'signed-out', model } */
  function modelOf(acc, value, force) {
    const set = typeof value.model === 'string' ? value.model : '';
    if (cs.canonical(set)) return { state: 'ready', model: cs.canonical(set) };
    const r = sizes.own({ id: `${acc.id}\n${set}`, folder: acc.folder, real: acc }, () => host.changed(), { force });
    const model = r.state === 'ready' ? cs.canonical(r.value.model) : '';
    return r.state === 'ready' && !model ? { state: 'unknown', model: '' } : { state: r.state, model };
  }
  const labelOf = (s, r) => (r.label ? r.label : s.kind === 'toggle' ? (r.id === 'on' ? 'On' : 'Off') : ((s.options ? s.options() : []).find((o) => o.id === r.id) || {}).label || r.id);

  function toRow(s, value, ctx, higher) {
    const row = { id: s.id, group: s.group, kind: s.kind, label: s.label, about: s.about || '', warn: s.warn || '' };
    if (s.kind === 'rules') {
      row.lists = cs.LISTS.map((id) => ({ id, title: LIST_NAMES[id], rules: cs.rulesOf(value, id).map((rule) => ({ rule, text: cs.ruleText(rule) })) }));
      return row;
    }
    const r = s.read(value, ctx);
    const isDefault = r.isDefault === undefined ? r.id === cs.DEFAULT : r.isDefault;
    Object.assign(row, { value: r.id, changed: !isDefault });
    if (r.id === 'other') row.other = r.label;
    if (s.kind === 'choice') row.options = s.options();
    if (s.needsModel) {
      if (ctx.model) row.about += ` Saved for each model. This is for ${modelName(ctx.model)}, the one new chats start with.`;
      else {
        row.off = true;
        row.about += { reading: ' Checking which model this account starts with…', 'signed-out': ' It is saved for each model, so sign in to this account first.' }[ctx.modelState] || " It is saved for each model, and Claude Code didn't say which one this account starts with. Use /effort in a chat.";
      }
    }
    // What wins over the account's own setting.
    for (const h of higher) {
      if (cs.get(h.value, s.key) === undefined) continue;
      const theirs = s.read(h.value, ctx);
      if (s.needsModel && theirs.id === cs.DEFAULT) continue;
      if (h.managed) Object.assign(row, { locked: true, value: theirs.id, other: theirs.id === 'other' ? theirs.label : undefined, changed: false });
      else if (labelOf(s, theirs) !== labelOf(s, r)) row.project = `${labelOf(s, theirs)}${s.projectIn ? ` ${s.projectIn}` : ''}`;
      break;
    }
    return row;
  }

  const settingsOf = async (acc) => cs.withStyles(await cs.ownStyles(acc.folder));
  const say = (acc, tone, text, undo) => notes.set(acc.id, { id: ++noteId, tone, text, undo });

  /** Changes the file with edit(value) and keeps what it replaced, so it can be put back. `keys`: the top-level keys it may touch. */
  async function change(acc, keys, edit, done) {
    let before;
    let after;
    try {
      const r = await updateSettingsFile(fileOf(acc), (value) => {
        const next = edit(value);
        if (!next) return value;
        before = keys.map((k) => value[k]);
        after = keys.map((k) => next[k]);
        return next;
      });
      if (r.changed) say(acc, 'ok', done, { keys, before, after });
      return r.changed;
    } catch (e) {
      say(acc, 'error', FAIL[e instanceof SettingsFileError ? e.reason : e.message] || "The change couldn't be saved.");
      return false;
    }
  }

  async function setTo(acc, m) {
    const s = (await settingsOf(acc)).find((x) => x.id === m.id);
    const id = m.type === 'settings:reset' ? cs.DEFAULT : m.value;
    if (!s || !s.write || typeof id !== 'string') return;
    const [own, org] = await Promise.all([quiet(fileOf(acc)), managed ? quiet(path.join(managed, 'managed-settings.json')) : {}]);
    if (cs.get(org, s.key) !== undefined) return;
    const ctx = s.needsModel ? { model: modelOf(acc, own).model } : {};
    const keys = s.id === 'credit' ? ['attribution', 'includeCoAuthoredBy'] : [s.key.split('.')[0]];
    const label = labelOf(s, { id });
    const text = s.kind === 'advisor' ? `The advisor is now off for ${acc.label}.` : id === cs.DEFAULT ? `${s.label} is back to Claude Code's default for ${acc.label}.` : `${s.label} is now ${label} for ${acc.label}.`;
    return change(acc, keys, (value) => s.write(value, id, ctx), text);
  }

  function addRule(acc, m) {
    if (!cs.LISTS.includes(m.list) || !cs.RULE_KINDS.includes(m.kind)) return;
    const rule = cs.makeRule(m.kind, m.text);
    if (!rule) return void say(acc, 'error', `That rule wasn't added. ${BAD_RULE[m.kind] || 'Write what it is about on one line.'}`);
    let there = false;
    return change(acc, ['permissions'], (v) => {
      const next = cs.changeRule(v, m.list, rule, true);
      there = !next;
      return next;
    }, `Added to ${LIST_NAMES[m.list]} for ${acc.label}: ${cs.ruleText(rule)}.`).then(() => there && say(acc, 'ok', `${LIST_NAMES[m.list]} already has that rule.`));
  }

  async function undo(acc, m) {
    const n = notes.get(acc.id);
    if (!n || !n.undo || n.id !== m.id) return;
    const { keys, before, after } = n.undo;
    let moved = false;
    try {
      await updateSettingsFile(fileOf(acc), (value) => {
        moved = !same(keys.map((k) => value[k]), after);
        if (moved) return value;
        const next = { ...value };
        keys.forEach((k, i) => (before[i] === undefined ? delete next[k] : (next[k] = before[i])));
        return next;
      });
      say(acc, moved ? 'error' : 'ok', moved ? 'This setting changed again since, so it was left as it is.' : 'Undone.');
    } catch (e) {
      say(acc, 'error', FAIL[e.reason] || "The change couldn't be undone.");
    }
  }

  return {
    async load(acc, { force = false } = {}) {
      const file = fileOf(acc);
      const project = projectFiles(acc);
      watch([file, ...project]);
      const note = notes.get(acc.id);
      const data = { note: note ? { id: note.id, tone: note.tone, text: note.text, undo: !!note.undo } : null };
      let value;
      try {
        ({ value } = await readSettingsFile(file));
      } catch (e) {
        return { ...data, failed: READ_FAIL[e.reason] || "This account's settings file couldn't be read.", groups: [] };
      }
      const [settings, org, ...theirs] = await Promise.all([settingsOf(acc), managed ? quiet(path.join(managed, 'managed-settings.json')) : {}, ...project.map(quiet)]);
      const m = modelOf(acc, value, force);
      const higher = [{ value: org, managed: true }, ...theirs.map((v) => ({ value: v }))];
      const rows = settings.filter((s) => !s.hidden || !s.hidden(value)).map((s) => toRow(s, value, { model: m.model, modelState: m.state }, higher));
      return { ...data, groups: cs.GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => r.group === g.id) })) };
    },
    async onMessage(m, acc, dash) {
      switch (m.type) {
        case 'settings:set':
        case 'settings:reset':
          await setTo(acc, m);
          break;
        case 'settings:rule-add':
          await addRule(acc, m);
          break;
        case 'settings:rule-remove':
          if (!cs.LISTS.includes(m.list) || typeof m.rule !== 'string') return;
          await change(acc, ['permissions'], (v) => cs.changeRule(v, m.list, m.rule, false), `Removed from ${LIST_NAMES[m.list]} for ${acc.label}: ${cs.ruleText(m.rule)}.`);
          break;
        case 'settings:undo':
          await undo(acc, m);
          break;
        case 'settings:note-close':
          notes.delete(acc.id);
          return;
        case 'settings:open':
          return host.openFile(fileOf(acc));
        default:
          return;
      }
      return dash.load('claude');
    },
    /** The dashboard tab closed. */
    onClose() {
      unwatch();
      notes.clear();
    },
    dispose: unwatch,
    pending: () => sizes.pending(),
  };
}

module.exports = { createClaudeSettingsSection };
