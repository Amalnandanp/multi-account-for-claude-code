# Multi-Account for Claude Code

Use several Claude accounts in VS Code, such as **work** and **personal**, and switch between them in one click. You never have to log out and log in again.

> **Unofficial.** This extension is a community project. It is not made, endorsed or supported by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic, PBC.

## Features

- **One-click switching:** the status bar shows the active account. Click it to pick another one.
- **Accounts sidebar:** see every account with its email, organization and plan (Pro, Max, Team, Enterprise). Each account also shows whether it is signed in.
- **Sign in from the sidebar:** no terminal needed. Your browser opens, and the sidebar shows the sign-in link (open again, copy) and a box for the code if the browser shows one. You can sign out from the sidebar too.
- **Tells you what's missing:** if Claude Code is not installed or is too old, the sidebar says so and offers to install it.
- **Manage accounts from the UI:** use, rename, sign out, open the folder and remove with the icons on each account.
- **Usage at a glance:** the Usage section shows the active account's current session and weekly limits with reset times, like Claude Code's `/usage`. The numbers are the ones Claude Code last saved for that account, so they update when you use it.
- **Each account only once:** an email can be connected to one account only. A sign-in with an email that is already in the list is signed out again, and existing duplicates are marked so you can fix them.
- **Terminal follows the account:** the `claude` command in new integrated terminals uses the selected account.
- **Pin an account to a project:** a work repository can always use your work account, whatever your default is.
- **Shared across VS Code profiles:** every profile sees the same account list, and each profile remembers its own active account.
- **Existing accounts detected automatically:** on first run, your current login and any `~/.claude-*` folders are added for you.

## Getting started

You need the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension. It includes the `claude` program this extension uses to sign in.

1. Install the extension. Your current Claude login appears as the first account.
2. Open the **Claude Accounts** view in the activity bar and click **Add account**.
3. Sign in in your browser. The account is added and named after your login. Rename it any time.
4. Choose **Switch to It**. The window reloads with the new account.

From then on, click the account name in the status bar to switch.

## How it works

Claude Code keeps its login, settings and history in a config folder. By default that folder is `~/.claude`, but it can be changed with the `CLAUDE_CONFIG_DIR` environment variable. Each account in this extension gets its own folder. Switching sets `CLAUDE_CONFIG_DIR` through the Claude Code extension's `claudeCode.environmentVariables` setting, and through the integrated terminal environment. Your credentials never pass through this extension.

- The account list is stored in `~/.claude-multi-account.json`.
- The active account is stored in your user settings, or in the workspace settings when a project is pinned.
- Switching reloads the window so the Claude Code extension starts with the new account. Running Claude sessions restart; set `reloadAfterSwitch` to `ask` if you'd rather confirm first.

## Commands

| Command | What it does |
| --- | --- |
| `Claude Multi-Account: Switch Account` | Pick the active account |
| `Claude Multi-Account: Add Account` | Add a new account |
| `Claude Multi-Account: Pin Current Account to This Project` | Always use the current account in this workspace |
| `Claude Multi-Account: Unpin This Project` | Follow the default account again |
| `Claude Multi-Account: Open Accounts File` | Edit the account list as JSON |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `claudeMultiAccount.reloadAfterSwitch` | `always` | `always` reloads the window as part of switching, `ask` asks first, `never` leaves it to you |
| `claudeMultiAccount.terminalFollowsAccount` | `true` | Set `CLAUDE_CONFIG_DIR` in new integrated terminals |
| `claudeMultiAccount.claudePath` | empty | Path to the `claude` program. Empty means find it automatically, including the copy inside the Claude Code extension |

## Notes

- Removing an account signs it out and moves its folder (settings, history and projects) to the Trash. You can choose to keep the folder instead. The default `~/.claude` folder is never deleted.
- Terminals that were already open keep their old account. Open a new terminal after switching.
- If your browser is already logged in to the other account when you sign in, log out there first or use a private window.

## Third-party

The sidebar uses [Codicons](https://github.com/microsoft/vscode-codicons) by Microsoft, licensed under CC BY 4.0 (see `media/codicons/LICENSE`).

## License

[MIT](LICENSE)
