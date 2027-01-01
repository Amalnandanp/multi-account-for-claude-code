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
  /** account id -> { id, tone, text, undo? }; undo: [{ file, keys, before, after }], one for each file the change wrote. */
  const notes = new Map();
  let noteId = 0;
  const say = (acc, tone, text, undo) => notes.set(acc.id, { id: ++noteId, tone, text, undo });

  /** Changes one settings file with edit(value). Returns what it replaced, for undo, or null when nothing changed. */
  async function writeFile(file, keys, edit) {
    let step = null;
    const r = await updateSettingsFile(file, (value) => {
      const next = edit(value);
      if (!next) return value;
      step = { file, keys, before: keys.map((k) => value[k]), after: keys.map((k) => next[k]) };
      return next;
    });
    return r.changed ? step : null;
  }
  const write = (acc, keys, edit) => writeFile(fileOf(acc), keys, edit);
  const whyNot = (e, other) => FAIL[e instanceof SettingsFileError ? e.reason : e.message] || other;

  /** The same with a note that says it was done and has Undo. `keys`: the top-level keys it may touch. */
  async function change(acc, keys, edit, done) {
    try {
      const step = await write(acc, keys, edit);
      if (step) say(acc, 'ok', done, [step]);
      return !!step;
    } catch (e) {
      say(acc, 'error', whyNot(e, "The change couldn't be saved."));
      return false;
    }
  }

  async function undo(acc, id) {
    const n = notes.get(acc.id);
    if (!n || !n.undo || n.id !== id) return;
    let left = 0;
    let failed = '';
    for (const { file, keys, before, after } of n.undo) {
      try {
        let moved = false;
        await updateSettingsFile(file, (value) => {
          moved = !same(keys.map((k) => value[k]), after);
          if (moved) return value;
          const next = { ...value };
          keys.forEach((k, i) => (before[i] === undefined ? delete next[k] : (next[k] = before[i])));
          return next;
        });
        if (moved) left++;
      } catch (e) {
        failed = whyNot(e, "The change couldn't be undone.");
      }
    }
    const some = n.undo.length > 1 ? 'Some of it changed again since and was left as it is.' : 'This setting changed again since, so it was left as it is.';
    say(acc, failed || left ? 'error' : 'ok', failed || (left ? some : 'Undone.'));
  }

  return {
    say,
    write,
    writeFile,
    whyNot,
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
