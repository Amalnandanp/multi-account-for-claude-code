#!/usr/bin/env node
// Writes shields.io endpoint badges (version.json, installs.json, downloads.json, rating.json) for the
// VS Code Marketplace listing into the folder given as the first argument, and adds today's
// numbers to history.json in the same folder (one point per day, earlier days kept).
// shields.io retired its own Marketplace badges, so .github/workflows/badges.yml runs this
// daily and pushes the files to the `badges` branch. Needs Node 18+ (global fetch).
//
// history.json: { points: [{ date, marketplace: {...}, openvsx: {...}, github: {...}, total }] }.
// Each source is read on its own; one that fails is left out of that day's point.
'use strict';
const fs = require('fs');
const path = require('path');

const EXTENSION = 'amalnandanp.claude-account-manager';
const URL = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
const OPEN_VSX = 'https://open-vsx.org/api/amalnandanp/claude-account-manager';
const REPO = process.env.GITHUB_REPOSITORY || 'Amalnandanp/multi-account-for-claude-code';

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
  // Downloads count every .vsix download from the Marketplace, updates included.
  const downloads = Number(stats.downloadCount) || 0;
  const count = Number(stats.ratingcount) || 0;
  const rating = Number(stats.averagerating) || 0;

  const marketplace = { version };
  for (const [k, v] of Object.entries(stats)) if (Number.isFinite(Number(v))) marketplace[k] = Number(v);

  const badges = {
    'version.json': badge('marketplace', `v${version}`, 'blue'),
    'installs.json': badge('installs', compact(installs), 'blue'),
    'downloads.json': badge('downloads', compact(downloads), 'blue'),
    'rating.json': count
      ? badge('rating', `${rating.toFixed(1)}/5 (${count})`, rating >= 4 ? 'brightgreen' : rating >= 3 ? 'yellow' : 'orange')
      : badge('rating', 'no ratings yet', 'lightgrey'),
  };
  fs.mkdirSync(out, { recursive: true });
  for (const [name, body] of Object.entries(badges)) {
    fs.writeFileSync(path.join(out, name), JSON.stringify(body) + '\n');
    console.log(`${name}: ${body.message}`);
  }

  const point = { date: new Date().toISOString().slice(0, 10), marketplace };
  const openvsx = await tryRead('Open VSX', readOpenVsx);
  if (openvsx) point.openvsx = openvsx;
  const github = await tryRead('GitHub', readGitHub);
  if (github) point.github = github;
  point.total = totalOf(point);
  writeHistory(path.join(out, 'history.json'), point);
}

async function tryRead(name, fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn(`${name} skipped: ${err.message || err}`);
    return undefined;
  }
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return { data: await res.json(), res };
}

async function readOpenVsx() {
  const { data } = await getJson(OPEN_VSX);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
  return {
    version: data.version,
    downloadCount: num(data.downloadCount),
    averageRating: num(data.averageRating),
    reviewCount: num(data.reviewCount),
  };
}

async function readGitHub() {
  const headers = { 'X-GitHub-Api-Version': '2022-11-28' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const api = `https://api.github.com/repos/${REPO}`;
  const { data: repo } = await getJson(api, headers);
  const gh = {
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    watchers: repo.subscribers_count,
    openIssues: repo.open_issues_count,
  };
  // Commits on the default branch: ask for one per page and read the last page number.
  const { res } = await getJson(`${api}/commits?per_page=1&sha=${encodeURIComponent(repo.default_branch)}`, headers);
  const last = /[?&]page=(\d+)>; rel="last"/.exec(res.headers.get('link') || '');
  if (last) gh.commits = Number(last[1]);
  // .vsix downloads from GitHub Releases.
  const { data: releases } = await getJson(`${api}/releases?per_page=100`, headers);
  gh.releases = releases.length;
  gh.releaseDownloads = releases.reduce((n, r) => n + (r.assets || []).reduce((m, a) => m + (a.download_count || 0), 0), 0);
  return gh;
}

/** The numbers each store shows on its page: Marketplace installs + Open VSX downloads. */
function totalOf(p) {
  return ((p.marketplace && p.marketplace.install) || 0) + ((p.openvsx && p.openvsx.downloadCount) || 0);
}

/** Adds today's point to history.json (replacing an earlier point from the same day). */
function writeHistory(file, point) {
  let history = { points: [] };
  try {
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (old && Array.isArray(old.points)) history = old;
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`history.json could not be read, so it was left as it is: ${err.message}`);
  }
  history.points = history.points.filter((p) => p && p.date !== point.date);
  history.points.push(point);
  // Recount every day the same way, so the total stays comparable if its definition changes.
  for (const p of history.points) if (p.marketplace) p.total = totalOf(p);
  history.points.sort((a, b) => (a.date < b.date ? -1 : 1));
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(history, null, 1) + '\n');
  fs.renameSync(tmp, file);
  console.log(`history.json: ${history.points.length} day(s), total ${point.total}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
