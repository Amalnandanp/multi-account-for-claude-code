// Open terminal uses the card's account and shows its name; the terminal line of older versions is taken out again
// without touching anything else. POSIX only. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const { spawnSync } = require('child_process');
const { removeOldLine } = require('../src/terminal-line');
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tl-')));
const newHome = () => fs.mkdtempSync(path.join(T, 'home-'));
const scriptIn = (h, kind) => path.join(h, `.claude-multi-account-prompt.${kind}`);
const LINE = (kind) => `[ -r ~/.claude-multi-account-prompt.${kind} ] && . ~/.claude-multi-account-prompt.${kind}`;
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');

// 1. The old line: every other byte stays, the file keeps its mode and its link, and nothing happens without the script.
{
  const h = newHome(), rc = path.join(h, '.zshrc'), real = path.join(h, 'dotfiles', 'zshrc');
  const before = Buffer.concat([Buffer.from('# mine\nalias x=1\n# '), Buffer.from([0xff, 0xe9]), Buffer.from('\n')]);
  const withLine = Buffer.concat([before, Buffer.from(LINE('zsh') + '\n')]);
  fs.mkdirSync(path.dirname(real));
  fs.writeFileSync(real, withLine); fs.chmodSync(real, 0o600); fs.symlinkSync(real, rc);
  removeOldLine({ home: h, env: {} });
  assert.ok(fs.readFileSync(rc).equals(withLine), 'no script: the setup file is left alone');
  fs.writeFileSync(scriptIn(h, 'zsh'), '');
  removeOldLine({ home: h, env: {} });
  assert.ok(fs.readFileSync(rc).equals(before), 'the file is back byte for byte');
  assert.ok(fs.lstatSync(rc).isSymbolicLink(), 'a linked file keeps its link');
  assert.strictEqual(fs.statSync(real).mode & 0o777, 0o600, 'and its mode');
  assert.ok(!fs.existsSync(scriptIn(h, 'zsh')), 'the script is gone');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(real)), ['zshrc'], 'no temporary file is left');

  const z = newHome(); fs.mkdirSync(path.join(z, 'z'));
  fs.writeFileSync(path.join(z, 'z', '.zshrc'), `a\n${LINE('zsh')}\nb\n`); fs.writeFileSync(scriptIn(z, 'zsh'), '');
  fs.writeFileSync(path.join(z, '.profile'), `a\r\n${LINE('bash')}\r\n`); fs.writeFileSync(scriptIn(z, 'bash'), '');
  removeOldLine({ home: z, env: { USER_ZDOTDIR: path.join(z, 'z'), ZDOTDIR: '/tmp/vscode-zsh' } });
  assert.strictEqual(fs.readFileSync(path.join(z, 'z', '.zshrc'), 'utf8'), 'a\nb\n');
  assert.strictEqual(fs.readFileSync(path.join(z, '.profile'), 'utf8'), 'a\r\n');
  assert.deepStrictEqual(fs.readdirSync(z).sort(), ['.profile', 'z'], 'no file is created');
  console.log('PASS the old terminal line is taken out, everything else byte for byte');
}

const repo = path.join(T, 'billing-api'); fs.mkdirSync(repo);
// 2. The button's terminal.
const HOME = newHome(); process.env.HOME = HOME; process.env.VSCODE_IPC_HOOK = 'x'; process.env.ELECTRON_RUN_AS_NODE = '1'; delete process.env.ZDOTDIR; delete process.env.USER_ZDOTDIR;
const opened = [], ready = new Set(), closed = new Set(), on = (set, f) => (set.add(f), { dispose: () => set.delete(f) });
const fire = (set, e) => [...set].forEach((f) => f(e));
const BIN = path.join(T, "it's bin"); fs.mkdirSync(BIN); fs.writeFileSync(path.join(BIN, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
const PATH0 = process.env.PATH; process.env.PATH = `${BIN}${path.delimiter}${PATH0}`;
const stub = {
  version: '1.0.0', env: { shell: '/bin/zsh' },
  workspace: { isTrusted: true, workspaceFolders: [{ uri: { fsPath: repo } }], getConfiguration: (s) => ({ get: () => undefined, inspect: (k) => (s === 'claudeCode' ? { globalValue: [{ name: 'CLAUDE_CONFIG_DIR', value: path.join(HOME, '.claude-w') }] } : s === 'terminal.integrated' && k.startsWith('env.') ? { globalValue: { MINE: '1', CLAUDE_CONFIG_DIR: '/bad' }, workspaceValue: { PROJECT: '1' } } : {}) }) },
  window: { state: { focused: true }, showInformationMessage: () => Promise.resolve(), showErrorMessage: (m) => { throw new Error(m); }, createTerminal: (o) => (opened.push(o), (o.term = { show: () => (o.shown = true), sendText: (s) => (o.typed = s) })), onDidChangeTerminalShellIntegration: (f) => on(ready, f), onDidCloseTerminal: (f) => on(closed, f) },
  extensions: { getExtension: () => undefined }, commands: { executeCommand: () => Promise.resolve() },
};
const load = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? stub : load.call(this, r, ...a); };
const SRC = path.join(__dirname, '..', 'src', 'extension.js');
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC));
m._compile(fs.readFileSync(SRC, 'utf8') + '\nmodule.exports.__t = { openTerminal, getAccounts, claudeCommand, setRefreshAll: (f) => { refreshAll = f; } };', SRC);
const t = m.exports.__t; t.setRefreshAll(() => {});
(async () => {
  const login = (d, email) => { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email, accountUuid: email } })); };
  const w = path.join(HOME, '.claude-w'), p = path.join(HOME, '.claude-p'); login(w, 'w@example.com'); login(p, 'p@example.com');
  fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'd@example.com', accountUuid: 'd' } }));
  fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts: [{ id: 'w', label: 'Work', configDir: w }, { id: 'p', label: 'Personal', configDir: p }, { id: 'd', label: 'Default', configDir: '' }, { id: 'o', label: 'Out', configDir: path.join(HOME, '.claude-o') }] }));
  const acc = (id) => t.getAccounts().find((a) => a.id === id);
  t.openTerminal(acc('p')); t.openTerminal(acc('d')); t.openTerminal(acc('o'));
  assert.strictEqual(opened.length, 2, 'a signed-out account opens nothing');
  const [o, d] = opened;
  assert.deepStrictEqual([o.name, o.strictEnv, o.shown, o.cwd.fsPath, o.env.CLAUDE_CONFIG_DIR, o.env.ACCOUNT_HUB_NAME, o.env.MINE], ['Personal', true, true, repo, p, 'Personal', '1']);
  assert.ok(!('PROJECT' in o.env) && !('VSCODE_IPC_HOOK' in o.env) && !('ELECTRON_RUN_AS_NODE' in o.env) && o.env.PATH, 'a clean, complete environment');
  assert.ok(!('CLAUDE_CONFIG_DIR' in d.env), 'the default account has no folder set');
  console.log('PASS Open terminal uses the account of its card, not the active one');

  // Claude starts by itself, once: when the shell is ready, or after a few seconds when VS Code can't tell.
  let ran = [];
  const shellIntegration = { executeCommand: (c) => ran.push(c) };
  fire(ready, { terminal: {}, shellIntegration });
  assert.deepStrictEqual(ran, [], 'another terminal getting ready runs nothing');
  fire(ready, { terminal: o.term, shellIntegration }); fire(ready, { terminal: o.term, shellIntegration });
  const FLAG = ' --settings ~/.claude-multi-account-status.json';
  assert.deepStrictEqual(ran, ['claude' + FLAG], 'started once');
  const status = JSON.parse(fs.readFileSync(path.join(HOME, '.claude-multi-account-status.json'), 'utf8')).statusLine;
  const shown = spawnSync('/bin/sh', ['-c', status.command], { env: { ACCOUNT_HUB_NAME: '$(id) %s' }, encoding: 'utf8' }).stdout;
  assert.strictEqual(strip(shown), '[$(id) %s]', 'Claude shows the name, as text');
  const { statusArgs } = require('../src/terminal-line'), own = path.join(HOME, 'own.json');
  const args = (text) => (fs.writeFileSync(own, text), statusArgs({ home: HOME, settingsFiles: [own], platform: 'darwin' }));
  assert.deepStrictEqual([args('{}'), args('{"statusLine":{}}'), args('{bad')], [FLAG, '', ''], 'your own status line is never hidden');
  t.openTerminal(acc('p')); fire(closed, opened[2].term);
  await new Promise((r) => setTimeout(r, 3200));
  assert.deepStrictEqual([o.typed, d.typed, opened[2].typed], [undefined, 'claude' + FLAG, undefined], 'typed only where the shell never reported in; nothing after closing');
  assert.strictEqual(ready.size + closed.size, 0, 'no listener is left');
  process.env.PATH = PATH0.split(path.delimiter).filter((x) => !fs.existsSync(path.join(x, 'claude'))).join(path.delimiter);
  fs.mkdirSync(path.join(HOME, '.local', 'bin'), { recursive: true }); fs.copyFileSync(path.join(BIN, 'claude'), path.join(HOME, '.local', 'bin', 'claude'));
  assert.strictEqual(t.claudeCommand(), `'${path.join(HOME, '.local', 'bin', 'claude')}'`, 'claude not on PATH: its full path');
  console.log('PASS Open terminal starts Claude by itself, once, also when claude is not on PATH');
  fs.rmSync(T, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
