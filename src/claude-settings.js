// The settings of Claude Code the dashboard's Claude settings section shows, and how each one is kept in a settings file.
// Every setting says which value the file holds (`read`) and gives the changed file for a choice (`write`), without
// touching other keys. Going back to Claude Code's default removes the key. Settings a person can't change here (their
// organization set them) and values this list doesn't know are shown as they are. Run: npm test
'use strict';
const fsp = require('fs').promises;
const path = require('path');
const { modelName } = require('./history');
const { parseFrontmatter } = require('./skills');

const DEFAULT = 'default';
const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const own = (o, k) => (isObject(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const text = (x) => String(x).replace(/\s+/g, ' ').trim().slice(0, 80);

const get = (settings, key) => key.split('.').reduce(own, settings);
/** A copy of `settings` with one key set, or removed when `value` is undefined (and its parent, when that leaves it empty). */
function put(settings, key, value) {
  const [first, ...rest] = key.split('.');
  const next = { ...settings };
  let v = value;
  if (rest.length) {
    const inner = own(settings, first);
    if (inner !== undefined && !isObject(inner)) throw new Error('bad-value');
    v = put(inner || {}, rest.join('.'), value);
    if (value === undefined && (inner === undefined || !Object.keys(v).length)) v = undefined;
  }
  if (v === undefined) delete next[first];
  else next[first] = v;
  return next;
}

/** A list of choices. choices: [id, label, note, value (the id when left out)]; `same`: values that mean the default. */
function choice(o) {
  const same = o.same || [];
  const list = () => o.choices.map(([id, label, note, value]) => ({ id, label, note: note || '', value: value === undefined ? id : value }));
  return {
    kind: 'choice',
    ...o,
    options: () => [{ id: DEFAULT, label: 'Default', note: '', ...o.def }, ...list().map(({ value, ...x }) => x)],
    read(settings) {
      const v = get(settings, o.key);
      if (v === undefined || same.includes(v)) return { id: DEFAULT };
      const hit = list().find((x) => x.value === v);
      return hit ? { id: hit.id } : { id: 'other', label: (o.other && o.other(v)) || (typeof v === 'object' ? 'Your own value' : text(v)) };
    },
    write(settings, id) {
      if (id === DEFAULT) return put(settings, o.key, undefined);
      const hit = list().find((x) => x.id === id);
      return hit ? put(settings, o.key, hit.value) : null;
    },
  };
}

/** On or off, with what Claude Code does when the file says nothing. */
const toggle = (o) => ({
  kind: 'toggle',
  ...o,
  read(settings) {
    const v = get(settings, o.key);
    const on = typeof v === 'boolean' ? v : o.on;
    return { id: on ? 'on' : 'off', isDefault: on === o.on };
  },
  write: (settings, id) => (id === DEFAULT || (id === 'on') === o.on ? put(settings, o.key, undefined) : id === 'on' || id === 'off' ? put(settings, o.key, id === 'on') : null),
});

const LANGUAGES = ['Arabic', 'Bengali', 'Chinese', 'Czech', 'Danish', 'Dutch', 'English', 'Finnish', 'French', 'German', 'Greek', 'Hebrew', 'Hindi', 'Hungarian', 'Indonesian', 'Italian', 'Japanese', 'Korean', 'Malayalam', 'Norwegian', 'Polish', 'Portuguese', 'Romanian', 'Russian', 'Spanish', 'Swedish', 'Tamil', 'Telugu', 'Thai', 'Turkish', 'Ukrainian', 'Urdu', 'Vietnamese'];
const DAYS = [[7, '7 days'], [14, '14 days'], [60, '60 days'], [90, '90 days'], [180, '6 months'], [365, '1 year'], [3650, '10 years']];
const KEEP_DEFAULT = 30;

/** "claude-opus-5-6[1m]" and dated names as Claude Code's own key for that model; '' for anything else. */
function canonical(model) {
  const m = /^(claude-[a-z0-9]+(?:-[a-z0-9]+)*?)(?:-\d{8})?(?:\[[^\]]*\])?$/.exec(String(model || '').trim());
  return m ? m[1] : '';
}
/** The entry of `modelSettings` for a model, whichever way its name is written there. */
const entryOf = (settings, model) => Object.keys(isObject(own(settings, 'modelSettings')) ? settings.modelSettings : {}).find((k) => canonical(k) === model) || model;
const LEVELS = [['low', 'Low', 'Fastest. For small, clear tasks.'], ['medium', 'Medium', 'Less thinking, uses less of your limit.'], ['high', 'High', 'More thinking for harder work.'], ['xhigh', 'Extra high', 'The most thinking you can save. Uses the most of your limit.']];
const HELPERS = 'CLAUDE_CODE_SUBAGENT_MODEL';
const EVERY = 'CLAUDE_CODE_SUBAGENT_MODEL_FORCE';
const PLANS = /^opusplan(\[1m\])?$/;
const BUILDS = /^sonnet(\[1m\])?$/;
const isYes = (v) => v === true || v === 1 || /^(1|true|yes|on)$/i.test(typeof v === 'string' ? v.trim() : '');
const modelLabel = (v) => (typeof v === 'string' ? `${modelName(v.replace(/\[1m\]$/, ''))}${/\[1m\]$/.test(v) ? ' (1M context)' : ''}`.replace(/^[a-z]/, (c) => c.toUpperCase()) : '');
/** The main model of "opusplan" is Sonnet: Opus only plans (the Planner setting). */
const mainModel = (s) => ({
  ...s,
  read: (settings) => s.read(PLANS.test(own(settings, 'model')) ? { model: settings.model.replace(/^opusplan/, 'sonnet') } : settings),
  write: (settings, id) => (id === 'sonnet' && PLANS.test(own(settings, 'model')) ? settings : s.write(settings, id)),
});
const ADVISORS = [['sonnet', 'Sonnet', 'A second look that costs less.'], ['opus', 'Opus', 'Guides plans and hard moments.'], ['fable', 'Fable', 'The most capable. May use paid usage credits.']];
const NO_CREDIT = { commit: '', pr: '', sessionUrl: false };

const SETTINGS = [
  // ---------- Model and thinking ----------
  mainModel(
    choice({
      id: 'model', group: 'model', key: 'model', label: 'Main model', about: 'Does the work. New chats start with it.', same: ['default'], models: true,
      def: { note: 'What Claude Code picks for your plan.' },
      choices: [['opus', 'Opus', 'For hard work.'], ['sonnet', 'Sonnet', 'For everyday work.'], ['haiku', 'Haiku', 'The fastest, for small tasks.'], ['fable', 'Fable', 'The most capable. May use paid usage credits.']],
      other: modelLabel,
    })
  ),
  {
    // "opusplan" is one value in the file, shown as two choices: Sonnet does the work and Opus plans it.
    id: 'planner', group: 'model', key: 'model', label: 'Planner', kind: 'choice', about: 'Thinks the work through in Plan mode.',
    options: (settings) => {
      const main = own(settings || {}, 'model');
      const can = main === undefined || !settings || PLANS.test(main) || BUILDS.test(main);
      return [{ id: DEFAULT, label: 'Same as main', note: 'Your main model also plans.' }, { id: 'opus', label: 'Opus', note: 'Opus thinks the plan through, then Sonnet builds it. Only in Plan mode.', ...(settings && (!can || main === undefined) && { off: /opus/i.test(String(main)) ? 'Your main model is already Opus, so it also plans.' : 'An Opus planner works only with Sonnet as the main model.' }) }];
    },
    read: (settings) => ({ id: PLANS.test(own(settings, 'model')) ? 'opus' : DEFAULT }),
    write(settings, id) {
      const main = own(settings, 'model');
      if (id === 'opus') return BUILDS.test(main) || PLANS.test(main) ? put(settings, 'model', main.replace(/^sonnet/, 'opusplan')) : null;
      return id !== DEFAULT ? null : PLANS.test(main) ? put(settings, 'model', main.replace(/^opusplan/, 'sonnet')) : settings;
    },
  },
  (() => {
    const s = choice({
      id: 'helpers', group: 'model', key: `env.${HELPERS}`, label: 'Helpers', about: 'Do side tasks that Claude hands out (subagents).', same: ['inherit', ''], models: true,
      def: { label: 'Same as main', note: 'Helpers use your main model.' },
      choices: [['opus', 'Opus', ''], ['sonnet', 'Sonnet', ''], ['haiku', 'Haiku', '']],
      other: modelLabel,
    });
    // Without a model of its own, "for every helper" has nothing to say.
    return { ...s, write: (settings, id) => (id === DEFAULT ? put(put(settings, `env.${HELPERS}`, undefined), `env.${EVERY}`, undefined) : s.write(settings, id)) };
  })(),
  {
    id: 'every', group: 'model', key: `env.${EVERY}`, label: 'Use it for every helper', kind: 'toggle', about: "Also for the helpers that look through your code or plan, and those with a model of their own.",
    hidden: (settings) => !get(settings, `env.${HELPERS}`) && !isYes(get(settings, `env.${EVERY}`)),
    read: (settings) => ({ id: isYes(get(settings, `env.${EVERY}`)) ? 'on' : 'off', isDefault: !isYes(get(settings, `env.${EVERY}`)) }),
    write: (settings, id) => (id === 'on' ? put(settings, `env.${EVERY}`, '1') : id === 'off' || id === DEFAULT ? put(settings, `env.${EVERY}`, undefined) : null),
  },
  {
    id: 'effort', group: 'model', key: 'modelSettings', label: 'Effort', kind: 'choice', needsModel: true,
    about: 'How much Claude thinks before it answers.',
    options: () => [{ id: DEFAULT, label: 'Default', note: 'What Claude Code picks for this model.' }, ...LEVELS.map(([id, label, note]) => ({ id, label, note }))],
    read(settings, { model }) {
      const v = model ? get({ m: own(own(settings, 'modelSettings'), entryOf(settings, model)) }, 'm.effortLevel') : undefined;
      if (v === undefined) return { id: DEFAULT };
      return LEVELS.some(([id]) => id === v) ? { id: v } : { id: 'other', label: text(v) };
    },
    write(settings, id, { model }) {
      if (!model || (id !== DEFAULT && !LEVELS.some(([l]) => l === id))) return null;
      const all = own(settings, 'modelSettings');
      if (all !== undefined && !isObject(all)) throw new Error('bad-value');
      const name = entryOf(settings, model);
      const entry = { ...(isObject(own(all, name)) ? all[name] : {}) };
      if (id === DEFAULT) delete entry.effortLevel;
      else entry.effortLevel = id;
      const next = { ...(all || {}), [name]: entry };
      if (!Object.keys(entry).length) delete next[name];
      return put(settings, 'modelSettings', Object.keys(next).length ? next : undefined);
    },
  },
  {
    id: 'advisor', group: 'model', key: 'advisorModel', label: 'Advisor', kind: 'choice', about: 'A second model Claude asks at hard moments.',
    // Claude Code retires it, so it shows only while one is set.
    hidden: (settings) => typeof own(settings, 'advisorModel') !== 'string',
    options: () => [{ id: DEFAULT, label: 'Off', note: 'Claude works with your main model alone.' }, ...ADVISORS.map(([id, label, note]) => ({ id, label, note }))],
    read(settings) {
      const v = own(settings, 'advisorModel');
      if (typeof v !== 'string') return { id: DEFAULT };
      return ADVISORS.some(([id]) => id === v) ? { id: v } : { id: 'other', label: modelLabel(v) };
    },
    write: (settings, id) => (id === DEFAULT ? put(settings, 'advisorModel', undefined) : ADVISORS.some(([x]) => x === id) ? put(settings, 'advisorModel', id) : null),
  },
  toggle({ id: 'ultracode', group: 'model', key: 'ultracode', on: false, label: 'Ultracode', about: 'New chats start with it on: Claude splits big tasks between several helpers.', warn: 'Uses your limit faster. Needs a model with Extra high effort and Dynamic workflows, which are off on the Pro plan until you turn them on in /config.' }),
  toggle({ id: 'fast', group: 'model', key: 'fastMode', on: false, label: 'Fast mode', about: 'Faster answers from the models that support it.', warn: 'On a Claude plan it uses paid usage credits.' }),
  toggle({ id: 'summaries', group: 'model', key: 'showThinkingSummaries', on: false, label: 'Show thinking summaries', about: 'See a summary of what Claude thought about when you open its thinking.' }),

  // ---------- How Claude answers ----------
  choice({
    id: 'style', group: 'answers', key: 'outputStyle', label: 'Output style', about: 'How Claude talks and works with you.', same: ['default'], styles: true,
    def: { means: 'Standard', note: 'Gets the task done, with short explanations.' },
    choices: [['Proactive', 'Proactive', 'Starts right away and asks less.'], ['Concise', 'Concise', 'Short answers, results first.'], ['Explanatory', 'Explanatory', 'Explains its choices and your code as it works.'], ['Learning', 'Learning', 'Leaves small pieces of code for you to write.']],
  }),
  choice({ id: 'language', group: 'answers', key: 'language', label: 'Language', about: 'The language Claude answers in.', def: { label: 'Same as you write' }, choices: LANGUAGES.map((l) => [l.toLowerCase(), l]), other: (v) => (typeof v === 'string' ? LANGUAGES.find((l) => l.toLowerCase() === v.trim().toLowerCase()) : '') }),
  toggle({ id: 'suggestions', group: 'answers', key: 'promptSuggestionEnabled', on: true, label: 'Suggested next messages', about: 'A suggestion in the message box after each answer.' }),
  {
    id: 'credit', group: 'answers', key: 'attribution', label: 'Credit Claude in commits', kind: 'toggle', about: 'Adds Claude as a co-author to commits, and a line to pull requests.',
    read(settings) {
      const a = own(settings, 'attribution');
      if (a === false || (isObject(a) && a.commit === '' && a.pr === '')) return { id: 'off' };
      if (isObject(a) && (typeof a.commit === 'string' || typeof a.pr === 'string')) return { id: 'other', label: 'Your own text' };
      return own(settings, 'includeCoAuthoredBy') === false ? { id: 'off' } : { id: 'on', isDefault: true };
    },
    write(settings, id) {
      if (id === 'off') return put(settings, 'attribution', NO_CREDIT);
      return id === 'on' || id === DEFAULT ? put(put(settings, 'attribution', undefined), 'includeCoAuthoredBy', undefined) : null;
    },
  },

  // ---------- Permissions ----------
  choice({
    id: 'mode', group: 'permissions', key: 'permissions.defaultMode', label: 'Start new chats in', about: 'What Claude may do before it has to ask you. For new chats in the Claude Code panel and in a terminal.', projectIn: 'in a terminal',
    def: { note: 'Auto in recent versions. The Claude Code panel starts in the mode you last picked there.' },
    // Named and ordered like the mode menu in the Claude Code panel.
    choices: [['ask', 'Manual', 'Asks before edits and most commands.', 'default'], ['acceptEdits', 'Accept edits', 'Edits files without asking, asks for the rest.'], ['plan', 'Plan', 'Only reads and plans until you say go.'], ['auto', 'Auto', 'Works on its own; a safety check stops risky steps.']],
    other: (v) => ({ manual: 'Manual', dontAsk: "Don't ask", bypassPermissions: 'Bypass permissions' })[v],
  }),
  { id: 'rules', group: 'permissions', key: 'permissions', label: 'Permission rules', kind: 'rules' },

  // ---------- Memory and long chats ----------
  toggle({ id: 'memory', group: 'memory', key: 'autoMemoryEnabled', on: true, label: 'Auto memory', about: 'Claude remembers useful things about your projects between chats.' }),
  toggle({ id: 'compact', group: 'memory', key: 'autoCompactEnabled', on: true, label: 'Shorten long chats automatically', about: 'When a chat gets full, Claude sums up the older part so you can go on.' }),
  toggle({ id: 'checkpoints', group: 'memory', key: 'fileCheckpointingEnabled', on: true, label: 'Undo file changes', about: 'Keeps copies of files Claude edits, so /rewind can bring them back.' }),
  choice({ id: 'keep', group: 'memory', key: 'cleanupPeriodDays', label: 'Keep old chats for', about: 'Older chats are deleted when a new one starts.', same: [KEEP_DEFAULT], def: { label: '30 days' }, choices: DAYS.map(([n, label]) => [String(n), label, '', n]), other: (v) => (Number.isInteger(v) ? `${v} ${v === 1 ? 'day' : 'days'}` : '') }),

  // ---------- Notifications ----------
  choice({ id: 'push-ask', group: 'notifications', key: 'inputNeededNotifEnabled', label: 'Phone: Claude needs your answer', about: 'Needs Remote Control and the Claude app.', def: { label: 'As set in your Claude app' }, choices: [['on', 'On', '', true], ['off', 'Off', '', false]] }),
  choice({ id: 'push-news', group: 'notifications', key: 'agentPushNotifEnabled', label: 'Phone: Claude has news for you', about: 'For example, when a long task is done. Needs Remote Control and the Claude app.', def: { label: 'As set in your Claude app' }, choices: [['on', 'On', '', true], ['off', 'Off', '', false]] }),
  choice({
    id: 'channel', group: 'notifications', key: 'preferredNotifChannel', label: 'Terminal', about: 'How a terminal tells you that Claude is done or waiting.', same: ['auto'],
    def: { label: 'Automatic', note: 'A notification or a sound, in the terminals that can.' },
    choices: [['terminal_bell', 'Sound', 'Rings the bell in any terminal.'], ['iterm2', 'iTerm2'], ['iterm2_with_bell', 'iTerm2 with sound'], ['kitty', 'Kitty'], ['ghostty', 'Ghostty'], ['notifications_disabled', 'Off']],
  }),

  // ---------- Terminal look ----------
  choice({ id: 'theme', group: 'terminal', key: 'theme', label: 'Theme', about: 'Colors of Claude in a terminal.', def: { label: 'Default' }, choices: [['auto', 'Match the terminal'], ['dark', 'Dark'], ['light', 'Light'], ['dark-daltonized', 'Dark, colorblind-friendly'], ['light-daltonized', 'Light, colorblind-friendly'], ['dark-ansi', "Dark, terminal's own colors"], ['light-ansi', "Light, terminal's own colors"]], other: (v) => (typeof v === 'string' && v.startsWith('custom:') ? `Custom: ${text(v.slice(7))}` : '') }),
  { ...toggle({ id: 'vim', group: 'terminal', key: 'editorMode', on: false, label: 'Vim keys', about: 'Vim shortcuts in the message box.' }), read: (s) => ({ id: own(s, 'editorMode') === 'vim' ? 'on' : 'off', isDefault: own(s, 'editorMode') !== 'vim' }), write: (s, id) => put(s, 'editorMode', id === 'on' ? 'vim' : undefined) },
  choice({ id: 'time', group: 'terminal', key: 'timeFormat', label: 'Time format', about: 'How Claude writes the time.', same: ['auto'], def: { label: 'Automatic' }, choices: [['12-hour', '12-hour'], ['24-hour', '24-hour'], ['24-hour-utc', '24-hour, UTC']] }),
  toggle({ id: 'motion', group: 'terminal', key: 'prefersReducedMotion', on: false, label: 'Less animation', about: 'Calmer spinner, no flashing.' }),
  toggle({ id: 'tips', group: 'terminal', key: 'spinnerTipsEnabled', on: true, label: 'Tips while Claude works', about: 'Short tips next to the spinner.' }),
];
const GROUPS = [
  { id: 'model', title: 'Model and thinking', short: 'Model', icon: 'sparkle' },
  { id: 'answers', title: 'How Claude answers', short: 'Answers', icon: 'chat' },
  { id: 'permissions', title: 'Permissions', short: 'Permissions', icon: 'shield' },
  { id: 'memory', title: 'Memory and long chats', short: 'Memory', icon: 'history' },
  { id: 'notifications', title: 'Notifications', short: 'Notifications', icon: 'bell' },
  { id: 'terminal', title: 'Terminal look', short: 'Terminal', icon: 'terminal', note: 'Only in a terminal, not in the Claude Code panel' },
];

/** The person's own output styles: `<config folder>/output-styles/*.md`, as choices. */
async function ownStyles(folder) {
  const dir = path.join(folder, 'output-styles');
  const out = [];
  for (const f of (await fsp.readdir(dir).catch(() => [])).filter((n) => /\.md$/i.test(n)).sort().slice(0, 50)) {
    try {
      const file = path.join(dir, f);
      const st = await fsp.stat(file);
      if (!st.isFile() || st.size > 512 * 1024) continue;
      const { fields } = parseFrontmatter(await fsp.readFile(file, 'utf8'));
      const name = typeof fields.name === 'string' && fields.name.trim() ? fields.name.trim() : f.slice(0, -3);
      out.push([name, text(name), typeof fields.description === 'string' ? text(fields.description) : 'Your own style.']);
    } catch {}
  }
  return out;
}
/** The settings with the person's own output styles and the guide's models among the choices. */
function withChoices(styles, models = []) {
  const more = (s, extra) => {
    const known = new Set([DEFAULT, 'other', ...s.choices.map(([id]) => id)]);
    return extra.filter(([id]) => !known.has(id) && known.add(id));
  };
  const noted = new Map(models.map((m) => [m.id, m]));
  return SETTINGS.map((s) => {
    if (s.styles && styles.length) return choice({ ...s, choices: [...s.choices, ...more(s, styles)] });
    if (!s.models || !models.length) return s;
    const choices = [...s.choices.map(([id, label, note]) => [id, label, (s.id === 'model' && noted.has(id) && noted.get(id).note) || note]), ...more(s, models.map((m) => [m.id, m.label, m.note]))];
    const next = choice({ ...s, choices });
    if (s.id === 'model') return mainModel(next);
    const { read, options, write } = next;
    return { ...s, choices, read, options, write: (settings, id) => (id === DEFAULT ? s.write(settings, id) : write(settings, id)) };
  });
}

// ---------- setups: a model, effort, helpers and starting mode picked together ----------
const MODES = ['default', 'auto', 'acceptEdits', 'plan'];
const EFFORT = SETTINGS.find((s) => s.id === 'effort');
const str = (v) => (typeof v === 'string' && v.trim() && v.length <= 100 ? v.trim() : undefined);
/** What the file says now, as a setup. A starting mode that skips checks is never part of one. */
function setupOf(settings, ctx) {
  const e = EFFORT.read(settings, ctx).id;
  const mode = get(settings, 'permissions.defaultMode');
  const model = str(own(settings, 'model'));
  const helpers = str(get(settings, `env.${HELPERS}`));
  const out = { model: model === 'default' ? undefined : model, effort: LEVELS.some(([id]) => id === e) ? e : undefined, helpers: helpers === 'inherit' ? undefined : helpers, every: isYes(get(settings, `env.${EVERY}`)) || undefined, mode: MODES.includes(mode) ? mode : undefined };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}
/** Is this setup what the file says? A setup that says nothing about the mode fits every mode but Plan. */
function fits(settings, set, ctx) {
  const now = setupOf(settings, ctx);
  if (EFFORT.read(settings, ctx).id === 'other') return false;
  const mode = get(settings, 'permissions.defaultMode');
  return ['model', 'effort', 'helpers', 'every'].every((k) => now[k] === set[k]) && (set.mode ? mode === set.mode : mode !== 'plan');
}
/** The file with a setup's model, helpers and mode; its effort is saved apart, for the model that name stands for. */
function applySetup(settings, set) {
  let v = put(settings, 'model', set.model);
  v = put(v, `env.${HELPERS}`, set.helpers);
  v = put(v, `env.${EVERY}`, set.every ? '1' : undefined);
  if (set.mode || get(v, 'permissions.defaultMode') === 'plan') v = put(v, 'permissions.defaultMode', set.mode);
  return v;
}
/** Settings "Reset to default" puts back on the Everyday tab; elsewhere it is every setting. */
const EVERYDAY = ['model', 'planner', 'helpers', 'every', 'advisor', 'effort', 'mode', 'style'];
/**
 * The file with these settings back at Claude Code's defaults. Permission rules stay: they are a person's own list, and
 * some protect files. A longer time to keep old chats stays too, since the default would delete chats.
 */
function resetAll(settings, ids) {
  let v = settings;
  for (const s of SETTINGS) {
    if (!ids.includes(s.id) || !s.write || s.id === 'planner') continue;
    if (s.id === 'keep' && Number(own(v, 'cleanupPeriodDays')) > KEEP_DEFAULT) continue;
    if (s.id !== 'effort') v = s.write(v, DEFAULT, {});
    else for (const model of Object.keys(isObject(own(v, 'modelSettings')) ? v.modelSettings : {})) if (canonical(model)) v = s.write(v, DEFAULT, { model: canonical(model) });
  }
  return v;
}
/** An own setup as it was kept, or null. */
function cleanSetup(s) {
  if (!isObject(s) || !isObject(s.set) || typeof s.id !== 'string' || !str(s.title)) return null;
  const { model, effort, helpers, every, mode } = s.set;
  const set = { model: str(model), effort: LEVELS.some(([id]) => id === effort) ? effort : undefined, helpers: str(helpers), every: every === true || undefined, mode: MODES.includes(mode) ? mode : undefined };
  return { id: s.id, title: text(s.title).slice(0, 30), set: Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)) };
}
/** "Opus plans, Sonnet builds, high effort" */
function setupAbout(set) {
  const parts = [PLANS.test(set.model || '') ? 'Opus plans, Sonnet builds' : set.model ? modelLabel(set.model) : 'Default model'];
  if (set.effort) parts.push(`${LEVELS.find(([id]) => id === set.effort)[1].toLowerCase()} effort`);
  if (set.helpers) parts.push(`${modelLabel(set.helpers)} helpers`);
  return parts.join(', ');
}

// ---------- permission rules ----------
const LISTS = ['allow', 'ask', 'deny'];
const RULE_KINDS = ['command', 'read', 'edit', 'site', 'own'];
const rulesOf = (settings, list) => {
  const l = get(settings, `permissions.${list}`);
  return Array.isArray(l) ? l.filter((r) => typeof r === 'string') : [];
};
/** A rule in plain words; one this doesn't know is shown as written. */
function ruleText(rule) {
  const m = /^([A-Za-z]+)(?:\(([\s\S]*)\))?$/.exec(rule.trim());
  if (m) {
    const [, tool, what] = m;
    const all = what === undefined || what === '*' || what === '';
    if (tool === 'Bash' || tool === 'PowerShell') return all ? 'Run any command' : /^[a-z_]+:/.test(what) && !what.endsWith(':*') && !/\s/.test(what.split(':')[0]) ? rule : `Run ${what.replace(/:\*$/, ' *')}`;
    // One slash in front is a place next to the settings file, not a full path: shown as written.
    if ((tool === 'Read' || tool === 'Edit') && /^\/(?!\/)/.test(what || '')) return rule;
    if (tool === 'Read' || tool === 'Edit') return all ? `${tool} any file` : `${tool} ${what.replace(/^\/\//, '/')}`;
    if (tool === 'Write' && all) return 'Write any file';
    if (tool === 'WebSearch') return 'Search the web';
    if (tool === 'WebFetch') return all ? 'Open any website' : /^domain:/.test(what) ? `Open ${what.slice(7)}` : rule;
  }
  const mcp = /^mcp__([^_](?:.*?[^_])?)__(.+)$/.exec(rule.trim());
  if (mcp) return mcp[2] === '*' ? `Use anything from ${mcp[1]}` : `Use ${mcp[2]} from ${mcp[1]}`;
  return rule;
}
/** The rule for what a person typed, or null when it can't be one. */
function makeRule(kind, typed) {
  const t = typeof typed === 'string' ? typed.trim() : '';
  if (!t || t.length > 500 || /[\u0000-\u001f]/.test(t)) return null;
  if (kind === 'command') return `Bash(${t})`;
  if (kind === 'read' || kind === 'edit') {
    // One leading slash would mean "inside the settings folder"; a full path is written with two.
    const p = /^[A-Za-z]:[\\/]/.test(t) ? `//${t[0].toLowerCase()}/${t.slice(3).replace(/\\/g, '/')}` : /^\/(?!\/)/.test(t) ? `/${t}` : t;
    return `${kind === 'read' ? 'Read' : 'Edit'}(${p})`;
  }
  if (kind === 'site') {
    const host = t.replace(/^[a-z]+:\/\//i, '').split(/[/?#:]/)[0].toLowerCase();
    return /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) ? `WebFetch(domain:${host})` : null;
  }
  if (kind === 'own') return /^[A-Za-z][\w*-]*(\(.+\))?$/.test(t) ? t : null;
  return null;
}
/** The changed file, or null when there is nothing to change. */
function changeRule(settings, list, rule, add) {
  const now = get(settings, `permissions.${list}`);
  if (now !== undefined && !Array.isArray(now)) throw new Error('bad-value');
  const has = (now || []).includes(rule);
  if (has === add) return null;
  const next = add ? [...(now || []), rule] : now.filter((r) => r !== rule);
  return put(settings, `permissions.${list}`, next.length ? next : undefined);
}

module.exports = { DEFAULT, SETTINGS, GROUPS, LISTS, RULE_KINDS, KEEP_DEFAULT, get, put, canonical, ownStyles, withChoices, modelLabel, setupOf, fits, applySetup, EVERYDAY, resetAll, cleanSetup, setupAbout, rulesOf, ruleText, makeRule, changeRule };
