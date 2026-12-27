'use strict';
/**
 * Start new chats in, for the Claude Code panel. A terminal starts in `permissions.defaultMode` of the account's
 * settings.json. The panel looks at the VS Code User setting `claudeCode.initialPermissionMode` first and then at the mode
 * last picked in the panel, so the choice is written there too. That setting is one for all accounts: it follows the
 * account in use. Only a choice made on the Claude settings page is written, and a value somebody else wrote is never
 * replaced or removed unless the person says so (take()).
 */
const path = require('path');
const { readSettingsFile } = require('./skill-overrides');

const KEY = 'panelMode';
/** settings.json -> the panel's setting. Auto is not among its values, and modes without checks are never carried over. */
const TO_PANEL = { default: 'default', manual: 'default', acceptEdits: 'acceptEdits', plan: 'plan' };
const NAMES = { default: 'Manual', acceptEdits: 'Accept edits', plan: 'Plan', bypassPermissions: 'Bypass permissions' };
const same = (v) => (v === 'manual' ? 'default' : v || '');

/**
 * @param host { state (globalState), get(): the User value ('' when unset, null when Claude Code has no such setting),
 *   set(value | undefined), active(): { id, folder } | undefined, focused(): boolean }
 */
function createPanelMode(host) {
  let queue = Promise.resolve();
  const saved = () => ({ wrote: '', accounts: [], ...host.state.get(KEY) });
  const save = (next) => host.state.update(KEY, next);
  const wanted = (mode) => (Object.prototype.hasOwnProperty.call(TO_PANEL, mode) ? TO_PANEL[mode] : '');
  const run = (job) => (queue = queue.then(job).catch(() => {}));

  async function write(value) {
    const was = saved();
    // Remembered first, so another window that sees the new value knows it is ours.
    await save({ ...was, wrote: value });
    try {
      await host.set(value || undefined);
    } catch (e) {
      await save(was);
      throw e;
    }
  }
  async function follow(take) {
    const acc = host.active();
    const now = host.get();
    if (!acc || now === null || !host.focused()) return;
    const file = await readSettingsFile(path.join(acc.folder, 'settings.json'));
    const mode = ((file && file.value && file.value.permissions) || {}).defaultMode;
    let s = saved();
    if (take && !s.accounts.includes(acc.id)) await save((s = { ...s, accounts: [...s.accounts, acc.id] }));
    if (!take && s.wrote && same(now) !== s.wrote) {
      // Changed or removed in VS Code's settings since: that is the person's choice now.
      await save((s = { wrote: '', accounts: now ? s.accounts : s.accounts.filter((id) => id !== acc.id) }));
    }
    if (!take && now && !s.wrote) return;
    const want = s.accounts.includes(acc.id) ? wanted(mode) : '';
    if (want !== same(now)) await write(want);
  }

  return {
    /** Makes the panel's setting match the account in use. Only the window in front writes. */
    sync: () => run(() => follow(false)),
    /** The person picked a starting mode for this account on the page. */
    picked: (id) =>
      run(async () => {
        const s = saved();
        await save({ wrote: same(host.get()) === s.wrote ? s.wrote : '', accounts: [...s.accounts.filter((x) => x !== id), id] });
        await follow(false);
      }),
    /** The person asked for the panel to use the choice too, also over a value they set in VS Code. */
    take: (id) => run(() => ((host.active() || {}).id === id ? follow(true) : undefined)),
    /** What the page says about the panel, for the account in use: { text, use? } (use: the button's text), or null. */
    status(id, mode) {
      const now = host.get();
      if (now === null || (host.active() || {}).id !== id) return null;
      const want = wanted(mode);
      const theirs = now ? NAMES[same(now)] || now : '';
      if (want) {
        if (same(now) === want) return null;
        return { text: now ? `The Claude Code panel starts in ${theirs}, as set in VS Code.` : 'The Claude Code panel starts in the mode you last picked there.', use: `Use ${NAMES[want]} there too` };
      }
      if (now && same(now) !== saved().wrote) return { text: `The Claude Code panel starts in ${theirs}, as set in VS Code (Claude Code: Initial Permission Mode).` };
      if (mode === 'auto') return { text: 'For the Claude Code panel, also pick Auto once in the panel. New chats there then keep it.' };
      return null;
    },
  };
}

module.exports = { createPanelMode };
