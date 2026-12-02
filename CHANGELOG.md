# Changelog

## 1.8.0

- Status bar hover: the plan sits next to the account name, the folder line is gone, and usage is shown as donut charts (session and week, with reset times and when the numbers were saved).
- Email and organization have their icons in the sidebar too.

## 1.7.0

Security and reliability review:

- A project's settings can no longer choose the `claude` program the extension runs (`claudePath` is now a user-only setting), and relative PATH entries are ignored.
- Terminals only get `CLAUDE_CONFIG_DIR` for a folder that belongs to one of your accounts, and a project's pin is ignored in Restricted Mode.
- Removing an account deletes its folder only when it is a Claude folder used by that account alone. Your home folder, `~/.claude`, open projects and folders holding other accounts are never deleted.
- Only Anthropic sign-in links are shown, opened or copied. Over Remote SSH, WSL and containers, the link opens in your local browser.
- The account list is written atomically. If it cannot be read, it is saved aside and you are told, instead of being replaced without warning.
- Names, emails and organizations are shown as plain text in tooltips. Files Claude Code writes are checked before use.
- `.claude.json` files are parsed again only when they change. Claude Code's version is checked again only when the program changes.
- Fixes: paths such as `/Users/name2` next to your home folder, folder names that differ only in case on macOS and Windows, `claude.cmd` in a folder with spaces on Windows, and relative folder paths in "More options".
- Requires VS Code 1.94 or later, the same as the Claude Code extension. The packaging tool is now pinned in `package.json`, and `npm audit` reports no vulnerabilities.

## 1.6.0

- Switching accounts now reloads the window right away, so one click is enough. `claudeMultiAccount.reloadAfterSwitch` defaults to `always`; set it to `ask` to confirm first.

## 1.5.0

- Sign-in happens in the sidebar, with no terminal. The browser opens by itself, and the account shows the sign-in link with **Open again** and **Copy** buttons, plus a box to paste the code if the browser shows one. Errors from Claude Code (for example a code that was not accepted) appear right there.
- Checks for what signing in needs. If Claude Code is not installed, the sidebar says so with an **Install Claude Code** button, and Add and Sign in are disabled instead of failing. It also warns when Claude Code is too old to sign in this way, and when only the CLI is installed (switching then affects terminals only).
- The `claude` program is found on PATH, in the usual install folders, or inside the Claude Code extension, so the extension alone is enough. New setting `claudeMultiAccount.claudePath` to point at it by hand.

## 1.4.0

- **Add account** goes straight to the browser sign-in. The account is named after the login (display name, or the email's first part) and gets its own folder (`~/.claude-account-2`, …). If the sign-in is not finished, nothing is added. **More options** still lets you choose a name, email, sign-in method and folder, all optional.
- The Usage section shows only the active account.
- Accounts show the organization only when it is a real one (Team, Enterprise), not the "…'s Organization" of personal plans. The row icons no longer take space from the email and organization.

## 1.3.0

- Removing an account now signs it out and moves its folder to the Trash, so nothing is left behind. "Remove, Keep Folder" only takes it off the list. The default `~/.claude` folder, and a folder another account uses, are never deleted.

## 1.2.0

- New **Usage** section under Accounts: one collapsible entry per signed-in account with the current session and weekly limits, reset times and extra usage, as Claude Code last saved them. The status bar tooltip shows the active account's usage too.
- Sign-in is confirmed with `claude auth status`, so an account no longer shows "Not signed in" after a successful sign-in.
- Clear messages: signing in with an email that another account already uses shows a dialog and a message on the account itself. Unfinished sign-ins and sign-outs say so on the account too.

## 1.1.0

- A Claude account (email) can be connected only once. A sign-in with an email that another account already uses is signed out again, and existing duplicates are marked in the sidebar and cannot be activated.
- New sidebar: sign in, sign out, add, rename and remove accounts right in the panel, with icon buttons on each account.
- Sign in from the sidebar runs `claude auth login` for that account's folder, with an optional email and a choice of Claude subscription, Anthropic Console or SSO.
- The status bar shows the extension's own icon.

## 1.0.0

- First release: status bar switcher, accounts sidebar with email/organization/plan, add/rename/remove accounts, terminal follows account, per-project pinning, account list shared across VS Code profiles, automatic detection of existing accounts.
