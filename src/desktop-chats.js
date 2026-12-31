// Which account a Claude desktop app chat belongs to. The app saves every account's chats in the shared ~/.claude folder,
// but keeps its own list of them per account: <app folder>/claude-code-sessions/<account id>/<organization id>/*.json.
// Only the account id (the folder's name) and each chat's session id are used: no titles, no text. Read only.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

/** The app's sessions say so in each line ("entrypoint"). */
const DESKTOP_ENTRY = 'claude-desktop';
const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

function appFolder() {
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Claude');
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Claude');
}

const folders = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
};

/** { of(sessionId, cwd): the account id, or '' when it isn't known; has(account): has chats in the app }. */
function readOwners(root = appFolder()) {
  const bySession = new Map();
  const accounts = new Set();
  const list = path.join(root, 'claude-code-sessions');
  for (const account of folders(list).filter((n) => UUID.test(n))) {
    for (const org of folders(path.join(list, account))) {
      const dir = path.join(list, account, org);
      let files = [];
      try {
        files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
      } catch {
        /* gone meanwhile */
      }
      for (const f of files) {
        try {
          const id = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).cliSessionId;
          if (typeof id !== 'string' || !id) continue;
          bySession.set(id, account);
          accounts.add(account);
        } catch {
          /* not a chat, or being written */
        }
      }
    }
  }
  const only = accounts.size === 1 ? [...accounts][0] : '';
  return {
    any: accounts.size > 0,
    has: (account) => accounts.has(account),
    of(sessionId, cwd = '') {
      if (bySession.has(sessionId)) return bySession.get(sessionId);
      // The app's own folder for a chat without a project has the account id in its path.
      const m = /[\\/]scratch-workspaces[\\/]([0-9a-f-]{36})[\\/]/i.exec(cwd);
      // A chat that is no longer in the list: certain only while a single account ever used the app for chats.
      return m ? m[1] : only;
    },
  };
}

/** The chat a session file belongs to: projects/<folder>/<id>.jsonl, or …/<id>/subagents/<agent>.jsonl. */
function sessionOf(file) {
  const parts = file.split(/[\\/]/);
  return (parts[parts.lastIndexOf('projects') + 2] || '').replace(/\.jsonl$/, '');
}

/**
 * Does a line of a session file count for the account a source was made for? Every reader of session files asks this.
 * Source: { folder, only?, skip?, known?, owners?, accountUuid? }. A desktop app chat goes to the account the app lists
 * it for; without that, only/skip (which apps' lines to take or leave) decide. known: take only listed chats.
 * Returns { mine, guess }: guess is true for a desktop app chat placed without the app's list.
 */
function belongs(src, entry, file, cwd) {
  const desktop = entry === DESKTOP_ENTRY;
  const owner = desktop && src.owners && src.accountUuid ? src.owners.of(sessionOf(file), cwd) : '';
  if (owner) return { mine: owner === src.accountUuid, guess: false };
  const mine = !src.known && (!src.only || src.only.includes(entry)) && !(src.skip && src.skip.includes(entry));
  return { mine, guess: desktop };
}

/** The app that last wrote to a session file ('claude-desktop', 'cli', …), or '' when its lines don't say. Reads only the file's ends. */
function entryOf(file, size = 256 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const end = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, end));
    for (const from of [end - buf.length, 0]) {
      const text = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, from));
      const all = [...text.matchAll(/"entrypoint":"([\w-]+)"/g)];
      if (all.length) return all[all.length - 1][1];
    }
  } catch {
    /* gone meanwhile */
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return '';
}

module.exports = { sessionOf, readOwners, belongs, entryOf, appFolder, DESKTOP_ENTRY };
