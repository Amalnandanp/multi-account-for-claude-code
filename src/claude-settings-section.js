// Claude settings section of the dashboard: what a person can set in a Claude Code chat, for the picked account, saved in
// that account's own `<config folder>/settings.json` (src/claude-settings.js knows each setting, src/skill-overrides.js
// writes the file). Buttons send a setting's id and one of its choices, or a rule that is in the file; never a path.
//
//   settings:set, settings:reset                one setting; Undo (settings:undo) puts back what the last change replaced
//   settings:reset-all { scope }                Reset to default: the Everyday choices, or every setting ('all')
//   settings:setup { id }                       a setup: model, planner, helpers, effort and starting mode at once
//   settings:setup-save, settings:setup-remove  the person's own setups, kept by this extension for every account
//   settings:advice-close, settings:advice-open the advice from the Claude docs (src/model-guide.js)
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
const { dayOf, adviceOn } = require('./model-guide');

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
const MAX_SETUPS = 10;
const MAX_PROJECTS = 200;
const PROJECTS_TTL = 20 * 1000;
const longDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * host: { projectFolder(): string, projects(account): string[], run(account, args), signedIn(account), openFile(file),
 *   openUrl(url), changed(), state: { get, update }, managedDir? }; guide: createModelGuide()
 * (run asks `claude` which model the account starts with, as the Skills section does; changed() draws the section again.)
 */
function createClaudeSettingsSection({ host, guide, watchMs = 2000, now = Date.now }) {
  const fileOf = (acc) => path.join(acc.folder, 'settings.json');
  const managed = host.managedDir === undefined ? managedDir() : host.managedDir;
  // The answer depends on the model that is set, so each one is asked about on its own.
  const sizes = createContextSizes({ run: (a, args) => host.run(a.real, args), signedIn: (a) => host.signedIn(a.real) });
  /** account id -> { id, tone, text, undo? } */
  const notes = new Map();
  let noteId = 0;
  /** account id -> the setup picked last, so its choices can be marked as recommended */
  const picked = new Map();
  /** account id -> { at, list } of projects that have an output style of their own */
  const styled = new Map();
  let watched = [];

  /** What a file says, or {} for a missing or unreadable one. */
  const quiet = async (file) => (await readSettingsFile(file).catch(() => null) || { value: {} }).value;
  function projectFiles(acc, folder = host.projectFolder()) {
    if (!folder) return [];
    const dir = path.join(folder, '.claude');
    // The home folder open as a project: its .claude is the account's own folder.
    if (path.resolve(dir) === path.resolve(acc.folder)) return [];
    return [path.join(dir, 'settings.local.json'), path.join(dir, 'settings.json')];
  }

  const ownSetups = () => (Array.isArray(host.state.get('settings.setups')) ? host.state.get('settings.setups') : []).map(cs.cleanSetup).filter(Boolean).slice(0, MAX_SETUPS);

  /**
   * Projects with an output style of their own: Claude Code's menus save the style in the project they are used in, so a
   * style someone picked there is easy to miss here. [{ name, style }], without paths.
   */
  async function otherStyles(acc) {
    const hit = styled.get(acc.id);
    if (hit && now() - hit.at < PROJECTS_TTL) return hit.list;
    const open = host.projectFolder();
    const folders = [...new Set((host.projects(acc) || []).filter((p) => typeof p === 'string' && path.isAbsolute(p)))].slice(-MAX_PROJECTS).filter((p) => !open || path.resolve(p) !== path.resolve(open));
    const list = (
      await Promise.all(
        folders.map(async (p) => {
          for (const f of projectFiles(acc, p)) {
            const v = (await quiet(f)).outputStyle;
            if (typeof v === 'string' && v.trim()) return { name: path.basename(p).slice(0, 80), style: v.trim().slice(0, 80) };
          }
          return null;
        })
      )
    ).filter(Boolean);
    styled.set(acc.id, { at: now(), list });
    return list;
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
  const labelOf = (s, r, settings) => (r.label ? r.label : s.kind === 'toggle' ? (r.id === 'on' ? 'On' : 'Off') : ((s.options ? s.options(settings) : []).find((o) => o.id === r.id) || {}).label || r.id);

  /** An advisor must be at least as strong as the main model; Claude Code doesn't use a weaker one. */
  function advisorRules(row, ctx) {
    const g = guide.current();
    const over = g.advisorEnds && dayOf(now()) >= g.advisorEnds;
    if (g.advisorEnds) row.warn = over ? `Turned off by Claude Code since ${longDay(g.advisorEnds)} for Claude subscriptions.` : `Turns off on ${longDay(g.advisorEnds)} for Claude subscriptions.`;
    const rank = (m) => g.strength.findIndex((x) => String(m || '').includes(x));
    const main = rank(ctx.model);
    if (main < 0) return;
    const name = modelName(ctx.model);
    row.options = row.options.map((o) => {
      if (o.id === cs.DEFAULT || rank(o.id) < 0) return o;
      if (rank(o.id) < main) return { ...o, off: `An advisor must be at least as strong as the main model (${name}). Claude Code doesn't use a weaker one.` };
      return rank(o.id) === main ? { ...o, note: `The same kind of model checks the work. It costs more, so it's best when mistakes are expensive.` } : o;
    });
  }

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
    if (s.kind === 'choice') row.options = s.options(value);
    if (s.needsModel) {
      if (ctx.model) row.about += ` Saved for each model. This is for ${modelName(ctx.model)}, the one new chats start with.`;
      else {
        row.off = true;
        row.about += { reading: ' Checking which model this account starts with…', 'signed-out': ' It is saved for each model, so sign in to this account first.' }[ctx.modelState] || " It is saved for each model, and Claude Code didn't say which one this account starts with. Use /effort in a chat.";
      }
    }
    if (s.id === 'advisor') advisorRules(row, ctx);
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

  const orgSettings = async () => (managed ? quiet(path.join(managed, 'managed-settings.json')) : {});
  const settingsOf = async (acc) => cs.withChoices(await cs.ownStyles(acc.folder), guide.current().models);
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
    const [own, org] = await Promise.all([quiet(fileOf(acc)), orgSettings()]);
    if (cs.get(org, s.key) !== undefined) return;
    const ctx = s.needsModel || s.id === 'advisor' ? { model: modelOf(acc, own).model } : {};
    const keys = s.id === 'credit' ? ['attribution', 'includeCoAuthoredBy'] : [s.key.split('.')[0]];
    const row = s.id === 'advisor' ? toRow(s, own, ctx, []) : { options: s.options ? s.options(own) : [] };
    if ((row.options || []).some((o) => o.id === id && o.off)) return;
    const label = labelOf(s, { id }, own);
    const text = s.id === 'advisor' && id === cs.DEFAULT ? `The advisor is now off for ${acc.label}.` : id === cs.DEFAULT ? `${s.label} is back to Claude Code's default for ${acc.label}.` : `${s.label} is now ${label} for ${acc.label}.`;
    return change(acc, keys, (value) => s.write(value, id, ctx), text);
  }

  async function resetAll(acc, m) {
    const all = m.scope === 'all';
    const org = await orgSettings();
    const list = (await settingsOf(acc)).filter((s) => s.write && (all || cs.EVERYDAY.includes(s.id)) && cs.get(org, s.key) === undefined);
    const keys = [...new Set(list.flatMap((s) => (s.id === 'credit' ? ['attribution', 'includeCoAuthoredBy'] : [s.key.split('.')[0]])))];
    picked.delete(acc.id);
    const what = all ? 'All settings are' : 'The everyday choices are';
    const changed = await change(acc, keys, (value) => cs.resetAll(value, list.map((s) => s.id)), `${what} back to Claude Code's defaults for ${acc.label}.`);
    const n = notes.get(acc.id);
    if (!changed && !(n && n.tone === 'error')) say(acc, 'ok', `${what} already at Claude Code's defaults.`);
  }

  /**
   * Picks a setup. Effort is saved for one model, and only Claude Code knows which one a name such as "opus" stands for
   * now, so it is asked after the model is saved. One Undo puts everything back.
   */
  async function setup(acc, m, dash) {
    const s = [...guide.current().setups, ...ownSetups()].find((x) => x.id === m.id);
    if (!s) return;
    const org = await orgSettings();
    const keep = (value, next) => {
      const v = { ...next };
      for (const [key, top] of [['model', 'model'], ['env', 'env'], ['permissions.defaultMode', 'permissions'], ['modelSettings', 'modelSettings']]) {
        if (cs.get(org, key) === undefined) continue;
        if (value[top] === undefined) delete v[top];
        else v[top] = value[top];
      }
      return v;
    };
    const KEYS = ['model', 'env', 'permissions', 'modelSettings'];
    const done = `${s.title} is on for ${acc.label}. It counts for new chats.`;
    let first;
    const saved = await change(acc, KEYS, (value) => {
      first = KEYS.map((k) => value[k]);
      return keep(value, cs.applySetup(value, s.set));
    }, `Setting up ${s.title}…`);
    if (!saved && notes.get(acc.id) && notes.get(acc.id).tone === 'error') return;
    picked.set(acc.id, s.id);
    const mine = saved ? notes.get(acc.id) : null;
    if (mine) mine.undo = undefined;
    await dash.load('claude');
    // The model the saved name stands for; the first look starts the question, the second has the answer.
    let own = await quiet(fileOf(acc));
    if (modelOf(acc, own).state === 'reading') await sizes.pending();
    own = await quiet(fileOf(acc));
    if ((own.model || '') !== (s.set.model || '') && cs.get(org, 'model') === undefined) return; // changed again meanwhile
    const { model } = modelOf(acc, own);
    const effort = cs.SETTINGS.find((x) => x.id === 'effort');
    let after = KEYS.map((k) => own[k]);
    let failed = !model && !!s.set.effort;
    if (model) {
      try {
        await updateSettingsFile(fileOf(acc), (value) => {
          const next = keep(value, effort.write(value, s.set.effort || cs.DEFAULT, { model }));
          after = KEYS.map((k) => next[k]);
          return next;
        });
      } catch {
        failed = true;
      }
    }
    const text = failed ? `${s.title} is on for ${acc.label}, but the effort couldn't be set: Claude Code didn't say which model it is for. Pick it below.` : done;
    if (same(first, after)) say(acc, failed ? 'error' : 'ok', text);
    else say(acc, failed ? 'error' : 'ok', text, { keys: KEYS, before: first, after });
  }

  /** Which choices belong to a setup: row.recommended is the choice's id. */
  function recommend(set, by) {
    const plans = set.model === 'opusplan';
    const r = { model: plans ? 'sonnet' : set.model, planner: plans ? 'opus' : cs.DEFAULT, helpers: set.helpers || cs.DEFAULT, effort: set.effort || cs.DEFAULT, mode: set.mode || '' };
    for (const [id, v] of Object.entries(r)) if (v && by(id)) by(id).recommended = v;
  }

  async function saveSetup(acc, m) {
    const title = typeof m.title === 'string' ? m.title.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30) : '';
    if (!title) return;
    const all = ownSetups();
    if (all.length >= MAX_SETUPS) return void say(acc, 'error', `You can keep ${MAX_SETUPS} setups of your own. Remove one first.`);
    if ([...guide.current().setups, ...all].some((x) => x.title.toLowerCase() === title.toLowerCase())) return void say(acc, 'error', `There is already a setup named ${title}.`);
    const value = await quiet(fileOf(acc));
    const id = `own-${now().toString(36)}-${all.length}`;
    await host.state.update('settings.setups', [...all, { id, title, set: cs.setupOf(value, { model: modelOf(acc, value).model }) }]);
    picked.set(acc.id, id);
    say(acc, 'ok', `Saved ${title}. You can use it in every account.`);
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
      const [settings, org, ...theirs] = await Promise.all([settingsOf(acc), orgSettings(), ...project.map(quiet)]);
      const m = modelOf(acc, value, force);
      const higher = [{ value: org, managed: true }, ...theirs.map((v) => ({ value: v }))];
      guide.refresh(() => host.changed()).catch(() => {});
      const g = guide.current();
      const closed = host.state.get('settings.adviceClosed');
      const advice = adviceOn(g, dayOf(now()), Array.isArray(closed) ? closed : []);
      const ctx = { model: m.model };
      const setups = [...g.setups.map((s) => ({ ...s, own: false })), ...ownSetups().map((s) => ({ ...s, own: true, about: cs.setupAbout(s.set) }))];
      const on = setups.filter((s) => cs.fits(value, s.set, ctx) && (m.state === 'ready' || !s.set.effort));
      const active = on.find((s) => s.id === picked.get(acc.id)) || on[0];
      const guided = active || setups.find((s) => s.id === picked.get(acc.id));
      const rows = settings.filter((s) => !s.hidden || !s.hidden(value)).map((s) => toRow(s, value, { ...ctx, modelState: m.state }, higher));
      const by = (id) => rows.find((r) => r.id === id);
      by('style').elsewhere = await otherStyles(acc);
      if (guided && !guided.own) recommend(guided.set, by);
      return {
        ...data,
        advice: advice ? { id: advice.id, text: advice.text, link: !!advice.url, updated: longDay(g.updated) } : null,
        setups: setups.map((s) => ({ id: s.id, title: s.title, about: s.about, own: s.own, on: s === active })),
        guided: guided && !guided.own ? guided.title : '',
        groups: cs.GROUPS.map((x) => ({ ...x, rows: rows.filter((r) => r.group === x.id) })),
      };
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
        case 'settings:reset-all':
          await resetAll(acc, m);
          break;
        case 'settings:setup':
          await setup(acc, m, dash);
          break;
        case 'settings:setup-save':
          await saveSetup(acc, m);
          break;
        case 'settings:setup-remove': {
          const all = ownSetups();
          const gone = all.find((s) => s.id === m.id);
          if (!gone) return;
          await host.state.update('settings.setups', all.filter((s) => s !== gone));
          say(acc, 'ok', `Removed the setup ${gone.title}. Your settings stay as they are.`);
          break;
        }
        case 'settings:advice-close': {
          const a = guide.current().advice.find((x) => x.id === m.id);
          const closed = host.state.get('settings.adviceClosed');
          if (a) await host.state.update('settings.adviceClosed', [...(Array.isArray(closed) ? closed : []), a.id].slice(-30));
          break;
        }
        case 'settings:advice-open': {
          const a = guide.current().advice.find((x) => x.id === m.id);
          return a && a.url ? host.openUrl(a.url) : undefined;
        }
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
      styled.clear();
    },
    dispose: unwatch,
    pending: () => sizes.pending(),
  };
}

module.exports = { createClaudeSettingsSection };
