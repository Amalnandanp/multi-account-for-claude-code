// Rules & instructions section of the dashboard: what tells Claude how to work, for the picked account and for the open
// project. Four tabs: Instructions, Rules, Hooks and Agents (src/project-files.js reads them, src/rule-risks.js marks
// risky rules). Only the account's own permission rules can be changed here, in `<config folder>/settings.json`; a
// project's files are only read and opened, since a team may share them. Buttons send a key from the last reading or a
// rule that is in the file; never a path.
//
//   rules:open { key }              opens a file in the editor
//   rules:add, rules:remove         the account's permission rules, with Undo (rules:undo)
//   rules:ask { rule }              moves a rule from Always allowed to Always ask
//   rules:keep, rules:check { rule, project }   closes a rule's mark, or brings it back (kept by this extension only)
//
// The files are watched while the section shows. Run: npm test
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSettingsFile } = require('./skill-overrides');
const { managedDir, projectChain } = require('./skills');
const { READ_FAIL, createSettingsEdits } = require('./settings-edits');
const { riskOf } = require('./rule-risks');
const pf = require('./project-files');
const cs = require('./claude-settings');

const LIST_NAMES = { allow: 'Always allowed', ask: 'Always ask', deny: 'Never' };
const BAD_RULE = { site: 'Write a website such as github.com.', own: 'Write a rule such as WebSearch or Bash(npm run *).' };
const KEPT = 'rules.kept';
const MAX_WATCHED = 60;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 16);

/** host: { projectFolder(): string, openFile(file), changed(), state: { get, update }, home, managedDir? } */
function createRulesSection({ host, watchMs = 2000 }) {
  const fileOf = (acc) => path.join(acc.folder, 'settings.json');
  const edits = createSettingsEdits({ fileOf });
  const { say, change } = edits;
  const managed = host.managedDir === undefined ? managedDir() : host.managedDir;
  /** What a key in the page opens: made again on every reading. */
  let files = new Map();
  let watched = [];

  const quiet = async (file) => (await readSettingsFile(file).catch(() => null) || { value: {} }).value;
  const keyOf = (file) => {
    const key = hash(file);
    files.set(key, file);
    return key;
  };

  function unwatch() {
    for (const [f, fn] of watched) fs.unwatchFile(f, fn);
    watched = [];
  }
  function watch(list) {
    const want = [...new Set(list)].slice(0, MAX_WATCHED);
    if (!watchMs || same(watched.map(([f]) => f), want)) return;
    unwatch();
    watched = want.map((f) => {
      const fn = (a, b) => (a.mtimeMs !== b.mtimeMs || a.size !== b.size) && host.changed();
      fs.watchFile(f, { interval: watchMs, persistent: false }, fn);
      return [f, fn];
    });
  }

  /** The open project: { folder, name, places } with its settings files, or null (also when it is the account's own folder). */
  async function projectOf(acc) {
    const folder = host.projectFolder();
    if (!folder || path.resolve(folder, '.claude') === path.resolve(acc.folder) || path.resolve(folder) === path.resolve(host.home)) return null;
    const chain = await projectChain(folder, host.home);
    const root = chain[chain.length - 1] || folder;
    // "Don't ask again" saves at the top of the repository, which can be above the open folder.
    const own = [...new Set([folder, root].map((d) => path.join(d, '.claude', 'settings.local.json')))];
    return { folder, name: path.basename(folder), chain, own, shared: path.join(folder, '.claude', 'settings.json') };
  }

  // ---------- marks the person closed ----------
  const scopeOf = (acc, project) => (project ? `project-${hash(project.folder)}` : acc.id);
  const kept = () => {
    const k = host.state.get(KEPT);
    return k && typeof k === 'object' && !Array.isArray(k) ? k : {};
  };
  async function keep(scope, rule, on) {
    const all = kept();
    const list = (Array.isArray(all[scope]) ? all[scope] : []).filter((r) => r !== rule);
    const next = { ...all, [scope]: on ? [...list, rule].slice(-200) : list };
    if (!next[scope].length) delete next[scope];
    await host.state.update(KEPT, next);
  }
  function toRules(value, list, scope) {
    const closed = kept()[scope] || [];
    return cs.rulesOf(value, list).map((rule) => {
      const risk = list === 'allow' ? riskOf(rule) : null;
      return { rule, text: cs.ruleText(rule), ...(risk && { risk: risk.level, why: risk.why, kept: closed.includes(rule) }) };
    });
  }

  function hookRows(value, file, more) {
    return pf.hooksOf(value).map((h) => ({ ...h, key: keyOf(file), ...more }));
  }

  /** Everything the page shows. */
  async function read(acc) {
    files = new Map();
    const settingsFile = fileOf(acc);
    const project = await projectOf(acc);
    const homes = { home: host.home, managed };
    let failed = '';
    const value = await readSettingsFile(settingsFile).then((r) => r.value, (e) => {
      failed = READ_FAIL[e.reason] || "This account's settings file couldn't be read.";
      return {};
    });
    const org = managed ? await quiet(path.join(managed, 'managed-settings.json')) : {};
    const agentDirs = { account: path.join(acc.folder, 'agents'), project: project ? project.chain.map((d) => path.join(d, '.claude', 'agents')) : [] };
    const [docs, theirDocs, orgAgents, agents, ...theirAgents] = await Promise.all([
      pf.accountInstructions(acc.folder, homes),
      project ? pf.projectInstructions(project.folder, homes) : [],
      managed ? pf.agentsIn(path.join(managed, '.claude', 'agents'), { org: true }) : [],
      pf.agentsIn(agentDirs.account),
      ...agentDirs.project.map((d) => pf.agentsIn(d)),
    ]);
    // The organization's agents win, then the project's (the nearest folder first), then the account's.
    pf.markSame([orgAgents, ...theirAgents, agents]);
    // The project's settings: the file only for this person first, since it wins.
    const theirs = project ? await Promise.all([...project.own.map(async (file) => ({ file, own: true, value: await quiet(file) })), quiet(project.shared).then((v) => ({ file: project.shared, own: false, value: v }))]) : [];
    const denied = [org, value, ...theirs.map((t) => t.value)].flatMap((v) => cs.rulesOf(v, 'deny'));
    const doc = ({ file, ...e }) => ({ ...e, key: keyOf(file) });
    const agent = ({ file, ...a }) => ({ ...a, key: keyOf(file), off: denied.some((r) => /^(Agent|Task)$/.test(r.trim()) || r.trim() === `Agent(${a.name})`) });
    const off = [org, ...theirs.map((t) => t.value), value].map((v) => v.disableAllHooks).find((x) => typeof x === 'boolean');
    watch([settingsFile, path.join(acc.folder, 'CLAUDE.md'), path.join(acc.folder, 'rules'), agentDirs.account, ...agentDirs.project, ...(project ? [path.join(project.folder, 'CLAUDE.md'), path.join(project.folder, 'CLAUDE.local.md'), path.join(project.folder, 'AGENTS.md'), path.join(project.folder, '.claude', 'rules')] : []), ...theirs.map((t) => t.file), ...files.values(), ...docs.map((d) => d.file), ...theirDocs.map((d) => d.file), ...agents.map((a) => a.file), ...theirAgents.flat().map((a) => a.file)]);
    const orgHooksOnly = org.allowManagedHooksOnly === true;
    return {
      failed,
      hooksOff: orgHooksOnly ? 'org' : off === true ? 'off' : '',
      settingsKey: keyOf(settingsFile),
      account: {
        docs: docs.map(doc),
        lists: cs.LISTS.map((id) => ({ id, title: LIST_NAMES[id], rules: toRules(value, id, scopeOf(acc)) })),
        hooks: [...hookRows(org, path.join(managed || '', 'managed-settings.json'), { org: true }), ...hookRows(value, settingsFile)],
        agents: [...orgAgents, ...agents].map(agent),
      },
      project: project && {
        name: project.name,
        docs: theirDocs.map(doc),
        lists: cs.LISTS.map((id) => ({ id, title: LIST_NAMES[id], rules: theirs.flatMap((t) => toRules(t.value, id, scopeOf(acc, project)).map((r) => ({ ...r, own: t.own }))).filter((r, i, all) => all.findIndex((x) => x.rule === r.rule) === i) })),
        files: theirs.filter((t) => cs.LISTS.some((id) => cs.rulesOf(t.value, id).length)).map((t) => ({ key: keyOf(t.file), name: path.basename(t.file), own: t.own })),
        hooks: theirs.flatMap((t) => hookRows(t.value, t.file, { own: t.own })),
        agents: theirAgents.flat().map(agent),
      },
    };
  }

  async function add(acc, m) {
    if (!cs.LISTS.includes(m.list) || !cs.RULE_KINDS.includes(m.kind)) return;
    const rule = cs.makeRule(m.kind, m.text);
    if (!rule) return void say(acc, 'error', `That rule wasn't added. ${BAD_RULE[m.kind] || 'Write what it is about on one line.'}`);
    let there = false;
    await change(acc, ['permissions'], (v) => {
      const next = cs.changeRule(v, m.list, rule, true);
      there = !next;
      return next;
    }, `Added to ${LIST_NAMES[m.list]} for ${acc.label}: ${cs.ruleText(rule)}.`);
    if (there) say(acc, 'ok', `${LIST_NAMES[m.list]} already has that rule.`);
  }

  return {
    async load(acc) {
      const data = await read(acc);
      return { ...data, note: edits.note(acc) };
    },
    async onMessage(m, acc, dash) {
      switch (m.type) {
        case 'rules:open': {
          const file = files.get(m.key);
          return file ? host.openFile(file) : undefined;
        }
        case 'rules:add':
          await add(acc, m);
          break;
        case 'rules:remove':
          if (!cs.LISTS.includes(m.list) || typeof m.rule !== 'string') return;
          await change(acc, ['permissions'], (v) => cs.changeRule(v, m.list, m.rule, false), `Removed from ${LIST_NAMES[m.list]} for ${acc.label}: ${cs.ruleText(m.rule)}.`);
          break;
        case 'rules:ask': {
          if (typeof m.rule !== 'string' || (riskOf(m.rule) || {}).level !== 'harm') return;
          await change(acc, ['permissions'], (v) => {
            const without = cs.changeRule(v, 'allow', m.rule, false);
            return without && (cs.changeRule(without, 'ask', m.rule, true) || without);
          }, `Moved to ${LIST_NAMES.ask} for ${acc.label}: ${cs.ruleText(m.rule)}.`);
          break;
        }
        case 'rules:keep':
        case 'rules:check': {
          if (typeof m.rule !== 'string' || !riskOf(m.rule)) return;
          const project = m.project === true ? await projectOf(acc) : null;
          if (m.project === true && !project) return;
          await keep(scopeOf(acc, project), m.rule, m.type === 'rules:keep');
          break;
        }
        case 'rules:undo':
          await edits.undo(acc, m.id);
          break;
        case 'rules:note-close':
          edits.close(acc);
          return;
        default:
          return;
      }
      return dash.load('rules');
    },
    /** The dashboard tab closed. */
    onClose() {
      unwatch();
      edits.clear();
    },
    dispose: unwatch,
  };
}

module.exports = { createRulesSection };
