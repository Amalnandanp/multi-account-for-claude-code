// What tells Claude how to work, read from an account's folder and from the open project: instruction files (CLAUDE.md,
// CLAUDE.local.md, AGENTS.md and the rules folder), hooks and agents. Read only. Each entry has the `file` it comes from,
// which stays in the extension; the page gets names and texts. Run: npm test
'use strict';
const fsp = require('fs').promises;
const path = require('path');
const { parseFrontmatter } = require('./skills');
const { projectName } = require('./project-name');

/** Claude Code follows longer files less well (its docs), and warns at start-up over this many characters. */
const LONG = { lines: 200, chars: 40000 };
const LIMITS = { bytes: 4 * 1024 * 1024, depth: 6, files: 300, parents: 40 };

const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
async function readFile(file) {
  try {
    const st = await fsp.stat(file);
    if (!st.isFile() || st.size > LIMITS.bytes) return null;
    return (await fsp.readFile(file, 'utf8')).replace(/^\ufeff/, '');
  } catch {
    return null;
  }
}
/** The .md files in a folder and its subfolders, each real folder once. */
async function mdFiles(dir) {
  const out = [];
  const seen = new Set();
  async function walk(d, depth) {
    let list;
    try {
      const real = await fsp.realpath(d);
      if (seen.has(real)) return;
      seen.add(real);
      list = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list.sort((a, b) => byName(a.name, b.name))) {
      if (out.length >= LIMITS.files) return;
      const f = path.join(d, e.name);
      const st = e.isSymbolicLink() ? await fsp.stat(f).catch(() => null) : e;
      if (!st) continue;
      if (st.isDirectory()) {
        if (depth < LIMITS.depth) await walk(f, depth + 1);
      } else if (/\.md$/i.test(e.name)) out.push(f);
    }
  }
  await walk(dir, 0);
  return out;
}

const lineCount = (text) => (text === '' ? 0 : text.replace(/\r?\n$/, '').split('\n').length);
/** The files a text takes in with @path (not in code), as Claude Code reads them: next to the file, or from the home folder. */
async function imported(file, text, home) {
  const plain = text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '').replace(/`[^`\n]*`/g, '');
  const names = new Set([...plain.matchAll(/(?:^|\s)@((?:\\ |[^\s\\])+)/g)].map((m) => m[1].replace(/\\ /g, ' ')));
  const out = [];
  for (const n of [...names].slice(0, 50)) {
    const f = n.startsWith('~/') ? path.join(home, n.slice(2)) : path.resolve(path.dirname(file), n);
    const st = await fsp.stat(f).catch(() => null);
    if (st && st.isFile()) out.push(f);
  }
  return out;
}
async function entry(file, kind, home, more) {
  const text = await readFile(file);
  if (text === null) return null;
  const lines = lineCount(text);
  const imports = await imported(file, text, home);
  return { file, name: path.basename(file), kind, lines, long: lines > LONG.lines ? 'lines' : text.length > LONG.chars ? 'chars' : '', imports: imports.length, uses: imports, ...more };
}
async function ruleFiles(dir, home, more) {
  const out = [];
  for (const file of await mdFiles(dir)) {
    const e = await entry(file, 'extra', home, more);
    if (e) out.push({ ...e, name: path.relative(dir, file).split(path.sep).join('/'), paths: parseFrontmatter((await readFile(file)) || '').fields.paths || [] });
  }
  return out;
}

/** The instruction files of an account: its CLAUDE.md, its rules folder, and the organization's. */
async function accountInstructions(folder, { home, managed }) {
  const main = await entry(path.join(folder, 'CLAUDE.md'), 'main', home);
  const org = managed ? await entry(path.join(managed, 'CLAUDE.md'), 'main', home, { org: true }) : null;
  return [org, main, ...(await ruleFiles(path.join(folder, 'rules'), home))].filter(Boolean).map(({ uses, ...e }) => e);
}

/** The real files a text file leads to through @path, itself included; Claude Code follows four steps. */
async function reached(files, home) {
  const seen = new Set();
  let now = files;
  for (let step = 0; step <= 4 && now.length; step++) {
    const next = [];
    for (const f of now) {
      const real = await fsp.realpath(f).catch(() => '');
      if (!real || seen.has(real)) continue;
      seen.add(real);
      if (step < 4) next.push(...(await imported(f, (await readFile(f)) || '', home)));
    }
    now = next;
  }
  return seen;
}

/** The open folder and every folder above it, nearest first, without the top of the disk. */
function above(folder) {
  const out = [];
  let d = path.resolve(folder);
  for (let k = 0; k < LIMITS.parents && path.dirname(d) !== d; k++) {
    out.push(d);
    d = path.dirname(d);
  }
  return out;
}

/**
 * The instruction files Claude reads for a project when a chat starts: those in the folder first, then those in the
 * folders above it (`from`: that folder's name). AGENTS.md is read only when there is no CLAUDE.md, or through one.
 */
async function projectInstructions(folder, { home }) {
  const files = [];
  const agents = [];
  for (const [i, dir] of above(folder).entries()) {
    const from = i ? { from: projectName(dir) } : {};
    const add = async (list, rel, kind) => {
      const e = await entry(path.join(dir, ...rel.split('/')), kind, home, { ...from, ...(rel.includes('/') && { name: rel }) });
      if (e) list.push(e);
    };
    await add(files, 'CLAUDE.md', 'main');
    // The home folder's .claude belongs to the default account.
    if (dir !== path.resolve(home)) await add(files, '.claude/CLAUDE.md', 'main');
    await add(files, 'CLAUDE.local.md', 'local');
    await add(agents, 'AGENTS.md', 'agents');
    if (dir !== path.resolve(home)) await add(agents, '.claude/AGENTS.md', 'agents');
    if (dir !== path.resolve(home)) files.push(...(await ruleFiles(path.join(dir, '.claude', 'rules'), home, from)));
  }
  const own = files.some((f) => f.kind !== 'extra');
  const through = await reached(files.map((f) => f.file), home);
  for (const a of agents) a.read = through.has(await fsp.realpath(a.file).catch(() => a.file)) ? 'through' : own ? 'no' : 'yes';
  const near = (l) => l.filter((f) => !f.from);
  const far = (l) => l.filter((f) => f.from);
  return [...near(files), ...near(agents), ...far(files), ...far(agents)].map(({ uses, ...e }) => e);
}

// ---------- hooks ----------
/** When a hook runs, in plain words; an event this doesn't know shows by its own name. */
const EVENTS = {
  SessionStart: 'When a chat starts',
  SessionEnd: 'When a chat ends',
  Setup: 'When Claude Code is set up',
  UserPromptSubmit: 'When you send a message',
  UserPromptExpansion: 'When you run a /command',
  PreToolUse: 'Before Claude uses a tool',
  PreSkillShellCommand: 'Before a skill runs a command',
  PostToolBatch: 'After Claude used several tools at once',
  Elicitation: 'When a connector asks you something',
  ElicitationResult: 'After you answer a connector',
  TeammateIdle: 'When a teammate has nothing to do',
  PermissionRequest: 'When Claude asks for permission',
  PermissionDenied: 'When auto mode says no',
  PostToolUse: 'After Claude used a tool',
  PostToolUseFailure: 'After a tool failed',
  Notification: 'When Claude Code notifies you',
  SubagentStart: 'When an agent starts',
  SubagentStop: 'When an agent finishes',
  TaskCreated: 'When a task is added',
  TaskCompleted: 'When a task is done',
  Stop: 'When Claude finishes',
  StopFailure: 'When Claude stops on an error',
  InstructionsLoaded: 'When an instruction file is read',
  ConfigChange: 'When a settings file changes',
  CwdChanged: 'When the folder changes',
  FileChanged: 'When a watched file changes',
  WorktreeCreate: 'When a worktree is made',
  WorktreeRemove: 'When a worktree is removed',
  PreCompact: 'Before a long chat is shortened',
  PostCompact: 'After a long chat was shortened',
  PreModelSwitch: 'Before the model changes',
  PostModelSwitch: 'After the model changed',
};
/** Events whose hooks can stop what is about to happen. */
const CAN_STOP = new Set(['PreToolUse', 'PermissionRequest', 'PreSkillShellCommand', 'PostToolBatch', 'UserPromptSubmit', 'UserPromptExpansion', 'PreCompact', 'ConfigChange', 'TaskCreated', 'TaskCompleted', 'PreModelSwitch', 'Elicitation', 'ElicitationResult', 'WorktreeCreate', 'WorktreeRemove']);
const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const line = (x, max = 200) => {
  const t = typeof x === 'string' ? x.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
/** What one hook does. An address shows only its website, since the rest can hold a key. */
function hookRuns(h) {
  if (h.type === 'http') {
    try {
      return `Sends it to ${new URL(h.url).host}`;
    } catch {
      return 'Sends it to a website';
    }
  }
  if (h.type === 'prompt') return `Asks a model: ${line(h.prompt)}`;
  if (h.type === 'agent') return `Asks an agent: ${line(h.prompt)}`;
  if (h.type === 'mcp_tool') return `Uses ${line(h.tool, 60) || 'a tool'}${h.server ? ` from ${line(h.server, 60)}` : ''}`;
  const args = Array.isArray(h.args) ? h.args.filter((a) => typeof a === 'string') : [];
  return `Runs: ${line([h.command, ...args].filter(Boolean).join(' ').replace(/["']?\$\{?CLAUDE_PROJECT_DIR\}?["']?\//g, ''))}`;
}
/** What a command does in plain words, for the common ones: the first that fits. */
const DOES = [
  [/\b(display notification|terminal-notifier|notify-send|BurntToast)\b/i, 'Shows a notification'],
  [/(^|[\s/;&|])(afplay|paplay|aplay)\s/, 'Plays a sound'],
  [/(^|[;&|]\s*)say\s/, 'Says something aloud'],
  [/\b(prettier|biome|black|ruff|gofmt|goimports|rustfmt|shfmt|clang-format|pint|eslint|stylelint)\b/, 'Tidies up or checks the code'],
  [/\b(npm (run )?test|pytest|jest|vitest|go test|cargo test|phpunit)\b/, 'Runs the tests'],
];
function hookDoes(h) {
  if (h.type && h.type !== 'command') return '';
  const all = [h.command, ...(Array.isArray(h.args) ? h.args : [])].filter((x) => typeof x === 'string').join(' ');
  const known = DOES.find(([re]) => re.test(all));
  if (known) return known[1];
  const script = /([^\s"'\\/]+\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|rb|ps1))(?=["'\s]|$)/.exec(all);
  return script ? `Runs the script ${line(script[1], 60)}` : 'Runs a command';
}
/** Which tools a hook is for, in plain words, or '' when the text doesn't say it clearly. */
const TOOLS = { Bash: 'runs a command', PowerShell: 'runs a command', Edit: 'changes a file', Write: 'changes a file', MultiEdit: 'changes a file', NotebookEdit: 'changes a file', Read: 'reads a file', Grep: 'searches files', Glob: 'searches files', WebFetch: 'opens a website', WebSearch: 'searches the web', Agent: 'starts an agent', Task: 'starts an agent' };
function hookFor(only) {
  const words = String(only || '').split('|').map((t) => (Object.prototype.hasOwnProperty.call(TOOLS, t) ? TOOLS[t] : ''));
  if (!only || words.includes('')) return '';
  const list = [...new Set(words)];
  return `Only when Claude ${list.length > 1 ? `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}` : list[0]}.`;
}
/** One hook with its group, as { event, group, hook }, or null when something else is in its place. */
function takeHook(settings, at) {
  if (!withoutHook(settings, at)) return null;
  const { hooks, ...group } = settings.hooks[at.event][at.group];
  return { event: at.event, group, hook: hooks[at.index] };
}
/** The settings with a hook from takeHook() in a group of its own, or null when the same one is there. */
function withHook(settings, { event, group, hook }) {
  const all = settings.hooks === undefined ? {} : settings.hooks;
  const now = isObject(all) && (Object.prototype.hasOwnProperty.call(all, event) ? all[event] : []);
  if (!Array.isArray(now)) throw new Error('bad-value');
  const text = JSON.stringify(hook);
  if (now.some((g) => isObject(g) && (g.matcher || '') === (group.matcher || '') && Array.isArray(g.hooks) && g.hooks.some((h) => JSON.stringify(h) === text))) return null;
  return { ...settings, hooks: { ...all, [event]: [...now, { ...group, hooks: [hook] }] } };
}
/** The settings without one hook, named by its place as `hooksOf` gives it (`at`), or null when something else is there. */
function withoutHook(settings, { event, group, index, hook }) {
  const g = isObject(settings.hooks) && Array.isArray(settings.hooks[event]) ? settings.hooks[event][group] : null;
  if (!isObject(g) || !Array.isArray(g.hooks) || JSON.stringify([g.matcher, g.hooks[index]]) !== hook) return null;
  const left = g.hooks.filter((_, i) => i !== index);
  const groups = settings.hooks[event].map((x, i) => (i === group ? { ...g, hooks: left } : x)).filter((x, i) => i !== group || left.length);
  const hooks = { ...settings.hooks, [event]: groups };
  if (!groups.length) delete hooks[event];
  const next = { ...settings, hooks };
  if (!Object.keys(hooks).length) delete next.hooks;
  return next;
}
/** The hooks in one settings object, in the order they are written; `at` is its place, for withoutHook(). */
function hooksOf(settings) {
  const out = [];
  const all = isObject(settings) && isObject(settings.hooks) ? settings.hooks : {};
  for (const [event, groups] of Object.entries(all)) {
    for (const [group, g] of (Array.isArray(groups) ? groups : []).entries()) {
      if (!isObject(g)) continue;
      const only = line(g.matcher, 80);
      for (const [index, h] of (Array.isArray(g.hooks) ? g.hooks : []).entries()) if (isObject(h)) out.push({ when: Object.prototype.hasOwnProperty.call(EVENTS, event) ? EVENTS[event] : line(event, 60), only: only === '*' ? '' : only, forWhat: hookFor(only === '*' ? '' : only), does: hookDoes(h), runs: hookRuns(h), canStop: CAN_STOP.has(event), at: { event, group, index, hook: JSON.stringify([g.matcher, h]) } });
    }
  }
  return out;
}

// ---------- agents ----------
const toolList = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map((x) => line(String(x), 60)).filter(Boolean);
/** How an agent works when its file says so; a mode this doesn't know shows by its own name. */
const AGENT_MODE = { default: 'manual', manual: 'manual' };
/** The names of the connectors an agent's header gives it: a list of names or of { name: settings }, or one map. */
const connectorNames = (v) => (Array.isArray(v) ? v.flatMap((x) => (isObject(x) ? Object.keys(x) : [x])) : isObject(v) ? Object.keys(v) : []).map((x) => line(String(x), 60)).filter(Boolean);
/** The agents in a folder. One without a name or a description is `skipped`, as Claude Code does. */
async function agentsIn(dir, more) {
  return (await Promise.all((await mdFiles(dir)).map((file) => agentIn(file, more)))).filter(Boolean);
}
/** One agent's file, or null for a note without a header. `named(name)` makes the name it goes by. */
async function agentIn(file, more, named = (name) => name) {
  const text = await readFile(file);
  if (text === null) return null;
  const { fields, raw, error } = parseFrontmatter(text);
  // A note without a header beside the agents isn't one.
  if (!error && !Object.keys(raw).length) return null;
  const name = named(line(fields.name, 256));
  const skipped = error ? "Claude Code can't read its header, so it isn't used." : !name ? "It has no name, so Claude Code doesn't use it." : !fields.description ? "It has no description, so Claude Code doesn't use it." : '';
  return { file, name: name || path.basename(file), about: line(fields.description, 300), model: line(fields.model, 60), tools: toolList(raw.tools), without: toolList(raw.disallowedTools), mode: AGENT_MODE[line(raw.permissionMode, 40)] || line(raw.permissionMode, 40), connectors: connectorNames(raw.mcpServers), hasHooks: isObject(raw.hooks) && Object.keys(raw.hooks).length > 0, skipped, ...more };
}
/**
 * The agents a plugin brings, named `plugin:name` with the subfolders in between. The plugin's `agents` key replaces its
 * agents folder; a file listed there has no subfolder in its name. Returns { agents, unread: files that can't be read }. A file
 * that leads out of the plugin through a link is left out. Claude Code ignores a mode, hooks and connectors here.
 */
async function pluginAgents({ name, label, installPath }) {
  const text = (await readFile(path.join(installPath, '.claude-plugin', 'plugin.json'))) || (await readFile(path.join(installPath, 'plugin.json'))) || '{}';
  let listed;
  try {
    listed = JSON.parse(text).agents;
  } catch {}
  const inside = (p) => p === path.resolve(installPath) || p.startsWith(path.resolve(installPath) + path.sep);
  const places = (typeof listed === 'string' ? [listed] : Array.isArray(listed) ? listed.filter((x) => typeof x === 'string') : ['agents']).map((x) => path.resolve(installPath, x)).filter(inside);
  const files = (await Promise.all(places.map(async (p) => (/\.md$/i.test(p) ? [[p, []]] : (await mdFiles(p)).map((f) => [f, path.relative(p, path.dirname(f)).split(path.sep).filter(Boolean)]))))).flat();
  const root = await fsp.realpath(installPath).catch(() => null);
  let unread = 0;
  const found = await Promise.all(files.map(async ([file, folders]) => {
    const real = await fsp.realpath(file).catch(() => null);
    if (real && root && !real.startsWith(root + path.sep)) return null;
    if (!real || (await readFile(file)) === null) {
      unread++;
      return null;
    }
    return agentIn(file, { mode: '', hasHooks: false, connectors: [], plugin: line(label || name, 60) }, (own) => [name, ...folders, own || path.basename(file).replace(/\.md$/i, '')].join(':'));
  }));
  return { agents: found.filter((a) => a && !a.skipped), unread };
}
/**
 * The agents that are part of Claude Code itself (code.claude.com/docs/en/sub-agents). They have no file. `when` Claude
 * uses it, `ask`: something to type that leads to it. `fixed`: the model
 * for helpers in Claude settings doesn't change it unless it is for every helper.
 * `onFable`: the model it uses when the chat runs on Fable.
 */
const NO_EDITS = ['Edit', 'Write', 'NotebookEdit'];
const BUILT_IN = [
  { name: 'Explore', onFable: 'Opus', about: "Searches your code and reports what it found. It doesn't edit files.", when: 'When Claude has to find or understand something in your code without changing it. It searches in its own space, so your chat stays short.', ask: 'Use Explore to find where the login is handled.', model: '', tools: [], without: NO_EDITS, fixed: true },
  { name: 'Plan', about: "Looks into your code to prepare a plan, in Plan mode. It doesn't edit files.", when: 'In Plan mode, when Claude needs to know your code before it suggests the steps.', ask: 'Use the Plan agent to plan a dark mode.', model: '', tools: [], without: NO_EDITS, fixed: true },
  { name: 'general-purpose', about: 'Takes bigger jobs with several steps, such as research followed by changes.', when: 'When a job needs both searching and changing, or has several steps that depend on each other.', ask: 'Use the general-purpose agent to find all old date formats and update them.', model: '', tools: [], without: [] },
  { name: 'claude', about: 'Takes a job that fits no other agent.', when: 'When no other agent fits the job. Background sessions also start with it.', model: '', tools: [], without: [] },
  { name: 'claude-code-guide', about: 'Answers questions about Claude Code.', when: 'When you ask how something in Claude Code works.', ask: 'How do hooks work in Claude Code?', model: 'haiku', tools: [], without: [], fixed: true, toolsUnknown: true },
  { name: 'web-fetch', about: 'Reads web pages for Claude. Only some chats use it.', when: 'When Claude reads a web page, in chats that use this agent.', model: 'haiku', tools: [], without: [], fixed: true, toolsUnknown: true },
  { name: 'statusline-setup', about: 'Sets up the status line in the terminal.', when: 'When you type /statusline to choose what the line in the terminal shows.', ask: '/statusline show the model and the folder', model: 'sonnet', tools: [], without: [], fixed: true, toolsUnknown: true },
];
/** Marks the agents another one with the same name replaces: lists go from the one that wins to the one that loses. */
function markSame(lists) {
  const seen = new Set();
  for (const list of lists) {
    for (const a of list) {
      if (a.skipped) continue;
      if (seen.has(a.name)) a.hidden = true;
      seen.add(a.name);
    }
  }
}

module.exports = { LONG, accountInstructions, projectInstructions, hooksOf, withoutHook, takeHook, withHook, agentsIn, pluginAgents, BUILT_IN, markSame, above };
