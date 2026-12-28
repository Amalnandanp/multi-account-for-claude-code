// Refresh in the dashboard's Skills brings an account's claude.ai skills and plugins up to date on this computer. Claude
// Code downloads them when a session starts, so this starts one that ends at once: `claude -p /context` is answered by the CLI itself (no
// model call, nothing used from your limits). Safe mode would skip the sync, so hooks and MCP servers are turned off
// one by one instead; the caller runs it in a new empty folder, with the account's own settings only. Run: npm test
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { syncedBucket } = require('./skills');

const ARGS = ['-p', '/context', '--output-format', 'json', '--setting-sources', 'user', '--strict-mcp-config', '--no-session-persistence'];
/** Written to a file for --settings: JSON on a command line doesn't survive a Windows shell. */
const SETTINGS = { disableAllHooks: true };
/** Claude Code waits for the skill list before it answers. */
const ENV = { CLAUDE_CODE_SYNC_SKILLS: '1' };
const TIMEOUT = 45000;
const DONE = '.last-complete-round';

const mtime = (f) => fs.promises.stat(f).then((s) => s.mtimeMs, () => 0);
/** This account's synced folder of one kind ('skills' or 'plugins'), or null. */
function bucketOf(kind, { configDir, accountUuid, home = os.homedir() }) {
  const root = configDir ? configDir.replace(/^~(?=$|[\\/])/, home) : path.join(home, '.claude');
  return syncedBucket(path.join(root, kind, 'synced'), accountUuid);
}

/**
 * When this account last synced (ms), 0 for never. Plugins count first: they hold the person's uploads and are synced
 * every time, while Claude Code leaves Anthropic's own skills alone when it looked at them a short while ago.
 */
async function lastSync(where) {
  for (const kind of ['plugins', 'skills']) {
    const bucket = await bucketOf(kind, where);
    const at = bucket ? (await mtime(path.join(bucket, DONE))) || (await mtime(path.join(bucket, 'manifest.json'))) : 0;
    if (at) return at;
  }
  return 0;
}

/** When the last plugin sync was completed: Claude Code removes this file as a sync starts and writes it at the end. */
async function completed(where) {
  const bucket = await bucketOf('plugins', where);
  return bucket ? mtime(path.join(bucket, DONE)) : 0;
}

/**
 * Runs one sync, and once more when the first run ended before it was complete. run(args, { settings, env, timeout })
 * starts `claude`. Resolves '' when it finished, else why not: 'no-claude', 'failed' (claude ended with an error) or
 * 'not-synced' (it ran, but no sync was completed).
 */
async function sync(run, where) {
  const before = await completed(where);
  for (let again = false; ; again = true) {
    const r = await run(ARGS, { settings: SETTINGS, env: ENV, timeout: TIMEOUT });
    if (!r) return 'no-claude';
    if ((await completed(where)) > before) return '';
    if (r.code !== 0) return 'failed';
    if (again) return 'not-synced';
  }
}

module.exports = { ARGS, SETTINGS, ENV, lastSync, sync };
