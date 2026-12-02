# Account Switcher for Claude

![Every Claude account, one click away. Switch accounts and keep an eye on usage without leaving VS Code.](images/readme-banner.png)

Use several Claude accounts in VS Code, such as **work** and **personal**, and switch between them in one click. You never have to log out and log in again.

> **Unofficial.** This extension is a community project. It is not made, endorsed or supported by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic, PBC.

## Features

- **One-click switching:** the status bar shows the active account and how much of its limit is used (`Personal · 30%`). It turns lilac at 80% and shows the reset time when a limit is reached. Click it to pick another account.
- **Hover for both limits:** the status bar hover shows the session and weekly limits as rings, with reset times and quick links to switch, refresh and settings.
- **Accounts sidebar:** every account is a card with its email, organization and plan badge (Pro, Team, Enterprise and others). The active one has a lilac edge and a check.
- **Sign in from the sidebar:** no terminal needed. Your browser opens, and the sidebar shows the sign-in link (open again, copy) and a box for the code if the browser shows one. You can sign out from the sidebar too.
- **Tells you what's missing:** if Claude Code is not installed or is too old, the sidebar says so and offers to install it.
- **Manage accounts from the UI:** switch, rename, open the folder, sign out and remove with the icons that appear on hover, or right-click an account. Rename and remove happen in place.
- **Usage at a glance:** the Usage section shows the active account's current session and weekly limits with reset times, like Claude Code's `/usage`. The numbers are the ones Claude Code last saved for that account, so they update when you use it.
- **Each account only once:** an email can be connected to one account only. A sign-in with an email that is already in the list is signed out again, and existing duplicates are marked so you can fix them.
- **Terminal follows the account:** the `claude` command in new integrated terminals uses the selected account.
- **Pin an account to a project:** a work repository can always use your work account, whatever your default is.
- **Shared across VS Code profiles:** every profile sees the same account list, and each profile remembers its own active account.
- **Existing accounts detected automatically:** on first run, your current login and any `~/.claude-*` folders are added for you.

## Getting started

You need the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension. It includes the `claude` program this extension uses to sign in.

1. Install the extension. Your current Claude login appears as the first account.
2. Open **Account Switcher** in the activity bar and click **Add account**.
3. Sign in in your browser. The account is added and named after your login. Rename it any time.
4. Click the account's **Inactive** pill to make it active. The window reloads with the new account.

From then on, click the account name in the status bar to switch.

## How it works

Claude Code keeps its login, settings and history in a config folder. By default that folder is `~/.claude`, but it can be changed with the `CLAUDE_CONFIG_DIR` environment variable. Each account in this extension gets its own folder. Switching sets `CLAUDE_CONFIG_DIR` through the Claude Code extension's `claudeCode.environmentVariables` setting, and through the integrated terminal environment. Your credentials never pass through this extension.

- The account list is stored in `~/.claude-multi-account.json`.
- The active account is stored in your user settings, or in the workspace settings when a project is pinned.
- Switching reloads the window so the Claude Code extension starts with the new account. Running Claude sessions restart; untick **Reload window after switching** in the sidebar (or set `reloadAfterSwitch` to `ask`) if you'd rather confirm first.

## Commands

| Command | What it does |
| --- | --- |
| `Account Switcher: Switch Account` | Pick the active account |
| `Account Switcher: Add Account` | Add a new account |
| `Account Switcher: Manage Accounts` | Open the accounts sidebar |
| `Account Switcher: Pin Current Account to This Project` | Always use the current account in this workspace |
| `Account Switcher: Unpin This Project` | Follow the default account again |
| `Account Switcher: Open Accounts File` | Edit the account list as JSON |
| `Account Switcher: Open Settings` | This extension's settings |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `claudeMultiAccount.reloadAfterSwitch` | `always` | `always` reloads the window as part of switching, `ask` asks first, `never` leaves it to you |
| `claudeMultiAccount.terminalFollowsAccount` | `true` | Set `CLAUDE_CONFIG_DIR` in new integrated terminals |
| `claudeMultiAccount.claudePath` | empty | Full path to the `claude` program. Empty means find it automatically, including the copy inside the Claude Code extension. User setting only: projects cannot set it |

## Security and privacy

- **No credentials pass through this extension.** Signing in and out is done by Claude Code's own `claude auth` command. Logins stay where Claude Code keeps them (the system keychain or the account folder).
- **No network calls.** Usage numbers are read from the copy Claude Code saves in each account folder. Only Anthropic sign-in links (`claude.ai`, `claude.com`, `anthropic.com`) are shown or opened.
- **Projects can't take control.** A project's settings cannot choose which `claude` program runs. In Restricted Mode, a project's pinned account is not passed to terminals, and terminals only ever get a folder that belongs to one of your accounts.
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
