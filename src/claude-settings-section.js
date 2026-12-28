// Claude settings section of the dashboard: what a person can set in a Claude Code chat, for the picked account, saved in
// that account's own `<config folder>/settings.json` (src/claude-settings.js knows each setting, src/skill-overrides.js
// writes the file). Buttons send a setting's id and one of its choices, or a rule that is in the file; never a path.
//
//   settings:set, settings:reset                one setting; Undo (settings:undo) puts back what the last change replaced
//   settings:reset-all { scope }                Reset to default: the Everyday choices, or every setting ('all')
//   settings:setup { id }                       a setup: model, planner, helpers, effort and starting mode at once
//   settings:setup-save, settings:setup-remove  the person's own setups, kept by this extension for every account
//   settings:advice-open, settings:tips-read the advice from the Claude docs (src/model-guide.js)
//   settings:rule-add, settings:rule-remove     permission rules
//   settings:open                               opens the account's settings file
//
// A project's settings win over the account's, so a setting the open project changes says so; managed settings lock it.
// The files are watched while the section shows. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');
const { SettingsFileError, readSettingsFile, updateSettingsFile } = require('./skill-overrides');
const { MODELS, createContextSizes } = require('./context-size');
const { managedDir } = require('./skills');
const { modelName } = require('./history');
const cs = require('./claude-settings');
const { dayOf } = require('./model-guide');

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
/** Claude Code's own choices, always the first setup. */
const PLAIN = { id: 'default', title: 'Default', about: 'What Claude Code picks', set: {} };
/** The model settings beside the setups. */
const MODEL_ROWS = ['model', 'planner', 'helpers', 'advisor'];
const longDay = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * host: { projectFolder(): string, run(account, args, { input }?), envModel?(account), signedIn(account), openFile(file),
 *   openUrl(url), changed(), tipsRead?(), state: { get, update }, managedDir? }; guide: createModelGuide()
 * (run asks `claude` which model the account starts with, as the Skills section does; changed() draws the section again.)
 */
/** Under Default in Start new chats in, once the page shows which mode that is. */
const MODE_NOTE = 'What Claude Code picks by itself. The Claude Code panel starts in the mode you last picked there.';

function createClaudeSettingsSection({ host, guide, watchMs = 2000, now = Date.now }) {
  const fileOf = (acc) => path.join(acc.folder, 'settings.json');
  const managed = host.managedDir === undefined ? managedDir() : host.managedDir;
  // The answer depends on the model that is set, so each one is asked about on its own.
  const sizes = createContextSizes({ run: (a, args) => host.run(a.real, args), signedIn: (a) => host.signedIn(a.real) });
  // The models this account can pick, with the version each short name means. It changes rarely, so it is kept for an hour.
  const models = createContextSizes({ run: (a, args, opts) => host.run(a, args, opts), signedIn: (a) => host.signedIn(a), ttl: 60 * 60 * 1000 });
  /** account id -> { id, tone, text, undo? } */
  const notes = new Map();
  let noteId = 0;
  /** account id -> { id, set, job }: the setup being saved. Half of it is in the file, so the page shows the setup itself. */
  const applying = new Map();
  /** account id -> the setup picked last, so its choices can be marked as recommended */
  const picked = new Map();
  let watched = [];
  /** When the side panel's tip row was clicked: the page then opens with the tips open. */
  let tipsAsked = 0;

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

  const listOf = (acc, force) => models.models(acc, () => host.changed(), { force });
  /** What the account's list says about a model id: "opus", or a full name. */
  const inList = (list, id) => list.find((x) => x.id === id) || list.find((x) => x.id !== cs.DEFAULT && (cs.canonical(x.model) === id || x.model.startsWith(`claude-${id}-`)));

  const startsByEnv = (acc, value) => !!(cs.get(value, 'env.ANTHROPIC_MODEL') || (host.envModel && host.envModel(acc)));

  /** The model Effort is about: the one the account starts with. { state: 'ready' | 'reading' | 'unknown' | 'signed-out', model } */
  function modelOf(acc, value, force) {
    const set = typeof value.model === 'string' ? value.model : '';
    if (cs.canonical(set)) return { state: 'ready', model: cs.canonical(set) };
    // The list of the account's models answers this for every short name at once. ANTHROPIC_MODEL changes what "default" is.
    const byEnv = !set && startsByEnv(acc, value);
    if (!byEnv) {
      const list = listOf(acc, force);
      if (list.state === 'reading' || list.state === 'signed-out') return { state: list.state, model: '' };
      const id = set.replace(/\[[^\]]*\]$/, '');
      // Opus plans and Sonnet builds, so the starting mode says which of the two a new chat has.
      const plan = cs.get(value, 'permissions.defaultMode') === 'plan' ? 'opus' : 'sonnet';
      const hit = list.state === 'ready' && inList(list.value, !id ? cs.DEFAULT : id === 'opusplan' ? plan : id);
      if (hit && cs.canonical(hit.model)) return { state: 'ready', model: cs.canonical(hit.model) };
    }
    const r = sizes.own({ id: `${acc.id}\n${set}`, folder: acc.folder, real: acc }, () => host.changed(), { force });
    const model = r.state === 'ready' ? cs.canonical(r.value.model) : '';
    return r.state === 'ready' && !model ? { state: 'unknown', model: '' } : { state: r.state, model };
  }
  const labelOf = (s, r, settings) => (r.label ? r.label : s.kind === 'toggle' ? (r.id === 'on' ? 'On' : 'Off') : ((s.options ? s.options(settings) : []).find((o) => o.id === r.id) || {}).label || r.id);

  const notOffered = (acc, name) => `Claude Code doesn't offer ${name} to ${acc.label}.`;
  /** Adds the version to the model choices ("Opus" -> 5.6) and marks those this account can't use; nothing while that isn't known. */
  function addModels(acc, rows) {
    const r = listOf(acc);
    if (r.state !== 'ready') return;
    for (const row of rows.filter((x) => x && MODEL_ROWS.includes(x.id))) {
      row.options = row.options.map((o) => {
        if (o.id === cs.DEFAULT) return o;
        const hit = inList(r.value, o.id);
        if (!hit) return { ...o, off: notOffered(acc, o.label), none: true };
        return hit.name.startsWith(`${o.label} `) ? { ...o, version: hit.name.slice(o.label.length + 1) } : o;
      });
      const now = row.options.find((o) => o.id === row.value && o.none);
      if (now && !row.locked) row.missing = `${now.off} Pick another one, or Default.`.replace('Default', row.options[0].label);
    }
  }
  /** The mode Claude Code starts in when no file names one: "Auto", "Manual", or '' while that isn't known. */
  function startsIn(acc, m, files) {
    if (files.some((v) => cs.get(v, 'disableAutoMode') === 'disable' || cs.get(v, 'permissions.disableAutoMode') === 'disable')) return 'Manual';
    const [a, b, c] = String((host.version && host.version()) || '').split('.').map(Number);
    // Before 2.1.283 it depends on more than the page can see.
    if (!(a > 2 || (a === 2 && (b > 1 || (b === 1 && c >= 283))))) return '';
    const r = listOf(acc);
    const hit = r.state === 'ready' && m.model && r.value.find((x) => cs.canonical(x.model) === m.model);
    return !hit || hit.auto === undefined ? '' : hit.auto ? 'Auto' : 'Manual';
  }
  /**
   * What "Default" and "Same as main" stand for now, as `means` on that choice: "Opus 5.6", "Medium". Only shown: the file
   * still says nothing, so the account follows Claude Code when that changes. Returns the line for the Default setup.
   */
  function addMeanings(acc, value, rows, m, higher) {
    const r = listOf(acc);
    const list = r.state === 'ready' ? r.value : [];
    const g = guide.current();
    const set = String(value.model || '').replace(/\[[^\]]*\]$/, '');
    const nameOf = (hit) => (hit && cs.canonical(hit.model) ? hit.name : '');
    const first = startsByEnv(acc, value) ? null : inList(list, cs.DEFAULT);
    const main = !set || set === cs.DEFAULT ? nameOf(first) : cs.canonical(set) ? modelName(set) : nameOf(inList(list, set === 'opusplan' ? 'sonnet' : set));
    const effortOf = (model) => (cs.SETTINGS.find((s) => s.id === 'effort').options().find((o) => o.id === (g.defaultEffort[model] || '-')) || {}).label || '';
    const means = { model: nameOf(first), planner: main, helpers: main, effort: effortOf(m.model), mode: startsIn(acc, m, [value, ...higher.map((h) => h.value)]) };
    for (const row of rows) if (means[row.id] && !row.locked) row.options = row.options.map((o) => (o.id === cs.DEFAULT ? { ...o, means: means[row.id], ...(row.id === 'mode' && { note: MODE_NOTE }) } : o));
    if (!means.model) return PLAIN.about;
    const model = cs.canonical(first.model);
    const effort = effortOf(model);
    return `${g.recommended && model.startsWith(`claude-${g.recommended}-`) ? 'Recommended by Claude' : PLAIN.about}: ${means.model}${effort ? `, ${effort.toLowerCase()} effort` : ''}`;
  }
  /** Why a setup can't be used in this account, or ''. */
  function setupOff(acc, set) {
    const r = listOf(acc);
    if (r.state !== 'ready') return '';
    const names = new Map([...MODELS.map((id) => [id, id[0].toUpperCase() + id.slice(1)]), ...guide.current().models.map((m) => [m.id, m.label])]);
    const short = (m) => String(m || '').replace(/\[[^\]]*\]$/, '');
    const uses = [...(short(set.model) === 'opusplan' ? ['opus', 'sonnet'] : [short(set.model)]), short(set.helpers)];
    const gone = uses.find((id) => names.has(id) && !inList(r.value, id));
    return gone ? notOffered(acc, names.get(gone)) : '';
  }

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
        row.loading = ctx.modelState === 'reading';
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
    const row = MODEL_ROWS.includes(s.id) ? toRow(s, own, ctx, []) : { options: s.options ? s.options(own) : [] };
    addModels(acc, [row]);
    if ((row.options || []).some((o) => o.id === id && o.off)) return;
    const label = labelOf(s, { id }, own);
    const text = s.id === 'advisor' && id === cs.DEFAULT ? `The advisor is now off for ${acc.label}.` : id === cs.DEFAULT ? `${s.label} is back to Claude Code's default for ${acc.label}.` : `${s.label} is now ${label} for ${acc.label}.`;
    await change(acc, keys, (value) => s.write(value, id, ctx), text);
    if (s.id === 'mode' && host.panelMode && (notes.get(acc.id) || {}).tone !== 'error') await host.panelMode.picked(acc.id);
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

  const allSetups = () => [{ ...PLAIN, own: false }, ...guide.current().setups.map((s) => ({ ...s, own: false })), ...ownSetups().map((s) => ({ ...s, own: true, about: cs.setupAbout(s.set) }))];
  /** The choices a setup makes in the rows of the page. */
  const picksOf = (set) => {
    const plans = set.model === 'opusplan';
    return { model: plans ? 'sonnet' : set.model || cs.DEFAULT, planner: plans ? 'opus' : cs.DEFAULT, helpers: set.helpers || cs.DEFAULT, effort: set.effort || cs.DEFAULT };
  };
  /**
   * Picks a setup. Effort is saved for one model, and only Claude Code knows which one a name such as "opus" stands for
   * now, so it is asked after the model is saved. One Undo puts everything back.
   */
  async function setup(acc, s, dash, turn) {
    const current = () => applying.get(acc.id) === turn;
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
    const done = `${s.title} is on for ${acc.label}'s new chats.`;
    let first;
    const saved = await change(acc, KEYS, (value) => {
      first = KEYS.map((k) => value[k]);
      return keep(value, cs.applySetup(value, s.set));
    }, `Setting up ${s.title}…`);
    if (!saved && notes.get(acc.id) && notes.get(acc.id).tone === 'error') return;
    if (s.set.mode && host.panelMode && cs.get(org, 'permissions.defaultMode') === undefined) await host.panelMode.picked(acc.id);
    if (!current()) return;
    if (s.id === PLAIN.id) picked.delete(acc.id);
    else picked.set(acc.id, s.id);
    const mine = saved ? notes.get(acc.id) : null;
    if (mine) mine.undo = undefined;
    await dash.load('claude');
    // The model the saved name stands for; the first look starts the question, the second has the answer.
    let own = await quiet(fileOf(acc));
    // At most two questions: the account's models, and for a Claude Code that doesn't list them, the model it starts with.
    for (let i = 0; i < 2 && modelOf(acc, own).state === 'reading'; i++) await Promise.all([models.pending(), sizes.pending()]);
    own = await quiet(fileOf(acc));
    if (!current()) return; // another setup was picked meanwhile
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
    const r = { ...picksOf(set), mode: set.mode || '' };
    for (const [id, v] of Object.entries(r)) if (v && by(id)) by(id).recommended = v;
  }

  async function saveSetup(acc, m) {
    const title = typeof m.title === 'string' ? m.title.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30) : '';
    if (!title) return;
    const all = ownSetups();
    if (all.length >= MAX_SETUPS) return void say(acc, 'error', `You can keep ${MAX_SETUPS} setups of your own. Remove one first.`);
    if (allSetups().some((x) => x.title.toLowerCase() === title.toLowerCase())) return void say(acc, 'error', `There is already a setup named ${title}.`);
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
    showTips() {
      tipsAsked = now();
    },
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
      // While a setup is being saved, the page shows what it will be, not the half that is in the file.
      const turn = applying.get(acc.id);
      if (turn) value = cs.applySetup(value, turn.set);
      const [settings, org, ...theirs] = await Promise.all([settingsOf(acc), orgSettings(), ...project.map(quiet)]);
      if (force) listOf(acc, true);
      const m = modelOf(acc, value, force);
      const higher = [{ value: org, managed: true }, ...theirs.map((v) => ({ value: v }))];
      guide.refresh(() => host.changed()).catch(() => {});
      const ctx = { model: m.model };
      const setups = allSetups();
      // Without any saved effort it is the default for every model, so there is nothing to wait for.
      const effortKnown = m.state === 'ready' || !Object.values((value && value.modelSettings) || {}).some((x) => x && x.effortLevel !== undefined);
      const reading = !turn && !effortKnown && m.state === 'reading';
      const on = turn ? setups.filter((s) => s.id === turn.id) : reading ? [] : setups.filter((s) => cs.fits(value, s.set, ctx) && (effortKnown || !s.set.effort));
      const active = on.find((s) => s.id === picked.get(acc.id)) || on[0];
      // Nothing matches: the choices are the person's own. When the effort isn't known and may be the only thing missing,
      // that isn't said.
      const unsure = !effortKnown && setups.some((s) => cs.fits(value, { ...s.set, effort: undefined }, { model: '' }));
      const unmatched = !turn && !active && !unsure;
      const mine = turn ? turn.set : cs.setupOf(value, ctx);
      // The same choices in another starting mode, which is set further down the page.
      const near = unmatched && setups.find((s) => cs.fits(value, { ...s.set, mode: ((value || {}).permissions || {}).defaultMode }, ctx));
      const guided = active || setups.find((s) => s.id === picked.get(acc.id));
      const rows = settings.filter((s) => !s.hidden || !s.hidden(value)).map((s) => toRow(s, value, { ...ctx, modelState: m.state }, higher));
      const by = (id) => rows.find((r) => r.id === id);
      addModels(acc, rows);
      const plain = addMeanings(acc, value, rows, m, higher);
      const start = by('mode');
      if (start && !start.locked && !turn && host.panelMode) start.panel = host.panelMode.status(acc.id, cs.get(value, 'permissions.defaultMode'));
      const effortRow = by('effort');
      if (turn && effortRow && !effortRow.locked) Object.assign(effortRow, { off: false, loading: false, value: turn.set.effort || cs.DEFAULT, changed: !!turn.set.effort, ...(!m.model && { about: cs.SETTINGS.find((x) => x.id === 'effort').about }) });
      const advised = guided && !guided.own && guided.id !== PLAIN.id;
      const unread = new Set(guide.unreadTips(now()).map((t) => t.id));
      if (advised) recommend(guided.set, by);
      return {
        ...data,
        tips: guide.tips(now()).map((t) => ({ id: t.id, unread: unread.has(t.id), title: t.title, text: t.text, link: !!t.url, date: longDay(t.from) })),
        tipsFolded: host.state.get('settings.tipsFolded') === true,
        // Only right after the click, so a page that is drawn again later stays as the person left it.
        showTips: now() - tipsAsked < 10 * 1000 ? tipsAsked : 0,
        setups: setups.map((s) => ({ id: s.id, title: s.title, about: s.id === PLAIN.id ? plain : s.about, own: s.own, on: s === active, off: setupOff(acc, s.set), picks: picksOf(s.set) })),
        checking: reading && !unmatched,
        unmatched,
        now: cs.setupAbout(mine),
        near: near ? near.title : '',
        guided: advised ? guided.title : '',
        groups: cs.GROUPS.map((x) => ({ ...x, rows: rows.filter((r) => r.group === x.id) })),
      };
    },
    async onMessage(m, acc, dash) {
      // A change made while a setup is still being saved comes after it, so neither is lost.
      const busy = applying.get(acc.id);
      if (busy && ['settings:set', 'settings:reset', 'settings:reset-all', 'settings:setup-save', 'settings:undo'].includes(m.type)) await busy.job.catch(() => {});
      switch (m.type) {
        case 'settings:set':
        case 'settings:reset':
          await setTo(acc, m);
          break;
        case 'settings:panel-mode':
          if (host.panelMode) await host.panelMode.take(acc.id);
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
        case 'settings:setup': {
          const s = allSetups().find((x) => x.id === m.id);
          if (!s || setupOff(acc, s.set)) return;
          const turn = { id: s.id, set: s.set };
          applying.set(acc.id, turn);
          turn.job = setup(acc, s, dash, turn);
          try {
            await turn.job;
          } finally {
            if (applying.get(acc.id) === turn) applying.delete(acc.id);
          }
          break;
        }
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
        case 'settings:tips-read':
          await guide.readTips(Array.isArray(m.ids) ? m.ids : []);
          if (host.tipsRead) host.tipsRead();
          return;
        case 'settings:tips-fold':
          await host.state.update('settings.tipsFolded', m.folded === true);
          return;
        case 'settings:advice-open': {
          const url = guide.tipUrl(m.id);
          return url ? host.openUrl(url) : undefined;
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
      if (host.panelMode) await host.panelMode.sync();
      return dash.load('claude');
    },
    /** The dashboard tab closed. */
    onClose() {
      unwatch();
      notes.clear();
    },
    dispose: unwatch,
    pending: () => Promise.all([sizes.pending(), models.pending()]),
  };
}

module.exports = { createClaudeSettingsSection };
