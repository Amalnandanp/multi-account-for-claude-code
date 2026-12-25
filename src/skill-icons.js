// Icons for the Skills list: a plugin's own icon when its folder has one, and the Claude icon from the installed Claude
// Code extension. Files are only read, kept small, and given to the view as data: images (an <img> never runs scripts).
'use strict';
const fsp = require('fs').promises;
const path = require('path');

/** Biggest icon file used (bytes). */
const MAX_BYTES = 64 * 1024;
const TYPES = { '.svg': 'image/svg+xml', '.png': 'image/png' };
/** Where plugins keep an icon; plugins have no standard place for one. */
const FOLDERS = ['', '.claude-plugin', 'assets', 'images'];
const NAME = /(^|[^a-z])(icon|logo)([^a-z]|$)/i;

/** An icon file as a data: URI, or ''. `root`: the real file must be inside this folder. */
async function dataUri(file, root = '') {
  try {
    const type = TYPES[path.extname(file).toLowerCase()];
    if (!type) return '';
    const real = await fsp.realpath(file);
    if (root && !real.startsWith((await fsp.realpath(root)) + path.sep)) return '';
    const st = await fsp.stat(real);
    if (!st.isFile() || !st.size || st.size > MAX_BYTES) return '';
    return `data:${type};base64,${(await fsp.readFile(real)).toString('base64')}`;
  } catch {
    return '';
  }
}

/** Lower is better: colour before one-colour versions (which vanish on one of the themes), then SVG before PNG. */
const rank = (f) => (/mono|black|white|dark|light/i.test(f) ? 2 : 0) + (/\.svg$/i.test(f) ? 0 : 1);

/** The icon of the plugin in `root` as a data: URI, or ''. `name`: the plugin's name. */
async function pluginIcon(root, name = '') {
  // Some keep it with a skill (`skills/<skill>/assets/<plugin>-icon.svg`); there only a file named after the plugin counts.
  const own = String(name).toLowerCase();
  const skills = own ? (await fsp.readdir(path.join(root, 'skills')).catch(() => [])).sort().slice(0, 50) : [];
  const deeper = skills.map((s) => path.join('skills', s, 'assets'));
  for (const folder of [...FOLDERS, ...deeper]) {
    const dir = path.join(root, folder);
    const names = await fsp.readdir(dir).catch(() => []);
    const found = names.filter((f) => TYPES[path.extname(f).toLowerCase()] && NAME.test(path.basename(f, path.extname(f))) && (FOLDERS.includes(folder) || f.toLowerCase().startsWith(own)));
    found.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    for (const f of found.slice(0, 5)) {
      const uri = await dataUri(path.join(dir, f), root);
      if (uri) return uri;
    }
  }
  return '';
}

module.exports = { dataUri, pluginIcon, MAX_BYTES };
