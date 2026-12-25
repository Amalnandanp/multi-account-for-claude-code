// The model guide: what the Claude settings page says about models (which ones there are, the setups, and advice from the
// Claude docs with the days it counts). It is a small file, src/model-guide.json, so it can change without a new version:
// the packaged copy is used at once, and at most once a day the copy in this extension's own GitHub repository is read,
// from one fixed address, sending nothing about the person. The newer of the two wins. What comes from outside is checked
// field by field: it can only name models, efforts and the starting modes in MODES, with short plain texts and links to
// the Claude docs. Run: npm test
'use strict';
const { get } = require('./skill-store');

const URL_NOW = 'https://raw.githubusercontent.com/Amalnandanp/multi-account-for-claude-code/master/src/model-guide.json';
const DOCS = 'https://code.claude.com/docs/';
const KEY = 'settings.modelGuide';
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
      .map((a) => ({ id: isId(a.id) ? a.id : '', from: a.from, until: a.until, text: line(a.text, 300), url: typeof a.url === 'string' && a.url.startsWith(DOCS) && a.url.length < 200 ? a.url : '' }))
      .filter((a) => a.id && a.text && isDay(a.from) && isDay(a.until))
  );
  const strength = (Array.isArray(raw.strength) ? raw.strength : []).filter(isId).slice(0, 12);
  return { updated: raw.updated, models, setups, advice, strength, advisorEnds: isDay(raw.advisorEnds) ? raw.advisorEnds : '' };
}

/** The day on this computer's calendar, as the guide writes days. */
const dayOf = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** The advice that counts today; none is the usual case. */
const adviceOn = (guide, day, closed = []) => guide.advice.find((a) => a.from <= day && day < a.until && !closed.includes(a.id)) || null;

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
  return { current, refresh };
}

module.exports = { URL_NOW, KEY, EFFORTS, check, dayOf, adviceOn, createModelGuide };
