# Account Hub for Claude Code: Account Switcher & Usage Limits

[![VS Code Marketplace version](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAmalnandanp%2Fmulti-account-for-claude-code%2Fbadges%2Fversion.json&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB2aWV3Qm94PSIwIDAgMjQgMjQiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI%2BPHBhdGggZmlsbD0iI2ZmZmZmZiIgZD0iTTIzLjE1IDIuNTg3TDE4LjIxLjIxYTEuNDk0IDEuNDk0IDAgMCAwLTEuNzA1LjI5bC05LjQ2IDguNjMtNC4xMi0zLjEyOGEuOTk5Ljk5OSAwIDAgMC0xLjI3Ni4wNTdMLjMyNyA3LjI2MUExIDEgMCAwIDAgLjMyNiA4Ljc0TDMuODk5IDEyIC4zMjYgMTUuMjZhMSAxIDAgMCAwIC4wMDEgMS40NzlMMS42NSAxNy45NGEuOTk5Ljk5OSAwIDAgMCAxLjI3Ni4wNTdsNC4xMi0zLjEyOCA5LjQ2IDguNjNhMS40OTIgMS40OTIgMCAwIDAgMS43MDQuMjlsNC45NDItMi4zNzdBMS41IDEuNSAwIDAgMCAyNCAyMC4wNlYzLjkzOWExLjUgMS41IDAgMCAwLS44NS0xLjM1MnptLTUuMTQ2IDE0Ljg2MUwxMC44MjYgMTJsNy4xNzgtNS40NDh2MTAuODk2eiIvPjwvc3ZnPg%3D%3D)](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager)
[![VS Code Marketplace installs](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FAmalnandanp%2Fmulti-account-for-claude-code%2Fbadges%2Finstalls.json&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB2aWV3Qm94PSIwIDAgMjQgMjQiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI%2BPHBhdGggZmlsbD0iI2ZmZmZmZiIgZD0iTTIzLjE1IDIuNTg3TDE4LjIxLjIxYTEuNDk0IDEuNDk0IDAgMCAwLTEuNzA1LjI5bC05LjQ2IDguNjMtNC4xMi0zLjEyOGEuOTk5Ljk5OSAwIDAgMC0xLjI3Ni4wNTdMLjMyNyA3LjI2MUExIDEgMCAwIDAgLjMyNiA4Ljc0TDMuODk5IDEyIC4zMjYgMTUuMjZhMSAxIDAgMCAwIC4wMDEgMS40NzlMMS42NSAxNy45NGEuOTk5Ljk5OSAwIDAgMCAxLjI3Ni4wNTdsNC4xMi0zLjEyOCA5LjQ2IDguNjNhMS40OTIgMS40OTIgMCAwIDAgMS43MDQuMjlsNC45NDItMi4zNzdBMS41IDEuNSAwIDAgMCAyNCAyMC4wNlYzLjkzOWExLjUgMS41IDAgMCAwLS44NS0xLjM1MnptLTUuMTQ2IDE0Ljg2MUwxMC44MjYgMTJsNy4xNzgtNS40NDh2MTAuODk2eiIvPjwvc3ZnPg%3D%3D)](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager)
[![Open VSX downloads](https://img.shields.io/open-vsx/dt/amalnandanp/claude-account-manager?label=open%20vsx%20downloads&logo=eclipseide&logoColor=white)](https://open-vsx.org/extension/amalnandanp/claude-account-manager)
[![License: MIT](https://img.shields.io/github/license/Amalnandanp/multi-account-for-claude-code?logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNiAxNiIgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmIiBzdHJva2Utd2lkdGg9IjEuMjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCI%2BPHBhdGggZD0iTTggMi41djExTTUgMTMuNWg2TTMgNC41aDEwTTMgNC41IDEuMjUgOS41TTMgNC41bDEuNzUgNU0xMyA0LjVsLTEuNzUgNU0xMyA0LjVsMS43NSA1Ii8%2BPHBhdGggZD0iTTEuMjUgOS41aDMuNWExLjc1IDEuNzUgMCAwIDEtMy41IDB6TTExLjI1IDkuNWgzLjVhMS43NSAxLjc1IDAgMCAxLTMuNSAweiIgZmlsbD0iI2ZmZiIvPjwvc3ZnPg%3D%3D)](LICENSE)

![Account Hub for Claude: Every Claude account, in one place. Switch in one click, see every limit, and manage skills, connectors, plugins and settings. Features: one-click switch, usage and forecast, limit alerts, skills, connectors and plugins, Claude settings. Beside it, the Work and Personal account cards above the dashboard, which is open on Usage, with handwritten notes: pin an account to a project, switch accounts in one click, and everything else, in one dashboard.](images/readme-banner.webp)

Account Hub for Claude Code lets you switch the Claude Code extension in VS Code between your Claude accounts in one click, and see each account's usage in detail: its limits, history and a forecast for the week. It's designed with care for the small details, fits right into your light or dark theme, and lets you tune its alerts and reminders to the way you work.

### Install

- **VS Code:** [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager), or run `ext install amalnandanp.claude-account-manager` in Quick Open (Ctrl+P / Cmd+P).
- **Cursor, Windsurf, VSCodium** and other VS Code–based editors: [Open VSX](https://open-vsx.org/extension/amalnandanp/claude-account-manager), or search for `amalnandanp.claude-account-manager` in the Extensions view.



> **Unofficial.** This extension is a community project. It is not made, endorsed or supported by Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic, PBC. Other app names and icons belong to their owners.



## Features at a glance

| Feature | What it does |
| --- | --- |
| [Add multiple accounts](#add-multiple-accounts) | Add as many Claude accounts as you need. Sign in in your browser; no terminal. |
| [Switch in one click](#switch-in-one-click) | Switch from an account's card, the status bar or the quick pick. |
| [Manage your accounts](#manage-your-accounts) | • **Rename:** give an account a new name, right on its card.<br>• **Sign in and out:** sign in and out of any account right from the extension.<br>• **Remove:** sign out and move the account's folder to the Trash.<br>• **Pin to a project:** get a reminder to switch when you open that project with another account. |
| [Usage and forecast](#usage-and-forecast) | • **Limits:** how much of the 5-hour session and the weekly limit each account has used.<br>• **Day:** usage for each hour of the day.<br>• **Week:** usage for each day, with a forecast for the rest of the week.<br>• **Models:** how much each model is used.<br>• **Usage dashboard:** tokens by model, project and app, with your weekly limit and 5-hour sessions. |
| [Status bar](#status-bar) | • **Live usage:** the active account's name and usage, always in view.<br>• **Account details:** hover to see its plan, both limits, when they reset and your weekly pace.<br>• **Quick switch:** click to pick any account and switch to it. |
| [Dashboard and skills](#dashboard-and-skills) | • **Skills list:** every skill an account can use, where it comes from and how often it ran.<br>• **On or off:** set a skill to On, Name only, You only or Off, for the account or just this project.<br>• **Checks:** skill files with problems, name clashes and how full Claude's skill list is.<br>• **Share skills:** copy a personal skill from one account to another.<br>• **Connectors:** see which apps each account can use, sign in to them and add new ones.<br>• **Plugins:** see what each account has and what's inside, and turn off, update, uninstall or install plugins.<br>• **Rules & instructions:** see the instructions, permission rules, hooks and agents of your account and the open project in one place. |
| [Manage alerts](#manage-alerts) | • **Usage alerts:** a notification when the 5-hour or the weekly limit reaches 50%, 80% or 100%.<br>• **Sign-in expiry alert:** a warning a day before a sign-in expires.<br>• **Smart alerts:** a notification when a used-up limit resets, and an optional warning when usage runs much faster than usual.<br>• **Pinned account reminder:** a reminder to switch when you open a project with an account other than the one pinned to it.<br>*Highly customizable: turn any alert on or off and choose its levels in Settings.* |

## Getting started

Requires the [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension. The account you're already signed in with shows up as the first account.

1. Install Account Hub for Claude Code (see [Install](#install)).
2. Open **Account Hub** in the activity bar and click **Add account**.
3. Sign in in the browser window that opens. If the page shows a code, paste it into the box in the sidebar. The account is added and named after your login.
4. Click the account's **Inactive** pill to make it active. The window reloads with the new account.

From then on, click the account name in the status bar to switch.

## Features

### Add multiple accounts

![Adding an account in three steps. Click Add account; a New account card opens your browser to sign in; paste the code from the browser and click Continue; a green Signed in as client@example.com message appears and Client joins the list below Work.](images/readme/feature-add-accounts.webp)

Click **Add account**. A sign-in card appears at the top of the list and your browser opens on Claude's sign-in page.

- The card keeps the sign-in link, so you can open it again or copy it.
- If the browser shows a code, paste it and click **Continue**.
- If the code didn't work or has expired, the card says so and you can try again.

When you're signed in, the account joins the list, named after your login. Each email can be connected to one account only: adding an email that is already added shows a message and adds nothing. You can rename it any time from its card.

### Switch in one click

![Switching in three steps. Work is Active and Personal Inactive; clicking the Inactive pill on Personal shows Switched; then Personal is Active and Work Inactive.](images/readme/feature-switch.webp)

Every account is a card in the **Account Hub** sidebar. The active one has a lilac border and a green **Active** pill. You can switch in four ways:

- **The card:** click another account's "Inactive" pill. It confirms with "Switched", then settles on "Active".
- **The status bar:** click the account name and pick an account. Pointing at it shows your usage.
- **The quick pick:** run "Account Hub: Switch Account" from the Command Palette.
- **A pin reminder:** click "Switch" when a project opens with another account than its pinned one.

The window reloads so Claude Code starts with the new account. Untick **Reload window after switching** in **Extension settings** if you'd rather confirm first.

### Manage your accounts

![Account cards. Work with More details open: plan Max, organization Example Studio, the 5-hour session at 62% and the weekly limit at 35%, Under pace, with reset times. Work being renamed on its card. Personal with its More actions menu open: Activate this account, Open terminal, Rename, Open config folder, Sign out and Remove. Personal pinned to the project.](images/readme/feature-manage.webp)

Each card shows the name and email. The ring around the avatar fills as the 5-hour session is used, or the weekly limit on Ultra, which has no 5-hour limit; point at the card to see the exact %. Click the card (or **More details**) for the plan, the organization, how Claude signs in (subscription, API key, Bedrock…), and both limits with when they reset. Bars and the ring turn warm from 75%, peach from 90% and pale red at 100%.

- **Rename:** Point at the card and click the pencil. The name turns into a field with save and cancel.
- **Sign in and out:** A card that is not signed in, or whose sign-in has expired, shows "Sign in". Choose "Sign out" in the card's "⋯" menu: it asks inside the card, and the account stays in the list.
- **Remove:** Choose "Remove…" in the card's "⋯" menu. It asks inside the card, then signs the account out and removes it from the list. Your Claude account and chats are not deleted. You can also sign out or remove the account Claude is using, or the one this project is pinned to. The card then offers "Sign out anyway" or "Remove anyway" and says what else happens: the account is unpinned, and Claude switches to another signed-in account.
- **Pin to a project:** Click the pin on an account's card to pin it to the open project. When the project opens with another account, a notification asks whether to switch to the pinned one ("Switch" or "Not now"). Nothing switches without asking. Click the filled pin to unpin.

### Usage and forecast

![The Usage dashboard and the Usage view in the side panel. The side panel shows this week as one bar per day, split into its 5-hour sessions, with a key and one card: 49% used this week, about 69% when it resets, and Dashboard. The dashboard shows 5-hour sessions and Weekly limit side by side with rings, charts and a forecast, then token counts for 30 days, a chart split by model and each model's share. Handwritten notes: a quick look in the side panel, every block is one 5-hour session, see where your week is heading, every token by model, project, app and skill.](images/readme/feature-usage.webp)

The **Usage** view charts how an account uses its limits. With two or more accounts, pick which one to show. Use ‹ › to go back through earlier weeks and days. A click on the card under the chart opens the full page in the dashboard.

- **Limits:** Each card's "More details" shows how much of the 5-hour session and the weekly limit is used, and when each resets. Ultra has no 5-hour limit, so it shows the weekly one only.
- **Weekly pace:** The weekly limit says whether you're using it faster or slower than the week is passing: **Under pace**, **On pace** or **Ahead of pace** (you'd run out before it resets). A tick on the bar marks how much of the week has gone.
- **Day:** Hour by hour, with the 5-hour session windows of that day shaded.
- **Week:** One bar per day, from one weekly reset to the next, split into its 5-hour sessions. Today is bright, and dashed bars show the prediction. A key under the chart says what each kind of block means. The card under the chart says how much of the week is used and where it is heading.
- **Models:** Which models used the most tokens this week, read from Claude Code's session files on this computer.
- **Usage dashboard:** The weekly limit with its forecast and the week before, each day split into its 5-hour sessions, and the tokens of today, 7, 30 or 90 days by model, project, app, skill or effort. A project counts the folders inside it, and an arrow opens them. It also shows the days and hours you use Claude, where your tokens went (reading, thinking or answers), and how big your chats are: the average chat, the share of your 5 biggest chats and the share of Claude's helpers. Tokens are those of Claude Code on this computer; use on claude.ai and other computers counts towards the limits only.

History starts when you install the extension and is kept for 10 weeks. While you use Claude, the numbers are updated about once a minute; otherwise when they are more than 10 minutes old. The extension asks Claude Code for them in the background (`claude -p /usage`, which starts no conversation and uses nothing from your limits).

### Status bar

![The status bar reads Work · 5h 62%. Hovering it shows the account, its Max plan, and two rings: the 5-hour session at 62% and the weekly limit at 35% (Under pace), each with its reset time, above buttons for the Usage dashboard, switch, refresh and settings. Clicking it opens the account switcher, listing each account with its plan, email and status, plus Add account and Manage accounts.](images/readme/feature-status-bar.webp)

- **Live usage:** The status bar shows the active account and whichever limit is closest to full, named: `Personal · 5h 30%` for the 5-hour limit, `Personal · week 87%` for the weekly one. From 75% the text turns warm, from 90% peach, and when a limit is reached it says which one and when it resets (`week limit · resets Sun 5:30 pm`).
- **Account details:** Hover it to see the plan and both limits as rings, with when each resets and, for the weekly limit, your pace. Buttons open the **Usage dashboard**, switch, refresh and open settings.
- **Quick switch:** Click it to pick any account and switch to it.

### Dashboard and skills

![The dashboard's Skills section. The list shows each skill with its runs, when it last ran and a state menu, grouped into Project, Design plugin and Personal, beside the details of deploy-check, with Create skill and Discover skills buttons at the top. Next to it, Discover skills with search results for changelog, their installs and stars and an Install button, and the Share skills table with Work and Personal: Has it, Copy here and Different copy. Handwritten notes: every skill your account can use, see how often each one runs, switch any skill on or off, find new skills and install them, copy a skill to your other account.](images/readme/feature-dashboard.webp)

Click **Open Dashboard** under your accounts to open Account Hub in an editor tab. It has **Usage** (above), **Skills**, **Connectors**, **Plugins**, **Rules & instructions** and **Claude settings**. With two or more accounts, pick one at the top to see its page.

**Skills**

- **All skills:** Every skill the account can use in the open project: personal, project, plugin, company and claude.ai skills, and older slash commands. Search, filter and sort them, and pick one to see its full description, folder, allowed tools and state. **Runs** shows how many times each skill ran in the last 30 days.
- **Turn skills on or off:** Set a skill to **On**, **Name only**, **You only** or **Off**, for **This account** or **This project**. Tick several to set them all at once. Skills that can't be changed here say why.
- **Create skill:** Choose **Account**, **Project** or **Local** (one copy for all your accounts), then **Open chat**. A Claude chat opens with the request filled in; nothing is sent until you send it.
- **Review:** Claude lists a skill's problems, what's missing and what can be removed, then changes only what you pick. Plugin skills get a report only.
- **Check conflicts:** Tick two or more skills, your own or from plugins, your company and claude.ai, and Claude looks for rules that contradict each other. It shows both rules, what goes wrong and a suggested fix, then changes only what you pick, in your own skills.
- **Checks:** Shows which copy Claude Code uses when two skills share a name, skill files it can't read or load, skills that run commands, and how much of the room for the skill list is used.
- **Share skills:** With two or more accounts, this shows your personal skills against every account. **Copy here** copies a skill to an account that doesn't have it. A different copy is replaced only after you confirm, and the old one is kept in a folder beside it.
- **Discover skills:** Search Claude Code's plugins, skills.sh or both, or start with a quick search such as **UI design** or **Code review**. See what a skill does, who made it, its installs, stars and last update, read its SKILL.md, then install it for the account, the project or all your accounts.
- **Delete:** Move a personal skill to the Trash, after a question. If several accounts use one copy, choose this account only or all of them. For a skill you uploaded to claude.ai, **Delete** in its claude.ai row opens your skills there.
- **Upload to claude.ai:** Pack a personal skill into a ZIP and open your skills on claude.ai, where you pick it. The extension never signs in to claude.ai or uploads anything itself.
- **Refresh:** Reads the skills on this computer again, then has Claude Code download the account's claude.ai skills. The line above the list says when they were last synced.
- **Turn off or uninstall a plugin:** Pick one of its skills in All skills. Uninstalling first lists everything that goes with it.

**Connectors**

![The dashboard's Connectors section. The list shows each connector with its app's icon, what it is for and its status, grouped into From claude.ai (Gmail, Google Drive, Google Calendar, Notion, Claude Docs) and From plugins (Figma, Slack, Linear), with Sign in buttons on Figma and Linear, beside the details of Slack with Sign out. Next to it, Discover connectors with its search box and quick searches such as From claude.ai, Notion and Figma, and the results for figma: one to add on claude.ai and one with an Add button. Handwritten notes: every app your account can use; from claude.ai, plugins or added by you; sign in right from the list; find new connectors and add them; pick an app, then sign in.](images/readme/feature-connectors.webp)

- **My connectors:** Every connector (MCP server) the account can use in all its projects: from claude.ai, from plugins and the ones you added, with what each is for and whether it is connected. Click one for its details.
- **Sign in, sign out, remove:** **Sign in** is in the row of a connector that needs it. **Sign out** and **Remove** are in the details. Connectors from claude.ai are managed there: **Manage on claude.ai** opens the page. Google's connectors say **Available** instead of **Connected**, because Claude Code can't tell if you are signed in to them.
- **Discover connectors:** Search the public MCP Registry for an app, or start with a quick search such as **Notion** or **Figma**. See who made a connector and its address, select **Add**, then **Sign in**. Connectors that claude.ai offers, such as Gmail, come first; you add those on claude.ai. **From claude.ai** lists the well-known ones without a search.

**Plugins**

![The dashboard's Plugins section. The list shows each plugin with its icon, what it is for and whether it is on, grouped into From claude.ai (Figma, Design), Installed here (Context7, Frontend design, Superpowers) and Built into Claude Code, beside the details of Design with What's inside open to show its seven skills by name. Next to it, Discover plugins with its search box and quick searches such as Most installed and Code review, and the results for code review with Install buttons. Handwritten notes: every plugin your account has; from claude.ai or installed here; see what's inside, by name; find new plugins, or try a quick search; check who made it, then install.](images/readme/feature-plugins.webp)

- **My plugins:** Every plugin the account has: from claude.ai, installed in Claude Code, from your organization and built into Claude Code. Click one to see what's inside, its version, where it is used and how many tokens it adds to every chat.
- **Turn off, update, uninstall:** All three are in a plugin's details. Uninstalling first says what goes with it. Plugins from claude.ai are managed there.
- **Discover plugins:** Search the plugins Claude Code can install, or start with **Most installed**. See who made a plugin and what's inside, then install it for the account or only the open project.

**Rules & instructions**

What tells Claude how to work, in two groups: your account and the open project. When one has nothing yet, a dashed box says so, with a button to create or add it. Filter by account, project or what to check, and click a row for its details.

- **Instructions:** The `CLAUDE.md` and other files Claude reads, with a mark on files that are too long.
- **Permissions:** What Claude may do, in plain words: **Always allowed**, **Always ask** and **Never**. Rules that allow more than you may want are marked **Too wide** or **Can do harm**, with the reason, and rules Claude Code ignores say **Has no effect**. Only common risks are checked. A warning shows when new chats start in **Bypass permissions**, where Claude hardly asks. A file rule under **Never** stops Claude's own tools, but a script Claude runs can still open the file.
- **Hooks and agents:** The commands Claude Code runs by itself, and the helpers Claude can hand a job to. Start a new one from an idea, such as a notification when Claude needs you or an agent that reviews your changes, and Claude makes it with you in a chat. The agents from your plugins and the ones that come with Claude Code are listed too. Turn one of your own hooks or agents off and on, or remove it, with a click.
- **Copy to other accounts:** Copy your permission rules, hooks, agents or your `CLAUDE.md` to your other accounts. Nothing there is removed or replaced.
- **Check with Claude:** On every instruction file, open a Claude chat with Claude Code's own check, `/doctor prompt-audit`, filled in. It looks for old instructions, missing files and contradictions.
- **Create or shorten with Claude:** When a `CLAUDE.md` is missing or too long, open a Claude chat with the request filled in. For your account's file and for shortening, the request tells Claude to ask before it changes a file. For a project it is Claude Code's own `/init`.

You change the rules of your account and of the project on the page. New project rules are saved in `settings.local.json`, for you only, and Git is told to ignore that file on your computer. A rule or hook your team may share is changed only after a question, and removing any rule or hook asks first.

**Claude settings**

![The dashboard's Claude settings section on its Everyday tab. Quick setup lists Default, Everyday coding, Plan then build, Hard problems, Design and writing and Save my limit, with Plan, then build picked. Beside it is what that sets: main model Sonnet 5.6, planner Opus 5.6, helpers same as main, effort Default (Medium). Below, Start new chats in is set to Plan and Output style to Concise. Next to it, the permission rules on the Rules & instructions page in plain words, in a group for the account and one for the project: Run npm test is Always allowed, Run git push is Always ask and Read .env is Never, each with a coloured drop-down. Below are the Memory and long chats settings. Handwritten notes: pick what you're working on; see and change what it sets; start every chat in Plan or Auto; say what Claude may do, in plain words; every setting in one place.](images/readme/feature-claude-settings.webp)

- **Quick setup:** Pick what you are working on, such as **Everyday coding** or **Plan, then build**, and see which models and effort that sets. Change any of it, or keep your own choices with **Create your setup**.
- **Start new chats in:** Choose the mode new chats begin with: **Manual**, **Accept edits**, **Plan** or **Auto**. It works in the Claude Code panel and in a terminal, and follows the account you switch to.
- **Output style:** Choose how Claude answers, such as **Concise** or **Learning**. Your own styles are in the list too.
- **All settings:** Everything else in six groups, such as memory and notifications.
- **Changed by you:** Only what you changed. Every change has **Undo**, and **Reset to default** puts Claude Code's defaults back after a question.
- **Claude tip:** A short, dated tip when Anthropic changes something, such as Claude's models or a usage offer. It also shows at the bottom of **Accounts**, where a click opens the whole tip here. Once you have read it here, it no longer shows there.

### Terminals

- **Open terminal:** Click the terminal button on an account's card, or **Open terminal** in its **More actions** menu. A terminal opens in your project folder and starts Claude as that account, while the editor stays on the account it uses. Claude shows the account's name under its input box (macOS and Linux), unless you have your own status line there. When you close Claude, the terminal stays on that account.
- **The account in every Claude terminal:** Claude shows the account's name under its input box in every terminal, also outside VS Code (macOS and Linux). For this, Account Hub adds a status line to each account's Claude settings; a status line of your own is kept. It is on by default. Untick **Show the account in every Claude terminal** in **Extension settings** to remove it.

### Manage alerts

![The dashboard's Extension settings with the Switching and Alerts cards, a Try it button beside each alert, surrounded by handwritten example alerts, each pointing at the setting that controls it: a 50% nudge, 80% of the 5-hour limit, the weekly limit reached, a pinned-project reminder, the 5-hour limit reached and a sign-in that expires tomorrow.](images/readme/feature-alerts.webp)

- **Usage alerts:** A notification when the active account reaches an alert level of its 5-hour session or its weekly limit (80% and 100% by default, 50% optional), with a button to switch to another account. Each alert shows once per limit window.
- **Sign-in expiry alert:** A warning a day before an account's sign-in expires, with "Sign in again". For the last 2 days the account's card also says when it expires, in place of the email; point at it and it turns into a **Sign in again** button.
- **Smart alerts:** A notification when a session or weekly limit that ran out resets, and (if you turn it on) a warning when an account burns through its week much faster than usual.
- **Pinned account reminder:** When a project opens with another account than the one pinned to it, a notification offers "Switch" or "Not now". It only asks while the pinned account is signed in and has limit left.

*Highly customizable: turn any alert on or off and choose its levels in **Extension settings** in the dashboard. **Try it** shows what each one looks like.*

## Reference

### Settings

All of these are in the dashboard, under **Extension settings**. The side panel's **Settings** links to it and has the **Theme** choice: **Match editor** (used until you pick one) or **Account Hub**. You can also set them in VS Code's settings. **Show the account in every Claude terminal** is in the dashboard only, because it changes your accounts' Claude settings, not VS Code's.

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

### Commands

| Command | What it does |
| --- | --- |
| `Account Hub: Switch Account` | Pick the active account |
| `Account Hub: Add Account` | Add a new account |
| `Account Hub: Open Dashboard` | Open the dashboard in an editor tab |
| `Account Hub: Manage Accounts` | Open the accounts sidebar |
| `Account Hub: Refresh` | Reload the account list and fetch fresh usage for every signed-in account |
| `Account Hub: Refresh Usage` | Fetch fresh usage for the account shown in the Usage view |
| `Account Hub: Pin Current Account to This Project` | Pin the active account to this project |
| `Account Hub: Unpin This Project` | Remove the project's pin |
| `Account Hub: Open Accounts File` | Edit the account list as JSON |
| `Account Hub: Open Settings` | This extension's settings |
| `Account Hub: Rate the Extension` | Open the store's review page |

## How it works

Claude Code keeps its login, settings and history in a config folder. By default that folder is `~/.claude`, but it can be changed with the `CLAUDE_CONFIG_DIR` environment variable. Each account in this extension gets its own folder. Switching sets `CLAUDE_CONFIG_DIR` through the Claude Code extension's `claudeCode.environmentVariables` user setting, and through the integrated terminal environment. Your credentials never pass through this extension.

- The account list is stored in `~/.claude-multi-account.json` and shared by all VS Code profiles.
- Usage history is stored in `~/.claude-multi-account-history.json`, readable only by you. Token totals by hour, model and app are in `~/.claude-multi-account-tokens.json`, also readable only by you, with no text, folder or project names.
- Switching reloads the window so the Claude Code extension starts with the new account. Running Claude sessions restart.

## Security and privacy

- **No credentials pass through this extension.** Signing in and out is done by Claude Code's own `claude auth` command. Logins stay where Claude Code keeps them (the system keychain or the account folder).
- **The internet only for searches and tips.** Account Hub makes no network calls of its own, except for the ones listed here. One is when you click **Search** in **Discover skills** with **skills.sh** ticked (it is ticked by default; untick it to search only Claude Code's own list). Then it sends your search words to skills.sh, and asks GitHub for stars, dates, descriptions, the makers' profile pictures and the files of a skill you open. No account details are sent, and anyone can publish on skills.sh, so read a skill before you install it. **Search** and the quick searches (except **From claude.ai**) in **Discover connectors** send your search words to the public MCP Registry (`registry.modelcontextprotocol.io`) in the same way. Anyone can publish there too, so check who made a connector before you add it. In **Discover plugins** the search uses Claude Code's own list; opening a plugin's details asks GitHub for its file list, to show what's inside, unless **skills.sh** is unticked. At most once a day, while **Accounts** or **Claude settings** is open, it also reads one small public file from its own GitHub repository, for new models, setups and tips; nothing about you is sent.
- **Connectors are checked by Claude Code.** The Connectors list comes from Claude Code's own `claude mcp list`, which contacts each web connector to see if it works. It runs in an empty private folder, so it starts no program on your computer. Adding, removing and signing in are done by Claude Code too, and the addresses, commands and keys in its list are never shown.
- **Usage comes from Claude Code.** Usage numbers are read from the copy Claude Code saves in each account folder. To refresh that copy the extension runs `claude -p /usage`, so the request is Claude Code's, with hooks, plugins, MCP servers and project settings off, in an empty private folder. The Models view and the Usage dashboard read token counts from Claude Code's session files, and the desktop app's list of chats (only account and chat ids) to tell whose they are; the text of your conversations is never read into the extension's history. The dashboard finds skill runs in the same files and keeps only the skill's name, the time, who started it, the app and the project folder. To learn a model's context size it runs `claude -p /context` in the same way, which starts no conversation. Only Anthropic sign-in links (`claude.ai`, `claude.com`, `anthropic.com`) are shown or opened.
- **Projects can't take control.** A project's settings cannot choose which account is used or which `claude` program runs, and terminals only ever get a folder that belongs to one of your accounts.
- **Your terminal's setup file.** It is changed only if you ticked **Show the account on every terminal line** in an older version: that setting is gone, and its line is taken out. Nothing else in the file changes.
- **Your accounts' Claude settings.** **Show the account in every Claude terminal** is on by default and adds a status line to each signed-in account's `settings.json`, unless you have your own there. Unticking it, or uninstalling the extension, removes that line and nothing else. The **Claude settings** page changes only the settings you pick there and keeps everything else in the file.
- **Skill files stay yours.** Turning a skill on or off changes only Claude Code's settings file and keeps your other settings. Copying and installing write only to the skills folders of your accounts, the open project or the shared folder for all accounts, and never over a skill that is there. Delete asks first and moves a personal skill to the Trash. Plugins are installed and removed by Claude Code itself.
- **Careful with deleting.** Only a Claude folder used by that account alone can be moved to the Trash. Your home folder, `~/.claude`, open projects and folders that hold other accounts are always kept.
- **Your account list is protected.** The list is written atomically, and if it ever can't be read, it is saved aside before being rebuilt.

To report a security problem, see [SECURITY.md](SECURITY.md).

## Requirements

| What | Needed |
| --- | --- |
| Editor | VS Code 1.94 or later (the same as the Claude Code extension), or a VS Code–based editor such as Cursor, Windsurf or VSCodium |
| Claude Code | The [Claude Code](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension, or the Claude Code CLI. The sidebar tells you if either is missing or too old |
| System | macOS, Windows or Linux, also over Remote SSH, WSL and containers. In those setups the sign-in page opens in your local browser |

## Troubleshooting

**I'm signed in to the Claude desktop app, but my account shows as not signed in.**
The desktop app has its own sign-in. Claude Code needs a separate one, and that is the one Account Hub shows. Click **Add account** or **Sign in** to sign in to Claude Code.

**Usage, Settings and the dashboard are missing.**
They show once an account is signed in. Click **Account Hub · Sign in** in the status bar.

**What happens to an account's files when I remove it?**
Removing an account signs it out and moves its folder (settings, history and projects) to the Trash. You can choose to keep the folder instead. The default `~/.claude` folder is never deleted.

**A terminal still uses the old account after switching.**
Terminals that were already open keep their old account. Open a new terminal after switching, or use the terminal button on an account's card.

**The account doesn't show in Claude.**
Check that **Show the account in every Claude terminal** is ticked in **Extension settings** in the dashboard, then start Claude again. An account or project with its own status line keeps that one.

**Sign-in added the wrong account.**
If your browser is already logged in to the other account when you sign in, log out there first or use a private window.

## Feedback and support

- **Report a problem:** [open a GitHub issue](https://github.com/Amalnandanp/multi-account-for-claude-code/issues/new), or use **Report a problem** in the dashboard's menu, which fills in your extension, editor and system versions.
- **Rate the extension:** on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=amalnandanp.claude-account-manager&ssr=false#review-details) or [Open VSX](https://open-vsx.org/extension/amalnandanp/claude-account-manager/reviews).
- **Support the project:** [Buy me a coffee](https://buymeacoffee.com/amalnandanp).

## License

[MIT](LICENSE)

*Previously named Account Switcher for Claude.*
