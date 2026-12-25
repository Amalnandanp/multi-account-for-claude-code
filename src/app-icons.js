// The pictures of well-known apps in the Connectors section (media/apps/<name>.png), as data: images. They come with the
// extension, so showing one asks nothing from the internet. Names are lower case, as in ABOUT ('google drive', 'monday.com').
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'media', 'apps');
/** File name without its ending -> data: image. Read once, when first asked for. */
let icons = null;

function load() {
  icons = new Map();
  try {
    for (const f of fs.readdirSync(DIR)) if (f.endsWith('.png')) icons.set(f.slice(0, -4), `data:image/png;base64,${fs.readFileSync(path.join(DIR, f)).toString('base64')}`);
  } catch {}
}

/** The app's picture, or '' when there is none. */
function appIcon(name) {
  if (!name) return '';
  if (!icons) load();
  return icons.get(name.toLowerCase().replace(/[^a-z0-9]+/g, '-')) || '';
}

module.exports = { appIcon };
