// The account's name in terminals that Open terminal starts, shared helpers for writing small settings files, and the
// clean-up of the terminal line that versions 2.17.0 to 2.22.3 could add to the shell's setup file. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');

const NAME_VAR = 'ACCOUNT_HUB_NAME';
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

/**
 * Takes out the line that "Show the account on every terminal line" added, and its script. Only files of people who
 * ticked it are read: the script is there for them. Every other line stays as it is.
 */
function removeOldLine({ home, env = process.env }) {
  for (const kind of ['zsh', 'bash']) {
    const name = `.claude-multi-account-prompt.${kind}`;
    const script = path.join(home, name);
    if (!fs.existsSync(script)) continue;
    const line = `[ -r ~/${name} ] && . ~/${name}`;
    // Inside VS Code's own terminals ZDOTDIR is VS Code's folder and USER_ZDOTDIR the user's.
    const dir = env.USER_ZDOTDIR || env.ZDOTDIR || '';
    const own = path.isAbsolute(dir) && dir.startsWith(home + path.sep);
    const files =
      kind === 'zsh'
        ? [...(own ? [path.join(dir, '.zshrc')] : []), path.join(home, '.zshrc')]
        : ['.bashrc', '.bash_profile', '.bash_login', '.profile'].map((f) => path.join(home, f));
    for (const file of files) {
      try {
        const lines = (readRaw(file) || '').split('\n');
        const kept = lines.filter((l) => l.trim() !== line);
        if (kept.length < lines.length) writeRaw(file, kept.join('\n'), 0o644);
      } catch {
        // a file that can't be changed: without the script the line does nothing
      }
    }
    try {
      fs.rmSync(script, { force: true });
    } catch {
      // tried again at the next start
    }
  }
}

/** An account's name as one short line of text. */
const cleanName = (label) => String(label).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 30).trim() || 'Account';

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

module.exports = { removeOldLine, cleanName, writeRaw, statusArgs, NAME_VAR };
