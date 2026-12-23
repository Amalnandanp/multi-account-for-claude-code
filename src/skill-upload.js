// Upload to claude.ai for a personal skill (the Skills view's details). Account Hub never signs in to claude.ai: it
// checks the skill against what claude.ai takes, packs its folder into a ZIP in the Downloads folder and the view opens
// the page where the person picks that ZIP. Nothing is sent from here and no skill file is changed. Run: npm test
'use strict';
const fsp = require('fs').promises;
const path = require('path');
const zlib = require('zlib');
const { safeName, walk } = require('./skills-across');

/** What claude.ai takes (its help pages): the header's name and description, in characters. */
const MAX = { name: 64, description: 1024 };
/** Never packed: version history, which claude.ai has no use for and which can hold removed secrets. */
const LEFT_OUT = /(^|\/)\.git(\/|$)/;
/** File names that often hold a password or key. */
const PRIVATE = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|\.npmrc|\.netrc|\.pypirc|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.[^/]*)?|secrets?\.[^/]*|[^/]*\.(pem|key|p12|pfx))$/i;

const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A ZIP of [{ name, data, exec, mtimeMs }], names with forward slashes. */
function zip(entries) {
  const parts = [];
  const central = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const packed = zlib.deflateRawSync(e.data);
    const d = new Date(e.mtimeMs || 0);
    const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
    // From "version needed" to "extra length": the same 26 bytes in both headers.
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0);
    h.writeUInt16LE(0x800, 2); // UTF-8 names
    h.writeUInt16LE(8, 4); // deflate
    h.writeUInt16LE((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), 6);
    h.writeUInt16LE(((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), 8);
    h.writeUInt32LE(crc32(e.data), 10);
    h.writeUInt32LE(packed.length, 14);
    h.writeUInt32LE(e.data.length, 18);
    h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE((3 << 8) | 20, 4); // made on Unix, so the file mode below counts
    h.copy(c, 6);
    c.writeUInt32LE(((0o100000 | (e.exec ? 0o755 : 0o644)) << 16) >>> 0, 38);
    c.writeUInt32LE(at, 42);
    const sig = Buffer.from([0x50, 0x4b, 3, 4]);
    parts.push(sig, h, name, packed);
    central.push(c, name);
    at += 4 + h.length + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

const isDir = (p) => fsp.stat(p).then((s) => s.isDirectory(), () => false);
const count = (n) => n.toLocaleString('en-US');

/** Why claude.ai would refuse this skill: [{ label, text }]. `fields` is its header, `w` its walked files. */
function problemsOf(fields, parseError, w) {
  const out = [];
  const text = (v) => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v));
  const name = text(fields.name), description = text(fields.description);
  if (!w.files.some((f) => f.rel === 'SKILL.md')) out.push({ label: 'No SKILL.md', text: 'The file must be called SKILL.md, in capitals.' });
  if (parseError) out.push({ label: "The header can't be read", text: 'Fix the lines between the --- marks in SKILL.md first.' });
  else {
    if (!name) out.push({ label: 'No name', text: 'claude.ai needs a name line in the header of SKILL.md.' });
    else if ([...name].length > MAX.name) out.push({ label: 'Name too long', text: `claude.ai takes up to ${MAX.name} characters. This one has ${count([...name].length)}.` });
    if (!description) out.push({ label: 'No description', text: 'claude.ai needs a description line in the header of SKILL.md.' });
    else if ([...description].length > MAX.description) out.push({ label: 'Description too long', text: `claude.ai takes up to ${count(MAX.description)} characters. This one has ${count([...description].length)}.` });
  }
  if (w.tooBig) out.push({ label: 'Too big', text: 'The folder has more than 2,000 files or 50 MB.' });
  return out;
}

/**
 * Looks at a skill before it is packed: { name (of its folder), files, skipped (links that lead out of the folder),
 * problems, private: file names that may hold a password or key }, or null when there is no such skill.
 */
async function checkUpload({ dir, folderName, fields, parseError }) {
  if (!safeName(folderName)) return null;
  const w = await walk(dir).catch(() => null);
  if (!w) return null;
  const files = w.files.filter((f) => !LEFT_OUT.test(f.rel));
  return { name: folderName, files: files.length, skipped: w.skipped, problems: problemsOf(fields || {}, parseError, w), private: files.map((f) => f.rel).filter((r) => PRIVATE.test(r)) };
}

/** Packs the skill (its folder is the ZIP's root) into Downloads, or the home folder without one. Never replaces a file. Gives its path. */
async function makeZip({ dir, folderName, home }) {
  if (!safeName(folderName)) throw new Error('name');
  const w = await walk(dir);
  if (w.tooBig) throw new Error('too big');
  const entries = [];
  for (const f of w.files) {
    if (LEFT_OUT.test(f.rel)) continue;
    const [data, st] = await Promise.all([fsp.readFile(f.abs), fsp.stat(f.abs)]);
    entries.push({ name: `${folderName}/${f.rel}`, data, exec: (st.mode & 0o111) !== 0, mtimeMs: f.mtimeMs });
  }
  const data = zip(entries);
  const downloads = path.join(home, 'Downloads');
  const to = (await isDir(downloads)) ? downloads : home;
  for (let i = 1; i < 1000; i++) {
    const file = path.join(to, `${folderName}${i > 1 ? `-${i}` : ''}.zip`);
    try {
      await fsp.writeFile(file, data, { flag: 'wx', mode: 0o600 });
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  throw new Error('no free name');
}

module.exports = { MAX, zip, checkUpload, makeZip };
