// The model guide: what the Claude settings page says about models (which ones there are, the setups, and advice from the
// Claude docs with the days it counts). It is a small file, src/model-guide.json, so it can change without a new version:
// the packaged copy is used at once, and at most once a day the copy in this extension's own GitHub repository is read,
// from one fixed address, sending nothing about the person. The newer of the two wins. What comes from outside is checked
// field by field: it can only name models, efforts and the starting modes in MODES, with short plain texts and links to
// the Claude docs. Run: npm test
'use strict';
const { get } = require('./skill-store');

const URL_NOW = 'https://raw.githubusercontent.com/Amalnandanp/multi-account-for-claude-code/master/src/model-guide.json';
const DOCS = ['https://code.claude.com/docs/', 'https://support.claude.com/en/articles/'];
const KEY = 'settings.modelGuide';
// The ids of the tips read in Claude settings, which the side panel leaves out; a new tip has a new id, so it always shows.
const READ = 'settings.tipsRead';
// Up to 2.21.0 a tip could be closed, which also took it out of Claude settings. Those are forgotten once, so they show again.
const CLOSED_BEFORE = 'settings.adviceClosed';
const DAY = 24 * 60 * 60 * 1000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
/** A setup from outside may start chats in Plan mode, which only reads; never in one that asks less. */
const MODES = ['plan'];

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const list = (x, max) => (Array.isArray(x) ? x.slice(0, max).filter(isObject) : []);
const line = (x, max) => (typeof x === 'string' && x.trim() && x.length <= max && !/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(x) ? x.trim() : '');
const isId = (x) => typeof x === 'string' && /^[a-z][a-z0-9.-]{1,40}$/.test(x);
const isDay = (x) => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x));
const unique = (items) => items.filter((x, i) => items.findIndex((y) => y.id === x.id) === i);

/** The guide with only what this version understands, or null when it isn't one. */
function check(raw) {
  if (!isObject(raw) || raw.version !== 1 || !isDay(raw.updated)) return null;
  const models = unique(list(raw.models, 12).map((m) => ({ id: isId(m.id) ? m.id : '', label: line(m.label, 30), note: line(m.note, 120) })).filter((m) => m.id && m.label));
  if (!models.length) return null;
  const known = new Set([...models.map((m) => m.id), 'opusplan']);
  const setups = unique(
    list(raw.setups, 8)
      .map((s) => {
        const set = isObject(s.set) ? s.set : {};
        const ok = known.has(set.model) && (set.effort === undefined || EFFORTS.includes(set.effort)) && (set.helpers === undefined || (known.has(set.helpers) && set.helpers !== 'opusplan')) && (set.mode === undefined || MODES.includes(set.mode));
        const clean = ok && { model: set.model, ...(set.effort && { effort: set.effort }), ...(set.helpers && { helpers: set.helpers }), ...(set.mode && { mode: set.mode }) };
        return { id: isId(s.id) ? s.id : '', title: line(s.title, 30), about: line(s.about, 80), set: clean };
      })
      .filter((s) => s.id && s.title && s.set)
  );
  const advice = unique(
    list(raw.advice, 10)
      .map((a) => ({ id: isId(a.id) ? a.id : '', from: a.from, until: a.until, title: line(a.title, 40), text: line(a.text, 300), url: typeof a.url === 'string' && DOCS.some((d) => a.url.startsWith(d)) && a.url.length < 200 ? a.url : '' }))
      .filter((a) => a.id && a.title && a.text && isDay(a.from) && isDay(a.until))
  );
  const strength = (Array.isArray(raw.strength) ? raw.strength : []).filter(isId).slice(0, 12);
  // The model the Claude docs say to start with, and the effort each model has when none is saved.
  const recommended = models.some((m) => m.id === raw.recommended) ? raw.recommended : '';
  const defaultEffort = Object.fromEntries(Object.entries(isObject(raw.defaultEffort) ? raw.defaultEffort : {}).filter(([m, e]) => isId(m) && EFFORTS.includes(e)).slice(0, 30));
  return { updated: raw.updated, models, setups, advice, strength, recommended, defaultEffort, advisorEnds: isDay(raw.advisorEnds) ? raw.advisorEnds : '' };
}

/** The day on this computer's calendar, as the guide writes days. */
const dayOf = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The advice that counts today, newest first; none is the usual case. */
const adviceOn = (guide, day, closed = []) => guide.advice.filter((a) => a.from <= day && day < a.until && !closed.includes(a.id)).sort((a, b) => (a.from < b.from ? 1 : a.from > b.from ? -1 : 0));

/** state: { get(key), update(key, value) } (VS Code's globalState). */
function createModelGuide({ state, fetch = get, now = Date.now, packaged = require('./model-guide.json') }) {
  const own = check(packaged);
  let reading = null;
  function current() {
    const saved = state.get(KEY);
    const newer = isObject(saved) ? check(saved.guide) : null;
    return newer && newer.updated > own.updated ? newer : own;
  }
  /** Reads the newer copy when a day has passed; onChange() when it says something else. Offline, nothing changes. */
  function refresh(onChange = () => {}) {
    const saved = state.get(KEY);
    const at = isObject(saved) && Number.isFinite(saved.at) ? saved.at : 0;
    if (reading || (now() - at < DAY && at <= now())) return reading || Promise.resolve();
    const before = JSON.stringify(current());
    reading = (async () => {
      let guide = isObject(saved) ? saved.guide : undefined;
      try {
        const r = await fetch(URL_NOW, { max: 64 * 1024 });
        const raw = r.status === 200 ? JSON.parse(r.body.toString('utf8')) : null;
        if (check(raw)) guide = raw;
      } catch {}
      await state.update(KEY, { at: now(), guide });
      reading = null;
      if (JSON.stringify(current()) !== before) onChange();
    })();
    return reading;
  }
  if (state.get(CLOSED_BEFORE) !== undefined) Promise.resolve(state.update(CLOSED_BEFORE, undefined)).catch(() => {});
  const read = () => (Array.isArray(state.get(READ)) ? state.get(READ) : []);
  const find = (id) => current().advice.find((a) => a.id === id);
  /** Every tip that counts at a moment, newest first (Claude settings). */
  const tips = (t = now()) => adviceOn(current(), dayOf(t));
  /** The same without those read already (the side panel). */
  const unreadTips = (t = now()) => adviceOn(current(), dayOf(t), read());
  /** The tip's page in the Claude docs, '' when it has none. */
  const tipUrl = (id) => (find(id) || {}).url || '';
  async function readTips(ids) {
    const now = ids.filter((id, i) => find(id) && !read().includes(id) && ids.indexOf(id) === i);
    if (now.length) await state.update(READ, [...read(), ...now].slice(-30));
  }
  return { current, refresh, tips, unreadTips, tipUrl, readTips };
}

module.exports = { URL_NOW, KEY, EFFORTS, check, dayOf, adviceOn, createModelGuide };
