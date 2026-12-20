// Skills section of the dashboard: turns the scanner's result (src/skills.js) into what the Skills view shows for the
// picked account, keeps it current with a file watcher, adds how often each skill ran (src/skill-usage.js, read in the
// background), and runs the view's buttons (Open SKILL.md, Reveal folder, Copy /name, What are skills?). Writes: a
// skill's state (`skills:set`), through src/skill-overrides.js, into a settings file; and Copy here on the Across
// accounts tab (`skills:copy-to`), through src/skills-across.js, which copies a personal skill folder into another
// account's skills folder. No skill file is ever deleted.
//
// The webview never sends a path: buttons name a skill by its `key`, and the file is looked up in the last scan of
// the account shown. Run: npm test
'use strict';
const os = require('os');
const path = require('path');
const skills = require('./skills');
const overrides = require('./skill-overrides');
const checks = require('./skills-checks');
const skillUsage = require('./skill-usage');
const across = require('./skills-across');

/** The one page the Skills view opens in the browser (it also passes safeUrl()). */
const DOCS_URL = 'https://code.claude.com/docs/en/skills';
/** Header fields shown in the details panel, in this order, with their labels. */
const DETAIL_FIELDS = [
  ['argumentHint', 'Arguments'],
  ['model', 'Model'],
  ['effort', 'Effort'],
  ['context', 'Runs in'],
  ['agent', 'Agent'],
  ['paths', 'Only for files'],
  ['disallowedTools', 'Blocked tools'],
  ['license', 'License'],
];
/** Where the picked context window size for the skill list estimate is kept (globalState). */
const CONTEXT_KEY = 'skills.contextWindow';
const isContext = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(checks.CONTEXTS, v);

/** What each settings file is called in the details panel. */
const SCOPE_LABEL = {
  user: "this account's settings",
  project: "the project's .claude/settings.json",
  local: "the project's .claude/settings.local.json",
  managed: "your organization's settings",
};

/** Why a skill's state can't be changed here, as the view shows it. */
const LOCK_TEXT = {
  plugin: "Plugin skills are turned on or off with their plugin, in Claude Code's /plugin.",
  enterprise: 'Set up by your organization, so it can only be changed there.',
  managed: "Your organization's settings set its state, so it can only be changed there.",
  claudeai: 'claude.ai skills are turned on or off in your claude.ai settings.',
  hidden: 'Another copy with the same name is used. Change the state of that copy.',
};
/** What each state is called in notes after a change. */
const STATE_NAME = { on: 'On', 'name-only': 'Name only', 'user-only': 'You only', off: 'Off', hidden: 'Hidden' };
/** Which dashboard scope a skill's own override lives in: 'account', 'project' (either project file), 'managed' or ''. */
function overrideScope(s) {
  const sc = s.overrideFrom && s.overrideFrom.scope;
  if (sc === 'user') return 'account';
  if (sc === 'project' || sc === 'local') return 'project';
  return sc || '';
}

/** `~/…` for a path in the home folder, the path itself otherwise. */
function tilde(p, home = os.homedir()) {
  if (!p) return '';
  const rel = path.relative(home, p);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return `~${path.sep}${rel}`;
  return rel === '' ? '~' : p;
}

/** Where a skill lives, as the details panel shows it: project skills relative to their project, others with `~`. */
function shownFolder(s, home) {
  const at = s.kind === 'command' ? s.path : s.dir;
  if (s.source === 'project' && s.projectRoot) {
    const rel = path.relative(s.projectRoot, at);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel.split(path.sep).join('/');
  }
  return tilde(at, home);
}

/** Why a skill is in its state, in plain words, most important first. */
function reasonsText(s) {
  const out = [];
  for (const r of s.reasons || []) {
    if (r === 'override') {
      const from = s.overrideFrom && SCOPE_LABEL[s.overrideFrom.scope];
      out.push(from ? `Set in ${from}.` : 'Set in a settings file.');
    } else if (r === 'deny') out.push('A permission rule stops Claude from starting it.');
    else if (r === 'disable-model-invocation') out.push('Its SKILL.md says only you start it (disable-model-invocation).');
    else if (r === 'user-invocable') out.push('Its SKILL.md keeps it out of the / menu (user-invocable: false).');
    else if (r === 'claudeai-sync-off') out.push('claude.ai skills are turned off in settings (syncClaudeAiSkills).');
  }
  return out;
}

/**
 * The names a run of this skill may use in the session files: its own, and for a claude.ai skill also the name
 * without `anthropic-skills:` when no other skill shown has that name.
 */
function runNames(s, live) {
  const names = [s.name];
  const i = s.name.indexOf(':');
  if (s.source === 'claudeai' && i > 0) {
    const bare = s.name.slice(i + 1);
    if (!live.some((o) => o !== s && o.name === bare)) names.push(bare);
  }
  return names;
}

/** The fields one row and its details panel need; no file contents beyond the header's own text. */
function toRow(s, byKey, home, found = { problems: [], safety: [] }) {
  const f = s.fields || {};
  const winner = s.hiddenBy ? byKey.get(s.hiddenBy) : null;
  const details = [];
  for (const [k, label] of DETAIL_FIELDS) {
    const v = f[k];
    if (v === undefined || v === null || v === '') continue;
    details.push([label, Array.isArray(v) ? v.join(', ') : String(v)]);
  }
  return {
    key: s.key,
    name: s.name,
    description: s.description || '',
    whenToUse: s.whenToUse || '',
    source: s.source,
    kind: s.kind,
    nested: s.nested || '',
    plugin: s.plugin ? s.plugin.name : '',
    readOnly: !!s.readOnly,
    lock: overrides.lockReason(s),
    lockText: LOCK_TEXT[overrides.lockReason(s)] || '',
    overrideScope: overrideScope(s),
    state: s.hiddenBy ? 'hidden' : s.state,
    invokedBy: s.invokedBy,
    hiddenBy: winner ? { name: winner.name, source: winner.source, kind: winner.kind } : null,
    why: reasonsText(s),
    folder: shownFolder(s, home),
    symlink: !!s.symlink,
    allowedTools: f.allowedTools || [],
    details,
    lines: (s.body && s.body.lines) || 0,
    files: s.files || 0,
    parseError: s.parseError || '',
    problems: found.problems,
    safety: found.safety,
  };
}

/** Why a copy didn't happen, as the note after Copy here says it. */
const COPY_FAIL = {
  exists: 'it is already there. Look again and choose Replace to use this copy instead.',
  changed: "that account's copy changed since the list was read. Look at it again first.",
  'too-big': `its folder is too big to copy (over ${across.LIMITS.files.toLocaleString('en-US')} files or ${across.LIMITS.bytes / 1024 / 1024} MB).`,
  'same-folder': 'both accounts use the same skills folder.',
  'no-source': 'the copy to copy from is gone.',
  'no-folder': "that account's folder doesn't exist yet. Sign in with it once first.",
  'bad-name': "its folder name can't be copied.",
  'not-saved': "its files couldn't be written.",
};

/**
 * The note after Copy here or Copy all missing: { tone, text, id }. `done` is [{ name, from, replaced, backup,
 * skipped }], `failed` [{ name, reason }]; labels maps account ids to names.
 */
function copyNote({ done, failed, to, labels, home, id }) {
  const toName = labels[to] || 'the account';
  const parts = [];
  if (done.length === 1) {
    const d = done[0];
    parts.push(`/${d.name} ${d.replaced ? 'replaced' : 'copied'} in ${toName} with ${labels[d.from] || 'the other account'}'s copy. Claude Code sessions you start with ${toName} from now on can use it.`);
    if (d.backup) parts.push(`The old copy was moved to ${tilde(d.backup, home)}, nothing was deleted.`);
  } else if (done.length > 1) {
    const names = done.map((d) => `/${d.name}`);
    parts.push(`${done.length} skills copied to ${toName}: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}.`);
  }
  const skipped = done.reduce((n, d) => n + (d.skipped || 0), 0);
  if (skipped) parts.push(`${skipped} file link${skipped === 1 ? '' : 's'} pointing outside the skill folder ${skipped === 1 ? 'was' : 'were'} left out.`);
  for (const f of failed.slice(0, 3)) parts.push(`/${f.name} was not copied: ${COPY_FAIL[f.reason] || COPY_FAIL['not-saved']}`);
  if (failed.length > 3) parts.push(`${failed.length - 3} more were not copied.`);
  return { tone: failed.length ? (done.length ? 'warn' : 'error') : 'ok', text: parts.join(' '), id };
}

/** Sources in the order the filters show them. */
const SOURCES = ['personal', 'project', 'plugin', 'enterprise', 'claudeai'];

/**
 * The data the Skills view gets for one scan result: { skills: [row], summary, sources, errors, hasWorkspace, docsUrl }.
 * `summary.listed` counts the skills Claude can start (it sees their names); `summary.limited` those that are off
 * or name only. Hidden copies (another copy of the same name wins) are listed but not counted.
 */
function viewData(result, { hasWorkspace = false, home = os.homedir(), contextWindow = '200k', runs = null, usageAvailable = runs !== null, now = Date.now() } = {}) {
  const byKey = new Map(result.skills.map((s) => [s.key, s]));
  const found = checks.checkAll(result);
  const sum = skills.summarize(result.skills);
  const live = result.skills.filter((s) => !s.hiddenBy);
  // Uses per skill once the session files are read. A hidden copy never runs: its runs belong to the copy used.
  // A project skill counts only sessions that ran in its project.
  const rows = result.skills.map((s) => {
    const row = toRow(s, byKey, home, found.byKey.get(s.key));
    row.usage = runs && !s.hiddenBy ? skillUsage.usageOf(runs, runNames(s, live), { root: s.source === 'project' ? s.projectRoot || '' : '', now }) : null;
    return row;
  });
  const summary = {
    total: sum.total,
    listed: live.filter((s) => s.invokedBy === 'both' || s.invokedBy === 'claude').length,
    on: sum.on,
    limited: sum.off + sum.nameOnly,
    off: sum.off,
    nameOnly: sum.nameOnly,
    userOnly: sum.userOnly,
    hidden: sum.hidden,
    commands: live.filter((s) => s.kind === 'command').length,
    bySource: sum.bySource,
    listingChars: sum.listingChars,
    unused: runs ? rows.filter((r) => r.usage && !r.usage.uses).length : null,
  };
  const present = new Set(rows.map((r) => r.source));
  return {
    skills: rows,
    summary,
    sources: SOURCES.filter((s) => present.has(s)),
    hasCommands: rows.some((r) => r.kind === 'command'),
    errors: (result.errors || []).slice(0, 20).map((e) => `${tilde(e.file, home)}: ${e.error}`),
    errorCount: (result.errors || []).length,
    hasWorkspace,
    checks: {
      budget: found.budget,
      clashes: found.clashes,
      shellOff: found.shellOff,
      contextWindow: isContext(contextWindow) ? contextWindow : '200k',
      // Things to look at: same-name groups, skills with a problem worth fixing, and skills that run commands or skip prompts.
      count: found.clashes.length + rows.filter((r) => r.problems.some((p) => p.level !== 'info') || r.safety.some((x) => !x.off)).length,
    },
    personalFolder: tilde(path.join(result.configDir, 'skills'), home),
    usage: { available: usageAvailable, ready: !!runs, days: skillUsage.WINDOW_DAYS },
    docsUrl: DOCS_URL,
    // Where each scope saves, for the note under the state control.
    files: {
      account: tilde(path.join(result.configDir, 'settings.json'), home),
      project: projectRootOf(result) ? '.claude/settings.local.json' : '',
    },
  };
}

/** The folder "This project" writes to: the first open folder, as scan() lists them. */
function projectRootOf(result) {
  const roots = (result.settings && result.settings.projectRoots) || [];
  return roots[0] || null;
}

/** The plain-words note shown after a change: { tone: 'ok' | 'warn' | 'error', text, id }. */
function changeNote(check, result, home) {
  const { names, state, scope, skipped, file, error } = check;
  const id = check.id;
  if (error) {
    const where = error.file ? tilde(error.file, home) : '';
    const text = {
      'not-json': `Nothing was saved: ${where} isn't valid JSON. Fix the file, then try again.`,
      'bad-overrides': `Nothing was saved: skillOverrides in ${where} isn't a list of skills. Fix the file, then try again.`,
      'no-access': `Nothing was saved: ${where} can't be written.`,
      'no-project': 'Open a folder to save a state for this project.',
    }[error.reason] || `Nothing was saved to ${where || 'the settings file'}.`;
    return { tone: 'error', text, id };
  }
  const by = new Map();
  for (const s of result.skills) if (!s.hiddenBy && !by.has(s.name)) by.set(s.name, s);
  const missed = [];
  for (const name of names) {
    const s = by.get(name);
    if (!s || s.state === state) continue;
    const later = s.overrideFrom && overrideScope(s) !== scope && s.reasons.includes('override') ? SCOPE_LABEL[s.overrideFrom.scope] : '';
    const why = later ? `${later} sets it, and that wins.` : reasonsText(s).filter((w) => !w.startsWith('Set in'))[0] || '';
    missed.push(`/${name} is ${STATE_NAME[s.state] || s.state}${why ? `: ${why.charAt(0).toLowerCase()}${why.slice(1)}` : '.'}`);
  }
  const where = scope === 'project' ? ".claude/settings.local.json (this project, on this computer only)" : tilde(file, home);
  const count = names.length === 1 ? `/${names[0]}` : `${names.length} skills`;
  const parts = [`${count} set to ${STATE_NAME[state]} in ${where}. Claude Code sessions you start from now on use it.`];
  if (skipped) parts.push(`${skipped} skipped: their state can't be changed here.`);
  if (missed.length) parts.push(`Still different: ${missed.slice(0, 3).join(' ')}${missed.length > 3 ? ` And ${missed.length - 3} more.` : ''}`);
  return { tone: missed.length || skipped ? 'warn' : 'ok', text: parts.join(' '), id };
}

/**
 * The section's provider for `dashboard.registerSection('skills', …)`.
 *
 * host: {
 *   workspaceFolders(): string[]           open folders (file paths)
 *   openFile(file), reveal(file), copy(text), openUrl(url)
 *   usageSources?(account)                  where to read its session files (see skill-usage readRuns); no usage without it
 *   accounts?()                             the account list ({ id, label, configDir, folder, active }), for the
 *                                           Across accounts tab; without it only the shown account is compared
 *   home?                                   tests point this at a temp folder
 *   managedDir?                             tests pass null to skip company skills
 *   state?                                  a Memento (globalState) that keeps the picked context window size
 * }
 * cache: a skills.createCache() (tests pass their own); usageCache: a skill-usage createUsageCache(); onChange(): called
 * when watched files change or a usage read finishes.
 */
function createSkillsSection({ host, cache = skills.createCache(), usageCache = skillUsage.createUsageCache(), onChange = () => {}, acrossView = across.createAcross({ home: host.home }) }) {
  /** Last scan per account id, for looking up a key the webview names. */
  const last = new Map();
  /** The last change, checked against the next scan of that account to say what happened. */
  let check = null;
  let noteSeq = 0;
  /** Changes run one after another, so two quick clicks never read and write the same file at once. */
  let queue = Promise.resolve();
  let watcher = null;
  let watchKey = '';
  /** The tab shown: 'list' or 'across' (the Across accounts tab reads every account, so only while it shows). */
  let tab = 'list';
  /** The last across-accounts view, for checking a copy against what was shown; and the note after a copy. */
  let lastAcross = null;
  let acrossNote = null;
  const accountList = (acc) => {
    const list = typeof host.accounts === 'function' ? host.accounts() || [] : [];
    return list.length ? list : [acc];
  };

  const optsFor = (acc) => {
    const o = { account: { id: acc.id, configDir: acc.configDir || '' }, workspaceFolders: host.workspaceFolders() };
    if (host.home) o.home = host.home;
    if (host.managedDir !== undefined) o.managedDir = host.managedDir;
    return o;
  };

  /** Watches the shown account's folders only; a new account or workspace moves the watch. */
  function watchFor(opts) {
    const key = cache.keyOf(opts);
    if (key === watchKey && watcher) return;
    stopWatching();
    watchKey = key;
    watcher = cache.watch(opts, onChange);
  }
  function stopWatching() {
    if (watcher) watcher.dispose();
    watcher = null;
    watchKey = '';
  }

  const find = (acc, key) => {
    const r = last.get(acc.id);
    return r && typeof key === 'string' ? r.skills.find((s) => s.key === key) || null : null;
  };

  /**
   * { type: 'skills:set', keys: [key], state, scope }: saves the state for every named skill that can be changed,
   * then reloads the list, whose first answer carries a note on what happened.
   */
  async function setState(m, acc, dash) {
    const r = last.get(acc.id);
    if (!r || !Array.isArray(m.keys) || !overrides.STATES.includes(m.state) || !overrides.SCOPES.includes(m.scope)) return;
    const picked = m.keys.slice(0, 1000).map((k) => find(acc, k)).filter(Boolean);
    const names = [...new Set(picked.filter((s) => !overrides.lockReason(s)).map((s) => s.name))];
    const skipped = picked.filter((s) => overrides.lockReason(s)).length;
    if (!names.length && !skipped) return;
    const opts = optsFor(acc);
    check = { id: ++noteSeq, accountId: acc.id, names, state: m.state, scope: m.scope, skipped, file: '' };
    if (names.length) {
      try {
        const out = await overrides.setState({
          scope: m.scope,
          state: m.state,
          names,
          configDir: r.configDir,
          projectRoots: (r.settings && r.settings.projectRoots) || [],
          managed: opts.managedDir === undefined ? skills.managedDir() : opts.managedDir,
        });
        check.file = out.file;
      } catch (e) {
        check.error = e instanceof overrides.SettingsFileError ? { file: e.file, reason: e.reason } : { file: null, reason: 'not-saved' };
      }
    }
    cache.invalidate(opts);
    if (dash && typeof dash.load === 'function') return dash.load('skills', true);
  }

  /**
   * { type: 'skills:copy-to', to, names: [name], replace?, expect? }: copies each named personal skill into the
   * account `to`, from the copy the view compares with (row.from). Only skills missing there are copied, unless
   * `replace` is set for one skill whose copy there differs; then `expect` must still be the hash the view showed.
   */
  async function copyTo(m, acc, dash) {
    const list = accountList(acc);
    const view = lastAcross;
    const bad = !view || typeof m.to !== 'string' || !Array.isArray(m.names) || !view.accounts.some((a) => a.id === m.to);
    if (bad) return dash && typeof dash.load === 'function' ? dash.load('skills', true) : undefined;
    const replace = m.replace === true && m.names.length === 1;
    const done = [];
    const failed = [];
    for (const name of [...new Set(m.names)].slice(0, 500)) {
      const row = typeof name === 'string' ? view.rows.find((r) => r.name === name) : null;
      const cell = row && row.cells[m.to];
      if (!row || !cell || row.from === m.to) continue;
      if (cell.state === 'has') continue;
      if (cell.state === 'differs' && !replace) {
        failed.push({ name, reason: 'exists' });
        continue;
      }
      // Replacing needs the hash of the copy the person saw, so a copy that changed since is never replaced.
      if (cell.state === 'differs' && !/^[0-9a-f]{64}$/.test(String(m.expect || ''))) {
        failed.push({ name, reason: 'changed' });
        continue;
      }
      try {
        const out = await acrossView.copy(list, { name, from: row.from, to: m.to, replace: cell.state === 'differs', expect: cell.state === 'differs' ? String(m.expect || '') : '' });
        done.push({ name, from: row.from, ...out });
      } catch (e) {
        failed.push({ name, reason: e instanceof across.CopyError ? e.reason : 'not-saved' });
      }
    }
    const labels = Object.fromEntries(view.accounts.map((a) => [a.id, a.label]));
    // Even with nothing to copy the list is sent again, so the view stops waiting.
    if (done.length || failed.length) acrossNote = copyNote({ done, failed, to: m.to, labels, home: host.home, id: ++noteSeq });
    acrossView.invalidate();
    cache.invalidate();
    if (dash && typeof dash.load === 'function') return dash.load('skills', true);
  }

  return {
    async load(acc, { force } = {}) {
      const opts = optsFor(acc);
      if (force) cache.invalidate(opts);
      watchFor(opts);
      const result = await cache.get(opts);
      last.set(acc.id, result);
      const contextWindow = (host.state && host.state.get(CONTEXT_KEY)) || '200k';
      // Usage is read in the background: the list shows at once, and again with the numbers when they are in.
      const canRead = typeof host.usageSources === 'function';
      const hit = canRead ? usageCache.get(acc.id, host.usageSources(acc), () => onChange(), { force }) : null;
      const data = viewData(result, { hasWorkspace: opts.workspaceFolders.length > 0, home: opts.home, contextWindow, runs: hit ? hit.runs : null, usageAvailable: canRead });
      if (check && check.accountId === acc.id) {
        data.note = changeNote(check, result, opts.home);
        check = null;
      }
      data.tab = tab;
      if (tab === 'across') {
        try {
          lastAcross = await acrossView.view(accountList(acc), acc.id, { force });
          data.across = lastAcross;
        } catch (e) {
          data.acrossError = "Couldn't read the other accounts' skills.";
        }
        if (acrossNote) data.acrossNote = acrossNote;
        acrossNote = null;
      }
      return data;
    },
    async onMessage(m, acc, dash) {
      if (m.type === 'skills:docs') return host.openUrl(DOCS_URL);
      if (m.type === 'skills:set' || m.type === 'skills:copy-to') {
        const run = queue.then(() => (m.type === 'skills:set' ? setState(m, acc, dash) : copyTo(m, acc, dash)));
        queue = run.catch(() => {});
        return run;
      }
      if (m.type === 'skills:context') return isContext(m.value) && host.state ? host.state.update(CONTEXT_KEY, m.value) : undefined;
      if (m.type === 'skills:tab') {
        const next = m.tab === 'across' ? 'across' : 'list';
        if (next === tab) return;
        tab = next;
        if (dash && typeof dash.load === 'function') return dash.load('skills');
        return;
      }
      const s = find(acc, m.key);
      if (!s) return;
      if (m.type === 'skills:open') return host.openFile(s.path);
      if (m.type === 'skills:reveal') return host.reveal(s.kind === 'command' ? s.path : s.dir);
      if (m.type === 'skills:copy') return host.copy(`/${s.name}`);
    },
    /** The workspace folders changed: the next load scans them. */
    invalidate() {
      cache.invalidate();
    },
    /** The dashboard tab closed: stop watching until it opens again. */
    onClose: stopWatching,
    dispose: stopWatching,
  };
}

module.exports = { createSkillsSection, viewData, reasonsText, shownFolder, runNames, tilde, changeNote, copyNote, overrideScope, DOCS_URL };
