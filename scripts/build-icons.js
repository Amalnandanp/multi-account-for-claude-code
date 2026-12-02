// Rebuilds media/icons.js from media/icons/*.svg (exported from the Figma design, tinted with currentColor).
// The webviews draw every icon in a 0 0 16 16 viewBox; smaller icons (the 12 px plan glyphs) are scaled up to fit.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'media', 'icons');
const icons = {};
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort()) {
  const svg = fs.readFileSync(path.join(dir, file), 'utf8');
  const size = Number((svg.match(/viewBox="0 0 ([\d.]+) [\d.]+"/) || [])[1] || 16);
  let body = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim();
  if (size !== 16) body = `<g transform="scale(${+(16 / size).toFixed(5)})">${body}</g>`;
  icons[file.replace(/\.svg$/, '')] = body;
}
const out =
  '// Interface icons from the Account Switcher design (16 px, 1.25 px strokes, tinted with currentColor).\n' +
  '// Generated from media/icons/*.svg by scripts/build-icons.js.\n' +
  'window.ICONS = ' + JSON.stringify(icons, null, 1) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'media', 'icons.js'), out);
console.log(`${Object.keys(icons).length} icons written`);
