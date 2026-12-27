'use strict';
// Start new chats in, for the Claude Code panel: the VS Code setting follows the account in use, and a person's own value stays.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createPanelMode } = require('../src/panel-mode');
const { createClaudeSettingsSection } = require('../src/claude-settings-section');
const { createModelGuide } = require('../src/model-guide');

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-mode-'));
  const mem = new Map();
  const state = { get: (k) => mem.get(k), update: async (k, v) => void mem.set(k, v) };
  const make = (id) => ({ id, label: id, folder: path.join(tmp, id) });
  const work = make('work'), side = make('side');
  const mode = (acc, defaultMode) => (fs.mkdirSync(acc.folder, { recursive: true }), fs.writeFileSync(path.join(acc.folder, 'settings.json'), JSON.stringify({ permissions: { defaultMode } })));
  let setting = '', active = work, focused = true, writes = 0, fails = false;
  const p = createPanelMode({
    state, active: () => active, focused: () => focused, get: () => setting,
    set: async (v) => { if (fails) throw new Error('no'); writes++; setting = v || ''; },
  });

  // Nothing is written until the person picks a mode on the page.
  mode(work, 'plan');
  mode(side, 'acceptEdits');
  await p.sync();
  assert.deepStrictEqual([setting, writes], ['', 0]);
  assert.strictEqual(p.status('work', 'plan').use, 'Use Plan there too');
  assert.strictEqual(p.status('side', 'acceptEdits'), null, 'only for the account in use');
  await p.picked('work');
  assert.strictEqual(setting, 'plan');
  assert.strictEqual(p.status('work', 'plan'), null);
  await p.sync();
  assert.strictEqual(writes, 1, 'nothing to do, nothing written');

  // It follows the account in use.
  active = side;
  await p.sync();
  assert.strictEqual(setting, '', 'an account without a pick gives the panel back');
  await p.picked('side');
  assert.strictEqual(setting, 'acceptEdits');
  active = work;
  await p.sync();
  assert.strictEqual(setting, 'plan');
  for (const [m, want] of [['default', 'default'], ['auto', ''], ['plan', 'plan'], ['bypassPermissions', ''], ['constructor', ''], ['acceptEdits', 'acceptEdits'], [undefined, '']]) {
    mode(work, m);
    await p.sync();
    assert.strictEqual(setting, want, String(m));
  }
  assert(/pick Auto once/.test(p.status('work', 'auto').text) && p.status('work', undefined) === null);

  // A window in the background, an unreadable file and a refused write change nothing.
  mode(work, 'plan');
  focused = false;
  await p.sync();
  assert.strictEqual(setting, '');
  focused = true;
  fails = true;
  await p.sync();
  fails = false;
  await p.sync();
  assert.strictEqual(setting, 'plan', 'tried again');
  fs.writeFileSync(path.join(work.folder, 'settings.json'), '{ nope');
  await p.sync();
  assert.strictEqual(setting, 'plan');

  // A value set in VS Code stays, until the person says otherwise.
  mode(work, 'plan');
  setting = 'manual';
  await p.sync();
  await p.picked('work');
  active = side;
  await p.sync();
  assert.strictEqual(setting, 'manual', 'also after a switch');
  assert(/starts in Manual, as set in VS Code/.test(p.status('side', 'acceptEdits').text) && /Initial Permission Mode/.test(p.status('side', 'auto').text));
  await p.take('work');
  assert.strictEqual(setting, 'manual', 'not for another account');
  await p.take('side');
  assert.strictEqual(setting, 'acceptEdits');
  // Removed in VS Code's settings: it doesn't come back by itself, but a new pick counts.
  setting = '';
  await p.sync();
  assert.strictEqual(setting, '');
  setting = '';
  await p.picked('side');
  assert.strictEqual(setting, 'acceptEdits');
  setting = '';
  await p.picked('side');
  assert.strictEqual(setting, 'acceptEdits', 'a pick right after it was removed');
  const old = createPanelMode({ state, active: () => work, focused: () => true, get: () => null, set: async () => assert.fail('no such setting') });
  await old.picked('work');
  assert.strictEqual(old.status('work', 'plan'), null, 'an older Claude Code');
  console.log("PASS the panel's starting mode follows the account in use and never replaces a person's own value unasked");

  // ---------- the page ----------
  active = work;
  setting = '';
  mem.clear();
  mode(work, undefined);
  const section = createClaudeSettingsSection({
    watchMs: 0,
    guide: createModelGuide({ state, fetch: async () => ({ status: 404 }) }),
    host: { state, panelMode: p, projectFolder: () => '', managedDir: path.join(tmp, 'managed'), signedIn: () => false, changed() {}, run: async () => undefined },
  });
  let last;
  const dash = { load: async () => (last = await section.load(work)) };
  const say = (m) => section.onMessage(m, work, dash);
  const row = () => last.groups.flatMap((g) => g.rows).find((r) => r.id === 'mode');
  await dash.load();
  await say({ type: 'settings:set', id: 'mode', value: 'plan' });
  assert.deepStrictEqual([setting, row().value, row().panel], ['plan', 'plan', null]);
  await say({ type: 'settings:undo', id: last.note.id });
  assert.strictEqual(setting, '', 'Undo counts for the panel too');
  await say({ type: 'settings:setup', id: 'plan' });
  assert.strictEqual(setting, 'plan', 'Plan, then build starts in Plan there');
  await say({ type: 'settings:reset-all', scope: 'everyday' });
  assert.strictEqual(setting, '');
  setting = 'acceptEdits';
  await say({ type: 'settings:set', id: 'mode', value: 'plan' });
  assert.deepStrictEqual([setting, row().panel.use], ['acceptEdits', 'Use Plan there too']);
  await say({ type: 'settings:panel-mode' });
  assert.deepStrictEqual([setting, row().panel], ['plan', null]);
  await section.pending();
  section.dispose();
  console.log('PASS the page: a pick, a setup, Undo and Reset to default count for the panel too');

  // ---------- the extension: switching the account takes the setting along ----------
  const Module = require('module');
  process.env.HOME = tmp;
  const conf = { environmentVariables: [{ name: 'CLAUDE_CONFIG_DIR', value: work.folder }], initialPermissionMode: undefined };
  const order = [];
  const noop = () => ({ dispose() {} });
  const any = (known) => new Proxy(known, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' && /^on[A-Z]/.test(k) ? noop : k === 'then' ? undefined : noop) });
  const stub = any({
    ConfigurationTarget: { Global: 1, Workspace: 2 }, StatusBarAlignment: { Right: 2 }, ThemeColor: class {}, MarkdownString: class { appendText() { return this; } appendMarkdown() { return this; } },
    Uri: { file: (f) => ({ fsPath: f }), parse: (u) => u, joinPath: (u, ...x) => ({ fsPath: path.join(u.fsPath, ...x) }) },
    workspace: any({ isTrusted: true, workspaceFolders: [], getConfiguration: (sec) => ({
      get: () => undefined,
      inspect: (k) => (sec === 'claudeCode' ? { globalValue: conf[k] } : {}),
      update: async (k, v, target) => { assert.strictEqual(target, 1); order.push(k); conf[k] = v; },
    }) }),
    window: any({ state: { focused: true }, createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }), setStatusBarMessage() {}, showInformationMessage: async () => undefined, showWarningMessage: async () => undefined, showErrorMessage: async () => undefined }),
    commands: any({ executeCommand: async () => undefined }), env: any({}),
    extensions: any({ getExtension: (id) => (id === 'anthropic.claude-code' ? { extensionPath: path.join(tmp, 'claude-code'), packageJSON: { version: '9.9.9', contributes: { configuration: [{ properties: { 'claudeCode.initialPermissionMode': { type: 'string' } } }] } } } : undefined) }),
  });
  const orig = Module._load;
  Module._load = function (r, ...a) { return r === 'vscode' ? stub : orig.call(this, r, ...a); };
  const SRC = path.join(__dirname, '..', 'src', 'extension.js');
  const m = new Module(SRC, null);
  m.filename = SRC;
  m.paths = Module._nodeModulePaths(path.dirname(SRC));
  m._compile(`${fs.readFileSync(SRC, 'utf8')}\nmodule.exports.__t = { writeActive, getAccounts, panel: () => panelMode };`, SRC);
  const accounts = [{ id: 'work', label: 'Work', configDir: work.folder }, { id: 'side', label: 'Side', configDir: side.folder }];
  fs.writeFileSync(path.join(tmp, '.claude-multi-account.json'), JSON.stringify({ version: 1, accounts }));
  mode(work, 'plan');
  mode(side, 'acceptEdits');
  const memory = () => { const d = new Map(); return { get: (k, x) => (d.has(k) ? d.get(k) : x), update: async (k, v) => void d.set(k, v), keys: () => [...d.keys()], setKeysForSync() {} }; };
  m.exports.activate({ globalState: memory(), workspaceState: memory(), extensionUri: { fsPath: path.join(__dirname, '..') }, subscriptions: [], extension: { packageJSON: {} }, environmentVariableCollection: { replace() {}, delete() {} } });
  const t = m.exports.__t;
  await t.panel().sync();
  assert.strictEqual(conf.initialPermissionMode, undefined, 'nothing is written by starting');
  await t.panel().picked('work');
  await t.panel().picked('side');
  assert.strictEqual(conf.initialPermissionMode, 'plan');
  order.length = 0;
  await t.writeActive(t.getAccounts()[1]);
  assert.deepStrictEqual([conf.initialPermissionMode, order], ['acceptEdits', ['environmentVariables', 'initialPermissionMode']], 'done before the window reloads');
  console.log('PASS switching the account takes its starting mode along');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
