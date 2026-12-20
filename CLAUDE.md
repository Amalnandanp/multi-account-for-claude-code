# Account Hub for Claude Code (store name "Account Hub for Claude Code: Account Switcher & Usage Limits"; formerly Account Hub for Claude, Account Switcher for Claude, and Multi-Account for Claude Code)

A VS Code extension that switches the Claude Code extension (and the `claude` CLI in integrated terminals) between several Claude accounts. It works by pointing `CLAUDE_CONFIG_DIR` at a separate config folder for each account. Plain JavaScript, no build step.

Rarely needed detail (Figma pages, hover card drawing, image export settings, publish and badges workflows, usage-history maths, one-time release setup) is in `docs/maintainers.md`.

## Layout
- `src/extension.js`: all the logic (status bar, sidebar webview provider, commands, sign-in through `claude auth`, terminal env).
- `src/skills.js`: Skills scanner (no UI yet). `scan()` finds the skills one account can use in the open workspace and works out each one's state; `createWatcher()` and `createCache()` keep the list current. Rules under Skills below.
- `src/history.js`: Usage history. Saves readings of each account's weekly and 5-hour % and builds the Week, Day and Models views from them (Models from Claude Code's session files).
- `media/sidebar.js` (Accounts view), `media/usage.js` (Usage view), `media/settings.js` (Settings view) and `media/sidebar.css` (shared styles): the three sidebar webviews. `media/tooltips.js` is loaded in all three: one floating tooltip for every `data-tip`, `.info` and `.meter` element (no native `title` tooltips). Surfaces are mixed from VS Code theme tokens; the only accent is lilac (one hue, with green for active/success and pale red for errors). `media/icons.js` holds the design's 16 px icons (generated from `media/icons/*.svg` by `npm run icons`, `currentColor`); codicons are no longer used.
- Design source: Figma file `j1jhUcEbNLhHWbBHQtZVty` (use only this one).
- Colour by how full (`fullLevel()`): bars and the avatar ring are lilac under 75%, warm from 75%, peach from 90%, pale red at 100% (CSS `--full-warm/-hot/-max`, light-theme shades of their own); the status bar text uses the contributed colours `accountSwitcher.statusWarning` (75%) and `accountSwitcher.statusCritical` (90%), and VS Code's warning background at 100%.
- Weekly pace (`weeklyPace()`): weekly limits only, never on the 5-hour session; `cardUsage()` passes `level`, `pace` and `time` to the Accounts view. Rules in `docs/maintainers.md`.
- `package.json`: manifest. `publisher` is `amalnandanp`. The package `name` is `claude-account-manager` (Marketplace ID `amalnandanp.claude-account-manager`); the GitHub repo keeps its old name (`repository` → https://github.com/Amalnandanp/multi-account-for-claude-code). Command and setting ids keep the old `claudeMultiAccount.` prefix so existing settings keep working.
- `images/`: `icon.png` (marketplace icon), `activity-bar.svg`, `glyphs.woff` (the status bar `accounts` glyph, U+E000, `contributes.icons` → `account-switcher-accounts`). The README banner and `images/readme/feature-*.webp` are not packaged.

## Status bar and Accounts view
- The status bar shows the active account's highest limit, named (`statusUsage()`): `5h 42%`, `week 87%`, `Opus week 91%`; once reached, `week limit · resets Sun 5:30 pm` (`resetShort()`). Pointing shows the hover card (`hoverCard()`); a click opens the account picker (VS Code cannot open an extension's hover card from a click). Signed out it opens the Accounts view; an unknown account opens the picker. Every avatar uses the outlined style; the active account is marked by its Active pill and border, not its avatar.
- Accounts view messages (`notices`, each with `at`, plus `listNotice`/`listNoticeAt`) all show in one area at the top (`messages()`), newest first, led by the account name in bold; confirmations fade after 6 s, errors stay until dismissed. Steps the user acts on (paste code, rename problems, Remove/Sign out confirmations) stay in the card. A click on a signed-in card's free space (or Enter/Space on the focused card) toggles More details; it never switches.
- Times are always am/pm ("5:29 pm"), never the system's 24-hour format: use `clock()` (in `src/extension.js`, `media/sidebar.js` and `media/usage.js`), not `toLocaleTimeString`.

## Tests and CI
- `npm test` runs the fourteen `test/*.test.js` files listed in `package.json` (no dependencies): they load `src/extension.js` with a stubbed `vscode` and a fake `claude`, in a temp HOME. The kill, quick-add, card-actions and sign-in-expiry tests are POSIX only (they use shell scripts as fake programs). Add a check there when changing `refreshUsage`, `runClaude`, `stopChild` or `quickAdd`.
- `.github/workflows/ci.yml` runs the tests, `npm audit`, `vsce package` and a package-contents check on every PR (Ubuntu and macOS, read-only token). `test/**` and `docs/**` are excluded from the `.vsix`.
- `.github/workflows/publish.yml` publishes a GitHub Release to the Marketplace and Open VSX through OIDC trusted publishing (no token secrets; environment `release`). `.github/workflows/badges.yml` writes the README badge data to the orphan `badges` branch daily. Details: `docs/maintainers.md`.

## How it works
- The account list is in `~/.claude-multi-account.json` (`{version, accounts:[{id,label,configDir}]}`), shared across all VS Code profiles. An empty `configDir` means the default `~/.claude` folder.
- The active account is the `CLAUDE_CONFIG_DIR` entry in `claudeCode.environmentVariables`. Claude Code declares that setting with `machine` scope, so only the User value counts and VS Code refuses workspace writes.
- A project pin is `workspaceState` `pin.accountId`, a reminder only: `pinOnStart()` shows a Switch / Not now notification when the project opens with another account and the pinned one `canUse()` (signed in, not expired or duplicate, 5-hour and weekly limits under 100%). It never switches by itself (the account setting is shared by all windows). A pre-2.5.0 pin (a workspace `CLAUDE_CONFIG_DIR`) becomes a pin only in a trusted workspace.
- Each account's details (`profile`: email, name, org, role, accountUuid, plan) are saved in the store the first time they are seen (`saveProfiles()`, on every `refreshAll`) and kept current while the folder's `oauthAccount` names the same `accountUuid`. Other Claude apps that use the default folder (the Claude desktop app, `claude` in a plain terminal) write their own account into `~/.claude.json` while the folder's sign-in stays the same, so when `oauthAccount` names another account `accountInfo()` returns the saved details (`overwrittenBy` set), and `usageOf()` also accepts usage tagged with that account. A sign-in through the card replaces the saved details (`finishLogin` reads the folder without them); sign-out and a refused duplicate sign-in forget them.
- One email may be connected to one account only. `snapshot()` marks later duplicates, and a sign-in that duplicates another account is signed out again.
- Account details (email, organization, plan) are read from `<configDir>/.claude.json` → `oauthAccount`, or from `~/.claude.json` for the default account. `claude auth login` does not always write `oauthAccount`, so `claude auth status --json` (run with that folder's `CLAUDE_CONFIG_DIR`) is the fallback and the check after a sign-in.
- Sign-in runs `claude auth login` as a child process (no terminal) with the account's `CLAUDE_CONFIG_DIR`. The CLI opens the browser itself and prints the link and a "Paste code here" prompt; the sidebar shows the link and writes the pasted code (`code#state`) to stdin. A bad code makes the CLI exit 1 with a message. Sign-out runs `claude auth logout`.
- `findClaude()` looks at the `claudeMultiAccount.claudePath` setting, PATH, usual install folders, then `<anthropic.claude-code extension>/resources/native-binary/claude`. `checkDeps()` feeds the sidebar's missing/outdated banner.
- Usage comes from `cachedUsageUtilization` in the same `.claude.json` (written by Claude Code, the data behind `/usage`; `utilization.limits[]` with kind/percent/resets_at). The extension never reads credentials or calls the network itself. `refreshUsage()` runs `claude -p /usage --output-format json --safe-mode --setting-sources user --no-session-persistence` (no model call) in a fresh `mkdtemp` folder when the cache is >10 min old (start-up, focus, 5-min timer, switch; Refresh forces it with a 15 s debounce), one at a time. It is skipped when signed out, for an untrusted workspace pin, and once the CLI rejects the flags.
- **Signed in with** (More details): `signedInWith()` turns `claude auth status --json` (`authMethod`, `apiProvider`, `apiKeySource`) into a value plus an optional ⓘ note, saved in `loginState` by `checkSignInExpiry()`. It shows only what the CLI states outright; anything unclear (an `apiKeyHelper` alone, unknown values, no reading yet) hides the row. With a subscription and a key both found it names both, never which one Claude uses.
- `claudeEnv()` gives every `claude` run the User `claudeCode.environmentVariables` (except `CLAUDE_CONFIG_DIR`, which is always the account's folder), like the Claude Code panel; never the workspace value.
- Pro and Team usage caches have no dollar amounts (`limit_dollars` etc. are null), so only percentages are shown.

## Usage history
- `recordHistory()` (on every `refreshAll` and every minute) adds a reading per signed-in, non-duplicate account when its `cachedUsageUtilization.fetchedAtMs` is newer than the last one: `[t, weekly %, weekly reset, 5-hour %, 5-hour reset]` in `~/.claude-multi-account-history.json` (mode 600, atomic write, 10 weeks kept, removed with the account). History starts at install; nothing before it can be known.
- Week view = calendar days (`weekBounds()`), Day view = calendar hours, with a forecast and 5-hour sessions (`sessionsOf()`, `eventsOf()`, `sessionParts()`). The rules for how increases are counted, when the forecast starts and how sessions are split are in `docs/maintainers.md`.
- Models reads `<config folder>/projects/**/*.jsonl` (no links followed, files changed since the week began), only `type: assistant` lines with `message.usage`: model, timestamp and tokens (input + cache writes + output; each `message.id` once). Text is never kept. The Claude desktop app saves its sessions (`entrypoint: claude-desktop`) in `~/.claude` whichever account it is signed in as: `modelSources()` gives them to the account whose saved `profile.accountUuid` matches `~/.claude.json` `oauthAccount`, and leaves them out of the default folder's account (only when the default account's own `accountUuid` is known and differs). Read in the background when the Models view is shown, cached 5 minutes.
- The Usage view keeps the picked account, view and offset in the provider (`sel`); the webview sends `pick`, `view` and `nav`.

## Skills
- Each account has its own personal skills folder, `<config folder>/skills/<name>/SKILL.md` (`~/.claude/skills` for the default account). `scan({ account, workspaceFolders })` also reads project skills (`.claude/skills` in each open folder and its parents up to the repository root, never the home folder), nested `<subdir>/.claude/skills` (named `subdir:name`; `node_modules`, `.git` and other build folders skipped, depth and count limits in `LIMITS`), old commands (`.claude/commands/**/*.md`, `a/b.md` is `a:b`), skills of installed plugins enabled in settings (`plugins/installed_plugins.json`, named `plugin:name`), company skills (`<managed folder>/.claude/skills`) and claude.ai skills (`skills/synced/<bucket>/`, named `anthropic-skills:name`). Plugin, company and claude.ai skills are `readOnly`. Read only: the scanner never writes.
- On a name clash the copy Claude Code loads wins and the others get `hiddenBy`: company beats personal beats project, a skill beats a command, the project copy nearest the open folder wins.
- State (`effectiveState()`): `skillOverrides` from the user `settings.json`, then each project's `.claude/settings.json` and `.claude/settings.local.json` (farthest folder first), then managed settings (later wins; unknown values ignored, plugin skills never overridden); a `Skill(...)` deny rule stops Claude starting it; `disable-model-invocation` and `user-invocable` from the header. Result `state` on / name-only / user-only / off and `invokedBy` both / you / claude / none.
- The header reader (`parseFrontmatter()`) has no dependency. A header that does not parse gives no fields and a `parseError` (Claude Code still loads the skill); an unquoted `: ` in a value is a `parseWarnings` entry.
- Symlinked skill folders are followed once and read once per real folder; a link back into its own skills folder is skipped. Symlinked folders are never walked when looking for nested skills.

## Rating card
`ratingDue()` shows a one-time rating card (after 7 days and 3 switches); details in `docs/maintainers.md`.

## Usage alerts and Settings view
- The Settings view (`claudeMultiAccount.settingsView`, collapsed by default) writes user settings only: `reloadAfterSwitch` (`always`/`ask`), `terminalFollowsAccount`, `pinReminder`, `alerts.fiveHourLimit`, `alerts.weeklyLimit`, `alerts.levels` (subset of 50/80/100, default 80 and 100), `alerts.signInExpiry`, and under Smart alerts `alerts.sessionReset` and `alerts.fastUse` (off by default); the rest are on by default. Explanations live in ⓘ tooltips, not grey lines.
- Settings › Help (How switching works, What's new, Report a problem, Rate the extension, Buy me a coffee; `issueUrl()`, `updatedLabel()`): details in `docs/maintainers.md`.
- `checkLimitAlerts()` runs on every refresh and every minute, only in the focused window, for the active account. `nextLimitAlert()` shows the highest newly crossed level once per limit window; `globalState` `alerts.fired` keeps `{accountId: {kind: {resetsAt, level}}}`. A reset time within 30 min counts as the same window.
- Smart alerts (`checkSmartAlerts()`, every minute and on refresh, focused window, every signed-in non-duplicate account): `alerts.sessionReset` (default on) uses `resetAlerts()` to remember limits seen at 100% (`globalState` `alerts.full`, `{accountId: {kind: resetsAtMs}}`) and announces each once after its reset time (not when over 12 h late). `alerts.fastUse` (default off) uses `history.fastUse()` (≥10% of the week within 45–90 min, ≥3× the usual % per hour of use over the last 14 days, fresh reading, ≥5 hours of history; otherwise nothing), at most once a day per account (`alerts.fastUse` in `globalState`).
- `checkSignInExpiry()` runs `claude auth status --json` per signed-in account only when `expiryCheckDue()`: no saved answer (new account or install), the last day before `loginExpiresAt` starts, that time passes (a timer is set for it), every 10 min while run out, or every 6 h for accounts with no date. Answers are kept in `loginState` and `globalState` `signIn.state`, so cards show them at start-up. `isExpired()` (overlay) is true when the CLI says signed out, or when an answer taken after `loginExpiresAt` still gives that date (Claude Code keeps `loggedIn: true` then); a renewed date or a sign-in clears it. It warns once per expiry date (`alerts.expiryWarned`) within the last day. **Sign in again** starts the normal sign-in (`pending.again` for an account that was already signed in).

## Security rules (keep these when changing code)
- Never run a program chosen by workspace settings: read `claudePath` only from `inspect().globalValue`; skip relative PATH entries.
- Terminals get `CLAUDE_CONFIG_DIR` only for a folder in the account list. A project's own settings never choose the account; an old workspace pin is read only in a trusted workspace.
- Background `claude` runs (usage refresh) keep `--safe-mode --setting-sources user`, and a fresh `mkdtemp` cwd.
- Delete folders only through `canDeleteFolder()`.
- Show/open only URLs that pass `safeUrl()` (Anthropic hosts, https), plus the fixed store review pages in `REVIEW_URLS` and the fixed Help pages in `HELP_URLS` (new GitHub issue, Buy me a coffee).
- Webview: everything from files goes through `esc()`; tooltips use `appendText` for data.
- Write the store only with `writeStore()` (atomic). Never overwrite an unreadable store without backing it up.

## Changelog rules
- Every release gets `## <version> — <YYYY-MM-DD>` (newest first), then only the sections it needs, always in this order: `### New features` (something users can do that they couldn't before), `### Design and usability` (how existing things look or behave), `### Fixes` (something that was broken now works), `### Security and privacy`, `### Under the hood` (tests, requirements, packaging; only what a user might care about).
- One bullet per change, written for users: what they see or can do now. Bold the name of a headline feature. Name buttons and settings exactly as the UI shows them.
- No internal process: no "we found/verified/concluded", no research, no comparisons with other extensions, no repo or CI chores (workflows, badges, README edits). Those stay out of the changelog.
- Add the entry in the same PR as the change, under the version being prepared.

## Public files (the repo is public)
README, CHANGELOG, CLAUDE.md, `docs/`, SECURITY, code comments, commit messages, PR descriptions and release notes are all public. Describe features and decisions as plain facts ("Switching reloads the window"), never how we arrived at them. Keep out of them: market or competitor research, other extensions' names or numbers, plans and roadmap, design-review notes, and anyone's personal details (account names, emails, folders, local setup). Those belong in private notes only.

## Build and install locally
Node 16 is the shell default and is too old for vsce, so use Node 22 from nvm. `@vscode/vsce` is a pinned devDependency (with a `minimatch` override that keeps `npm audit` clean):
```
source ~/.nvm/nvm.sh && nvm use 22
npm install
npm run package
```
`npm run package` writes `dist/claude-account-manager-<version>.vsix` (`dist/` is ignored by git and left out of the package). The same file is uploaded to the VS Code Marketplace and Open VSX.
To install a rebuilt package locally, run `code --install-extension <vsix> --force` (add `--profile "<name>"` for each VS Code profile you use).

## Releases
- For a new version: bump `version`, update CHANGELOG, merge to master, then create a GitHub Release with tag `v<version>`; the Publish workflow uploads to both stores. Uploading the `.vsix` by hand on marketplace.visualstudio.com/manage and open-vsx.org still works as a fallback. One-time store and environment setup: `docs/maintainers.md`.
- Open VSX (Cursor, Windsurf, VSCodium, Antigravity): https://open-vsx.org/extension/amalnandanp/claude-account-manager. Cursor's own store mirrors Open VSX with a delay.
- Keep the README's "unofficial, not affiliated with Anthropic" disclaimer. Don't start the extension name with "Claude".
- Version history is in CHANGELOG.md.
