// The terminal line: the setup file is changed by one line only, the prompt shows branch and account in real zsh and
// bash, nothing in a name or branch is run, and Open terminal uses the card's account. POSIX only. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const { spawnSync } = require('child_process');
const { createTerminalLine, lineVars, shellKind } = require('../src/terminal-line');
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tl-')));
const newHome = () => fs.mkdtempSync(path.join(T, 'home-'));
const make = (home, shell, platform = 'darwin', env = {}) => createTerminalLine({ home, env, platform, shell: () => shell });
const LINE = '[ -r ~/.claude-multi-account-prompt.zsh ] && . ~/.claude-multi-account-prompt.zsh';

// 1. Adding and removing: every other byte stays, the file keeps its mode and its link.
{
  const h = newHome(), rc = path.join(h, '.zshrc'), t = make(h, '/bin/zsh');
  const before = Buffer.concat([Buffer.from('# mine\nalias x=1\n# '), Buffer.from([0xff, 0xe9]), Buffer.from('\n')]);
  fs.mkdirSync(path.join(h, 'dotfiles'));
  const real = path.join(h, 'dotfiles', 'zshrc');
  fs.writeFileSync(real, before); fs.chmodSync(real, 0o600); fs.symlinkSync(real, rc);
  assert.strictEqual(t.status().on, false);
  assert.strictEqual(t.status().file, '~/.zshrc');
  t.add(); t.add();
  assert.ok(fs.readFileSync(rc).equals(Buffer.concat([before, Buffer.from(LINE + '\n')])), 'one line, added once');
  assert.strictEqual(t.status().on, true);
  assert.ok(fs.lstatSync(rc).isSymbolicLink(), 'a linked file keeps its link');
  assert.strictEqual(fs.statSync(real).mode & 0o777, 0o600, 'and its mode');
  t.remove();
  assert.ok(fs.readFileSync(rc).equals(before), 'removing gives the file back byte for byte');
  assert.ok(!fs.existsSync(path.join(h, '.claude-multi-account-prompt.zsh')), 'the script is gone');
  assert.deepStrictEqual(fs.readdirSync(path.join(h, 'dotfiles')), ['zshrc'], 'no temporary file is left');
  console.log('PASS the setup file: one line added once, removed again, everything else byte for byte');
}
// 2. Which file: bash on a Mac uses the profile file that exists; Linux uses .bashrc; other shells are not supported.
{
  const h = newHome();
  assert.strictEqual(make(h, '/bin/bash').status().file, '~/.bash_profile');
  fs.writeFileSync(path.join(h, '.profile'), '');
  assert.strictEqual(make(h, '/bin/bash').status().file, '~/.profile', 'a new .bash_profile would hide .profile');
  assert.strictEqual(make(h, '/usr/bin/bash', 'linux').status().file, '~/.bashrc');
  assert.strictEqual(make(h, '/bin/zsh', 'darwin', { USER_ZDOTDIR: path.join(h, 'z'), ZDOTDIR: '/tmp/vscode-zsh' }).status().file, '~/z/.zshrc');
  assert.strictEqual(make(h, '/bin/zsh', 'darwin', { ZDOTDIR: '/tmp/vscode-zsh' }).status().file, '~/.zshrc');
  const fish = make(h, '/opt/homebrew/bin/fish');
  assert.deepStrictEqual([fish.status().supported, fish.status().on, fish.status().shell], [false, false, 'fish']);
  fish.add();
  assert.deepStrictEqual(fs.readdirSync(h), ['.profile'], 'nothing is written for another shell');
  assert.strictEqual(shellKind('C:\\Windows\\System32\\bash.exe'), '');
  assert.strictEqual(shellKind('C:\\Program Files\\Git\\bin\\bash.exe'), 'bash');
  console.log('PASS the right setup file for each shell; other shells are left alone');
}

// 3. The prompt, in the real shells.
const repo = path.join(T, 'billing-api');
fs.mkdirSync(path.join(repo, '.git'), { recursive: true }); fs.mkdirSync(path.join(repo, 'src'));
const head = (s) => fs.writeFileSync(path.join(repo, '.git', 'HEAD'), s);
head('ref: refs/heads/main\n');
const tree = path.join(T, 'tree'); fs.mkdirSync(tree);
fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'tree'), { recursive: true });
fs.writeFileSync(path.join(repo, '.git', 'worktrees', 'tree', 'HEAD'), 'ref: refs/heads/feature/x\n');
fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'tree')}\n`);
const plain = path.join(T, 'plain'); fs.mkdirSync(plain);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '').replace(/%[{}]/g, '').replace(/[\x01\x02]/g, '');
const has = (sh) => spawnSync(sh, ['-c', 'exit 0']).status === 0;

/** Runs the setup file, then the hooks and the prompt as an interactive shell would. `after` runs before a second prompt. */
function prompt(kind, { rc, cwd = repo, vars = lineVars('Personal', '/h/.claude-p'), dir = '/h/.claude-p', after = ':' }) {
  const h = newHome();
  const t = createTerminalLine({ home: h, env: {}, platform: 'linux', shell: () => `/bin/${kind}` });
  fs.writeFileSync(path.join(h, `.${kind}rc`), rc + '\n');
  t.add();
  const file = path.join(h, 'run');
  // zsh: the setup file, then the hooks and the prompt as they run before a line.
  fs.writeFileSync(file, `. ~/.zshrc\n_go() { local f; for f in $precmd_functions; do $f; done }\n_go; ${after}\n_go; _go\nprint -rn -- "<<$(print -rP -- "$PROMPT")>>"\n`);
  const env = { HOME: h, PATH: process.env.PATH, TERM: 'xterm-256color', LC_ALL: 'en_US.UTF-8', ...vars, ...(dir ? { CLAUDE_CONFIG_DIR: dir } : {}) };
  if (kind === 'zsh') {
    const r = spawnSync('zsh', ['-f', '-i', '-c', `. ${file}`], { cwd, env, encoding: 'utf8', timeout: 20000 });
    const m = /<<([\s\S]*)>>/.exec(r.stdout);
    assert.ok(m, r.stdout + r.stderr);
    return strip(m[1]);
  }
  // An interactive bash prints its prompts to stderr: the one after the last @@ is the one to check.
  const r = spawnSync('bash', ['--noprofile', '--rcfile', path.join(h, '.bashrc'), '-i'], { cwd, env, input: `${after}\nprintf @@ >&2\nexit\n`, encoding: 'utf8', timeout: 20000 });
  assert.ok(r.stderr.includes('@@'), r.stderr);
  return strip(r.stderr.split('@@').pop().replace(/^ >&2\r?\n/, '')).replace(/(exit\s*)+$/, '');
}

const STOCK = "PROMPT='%n@%m %1~ %# '";
if (has('zsh')) {
  const z = (o) => prompt('zsh', { rc: STOCK, ...o });
  assert.strictEqual(z({}), 'billing-api (main) [Personal] % ');
  assert.strictEqual(z({ cwd: path.join(repo, 'src') }), 'billing-api/src (main) [Personal] % ');
  assert.strictEqual(z({ cwd: tree }), 'tree (feature/x) [Personal] % ');
  assert.strictEqual(z({ cwd: plain }), 'plain [Personal] % ');
  assert.strictEqual(z({ dir: '', vars: lineVars('Default', '') }), 'billing-api (main) [Default] % ', 'the default folder');
  assert.strictEqual(z({ dir: '/other' }), 'billing-api (main) % ', 'another folder set by hand: no account');
  assert.match(z({ vars: {} }), /^\S+@\S+ billing-api % $/, 'a terminal outside VS Code is unchanged');
  assert.strictEqual(z({ rc: "PROMPT='%1~ $ '" }), 'billing-api (main) [Personal] $ ');
  assert.strictEqual(z({ rc: "PROMPT='%1~ > '" }), '(main) [Personal] billing-api > ');
  assert.strictEqual(z({ rc: "setopt prompt_subst\ngit_info() { echo '(main)' }\nPROMPT='%1~ $(git_info) %# '" }), 'billing-api (main) [Personal] % ', 'the branch is not shown twice');
  assert.strictEqual(z({ rc: "mine() { PROMPT='%1~ %# ' }\nprecmd_functions+=(mine)" }), 'billing-api (main) [Personal] % ', 'a prompt set again on every line');
  assert.strictEqual(z({ after: 'PS1="(venv) $PS1"' }), '(venv) billing-api (main) [Personal] % ', 'a Python environment');
  assert.strictEqual(z({ after: 'old=$PS1; PS1="(venv) $PS1"; _go; PS1=$old' }), 'billing-api (main) [Personal] % ');
  console.log('PASS zsh: branch and account on every line; own prompts, worktrees and Python environments keep working');
} else console.log('SKIP zsh is not installed');

const b = (o) => prompt('bash', { rc: "PS1='\\W \\$ '", ...o });
assert.strictEqual(b({}), 'billing-api (main) [Personal] $ ');
assert.strictEqual(b({ cwd: tree }), 'tree (feature/x) [Personal] $ ');
assert.strictEqual(b({ cwd: plain }), 'plain [Personal] $ ');
assert.strictEqual(b({ dir: '/other' }), 'billing-api (main) $ ');
assert.strictEqual(b({ vars: {} }), 'billing-api $ ');
assert.strictEqual(b({ rc: "PS1='\\W \\$ '\nPROMPT_COMMAND='true;'" }), 'billing-api (main) [Personal] $ ');
assert.strictEqual(b({ after: 'PS1="(venv) $PS1"' }), '(venv) billing-api (main) [Personal] $ ');
console.log('PASS bash: branch and account on every line');

// 4. A branch, folder or account name that looks like a command is only shown.
{
  const hit = path.join(T, 'hit');
  const evil = `$(touch\${IFS}${hit})\`touch\${IFS}${hit}\`%F{red}!!`;
  head(`ref: refs/heads/${evil}\n`);
  const odd = path.join(T, '$(touch hit2)%n'); fs.mkdirSync(path.join(odd, '.git'), { recursive: true });
  fs.writeFileSync(path.join(odd, '.git', 'HEAD'), 'ref: refs/heads/a\n');
  const vars = lineVars('$(id)', '/h/.claude-p');
  if (has('zsh')) {
    assert.strictEqual(prompt('zsh', { rc: `setopt prompt_subst prompt_bang\n${STOCK}`, vars }), `billing-api (${evil}) [$(id)] % `);
    assert.strictEqual(prompt('zsh', { rc: `setopt prompt_subst\n${STOCK}`, cwd: odd }), '$(touch hit2)%n (a) [Personal] % ');
  }
  assert.strictEqual(b({ vars }), `billing-api (${evil}) [$(id)] $ `);
  assert.ok(!fs.existsSync(hit) && !fs.existsSync(path.join(odd, 'hit2')), 'nothing was run');
  console.log('PASS names that look like commands are shown, never run');
}

// 5. The extension: the question, and the button's terminal.
const HOME = newHome(); process.env.HOME = HOME; process.env.VSCODE_IPC_HOOK = 'x'; process.env.ELECTRON_RUN_AS_NODE = '1'; delete process.env.ZDOTDIR; delete process.env.USER_ZDOTDIR;
const asked = [], opened = [], ready = new Set(), closed = new Set(), on = (set, f) => (set.add(f), { dispose: () => set.delete(f) });
const fire = (set, e) => [...set].forEach((f) => f(e));
const BIN = path.join(T, "it's bin"); fs.mkdirSync(BIN); fs.writeFileSync(path.join(BIN, 'claude'), '#!/bin/sh\n', { mode: 0o755 });
const PATH0 = process.env.PATH; process.env.PATH = `${BIN}${path.delimiter}${PATH0}`;
 let answer;
const stub = {
  version: '1.0.0', env: { shell: '/bin/zsh' },
  workspace: { isTrusted: true, workspaceFolders: [{ uri: { fsPath: repo } }], getConfiguration: (s) => ({ get: () => undefined, inspect: (k) => (s === 'claudeCode' ? { globalValue: [{ name: 'CLAUDE_CONFIG_DIR', value: path.join(HOME, '.claude-w') }] } : s === 'terminal.integrated' && k.startsWith('env.') ? { globalValue: { MINE: '1', CLAUDE_CONFIG_DIR: '/bad' }, workspaceValue: { PROJECT: '1' } } : {}) }) },
  window: { state: { focused: true }, showInformationMessage: (m, o, ...btn) => (asked.push([m, o, btn]), Promise.resolve(answer)), showErrorMessage: (m) => { throw new Error(m); }, createTerminal: (o) => (opened.push(o), (o.term = { show: () => (o.shown = true), sendText: (s) => (o.typed = s) })), onDidChangeTerminalShellIntegration: (f) => on(ready, f), onDidCloseTerminal: (f) => on(closed, f) },
  extensions: { getExtension: () => undefined }, commands: { executeCommand: () => Promise.resolve() },
};
const load = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? stub : load.call(this, r, ...a); };
const SRC = path.join(__dirname, '..', 'src', 'extension.js');
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC));
m._compile(fs.readFileSync(SRC, 'utf8') + '\nmodule.exports.__t = { openTerminal, setTerminalLine, terminalLine, getAccounts, claudeCommand, setRefreshAll: (f) => { refreshAll = f; } };', SRC);
const t = m.exports.__t; t.setRefreshAll(() => {});
(async () => {
  const rc = path.join(HOME, '.zshrc'); fs.writeFileSync(rc, 'alias a=b\n');
  await t.setTerminalLine(true);
  assert.strictEqual(asked[0][0], 'Add one line to ~/.zshrc?');
  assert.ok(asked[0][1].modal && asked[0][1].detail.includes(LINE), 'the question shows the exact line');
  assert.strictEqual(fs.readFileSync(rc, 'utf8'), 'alias a=b\n', 'Cancel changes nothing');
  answer = 'Add line'; await t.setTerminalLine(true);
  assert.strictEqual(fs.readFileSync(rc, 'utf8'), `alias a=b\n${LINE}\n`);
  await t.setTerminalLine(false);
  assert.strictEqual(asked.length, 2, 'unticking does not ask');
  assert.strictEqual(fs.readFileSync(rc, 'utf8'), 'alias a=b\n');
  console.log('PASS ticking asks first and shows the line; Cancel changes nothing; unticking removes it');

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
