// The account in every Claude terminal: asks first, changes only the status line in each account's settings, keeps the
// user's own status line, follows renames and new accounts, and comes out again. POSIX only. Run: npm test
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const { spawnSync } = require('child_process');
const { createClaudeName, NAME_FILE, COMMAND } = require('../src/claude-name');
const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cn-')));
const HOME = path.join(T, 'home'); fs.mkdirSync(HOME);
const dir = (n, settings) => { const d = path.join(HOME, n); fs.mkdirSync(d, { recursive: true }); if (settings !== undefined) fs.writeFileSync(path.join(d, 'settings.json'), settings); return d; };
const text = (d) => fs.readFileSync(path.join(d, 'settings.json'), 'utf8');
const name = (d) => (fs.existsSync(path.join(d, NAME_FILE)) ? fs.readFileSync(path.join(d, NAME_FILE), 'utf8') : null);
const acc = (label, d, signedIn = true) => ({ label, dir: d, signedIn });
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const run = (env) => strip(spawnSync('/bin/sh', ['-c', COMMAND], { env, input: '{"model":{}}', encoding: 'utf8' }).stdout);
const c = createClaudeName({ platform: 'darwin' });

// 1. Adding and removing.
{
  const before = '{\r\n\t"model": "opus é",\r\n\t"env": {\r\n\t\t"A": "1"\r\n\t}\r\n}\r\n';
  const a = dir('a'), linked = path.join(T, 'dot.json');
  fs.writeFileSync(linked, before); fs.chmodSync(linked, 0o640); fs.symlinkSync(linked, path.join(a, 'settings.json'));
  const OWN = '{"statusLine":{"type":"command","command":"mine"}}', BAD = '{"model": // note\n}';
  const own = dir('own', OWN), bad = dir('bad', BAD), none = dir('none');
  const all = [acc('Work', a), acc('Own', own), acc('Bad', bad), acc('None', none), acc('Same', a), acc('Gone', path.join(HOME, 'gone'))];
  assert.strictEqual(c.isOn(all), false);
  c.sync(all); assert.strictEqual(text(a), before, 'off: a refresh changes nothing');
  assert.deepStrictEqual(Object.values(c.plan(all)).map((l) => l.map((x) => x.label)), [['Work', 'None'], ['Own'], ['Bad']]);
  assert.deepStrictEqual(c.add(all), []);
  assert.strictEqual(c.isOn(all), true);
  assert.deepStrictEqual(JSON.parse(text(a)), { model: 'opus é', env: { A: '1' }, statusLine: { type: 'command', command: COMMAND } });
  assert.deepStrictEqual([fs.lstatSync(path.join(a, 'settings.json')).isSymbolicLink(), fs.statSync(linked).mode & 0o777], [true, 0o640]);
  assert.strictEqual(name(a), 'Work\n', 'a shared folder has the first account\'s name');
  assert.ok(!fs.existsSync(path.join(HOME, 'gone')), 'no folder is made');
  c.remove(all);
  assert.strictEqual(text(a), before, 'removing gives the same file back');
  assert.deepStrictEqual([text(own), text(bad), name(a), name(own), name(none)], [OWN, BAD, null, null, null]);
  assert.deepStrictEqual(fs.readdirSync(a), ['settings.json'], 'no temporary file is left');
  const w = createClaudeName({ platform: 'win32' });
  assert.deepStrictEqual([w.supported, w.add(all), w.isOn(all), text(a)], [false, [], false, before], 'Windows is left alone');
  console.log('PASS only the status line is added and removed; your own status line and unreadable files are kept');
}
// 2. Renames, new accounts, and a status line taken out by hand.
{
  const a = dir('r1', '{}'), b = dir('r2'), s = dir('r3');
  c.add([acc('One', a)]);
  c.sync([acc('Renamed', a), acc('New', b), acc('Signed out', s, false)]);
  assert.deepStrictEqual([name(a), name(b), name(s), fs.readdirSync(s)], ['Renamed\n', 'New\n', null, []]);
  fs.writeFileSync(path.join(b, 'settings.json'), '{}');
  c.sync([acc('Renamed', a), acc('New', b)]);
  assert.strictEqual(text(b), '{}', 'taken out by hand: it stays out');
  c.add([acc('Renamed', a), acc('New', b)]);
  assert.deepStrictEqual(c.remove([acc('Renamed', a), acc('New', b)]), []);
  assert.deepStrictEqual([c.isOn([acc('Renamed', a), acc('New', b)]), name(b)], [false, null]);
  console.log('PASS renames and new accounts follow; an account you took it out of is left alone');
}
// 3. What Claude shows: the account of the folder in use, as text.
{
  const a = dir('s1'), d = dir('.claude'), hit = path.join(T, 'hit');
  c.add([acc('Personal', a), acc(`$(touch ${hit.slice(0, 5)})\`id\`%s`, d)]);
  assert.strictEqual(run({ HOME, CLAUDE_CONFIG_DIR: a }), '[Personal]');
  assert.strictEqual(run({ HOME }), `[$(touch ${hit.slice(0, 5)})\`id\`%s]`, 'the default folder; a name is never run');
  assert.strictEqual(run({ HOME, CLAUDE_CONFIG_DIR: path.join(HOME, 'gone'), n: 'x' }), '', 'no name: nothing');
  c.remove([acc('', a), acc('', d)]); fs.rmSync(d, { recursive: true });
  console.log('PASS Claude shows the name of the account in use, never runs it');
}

// 4. The extension: the question.
process.env.HOME = HOME;
const asked = [], errors = []; let answer;
const stub = {
  version: '1.0.0', env: { shell: '/bin/zsh' },
  workspace: { isTrusted: true, workspaceFolders: [], getConfiguration: () => ({ get: () => undefined, inspect: () => ({}) }) },
  window: { state: { focused: true }, showInformationMessage: (m, o, ...b) => (asked.push([m, o, b]), Promise.resolve(answer)), showErrorMessage: (m) => errors.push(m) },
  extensions: { getExtension: () => undefined }, commands: { executeCommand: () => Promise.resolve() },
};
const load = Module._load; Module._load = function (r, ...a) { return r === 'vscode' ? stub : load.call(this, r, ...a); };
const SRC = path.join(__dirname, '..', 'src', 'extension.js');
const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC));
m._compile(fs.readFileSync(SRC, 'utf8') + '\nmodule.exports.__t = { setClaudeName, removeAccount, getAccounts, setRefreshAll: (f) => { refreshAll = f; } };', SRC);
const t = m.exports.__t; t.setRefreshAll(() => {});
(async () => {
  const w = dir('.claude-w', '{}'), p = dir('.claude-p', '{"statusLine":{"command":"mine"}}'), o = dir('.claude-o', '{}');
  const store = (accounts) => fs.writeFileSync(path.join(HOME, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts }));
  store([{ id: 'w', label: 'Work', configDir: w }, { id: 'p', label: 'Personal', configDir: p }, { id: 'o', label: 'Other', configDir: o }]);
  await t.setClaudeName(true);
  assert.ok(asked[0][1].modal && asked[0][1].detail.includes('folder of: Work, Other.') && asked[0][1].detail.includes('status line: Personal.'), asked[0][1].detail);
  assert.strictEqual(text(w), '{}', 'Cancel changes nothing');
  answer = 'Add name'; await t.setClaudeName(true);
  assert.deepStrictEqual([name(w), name(o), name(p)], ['Work\n', 'Other\n', null]);
  await t.removeAccount(t.getAccounts().find((a) => a.id === 'o'), false);
  assert.deepStrictEqual([JSON.parse(text(o)), name(o)], [{}, null], 'an account taken off the list loses it');
  await t.setClaudeName(false);
  assert.deepStrictEqual([asked.length, JSON.parse(text(w)), name(w), errors], [2, {}, null, []], 'unticking does not ask');
  store([{ id: 'p', label: 'Personal', configDir: p }]);
  await t.setClaudeName(true);
  assert.match(asked[2][0], /^Nothing was changed\. .*Personal\.$/);
  console.log('PASS ticking asks first and names the accounts; Cancel changes nothing; unticking removes it');
  fs.rmSync(T, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
