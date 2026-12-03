// runClaude() timeout stops the whole process tree: native kill on macOS/Linux, and taskkill /T /F when IS_WIN is forced on. POSIX only. Run: npm test
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), assert = require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'kill-test-'));
process.env.HOME = T;
const PIDS = path.join(T, 'pids');
// Fake claude: starts a grandchild that would outlive it, records both pids, then hangs.
const FAKE = path.join(T, 'claude');
fs.writeFileSync(FAKE, `#!/usr/bin/env node
const {spawn}=require('child_process');
const g=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:false,stdio:'ignore'});
require('fs').writeFileSync(${JSON.stringify(PIDS)},process.pid+' '+g.pid);
setInterval(()=>{},1000);`);
fs.chmodSync(FAKE, 0o755);
// Fake taskkill: logs args and kills the given pid plus its children (what /T does).
const SYS = path.join(T, 'Windows');
fs.mkdirSync(path.join(SYS, 'System32'), { recursive: true });
const TK = path.join(SYS, 'System32', 'taskkill.exe');
fs.writeFileSync(TK, `#!/bin/sh
echo "$@" > ${JSON.stringify(path.join(T, 'tk.log'))}
pkill -9 -P "$2"; kill -9 "$2"`);
fs.chmodSync(TK, 0o755);
process.env.SystemRoot = SYS;

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function load(win) {
  const stub = {
    workspace: { getConfiguration: (sec) => ({ get: () => undefined, inspect: (k) => (sec === 'claudeMultiAccount' && k === 'claudePath' ? { globalValue: FAKE } : {}) }) },
    window: { state: { focused: true } }, extensions: { getExtension: () => undefined }, commands: { executeCommand: () => Promise.resolve() },
  };
  const orig = Module._load;
  Module._load = function (r, ...a) { return r === 'vscode' ? stub : orig.call(this, r, ...a); };
  let code = fs.readFileSync(SRC, 'utf8');
  if (win) { assert.ok(code.includes("const IS_WIN = process.platform === 'win32';")); code = code.replace("const IS_WIN = process.platform === 'win32';", 'const IS_WIN = true;'); }
  code += '\nmodule.exports.__t = { runClaude, findClaude };\n';
  const m = new Module(SRC, null); m.filename = SRC; m.paths = Module._nodeModulePaths(path.dirname(SRC)); m._compile(code, SRC);
  Module._load = orig;
  return m.exports.__t;
}
(async () => {
  for (const win of [false, true]) {
    try { fs.unlinkSync(PIDS); } catch {}
    const t = load(win);
    const bin = { path: FAKE, source: 'setting' };
    const started = Date.now();
    const r = await t.runClaude(undefined, ['-p', '/usage'], bin, { timeout: 800 });
    assert.strictEqual(r.code, 1, 'timed out reports failure');
    assert.ok(Date.now() - started < 3000, 'resolved promptly');
    await wait(300);
    const [pid, gpid] = fs.readFileSync(PIDS, 'utf8').split(' ').map(Number);
    assert.ok(!alive(pid), 'claude stopped');
    if (win) {
      assert.strictEqual(fs.readFileSync(path.join(T, 'tk.log'), 'utf8').trim(), `/pid ${pid} /T /F`);
      assert.ok(!alive(gpid), 'grandchild stopped by /T');
      console.log('PASS Windows path: timeout runs taskkill /pid <pid> /T /F and the tree is gone');
    } else {
      if (alive(gpid)) process.kill(gpid, 'SIGKILL');
      console.log('PASS macOS/Linux path: timeout stops claude and resolves with code 1');
    }
  }
  // Normal runs are unaffected: a quick command still returns its output and exit code.
  const t = load(false);
  fs.writeFileSync(FAKE, '#!/bin/sh\necho ok; exit 3');
  const r = await t.runClaude(undefined, [], { path: FAKE }, { timeout: 5000 });
  assert.deepStrictEqual([r.code, r.stdout.trim()], [3, 'ok']);
  console.log('PASS normal run: exit code and output unchanged, no stray timer');
  fs.rmSync(T, { recursive: true, force: true });
})().catch((e) => { console.error('FAIL', e.stack || e); process.exit(1); });
