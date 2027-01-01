// Which permission rules under "Always allowed" let Claude do more than they seem to. riskOf(rule) gives null, or
// { level, why, ask? }: `wide` for a rule that lets nearly anything run, `harm` for one that also covers a step that is
// hard to undo; `ask` when asking each time instead makes sense (not for a whole tool: then Claude would ask about
// everything). insteadOf(rule) gives the rule to write in place of one that Claude Code ignores. Only common cases are known, so a rule without a mark isn't called safe anywhere. Run: npm test
'use strict';

const wide = (why) => ({ level: 'wide', why });
const harm = (why) => ({ level: 'harm', why, ask: true });

/** Programs that run any code they are given. */
const INTERPRETER = /^(python[\d.]*|node|nodejs|deno|bun|ruby|perl|php|lua|bash|sh|zsh|fish|dash|ksh|pwsh|powershell|cmd|osascript|rscript|tsx|ts-node)(\.exe)?$/i;
/** The options after which the code itself is written. */
const CODE_OPTION = /^(-c|-e|-p|-r|--eval|--print|-command|-encodedcommand|\/c)$/i;
/** Programs that download and run a package. */
const PACKAGE_RUNNERS = [['npx'], ['bunx'], ['uvx'], ['pipx', 'run'], ['pnpm', 'dlx'], ['yarn', 'dlx'], ['npm', 'exec'], ['npm', 'x'], ['bun', 'x'], ['uv', 'tool', 'run']];
/** Programs that run the command written after them. */
const WRAPPERS = [['env'], ['xargs'], ['nohup'], ['time'], ['timeout'], ['nice'], ['watch'], ['parallel'], ['eval'], ['exec'], ['command'], ['uv', 'run'], ['poetry', 'run'], ['direnv', 'exec'], ['devbox', 'run'], ['mise', 'exec']];
const GIT = {
  push: 'This also allows a force push, which can overwrite work on GitHub.',
  reset: 'This can throw away changes that are not committed yet.',
  clean: 'This deletes files that are not in git. They can\'t be brought back.',
  checkout: 'This can throw away changes that are not committed yet.',
  restore: 'This can throw away changes that are not committed yet.',
};
const DELETE = /^(rm|rmdir|shred|unlink|del|erase|rd|remove-item|ri)$/i;
const DISK = /^(dd|diskutil|mkfs.*|fdisk|format)$/i;
const WEB = /^(curl|wget|invoke-webrequest|iwr|invoke-restmethod|irm)$/i;
const CLOUD = /^(aws|gcloud|az|kubectl|helm|terraform|tofu)$/i;

const isWild = (word) => word === undefined || word.startsWith('*');
/** Do the words start with this program, with a wildcard right after it? "npx *" does, "npx prettier *" doesn't. */
const openAfter = (words, name) => name.every((n, i) => words[i] === n) && isWild(words[name.length]);

function commandRisk(what) {
  // "ls:*" is Claude Code's other way to write "ls *".
  const text = what.replace(/:\*$/, ' *').trim();
  if (!text.includes('*')) {
    // One exact command: what it says is what it allows. But "python3 -", "python3" or "bash -s" runs the code it is
    // given through a pipe, and Claude Code checks each side of a pipe by itself.
    const [program, ...options] = text.split(/\s+/);
    const name = program.split(/[\\/]/).pop().replace(/\.exe$/i, '');
    return INTERPRETER.test(name) && options.every((o) => /^(-|-s|\/dev\/stdin)$/.test(o)) ? wide(`${name} runs any code that is passed to it, so this rule allows almost everything.`) : null;
  }
  if (/^\*/.test(text)) return wide('It starts with *, so it can match almost any command.');
  const words = text.split(/\s+/);
  while (words.length > 1 && /^[A-Za-z_]\w*=/.test(words[0])) words.shift();
  // "python*" and "git*" cover the program and everything after it.
  if (/^[^*]+\*$/.test(words[0])) words.splice(0, 1, words[0].slice(0, -1), '*');
  const first = words[0].split(/[\\/]/).pop();
  // "git push*" is "git push" and what follows.
  const rest = words.slice(1).map((w, i) => (i === 0 && /^[^*]+\*$/.test(w) && !/[\\/]/.test(w) ? w.slice(0, -1) : w));
  words[0] = first;
  if (/^(sudo|doas)$/.test(first)) return isWild(rest[0]) ? wide('Commands with sudo can change anything on this computer.') : harm('Commands with sudo can change anything on this computer.');
  if (INTERPRETER.test(first)) {
    const name = first.replace(/\.exe$/i, '');
    if (isWild(rest[0]) || CODE_OPTION.test(rest[0]) || (/^(-m|run)$/.test(rest[0]) && name !== 'bun' && isWild(rest[1]))) return wide(`${name} can run any code, so this rule allows almost everything.`);
  }
  for (const r of PACKAGE_RUNNERS) if (openAfter(words, r)) return wide(`${r.join(' ')} can download and run any package.`);
  for (const w of WRAPPERS) if (openAfter(words, w)) return wide(`${w.join(' ')} runs whatever command comes after it.`);
  if (/^(docker|podman)-compose$/.test(first) || (/^(docker|podman)$/.test(first) && rest[0] === 'compose')) {
    const next = first.includes('-') ? rest[0] : rest[1];
    if (isWild(next) || /^(run|exec)$/.test(next)) return wide('docker compose can run any command, also with access to this computer\'s files.');
    if (next === 'down') return harm('This can delete the data your containers keep.');
    return null;
  }
  if (first === 'docker' || first === 'podman') {
    if (isWild(rest[0]) || /^(run|exec)$/.test(rest[0])) return wide(`${first} can run any command, also with access to this computer's files.`);
  }
  if (first === 'ssh') return wide('ssh can run any command on another computer.');
  if (first === 'git') {
    if (words.includes('--dry-run')) return null;
    if (isWild(rest[0]) || rest[0] === '-C' || rest[0] === '-c') return harm('This allows every git command, also a force push and throwing changes away.');
    if (rest[0] === 'stash' && (isWild(rest[1]) || /^(drop|clear)\*?$/.test(rest[1]))) return harm('This can also delete changes you put aside with git stash. They are hard to get back.');
    return Object.prototype.hasOwnProperty.call(GIT, rest[0]) ? harm(GIT[rest[0]]) : null;
  }
  if (DELETE.test(first)) return harm("Deleted files don't go to the Trash, so they can't be brought back.");
  if (DISK.test(first)) return harm('This can erase a whole disk.');
  if (WEB.test(first)) return harm('This can send files from this computer to any website.');
  if (first === 'gh' && (isWild(rest[0]) || rest[0] === 'api' || (rest[0] === 'repo' && (isWild(rest[1]) || rest[1] === 'delete')))) return harm('This can change or delete things on GitHub.');
  if (/^(npm|pnpm|yarn|cargo)$/.test(first)) {
    if (isWild(rest[0])) return harm(`This allows every ${first} command, also publishing a package.`);
    if (rest[0] === 'publish') return harm('This can publish a package for everyone.');
    if (/^(run|run-script)$/.test(rest[0]) && isWild(rest[1]) && first !== 'cargo') return harm('This runs every script in package.json, and Claude can change that file.');
  }
  if (/^(make|just|task)$/.test(first) && isWild(rest[0])) return harm(`This runs everything the project's ${first} file has, and Claude can change that file.`);
  if (CLOUD.test(first) && (isWild(rest[0]) || /^(apply|destroy|delete)$/.test(rest[0]))) return harm('This can change or delete things on your servers.');
  return null;
}

/** Paths that mean the whole computer or the whole home folder. */
const EVERYWHERE = /^(\/\/|~\/?|\/\/[a-z]\/)(\*\*?(\/\*\*?)?)?$/i;
function fileRisk(tool, what) {
  // "Edit(*)" stays inside the project; "Edit" alone doesn't.
  if (what !== undefined && !EVERYWHERE.test(what.trim())) return null;
  return wide(tool === 'Read' ? 'Claude can read any file on this computer, also passwords and keys.' : 'Claude can change files outside the project too.');
}

/** Claude Code checks files with Read and Edit rules only: with a path, these do nothing (its docs). */
const IGNORED = { Write: 'Edit', NotebookEdit: 'Edit', MultiEdit: 'Edit', Glob: 'Read', Grep: 'Read' };
function insteadOf(rule) {
  const m = /^([A-Za-z]+)\(([\s\S]+)\)$/.exec(String(rule).trim());
  return m && Object.prototype.hasOwnProperty.call(IGNORED, m[1]) && m[2].trim() !== '*' ? `${IGNORED[m[1]]}(${m[2]})` : '';
}

/** What is risky about allowing this rule, or null. */
function riskOf(rule) {
  if (insteadOf(rule)) return null;
  const mcp = /^mcp__(.+?)(?:__\*)?$/.exec(String(rule).trim());
  if (mcp && (mcp[1] === '*' || !/[^_]__[^_]/.test(mcp[1]))) return harm('Claude can use everything this connector offers, also what changes, sends or deletes things.');
  const m = /^([A-Za-z]+)(?:\(([\s\S]*)\))?$/.exec(String(rule).trim());
  if (!m) return null;
  const [, tool, what] = m;
  if (tool === 'Bash' || tool === 'PowerShell') return what === undefined || /^\s*(:?\*)?\s*$/.test(what) ? wide('Claude can run any command without asking.') : ((r) => r && { ...r, ...(!/^\s*\*/.test(what) && { ask: true }) })(commandRisk(what));
  if (tool === 'Read' || tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') return fileRisk(tool, what);
  return null;
}

module.exports = { riskOf, insteadOf };
