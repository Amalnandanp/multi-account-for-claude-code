// Skills across accounts (src/skills-across.js, the Share skills tab in src/skills-section.js and
// media/skills-across.js): which accounts have each personal skill, Copy here, replacing a different copy only after
// asking (and only the copy that was shown), nothing deleted, and no write outside the accounts' skills folders.
// Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), assert = require('assert');
const sk = require(path.join(__dirname, '..', 'src', 'skills.js'));
const across = require(path.join(__dirname, '..', 'src', 'skills-across.js'));
const { createSkillsSection } = require(path.join(__dirname, '..', 'src', 'skills-section.js'));

const ROOT = path.join(__dirname, '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skills-across-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const skill = (dir, header, body = 'Do the thing.\n') => write(path.join(dir, 'SKILL.md'), `---\n${header}\n---\n${body}`);
const read = (f) => fs.readFileSync(f, 'utf8');
/** Every file and link under a folder, with its contents, for checking that nothing else changed. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) out[p] = `link:${fs.readlinkSync(p)}`;
      else if (e.isDirectory()) walk(p);
      else out[p] = read(p);
    }
  };
  walk(dir);
  return out;
}

// Three account folders; a fourth account shares the first one's folder. The default account uses ~/.claude.
const work = { id: 'w', label: 'Work', configDir: path.join(home, '.claude-work'), active: true };
const pers = { id: 'p', label: 'Personal', configDir: '' };
const client = { id: 'c', label: 'Client', configDir: path.join(home, '.claude-client') };
const twin = { id: 't', label: 'Work again', configDir: path.join(home, '.claude-work') };
const accounts = [work, pers, client, twin].map((a) => ({ ...a, folder: sk.folderOf(a, home) }));
const W = path.join(work.configDir, 'skills');
const P = path.join(home, '.claude', 'skills');
const C = path.join(client.configDir, 'skills');
const outside = path.join(tmp, 'outside');
write(path.join(outside, 'secret.txt'), 'not part of any skill\n');

skill(path.join(W, 'code-review'), 'description: Reviews changes <b>now</b>');
write(path.join(W, 'code-review', 'checklist.md'), '- one\n');
write(path.join(W, 'code-review', 'scripts', 'run.sh'), 'echo hi\n');
fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(W, 'code-review', 'leak.txt'));
fs.symlinkSync('checklist.md', path.join(W, 'code-review', 'same.md'));
skill(path.join(W, 'release-notes'), 'description: Writes release notes');
skill(path.join(P, 'code-review'), 'description: Reviews changes <b>now</b>');
write(path.join(P, 'code-review', 'checklist.md'), '- one\n');
write(path.join(P, 'code-review', 'scripts', 'run.sh'), 'echo hi\n');
fs.symlinkSync('checklist.md', path.join(P, 'code-review', 'same.md'));
skill(path.join(P, 'sql-helper'), 'description: Writes SQL');
skill(path.join(C, 'code-review'), 'description: An older review skill');
// Not personal skills: claude.ai skills, hidden folders, a folder without SKILL.md, a loose file.
skill(path.join(W, 'synced', 'bucket', 'pdf'), 'description: claude.ai skill');
skill(path.join(W, '.trash', 'old'), 'description: deleted');
fs.mkdirSync(path.join(W, 'empty'), { recursive: true });
write(path.join(W, 'notes.md'), 'loose file\n');

(async () => {
  // ---------- which accounts have which skill ----------
  {
    const m = await across.matrix({ accounts, picked: 'w', home });
    assert.deepStrictEqual(m.accounts.map((a) => [a.id, a.label, a.initials, a.picked, a.also]), [
      ['w', 'Work', 'WO', true, ['Work again']],
      ['p', 'Personal', 'PE', false, []],
      ['c', 'Client', 'CL', false, []],
    ], 'one column per folder; two accounts with one folder share it');
    assert.deepStrictEqual(m.rows.map((r) => r.name), ['code-review', 'release-notes', 'sql-helper'], 'only personal skill folders, by name');
    const row = (n) => m.rows.find((r) => r.name === n);
    const states = (n) => m.accounts.map((a) => row(n).cells[a.id].state);
    assert.deepStrictEqual(states('code-review'), ['has', 'has', 'differs'], 'same files count as the same copy, a link outside left out');
    assert.deepStrictEqual(states('release-notes'), ['has', 'missing', 'missing']);
    assert.deepStrictEqual(states('sql-helper'), ['missing', 'has', 'missing']);
    assert.strictEqual(row('code-review').from, 'w', "copies are compared with the shown account's copy");
    assert.strictEqual(row('sql-helper').from, 'p', 'or with the only copy there is');
    assert.deepStrictEqual(m.counts, { skills: 3, missing: 4, differs: 1 });
    assert(!JSON.stringify(m).includes(home), 'no paths go to the webview');
    const fromClient = await across.matrix({ accounts, picked: 'c', home });
    assert.deepStrictEqual(fromClient.accounts.map((a) => fromClient.rows[0].cells[a.id].state), ['differs', 'differs', 'has'], "compared with Client's copy when Client is shown");
    console.log('PASS the matrix: personal skills per account folder, Has it / Missing / Different copy, no paths');
  }

  // ---------- copying ----------
  {
    const before = snapshot(tmp);
    const out = await across.copySkill({ name: 'release-notes', fromFolder: accounts[0].folder, toFolder: accounts[1].folder });
    assert.deepStrictEqual(out, { replaced: false, backup: '', skipped: 0 });
    assert.strictEqual(read(path.join(P, 'release-notes', 'SKILL.md')), read(path.join(W, 'release-notes', 'SKILL.md')));
    const cr = await across.copySkill({ name: 'code-review', fromFolder: accounts[0].folder, toFolder: path.join(tmp, 'fresh-account') }).catch((e) => e);
    assert.strictEqual(cr.reason, 'no-folder', "an account folder that doesn't exist isn't made");
    fs.mkdirSync(path.join(tmp, 'acct4'));
    const four = await across.copySkill({ name: 'code-review', fromFolder: accounts[0].folder, toFolder: path.join(tmp, 'acct4') });
    assert.strictEqual(four.skipped, 1, 'the link pointing outside the skill folder is left out');
    const copied = path.join(tmp, 'acct4', 'skills', 'code-review');
    assert(!fs.existsSync(path.join(copied, 'leak.txt')), 'nothing from outside the skill folder is copied');
    assert.strictEqual(read(path.join(copied, 'same.md')), '- one\n', 'a link inside the skill folder is copied as a file');
    assert.strictEqual(read(path.join(copied, 'scripts', 'run.sh')), 'echo hi\n', 'sub folders are copied');
    assert.deepStrictEqual(fs.readdirSync(path.join(tmp, 'acct4', 'skills', across.WORK_DIR)), [], 'no copy left half done');
    // Only the new folders were written.
    const after = snapshot(tmp);
    for (const [p, v] of Object.entries(before)) assert.strictEqual(after[p], v, `unchanged: ${p}`);
    const added = Object.keys(after).filter((p) => !(p in before));
    assert(added.every((p) => p.startsWith(path.join(P, 'release-notes') + path.sep) || p.startsWith(copied + path.sep)), `only the copies were added: ${added}`);

    // Never over an existing skill unless asked, and only the copy that was shown.
    const clientBefore = read(path.join(C, 'code-review', 'SKILL.md'));
    const e1 = await across.copySkill({ name: 'code-review', fromFolder: accounts[0].folder, toFolder: accounts[2].folder }).catch((e) => e);
    assert.strictEqual(e1.reason, 'exists');
    const e2 = await across.copySkill({ name: 'code-review', fromFolder: accounts[0].folder, toFolder: accounts[2].folder, replace: true, expect: 'f'.repeat(64) }).catch((e) => e);
    assert.strictEqual(e2.reason, 'changed', 'a copy that differs from the one shown is not replaced');
    assert.strictEqual(read(path.join(C, 'code-review', 'SKILL.md')), clientBefore);
    for (const name of ['../x', 'a/b', '.hidden', 'synced', '', 'c:d']) {
      const e = await across.copySkill({ name, fromFolder: accounts[0].folder, toFolder: accounts[2].folder }).catch((x) => x);
      assert.strictEqual(e.reason, 'bad-name', `refused name ${JSON.stringify(name)}`);
    }
    const e3 = await across.copySkill({ name: 'code-review', fromFolder: accounts[0].folder, toFolder: accounts[3].folder }).catch((e) => e);
    assert.strictEqual(e3.reason, 'same-folder', 'two accounts that share a folder');
    // A skills folder that is a link to another account's skills folder is the same folder.
    fs.mkdirSync(path.join(tmp, 'linked'));
    fs.symlinkSync(W, path.join(tmp, 'linked', 'skills'));
    const e4 = await across.copySkill({ name: 'release-notes', fromFolder: accounts[0].folder, toFolder: path.join(tmp, 'linked') }).catch((e) => e);
    assert.strictEqual(e4.reason, 'same-folder');
    const e5 = await across.copySkill({ name: 'nope', fromFolder: accounts[0].folder, toFolder: accounts[2].folder }).catch((e) => e);
    assert.strictEqual(e5.reason, 'no-source');
    console.log('PASS Copy here: copies the folder, leaves links out, never over an existing skill, refuses bad names and shared folders');
  }

  // ---------- the section: tab, copy, replace after asking ----------
  {
    // Fresh copies of the folders for this part.
    fs.rmSync(path.join(P, 'release-notes'), { recursive: true, force: true });
    const host = {
      workspaceFolders: () => [],
      openFile() {},
      reveal() {},
      copy() {},
      openUrl() {},
      accounts: () => accounts,
      home,
      managedDir: null,
    };
    const cache = sk.createCache({ watcher: () => ({ dispose() {} }) });
    const section = createSkillsSection({ host, cache });
    const acc = accounts[0];
    let loads = 0;
    let last = null;
    const dash = {
      async load(id, force) {
        loads++;
        last = await section.load(acc, { force });
        return last;
      },
    };
    let d = await section.load(acc);
    assert.strictEqual(d.tab, 'list');
    assert(!('across' in d), 'other accounts are only read while Share skills shows');
    await section.onMessage({ type: 'skills:tab', tab: 'across' }, acc, dash);
    assert.strictEqual(loads, 1);
    d = last;
    assert.strictEqual(d.tab, 'across');
    assert.deepStrictEqual(d.across.rows.map((r) => r.name), ['code-review', 'release-notes', 'sql-helper']);

    // Copy here: from the copy compared with, into the account named by id.
    await section.onMessage({ type: 'skills:copy-to', to: 'c', names: ['release-notes'] }, acc, dash);
    assert(fs.existsSync(path.join(C, 'release-notes', 'SKILL.md')), 'copied into Client');
    assert.strictEqual(last.acrossNote.tone, 'ok');
    assert(/\/release-notes copied in Client with Work's copy/.test(last.acrossNote.text), last.acrossNote.text);
    assert.strictEqual(last.across.rows.find((r) => r.name === 'release-notes').cells.c.state, 'has', 'the list is read again');
    // Copy all missing for one account.
    await section.onMessage({ type: 'skills:copy-to', to: 'w', names: ['sql-helper', 'code-review', 'not-there'] }, acc, dash);
    assert(fs.existsSync(path.join(W, 'sql-helper', 'SKILL.md')));
    assert(/\/sql-helper copied in Work with Personal's copy/.test(last.acrossNote.text), 'skills Work already has are left alone');

    // A different copy is only replaced with replace and the hash the view showed.
    const clientCopy = read(path.join(C, 'code-review', 'SKILL.md'));
    await section.onMessage({ type: 'skills:copy-to', to: 'c', names: ['code-review'] }, acc, dash);
    assert.strictEqual(read(path.join(C, 'code-review', 'SKILL.md')), clientCopy, 'not replaced without asking');
    assert(last.acrossNote.tone === 'error' && /already there/.test(last.acrossNote.text), last.acrossNote.text);
    await section.onMessage({ type: 'skills:copy-to', to: 'c', names: ['code-review'], replace: true }, acc, dash);
    assert.strictEqual(read(path.join(C, 'code-review', 'SKILL.md')), clientCopy, 'not replaced without the hash of the copy shown');
    const shown = last.across.rows.find((r) => r.name === 'code-review').cells.c.hash;
    // Someone edits Client's copy after the list was read: the old hash no longer matches.
    write(path.join(C, 'code-review', 'extra.md'), 'new\n');
    await section.onMessage({ type: 'skills:copy-to', to: 'c', names: ['code-review'], replace: true, expect: shown }, acc, dash);
    assert(/changed since the list was read/.test(last.acrossNote.text) && fs.existsSync(path.join(C, 'code-review', 'extra.md')), 'a copy changed since it was shown is kept');
    const now = last.across.rows.find((r) => r.name === 'code-review').cells.c.hash;
    await section.onMessage({ type: 'skills:copy-to', to: 'c', names: ['code-review'], replace: true, expect: now }, acc, dash);
    assert.strictEqual(read(path.join(C, 'code-review', 'SKILL.md')), read(path.join(W, 'code-review', 'SKILL.md')), 'replaced after asking');
    const replaced = path.join(C, across.WORK_DIR, 'replaced');
    const [kept] = fs.readdirSync(replaced);
    assert(/^code-review-\d{4}-\d\d-\d\d-\d{4}$/.test(kept), kept);
    assert.strictEqual(read(path.join(replaced, kept, 'SKILL.md')), clientCopy, 'the old copy is moved aside, not deleted');
    assert(fs.existsSync(path.join(replaced, kept, 'extra.md')));
    assert(/moved to ~.*replaced.*nothing was deleted/.test(last.acrossNote.text), last.acrossNote.text);
    assert.strictEqual(last.across.rows.find((r) => r.name === 'code-review').cells.c.state, 'has');
    // The moved copy and Account Hub's folder are not skills.
    const scan = await sk.scan({ account: client, workspaceFolders: [], home, managedDir: null });
    assert(!scan.skills.some((s) => s.dir.includes(across.WORK_DIR)), "Account Hub's own folder is not listed as a skill");

    // Messages that name an account or a skill that isn't in the list do nothing.
    const snap = snapshot(tmp);
    await section.onMessage({ type: 'skills:copy-to', to: 'nobody', names: ['code-review'] }, acc, dash);
    await section.onMessage({ type: 'skills:copy-to', to: 'p', names: ['../../outside'] }, acc, dash);
    await section.onMessage({ type: 'skills:copy-to', to: 'p', names: 'code-review' }, acc, dash);
    await section.onMessage({ type: 'skills:copy-to', to: 'p', names: [{ toString: () => 'x' }] }, acc, dash);
    assert.deepStrictEqual(snapshot(tmp), snap, 'nothing was written');
    // With one account there is no Share skills.
    const solo = createSkillsSection({ host: { ...host, accounts: undefined }, cache });
    let soloData = null;
    await solo.onMessage({ type: 'skills:tab', tab: 'across' }, acc, { load: async () => (soloData = await solo.load(acc)) });
    assert(soloData.tab === 'list' && soloData.canShare === false && !('across' in soloData));
    // Back to the list.
    await section.onMessage({ type: 'skills:tab', tab: 'list' }, acc, dash);
    assert.strictEqual(last.tab, 'list');
    assert(!('across' in last));
    const src = fs.readFileSync(path.join(ROOT, 'src', 'extension.js'), 'utf8');
    assert(/accounts: \(\) => dashboard\.accounts\(\)/.test(src), 'the extension passes its account list');
    assert(/registerSection\('skills', skillsSection, \['skills\.js', 'skills-across\.js', 'markdown\.js', 'skills-discover\.js'\]\)/.test(src), 'the across view script is loaded');
    console.log('PASS the tab: reads other accounts only when shown, copies by account id, replaces only after asking and only the copy shown');
  }

  // ---------- skills uploaded to claude.ai ----------
  {
    const uHome = path.join(tmp, 'uploads');
    const org = '11111111-1111-1111-1111-111111111111';
    const idA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const idB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
    const list = [
      { id: 'a', label: 'Uploader', configDir: path.join(uHome, '.claude-a'), accountUuid: idA, active: true },
      { id: 'b', label: 'Other', configDir: path.join(uHome, '.claude-b'), accountUuid: idB },
    ].map((a) => ({ ...a, folder: a.configDir }));
    const upload = (folder, owner, name, kind, text) => {
      const bucket = path.join(folder, 'plugins', 'synced', `${org}_${owner}`);
      write(path.join(bucket, name, '.claude-plugin', 'plugin.json'), JSON.stringify({ name }));
      skill(path.join(bucket, name, 'skills', name), `description: ${text}`);
      write(path.join(bucket, `${name}.meta.json`), JSON.stringify({ marketplace_kind: kind }));
    };
    upload(list[0].folder, idA, 'my-upload', 'account_uploads', 'Mine');
    upload(list[0].folder, idA, 'from-catalog', 'other_catalog', 'Not mine');
    upload(list[1].folder, idA, 'left-over', 'account_uploads', "Another account's, left in this folder");
    skill(path.join(list[1].folder, 'skills', 'a-folder-skill'), 'description: In the folder');
    const host = { workspaceFolders: () => [], openFile() {}, reveal() {}, copy() {}, openUrl() {}, accounts: () => list, home: uHome, managedDir: null };
    const section = createSkillsSection({ host, cache: sk.createCache({ watcher: () => ({ dispose() {} }) }) });
    let last = null;
    const dash = { load: async (id, force) => (last = await section.load(list[0], { force })) };
    await section.onMessage({ type: 'skills:tab', tab: 'across' }, list[0], dash);
    assert.deepStrictEqual(last.across.rows.map((r) => r.name), ['my-upload', 'a-folder-skill'], "uploads are listed, the shown account's skills first; catalog plugins and other accounts' uploads are not");
    assert(last.across.rows[0].cells.a.uploaded && last.across.rows[0].cells.b.state === 'missing');
    assert(!JSON.stringify(last.across).includes(uHome), 'no paths');
    const before = snapshot(path.join(list[0].folder, 'plugins'));
    await section.onMessage({ type: 'skills:copy-to', to: 'b', names: ['my-upload'] }, list[0], dash);
    const copied = path.join(list[1].folder, 'skills', 'my-upload', 'SKILL.md');
    assert(read(copied).includes('description: Mine') && last.acrossNote.tone === 'ok', 'an upload is copied into the other account');
    assert.strictEqual(last.across.rows[0].cells.b.state, 'has');
    // The copy is edited, and becomes the one compared with: the upload is never replaced or shadowed.
    write(copied, '---\ndescription: Edited\n---\nNew\n');
    const other = { load: async (id, force) => (last = await section.load(list[1], { force: true })) };
    await other.load();
    const cell = last.across.rows.find((r) => r.name === 'my-upload').cells.a;
    assert(cell.uploaded && cell.state === 'differs');
    await section.onMessage({ type: 'skills:copy-to', to: 'a', names: ['my-upload'], replace: true, expect: cell.hash }, list[1], other);
    assert(last.acrossNote.tone === 'error' && /has it on claude\.ai/.test(last.acrossNote.text), last.acrossNote.text);
    assert(!fs.existsSync(path.join(list[0].folder, 'skills', 'my-upload')));
    assert.deepStrictEqual(snapshot(path.join(list[0].folder, 'plugins')), before, 'the uploads are only read');
    console.log('PASS uploads to claude.ai: listed for their own account, copied to others, never written');
  }

  // ---------- the view (media/skills.js + media/skills-across.js) ----------
  {
    const posted = [];
    const handlers = {};
    const sandbox = {
      window: { ICONS: {}, Skeleton: { html: (shape, text) => text } },
      document: { addEventListener: (t, f) => ((handlers[t] = handlers[t] || []).push(f)), querySelector: () => null, querySelectorAll: () => [] },
      CSS: { escape: (x) => x },
      setTimeout: () => 0,
      clearTimeout: () => {},
    };
    sandbox.window.window = sandbox.window;
    const ctx = vm.createContext(sandbox);
    vm.runInContext('var window = this.window;', ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'media', 'skills.js'), 'utf8'), ctx);
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'media', 'skills-across.js'), 'utf8'), ctx);
    const view = sandbox.window.DashboardSections.skills;
    const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const icon = (n) => `<i data-icon="${n}"></i>`;
    const fire = (type, e) => (handlers[type] || []).forEach((f) => f(e));
    const target = (dataset, value) => ({ dataset, value, closest: (sel) => (sel.startsWith('[data-act') ? { dataset } : null) });

    // A matrix like the design's, with a name that needs escaping.
    const acc2 = [
      { id: 'w', label: 'Work', initials: 'WO', active: true, picked: true, also: [], exists: true },
      { id: 'p', label: 'Personal <x>', initials: 'PE', active: false, picked: false, also: ['Old'], exists: true },
      { id: 'c', label: 'Client', initials: 'CL', active: false, picked: false, also: [], exists: false },
    ];
    const H = 'a'.repeat(64);
    const rows = [
      { name: 'code-review', description: 'Reviews <b>', from: 'w', cells: { w: { state: 'has', hash: 'b' }, p: { state: 'differs', hash: H }, c: { state: 'missing' } } },
      { name: 'sql-helper', description: '', from: 'p', cells: { w: { state: 'missing' }, p: { state: 'has', hash: 'c' }, c: { state: 'missing' } } },
      { name: 'pdf', description: '', from: 'w', cells: { w: { state: 'has', hash: 'd' }, p: { state: 'has', hash: 'd' }, c: { state: 'missing' } } },
    ];
    const base = { skills: [{ key: 'k', name: 'code-review', description: '', whenToUse: '', source: 'personal', kind: 'skill', state: 'on', invokedBy: 'both', why: [], allowedTools: [], details: [], lock: '', overrideScope: '' }], summary: { total: 1, listed: 1, limited: 0, bySource: { personal: 1 }, listingChars: 10, hidden: 0 }, sources: ['personal'], errors: [], errorCount: 0, files: { account: '~/x' } };
    let data = { ...base, tab: 'across', across: { accounts: acc2, rows, counts: { skills: 3, missing: 4, differs: 1 } } };
    const v = () => ({ data, loading: false, error: '', account: { id: 'w', label: 'Work' }, post: (m) => posted.push(JSON.parse(JSON.stringify(m))), esc, icon });

    let html = view.render(v());
    assert(html.includes('aria-selected="true"') && /data-id="across"[^>]*aria-selected="true"/.test(html), 'the tab the host remembers is shown');
    assert(html.includes('All skills') && html.includes('Share skills'), 'both tabs');
    assert(!html.includes('<b>') && !html.includes('<x>') && html.includes('Personal &lt;x&gt;'), 'names and descriptions are escaped');
    assert.strictEqual((html.match(/data-act="across-copy"/g) || []).length, 1, 'Copy here only where an account folder exists');
    assert(html.includes('Different copy') && html.includes('Has it') && html.includes('>Active<'), 'cells and the active account');
    assert(html.includes('Personal &lt;x&gt; +1') && html.includes('Shares its folder with Old.'), 'a shared folder says so');
    assert(html.includes("Client&#39;s folder doesn&#39;t exist yet"), 'a missing account folder explains itself');
    assert(html.includes('Copy all missing to…') && html.includes('Work (1)'), 'Copy all missing lists accounts that miss something');
    assert(html.includes('Copies never replace a skill without asking'), 'the promise under the table');

    // An upload: On claude.ai, with no button to replace it even when it differs.
    const up = (state) => view.render({ ...v(), data: { ...data, across: { ...data.across, rows: [{ name: 'up', description: '', from: 'w', cells: { w: { state: 'has', hash: 'b' }, p: { state, hash: H, uploaded: true }, c: { state: 'missing' } } }] } } });
    assert(up('has').includes('On claude.ai<') && up('differs').includes('On claude.ai, different') && !up('differs').includes('across-replace'), 'uploads say where they are');
    view.render(v());

    // Copy here sends ids and a name, nothing else.
    fire('click', { target: target({ act: 'across-copy', id: 'sql-helper', to: 'w' }) });
    assert.deepStrictEqual(posted.splice(0), [{ type: 'skills:copy-to', to: 'w', names: ['sql-helper'] }]);
    assert(/data-act="across-copy"[^>]*disabled/.test(view.render(v())), 'buttons wait while a copy runs');
    data = { ...data, across: { ...data.across } };
    assert(!/data-act="across-copy"[^>]*disabled/.test(view.render(v())), 'and come back with the new list');

    // Different copy asks first; Cancel sends nothing; Replace sends the hash shown.
    fire('click', { target: target({ act: 'across-replace', id: 'code-review', to: 'p' }) });
    html = view.render(v());
    assert(html.includes("Replace /code-review in Personal &lt;x&gt; with Work's copy?") && html.includes('nothing is deleted'), 'asks before replacing');
    assert.strictEqual(posted.length, 0, 'nothing sent before the answer');
    fire('click', { target: target({ act: 'across-cancel' }) });
    assert(!view.render(v()).includes('Replace /code-review'), 'Cancel closes the question');
    fire('click', { target: target({ act: 'across-replace', id: 'code-review', to: 'p' }) });
    fire('click', { target: target({ act: 'across-confirm' }) });
    assert.deepStrictEqual(posted.splice(0), [{ type: 'skills:copy-to', to: 'p', names: ['code-review'], replace: true, expect: H }]);
    data = { ...data, across: { ...data.across }, acrossNote: { tone: 'ok', text: 'Done <ok>', id: 7 } };
    html = view.render(v());
    assert(html.includes('Done &lt;ok&gt;') && !html.includes('Replace /code-review'), 'the note shows and the question closes');

    // Copy all missing: a preview list first.
    fire('change', { target: { dataset: { act: 'across-all' }, value: 'w' } });
    html = view.render(v());
    assert(html.includes('Copy 1 missing skill to Work?') && html.includes('/sql-helper') && html.includes('from Personal &lt;x&gt;'), 'preview of what is copied');
    fire('click', { target: target({ act: 'across-confirm' }) });
    assert.deepStrictEqual(posted.splice(0), [{ type: 'skills:copy-to', to: 'w', names: ['sql-helper'] }]);

    // Filters, loading, errors and the one-account state.
    data = { ...data, across: { ...data.across }, acrossNote: { tone: 'ok', text: 'Copied', id: 8 } };
    assert(!view.render(v()).includes('Copy 1 missing skill'), 'the preview closes once the copy is done');
    fire('change', { target: { dataset: { act: 'across-only-pick' }, value: 'differs' } });
    html = view.render(v());
    assert(html.includes('/code-review') && !html.includes('>/sql-helper<'), 'Different copies filter');
    fire('change', { target: { dataset: { act: 'across-only-pick' }, value: 'all' } });
    assert(view.render({ ...v(), data: { ...base, tab: 'across' } }).includes('Reading every account'), 'loading');
    assert(view.render({ ...v(), data: { ...base, tab: 'across', acrossError: 'No <read>' } }).includes('No &lt;read&gt;'), 'error');
    assert(view.render({ ...v(), data: { ...base, across: { accounts: [acc2[0]], rows: [], counts: {} } } }).includes('Add another account'), 'one account');

    // One account: the tab is gone, and an open one falls back to All skills.
    html = view.render({ ...v(), data: { ...base, tab: 'list', canShare: false } });
    assert(!html.includes('Share skills') && /data-id="all"[^>]*aria-selected="true"/.test(html));
    fire('click', { target: target({ act: 'skills-tab', id: 'across' }) });
    posted.length = 0;
    view.render(v());
    // Switching tabs tells the host, and the list comes back.
    fire('click', { target: target({ act: 'skills-tab', id: 'list' }) });
    assert.deepStrictEqual(posted.splice(0), [{ type: 'skills:tab', tab: 'list' }]);
    html = view.render(v());
    assert(html.includes('skills-by-state') && !html.includes('Copy all missing'), 'All skills shows the list');
    console.log('PASS the view: tabs, matrix, escaping, Copy here, asks before replacing, Copy all missing preview, filters, states');
  }

  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
