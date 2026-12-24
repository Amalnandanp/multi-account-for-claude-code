// "Show the account on every terminal line": a small prompt script for zsh and bash (shell/), loaded by one line in the
// shell's own setup file (~/.zshrc, ~/.bashrc). The line is added only after the user agrees and removed when the
// setting is unticked; whether the line is there is the setting itself, so the two can never disagree.
//
// The script does nothing unless the terminal has ACCOUNT_HUB_NAME, which the extension gives to VS Code terminals.
// It starts no program: the branch is read from .git/HEAD. Names, folders and branches reach the prompt as data
// (zsh: psvar, bash: variables), so nothing in them is ever run. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');

const NAME_VAR = 'ACCOUNT_HUB_NAME';
const DIR_VAR = 'ACCOUNT_HUB_DIR';
/** Stands for "no CLAUDE_CONFIG_DIR", the default ~/.claude folder. */
const DEFAULT_DIR = '-';

const script = (kind) => fs.readFileSync(path.join(__dirname, '..', 'shell', `prompt.${kind}`), 'latin1');
const SCRIPTS = { zsh: script('zsh'), bash: script('bash') };

/** zsh or bash, or '' for any other shell. The bash.exe in Windows' system folder is WSL, which has a home of its own. */
function shellKind(shell) {
  const s = String(shell || '');
  if (/[\\/]system32[\\/]/i.test(s)) return '';
  const name = s.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
  return name === 'zsh' || name === 'bash' ? name : '';
}

/** `~` for the home folder, for messages. */
const short = (file, home) => (file.startsWith(home + path.sep) ? `~/${path.relative(home, file).split(path.sep).join('/')}` : file);

/** Bytes are kept as they are (latin1), whatever encoding the file has. A missing file reads as undefined. */
function readRaw(file) {
  try {
    return fs.readFileSync(file, 'latin1');
  } catch (e) {
    if (e.code === 'ENOENT') return undefined;
    throw e;
  }
}

/** Through a temporary file and a rename; a linked setup file (dotfiles) keeps its link, and the file its mode. */
function writeRaw(file, text, mode) {
  let real = file;
  try {
    real = fs.realpathSync(file);
  } catch (e) {
    // A link whose target is missing is left alone; a file that doesn't exist yet is created.
    if (e.code !== 'ENOENT' || fs.lstatSync(file, { throwIfNoEntry: false })) throw e;
  }
  const now = fs.statSync(real, { throwIfNoEntry: false });
  const tmp = `${real}.account-hub-${process.pid}-${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { encoding: 'latin1', mode: now ? now.mode & 0o777 : mode, flag: 'wx' });
    if (now) fs.chmodSync(tmp, now.mode & 0o777);
    fs.renameSync(tmp, real);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

function createTerminalLine({ home, env = process.env, platform = process.platform, shell }) {
  const scriptOf = (kind) => path.join(home, `.claude-multi-account-prompt.${kind}`);
  const lineOf = (kind) => `[ -r ~/.claude-multi-account-prompt.${kind} ] && . ~/.claude-multi-account-prompt.${kind}`;

  /** The setup file a new terminal reads. VS Code starts login shells on a Mac, where bash reads its profile file. */
  function rcOf(kind) {
    if (kind === 'zsh') {
      // Inside VS Code's own terminals ZDOTDIR is VS Code's folder and USER_ZDOTDIR the user's.
      const dir = env.USER_ZDOTDIR || env.ZDOTDIR || '';
      const own = path.isAbsolute(dir) && (dir === home || dir.startsWith(home + path.sep));
      return path.join(own ? dir : home, '.zshrc');
    }
    if (platform !== 'darwin') return path.join(home, '.bashrc');
    const profiles = ['.bash_profile', '.bash_login', '.profile'].map((f) => path.join(home, f));
    return profiles.find((f) => fs.existsSync(f)) || profiles[0];
  }

  const isLine = (kind) => (l) => l.trim() === lineOf(kind);
  function has(kind) {
    try {
      return (readRaw(rcOf(kind)) || '').split('\n').some(isLine(kind));
    } catch {
      return false;
    }
  }
  const kindNow = () => shellKind(shell());

  /** What the Settings view shows. */
  function status() {
    const kind = kindNow();
    const on = kind ? has(kind) : has('zsh') || has('bash');
    return {
      on,
      supported: !!kind,
      shell: String(shell() || '').split(/[\\/]/).pop().replace(/\.exe$/i, ''),
      file: kind ? short(rcOf(kind), home) : '',
      line: kind ? lineOf(kind) : '',
    };
  }

  function writeScript(kind) {
    if (readRaw(scriptOf(kind)) !== SCRIPTS[kind]) writeRaw(scriptOf(kind), SCRIPTS[kind], 0o600);
  }

  /** Adds the script and the line that loads it, at the end, so it runs after the user's own prompt setup. */
  function add() {
    const kind = kindNow();
    if (!kind) return;
    writeScript(kind);
    if (has(kind)) return;
    const text = readRaw(rcOf(kind)) || '';
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    writeRaw(rcOf(kind), `${text}${text && !text.endsWith('\n') ? eol : ''}${lineOf(kind)}${eol}`, 0o644);
  }

  /** Takes the line out again and deletes the script. Every other line stays as it is. */
  function remove() {
    for (const kind of Object.keys(SCRIPTS)) {
      if (has(kind)) {
        const lines = readRaw(rcOf(kind)).split('\n');
        writeRaw(rcOf(kind), lines.filter((l) => !isLine(kind)(l)).join('\n'), 0o644);
      }
      fs.rmSync(scriptOf(kind), { force: true });
    }
  }

  /** After an update of the extension: the newest script, for a line that is already there. */
  function refresh() {
    for (const kind of Object.keys(SCRIPTS)) {
      try {
        if (has(kind)) writeScript(kind);
      } catch {
        // the older script keeps working
      }
    }
  }

  return { status, add, remove, refresh };
}

/** An account's name as one short line of text. */
const cleanName = (label) => String(label).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 30).trim() || 'Account';

/** The variables that tell the script which account a terminal uses. */
const lineVars = (label, dir) => ({
  [NAME_VAR]: cleanName(label),
  [DIR_VAR]: dir || DEFAULT_DIR,
});

// Claude Code's own status line, under its input box. Handed to one `claude` with --settings, so no account's settings
// file changes. The name is read from the terminal's environment and only printed.
const STATUS_FILE = '.claude-multi-account-status.json';
const STATUS_COMMAND = `printf '\\033[38;5;141m[%s]\\033[0m' "$${NAME_VAR}"`;
const STATUS_SETTINGS = `${JSON.stringify({ statusLine: { type: 'command', command: STATUS_COMMAND } }, null, 2)}\n`;

/** True unless every settings file Claude Code reads here is known to have no status line of its own. */
function hasOwnStatusLine(files) {
  return files.some((file) => {
    try {
      const text = fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '');
      return !!text.trim() && 'statusLine' in JSON.parse(text);
    } catch (e) {
      return e.code !== 'ENOENT' && e.code !== 'ENOTDIR';
    }
  });
}

/** The arguments that make `claude` show the account's name, or '' when a status line of the user's own would be hidden. */
function statusArgs({ home, settingsFiles, platform = process.platform }) {
  if (platform === 'win32' || hasOwnStatusLine(settingsFiles)) return '';
  try {
    const file = path.join(home, STATUS_FILE);
    if (readRaw(file) !== STATUS_SETTINGS) writeRaw(file, STATUS_SETTINGS, 0o600);
    return ` --settings ~/${STATUS_FILE}`;
  } catch {
    return '';
  }
}

module.exports = { createTerminalLine, lineVars, cleanName, writeRaw, statusArgs, shellKind, SCRIPTS, NAME_VAR, DIR_VAR };
