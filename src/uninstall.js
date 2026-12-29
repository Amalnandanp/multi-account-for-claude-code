// Run by VS Code (package.json, vscode:uninstall) after the extension is uninstalled: takes the account name's status
// line out of each account's Claude settings. Everything else in those files stays. No vscode module here.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { removeFrom } = require('./claude-name');

try {
  const home = os.homedir();
  const { accounts } = JSON.parse(fs.readFileSync(path.join(home, '.claude-multi-account.json'), 'utf8'));
  for (const { configDir } of accounts) {
    try {
      const dir = configDir ? String(configDir).replace(/^~(?=$|[\\/])/, home) : path.join(home, '.claude');
      if (path.isAbsolute(dir)) removeFrom(dir);
    } catch {
      // the other accounts still get cleaned
    }
  }
} catch {
  // no account list: nothing to take out
}
