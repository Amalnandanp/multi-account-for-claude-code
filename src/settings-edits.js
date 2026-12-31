// Changing an account's settings.json from the dashboard: one change at a time, with a note that says what happened and an
// Undo for the last one. Shared by the Claude settings and Rules & instructions sections. Run: npm test
'use strict';
const { SettingsFileError, updateSettingsFile } = require('./skill-overrides');

const FAIL = {
  'not-json': "The settings file isn't valid JSON, so nothing was changed. Open the file to fix it, then select Refresh.",
  'no-access': "The settings file can't be changed: this computer doesn't allow it.",
  'bad-value': 'The settings file has something unexpected in this place, so nothing was changed. Open the file to look at it.',
};
const READ_FAIL = {
  'not-json': "This account's settings file isn't valid JSON, so Claude Code can't read it either. Open the file to fix it, then select Refresh.",
  'no-access': "This account's settings file can't be read: this computer doesn't allow it.",
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function createSettingsEdits({ fileOf }) {
  /** account id -> { id, tone, text, undo? } */
  const notes = new Map();
  let noteId = 0;
  const say = (acc, tone, text, undo) => notes.set(acc.id, { id: ++noteId, tone, text, undo });

  /** Changes the file with edit(value) and keeps what it replaced, so it can be put back. `keys`: the top-level keys it may touch. */
  async function change(acc, keys, edit, done) {
    let before;
    let after;
    try {
      const r = await updateSettingsFile(fileOf(acc), (value) => {
        const next = edit(value);
        if (!next) return value;
        before = keys.map((k) => value[k]);
        after = keys.map((k) => next[k]);
        return next;
      });
      if (r.changed) say(acc, 'ok', done, { keys, before, after });
      return r.changed;
    } catch (e) {
      say(acc, 'error', FAIL[e instanceof SettingsFileError ? e.reason : e.message] || "The change couldn't be saved.");
      return false;
    }
  }

  async function undo(acc, id) {
    const n = notes.get(acc.id);
    if (!n || !n.undo || n.id !== id) return;
    const { keys, before, after } = n.undo;
    let moved = false;
    try {
      await updateSettingsFile(fileOf(acc), (value) => {
        moved = !same(keys.map((k) => value[k]), after);
        if (moved) return value;
        const next = { ...value };
        keys.forEach((k, i) => (before[i] === undefined ? delete next[k] : (next[k] = before[i])));
        return next;
      });
      say(acc, moved ? 'error' : 'ok', moved ? 'This setting changed again since, so it was left as it is.' : 'Undone.');
    } catch (e) {
      say(acc, 'error', FAIL[e.reason] || "The change couldn't be undone.");
    }
  }

  return {
    say,
    change,
    undo,
    /** The note as the page gets it, or null. */
    note(acc) {
      const n = notes.get(acc.id);
      return n ? { id: n.id, tone: n.tone, text: n.text, undo: !!n.undo } : null;
    },
    get: (acc) => notes.get(acc.id),
    close: (acc) => notes.delete(acc.id),
    clear: () => notes.clear(),
  };
}

module.exports = { FAIL, READ_FAIL, createSettingsEdits };
