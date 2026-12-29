// "Show the account in every Claude terminal": Claude Code's own status line, under its input box, set in each account's
// `<config folder>/settings.json`. On by default; unticking it leaves OFF_FILE in the home folder, so every window,
// profile and editor knows. src/uninstall.js takes the status line out when the extension is uninstalled.
//
// Every account gets the same command. It prints the name kept beside the settings (NAME_FILE), so a rename changes only
// that file and the name is data, never part of a command. A status line of the user's own is never replaced or removed.
// A folder with a name file but without our status line is one where the user took it out by hand: it stays out until
// the setting is ticked again. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');
const { styleOf, formatSettings } = require('./skill-overrides');
const { cleanName, writeRaw } = require('./terminal-line');

const NAME_FILE = '.account-hub-name';
/** In the home folder: the setting is unticked. */
const OFF_FILE = '.claude-multi-account-name-off';
const COMMAND =
  `n=; { IFS= read -r n <"\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/${NAME_FILE}"; } 2>/dev/null; ` +
  `if [ -n "$n" ]; then printf '\\033[38;5;141m[%s]\\033[0m' "$n"; fi`;

const settingsOf = (dir) => path.join(dir, 'settings.json');
const nameOf = (dir) => path.join(dir, NAME_FILE);
/** Ours, also when an older version of the extension wrote it. */
const isOurs = (line) => !!line && typeof line === 'object' && String(line.command || '').includes(NAME_FILE);

/** { value, style } of a settings file. A missing or empty file is an empty object; anything but a JSON object throws. */
function read(dir) {
  let text = '';
  try {
    text = fs.readFileSync(settingsOf(dir), 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const style = styleOf(text);
  const value = style.body.trim() ? JSON.parse(style.body) : {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('settings.json is not a JSON object');
  return { value, style };
}
const write = (file, text) => writeRaw(file, Buffer.from(text, 'utf8').toString('latin1'), 0o600);

/** What an account's settings have: 'ours', 'own' (the user's), 'none' or 'unreadable'. */
function stateOf(dir) {
  try {
    const { value } = read(dir);
    if (!('statusLine' in value)) return 'none';
    return isOurs(value.statusLine) ? 'ours' : 'own';
  } catch {
    return 'unreadable';
  }
}

function writeName(dir, label) {
  const text = `${cleanName(label)}\n`;
  let now;
  try {
    now = fs.readFileSync(nameOf(dir), 'utf8');
  } catch {}
  if (now !== text) write(nameOf(dir), text);
}

function addTo({ dir, label }) {
  const { value, style } = read(dir);
  if ('statusLine' in value && !isOurs(value.statusLine)) return;
  writeName(dir, label);
  if (value.statusLine && value.statusLine.command === COMMAND) return;
  write(settingsOf(dir), formatSettings({ ...value, statusLine: { type: 'command', command: COMMAND } }, style));
}

/** Takes our status line and the name out of one account folder. Everything else stays. */
function removeFrom(dir) {
  if (stateOf(dir) === 'ours') {
    const { value, style } = read(dir);
    delete value.statusLine;
    write(settingsOf(dir), formatSettings(value, style));
  }
  fs.rmSync(nameOf(dir), { force: true });
}

/** Accounts whose folder exists, each folder once. accounts: [{ label, dir, signedIn }] */
function usable(accounts) {
  const seen = new Set();
  return accounts.filter(({ dir }) => {
    let real;
    try {
      real = fs.realpathSync(dir);
    } catch {
      return false;
    }
    return !seen.has(real) && !!seen.add(real);
  });
}

/** Runs `change` for each account; one that fails never stops the others. Returns the accounts that failed. */
const each = (accounts, change) =>
  accounts.filter((a) => {
    try {
      change(a);
      return false;
    } catch {
      return true;
    }
  });

function createClaudeName({ home, platform = process.platform }) {
  const offFile = path.join(home, OFF_FILE);
  const supported = platform !== 'win32';
  const isOn = () => supported && !fs.existsSync(offFile);

  /** What ticking would do: the accounts that get the name, and those left as they are. */
  function plan(accounts) {
    const by = { add: [], own: [], unreadable: [] };
    for (const a of usable(accounts)) {
      const s = stateOf(a.dir);
      by[s === 'own' || s === 'unreadable' ? s : 'add'].push(a);
    }
    return by;
  }

  /** On every refresh, while on: accounts without it yet, and renamed accounts. */
  function sync(accounts) {
    if (!isOn()) return;
    each(usable(accounts), (a) => {
      const s = stateOf(a.dir);
      if (s === 'ours' || (s === 'none' && a.signedIn && !fs.existsSync(nameOf(a.dir)))) addTo(a);
    });
  }

  return {
    supported,
    isOn,
    plan,
    sync,
    /** Ticking and unticking. The choice is saved first, so another window never adds the name back. */
    add(accounts) {
      if (!supported) return [];
      fs.rmSync(offFile, { force: true });
      return each(plan(accounts).add, addTo);
    },
    remove(accounts) {
      if (supported) fs.writeFileSync(offFile, '', { mode: 0o600 });
      return each(usable(accounts), (a) => removeFrom(a.dir));
    },
  };
}

module.exports = { createClaudeName, removeFrom, stateOf, NAME_FILE, OFF_FILE, COMMAND };
