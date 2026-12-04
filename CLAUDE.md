# Account Switcher for Claude (formerly Multi-Account for Claude Code)

A VS Code extension that switches the Claude Code extension (and the `claude` CLI in integrated terminals) between several Claude accounts. It works by pointing `CLAUDE_CONFIG_DIR` at a separate config folder for each account. Plain JavaScript, no build step.

## Layout
- `src/extension.js`: all the logic (status bar, sidebar webview provider, commands, sign-in through `claude auth`, terminal env).
- `media/sidebar.js` (Accounts view), `media/usage.js` (Usage view) and `media/sidebar.css` (shared styles): the two sidebar webviews. Surfaces are mixed from VS Code theme tokens; the only accent is lilac (one hue, with green for active/success and pale red for errors); avatars and plan badges are monochrome, as in the Figma design. `media/icons.js` holds the design's 16 px icons (generated from `media/icons/*.svg`, `currentColor`); codicons are no longer used.
- Design source: Figma file `j1jhUcEbNLhHWbBHQtZVty` (use only this one; the older `ZJV402aekdXc5VNVjc57mV` is out of date). The plan badge glyphs are the `icon/plan-*` frames inside the `Plan badge` symbols (12 px, exported as `media/icons/plan-*.svg`); `scripts/build-icons.js` (`npm run icons`) rebuilds `media/icons.js` from `media/icons/*.svg` and scales icons that are not 16 px into the shared 16 px viewBox. The status bar hover card draws the badge with its plan glyph, reading the paths from `media/icons.js` (`iconPaths()`); its text is placed by explicit baselines, not `dominant-baseline`.
- `package.json`: manifest. `publisher` is `amalnandanp` (Marketplace publisher created 2026-12-03). `repository` points at https://github.com/Amalnandanp/multi-account-for-claude-code.
- `images/icon.png` is the marketplace icon (256 px, Figma `Logo` theme=Light @2x, with the cream export background keyed out so the corners are transparent). Since v2.1.2 both `Logo` variants are the high-contrast ink tile (#1E1A28; peach #F4A27E, sky #7DB6EC, overlap #A98BE0, cream dot #F7F3EE). `images/activity-bar.svg` is the activity bar icon. `images/glyphs.woff` holds the `accounts` icon as a font glyph (U+E000) for the status bar (`contributes.icons` → `account-switcher-accounts`), drawn with true arcs. `images/readme-banner.png` is the README banner (not packaged). `images/readme/` holds the README GIFs and screenshots (not packaged), exported at 2x from the Figma board `09 README media` and boards 04–07; the GIFs add a caption bar and cross-fades. Command and setting ids keep the old `claudeMultiAccount.` prefix so existing settings keep working. The package `name` is `claude-account-manager` (Marketplace ID `amalnandanp.claude-account-manager`), because `multi-account-for-claude-code` was taken on the Marketplace by another publisher; the GitHub repo keeps its old name.

## Tests and CI
- `npm test` runs `test/usage-refresh.test.js`, `test/process-kill.test.js`, `test/quick-add.test.js` and `test/tooltip.test.js` (17 checks, no dependencies): they load `src/extension.js` with a stubbed `vscode` and a fake `claude`, in a temp HOME. The kill and quick-add tests are POSIX only (they use shell scripts as fake programs). Add a check there when changing `refreshUsage`, `runClaude`, `stopChild` or `quickAdd`.
- `.github/workflows/ci.yml` runs the tests, `npm audit`, `vsce package` and a package-contents check on every PR (Ubuntu and macOS, read-only token). `test/**` is excluded from the `.vsix`.
- `.github/workflows/publish.yml` publishes a release: on a published GitHub Release (tag `v<version>` or `<version>`, must equal `package.json` `version`) or by hand (Actions → Publish → Run workflow, with the tag). Job `build` (read-only) runs the tests, `npm audit` and `npm run package`; job `publish` (environment `release`, read-only token, `npm ci --ignore-scripts`) uploads that same `.vsix` with `vsce publish --packagePath` and `ovsx publish` (`ovsx` is a pinned devDependency); job `attach` (the only one with `contents: write`) adds the `.vsix` to the release. A store whose secret (`VSCE_PAT` / `OVSX_PAT`) is missing is skipped with a notice. Actions are pinned to commit SHAs.
- `.github/workflows/badges.yml` (daily cron + manual run) runs `scripts/marketplace-badges.js`, which queries the Marketplace gallery API and writes shields endpoint files (`version.json`, `installs.json`, `rating.json`); they are force-pushed as one commit to the orphan `badges` branch (only when changed), and the README badges read them from raw.githubusercontent.com. shields.io retired its own Marketplace badges; the Open VSX badges are plain shields `open-vsx/*` badges.

## How it works
- The account list is in `~/.claude-multi-account.json` (`{version, accounts:[{id,label,configDir}]}`), shared across all VS Code profiles. An empty `configDir` means the default `~/.claude` folder.
- The active account is the `CLAUDE_CONFIG_DIR` entry in `claudeCode.environmentVariables`. That setting is a user setting, or a workspace setting when the project is pinned.
- One email may be connected to one account only. `snapshot()` marks later duplicates, and a sign-in that duplicates another account is signed out again.
- Account details (email, organization, plan) are read from `<configDir>/.claude.json` → `oauthAccount`, or from `~/.claude.json` for the default account. `claude auth login` does not always write `oauthAccount`, so `claude auth status --json` (run with that folder's `CLAUDE_CONFIG_DIR`) is the fallback and the check after a sign-in.
- Sign-in runs `claude auth login` as a child process (no terminal) with the account's `CLAUDE_CONFIG_DIR`. The CLI opens the browser itself and prints the link and a "Paste code here" prompt; the sidebar shows the link and writes the pasted code (`code#state`) to stdin. A bad code makes the CLI exit 1 with a message. Sign-out runs `claude auth logout`.
- `findClaude()` looks at the `claudeMultiAccount.claudePath` setting, PATH, usual install folders, then `<anthropic.claude-code extension>/resources/native-binary/claude`. `checkDeps()` feeds the sidebar's missing/outdated banner.
- Usage comes from `cachedUsageUtilization` in the same `.claude.json` (written by Claude Code, the data behind `/usage`; `utilization.limits[]` with kind/percent/resets_at). The extension never reads credentials or calls the network itself. `refreshUsage()` runs `claude -p /usage --output-format json --safe-mode --setting-sources user --no-session-persistence` (no model call) in a fresh `mkdtemp` folder when the cache is >10 min old (start-up, focus, 5-min timer, switch; Refresh forces it with a 15 s debounce), one at a time. It is skipped when signed out, for an untrusted workspace pin, and once the CLI rejects the flags.

## Security rules (keep these when changing code)
- Never run a program chosen by workspace settings: read `claudePath` only from `inspect().globalValue`; skip relative PATH entries.
- Terminals get `CLAUDE_CONFIG_DIR` only for a folder in the account list, and not from a pin in an untrusted workspace.
- Background `claude` runs (usage refresh) keep `--safe-mode --setting-sources user`, a fresh `mkdtemp` cwd, and skip an untrusted workspace pin.
- Delete folders only through `canDeleteFolder()`.
- Show/open only URLs that pass `safeUrl()` (Anthropic hosts, https).
- Webview: everything from files goes through `esc()`; tooltips use `appendText` for data.
- Write the store only with `writeStore()` (atomic). Never overwrite an unreadable store without backing it up.

## Build and install locally
Node 16 is the shell default and is too old for vsce, so use Node 22 from nvm. `@vscode/vsce` is a pinned devDependency (with a `minimatch` override that keeps `npm audit` clean):
```
source ~/.nvm/nvm.sh && nvm use 22
npm install
npm run package
```
`npm run package` writes `dist/claude-account-manager-<version>.vsix` (`dist/` is ignored by git and left out of the package). The same file is uploaded to the VS Code Marketplace and Open VSX.
To install a rebuilt package locally, run `code --install-extension <vsix> --force` (add `--profile "<name>"` for each VS Code profile you use).

## Status (2026-12-03)
- v1.2.0 adds the Usage view and fixes "Not signed in" after sign-in, plus clear duplicate-account errors. v1.3.0 makes Remove sign the account out and move its folder to the Trash. v1.4.0: one-click Add (auto name and folder, `auto`/`createdFolder` markers in the store until sign-in succeeds; unfinished adds are discarded), Usage shows only the active account, personal-plan org hidden. v1.5.0: sign-in in the sidebar without a terminal (link with open/copy, code box), checks for a missing or outdated Claude Code. v1.6.0: switching reloads the window automatically (`reloadAfterSwitch` defaults to `always`). v1.7.0: security and reliability review (see CHANGELOG). v1.8.0: hover with plan beside the name and usage donuts (SVG data URIs in a `supportHtml` MarkdownString), email/organization icons in the sidebar. v2.0.0: redesign from Figma (name, logo, icons, cards, inline rename/remove, sign-in card, status bar % with peach warning, hover card, quick pick avatars). v1.9.0: hover usage as boxed cards (one SVG, ink picked from the theme kind), plan badge colours (`PLAN_COLORS` / `.tag.plan-*`), bigger % and a "left" hover card in the Usage view. Pro/Team caches have no dollar amounts (`limit_dollars` etc. are null), so only percentages are shown for them. v2.1.0: one-hue lilac design from the new Figma file: status pill (Active/Inactive/Switched) is the only way to activate from a card, hover actions Rename/Sign out/Remove, two-letter monochrome avatars, outline plan badges, "Reload window after switching" checkbox (sets `reloadAfterSwitch` to `always`/`ask`), stacked hover panels with 60 px rings. v2.1.1: usage refreshes itself through `claude -p /usage` (stale data after a night away was the bug). See "Security rules" for how that run is locked down.

## Next steps
1. Published on the Marketplace on 2026-12-03 as `amalnandanp.claude-account-manager` (2.2.0 is current). For a new version: bump `version`, update CHANGELOG, merge to master, then create a GitHub Release with tag `v<version>`; the Publish workflow uploads to both stores (see "Tests and CI" and "Release setup"). Uploading the `.vsix` by hand on marketplace.visualstudio.com/manage and open-vsx.org still works as a fallback.
2. Open VSX (Cursor, Windsurf, VSCodium, Antigravity): live since 2.2.0 at https://open-vsx.org/extension/amalnandanp/claude-account-manager, namespace `amalnandanp` verified. Cursor's own store mirrors Open VSX with a delay.
3. Keep the README's "unofficial, not affiliated with Anthropic" disclaimer. Don't start the extension name with "Claude".

## Release setup (one time, done by the repo owner; Claude never handles the tokens)
1. **`VSCE_PAT`**: on https://dev.azure.com, User settings → Personal access tokens → New Token. Organization: **All accessible organizations**; Scopes: Custom defined → **Marketplace → Manage** (Show all scopes if it is hidden). Pick an expiry and note the date.
2. **`OVSX_PAT`**: on https://open-vsx.org, signed in, Settings → **Access Tokens** → Generate New Token.
3. **`release` environment**: on GitHub, repo Settings → Environments → New environment `release`. Add **Required reviewers** (yourself) so every publish waits for your approval, and under Deployment branches and tags choose Selected branches and tags and add the tag rule `v*` (release runs) and the branch `master` (manual runs). Add both tokens there as environment secrets (`VSCE_PAT`, `OVSX_PAT`).
4. **Badges**: after this is merged, run Actions → Badges → Run workflow once to create the `badges` branch (it then runs daily). If a branch ruleset blocks it, allow `github-actions` to push `badges`.
5. Renew a token before it expires; an expired one fails the publish job, and the release can be re-run from Actions → Publish → Run workflow.

