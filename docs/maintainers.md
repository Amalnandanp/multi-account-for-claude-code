# Maintainer notes

Detail that is needed now and then, kept out of `CLAUDE.md` so that file stays short. `CLAUDE.md` has the rules for writing code; this file has design, image, workflow and usage-history detail, and the one-time release setup.

## Design source
- Figma file `j1jhUcEbNLhHWbBHQtZVty` (use only this one; the older `ZJV402aekdXc5VNVjc57mV` is out of date). Pages: 00 Cover & style guide (brand, the `Sidebar colour` variables with Dark/Light modes, `Sidebar/` text styles, UI elements), 01 Product (current screens, one board per sidebar section with its flows, and the status bar), 02 README & store media (banner and feature images, one stage per board), 03 Version log, 04 Roadmap, 05 Skills dashboard (the dashboard's sections, one board per release as built), 99 Archive & work area.
- The plan badge glyphs are the `icon/plan-*` frames inside the `Plan badge` symbols (12 px, 0.7 px lines, exported as `media/icons/plan-*.svg`, shown at 14 px on the card and 13 px in the hover card); `scripts/build-icons.js` (`npm run icons`) rebuilds `media/icons.js` from `media/icons/*.svg` and scales icons that are not 16 px into the shared 16 px viewBox.
- Avatars and plan badges are monochrome, as in the Figma design.

## Names and stores
- The Marketplace publisher `amalnandanp` was created on 2026-12-03. The package `name` is `claude-account-manager` because `multi-account-for-claude-code` was taken on the Marketplace by another publisher; the GitHub repo keeps its old name.
- The Open VSX namespace `amalnandanp` is verified.

## Status bar hover card
`hoverCard()`, 280 px, no border of its own: the hover box itself can't be styled by an extension. Avatar, name, email and the plan as a pill; then the first two limits side by side (a ring coloured by `fullLevel()`, `cardLimitName()`, and `ringNotes()`: the reset, then the time, weekly pace or "Limit reached"), and any other limit as a bar below. `hoverButtons()` draws the row under it: each button is an image inside a command link, since a hover allows no buttons; the dashboard button passes the account's id. Icons come from `media/icons.js` (`iconPaths()`); text is placed by explicit baselines, not `dominant-baseline`.

## Images
- `images/icon.png` is the marketplace icon (256 px, Figma `Logo` theme=Light @2x, with the cream export background keyed out so the corners are transparent). Since v2.1.2 both `Logo` variants are the high-contrast ink tile (#1E1A28; peach #F4A27E, sky #7DB6EC, overlap #A98BE0, cream dot #F7F3EE).
- `images/activity-bar.svg` is the activity bar icon. `images/glyphs.woff` holds the `accounts` icon as a font glyph (U+E000) for the status bar (`contributes.icons` → `account-switcher-accounts`), drawn with true arcs.
- `images/readme-banner.webp` is the README banner (not packaged). `images/readme/feature-*.webp` are the ten README feature images (not packaged), exported at 2x (2560 px wide) and saved as WebP at 1760 px, quality 85 (`cwebp -q 85 -resize 1760 0`), so each is under 80 KB; the banner is saved the same way. They come from the `README feature images` boards (named by the release that changed them) on the 02 README & store media page: dark banner background, panels captured from the extension code with made-up accounts, and handwritten Caveat notes with dotted arrows.

## Weekly pace
Weekly pace (`weeklyPace()`): weekly limits only, from 24 h into the week and until reached; `time` = share of the 7-day window gone (the tick), Under / On / Ahead of pace within ±5 points. Never on the 5-hour session (it starts with the first message and comes in bursts). `cardUsage()` passes `level`, `pace` and `time` to the Accounts view.

## Tooltips
`media/tooltips.js` places its tooltip below its element or above it when there is no room, always inside the view.

## Rating card
`ratingDue()` shows the sidebar card once: 7 days after the extension was first seen (`globalState` `rating.firstSeen`) and after 3 switches (`rating.switches`, counted in `useAccount`). Later sets `rating.nextAt` 30 days ahead; Rate it and Don't ask again set `rating.done`. It is hidden during a sign-in. Rate it opens `reviewUrl()`: the Marketplace in VS Code, Open VSX elsewhere. The extension cannot see whether a rating was left, so Rate it ends the asking. The card shows `images/icon.png`, so the webview's `localResourceRoots` include `images/`.

## Help links in the dashboard's menu
How switching works (`extension.open` on the extension's own page, falling back to the bundled README) and What's new (bundled CHANGELOG.md in Markdown preview) stay in the editor and end with ›; Report a problem (`issueUrl()`: a new GitHub issue pre-filled with extension, editor and system versions only), Rate the extension, View on GitHub and Buy me a coffee open the browser and end with ↗. `updatedLabel()` turns the version's changelog date (`releaseDate()`) into the badge on What's new: **New** for 10 days, with "Updated today / yesterday / N days ago" as its tooltip. The version is under the links. The side panel's Settings has small icon buttons for Rate the extension, View on GitHub and Buy me a coffee, and the version, with that badge beside it ("Updated today", after 10 days grey with the date); a click opens What's new.

## Sign in again
**Sign in again** starts the normal sign-in; for an account that was already signed in (`pending.again`) the card stays, with the code box over it and a footer joined under it, and success shows "… is signed in again." without the switch prompt.

## Project pin
The pin reminder (`pinOnStart()`) asks on every start (open or reload) except the reload right after a switch away from the pinned account (`reloadForSwitch()` sets `pin.skipNextReminder`, the next start clears it). The outline pin shows only with at least two signed-in accounts; a pinned card always keeps its filled pin.

## Status bar reset text
`resetShort()`: a countdown `in 1 hr 40 min` under 2 hours, redrawn each minute; then the time today, `tomorrow`, weekday within 6 days, else the date.

## Publish workflow
`.github/workflows/publish.yml` publishes a release: on a published GitHub Release (tag `v<version>` or `<version>`, must equal `package.json` `version`) or by hand (Actions → Publish → Run workflow, with the tag).
- Job `build` (read-only) runs the tests, `npm audit` and `npm run package`.
- Job `publish` (environment `release`, read-only token, `npm ci --ignore-scripts`) uploads that same `.vsix` to the Marketplace with `vsce publish --oidc --packagePath` (Trusted Publishing: `id-token: write`, no token; repo variable `PUBLISH_MARKETPLACE=false` skips it) and to Open VSX with `ovsx publish --trusted-publishing` (also OIDC, no token; `ovsx` is a pinned devDependency).
- No token secrets are stored; job `attach` (the only one with `contents: write`) adds the `.vsix` to the release.
- Azure DevOps global PATs were retired on 2026-12-01, so the Marketplace has no token path in CI. The Marketplace OIDC exchange gives a 15-minute credential and each OIDC token can be exchanged only once, so don't add retries around that step.
- Actions are pinned to commit SHAs.

## Badges workflow
`.github/workflows/badges.yml` (daily cron + manual run) runs `scripts/marketplace-badges.js`, which queries the Marketplace gallery API and writes shields endpoint files (`version.json`, `installs.json`, `downloads.json` (every download, updates included), `rating.json`).
- It also adds the day's numbers to `history.json` (one point per day, earlier days carried over from the branch: Marketplace statistics, Open VSX downloads and rating, GitHub stars, forks, watchers, open issues, commits, releases and release downloads, and `total` = Marketplace installs + Open VSX downloads, the numbers each store shows; recounted for every day on each run; a source that fails is left out of that day).
- They are force-pushed as one commit to the orphan `badges` branch (only when changed), and the README badges read them from raw.githubusercontent.com.
- shields.io retired its own Marketplace badges; the Open VSX badges are plain shields `open-vsx/*` badges.
- The two rating badges are left out of the README until the first rating arrives (they would read "no ratings yet"/"unrated"); add them back then: `https://img.shields.io/endpoint?url=<raw badges/rating.json>` and `https://img.shields.io/open-vsx/rating/amalnandanp/claude-account-manager`. `rating.json` is still written daily.

## Usage history maths
- Each reading adds what the weekly % grew since the previous reading of the same window (same reset time ±1 h); the first reading of a window adds all of it.
- Week = calendar days (`weekBounds()`: the start day from the reset time, then midnights, then the reset day until the reset time; a part day under 2 h joins its neighbour), so usually 8 bars; Day = calendar hours.
- The forecast starts 24 hours into the week and two days after history began (`forecastFrom`, shown as "The forecast starts today at 5:30 pm."): the average day so far, or the usual amount per weekday once two full past weeks are saved. With at least one full past week it starts at once: in the first 24 hours it goes by the past weeks' days (`basis` `lastWeek` or `usual`). The forecast stops at 100%: later days are `limit` slots with no bar.
- A weekly % of 100 counts as reached (the exact value counts; what is shown is rounded up, as Claude does); the card then says when (`reachedAt`, the first reading at that level) and no day is predicted.
- Sessions: `sessionsOf()` groups readings by 5-hour reset time (±10 min) into `{start, end, peak}`.
- `eventsOf()` gives each weekly increase to its reading's session when that session began under 5 h after the previous reading, or when the increase is at most `FITS_IN_SESSION` (0.35) × the reading's 5-hour %; a reading whose new 5-hour window is still at 0% gives its increase to the previous reading's session when that one ended between them; otherwise (and for the first reading ever) it stays unsplit.
- `sessionParts()` splits a time range into sessions (`value` in range, `total` overall) plus one `unknown` entry. Week slots carry `sessions` (blocks shaded `lv1`–`lv4` by 5-hour peak: under 25/50/80%, then 80%+); the week has `sessionCount` (each session once) and `fullSession` (weekly % per 100% of 5-hour, from ≥3 sessions that reached 10%); Day has `sessions` with `from`/`continues`/`now`.

## Release setup (one time, done by the repo owner on the store and GitHub websites)
1. **Marketplace Trusted Publishing**: on https://marketplace.visualstudio.com/manage, open publisher `amalnandanp` → **Trusted Publishing** → expand **Create**. Policy name: `Release workflow`; Repository owner: `Amalnandanp`; Repository: `multi-account-for-claude-code`; Workflow: `publish.yml`; Environment: `release`. Select Create. The first successful run activates the policy. No token or secret is needed.
2. **Open VSX trusted publisher**: on https://open-vsx.org, signed in, Settings → Access Tokens → **Set up a trusted publisher** (or https://open-vsx.org/user-settings/trusted-publishers), for namespace `amalnandanp`: provider GitHub, repository `Amalnandanp/multi-account-for-claude-code`, workflow `publish.yml`, environment `release`. The repo is public, so no registration code is needed. No token or secret is needed.
3. **`release` environment**: on GitHub, repo Settings → Environments → New environment `release`. Add **Required reviewers** (yourself) so every publish waits for your approval, and under Deployment branches and tags choose Selected branches and tags and add the tag rule `v*` (release runs) and the branch `master` (manual runs). The environment needs no secrets. Its name must stay `release` to match both trusted publishers.
4. **Badges**: after this is merged, run Actions → Badges → Run workflow once to create the `badges` branch (it then runs daily). If a branch ruleset blocks it, allow `github-actions` to push `badges`.
5. A failed publish can be re-run from Actions → Publish → Run workflow with the tag (a new run gets a fresh OIDC token).
