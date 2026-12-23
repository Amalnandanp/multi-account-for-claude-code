// Skills checks: which copy wins when two skills share a name, SKILL.md problems Claude Code would trip on, how
// much of the room Claude gives the skill list is used, and which skills run commands or pre-approve tools.
// Works on the scanner's result (src/skills.js) and reads nothing itself. Read only. Run: npm test
'use strict';

/** Claude Code cuts each skill's description and when_to_use at this many characters (skillListingMaxDescChars). */
const MAX_DESC_CHARS = 1536;
/** The share of the context window the skill list may use (skillListingBudgetFraction). */
const BUDGET_FRACTION = 0.01;
/** About four characters to a token; 1% of a 200k context is the 8,000 characters Claude Code falls back to. */
const CHARS_PER_TOKEN = 4;
/** Context window sizes to pick from when Claude Code doesn't say the size (src/context-size.js). */
const CONTEXTS = { '200k': 200000, '400k': 400000, '1m': 1000000 };
/** SKILL.md files longer than this are better split into supporting files. */
const MAX_LINES = 500;
/** Characters an entry in the list takes besides its name and description (dash, colon, spaces, line end). */
const ENTRY_OVERHEAD = 4;
/** Names Claude Code keeps for its own skills, when that skill is available. */
const BUILT_IN_NAMES = new Set(['ship', 'ship-local', 'steward']);
/** Sources whose names the person chose (plugin and claude.ai skills are named elsewhere). */
const OWN_NAMES = new Set(['personal', 'project', 'enterprise']);
/** Sources the safety notes are for: skills written by the person or brought in by a project. */
const SAFETY_SOURCES = new Set(['personal', 'project']);
const LEVEL_ORDER = { error: 0, warn: 1, info: 2 };

/**
 * Why Claude Code refuses a name, or '' when it takes it: control, zero-width, direction, private-use and unassigned
 * characters, `<` and `>`, and blanks other than one plain space between words.
 */
function refusedName(name) {
  const s = String(name == null ? '' : name);
  if (/[<>]/.test(s)) return 'it has < or >';
  if (/[^\S ]/.test(s)) return 'it has a blank other than a plain space';
  if (/[\p{Cc}]/u.test(s)) return 'it has a control character';
  if (/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(s)) return 'it has a character that changes the text direction';
  if (/[\p{Cf}]/u.test(s)) return 'it has an invisible character, such as a zero-width space';
  if (/[\p{Co}\p{Cn}\p{Cs}]/u.test(s)) return 'it has a private-use or unassigned character';
  if (/^ | $|  /.test(s)) return 'it starts or ends with a space, or has two spaces in a row';
  return '';
}

/** Is this name one Claude Code keeps for skills synced from claude.ai? */
const reservedSync = (name) => name === 'anthropic-skills' || String(name).startsWith('anthropic-skills:');

const fmt = (n) => Number(n || 0).toLocaleString('en-US');

/** The characters one skill adds to the list, and whether its description is cut. */
function listingEntry(s, maxDesc) {
  if (s.hiddenBy || !(s.invokedBy === 'both' || s.invokedBy === 'claude')) return null;
  const fullDesc = s.descriptionChars || (s.parseError ? 0 : (s.body && s.body.firstLineChars) || 0);
  const desc = s.state === 'name-only' ? 0 : Math.min(fullDesc, maxDesc);
  return { chars: s.name.length + desc + ENTRY_OVERHEAD, desc, cut: s.state !== 'name-only' && fullDesc > maxDesc };
}

/**
 * The problems one skill has, most serious first: { id, level: 'error' | 'warn' | 'info', label, text }.
 * `error` means Claude Code doesn't load it or loses its header; `warn` means Claude sees less of it than written;
 * `info` is advice.
 */
function problemsOf(s, { maxDesc = MAX_DESC_CHARS, takenBy = null } = {}) {
  const out = [];
  const add = (id, level, label, text) => out.push({ id, level, label, text });
  const f = s.fields || {};
  const own = OWN_NAMES.has(s.source);
  const file = s.kind === 'command' ? 'file' : 'SKILL.md';

  if (own) {
    const folder = s.kind === 'command' ? s.name : s.folderName || s.name;
    const why = refusedName(folder);
    if (why) add('name-refused', 'error', "Name won't load", `Claude Code doesn't load this ${s.kind === 'command' ? 'command' : 'skill'} because ${why}. Rename the ${s.kind === 'command' ? 'file' : 'folder'}.`);
    if (s.kind === 'skill' && String(folder).toLowerCase() === 'synced') add('name-reserved', 'error', 'Reserved name', 'Claude Code keeps the name synced for skills from claude.ai and skips this folder. Rename it.');
    if (reservedSync(s.name) || reservedSync(folder)) add('name-reserved', 'error', 'Reserved name', 'Claude Code keeps anthropic-skills for skills synced from claude.ai and doesn\u2019t load this one. Rename it.');
    if (BUILT_IN_NAMES.has(s.name)) add('name-built-in', 'info', 'Name used by Claude Code', `Where Claude Code has its own /${s.name === 'steward' ? 'steward' : 'ship'}, it runs that one instead of this ${s.kind === 'command' ? 'command' : 'skill'}.`);
    if (s.kind === 'skill' && f.name && f.name !== s.name) {
      const bad = refusedName(f.name);
      if (bad) add('header-name-refused', 'warn', 'Name in the header is refused', `The name: line is ignored because ${bad}, so the / menu shows /${s.name}.`);
      else if (takenBy) add('header-name-taken', 'info', 'Name in the header is taken', `Another skill already uses /${f.name}, so type /${s.name} for this one.`);
    }
  }
  if (s.parseError) add('header', 'error', "Header can't be read", `${s.parseError}. Claude Code still loads it, but without its description or other settings, so Claude can\u2019t tell when to use it.`);
  else {
    if (s.kind === 'skill' && !s.description) add('no-description', 'warn', 'No description', 'Claude decides when to use it from the first line of its instructions. A description tells Claude when it fits.');
    for (const w of s.parseWarnings || []) add('header-warning', 'info', 'Header needs quotes', `${w}. Claude Code reads it only on a second try.`);
  }
  if ((s.descriptionChars || 0) > maxDesc) add('long-description', 'warn', 'Description cut short', `Its description${s.whenToUse ? ' and when_to_use' : ''} come to ${fmt(s.descriptionChars)} characters. Claude sees only the first ${fmt(maxDesc)}, so put the main use first.`);
  if (s.body && s.body.lines > MAX_LINES) add('long-file', 'info', 'Long file', `${file} has ${fmt(s.body.lines)} lines. Claude Code suggests under ${MAX_LINES}, with longer reference material in separate files.`);
  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/**
 * What a skill can do on its own when it runs (personal and project skills only): `shell` (runs `!` commands before
 * Claude reads it), `tools` (tools it may use without asking), `hooks` (hooks in its header).
 */
function safetyOf(s, { shellOff = false } = {}) {
  if (!SAFETY_SOURCES.has(s.source)) return [];
  const f = s.fields || {};
  const out = [];
  const n = (s.body && s.body.shellCommands) || 0;
  if (n) {
    out.push({
      id: 'shell',
      label: 'Runs shell commands',
      text: shellOff
        ? `It has ${n === 1 ? 'a shell command' : `${n} shell commands`} to run when it loads, but your settings turn these off (disableSkillShellExecution).`
        : `It runs ${n === 1 ? 'a shell command' : `${n} shell commands`} on your computer when it loads, before Claude reads it. Check ${s.kind === 'command' ? 'the file' : 'SKILL.md'} before you use it in a new project.`,
      off: !!shellOff,
    });
  }
  const tools = f.allowedTools || [];
  if (tools.length) out.push({ id: 'tools', label: 'Skips permission prompts', text: `While it runs, Claude can use ${tools.length === 1 ? 'this tool' : `these ${tools.length} tools`} without asking: ${tools.join(', ')}.` });
  if (f.hasHooks) out.push({ id: 'hooks', label: 'Has hooks', text: 'Its header adds hooks: commands that run on Claude Code events, such as before a tool runs, until the session ends.' });
  return out;
}

/** Same-name groups: { name, winner: key, hidden: [key] }, the copy Claude Code uses first. */
function clashesOf(skills) {
  const byKey = new Map(skills.map((s) => [s.key, s]));
  const groups = new Map();
  for (const s of skills) {
    if (!s.hiddenBy || !byKey.has(s.hiddenBy)) continue;
    if (!groups.has(s.hiddenBy)) groups.set(s.hiddenBy, []);
    groups.get(s.hiddenBy).push(s.key);
  }
  return [...groups].map(([winner, hidden]) => ({ name: byKey.get(winner).name, winner, hidden })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The characters Claude Code gives the skill list in a context window of `tokens` ({ fraction, fixed } as in listingBudget). */
const roomFor = (tokens, { fraction, fixed }) => fixed || Math.round(tokens * CHARS_PER_TOKEN * fraction);

/**
 * How much of the room Claude gives the skill list the skills take, for each context size.
 * { used, entries, cut, maxDesc, fraction, fixed, budgets: { '200k': n, '400k': n, '1m': n }, top: [{ key, chars }],
 *   bySource: { personal: chars, project: chars, ... } }
 * `fixed` is a character budget set with SLASH_COMMAND_TOOL_CHAR_BUDGET, which wins over the fraction.
 */
function listingBudget(skills, settings = {}) {
  const maxDesc = settings.listingMaxDescChars > 0 ? settings.listingMaxDescChars : MAX_DESC_CHARS;
  const fraction = settings.listingBudgetFraction > 0 && settings.listingBudgetFraction <= 1 ? settings.listingBudgetFraction : BUDGET_FRACTION;
  const fixed = settings.listingCharBudget > 0 ? settings.listingCharBudget : 0;
  let used = 0;
  let cut = 0;
  const per = [];
  const bySource = {};
  for (const s of skills) {
    const e = listingEntry(s, maxDesc);
    if (!e) continue;
    used += e.chars;
    if (e.cut) cut++;
    per.push({ key: s.key, chars: e.chars });
    bySource[s.source] = (bySource[s.source] || 0) + e.chars;
  }
  const budgets = {};
  for (const [id, tokens] of Object.entries(CONTEXTS)) budgets[id] = roomFor(tokens, { fraction, fixed });
  per.sort((a, b) => b.chars - a.chars);
  return { used, entries: per.length, cut, maxDesc, fraction, fixed, budgets, top: per.slice(0, 5), bySource };
}

/**
 * Every check for one scan result: per-skill problems and safety notes (by key), same-name groups and the budget.
 * { byKey: Map(key -> { problems, safety }), clashes, budget, shellOff }
 */
function checkAll(result) {
  const settings = result.settings || {};
  const budget = listingBudget(result.skills, settings);
  const shellOff = !!settings.disableSkillShellExecution;
  const names = new Map();
  for (const s of result.skills) if (!s.hiddenBy) names.set(s.name, s.key);
  const byKey = new Map();
  for (const s of result.skills) {
    const f = s.fields || {};
    const other = f.name && names.get(f.name);
    byKey.set(s.key, {
      problems: problemsOf(s, { maxDesc: budget.maxDesc, takenBy: other && other !== s.key ? other : null }),
      safety: safetyOf(s, { shellOff }),
    });
  }
  return { byKey, clashes: clashesOf(result.skills), budget, shellOff };
}

module.exports = {
  reservedSync,
  MAX_DESC_CHARS,
  MAX_LINES,
  CONTEXTS,
  refusedName,
  problemsOf,
  safetyOf,
  clashesOf,
  roomFor,
  listingBudget,
  checkAll,
};
