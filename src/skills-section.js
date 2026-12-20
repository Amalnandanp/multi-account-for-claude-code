// Skills section of the dashboard: turns the scanner's result (src/skills.js) into what the Skills view shows for the
// picked account, keeps it current with a file watcher, and runs the view's buttons (Open SKILL.md, Reveal folder,
// Copy /name, What are skills?). Read only: nothing here writes a file.
//
// The webview never sends a path: buttons name a skill by its `key`, and the file is looked up in the last scan of
// the account shown. Run: npm test
'use strict';
const os = require('os');
const path = require('path');
const skills = require('./skills');
const checks = require('./skills-checks');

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

/** Sources in the order the filters show them. */
const SOURCES = ['personal', 'project', 'plugin', 'enterprise', 'claudeai'];

/**
 * The data the Skills view gets for one scan result: { skills: [row], summary, sources, errors, hasWorkspace, docsUrl }.
 * `summary.listed` counts the skills Claude can start (it sees their names); `summary.limited` those that are off
 * or name only. Hidden copies (another copy of the same name wins) are listed but not counted.
 */
function viewData(result, { hasWorkspace = false, home = os.homedir(), contextWindow = '200k' } = {}) {
  const byKey = new Map(result.skills.map((s) => [s.key, s]));
  const found = checks.checkAll(result);
  const rows = result.skills.map((s) => toRow(s, byKey, home, found.byKey.get(s.key)));
  const sum = skills.summarize(result.skills);
  const live = result.skills.filter((s) => !s.hiddenBy);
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
    docsUrl: DOCS_URL,
  };
}

/**
 * The section's provider for `dashboard.registerSection('skills', …)`.
 *
 * host: {
 *   workspaceFolders(): string[]           open folders (file paths)
 *   openFile(file), reveal(file), copy(text), openUrl(url)
 *   home?                                   tests point this at a temp folder
 *   managedDir?                             tests pass null to skip company skills
 *   state?                                  a Memento (globalState) that keeps the picked context window size
 * }
 * cache: a skills.createCache() (tests pass their own); onChange(): called when watched files change.
 */
function createSkillsSection({ host, cache = skills.createCache(), onChange = () => {} }) {
  /** Last scan per account id, for looking up a key the webview names. */
  const last = new Map();
  let watcher = null;
  let watchKey = '';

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

  return {
    async load(acc, { force } = {}) {
      const opts = optsFor(acc);
      if (force) cache.invalidate(opts);
      watchFor(opts);
      const result = await cache.get(opts);
      last.set(acc.id, result);
      const contextWindow = (host.state && host.state.get(CONTEXT_KEY)) || '200k';
      return viewData(result, { hasWorkspace: opts.workspaceFolders.length > 0, home: opts.home, contextWindow });
    },
    async onMessage(m, acc) {
      if (m.type === 'skills:docs') return host.openUrl(DOCS_URL);
      if (m.type === 'skills:context') return isContext(m.value) && host.state ? host.state.update(CONTEXT_KEY, m.value) : undefined;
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

module.exports = { createSkillsSection, viewData, reasonsText, shownFolder, tilde, DOCS_URL };
