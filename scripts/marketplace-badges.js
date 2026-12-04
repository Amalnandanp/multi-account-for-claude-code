#!/usr/bin/env node
// Writes shields.io endpoint badges (version.json, installs.json, rating.json) for the
// VS Code Marketplace listing into the folder given as the first argument.
// shields.io retired its own Marketplace badges, so .github/workflows/badges.yml runs this
// daily and pushes the files to the `badges` branch. Needs Node 18+ (global fetch).
'use strict';
const fs = require('fs');
const path = require('path');

const EXTENSION = 'amalnandanp.claude-account-manager';
const URL = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';

function compact(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}

function badge(label, message, color) {
  return { schemaVersion: 1, label, message, color, cacheSeconds: 3600 };
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('usage: marketplace-badges.js <output folder>');
  const res = await fetch(URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json;api-version=3.0-preview.1',
    },
    // filterType 7 = extension name; flags 914 = versions, files, statistics, latest only.
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: EXTENSION }] }], flags: 914 }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Marketplace query failed: HTTP ${res.status}`);
  const data = await res.json();
  const ext = data && data.results && data.results[0] && data.results[0].extensions && data.results[0].extensions[0];
  if (!ext) throw new Error(`${EXTENSION} not found on the Marketplace`);

  const stats = {};
  for (const s of ext.statistics || []) stats[s.statisticName] = s.value;
  const version = ext.versions && ext.versions[0] && ext.versions[0].version;
  if (!version) throw new Error('No version in the Marketplace answer');
  const installs = Number(stats.install) || 0;
  const count = Number(stats.ratingcount) || 0;
  const rating = Number(stats.averagerating) || 0;

  const badges = {
    'version.json': badge('marketplace', `v${version}`, 'blue'),
    'installs.json': badge('installs', compact(installs), 'blue'),
    'rating.json': count
      ? badge('rating', `${rating.toFixed(1)}/5 (${count})`, rating >= 4 ? 'brightgreen' : rating >= 3 ? 'yellow' : 'orange')
      : badge('rating', 'no ratings yet', 'lightgrey'),
  };
  fs.mkdirSync(out, { recursive: true });
  for (const [name, body] of Object.entries(badges)) {
    fs.writeFileSync(path.join(out, name), JSON.stringify(body) + '\n');
    console.log(`${name}: ${body.message}`);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
