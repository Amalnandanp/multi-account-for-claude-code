# Account Hub for Claude

[![VS Code Marketplace version](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAmalnandanp%2Fmulti-account-for-claude-code%2Fbadges%2Fversion.json)](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager)
[![VS Code Marketplace installs](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAmalnandanp%2Fmulti-account-for-claude-code%2Fbadges%2Finstalls.json)](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager)
[![VS Code Marketplace downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAmalnandanp%2Fmulti-account-for-claude-code%2Fbadges%2Fdownloads.json)](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager)
[![Open VSX downloads](https://img.shields.io/open-vsx/dt/amalnandanp/claude-account-manager?label=open%20vsx%20downloads)](https://open-vsx.org/extension/amalnandanp/claude-account-manager)

![Every Claude account, one click away. Switch accounts and keep an eye on usage without leaving VS Code.](images/readme-banner.png)

*Formerly Account Switcher for Claude.* Use several Claude accounts in VS Code, such as **work** and **personal**, and switch between them in one click. You never have to log out and log in again.

**No setup needed.** Install it, and your current Claude login is already the first account. Add another account from the sidebar and sign in in your browser. There is nothing to configure, no terminal and no API key.

**[Install from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager)**, or run `ext install amalnandanp.claude-account-manager` in VS Code's Quick Open (Ctrl+P / Cmd+P).

Using **Cursor, Windsurf, VSCodium** or another VS Code–based editor? **[Get it from Open VSX](https://open-vsx.org/extension/amalnandanp/claude-account-manager)**, or search for `amalnandanp.claude-account-manager` in the editor's Extensions view.

> **Unofficial.** This extension is a community project. It is not made, endorsed or supported by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic, PBC.

## Features at a glance

- **[Switch in one click](#switch-in-one-click):** from an account's card, the status bar or the quick pick.
- **[Add an account without a terminal](#add-an-account-without-a-terminal):** sign in in your browser; the sidebar does the rest.
- **[See every account at a glance](#see-every-account-at-a-glance):** a ring around each avatar shows the 5-hour session; **More details** shows the plan and both limits.
- **[Usage history](#usage-history):** a Day, Week and Models chart for any account, with a forecast for the week.
- **[Usage in the status bar](#usage-in-the-status-bar):** the active account and how much is left, wherever you are in the editor.
- **[Limit alerts](#limit-alerts):** a notification at 80% and 100% of a limit, and a day before a sign-in expires.
- **[Pin an account to a project](#pin-an-account-to-a-project):** a reminder to use your work account in a work repository.
- **[Settings in the sidebar](#settings-in-the-sidebar):** every option in plain words, no searching VS Code settings.

## Switch in one click

![Hovering the Work card and clicking its Inactive pill. The pill shows Switched and the status bar changes from Personal · 30% to Work · 12%.](images/readme/switch-account.gif)

Every account is a card in the **Account Hub** sidebar. The active one has a lilac border and a green **Active** pill. Click another account's **Inactive** pill to switch: it confirms with **Switched**, then settles on **Active**, and the status bar follows straight away.

The window reloads so Claude Code starts with the new account. Untick **Reload window after switching** in Settings if you'd rather confirm first. You can also switch from the status bar or with **Account Hub: Switch Account**.

## Add an account without a terminal

![Clicking Add account opens a sign-in card with the sign-in link, a code box and Continue. After sign-in a green Signed in as message appears and the new account joins the list.](images/readme/add-account.gif)

Click **Add account**. A sign-in card appears at the top of the list and your browser opens on Claude's sign-in page.

- The card keeps the sign-in link, so you can open it again or copy it.
- If the browser shows a code, paste it and click **Continue**.
- If the code has expired, the card says so in plain words and you can try again.

When you're signed in, the account joins the list, named after your login. Each email can be connected to one account only, so the same login never appears twice.

## See every account at a glance

![Account cards in a dark and a light theme. Work is active, with More details open showing the plan, the organization, the 5-hour session at 62% and the weekly limit at 35%. Personal is inactive, and Client is not signed in and has a Sign in button.](images/readme/accounts.png)

Each card shows the name and email. The ring around the avatar fills as the 5-hour session is used; point at the avatar to see the exact %. Open **More details** for the plan, the organization, and both limits with when each resets.

- **Rename** happens in place: the name turns into a field with save and cancel.
- The **⋯** menu has **Sign out** and **Remove…**. Remove asks once and signs the account out; your Claude account and chats are not deleted.
- An account that isn't signed in has a **Sign in** button; one whose sign-in has expired offers **Sign in again**.

The sidebar takes its colours from your VS Code theme and adds one lilac accent, with green for the active account and pale red only for errors.

## Usage history

![The Usage view in three modes. Week: one bar per day with a forecast, 48% of the weekly limit used. Day: one bar per hour, 6.3% used today. Models: Opus 5.5 58%, Sonnet 5.5 30%, Haiku 5.5 9%.](images/readme/usage-history.png)

The **Usage** view charts how an account uses its limits. With two or more accounts, pick which one to show.

- **Week:** one bar per day, from one weekly reset to the next. Today is bright, and dashed bars show the forecast. The card below says where the week is heading, your average day, your busiest day and how this week compares with last week.
- **Day:** hour by hour, with the 5-hour session windows of that day.
- **Models:** which models used the most tokens this week, read from Claude Code's session files on this computer.

Use ‹ › to go back through earlier weeks and days. History starts when you install the extension and is kept for 10 weeks. When the numbers are more than 10 minutes old, the extension asks Claude Code to fetch fresh ones in the background (`claude -p /usage`, which starts no conversation and uses nothing from your limits).

## Usage in the status bar

![The status bar reads Personal · 30%. Its hover card shows the account, its plan, a ring each for the session and weekly limits with reset times, and links to switch account, refresh and settings.](images/readme/status-bar-hover.png)

The status bar shows the active account and its usage (`Personal · 30%`). At 80% the text turns lilac, and when a limit is reached it shows the reset time instead. Hover it to see both limits as rings with reset times. Click it to open the quick pick:

![Quick pick listing each account with its avatar, plan, email and session usage, plus Add account and Manage accounts.](images/readme/quick-pick.png)

## Limit alerts

![VS Code notifications in a dark and a light theme: Work has used 50% of its 5-hour limit, Work has used 80% of its weekly limit, Work has reached its 5-hour limit, and Work's sign-in expires tomorrow with a Sign in again button.](images/readme/limit-alerts.png)

A notification appears when the active account reaches 80% and 100% of its 5-hour or weekly limit, once per limit window, with a button to switch to another account. A day before an account's sign-in expires, you get a notification with **Sign in again**. Choose the levels (50%, 80%, 100%) or turn alerts off in Settings.

## Pin an account to a project

Click the pin on an account's card to pin it to the open project. When the project opens with another account, a notification asks whether to switch to the pinned one (**Switch** or **Not now**). It only asks while the pinned account is signed in and has limit left, and nothing switches without asking. Click the filled pin to unpin, or turn the reminder off in Settings.

## Settings in the sidebar

![The Settings view: Switching (reload window, terminals, pinned account reminder), Usage alerts (5-hour limit, weekly limit, levels 50/80/100%, sign-in expiry) and Help (How switching works, What's new, Report a problem, Rate the extension).](images/readme/settings.png)

The **Settings** view, under Accounts and Usage, holds every option with a short ⓘ explanation. **Help** links to how switching works, what's new in each version and a pre-filled problem report.

## Getting started

You need the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension. It includes the `claude` program this extension uses to sign in.

1. Install [Account Hub for Claude](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager) (or from [Open VSX](https://open-vsx.org/extension/amalnandanp/claude-account-manager) in Cursor, Windsurf and VSCodium). Your current Claude login and any `~/.claude-*` folders appear as accounts.
2. Open **Account Hub** in the activity bar and click **Add account**.
3. Sign in in your browser. The account is added and named after your login.
4. Click the account's **Inactive** pill to make it active. The window reloads with the new account.

From then on, click the account name in the status bar to switch.

## Settings

All of these are in the **Settings** view; you can also set them in VS Code's settings.

| Setting | Default | Description |
| --- | --- | --- |
| `claudeMultiAccount.reloadAfterSwitch` | `always` | `always` reloads the window as part of switching, `ask` asks first, `never` leaves it to you |
| `claudeMultiAccount.terminalFollowsAccount` | `true` | The `claude` command in new integrated terminals uses the active account |
| `claudeMultiAccount.pinReminder` | `true` | When a project opens with an account other than its pinned one, offer to switch |
| `claudeMultiAccount.alerts.fiveHourLimit` | `true` | Notify when the 5-hour limit reaches an alert level |
| `claudeMultiAccount.alerts.weeklyLimit` | `true` | Notify when the weekly limit reaches an alert level |
| `claudeMultiAccount.alerts.levels` | `[80, 100]` | Usage levels (percent used) that show a notification; any of 50, 80 and 100 |
| `claudeMultiAccount.alerts.signInExpiry` | `true` | Notify a day before an account's sign-in expires |
| `claudeMultiAccount.claudePath` | empty | Full path to the `claude` program. Empty means find it automatically, including the copy inside the Claude Code extension. User setting only: projects cannot set it |

## Commands

| Command | What it does |
| --- | --- |
| `Account Hub: Switch Account` | Pick the active account |
| `Account Hub: Add Account` | Add a new account |
| `Account Hub: Manage Accounts` | Open the accounts sidebar |
| `Account Hub: Refresh Usage` | Fetch fresh usage for the account shown in the Usage view |
| `Account Hub: Pin Current Account to This Project` | Pin the active account to this project |
| `Account Hub: Unpin This Project` | Remove the project's pin |
| `Account Hub: Open Accounts File` | Edit the account list as JSON |
| `Account Hub: Open Settings` | This extension's settings |
| `Account Hub: Rate the Extension` | Open the store's review page |

## How it works

Claude Code keeps its login, settings and history in a config folder. By default that folder is `~/.claude`, but it can be changed with the `CLAUDE_CONFIG_DIR` environment variable. Each account in this extension gets its own folder. Switching sets `CLAUDE_CONFIG_DIR` through the Claude Code extension's `claudeCode.environmentVariables` user setting, and through the integrated terminal environment. Your credentials never pass through this extension.

- The account list is stored in `~/.claude-multi-account.json` and shared by all VS Code profiles.
- Usage history is stored in `~/.claude-multi-account-history.json`, readable only by you.
- Switching reloads the window so the Claude Code extension starts with the new account. Running Claude sessions restart.

## Security and privacy

- **No credentials pass through this extension.** Signing in and out is done by Claude Code's own `claude auth` command. Logins stay where Claude Code keeps them (the system keychain or the account folder).
- **No network calls of its own.** Usage numbers are read from the copy Claude Code saves in each account folder. To refresh that copy the extension runs `claude -p /usage`, so the request is Claude Code's, with hooks, plugins, MCP servers and project settings off, in an empty private folder. The Models view reads token counts from Claude Code's session files; the text of your conversations is never read into the extension's history. Only Anthropic sign-in links (`claude.ai`, `claude.com`, `anthropic.com`) are shown or opened.
- **Projects can't take control.** A project's settings cannot choose which account is used or which `claude` program runs, and terminals only ever get a folder that belongs to one of your accounts.
- **Careful with deleting.** Only a Claude folder used by that account alone can be moved to the Trash. Your home folder, `~/.claude`, open projects and folders that hold other accounts are always kept.
- **Your account list is protected.** The list is written atomically, and if it ever can't be read, it is saved aside before being rebuilt.

To report a security problem, see [SECURITY.md](SECURITY.md).

## Requirements

- VS Code 1.94 or later (the same as the Claude Code extension).
- The [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension, or the Claude Code CLI. The sidebar tells you if either is missing or too old.
- Works on macOS, Windows and Linux, and over Remote SSH, WSL and containers. In those setups the sign-in page opens in your local browser.

## Notes

- Removing an account signs it out and moves its folder (settings, history and projects) to the Trash. You can choose to keep the folder instead. The default `~/.claude` folder is never deleted.
- Terminals that were already open keep their old account. Open a new terminal after switching.
- If your browser is already logged in to the other account when you sign in, log out there first or use a private window.

## License

[MIT](LICENSE)
