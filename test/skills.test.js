// skills.js: finding each account's skills, reading SKILL.md headers, on/off state and watching for changes. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const sk = require(path.join(__dirname, '..', 'src', 'skills.js'));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skills-')));
const home = path.join(tmp, 'home');
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const json = (file, v) => write(file, JSON.stringify(v, null, 2));
const skill = (dir, header, body = 'Do the thing.\n') => write(path.join(dir, 'SKILL.md'), `---\n${header}\n---\n${body}`);

(async () => {
  // --- the header reader ---
  {
    const fm = sk.parseFrontmatter(`---
name: deploy
description: "Deploys the app: staging first"
when_to_use: >
  When the user asks to ship
  or release.
argument-hint: [env]
disable-model-invocation: yes
user-invocable: On
allowed-tools: Bash(git add *) Read, Grep
disallowed-tools:
  - Write
  - Edit
model: opus
effort: high
context: fork
agent: Explore
paths: src/**, docs/**
hooks:
  PreToolUse:
    - matcher: Bash
metadata:
  owner: team # a comment
  tags: [a, b]
---
Body line one
!\`git status\`
`);
    assert.strictEqual(fm.error, null);
    const f = fm.fields;
    assert.strictEqual(f.name, 'deploy');
    assert.strictEqual(f.description, 'Deploys the app: staging first');
    assert.strictEqual(f.whenToUse, 'When the user asks to ship or release.', 'a folded block joins its lines');
    assert.strictEqual(f.disableModelInvocation, true, 'yes is true');
    assert.strictEqual(f.userInvocable, true, 'On is true');
    assert.deepStrictEqual(f.allowedTools, ['Bash(git add *)', 'Read', 'Grep'], 'spaces inside parentheses stay');
    assert.deepStrictEqual(f.disallowedTools, ['Write', 'Edit']);
    assert.deepStrictEqual(f.paths, ['src/**', 'docs/**']);
    assert.strictEqual(f.argumentHint, '[env]', 'a hint written as a YAML list reads as typed');
    assert.ok(f.hasHooks);
    assert.deepStrictEqual(f.metadata, { owner: 'team', tags: ['a', 'b'] });
    assert.strictEqual(f.model, 'opus');
    assert.strictEqual(f.context, 'fork');
    assert.deepStrictEqual(sk.bodyStats(fm.body), { lines: 2, chars: fm.body.length, shellCommands: 1, firstLineChars: 13 });

    for (const [v, b] of [['no', false], ['off', false], ['0', false], ['1', true], ['TRUE', true], ['maybe', undefined]]) assert.strictEqual(sk.toBool(v), b, v);

    const lit = sk.parseFrontmatter('---\ndescription: |\n  line one\n  line two\nname: x\n---\n');
    assert.strictEqual(lit.fields.description, 'line one\nline two', 'a literal block keeps its lines (trailing newline trimmed)');

    const bad = sk.parseFrontmatter('---\nname: x\ndescription: "unclosed\n---\nBody\n');
    assert.ok(bad.error, 'bad YAML is reported');
    assert.deepStrictEqual(bad.fields, {}, 'and gives no fields, as in Claude Code');
    assert.strictEqual(bad.body, 'Body\n', 'the body is still read');
    assert.ok(sk.parseFrontmatter('---\nname: x\n  description: y\n---\n').error, 'a stray indent is an error');
    assert.ok(sk.parseFrontmatter('---\nname: x\n').error, 'a header with no closing --- is an error');

    const warn = sk.parseFrontmatter('---\ndescription: Use this: when asked\n---\n');
    assert.strictEqual(warn.error, null);
    assert.strictEqual(warn.fields.description, 'Use this: when asked');
    assert.strictEqual(warn.warnings.length, 1, 'an unquoted ": " is a warning, not an error');

    const none = sk.parseFrontmatter('# Just a body\n');
    assert.deepStrictEqual(none.fields, {});
    assert.strictEqual(none.error, null, 'no header at all is not an error');
    console.log('PASS the SKILL.md header reader handles fields, booleans, lists, blocks and bad YAML');
  }

  // --- a temp world: two accounts, a project with a nested skill, commands, plugins, enterprise and claude.ai ---
  const cfgA = path.join(tmp, 'cfgA');
  const cfgB = path.join(tmp, 'cfgB');
  const managed = path.join(tmp, 'managed');
  const repo = path.join(tmp, 'repo');
  const ws = path.join(repo, 'packages', 'app'); // the open folder, two levels inside the repository
  fs.mkdirSync(path.join(repo, '.git'), { recursive: true });

  skill(path.join(cfgA, 'skills', 'review'), 'name: review\ndescription: Reviews code.');
  skill(path.join(cfgA, 'skills', 'shared'), 'description: Personal copy wins over the project one.');
  skill(path.join(cfgA, 'skills', 'quiet'), 'description: Only you can start it.\ndisable-model-invocation: true');
  skill(path.join(cfgA, 'skills', 'auto'), 'description: Only Claude starts it.\nuser-invocable: false');
  skill(path.join(cfgA, 'skills', 'broken'), 'name: broken\ndescription: [oops', 'Body still counts\nline 2\n');
  skill(path.join(cfgA, 'skills', '.trash', 'old'), 'description: deleted');
  skill(path.join(cfgA, 'skills', 'synced', 'bucket1', 'docx'), 'name: docx\ndescription: Word files.');
  write(path.join(cfgA, 'skills', 'review', 'reference.md'), 'more');
  write(path.join(cfgA, 'skills', 'review', 'scripts', 'run.sh'), 'echo');
  write(path.join(cfgA, 'commands', 'review.md'), '---\ndescription: Old review command\n---\nReview it.');
  write(path.join(cfgA, 'commands', 'git', 'commit.md'), 'Commit the staged changes.\n');
  // A skill folder linked from somewhere else, twice: read once.
  const linked = path.join(tmp, 'elsewhere', 'linked');
  skill(linked, 'description: Lives outside the skills folder.');
  fs.symlinkSync(linked, path.join(cfgA, 'skills', 'linked'));
  fs.symlinkSync(linked, path.join(cfgA, 'skills', 'linked-again'));
  // A link that loops back to its own skills folder is skipped.
  fs.symlinkSync(path.join(cfgA, 'skills'), path.join(cfgA, 'skills', 'loop'));

  skill(path.join(cfgB, 'skills', 'only-in-b'), 'description: Account B only.');

  skill(path.join(repo, '.claude', 'skills', 'shared'), 'description: Project copy.');
  skill(path.join(repo, '.claude', 'skills', 'repo-wide'), 'description: From the repository root.');
  skill(path.join(ws, '.claude', 'skills', 'local'), 'description: From the open folder.');
  skill(path.join(ws, 'web', '.claude', 'skills', 'deploy'), 'description: Nested deploy.');
  skill(path.join(ws, 'node_modules', 'pkg', '.claude', 'skills', 'nope'), 'description: never read');
  write(path.join(repo, '.claude', 'commands', 'local.md'), '---\ndescription: Command that loses to the skill\n---\n');
  skill(path.join(tmp, 'outside', '.claude', 'skills', 'above-repo'), 'description: Above the repository, not read.');

  skill(path.join(managed, '.claude', 'skills', 'policy'), 'description: Company skill.');
  skill(path.join(managed, '.claude', 'skills', 'review'), 'description: Company review beats personal.');

  const pluginDir = path.join(cfgA, 'plugins', 'cache', 'mkt', 'tools', '1.0.0');
  json(path.join(pluginDir, '.claude-plugin', 'plugin.json'), { name: 'tools', skills: ['./extra', '../../escape'] });
  skill(path.join(pluginDir, 'skills', 'lint'), 'description: Plugin lint.');
  skill(path.join(pluginDir, 'extra', 'format'), 'description: Plugin format.');
  write(path.join(pluginDir, 'commands', 'hello.md'), '---\ndescription: Plugin command\n---\n');
  const offPlugin = path.join(cfgA, 'plugins', 'cache', 'mkt', 'off', '1.0.0');
  skill(path.join(offPlugin, 'skills', 'hidden'), 'description: Disabled plugin.');
  const otherProject = path.join(cfgA, 'plugins', 'cache', 'mkt', 'elsewhere', '1.0.0');
  skill(path.join(otherProject, 'skills', 'x'), 'description: Installed for another project.');
  json(path.join(cfgA, 'plugins', 'installed_plugins.json'), {
    version: 2,
    plugins: {
      'tools@mkt': [{ scope: 'user', installPath: pluginDir }],
      'off@mkt': [{ scope: 'user', installPath: offPlugin }],
      'elsewhere@mkt': [{ scope: 'project', installPath: otherProject, projectPath: path.join(tmp, 'other') }],
    },
  });

  json(path.join(cfgA, 'settings.json'), {
    enabledPlugins: { 'tools@mkt': true, 'off@mkt': false, 'elsewhere@mkt': true },
    skillOverrides: { review: 'off', 'repo-wide': 'name-only', 'tools:lint': 'off', local: 'off' },
    permissions: { deny: ['Skill(shared)', 'Bash(rm *)'] },
  });
  json(path.join(repo, '.claude', 'settings.json'), { skillOverrides: { review: 'on', 'web:deploy': 'user-invocable-only' } });
  json(path.join(ws, '.claude', 'settings.local.json'), { skillOverrides: { local: 'on', 'git:commit': 'bogus' } });
  json(path.join(managed, 'managed-settings.json'), { skillOverrides: { policy: 'name-only' } });

  const scanA = () => sk.scan({ account: { id: 'a', configDir: cfgA }, workspaceFolders: [ws], home, managedDir: managed });
  const r = await scanA();
  const by = (name, source) => r.skills.filter((s) => s.name === name && (!source || s.source === source) && (!source || s.kind === 'skill'));
  const one = (name, source) => {
    const m = by(name, source);
    assert.strictEqual(m.length, 1, `one ${name}${source ? ' from ' + source : ''}, got ${m.length}`);
    return m[0];
  };
  const names = r.skills.map((s) => s.name);

  // --- where skills come from ---
  {
    assert.strictEqual(r.configDir, cfgA);
    assert.ok(names.includes('review') && names.includes('quiet') && names.includes('linked'), 'personal skills');
    assert.ok(!names.includes('old') && !names.includes('docx'), '.trash and synced are not personal skills');
    assert.ok(!names.includes('only-in-b'), "another account's skills are not read");
    assert.strictEqual(r.skills.filter((s) => s.realDir === fs.realpathSync(linked)).length, 1, 'a linked skill folder is read once');
    assert.ok(!names.includes('loop'), 'a link back into its own skills folder is skipped');
    assert.ok(r.errors.some((e) => /contains it/.test(e.error)), 'and reported');
    assert.ok(one('linked').symlink);

    assert.ok(names.includes('local') && names.includes('repo-wide'), 'project skills from the open folder and its parents up to the repository root');
    assert.ok(!names.includes('above-repo'), 'nothing above the repository root');
    const nested = one('web:deploy');
    assert.strictEqual(nested.source, 'project');
    assert.strictEqual(nested.nested, 'web');
    assert.ok(!names.some((n) => n.endsWith('nope')), 'node_modules is not searched');

    assert.strictEqual(one('git:commit').kind, 'command', 'commands/git/commit.md is /git:commit');
    assert.strictEqual(one('git:commit').description, 'Commit the staged changes.', 'a command with no header uses its first line');
    assert.strictEqual(by('review').filter((s) => s.kind === 'command').length, 1);

    assert.ok(one('policy').readOnly && one('policy').source === 'enterprise', 'company skills are read only');
    const docx = one('anthropic-skills:docx');
    assert.strictEqual(docx.source, 'claudeai');
    assert.ok(docx.readOnly);

    assert.strictEqual(one('tools:lint').plugin.id, 'tools@mkt');
    assert.ok(names.includes('tools:format'), "a plugin's extra skill folder");
    assert.ok(names.includes('tools:hello'), 'plugin commands');
    assert.ok(!names.includes('off:hidden'), 'disabled plugins are left out');
    assert.ok(!names.includes('elsewhere:x'), "a plugin installed for another project is left out");
    assert.ok(!names.some((n) => n.startsWith('tools:') && /escape/.test(n)), 'a plugin cannot point outside itself');

    const rev = by('review').find((s) => s.source === 'personal' && s.kind === 'skill');
    assert.strictEqual(rev.files, 2, 'supporting files are counted');
    assert.strictEqual(rev.displayName, 'review');
    assert.strictEqual(rev.descriptionChars, 'Reviews code.'.length);
    assert.strictEqual(new Set(r.skills.map((s) => s.key)).size, r.skills.length, 'keys are unique');
    console.log('PASS skills are found per account, project, nested folder, command, plugin, company and claude.ai');
  }

  // --- the header problems are kept per skill ---
  {
    const broken = one('broken');
    assert.ok(broken.parseError, 'bad YAML is flagged');
    assert.strictEqual(broken.description, '');
    assert.strictEqual(broken.body.lines, 2, 'the body is still counted');
    console.log('PASS a skill whose header does not parse is still listed, with the problem');
  }

  // --- clashes ---
  {
    const copies = by('shared');
    const personal = copies.find((s) => s.source === 'personal');
    const project = copies.find((s) => s.source === 'project');
    assert.strictEqual(personal.hiddenBy, null);
    assert.strictEqual(project.hiddenBy, personal.key, 'personal beats project');
    const company = one('review', 'enterprise');
    const personalReview = by('review').find((s) => s.source === 'personal' && s.kind === 'skill');
    assert.strictEqual(personalReview.hiddenBy, company.key, 'company beats personal');
    assert.strictEqual(by('review').find((s) => s.kind === 'command').hiddenBy, company.key, 'a skill beats a command');
    assert.ok(one('local', 'project').hiddenBy === null && one('local', 'project').kind === 'skill');
    assert.strictEqual(r.skills.find((s) => s.name === 'local' && s.kind === 'command').hiddenBy, one('local', 'project').key);
    console.log('PASS same-name copies: company beats personal beats project, and a skill beats a command');
  }

  // --- on or off ---
  {
    assert.strictEqual(one('review', 'enterprise').state, 'on', 'the project file turns review back on after the user file');
    assert.strictEqual(one('review', 'enterprise').overrideFrom.scope, 'project');
    assert.strictEqual(one('repo-wide').state, 'name-only');
    assert.strictEqual(one('repo-wide').invokedBy, 'both');
    assert.strictEqual(one('local', 'project').state, 'on', 'settings.local.json beats settings.json');
    assert.strictEqual(one('local', 'project').overrideFrom.scope, 'local');
    assert.strictEqual(one('web:deploy').state, 'user-only');
    assert.strictEqual(one('web:deploy').invokedBy, 'you');
    assert.strictEqual(one('policy').state, 'name-only', 'managed settings apply');
    assert.strictEqual(one('git:commit').override, null, 'an unknown value is ignored');

    const quiet = one('quiet');
    assert.strictEqual(quiet.state, 'user-only');
    assert.strictEqual(quiet.invokedBy, 'you');
    assert.ok(quiet.reasons.includes('disable-model-invocation'));
    assert.strictEqual(one('auto').invokedBy, 'claude');
    assert.strictEqual(one('auto').state, 'on');

    const denied = by('shared').find((s) => s.source === 'personal');
    assert.strictEqual(denied.invokedBy, 'you', 'a Skill(...) deny rule stops Claude starting it');
    assert.ok(denied.reasons.includes('deny'));

    const lint = one('tools:lint');
    assert.strictEqual(lint.overridable, false);
    assert.strictEqual(lint.state, 'on', 'skillOverrides do not apply to plugin skills');
    assert.strictEqual(one('anthropic-skills:docx').state, 'on');

    assert.ok(sk.denyMatches('Skill', 'x') && sk.denyMatches('Skill(x *)', 'x') && sk.denyMatches('Skill(x:*)', 'x'));
    assert.ok(!sk.denyMatches('Skill(xy)', 'x') && !sk.denyMatches('Bash(x)', 'x'));
    const base = { overridable: true, source: 'personal', name: 'n', fields: {} };
    const st = (over, fields = {}, extra = {}) => sk.effectiveState({ ...base, fields }, { overrides: over ? { n: over } : {}, overrideFrom: {}, deny: [], syncClaudeAiSkills: true, ...extra });
    assert.deepStrictEqual([st('off').state, st('off').invokedBy], ['off', 'none']);
    assert.strictEqual(st('user-invocable-only').state, 'user-only');
    assert.strictEqual(st(null, { disableModelInvocation: true, userInvocable: false }).state, 'off', 'nobody can start it');
    assert.strictEqual(sk.effectiveState({ ...base, source: 'claudeai' }, { overrides: {}, overrideFrom: {}, deny: [], syncClaudeAiSkills: false }).state, 'off', 'claude.ai skills are off when syncing is off');

    const sum = sk.summarize(r.skills);
    assert.strictEqual(sum.total + sum.hidden, r.skills.length);
    assert.strictEqual(sum.on + sum.nameOnly + sum.userOnly + sum.off, sum.total);
    assert.ok(sum.hidden >= 4);
    assert.ok(sum.listingChars > 0);
    console.log('PASS on, name only, you only and off come from skillOverrides (later file wins), deny rules and the header');
  }

  // --- the default account and another account ---
  {
    skill(path.join(home, '.claude', 'skills', 'home-skill'), 'description: Default account.');
    skill(path.join(home, 'proj', '.claude', 'skills', 'p'), 'description: Project with no repository.');
    const d = await sk.scan({ account: { id: 'd', configDir: '' }, workspaceFolders: [path.join(home, 'proj')], home, managedDir: null });
    assert.strictEqual(d.configDir, path.join(home, '.claude'));
    const dn = d.skills.map((s) => s.name);
    assert.ok(dn.includes('home-skill') && dn.includes('p'));
    assert.strictEqual(d.skills.filter((s) => s.name === 'home-skill').length, 1, "the home folder's .claude is never read as a project");
    const b = await sk.scan({ account: { id: 'b', configDir: cfgB }, workspaceFolders: [], home, managedDir: null });
    assert.deepStrictEqual(b.skills.map((s) => s.name), ['only-in-b'], 'each account reads only its own skills folder');
    const empty = await sk.scan({ account: { id: 'e', configDir: path.join(tmp, 'missing') }, home, managedDir: null });
    assert.deepStrictEqual([empty.skills.length, empty.errors.length], [0, 0], 'a missing folder is just empty');
    assert.strictEqual(sk.managedDir('linux'), '/etc/claude-code');
    assert.strictEqual(sk.managedDir('darwin'), '/Library/Application Support/ClaudeCode');
    console.log('PASS the default account uses ~/.claude, and each account reads only its own folder');
  }

  // --- bad settings never stop a scan ---
  {
    write(path.join(cfgB, 'settings.json'), '{ not json');
    const b = await sk.scan({ account: { id: 'b', configDir: cfgB }, home, managedDir: null });
    assert.strictEqual(b.skills.length, 1);
    assert.ok(b.errors.some((e) => e.file.endsWith('settings.json')), 'an unreadable settings file is reported');
    console.log('PASS an unreadable settings file is reported, not fatal');
  }

  // --- watching ---
  {
    // A fake fs.watch and timer, so the test is exact and fast.
    const listeners = new Map();
    const fakeWatch = (dir, _o, cb) => {
      listeners.set(dir, cb);
      return { close: () => listeners.delete(dir), on() {} };
    };
    let pending = null;
    const schedule = (fn) => (pending = fn);
    const cancel = () => (pending = null);
    const flush = () => {
      const f = pending;
      pending = null;
      f();
    };
    let changes = 0;
    const targets = sk.watchTargets({ account: { configDir: cfgA }, workspaceFolders: [ws], home });
    assert.ok(targets.includes(path.join(cfgA, 'skills')) && targets.includes(path.join(ws, '.claude', 'skills')));
    const w = sk.createWatcher(targets, () => changes++, { watch: fakeWatch, schedule, cancel });
    assert.ok(w.watched().includes(path.join(cfgA, 'skills', 'review')), 'each skill folder is watched');
    assert.ok(!w.watched().includes(path.join(tmp, 'missing')), 'missing folders are skipped');

    listeners.get(path.join(cfgA, 'skills', 'review'))('change', 'SKILL.md');
    listeners.get(path.join(cfgA, 'skills'))('rename', 'review');
    assert.strictEqual(changes, 0, 'nothing until things go quiet');
    flush();
    assert.strictEqual(changes, 1, 'several events make one change');

    listeners.get(cfgA)('change', 'history.jsonl');
    assert.strictEqual(pending, null, 'unrelated files in the config folder are ignored');
    listeners.get(cfgA)('change', 'settings.json');
    flush();
    assert.strictEqual(changes, 2, 'settings.json counts');

    skill(path.join(cfgA, 'skills', 'brand-new'), 'description: new');
    listeners.get(path.join(cfgA, 'skills'))('rename', 'brand-new');
    flush();
    assert.ok(w.watched().includes(path.join(cfgA, 'skills', 'brand-new')), 'a new skill folder is watched after the change');
    w.dispose();
    assert.strictEqual(listeners.size, 0, 'dispose closes every watcher');

    // The real fs.watch, end to end.
    const live = path.join(tmp, 'live');
    skill(path.join(live, 'skills', 'one'), 'description: one');
    const real = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('no change seen')), 5000);
      const lw = sk.createWatcher(sk.watchTargets({ account: { configDir: live }, home }), () => {
        clearTimeout(t);
        lw.dispose();
        resolve(true);
      }, { debounceMs: 50 });
      setTimeout(() => skill(path.join(live, 'skills', 'two'), 'description: two'), 100);
    });
    assert.ok(real);
    console.log('PASS the watcher waits for quiet, ignores unrelated files, follows new skill folders and closes cleanly');
  }

  // --- the cache ---
  {
    let scans = 0;
    let clock = 0;
    let fire;
    const cache = sk.createCache({
      now: () => clock,
      scanFn: async (o) => ({ n: ++scans, o }),
      watcher: (_t, cb) => ((fire = cb), { dispose() {} }),
    });
    const opts = { account: { configDir: cfgA }, workspaceFolders: [ws], home };
    const [x, y] = await Promise.all([cache.get(opts), cache.get(opts)]);
    assert.strictEqual(scans, 1, 'two asks at once share one scan');
    assert.strictEqual(x, y);
    await cache.get(opts);
    assert.strictEqual(scans, 1, 'a fresh copy is reused');
    let told = 0;
    cache.watch(opts, () => told++);
    fire();
    assert.strictEqual(told, 1);
    await cache.get(opts);
    assert.strictEqual(scans, 2, 'a file change makes the next ask scan again');
    clock += 6 * 60000;
    await cache.get(opts);
    assert.strictEqual(scans, 3, 'an old copy is scanned again');
    await cache.get({ ...opts, account: { configDir: cfgB } });
    assert.strictEqual(scans, 4, 'each account has its own copy');
    cache.invalidate();
    await cache.get(opts);
    assert.strictEqual(scans, 5, 'invalidate() with nothing marks every copy old');
    console.log('PASS the cache shares runs, reuses fresh copies and rescans after changes');
  }

  // --- limits ---
  {
    const many = path.join(tmp, 'many');
    const old = sk.LIMITS.skillsPerFolder;
    sk.LIMITS.skillsPerFolder = 3;
    for (let k = 0; k < 5; k++) skill(path.join(many, 'skills', `s${k}`), `description: ${k}`);
    const m = await sk.scan({ account: { configDir: many }, home, managedDir: null });
    sk.LIMITS.skillsPerFolder = old;
    assert.strictEqual(m.skills.length, 3);
    assert.ok(m.errors.some((e) => /more than 3/.test(e.error)), 'the limit is reported');
    console.log('PASS a folder with too many skills is cut off and reported');
  }

  // --- skills and plugins synced from claude.ai: only the account's own bucket ---
  {
    const shared = path.join(tmp, 'shared');
    const id = (c) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
    const [org1, org2, me, other] = ['1', '2', 'a', 'b'].map(id);
    const bucket = (kind, org, who) => path.join(shared, kind, 'synced', `${org}_${who}`);
    const when = (dir, t) => {
      json(path.join(dir, 'manifest.json'), {});
      fs.utimesSync(path.join(dir, 'manifest.json'), t, t);
      fs.utimesSync(dir, t, t);
    };
    skill(path.join(bucket('skills', org1, me), 'pdf'), 'description: Mine.');
    skill(path.join(bucket('skills', org1, me), 'mine-now'), 'description: Mine, current organization.');
    skill(path.join(bucket('skills', org2, me), 'pdf'), 'description: Mine, old organization.');
    skill(path.join(bucket('skills', org2, me), 'mine-before'), 'description: Old.');
    skill(path.join(bucket('skills', org1, other), 'pdf'), 'description: Another account.');
    skill(path.join(bucket('skills', org1, other), 'theirs'), 'description: Another account.');
    when(bucket('skills', org1, me), 2000);
    when(bucket('skills', org2, me), 1000);
    when(bucket('skills', org1, other), 3000);

    const plug = (who, folder, name, skills) => {
      const dir = path.join(bucket('plugins', org1, who), folder);
      json(path.join(dir, '.claude-plugin', 'plugin.json'), { name });
      for (const s of skills) skill(path.join(dir, 'skills', s), `description: ${s}`);
      return dir;
    };
    const figma = plug(me, 'f00d', 'figma', ['use', 'spec']);
    skill(path.join(figma, 'skills-other-tool', 'use'), 'description: Not a skills folder of the plugin.');
    plug(me, '.staging', 'half', ['nope']);
    json(`${figma}.meta.json`, { marketplace_kind: 'account_uploads' });
    plug(me, 'cafe', 'tools', ['lint']);
    plug(other, 'beef', 'theirs', ['x']);
    const local = path.join(shared, 'plugins', 'cache', 'tools');
    json(path.join(local, '.claude-plugin', 'plugin.json'), { name: 'tools' });
    skill(path.join(local, 'skills', 'lint'), 'description: Installed copy.');
    json(path.join(shared, 'plugins', 'installed_plugins.json'), { plugins: { 'tools@mkt': [{ scope: 'user', installPath: local }] } });
    json(path.join(shared, 'settings.json'), { enabledPlugins: { 'tools@mkt': true } });

    // Icons: the plugin's own colour icon, never a big file or one outside the plugin.
    const icons = require(path.join(__dirname, '..', 'src', 'skill-icons.js'));
    write(path.join(figma, 'Figma Icon (Mono black).svg'), '<svg id="mono"/>');
    write(path.join(figma, 'Figma Icon (Full-color).svg'), '<svg id="colour"/>');
    write(path.join(figma, 'silicon.svg'), '<svg id="no"/>');
    const r = await sk.scan({ account: { configDir: shared, accountUuid: me }, home, managedDir: null });
    assert.deepStrictEqual(r.icons, { 'plugin:figma': `data:image/svg+xml;base64,${Buffer.from('<svg id="colour"/>').toString('base64')}` });
    assert.strictEqual(r.skills.find((s) => s.name === 'figma:use').plugin.label, 'Figma');
    assert.deepStrictEqual(r.skills.filter((s) => s.plugin && s.plugin.uploaded).map((s) => s.name).sort(), ['figma:spec', 'figma:use'], "the person's own upload to claude.ai");
    const odd = path.join(tmp, 'odd-plugin');
    write(path.join(odd, 'logo.svg'), 'x'.repeat(icons.MAX_BYTES + 1));
    write(path.join(tmp, 'secret-icon.svg'), '<svg/>');
    fs.symlinkSync(path.join(tmp, 'secret-icon.svg'), path.join(odd, 'icon.svg'));
    assert.strictEqual(await icons.pluginIcon(odd), '', 'too big, or a link out of the plugin');
    assert.strictEqual(await icons.dataUri(path.join(tmp, 'missing.svg')), '');
    const deep = path.join(tmp, 'deep-plugin');
    write(path.join(deep, 'skills', 'a', 'assets', 'slack-icon.svg'), '<svg id="no"/>');
    write(path.join(deep, 'skills', 'b', 'assets', 'remo-icon.svg'), '<svg id="deep"/>');
    assert.strictEqual(await icons.pluginIcon(deep, 'remo'), `data:image/svg+xml;base64,${Buffer.from('<svg id="deep"/>').toString('base64')}`, 'kept with a skill, named after the plugin');
    assert.strictEqual(await icons.pluginIcon(deep), '');
    // The Claude icon only for plugins by Anthropic that also come from its directory: anyone can write that author.
    const made = path.join(tmp, 'made');
    const by = async (author, more) => {
      json(path.join(made, '.claude-plugin', 'plugin.json'), { name: 'made', author });
      return (await sk.pluginInfo({ id: 'made', installPath: made, ...more })).byClaude;
    };
    assert.deepStrictEqual(
      [await by({ name: 'Anthropic' }, { directory: true }), await by('Anthropic', { id: 'made@claude-plugins-official' }), await by({ name: 'Anthropic' }, { id: 'made@evil' }), await by({ name: 'Anthropic' }, { uploaded: true, directory: false }), await by({ name: 'Figma' }, { directory: true }), await by(null, { directory: true })],
      [true, true, false, false, false, false]
    );

    const namesFor = async (accountUuid) => (await sk.scan({ account: { configDir: shared, accountUuid }, home, managedDir: null })).skills.map((s) => s.name).sort();
    assert.deepStrictEqual(await namesFor(me), ['anthropic-skills:mine-now', 'anthropic-skills:pdf', 'figma:spec', 'figma:use', 'tools:lint'], 'own bucket synced last, own plugins, a plugin installed twice counts once');
    assert.deepStrictEqual(await namesFor(me.toUpperCase()), await namesFor(me), 'ids match in any case');
    assert.deepStrictEqual(await namesFor(other), ['anthropic-skills:pdf', 'anthropic-skills:theirs', 'theirs:x', 'tools:lint'], 'the other account sees its own');
    assert.deepStrictEqual(await namesFor(id('c')), ['tools:lint'], "an account with no bucket doesn't get someone else's");
    assert.strictEqual((await namesFor(undefined)).filter((n) => n === 'anthropic-skills:pdf').length, 1, 'an unknown account still reads one bucket only');

    const cache = sk.createCache();
    assert.notStrictEqual(cache.keyOf({ account: { configDir: shared, accountUuid: me } }), cache.keyOf({ account: { configDir: shared, accountUuid: other } }), 'a new sign-in in the same folder is scanned again');
    console.log("PASS only the account's own synced claude.ai skills and plugins are listed, each once");
  }

  fs.rmSync(tmp, { recursive: true, force: true });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
