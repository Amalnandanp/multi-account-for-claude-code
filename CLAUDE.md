# Multi-Account for Claude Code

A VS Code extension that switches the Claude Code extension (and the `claude` CLI in integrated terminals) between several Claude accounts. It works by pointing `CLAUDE_CONFIG_DIR` at a separate config folder for each account. Plain JavaScript, no build step.

## Layout
- `src/extension.js`: all the logic (status bar, sidebar webview provider, commands, sign-in through `claude auth`, terminal env).
- `media/sidebar.js` (Accounts view), `media/usage.js` (Usage view) and `media/sidebar.css` (shared styles): the two sidebar webviews (VS Code theme tokens and codicons only). `media/codicons/` is a copy of `@vscode/codicons` 0.0.46.
- `package.json`: manifest. `publisher` is still the placeholder `your-publisher-id`. `repository` points at https://github.com/Amalnandanp/multi-account-for-claude-code.
- `images/icon.png` is the marketplace icon (128x128, rendered from `images/icon.svg`). `images/activitybar.svg` is the sidebar icon. `images/glyphs.woff` holds the same icon as a font glyph (U+E000) for the status bar (`contributes.icons` → `multi-account-logo`).

## How it works
- The account list is in `~/.claude-multi-account.json` (`{version, accounts:[{id,label,configDir}]}`), shared across all VS Code profiles. An empty `configDir` means the default `~/.claude` folder.
- The active account is the `CLAUDE_CONFIG_DIR` entry in `claudeCode.environmentVariables`. That setting is a user setting, or a workspace setting when the project is pinned.
- One email may be connected to one account only. `snapshot()` marks later duplicates, and a sign-in that duplicates another account is signed out again.
- Account details (email, organization, plan) are read from `<configDir>/.claude.json` → `oauthAccount`, or from `~/.claude.json` for the default account. `claude auth login` does not always write `oauthAccount`, so `claude auth status --json` (run with that folder's `CLAUDE_CONFIG_DIR`) is the fallback and the check after a sign-in.
- Sign-in runs `claude auth login` as a child process (no terminal) with the account's `CLAUDE_CONFIG_DIR`. The CLI opens the browser itself and prints the link and a "Paste code here" prompt; the sidebar shows the link and writes the pasted code (`code#state`) to stdin. A bad code makes the CLI exit 1 with a message. Sign-out runs `claude auth logout`.
- `findClaude()` looks at the `claudeMultiAccount.claudePath` setting, PATH, usual install folders, then `<anthropic.claude-code extension>/resources/native-binary/claude`. `checkDeps()` feeds the sidebar's missing/outdated banner.
- Usage comes from `cachedUsageUtilization` in the same `.claude.json` (written by Claude Code, the data behind `/usage`; `utilization.limits[]` with kind/percent/resets_at). The extension never reads credentials or calls the network.

## Security rules (keep these when changing code)
- Never run a program chosen by workspace settings: read `claudePath` only from `inspect().globalValue`; skip relative PATH entries.
- Terminals get `CLAUDE_CONFIG_DIR` only for a folder in the account list, and not from a pin in an untrusted workspace.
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
The user has VS Code profiles: Default, Python, Angular, PHP Web Development, Node.js and Agents. To install a rebuilt package everywhere, run `code --install-extension <vsix> --force --profile "<name>"` for each one.

## Status (2026-12-02)
- v1.2.0 adds the Usage view and fixes "Not signed in" after sign-in, plus clear duplicate-account errors. v1.3.0 makes Remove sign the account out and move its folder to the Trash. v1.4.0: one-click Add (auto name and folder, `auto`/`createdFolder` markers in the store until sign-in succeeds; unfinished adds are discarded), Usage shows only the active account, personal-plan org hidden. v1.5.0: sign-in in the sidebar without a terminal (link with open/copy, code box), checks for a missing or outdated Claude Code. v1.6.0: switching reloads the window automatically (`reloadAfterSwitch` defaults to `always`). v1.7.0: security and reliability review (see CHANGELOG). v1.8.0: hover with plan beside the name and usage donuts (SVG data URIs in a `supportHtml` MarkdownString), email/organization icons in the sidebar. Packaged and installed in all profiles; the user still needs to test it.
- The user's accounts are "Amal Work" (default `~/.claude`, a Claude Team seat) and "Amal Personal" (`~/.claude-amal-personal-2`). The old folders `~/.claude-personal` and `~/.claude-amal-nandan-p` were deleted on 2026-12-02, and the `claude-personal` alias in `~/.zshrc` now points at `~/.claude-amal-personal-2`.

## Next steps
1. The user creates a publisher at marketplace.visualstudio.com/manage. Put that ID in `package.json` → `publisher`, then rebuild.
2. Upload the `.vsix` on the marketplace manage page (New extension → Visual Studio Code).
3. Keep the README's "unofficial, not affiliated with Anthropic" disclaimer. Don't start the extension name with "Claude".
