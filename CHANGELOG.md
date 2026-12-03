# Changelog

## 2.2.0

- **Empty state when no account is signed in.** A new computer where Claude Code was never logged in now shows a small illustration, "Add your Claude account" and the Add account button, instead of a "Not signed in" card with the old email and sign-in method form. Add account signs in to the default `~/.claude` folder, so Claude Code works straight away and no extra folder is created.
- A signed-out account among signed-in ones shows a single **Sign in** button instead of the old form.
- The Usage view says "Usage appears here after you sign in." until an account is signed in.
- The sign-in card's **Cancel** is now the same outlined button used elsewhere, at the right end of the card next to the link's expiry time.
- The Usage view no longer shows a scroll bar when it fits: the extra space under "Updated …" is gone, and the clock icon is the same size as that text.
- Status bar hover card: smaller avatar, name and email; the plan badge has its icon and lines up with the name; the ring percentages are centred (even 100% fits inside); "Updated …" has the clock icon and less space under it.
- Status bar hover when signed out: no avatar or empty usage card for a placeholder account, just what to do next (**Add account** when nothing is signed in, **Sign in** for a signed-out account).
- **Switch account** in the hover only appears when there is another signed-in account to switch to.
- Under the hood: the extension now has automated tests (`npm test`, 17 checks) and a GitHub check that runs them and builds the package on every change.

## 2.1.2

- New, higher-contrast logo: the two accounts are brighter peach and sky circles on a dark ink tile, with a cream dot for the active account. The old pastel-on-cream icon was hard to pick out in the extensions list, in light and dark themes alike. The Marketplace icon and README banner use it.

## 2.1.1

Usage that keeps itself up to date:

- Fixed: after a night away, usage showed yesterday's numbers until Claude Code was opened, even after reloading the window. Claude Code only saves usage when it fetches it, so the extension now asks it to: when the saved numbers are more than 10 minutes old, at start-up, when the window gets focus, every 5 minutes while focused, and after a switch. The refresh button fetches straight away.
- The fetch runs `claude -p /usage`, which starts no conversation and uses nothing from your limits. It runs with customizations off (`--safe-mode`: no hooks, plugins, MCP servers or CLAUDE.md), with only your user settings (`--setting-sources user`), in a new empty private folder that is deleted afterwards, and saves no session. Only one runs at a time.
- It is skipped for signed-out accounts, for an account pinned by a workspace you haven't trusted, and for Claude Code versions without these options.
- Windows: when Claude Code is installed with npm, cancelling a sign-in or a timed-out command now stops the `claude` process too (`taskkill /T`), not just its `claude.cmd` launcher.
- The Usage view says "updating…" while it runs, and suggests checking your connection if the numbers are more than 2 hours old.

## 2.1.0

Design update:

- One accent colour, lilac, across the sidebar, Usage view, status bar and hover. Green marks the active account and confirmations; errors are pale red.
- Each account card has a status pill. **Inactive** is a button: click it to make that account active. It says **Switched** for a moment, then **Active**.
- Hover actions are Rename and Remove, plus Sign out on the active account. The ⋯ menu has Activate this account, Rename, Open config folder and Remove….
- Avatars show two letters in black and white. The active account has a solid avatar and the others an outlined one.
- Plan badges are outlined and carry the plan icon from the design (Free, Pro, Max, Ultra, Team, Enterprise). Other plans show the name only.
- The info icon now comes from the design too.
- "More options" is gone: Add account is the one way to add. New **Reload window after switching** checkbox under it, with an info tooltip. Unticked, switching offers a Reload button instead.
- The sign-in card drops its status badge; the spinner or alert icon and the step text show where it is.
- Status bar hover: each limit is a centred panel with a larger ring, its name and the reset time. The card has an even 12 px inset, and "Updated …" sits inside it.
- Supporting text (hints, errors, reset times) is 11 px with 16 px lines; the usage % sign matches the number.

## 2.0.0

New look, from the Account Switcher design:

- New name, **Account Switcher for Claude**, with its own logo (two overlapping accounts), activity bar icon, status bar icon and a set of interface icons. The marketplace listing uses a cream banner.
- Accounts are cards with an avatar, the plan badge and email/organization. The active one gets a lilac edge and a check. Actions (switch, rename, open folder, sign out, remove) fade in on hover or focus, fold into one "more" button in a narrow sidebar, and open as a menu on right-click.
- Rename happens in place: Enter saves, Esc cancels, clicking away saves, and duplicate or empty names are caught while typing.
- Remove asks inline instead of in a dialog, and says what is kept. Moving the folder to the Trash is a checkbox.
- Adding an account shows a sign-in card at the top: numbered steps, the link with open and copy, an optional code box (Continue is enabled once a code is pasted), a status badge (waiting, checking, code didn't work) and a countdown. A short "Signed in as …" confirmation fades out afterwards.
- Usage: bigger numbers, sky bars that turn peach from 80%, and reset times like "Resets in 53 min · 17:40".
- Status bar: `Personal · 30%`, peach text from 80%, a warning fill with the reset time when a limit is reached, and "Sign in to Claude" when signed out. The hover is a card with the avatar, plan, both limits as rings, and links to switch, refresh and settings.
- The quick pick shows avatars, plans, emails and session usage, plus **Add account…** and **Manage accounts…**.
- Plan badge colours follow the design: Pro mint, Team sky, Enterprise lavender, other plans butter.

## 1.9.0

- Status bar hover: session and week each get their own box with a donut, name and reset time. Colours follow the light or dark theme.
- Plans have their own pale badge colours (Pro green, Max peach, Team blue, Enterprise lavender) in the sidebar and the hover.
- Usage section: bigger percentages. Hovering or focusing a limit shows how much of it is left, and the dollar amounts when Claude Code reports them (plans that only report a percentage say so).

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
