// Skills scanner: finds the Claude Code skills (and old-style slash commands) one account can use, reads each
// SKILL.md header and works out whether the skill is on, name only, you only or off. Read only: nothing here
// writes a file. Run: npm test
//
// Where skills come from (each account has its own config folder, so its own personal skills):
// - personal:   <config folder>/skills/<name>/SKILL.md (the default account: ~/.claude/skills)
// - project:    .claude/skills/<name>/SKILL.md in each workspace folder and its parents up to the repository root,
//               and nested <subdir>/.claude/skills (invoked as `subdir:name`)
// - command:    .claude/commands/**/*.md, personal and project (`a/b.md` is `/a:b`); a skill of the same name wins
// - plugin:     <installPath>/skills/<name>/SKILL.md of installed, enabled plugins (`plugin:name`), read only
// - plugin:     <config folder>/plugins/synced/<bucket>/<plugin>/skills/<name>/SKILL.md, plugins synced from claude.ai
// - enterprise: <managed folder>/.claude/skills/<name>/SKILL.md, read only
// - claudeai:   <config folder>/skills/synced/<bucket>/<name>/SKILL.md, synced from claude.ai (`anthropic-skills:name`)
// A bucket is `<organization>_<account>`; one config folder can hold several, so only the account's own is read.
// On a name clash enterprise beats personal beats project, and a skill beats a command.
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { pluginIcon } = require('./skill-icons');

/** Folder and file limits, so a huge repository can't stall the extension. */
const LIMITS = {
  /** Skill folders read in one skills folder. */
  skillsPerFolder: 500,
  /** Command files read in one commands folder (counted across its subfolders). */
  commandsPerFolder: 500,
  /** How deep below a workspace folder nested `.claude/skills` folders are looked for. */
  nestedDepth: 5,
  /** Folders looked at while searching for nested `.claude/skills` in one workspace folder. */
  nestedDirs: 3000,
  /** Supporting files counted per skill. */
  filesPerSkill: 200,
  /** Biggest SKILL.md or command file read (bytes). */
  fileBytes: 1024 * 1024,
  /** Parent folders walked up from a workspace folder when looking for the repository root. */
  parents: 30,
};
/** Folders never searched for nested skills. */
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.next', '.cache', 'coverage']);
/** Folder names in a personal skills folder that are not skills. */
const RESERVED_PERSONAL = new Set(['synced', '.trash']);
/** Values of `skillOverrides`, as Claude Code's settings take them. */
const OVERRIDES = new Set(['on', 'name-only', 'user-invocable-only', 'off']);
/** Settings files in the order they are applied (later wins). */
const SCOPES = ['user', 'project', 'local', 'managed'];

const HOME = () => os.homedir();
const expand = (p) => (p && p.startsWith('~') ? path.join(HOME(), p.slice(1)) : p);
/** An account's config folder; an empty `configDir` is the default `~/.claude`. */
const folderOf = (account, home = HOME()) => (account && account.configDir ? path.resolve(expand(account.configDir)) : path.join(home, '.claude'));

/** Where an organization's managed settings live on this platform. */
function managedDir(platform = process.platform) {
  if (platform === 'darwin') return '/Library/Application Support/ClaudeCode';
  if (platform === 'win32') return 'C:\\Program Files\\ClaudeCode';
  return '/etc/claude-code';
}

// ---------- the SKILL.md header ----------

const BOOL_TRUE = new Set(['true', 'yes', 'on', '1']);
const BOOL_FALSE = new Set(['false', 'no', 'off', '0']);
/** yes/no/on/off/1/0/true/false (any case) as a boolean; anything else is undefined. */
function toBool(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (BOOL_TRUE.has(s)) return true;
  if (BOOL_FALSE.has(s)) return false;
  return undefined;
}

/** Splits a file into its `---` header and body. No header: `{ header: null, body: text }`. */
function splitFrontmatter(text) {
  const t = String(text || '').replace(/^\uFEFF/, '');
  const m = /^---[ \t]*\r?\n/.exec(t);
  if (!m) return { header: null, body: t };
  const rest = t.slice(m[0].length);
  const end = /(^|\r?\n)---[ \t]*(\r?\n|$)/.exec(rest);
  if (!end) return { header: null, body: t, unterminated: true };
  const header = rest.slice(0, end.index);
  const body = rest.slice(end.index + end[0].length);
  return { header, body };
}

/** A single YAML scalar: quoted strings, numbers, booleans and null stay as text, booleans are left to `toBool()`. */
function scalar(raw) {
  const s = raw.trim();
  if (s === '' || s === '~' || s === 'null') return null;
  if (s.startsWith('"')) {
    if (!/^"(?:[^"\\]|\\.)*"$/.test(s)) throw new Error('unclosed double quote');
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(s)) throw new Error('unclosed single quote');
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('[')) {
    if (!s.endsWith(']')) throw new Error('unclosed list');
    const inner = s.slice(1, -1).trim();
    return inner ? splitOutside(inner, ',').map((x) => scalar(x)) : [];
  }
  if (s.startsWith('{')) {
    if (!s.endsWith('}')) throw new Error('unclosed map');
    const out = {};
    const inner = s.slice(1, -1).trim();
    if (inner) {
      for (const part of splitOutside(inner, ',')) {
        const i = part.indexOf(':');
        if (i < 1) throw new Error('bad map entry');
        out[part.slice(0, i).trim()] = scalar(part.slice(i + 1));
      }
    }
    return out;
  }
  // A plain value ends at " #" (a comment).
  const c = s.search(/\s#/);
  const v = c >= 0 ? s.slice(0, c).trim() : s;
  // Strict YAML refuses ": " inside a plain value; Claude Code reads it only after quoting it on a second try.
  if (warnings && (/:\s/.test(v) || v.endsWith(':'))) warnings.add('A value with ": " in it should be in quotes');
  return v;
}
/** Notes collected while one header is read (see `parseFrontmatter()`). */
let warnings = null;

/** Splits on `sep` outside brackets, parentheses and quotes. */
function splitOutside(s, sep) {
  const out = [];
  let depth = 0, quote = '', cur = '';
  for (const ch of s) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === sep && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const indentOf = (line) => line.length - line.trimStart().length;

/**
 * A small YAML reader for SKILL.md headers (no dependency): `key: value`, quoted strings, `|` and `>` blocks,
 * `- item` lists, `[a, b]` lists and nested maps (kept as plain objects). Throws on anything it can't read,
 * which `parseFrontmatter()` reports as a parse error.
 */
function parseYaml(text) {
  const lines = text.split(/\r?\n/);
  let i = 0;

  function block(indent) {
    // Decide between a list and a map from the first real line.
    while (i < lines.length && (!lines[i].trim() || lines[i].trim().startsWith('#'))) i++;
    if (i >= lines.length) return null;
    const first = lines[i];
    if (indentOf(first) < indent) return null;
    return first.trimStart().startsWith('- ') || first.trim() === '-' ? list(indentOf(first)) : map(indentOf(first));
  }

  function blockScalar(indicator, parentIndent) {
    const fold = indicator[0] === '>';
    const chomp = indicator.includes('-') ? 'strip' : indicator.includes('+') ? 'keep' : 'clip';
    const body = [];
    let ind = -1;
    while (i < lines.length) {
      const l = lines[i];
      if (l.trim() === '') {
        body.push('');
        i++;
        continue;
      }
      const n = indentOf(l);
      if (n <= parentIndent) break;
      if (ind < 0) ind = n;
      if (n < ind) break;
      body.push(l.slice(ind));
      i++;
    }
    let trailing = 0;
    while (body.length && body[body.length - 1] === '') {
      body.pop();
      trailing++;
    }
    let out;
    if (fold) {
      out = '';
      body.forEach((l, k) => {
        if (k === 0) out = l;
        else if (l === '' || body[k - 1] === '' || /^\s/.test(l)) out += '\n' + l;
        else out += ' ' + l;
      });
      out = out.replace(/\n(?=\n)/g, '');
    } else out = body.join('\n');
    if (chomp === 'clip' && out) out += '\n';
    if (chomp === 'keep') out += '\n'.repeat(trailing + (out ? 1 : 0));
    return out;
  }

  function value(rest, indent) {
    const r = rest.trim();
    if (/^[|>][+-]?\d*$/.test(r)) return blockScalar(r, indent);
    if (r === '' || r.startsWith('#')) {
      const save = i;
      const child = block(indent + 1);
      if (child === null) i = save;
      return child;
    }
    return scalar(r);
  }

  function map(indent) {
    const out = {};
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim() || l.trim().startsWith('#')) {
        i++;
        continue;
      }
      const n = indentOf(l);
      if (n < indent) break;
      if (n > indent) throw new Error(`unexpected indent on line ${i + 1}`);
      if (/^\t/.test(l)) throw new Error(`tab indent on line ${i + 1}`);
      const m = /^\s*("[^"]*"|'[^']*'|[^:#][^:]*?)\s*:(\s+|$)(.*)$/.exec(l);
      if (!m) throw new Error(`can't read line ${i + 1}`);
      const key = m[1].replace(/^["']|["']$/g, '');
      i++;
      out[key] = value(m[3], indent);
    }
    return out;
  }

  function list(indent) {
    const out = [];
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim() || l.trim().startsWith('#')) {
        i++;
        continue;
      }
      const n = indentOf(l);
      if (n < indent) break;
      const t = l.trimStart();
      if (n > indent || !(t.startsWith('- ') || t === '-')) throw new Error(`can't read list on line ${i + 1}`);
      const rest = t === '-' ? '' : t.slice(2);
      // "- key: value" starts a map inside the list.
      if (/^[^"'[{][^:]*:(\s|$)/.test(rest)) {
        lines[i] = ' '.repeat(n + 2) + rest;
        out.push(map(n + 2));
      } else {
        i++;
        out.push(value(rest, n));
      }
    }
    return out;
  }

  const result = block(0);
  while (i < lines.length && (!lines[i].trim() || lines[i].trim().startsWith('#'))) i++;
  if (i < lines.length) throw new Error(`can't read line ${i + 1}`);
  if (result !== null && (typeof result !== 'object' || Array.isArray(result))) throw new Error('the header is not a list of fields');
  return result || {};
}

/** allowed-tools / disallowed-tools as a list: a YAML list, or a string split on commas and spaces outside parentheses. */
function toolList(v) {
  if (v == null) return [];
  if (Array.isArray(v)) return v.filter((x) => x != null).map((x) => String(x).trim()).filter(Boolean);
  return splitOutside(String(v).replace(/,/g, ' , '), ' ').filter((x) => x && x !== ',');
}
const text = (v) => (v == null ? undefined : typeof v === 'string' ? v.trim() : typeof v === 'object' ? undefined : String(v));
const strList = (v) => (v == null ? [] : Array.isArray(v) ? v.map((x) => String(x)) : String(v).split(',').map((x) => x.trim()).filter(Boolean));

/**
 * Reads a SKILL.md (or command file) header into the fields the dashboard uses. A header that doesn't parse gives
 * `{ fields: {}, error }`: Claude Code still loads such a skill, just with no description.
 */
function parseFrontmatter(fileText) {
  const { header, body, unterminated } = splitFrontmatter(fileText);
  const res = { fields: {}, raw: {}, error: null, warnings: [], body };
  if (unterminated) {
    res.error = 'The header has no closing ---';
    return res;
  }
  res.warnings = [];
  if (header === null) return res;
  if (header.length > 64 * 1024) {
    res.error = 'The header is over 64 KB';
    return res;
  }
  let raw;
  warnings = new Set();
  try {
    raw = parseYaml(header);
  } catch (e) {
    res.error = `The header could not be read: ${e.message}`;
    return res;
  } finally {
    res.warnings = [...(warnings || [])];
    warnings = null;
  }
  res.raw = raw;
  const f = {};
  const set = (k, v) => {
    if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length)) f[k] = v;
  };
  set('name', text(raw.name));
  set('description', text(raw.description));
  set('whenToUse', text(raw.when_to_use));
  // `argument-hint: [env]` is a YAML list; show it as it was typed.
  set('argumentHint', Array.isArray(raw['argument-hint']) ? `[${raw['argument-hint'].join(', ')}]` : text(raw['argument-hint']));
  set('arguments', raw.arguments == null ? undefined : Array.isArray(raw.arguments) ? strList(raw.arguments) : text(raw.arguments));
  set('disableModelInvocation', toBool(raw['disable-model-invocation']));
  set('userInvocable', toBool(raw['user-invocable']));
  set('allowedTools', toolList(raw['allowed-tools']));
  set('disallowedTools', toolList(raw['disallowed-tools']));
  set('model', text(raw.model));
  set('effort', text(raw.effort));
  set('context', text(raw.context));
  set('agent', text(raw.agent));
  set('background', toBool(raw.background));
  set('paths', strList(raw.paths));
  set('shell', text(raw.shell));
  set('license', text(raw.license));
  set('compatibility', text(raw.compatibility));
  if (raw.hooks != null && raw.hooks !== '') f.hasHooks = true;
  if (raw.metadata && typeof raw.metadata === 'object' && !Array.isArray(raw.metadata)) f.metadata = raw.metadata;
  res.fields = f;
  return res;
}

/**
 * Lines, characters and shell commands in a skill's body. A command is `!` and a backtick command at the start of a
 * line or after a blank (Claude Code ignores it anywhere else), or a fenced block opened with three backticks and `!`.
 * `firstLineChars` is the length of the first non-empty line, which Claude Code uses when there is no description.
 */
function bodyStats(body) {
  const b = String(body || '');
  const trimmed = b.replace(/\s+$/, '');
  const first = (b.split(/\r?\n/).find((l) => l.trim()) || '').trim();
  return {
    lines: trimmed ? trimmed.split(/\r?\n/).length : 0,
    chars: b.length,
    shellCommands: (b.match(/(^|\s)!`[^`\n]+`/gm) || []).length + (b.match(/^[ \t]*```!\s*$/gm) || []).length,
    firstLineChars: first.length,
  };
}

// ---------- settings: skillOverrides, deny rules, enabled plugins ----------

async function readJson(file) {
  try {
    const t = await fsp.readFile(file, 'utf8');
    const v = JSON.parse(t);
    return v && typeof v === 'object' && !Array.isArray(v) ? { value: v } : { value: null, error: 'not an object' };
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return { value: null };
    return { value: null, error: e.message };
  }
}

/** The settings files that apply to an account in a project, in the order Claude Code applies them. */
function settingsFiles(configDir, projectRoots, managed) {
  const files = [{ scope: 'user', file: path.join(configDir, 'settings.json') }];
  for (const root of projectRoots) {
    files.push({ scope: 'project', file: path.join(root, '.claude', 'settings.json'), root });
    files.push({ scope: 'local', file: path.join(root, '.claude', 'settings.local.json'), root });
  }
  if (managed) files.push({ scope: 'managed', file: path.join(managed, 'managed-settings.json') });
  return files;
}

/**
 * Merges the parts of the settings files that decide skill state. Later files win for `skillOverrides` entries,
 * `disableBundledSkills` and `syncClaudeAiSkills`; deny rules and enabled plugins are collected from all of them.
 */
async function readSettings(files) {
  const out = { overrides: {}, overrideFrom: {}, deny: [], enabledPlugins: {}, pluginFrom: {}, disableBundledSkills: false, syncClaudeAiSkills: true, disableSkillShellExecution: false, listingBudgetFraction: undefined, listingMaxDescChars: undefined, listingCharBudget: undefined, errors: [] };
  for (const { scope, file } of files) {
    const { value, error } = await readJson(file);
    if (error) out.errors.push({ file, error });
    if (!value) continue;
    const ov = value.skillOverrides;
    if (ov && typeof ov === 'object' && !Array.isArray(ov)) {
      for (const [name, v] of Object.entries(ov)) {
        if (typeof v === 'string' && OVERRIDES.has(v)) {
          out.overrides[name] = v;
          out.overrideFrom[name] = { scope, file };
        }
      }
    }
    const deny = value.permissions && Array.isArray(value.permissions.deny) ? value.permissions.deny : [];
    for (const rule of deny) if (typeof rule === 'string' && /^Skill(\(|$)/.test(rule.trim())) out.deny.push({ rule: rule.trim(), scope });
    if (value.enabledPlugins && typeof value.enabledPlugins === 'object') {
      for (const [id, on] of Object.entries(value.enabledPlugins)) {
        out.enabledPlugins[id] = on === true;
        out.pluginFrom[id] = scope;
      }
    }
    if (typeof value.disableBundledSkills === 'boolean') out.disableBundledSkills = value.disableBundledSkills;
    if (typeof value.syncClaudeAiSkills === 'boolean') out.syncClaudeAiSkills = value.syncClaudeAiSkills;
    if (typeof value.disableSkillShellExecution === 'boolean') out.disableSkillShellExecution = value.disableSkillShellExecution;
    if (typeof value.skillListingBudgetFraction === 'number') out.listingBudgetFraction = value.skillListingBudgetFraction;
    if (Number.isInteger(value.skillListingMaxDescChars) && value.skillListingMaxDescChars > 0) out.listingMaxDescChars = value.skillListingMaxDescChars;
    // SLASH_COMMAND_TOOL_CHAR_BUDGET in a settings file's env: a fixed character budget for the skill list.
    const budget = value.env && typeof value.env === 'object' ? Number.parseInt(value.env.SLASH_COMMAND_TOOL_CHAR_BUDGET, 10) : NaN;
    if (budget > 0) out.listingCharBudget = budget;
  }
  return out;
}

/** Whether a `Skill`, `Skill(name)`, `Skill(name *)` or `Skill(name:*)` deny rule covers this skill name. */
function denyMatches(rule, name) {
  const m = /^Skill(?:\((.*)\))?$/.exec(rule.trim());
  if (!m) return false;
  if (m[1] === undefined || m[1].trim() === '' || m[1].trim() === '*') return true;
  const p = m[1].trim().replace(/(:\*| \*)$/, '');
  return p === name;
}

/**
 * The state a skill is in and who can start it.
 * - `state`: 'on' | 'name-only' (Claude sees only its name) | 'user-only' (only you can start it) | 'off'
 * - `invokedBy`: 'both' | 'you' | 'claude' | 'none'
 * - `reasons`: why, in order ('override', 'deny', 'disable-model-invocation', 'user-invocable', 'claudeai-sync-off')
 */
function effectiveState(skill, settings) {
  const reasons = [];
  let state = 'on';
  const ov = skill.overridable ? settings.overrides[skill.name] : undefined;
  if (ov) {
    state = ov === 'user-invocable-only' ? 'user-only' : ov;
    reasons.push('override');
  }
  if (skill.source === 'claudeai' && settings.syncClaudeAiSkills === false) {
    state = 'off';
    reasons.push('claudeai-sync-off');
  }
  const f = skill.fields || {};
  let you = f.userInvocable !== false;
  let claude = f.disableModelInvocation !== true;
  if (f.disableModelInvocation === true) reasons.push('disable-model-invocation');
  if (f.userInvocable === false) reasons.push('user-invocable');
  if (settings.deny.some((d) => denyMatches(d.rule, skill.name))) {
    claude = false;
    reasons.push('deny');
  }
  if (state === 'off') you = claude = false;
  if (state === 'user-only') claude = false;
  // A skill Claude can't start and you can't type is off in practice; one only you can start reads as You only.
  if (state !== 'off' && !you && !claude) state = 'off';
  else if (state === 'on' && !claude) state = 'user-only';
  const invokedBy = you && claude ? 'both' : you ? 'you' : claude ? 'claude' : 'none';
  return { state, invokedBy, override: ov || null, overrideFrom: ov ? settings.overrideFrom[skill.name] : null, reasons };
}

// ---------- finding skills on disk ----------

async function isDir(p) {
  try {
    return (await fsp.stat(p)).isDirectory();
  } catch {
    return false;
  }
}
async function realOrNull(p) {
  try {
    return await fsp.realpath(p);
  } catch {
    return null;
  }
}
/** A folder's entries. With `errors`, a folder that is there but can't be read is noted, so it isn't taken for an empty one. */
async function readDir(p, errors) {
  try {
    return await fsp.readdir(p, { withFileTypes: true });
  } catch (e) {
    if (errors && e.code !== 'ENOENT' && e.code !== 'ENOTDIR') errors.push({ file: p, error: e.message, folder: true });
    return [];
  }
}

/** Reads a file up to the size limit; `null` if missing or too big. */
async function readSmall(file, errors) {
  try {
    const st = await fsp.stat(file);
    if (!st.isFile()) return null;
    if (st.size > LIMITS.fileBytes) {
      errors.push({ file, error: 'too big to read' });
      return null;
    }
    return { text: await fsp.readFile(file, 'utf8'), mtimeMs: st.mtimeMs, size: st.size };
  } catch (e) {
    if (e.code !== 'ENOENT') errors.push({ file, error: e.message });
    return null;
  }
}

/** Counts the files in a skill folder other than SKILL.md (symlinked folders aren't followed). */
async function countFiles(dir) {
  let n = 0;
  const stack = [dir];
  while (stack.length && n < LIMITS.filesPerSkill) {
    const d = stack.pop();
    for (const e of await readDir(d)) {
      if (e.isDirectory()) stack.push(path.join(d, e.name));
      else if (e.isFile() && !(d === dir && e.name === 'SKILL.md')) n++;
      if (n >= LIMITS.filesPerSkill) break;
    }
  }
  return n;
}

/** One skill record from its folder (see the README of `scan()` for the fields). */
async function readSkill(dir, base, ctx) {
  const file = path.join(dir, 'SKILL.md');
  const got = await readSmall(file, ctx.errors);
  if (!got) return null;
  const fm = parseFrontmatter(got.text);
  const f = fm.fields;
  const description = f.description || '';
  return {
    ...base,
    kind: 'skill',
    dir,
    path: file,
    realDir: ctx.real,
    symlink: ctx.symlink || false,
    displayName: f.name || base.folderName,
    description,
    whenToUse: f.whenToUse || '',
    descriptionChars: description.length + (f.whenToUse ? f.whenToUse.length : 0),
    fields: f,
    parseError: fm.error,
    parseWarnings: fm.warnings,
    body: bodyStats(fm.body),
    files: await countFiles(dir),
    mtimeMs: got.mtimeMs,
  };
}

/**
 * Reads every `<name>/SKILL.md` in a skills folder. A symlinked skill folder is followed once; two entries that
 * point at the same folder are read once. `name(folder)` gives the invocation name.
 */
async function scanSkillsFolder(root, base, name, ctx, skip = new Set()) {
  const out = [];
  const entries = (await readDir(root, ctx.errors)).filter((e) => !skip.has(e.name) && !e.name.startsWith('.'));
  entries.sort((a, b) => a.name.localeCompare(b.name));
  if (entries.length > LIMITS.skillsPerFolder) ctx.errors.push({ file: root, error: `more than ${LIMITS.skillsPerFolder} skills; the rest were not read` });
  const realRoot = await realOrNull(root);
  for (const e of entries.slice(0, LIMITS.skillsPerFolder)) {
    const dir = path.join(root, e.name);
    const symlink = e.isSymbolicLink();
    if (!e.isDirectory() && !(symlink && (await isDir(dir)))) continue;
    const real = await realOrNull(dir);
    if (!real) continue;
    // A link back into a folder that contains this skills folder would loop; skip it.
    if (symlink && realRoot && (realRoot === real || realRoot.startsWith(real + path.sep))) {
      ctx.errors.push({ file: dir, error: 'links to a folder that contains it' });
      continue;
    }
    if (ctx.seen.has(`${base.source}|${real}`)) continue;
    ctx.seen.add(`${base.source}|${real}`);
    const s = await readSkill(dir, { ...base, folderName: e.name, name: name(e.name) }, { ...ctx, real, symlink });
    if (s) out.push(s);
  }
  return out;
}

/** Reads `.claude/commands/**\/*.md` as old-style commands: `a/b.md` is `/a:b`. */
async function scanCommands(root, base, prefix, ctx) {
  const out = [];
  const stack = [[root, []]];
  let n = 0;
  while (stack.length && n < LIMITS.commandsPerFolder) {
    const [d, parts] = stack.pop();
    const entries = await readDir(d, ctx.errors);
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (parts.length < 6) stack.push([p, [...parts, e.name]]);
        continue;
      }
      if (!e.isFile() || !e.name.toLowerCase().endsWith('.md')) continue;
      if (++n > LIMITS.commandsPerFolder) break;
      const got = await readSmall(p, ctx.errors);
      if (!got) continue;
      const fm = parseFrontmatter(got.text);
      const stem = e.name.slice(0, -3);
      const local = [...parts, stem].join(':');
      const f = fm.fields;
      // The first line of the body stands in for a missing description, as in Claude Code.
      const firstLine = (fm.body.split(/\r?\n/).find((l) => l.trim()) || '').trim().replace(/^#+\s*/, '');
      const description = f.description || firstLine.slice(0, 200);
      out.push({
        ...base,
        kind: 'command',
        folderName: stem,
        name: prefix ? `${prefix}:${local}` : local,
        displayName: local,
        dir: d,
        path: p,
        realDir: (await realOrNull(d)) || d,
        symlink: false,
        description,
        whenToUse: '',
        descriptionChars: description.length,
        fields: f,
        parseError: fm.error,
        parseWarnings: fm.warnings,
        body: bodyStats(fm.body),
        files: 0,
        mtimeMs: got.mtimeMs,
      });
    }
  }
  return out;
}

/** The repository root above a folder (the nearest folder with `.git`), or null. */
async function repoRoot(dir) {
  let d = path.resolve(dir);
  for (let k = 0; k < LIMITS.parents; k++) {
    try {
      await fsp.stat(path.join(d, '.git'));
      return d;
    } catch {}
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
  return null;
}

/**
 * The folders whose `.claude` Claude Code reads for a workspace folder: the folder itself and each parent up to the
 * repository root (only the folder when it isn't in a repository). The home folder is never one: its `.claude` is
 * the default account's own config folder.
 */
async function projectChain(folder, home) {
  const start = path.resolve(folder);
  const root = await repoRoot(start);
  const chain = [];
  let d = start;
  for (let k = 0; k < LIMITS.parents; k++) {
    if (d !== path.resolve(home)) chain.push(d);
    if (!root || d === root) break;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return chain;
}

/** Folders below a workspace folder that hold `.claude/skills` (not the workspace folder itself). */
async function nestedSkillFolders(folder, ctx) {
  const found = [];
  let visited = 0;
  const queue = [[path.resolve(folder), 0]];
  while (queue.length) {
    const [d, depth] = queue.shift();
    if (++visited > LIMITS.nestedDirs) {
      ctx.errors.push({ file: folder, error: `stopped looking for nested skills after ${LIMITS.nestedDirs} folders` });
      break;
    }
    const entries = await readDir(d);
    if (depth > 0 && entries.some((e) => e.name === '.claude' && e.isDirectory()) && (await isDir(path.join(d, '.claude', 'skills')))) found.push(d);
    if (depth >= LIMITS.nestedDepth) continue;
    for (const e of entries) {
      // Symlinked folders aren't walked, so a link can't make the search loop or leave the project.
      if (!e.isDirectory() || e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      queue.push([path.join(d, e.name), depth + 1]);
    }
  }
  return found;
}

/**
 * Installed plugins for this config folder that apply here (user scope, or a project/local scope for an open folder).
 * Each has `enabled`, and `from`: the settings file that says so ('managed' is the company's).
 */
async function installedPlugins(configDir, settings, projectRoots, errors) {
  const file = path.join(configDir, 'plugins', 'installed_plugins.json');
  const { value, error } = await readJson(file);
  if (error) errors.push({ file, error });
  if (!value || !value.plugins || typeof value.plugins !== 'object') return [];
  // Claude Code saves a project's real path, so a folder opened through a link counts too.
  const roots = new Set((await Promise.all(projectRoots.map(async (r) => [path.resolve(r), await realOrNull(r)]))).flat().filter(Boolean));
  const out = [];
  for (const [id, raw] of Object.entries(value.plugins)) {
    const installs = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
    const use = installs.find((x) => x && typeof x.installPath === 'string' && (!x.projectPath || roots.has(path.resolve(x.projectPath))));
    if (!use) continue;
    out.push({ id, installPath: path.resolve(expand(use.installPath)), scope: use.scope || 'user', projectPath: use.projectPath ? path.resolve(use.projectPath) : '', enabled: settings.enabledPlugins[id] === true, from: settings.pluginFrom[id] || '' });
  }
  return out;
}

/** The account a synced bucket (`<organization id>_<account id>`) belongs to, or null when its name says nothing. */
function bucketOwner(name) {
  const m = /^[0-9a-f-]{36}_([0-9a-f-]{36})$/i.exec(name);
  return m ? m[1].toLowerCase() : null;
}

/**
 * The bucket in a `synced` folder that holds this account's skills or plugins, or null. The desktop app and earlier
 * sign-ins leave other accounts' buckets in the same folder. With several of its own (one per organization), or when
 * the account isn't known, the one synced last counts.
 */
async function syncedBucket(root, accountUuid, errors) {
  const mine = accountUuid ? String(accountUuid).toLowerCase() : null;
  let best = null;
  for (const e of await readDir(root, errors)) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const owner = bucketOwner(e.name);
    if (mine && owner && owner !== mine) continue;
    const dir = path.join(root, e.name);
    let at = 0;
    for (const f of ['manifest.json', '.last-complete-round', '.']) {
      try {
        at = Math.max(at, (await fsp.stat(path.join(dir, f))).mtimeMs);
      } catch {}
    }
    if (!best || at > best.at) best = { dir, at };
  }
  return best ? best.dir : null;
}

/** Plugins synced from claude.ai for this account: `<config folder>/plugins/synced/<bucket>/<plugin>`. */
async function syncedPlugins(configDir, accountUuid, errors) {
  const bucket = await syncedBucket(path.join(configDir, 'plugins', 'synced'), accountUuid, errors);
  if (!bucket) return [];
  const dirs = (await readDir(bucket, errors)).filter((e) => e.isDirectory() && !e.name.startsWith('.'));
  return Promise.all(
    dirs.map(async (e) => {
      // Claude Code keeps where each one came from next to its folder: "account_uploads" is the person's own upload.
      const meta = (await readJson(path.join(bucket, `${e.name}.meta.json`))).value || {};
      return { id: e.name, installPath: path.join(bucket, e.name), scope: 'claudeai', uploaded: meta.marketplace_kind === 'account_uploads', directory: meta.marketplace_name === 'anthropic-plugin-directory' && meta.marketplace_kind === 'other_catalog' };
    })
  );
}

/** A plugin's own name (from `.claude-plugin/plugin.json`, or the part of its id before `@`) and its skill folders. */
async function pluginInfo(p) {
  const manifest = (await readJson(path.join(p.installPath, '.claude-plugin', 'plugin.json'))).value || (await readJson(path.join(p.installPath, 'plugin.json'))).value || {};
  const name = typeof manifest.name === 'string' && manifest.name ? manifest.name : p.id.split('@')[0];
  const extra = Array.isArray(manifest.skills) ? manifest.skills : typeof manifest.skills === 'string' ? [manifest.skills] : [];
  const folders = [path.join(p.installPath, 'skills')];
  for (const rel of extra) {
    if (typeof rel !== 'string') continue;
    const f = path.resolve(p.installPath, rel);
    // A plugin may only point inside itself.
    if (f === p.installPath || f.startsWith(p.installPath + path.sep)) folders.push(f);
  }
  // What to call it in the view: its display name, else "my-tools" as "My tools".
  const words = name.replace(/[-_]+/g, ' ').trim();
  const label = typeof manifest.displayName === 'string' && manifest.displayName.trim() ? manifest.displayName.trim().slice(0, 60) : words.charAt(0).toUpperCase() + words.slice(1);
  // Anthropic's own: made by Anthropic and from its directory. The author alone proves nothing, anyone can write it.
  const author = manifest.author && typeof manifest.author === 'object' ? manifest.author.name : manifest.author;
  const byClaude = author === 'Anthropic' && (p.directory === true || String(p.id).endsWith('@claude-plugins-official'));
  return { name, label, byClaude, manifest, folders: [...new Set(folders)], commands: path.join(p.installPath, 'commands') };
}

/** A plugin's icon: its own as a data: URI, 'claude' (the view's Claude icon) for Anthropic's own without one, or ''. */
const iconOf = async (p, info) => (await pluginIcon(p.installPath, info.name)) || (info.byClaude ? 'claude' : '');

/** What else a plugin brings besides skills, so removing it can say everything that goes. */
async function pluginParts(installPath) {
  const agents = (await readDir(path.join(installPath, 'agents'))).filter((e) => e.isFile() && e.name.endsWith('.md')).length;
  const has = (rel) => fsp.stat(path.join(installPath, rel)).then((s) => s.isFile(), () => false);
  return { agents, hooks: await has(path.join('hooks', 'hooks.json')), connectors: await has('.mcp.json') };
}

const RANK = { enterprise: 0, personal: 1, project: 2 };

/**
 * Marks clashes: for each invocation name, the skill Claude Code loads wins and the others get `hiddenBy` (the
 * winner's `key`). Enterprise beats personal beats project; a skill beats a command; among project copies the one
 * nearest the workspace folder wins. Plugin and claude.ai skills are namespaced and never clash.
 */
function markClashes(skills) {
  const byName = new Map();
  for (const s of skills) {
    if (!(s.source in RANK)) continue;
    if (!byName.has(s.name)) byName.set(s.name, []);
    byName.get(s.name).push(s);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const order = [...group].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'skill' ? -1 : 1) || RANK[a.source] - RANK[b.source] || (a.order || 0) - (b.order || 0));
    for (const s of order.slice(1)) s.hiddenBy = order[0].key;
  }
}

/**
 * Finds every skill one account can use in the open workspace.
 *
 * opts: {
 *   account: { id, configDir, accountUuid? }   (an empty configDir is ~/.claude; accountUuid picks the synced bucket)
 *   workspaceFolders: [path]     (open folders; project, nested and project command skills come from these)
 *   home?, managedDir?, platform?  (tests point these at temp folders; managedDir null skips enterprise skills)
 * }
 *
 * Returns { accountId, configDir, skills: [Skill], icons: { 'plugin:<name>': data URI }, pluginsOff: [installed plugins that are turned off], settings, errors, scannedAt }. Each Skill:
 *   key (unique), name (what you type after /), displayName, folderName, kind ('skill' | 'command'),
 *   source ('personal' | 'project' | 'plugin' | 'enterprise' | 'claudeai'), nested ('apps/web' for nested project
 *   skills), plugin ({ id, name, label } for plugin skills), readOnly, overridable (skillOverrides apply), dir, path,
 *   realDir, symlink, description, whenToUse, descriptionChars, fields (parsed header), parseError, body
 *   ({ lines, chars, shellCommands, firstLineChars }), files (supporting files), mtimeMs, hiddenBy (key of the copy that wins),
 *   state, invokedBy, override, overrideFrom, reasons (see `effectiveState()`).
 */
async function scan(opts = {}) {
  const home = opts.home || HOME();
  const configDir = folderOf(opts.account || {}, home);
  const managed = opts.managedDir === undefined ? managedDir(opts.platform) : opts.managedDir;
  const errors = [];
  const ctx = { errors, seen: new Set() };
  const folders = [...new Set((opts.workspaceFolders || []).filter(Boolean).map((f) => path.resolve(f)))];

  // The folders whose .claude counts, nearest first, each once.
  const chains = [];
  const roots = [];
  for (const f of folders) {
    const chain = await projectChain(f, home);
    chains.push({ folder: f, chain });
    for (const d of chain) if (!roots.includes(d)) roots.push(d);
  }
  // Settings apply from the farthest folder to the nearest, so the open folder's own files win.
  const settings = await readSettings(settingsFiles(configDir, [...roots].reverse(), managed));
  errors.push(...settings.errors);

  const skills = [];
  let order = 0;
  const add = (list) => {
    for (const s of list) {
      s.order = order++;
      skills.push(s);
    }
  };

  if (managed) {
    add(await scanSkillsFolder(path.join(managed, '.claude', 'skills'), { source: 'enterprise', readOnly: true, overridable: true }, (n) => n, ctx));
  }
  add(await scanSkillsFolder(path.join(configDir, 'skills'), { source: 'personal', readOnly: false, overridable: true }, (n) => n, ctx, RESERVED_PERSONAL));
  for (const r of roots) add(await scanSkillsFolder(path.join(r, '.claude', 'skills'), { source: 'project', readOnly: false, overridable: true, projectRoot: r }, (n) => n, ctx));
  for (const { folder } of chains) {
    for (const d of await nestedSkillFolders(folder, ctx)) {
      const rel = path.relative(folder, d).split(path.sep).join('/');
      add(await scanSkillsFolder(path.join(d, '.claude', 'skills'), { source: 'project', nested: rel, readOnly: false, overridable: true, projectRoot: folder }, (n) => `${rel}:${n}`, ctx));
    }
  }
  add(await scanCommands(path.join(configDir, 'commands'), { source: 'personal', readOnly: false, overridable: true }, '', ctx));
  for (const r of roots) add(await scanCommands(path.join(r, '.claude', 'commands'), { source: 'project', readOnly: false, overridable: true, projectRoot: r }, '', ctx));

  // claude.ai skills: skills/synced/<bucket>/<name>/SKILL.md
  const accountUuid = opts.account && opts.account.accountUuid;
  const bucket = await syncedBucket(path.join(configDir, 'skills', 'synced'), accountUuid, errors);
  if (bucket) {
    add(await scanSkillsFolder(bucket, { source: 'claudeai', readOnly: true, overridable: true }, (n) => `anthropic-skills:${n}`, ctx));
  }

  const pluginNames = new Set();
  const pluginsOff = [];
  const icons = {};
  for (const p of [...(await installedPlugins(configDir, settings, roots, errors)), ...(await syncedPlugins(configDir, accountUuid, errors))]) {
    const info = await pluginInfo(p);
    if (p.enabled === false) {
      pluginsOff.push({ id: p.id, name: info.name, label: info.label, scope: p.scope, projectPath: p.projectPath, from: p.from });
      continue;
    }
    // A plugin both installed here and synced from claude.ai counts once.
    if (p.scope === 'claudeai' && pluginNames.has(info.name)) continue;
    pluginNames.add(info.name);
    const icon = await iconOf(p, info);
    if (icon) icons[`plugin:${info.name}`] = icon;
    const base = { source: 'plugin', readOnly: true, overridable: false, plugin: { id: p.id, name: info.name, label: info.label, scope: p.scope, projectPath: p.projectPath || '', from: p.from || '', uploaded: !!p.uploaded, parts: await pluginParts(p.installPath) } };
    for (const folder of info.folders) add(await scanSkillsFolder(folder, base, (n) => `${info.name}:${n}`, ctx));
    add(await scanCommands(info.commands, base, info.name, ctx));
  }

  skills.forEach((s, k) => {
    s.key = `${s.source}${s.nested ? '/' + s.nested : ''}:${s.kind}:${s.path}`;
    s.hiddenBy = null;
    if (!s.plugin) s.plugin = null;
    if (!s.nested) s.nested = null;
  });
  markClashes(skills);
  for (const s of skills) Object.assign(s, effectiveState(s, settings));

  return {
    accountId: opts.account && opts.account.id,
    configDir,
    skills,
    icons,
    pluginsOff,
    settings: {
      overrides: settings.overrides,
      deny: settings.deny.map((d) => d.rule),
      enabledPlugins: settings.enabledPlugins,
      disableBundledSkills: settings.disableBundledSkills,
      syncClaudeAiSkills: settings.syncClaudeAiSkills,
      disableSkillShellExecution: settings.disableSkillShellExecution,
      listingBudgetFraction: settings.listingBudgetFraction,
      listingMaxDescChars: settings.listingMaxDescChars,
      listingCharBudget: settings.listingCharBudget,
      projectRoots: roots,
    },
    errors,
    scannedAt: Date.now(),
  };
}

/** Counts for a summary strip: total, by state and by source (hidden copies left out). */
function summarize(skills) {
  const out = { total: 0, on: 0, nameOnly: 0, userOnly: 0, off: 0, hidden: 0, bySource: {}, listingChars: 0 };
  for (const s of skills) {
    if (s.hiddenBy) {
      out.hidden++;
      continue;
    }
    out.total++;
    out[{ on: 'on', 'name-only': 'nameOnly', 'user-only': 'userOnly', off: 'off' }[s.state]]++;
    out.bySource[s.source] = (out.bySource[s.source] || 0) + 1;
    // Claude sees the name and description of skills it can start; name only shows just the name.
    if (s.invokedBy === 'both' || s.invokedBy === 'claude') out.listingChars += s.name.length + (s.state === 'name-only' ? 0 : Math.min(s.descriptionChars, 1536));
  }
  return out;
}

// ---------- watching for changes ----------

/** Where Claude Code puts what it downloads from claude.ai: `<kind>/synced/<bucket>/`. */
const SYNCED = ['skills', 'plugins'];

/** The folders to watch for one account and workspace: skills, commands and settings locations. */
function watchTargets(opts = {}) {
  const home = opts.home || HOME();
  const configDir = folderOf(opts.account || {}, home);
  const out = [configDir, path.join(configDir, 'skills'), path.join(configDir, 'commands'), path.join(configDir, 'plugins'), ...SYNCED.map((k) => path.join(configDir, k, 'synced'))];
  for (const f of opts.workspaceFolders || []) {
    const claude = path.join(path.resolve(f), '.claude');
    out.push(path.resolve(f), claude, path.join(claude, 'skills'), path.join(claude, 'commands'));
  }
  return [...new Set(out)];
}

/** The folders to watch for the plugins one account has. */
function pluginTargets(acc) {
  const configDir = folderOf(acc || {}, HOME());
  return [configDir, path.join(configDir, 'plugins'), path.join(configDir, 'plugins', 'synced')];
}

/** Changes to these names inside a watched folder matter; others (session files, history) are ignored. */
const LOUD = new Set(['skills', 'commands']);
const RELEVANT = /^(SKILL\.md|settings(\.local)?\.json|installed_plugins\.json|skills|commands|plugins|\.claude|synced)$|\.md$/i;

/**
 * Watches folders and calls `onChange()` once things go quiet (`debounceMs`, default 400). Each skill folder is
 * watched too (one level), and the set is renewed after every change so new skills are picked up. Folders that
 * don't exist are skipped and checked again on the next change. `watch` defaults to `fs.watch`; tests pass their own.
 * Returns { refresh(), dispose(), watched() }.
 */
function createWatcher(targets, onChange, { debounceMs = 400, watch = fs.watch, schedule = setTimeout, cancel = clearTimeout } = {}) {
  const watchers = new Map();
  let timer = null;
  let disposed = false;

  const fire = () => {
    timer = null;
    if (disposed) return;
    refresh();
    onChange();
  };
  const poke = (dir, file) => {
    if (disposed) return;
    const name = file ? String(file) : '';
    // Anything in a skills or commands folder or a skill folder counts; elsewhere only relevant names do.
    const loud = path.basename(dir) === 'synced' || path.basename(path.dirname(dir)) === 'synced' || LOUD.has(path.basename(dir)) || LOUD.has(path.basename(path.dirname(dir)));
    if (name && !loud && !RELEVANT.test(path.basename(name))) return;
    if (timer) cancel(timer);
    timer = schedule(fire, debounceMs);
  };
  const add = (dir) => {
    if (watchers.has(dir)) return;
    try {
      if (!fs.statSync(dir).isDirectory()) return;
      const w = watch(dir, { persistent: false }, (_ev, file) => poke(dir, file));
      if (w && typeof w.on === 'function') w.on('error', () => drop(dir));
      watchers.set(dir, w);
    } catch {}
  };
  const drop = (dir) => {
    const w = watchers.get(dir);
    watchers.delete(dir);
    try {
      if (w) w.close();
    } catch {}
  };

  function refresh() {
    if (disposed) return;
    const want = new Set();
    for (const t of targets) {
      want.add(t);
      // Skill and command folders one level down, so an edit to SKILL.md is seen. In a synced folder that is each
      // account's download, whose end Claude Code marks with a file there.
      if (LOUD.has(path.basename(t)) || path.basename(t) === 'synced') {
        try {
          for (const e of fs.readdirSync(t, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'synced') want.add(path.join(t, e.name));
        } catch {}
      }
    }
    for (const d of [...watchers.keys()]) if (!want.has(d)) drop(d);
    for (const d of want) add(d);
  }

  refresh();
  return {
    refresh,
    watched: () => [...watchers.keys()],
    dispose() {
      disposed = true;
      if (timer) cancel(timer);
      for (const d of [...watchers.keys()]) drop(d);
    },
  };
}

/**
 * Keeps the last scan per account and workspace so views can ask often. `get(opts)` scans when there's no copy,
 * after `invalidate()`, or when the copy is older than `maxAgeMs` (default 5 minutes); scans for the same key at the
 * same time share one run. `watch(opts, onChange)` invalidates that key on file changes and then calls `onChange`.
 */
function createCache({ maxAgeMs = 5 * 60000, scanFn = scan, now = Date.now, watcher = createWatcher } = {}) {
  const entries = new Map();
  const keyOf = (opts) => JSON.stringify([folderOf(opts.account || {}, opts.home || HOME()), (opts.account && opts.account.accountUuid) || '', [...(opts.workspaceFolders || [])].map((f) => path.resolve(f)).sort()]);
  return {
    keyOf,
    async get(opts) {
      const key = keyOf(opts);
      const e = entries.get(key);
      if (e && e.result && !e.stale && now() - e.at < maxAgeMs) return e.result;
      if (e && e.running) return e.running;
      const entry = e || {};
      entries.set(key, entry);
      entry.running = scanFn(opts)
        .then((result) => {
          // A folder that couldn't be read just now may be readable next time.
          Object.assign(entry, { result, at: now(), stale: (result.errors || []).some((e) => e.folder), running: null });
          return result;
        })
        .catch((err) => {
          entry.running = null;
          throw err;
        });
      return entry.running;
    },
    invalidate(opts) {
      if (!opts) {
        for (const e of entries.values()) e.stale = true;
        return;
      }
      const e = entries.get(keyOf(opts));
      if (e) e.stale = true;
    },
    watch(opts, onChange, options) {
      const key = keyOf(opts);
      return watcher(watchTargets(opts), () => {
        const e = entries.get(key);
        if (e) e.stale = true;
        if (onChange) onChange();
      }, options);
    },
  };
}

/** The icons of this account's plugins, installed or synced from claude.ai: { <plugin name>: data: URI or 'claude' }. */
async function pluginIcons(configDir, accountUuid) {
  const { value } = await readJson(path.join(configDir, 'plugins', 'installed_plugins.json'));
  const installed = Object.entries((value && value.plugins) || {}).map(([id, raw]) => {
    const use = [].concat(raw).find((x) => x && typeof x.installPath === 'string');
    return use && { id, installPath: path.resolve(expand(use.installPath)), scope: 'user' };
  });
  const icons = {};
  for (const p of [...installed.filter(Boolean), ...(await syncedPlugins(configDir, accountUuid))]) {
    const info = await pluginInfo(p);
    const icon = icons[info.name] ? '' : await iconOf(p, info);
    if (icon) icons[info.name] = icon;
  }
  return icons;
}

/** The names of the entries of a JSON file's object (or of `key` in it). */
async function namesIn(file, key) {
  const v = (await readJson(file)).value;
  const o = v && typeof v === 'object' ? (v[key] && typeof v[key] === 'object' ? v[key] : v) : null;
  return o && !Array.isArray(o) ? Object.keys(o).filter((k) => k !== 'description' && k !== '$schema') : [];
}

/** The names of what a plugin's folder holds: { skills, agents, hooks, connectors, languages }, each a sorted list. */
async function pluginNames(root, info) {
  const skills = [];
  for (const folder of info.folders) {
    for (const e of (await readDir(folder)).slice(0, LIMITS.skillsPerFolder)) {
      if (!e.name.startsWith('.') && (await fsp.stat(path.join(folder, e.name, 'SKILL.md')).then((s) => s.isFile(), () => false))) skills.push(e.name);
    }
  }
  const md = async (d) => (await readDir(d)).filter((e) => e.isFile() && e.name.endsWith('.md')).map((e) => e.name.slice(0, -3));
  const own = (k) => (info.manifest[k] && typeof info.manifest[k] === 'object' && !Array.isArray(info.manifest[k]) ? Object.keys(info.manifest[k]) : []);
  const list = (...all) => [...new Set(all.flat())].sort((a, b) => a.localeCompare(b));
  return {
    skills: list(skills, await md(info.commands)),
    agents: list(await md(path.join(root, 'agents'))),
    hooks: list(await namesIn(path.join(root, 'hooks', 'hooks.json'), 'hooks'), own('hooks')),
    connectors: list(await namesIn(path.join(root, '.mcp.json'), 'mcpServers'), own('mcpServers')),
    languages: list(await namesIn(path.join(root, '.lsp.json'), 'lspServers'), own('lspServers')),
  };
}

/**
 * Every plugin one account has in the open workspace, on or off, for the Plugins section: installed ones and those from
 * claude.ai. opts as in scan(). Read only.
 */
async function accountPlugins(opts = {}) {
  const home = opts.home || HOME();
  const configDir = folderOf(opts.account || {}, home);
  const managed = opts.managedDir === undefined ? managedDir(opts.platform) : opts.managedDir;
  const roots = [];
  for (const f of new Set((opts.workspaceFolders || []).filter(Boolean).map((x) => path.resolve(x)))) {
    for (const d of await projectChain(f, home)) if (!roots.includes(d)) roots.push(d);
  }
  const errors = [];
  const settings = await readSettings(settingsFiles(configDir, [...roots].reverse(), managed));
  const list = [...(await installedPlugins(configDir, settings, roots, errors)), ...(await syncedPlugins(configDir, opts.account && opts.account.accountUuid, errors))];
  const plugins = await Promise.all(
    list.map(async (p) => {
      const info = await pluginInfo(p);
      const names = await pluginNames(p.installPath, info);
      const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
      return { ...p, enabled: p.enabled !== false, name: info.name, label: info.label, byClaude: info.byClaude, about: text(info.manifest.description, 1000), version: text(info.manifest.version, 40), icon: await iconOf(p, info), names, parts: Object.fromEntries(Object.entries(names).map(([k, l]) => [k, l.length])) };
    })
  );
  // A skill the person uploaded to claude.ai comes wrapped as a plugin with that one skill; it is listed in Skills.
  const isSkill = (p) => p.uploaded && p.parts.skills === 1 && !p.parts.agents && !p.parts.hooks && !p.parts.connectors && !p.parts.languages;
  return { plugins: plugins.filter((p) => !isSkill(p)), unread: errors.length };
}

module.exports = {
  LIMITS,
  accountPlugins,
  pluginTargets,
  pluginIcons,
  managedDir,
  folderOf,
  toBool,
  splitFrontmatter,
  parseFrontmatter,
  bodyStats,
  readSettings,
  settingsFiles,
  denyMatches,
  effectiveState,
  projectChain,
  repoRoot,
  markClashes,
  scan,
  summarize,
  watchTargets,
  createWatcher,
  createCache,
  syncedBucket,
  syncedPlugins,
  pluginInfo,
};
