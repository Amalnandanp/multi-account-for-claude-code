# Changelog

All notable changes to Account Hub for Claude Code (formerly Account Hub for Claude, and Account Switcher for Claude). Each release groups its changes under **New features**, **Design and usability**, **Fixes**, **Security and privacy** and **Under the hood**.

## 2.27.1 — 2027-01-02

### Design and usability
- **Rules & instructions › Agents**: the list of agents from plugins and Claude Code is easier to read. A row says something only when an agent is from a plugin, is off, or is replaced, and a replaced one names your own agent that is used instead.

## 2.27.0 — 2027-01-02

### New features
- **Rules & instructions › Agents** now also lists the agents that come with Claude Code, such as Explore and Plan, and the ones from your plugins, for every account. Click one to read what it does and its model. For most you also see their tools and what to type to use them, and for Claude Code's own, when Claude uses them. If you have your own agent with the same name, the built-in one is marked **Replaced**.

## 2.26.1 — 2027-01-02

### New features
- Two new **Claude tips**: set your effort again after the move to Opus 5.6 or Sonnet 5.6, and update Claude Code before February 16, 2027 to keep using auto mode.

### Fixes
- **Plugins**: the line about your claude.ai plugins now lines up with the rest of the page.

## 2.26.0 — 2027-01-02

### New features
- **Rules & instructions**: a new page in the dashboard for what tells Claude how to work. Each of its four tabs has two groups that open and close, one for your account and one for the open project. When one of them has nothing yet, a dashed box says so and has the button to create or add it. Filter by account, project or what to check, and click a row for its details and buttons:
  - **Instructions**: the `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md` and extra files Claude reads, how long each one is, and a mark on files that are too long. **Open** shows the file in the editor, and **Where it is** in its details says which folder it is in, with **Show** and **Delete**. **Delete**, also a bin in the row, asks first and moves the file to the Trash.
  - **Permissions**: what Claude may always do, must ask about, or may never do. The open project's rules show here too, and **Add a rule** works for both, and a drop-down on each rule, green, orange or red, moves it to another list (a less strict one asks first). **Open** and the bin in its row open its settings file or remove it, after a question. A warning shows when new chats start in **Bypass permissions**, where Claude hardly asks. New project rules are saved in `.claude/settings.local.json`, for you only. An empty list has a few ideas to start with, added with one click.
  - **Hooks**: the commands Claude Code runs by itself, when, and what they do in plain words. **Suggestions** under your hooks opens ideas, such as a notification when Claude needs you, each with a **Create with Claude** button that opens a chat with the request filled in. You can turn one hook off and on again, or remove it, with **Undo**.
  - **Agents**: the helpers Claude can hand a job to, with their model and tools, and a note when one edits without asking or has its own hooks or connectors. **Suggestions** has ideas for new ones, such as reviewing your changes, with **Create with Claude**. You can turn an agent off and on, or delete it, which moves its file to the Trash.
- Removing a rule or hook asks first, and **Undo** brings it back.
- **Copy to other accounts**: a copy button at the end of each permission rule, hook, agent and your `CLAUDE.md` copies it from one account to the others, and you can tick more to copy together. Rules are only added, with **Undo**, and never make another account less strict about a rule it already has. An account's own `CLAUDE.md` and agents are never replaced.
- **Check with Claude**: opens a Claude chat with Claude Code's own check, `/doctor prompt-audit`, filled in. Every instruction file has its own button. It looks for old instructions, files that don't exist and contradictions.
- **Create with Claude** and **Shorten with Claude**: when a `CLAUDE.md` is missing or too long, a click opens a Claude chat with the request filled in. Claude shows you its suggestion before it changes a file.
- Two new **Claude tips**: check your old instructions, and clean up old allow rules.
- **Risky rules are marked.** A rule under **Always allowed** that lets nearly anything run says **Too wide**, and one that also covers a step that is hard to undo, such as a force push, says **Can do harm**. Each mark has the reason, and you can remove the rule, pick **Ask each time**, or **Keep it**. Only common risks are checked.
- **Rules that do nothing are marked.** Claude Code ignores a path in a `Write`, `Grep` or `Glob` rule. Such a rule says **Has no effect**, and one click writes it the way Claude Code reads it.

### Design and usability
- While a dashboard page loads, grey shapes show in the form of the page instead of a spinner, and a page that is ready at once shows nothing in between. The large circle that could flash when the dashboard opened or reloaded is gone.
- The permission rules moved from **Claude settings** to **Rules & instructions**. **Claude settings** says how many there are and links to them.
- The arrow keys move between the tabs of every dashboard page.
- In **Skills**, **Connectors**, **Plugins** and **Rules & instructions**, a filter that would show the same list as All is left out. When everything comes from one source, there are no source filters.
- The button that opens a file looks the same on every dashboard page: **Open**, without an icon. In **Skills** it was called **Open SKILL.md**. The icon with the arrow now only marks what opens in your browser.
- **Review** in a skill's details has the same lilac outline as the other buttons that open a Claude chat to check something.
- In a Git worktree, the dashboard shows the project's name instead of the worktree folder's, which is often the branch.

### Security and privacy
- A rule or hook in a project's `settings.json`, which a team may share, is changed only after a question, and so is deleting an agent or removing a rule from **Never**. When a rule is saved in a project's `settings.local.json`, Git is told to ignore that file on your computer, and the page says so if Git already has it. A hook that sends to a website shows only the website's name, because the address can hold a key.

## 2.25.0 — 2026-12-31

### Design and usability
- With no account signed in, only **Accounts** shows, for signing in. **Usage**, **Settings** and the dashboard come back once you sign in, and the status bar says **Account Hub · Sign in**. When the last account signs out, an open dashboard tab closes.
- When you remove every account, adding one works as after a first install: it uses Claude Code's own folder.
- In a wide side panel, the **Add account** button on the first screen stays at a medium width instead of stretching across. In a narrow one it still shrinks to fit.
- While Claude Code is asked whether an account is signed in, the status bar and the card say **Checking…** instead of "Not signed in".
- If Claude Code hasn't downloaded an account's claude.ai skills and plugins to this computer yet, **Skills** and **Plugins** say so. **Get them now** downloads them.
- The theme is **Match editor** unless you have picked one. The other theme, Account Hub's own colours, is now called **Account Hub** instead of **Default**. Pick it in the side panel's **Settings**.
- The folder of a newly added account is named after the extension, such as `.claude-account-hub-2`. Folders you already have keep their names. The question before you remove an account no longer shows the folder's name; point at the checkbox to see it.

### Fixes
- Skills and plugins that Claude Code downloads from claude.ai while the dashboard is open now appear by themselves. Before, the page could stay empty for up to 5 minutes.
- With an empty account list, the status bar no longer says **Unknown account**, and a click opens **Accounts** instead of the account picker.
- When a skills folder can't be read, **Skills** says so and offers **Try again**, instead of "No skills yet".
- The dashboard's tab says that it is opening, instead of staying blank until its page is ready.
- **Plugins** shows that it is loading until Claude Code has answered, instead of an empty page.

### Under the hood
- With no account signed in, starting the editor runs Claude Code once for each account in the list, to check the sign-in, and nothing else in the background.

## 2.24.0 — 2026-12-31

### New features
- The **Usage** dashboard shows how big your chats are: the tokens of an **Average chat**, the share of your **5 biggest chats** and the share of **Claude's helpers**, the agents Claude starts for side tasks. They are in **Where your tokens went**, the new name of the card **What the tokens were**.

### Design and usability
- For the last 2 days before a sign-in expires, the account's card says so in place of the email, such as "Sign-in expires in 1 day". Point at it to see the exact time and the email, and click it to sign in again.
- In the **Usage** dashboard, a folder inside another project is no longer listed as a project of its own: it counts for the outer project. Click the arrow after that project's name to see the folders inside it. The project then shows only what was used in its own folder. A folder with its own Git repository stays a separate project.
- Point at a project's name to see its location, so projects with similar names are easy to tell apart. A note by the list says that it has the projects on this computer only.
- **When you use Claude** can also show every day of the last 30 or 90 days: pick **Days** next to **Hours**. Days without data are empty boxes, and the card says when the data starts.

## 2.23.1 — 2026-12-29

### Design and usability
- **Settings** in the side panel is one card now. Pick the **Theme** right there from two small pictures: **Default** (Account Hub's own colours) or **Match editor** (your editor's). Below it is a link to **Extension settings**, for switching, terminal and alerts. The buttons to rate the extension, see it on GitHub and buy a coffee are small icons.
- Under the **Usage** chart in the side panel, a key says what its blocks mean: coloured blocks are your 5-hour sessions (stronger colour, more of the limit used), striped ones couldn't be matched to a session, and dashed outlines are the prediction. It lists only what the chart shows.
- The part under the **Usage** chart is about half as tall: one card with how much is used and the prediction, and a click opens the **Usage** dashboard. Point at the prediction for the full sentence.
- The dashboard's **Appearance** page is gone, since the theme (called **Colours** there) is now in the side panel. Your choices stay as they are. Light or dark mode, and showing **Usage** or **Settings** in the side panel, are in VS Code's settings: search for "Account Hub".

## 2.23.0 — 2026-12-29

### New features
- **Extension settings** in the dashboard: every setting on one page, for all accounts. They moved there from the side panel, where **Settings** now has just links to **Appearance** and **Extension settings**, and small **Rate**, **GitHub** and **Buy me a coffee** buttons. The badge next to the version says when it was updated and opens **What's new**. Your choices stay as they are.
- **Try it** next to each alert shows an example of its notification, also while the alert is off.
- **Appearance** in the dashboard. **Colours** uses Account Hub's own colours or those of your editor's theme, in the dashboard, the side panel and the card you see when you point at the status bar. **Mode** makes the dashboard and the side panel light, dark or the same as your editor. **Side panel** hides **Usage** or **Settings** there.

### Design and usability
- The help links moved from the side panel to the dashboard's left menu, on every page: **How switching works**, **What's new**, **Report a problem**, **Rate the extension**, **View on GitHub**, **Buy me a coffee** and the version. **View on GitHub** is new.
- A skill's details in the dashboard now have a **Close** button, like **Connectors** and **Plugins**. Clicking the open skill again or pressing Escape closes them too.
- When you close a group of skills, its header shows which of its skills is still open in the details.
- The usage alerts read as one sentence: "Alert me when I have used 50%, 80% or 100%" of my 5-hour limit or of my weekly limit.
- The setting **Show the account on every terminal line** is gone. If you had ticked it, its line is taken out of your terminal's setup file; everything else in the file stays.
- **Show the account in every Claude terminal** is now on by default (macOS and Linux): Claude shows the account's name under its input box in every terminal. It adds a status line to each signed-in account's Claude settings and keeps a status line of your own. Untick it in **Extension settings** to remove it; uninstalling the extension removes it too.

## 2.22.3 — 2026-12-29

### Design and usability
- The plan icons (Free, Pro, Max, Ultra, Team and Enterprise) have thinner lines and are slightly bigger, so their details show at a small size.

## 2.22.2 — 2026-12-29

### Design and usability
- The **Usage** dashboard now says in a blue box under **Tokens** that these numbers are from this computer only: Claude has no official way to get them from your other computers or claude.ai. Your limits still count your use everywhere.

## 2.22.1 — 2026-12-29

### Design and usability
- **Refresh** in the dashboard's **Skills** now does both jobs: it reads the skills on this computer again, then downloads the account's claude.ai skills. **Sync now** is gone. A message shows only when a skill is new or gone, or when the download didn't work.

### Fixes
- **Ultra** accounts now say **Ultra** instead of **Max**. Ultra is the new name of Max 20x.
- Ultra has no 5-hour limit, so its card, the status bar's card, the account picker and the **Usage** pages now show the weekly limit only. The ring on the card fills with the weekly limit. If Anthropic gives an Ultra account a temporary session limit, it still shows.
- A weekly limit for one model, such as Fable's, now shows with the model's name, and has its own line under **More details**.
- Limits a whole team shares (daily or weekly) now show under **More details** and in alerts.
- On a plan without usage limits, or with an API key, the card now says so instead of asking you to run Claude Code.

## 2.22.0 — 2026-12-28

### New features
- **Check conflicts** in the dashboard's **Skills**: find out whether your skills contradict each other. Click it on the card above the search box, tick two or more skills (your own, plugin, company and claude.ai skills, with search and **Tick all**), and a Claude chat opens with the request typed in. Nothing is sent until you send it.
- Claude lists each conflict with both rules and their line numbers, what goes wrong and a suggested fix, then asks: **Apply all**, **Let me pick** or **Change nothing**. No file changes before you choose, and only your own skills are changed.

## 2.21.1 — 2026-12-28

### Design and usability
- **Claude tip** in the side panel no longer has a close button. It goes away once you have read the tips in **Claude settings**, and a new tip always shows. When there are more, a badge such as **1 more** says so.
- **Claude settings** keeps every tip until its last day, in a list that opens and closes. Tips you closed before show again.

## 2.21.0 — 2026-12-28

### New features
- **Usage** in the dashboard: one page with charts of an account's limits and tokens.
- **Weekly limit** shows how the week is filling up, with the week before and the forecast, your average day and your most used day. **5-hour sessions** splits each day into its sessions; the stronger the colour, the more of its 5-hour limit a session used, and days without use yet show the week before as outlines. The ring is your session now; for earlier weeks it is the average session (sessions under 5% are not counted), with how many hit the limit below. The week's dates are above both, with ‹ › for earlier weeks, and the charts stay in place when you switch.
- Cards change size smoothly and charts draw themselves in when you pick something else (not with the system's reduced motion setting on).
- **Tokens** for today, 7, 30 or 90 days. Click **Tokens**, **Output**, **Thinking**, **Cache reads** or **Replies** to see that number in every chart (ⓘ says what each one is), and split it by model, project, app, skill or effort. Select a name in the table to see only that one.
- Also on the page: when you use Claude by weekday and hour, a running total, your projects, and what the tokens were (new text, thinking, answers).
- Token totals are kept on this computer after Claude Code deletes its old session files, from the first time you open the page.

### Design and usability
- The **Usage** view in the side panel is shorter: the chart, the total and the forecast. **Week** still splits each day into its 5-hour sessions. The other figures and the list of sessions are in the dashboard, one click away with **Open the Usage dashboard**.
- **New status bar card.** Pointing at the account in the status bar shows both limits as rings, with when they reset and your weekly pace, and buttons for **Usage dashboard**, switch, refresh and settings.
- **The same numbers as Claude.** Percentages are rounded up, as in `/usage` and on claude.ai, so both show the same number.
- **(2x)** after **5-hour session** and **Weekly limit** on the account cards during Anthropic's holiday offer, with what it means under ⓘ. It goes away when the offer ends.
- **Refresh** updates every signed-in account, and accounts you aren't using now stay current by themselves.
- A 5-hour session that hasn't started says so under **More details**, instead of only an empty bar.
- **Claude tip** at the bottom of **Accounts** is shorter: two lines, and a click anywhere on it opens the whole tip in **Claude settings**. Each tip has the date Anthropic announced it, newest first.
- Chart tooltips in the side panel have two lines, and **Models** names the model you point at.

### Fixes
- Use in the Claude desktop app now updates the limits of the account you used there. Before, another account was updated and the card could show hours-old numbers.
- Chats from the Claude desktop app now count for the account that made them, in **Models** and in the use counts of **Skills**. Before, they could all show under one account.

### Security and privacy
- To tell whose desktop app chats are whose, the extension reads the app's own list on this computer: only the account and chat ids, no titles or text. The saved token totals (`~/.claude-multi-account-tokens.json`, readable only by you) hold numbers by hour, model and app, with no text, folder or project names.

## 2.20.0 — 2026-12-27

### New features
- **Claude settings** in the dashboard: change what you can set in a Claude Code chat from one page, for each account. **Everyday** has the choices people make most. **All settings** has everything, in six groups, and **Changed by you** only what you changed, with a picture there while nothing is changed.
- **Quick setup.** Pick what you are working on and see beside it what that sets: **Everyday coding**, **Plan, then build**, **Hard problems**, **Design and writing** or **Save my limit**. **Default** is what Claude Code picks by itself, and shows what that is now, such as **Opus 5.6** and **Medium**; it follows Claude Code when that changes. **Create your setup** keeps your choices under a name of your own, for every account. When your choices match no setup, none is picked and the page says they are your own.
- **Models and effort.** Beside the setups, pick the main model, the planner for Plan mode, the model of Claude's helpers (subagents) and the effort. Each model shows its version, such as **Opus 5.6**, as Claude Code gives it for that account. After you change something, the choices of the setup you picked say **(recommended)**. A model your account can't use, and a setup that needs it, says **(unavailable)** and can't be picked. When there is nothing to pick, a message over the buttons says why, and a spinner shows while Claude Code is asked which model the effort is for. In a narrow window the less common choices are under **More**. The advisor shows for accounts that have one set, with the day Claude Code turns it off.
- **Claude tip.** When something about Claude's models changes, a short tip from the Claude docs shows at the bottom of **Accounts**, where it stays while you scroll, and at the top of **Claude settings**. **Accounts** shows the newest one, and **1 more** opens the rest; **Claude settings** lists them all, newest first, each with a name and its date, and the list stays closed once you close it. **Read more** opens the docs page. A tip closed in one place is closed in both; otherwise it goes away by itself on its last day.
- **Start new chats in** sets the mode new chats begin with (**Manual**, **Accept edits**, **Plan** or **Auto**, named as in the Claude Code panel; **Default** shows which one that is now), in the Claude Code panel and in a terminal, and follows the account you switch to. A starting mode you set in VS Code's settings stays until you click **Use … there too**. For **Auto**, also pick it once in the panel.
- **Ultracode** in **All settings**: start new chats with it on, so Claude splits big tasks between several helpers. It is off by default and uses your limit faster.
- Pick an output style (such as Learning or Concise). Your own output styles are in the list too.
- Add and remove permission rules in plain words: Always allowed, Always ask and Never.
- Each change is saved right away with **Undo**, and every setting has Claude Code's default among its choices. **Reset to default**, at the top beside refresh, puts back all your everyday choices at once, or in the other two tabs all your settings; your permission rules stay. A pop-up asks first and lists what will change. A setting that the open project or your organization decides says so.
- Keeping old chats for a shorter time asks first, because Claude Code then deletes the older ones.

### Design and usability
- The dashboard's menu lists only what you can open. **Usage**, **History** and **Settings** are no longer shown there as **Later**; **Usage** and **Settings** are still in the side panel.
- A long drop-down in the dashboard opens at the current choice.
- Every question the dashboard asks before it does something (such as **Uninstall**, **Delete**, **Remove**, **Replace** or **Upload**) is now a pop-up in the middle of the page. **Cancel**, Escape or a click beside it changes nothing.
- Confirmations in the dashboard go away by themselves after about 10 seconds. They wait while you point at them, and warnings and errors stay until you close them.

### Security and privacy
- While **Accounts** or **Claude settings** is open, the extension reads one small public file from its own GitHub repository at most once a day, for new models, setups and tips. No account details are sent, and without internet the copy in the extension is used.

## 2.19.0 — 2026-12-25

### New features
- **Plugins.** The dashboard has a new section, **Plugins**, with every plugin an account has: from claude.ai, installed in Claude Code, set up by your organization, and the ones built into Claude Code. Click a plugin to see what's inside (skills, agents, hooks and connectors), its version, where it is used and how many tokens it adds to every chat. **Turn off**, **Turn on**, **Update** and **Uninstall** are there too, and **Uninstall** first says what goes with it.
- **Discover plugins.** Search the plugins Claude Code can install, or start with **Most installed** or one of ten quick searches such as **Code review**. See who made a plugin, how often it was installed and what's inside, then install it for the account or only the open project.

### Design and usability
- A plugin's details in **Discover skills** have **Open in Plugins**, which shows the same plugin in the new section.

### Fixes
- A plugin installed for one project now shows when you open that project through a linked folder.

### Security and privacy
- Installing, updating, turning off and uninstalling a plugin are done by Claude Code. **Install** asks where first, and warns when a plugin has hooks or adds connectors.
- Opening a plugin's details in **Discover plugins** asks GitHub for the list of its files, to show what's inside. No account details are sent. With **skills.sh** unticked in **Discover skills**, nothing is asked.

## 2.18.0 — 2026-12-25

### New features
- **Connectors.** The dashboard has a new section, **Connectors**, with every connector (MCP server) an account can use: from claude.ai, from plugins and the ones you added. See what each one is for and whether it is connected (Google's connectors say **Available**, because Claude Code can't tell if you are signed in to them), search and filter the list, and click a connector for its details. Well-known apps such as **Gmail**, **Slack** and **Notion** show their own icon. **Sign in** is right in the row of a connector that needs it. **Sign out**, **Remove** and **Check again** are in the details, and **Manage on claude.ai** opens your connectors there.
- **Discover connectors.** Search the public MCP Registry for an app, or start with one of ten quick searches such as **Notion** or **Figma**. See who made a connector and its address, select **Add**, then **Sign in**. A connector whose address isn't on its maker's own website gets a warning. Well-known connectors that claude.ai offers, such as **Gmail**, come first and are marked **On claude.ai**; **Add on claude.ai** opens your connectors there. **From claude.ai**, the first quick search, lists all of these without using the internet.

### Design and usability
- **Discover skills** has ten quick searches. Its button puts the cursor in the search box, and lights the box up when the tab is already open.
- An emptied search box in **Discover skills** goes back to the quick searches, and so does a search that found nothing once you leave the tab.
- Skills from Anthropic's own plugins show the Claude logo instead of a letter, and more plugins show their own picture. In **Discover skills**, results from Anthropic have the Claude logo too.
- The account menu in the dashboard keeps the same width for every account name, so the buttons beside it no longer move when you pick another account.
- With only one account, the dashboard no longer shows the account box or the **Share skills** tab, as there is nothing to pick or share with.

### Security and privacy
- **Connectors** reads its list from Claude Code's own `claude mcp list`, which checks each web connector. It runs in an empty private folder, so it starts no program on your computer. Addresses, commands and keys from that list are never shown.
- Clicking **Search** or a quick search in **Discover connectors** sends your search words to the MCP Registry. Nothing is sent before you search, and no account details are sent. **Add** asks first and shows the address; signing in is done by Claude Code.

## 2.17.1 — 2026-12-25

### Design and usability
- **New skill** in **Skills** is now called **Create skill**, on the button and in the window it opens. It works the same as before.
- When **Discover skills** can't reach skills.sh, the message now asks you to check your internet connection and try again.

## 2.17.0 — 2026-12-24

### New features
- **Open terminal.** Every account card has a terminal button, and **Open terminal** is in its **More actions** menu too. It opens a terminal in your project folder and starts Claude there as that account, while the editor stays on the account it uses. The terminal is named after the account and keeps it when you switch. Claude shows the account's name under its input box (macOS and Linux), unless you already have a status line of your own there.
- **The account on every terminal line.** Tick **Show the account on every terminal line** in **Settings** to see the Git branch and the account on each line of VS Code's terminals, like `billing-api (main) [Work] %`. It works with zsh and bash and is off by default. Your terminal's setup file gets one line, which you see and agree to first. Untick the setting to remove it.
- **The account in every Claude terminal.** Tick **Show the account in every Claude terminal** in **Settings** and Claude shows the account's name under its input box in every terminal, also outside VS Code (macOS and Linux). It is off by default and asks first, because it adds a status line to each account's Claude settings. A status line of your own is kept. Untick the setting to remove it.

### Design and usability
- **New skill** and **Discover skills** are now buttons on the title line of **Skills**, on every tab, followed by refresh and the account. The third card shows how many personal and project skills there are; click a count to see only those.
- **Discover skills** starts with an illustration and six quick searches, such as **UI design** and **Code review**. Click one to search for it. The search box is bigger, and the note about skills.sh moved into its ⓘ.
- **skills.sh** is now ticked by default in **Discover skills**. If you unticked it, it stays unticked.
- With one account, the dashboard shows its name in the same box without the arrow, as there is nothing to pick.

### Fixes
- Usage now keeps up with Claude Code. While you use Claude, the status bar, **Accounts** and **Usage** update about once a minute; before, they could be up to 15 minutes behind, or wait until the window was reloaded.

### Security and privacy
- The terminal line starts no program and sends nothing: it reads the branch from the project's `.git` folder. Names of branches, folders and accounts are only shown, never run.
- With **skills.sh** ticked, clicking **Search** in **Discover skills** sends your search words to skills.sh and reads public data from GitHub. Nothing is sent before you search, and no account details are sent.

## 2.16.0 — 2026-12-24

### New features
- **Discover skills.** A new tab in Skills to find and install skills. Type what the skill should do and click **Search**. **Show results from** picks where to look: **Claude Code plugins**, **skills.sh** or both. The list shows what each one does, who made it, its installs and its GitHub stars, and a tag when its maker or the plugin list gives one. Skills that can't be installed are left out. If one of the two can't be reached, you still get the other's results.
- **Read it before you install it.** Pick a skill to see its description, stars, when it was last updated, and its size. **Read SKILL.md** opens the file in its own box, formatted, with hidden comments and the real address of each link in view. **Look at this first** names files Claude can run and other things worth checking. **Review** has Claude read it in a chat, and **Open on GitHub** shows the source.
- **Install** puts a skill in this **Account**, this **Project** or **Local** (one copy for all your accounts). Plugins go to the account or the project, and Claude Code installs them, the same as /plugin. A skill that is already there is never replaced.
- **Delete a personal skill.** **Delete** in a skill's details asks first, then moves its folder to the Trash, so you can put it back. When several accounts use one copy, choose this account only or all of them. For a skill you uploaded to claude.ai, **Delete** in the claude.ai row opens your skills there in the browser.
- **Upload to claude.ai.** **Upload** in a personal skill's details checks it against what claude.ai takes, packs it into a ZIP in your Downloads folder and opens your skills on claude.ai, where you pick the ZIP. It names files that may hold a password or key first. Nothing is uploaded until you do it there.
- **Sync now.** The Skills list shows when Claude Code last synced the account's claude.ai skills. **Sync now** downloads them right away and tells you what is new or removed. No message is sent and nothing is used from your limits.
- **Turn off or uninstall a plugin.** Pick any of its skills in **All skills**. **Uninstall plugin** first lists everything that goes with it. Plugins that are turned off are named above the list, with **Turn on**.

### Design and usability
- A skill's details have fewer buttons: **Use in chat**, **Review** and **Open SKILL.md** are at the top. **Where it is** shows the skill's folder on this computer and whether it is on claude.ai, each with its own buttons.
- **Use in chat** works for skills of an account that isn't active. When the active account has the same skill, the chat opens at once. Otherwise it asks whether to copy the skill there or switch accounts.
- The dashboard's menu stays in place while a long page scrolls, and scrolls by itself only when it doesn't fit.
- In Skills, the list and the details each have their own scroll bar, and the column titles stay in view. In a narrow window the whole page scrolls.
- The search boxes in Skills have a search icon, and the X that clears them matches the text colour.
- Questions in a skill's details stand out in a highlighted box with an icon.
- **Refresh** in the dashboard now spins while it reads and then says **Updated just now**.
- A skill you uploaded to claude.ai says so in its details, instead of calling it a plugin skill.

### Security and privacy
- Account Hub now uses the internet itself, only in **Discover skills** and only after you tick **skills.sh** (off by default). It sends your search words to skills.sh, and asks GitHub for stars, dates, descriptions, the makers' profile pictures and the files of a skill you open. No account details are sent.
- Each file is checked against GitHub's own list before it is saved, so what you install is what you were shown.

## 2.15.0 — 2026-12-23

### New features
- **Review a skill.** **Review** in a skill's details opens a Claude chat with the request filled in. Claude lists what to improve under **Problems** (the lines, what is wrong and the text it suggests), **Missing** and **Can be removed**, then asks what to do: **Apply all**, **Let me pick** (one question for each finding) or **Change nothing**. No file changes before you answer, and a skill with nothing to fix gets just that answer. It works for your personal and project skills. Plugin skills and skills you uploaded to claude.ai get a report only. Nothing is sent until you send it.

### Design and usability
- **New skill** now also asks Claude to keep the skill short, has a line for how you will **Check** the result, and has Claude offer to try the skill on one small example when it's written. No tests run unless you say yes.
- In **Share skills**, **Has it**, **Copy here** and **Different copy** line up with the account's name above them.

## 2.14.0 — 2026-12-22

### New features
- **Dashboard.** **Open Dashboard** opens Account Hub in an editor tab, with room for more than the side panel. It starts with **Skills**; the sections marked **Later** in the menu on the left come in later versions. The account picker at the top shows the active account first and remembers the one you pick. Open it from the button at the top of **Accounts** or **Usage**, the **Open Dashboard** row under your accounts, **Settings › Help**, or the Command Palette. There is only ever one dashboard tab, and it comes back after VS Code reloads.
- **Skills list.** The dashboard's **Skills** section lists every skill the picked account can use in the open project: its own personal skills, the project's skills, plugin skills (also from plugins synced from claude.ai), your organization's skills, skills synced from claude.ai and older slash commands. Each row starts with an icon and the name of where the skill comes from (the plugin's own icon when it has one, such as **Figma plugin**, or **claude.ai**), and shows whether it is **On**, **Name only**, **You only** or **Off**; a copy that another skill of the same name replaces shows as **Hidden**. At the top: how many skills there are and how many are **On**, **Name only**, **You only** and **Off** (select one to see only those), and about how many characters of skill descriptions Claude reads each session. Search by name or description, filter by source or state, see skills you uploaded to claude.ai yourself under **Personal**, and pick a skill to see its full description, folder, allowed tools, why it is in its state and its size, with **Open SKILL.md**, **Reveal folder** and **Use in chat**, which opens a Claude chat with the skill's command typed in. Skills are grouped by source, with a number on each header and a group of its own for every plugin: select a header to open or close it, or use **Open all** and **Close all**. A search opens every group with a match. **Sort: Name** shows one plain list. The list updates by itself when skill files change. When the account is signed out, a small text says so, with the date its claude.ai skills were last updated.
- **New skill.** A card at the top of **Skills** shows how many personal skills the account has; select the number to see only those. **New skill** asks where the skill should go, then opens a Claude chat with the request filled in and a line each for **What**, **Where**, **Why**, **Input** and **Output**. Fill in what you know and send it; Claude asks about the rest, then writes the skill there. Choose **Account** (the one picked at the top), **Project** (the open project, for everyone who opens it) or **Local** (one copy on this computer, linked into all your accounts). Claude works with Anthropic's **skill-creator** skill when the account has it. Nothing is sent until you send it.
- **Turn skills on or off.** Set any skill to **On**, **Name only**, **You only** or **Off** from its row in the **Skills** list, or from **State** in its details, and choose **This account** (every project you open with that account) or **This project** (just this project, on this computer). Tick several skills to set them all at once. The dashboard saves the setting where Claude Code reads it, keeps your other settings as they are, and tells you if another setting still decides the skill's state. Claude Code sessions you start afterwards use it. Plugin skills, your organization's skills and claude.ai skills show why they can't be changed here.
- **Skill checks.** A **Checks** tab in **Skills** shows which copy Claude Code uses when two skills share a name, skill files Claude Code can't read or load (a header that doesn't parse, no description, a description over 1,536 characters, a SKILL.md over 500 lines, a name Claude Code refuses or keeps for itself), and personal and project skills that run shell commands, skip permission prompts or add hooks. **Skill list size** now shows how much of the room Claude gives the skill list is used, with a bar that turns warm as it fills; **Checks** shows the model the account starts with and its context size, such as **Opus 5.5 · 1M tokens**, as Claude Code reports them, how much of the room each of the biggest entries takes, a bar split into **Yours**, **Company**, **Plugins** and **claude.ai** so you can see how much of the room goes to skills you can change, and under **Other models** how full the list would be with the account's other models. When Claude Code doesn't say the size, you pick 200k, 400k or 1M tokens yourself. It follows `skillListingBudgetFraction`, `skillListingMaxDescChars` and `SLASH_COMMAND_TOOL_CHAR_BUDGET` from your settings. Rows and the details panel show the same warnings. The checks only read your files; they change nothing.
- **Skill runs.** The **Runs** column in the **Skills** list shows how many times each skill ran in the last 30 days and when it last ran, read from the Claude Code sessions saved on this computer. Point at the number to see how many runs you started and how many Claude started, and whether they ran in VS Code, the desktop app or the terminal; the details show the date and time of the last run. Only runs of the skill itself count: using a tool or app without its skill doesn't, and chats on claude.ai or your phone aren't included. Sort by **Most used** or **Last used** to put the skills that didn't run at the end, so you can decide which ones to set to **Name only** or **Off**. Nothing from your sessions leaves your computer.
- **Skills across accounts.** Each account has its own personal skills folder, so a skill added under one account is missing in the others. The **Share skills** tab in **Skills** shows every personal skill, made on this computer or uploaded to claude.ai, against every account: **Has it**, **On claude.ai**, **Copy here** or **Different copy**. The picked account's skills come first. **Copy here** copies the skill's folder into that account's skills folder. **Copy all missing to…** copies everything one account is missing, after showing the list. A **Different copy** is replaced only after you confirm, and only if it hasn't changed since the list was read; the old copy is moved to `skills/.account-hub/replaced` in that account's folder, so nothing is deleted. A skill on claude.ai is never changed, and its copies don't follow later changes there. Project, plugin, company and Anthropic's own skills are not copied.

## 2.13.1 — 2026-12-19

### Design and usability
- **New name: Account Hub for Claude Code.** In the stores it is listed as Account Hub for Claude Code: Account Switcher & Usage Limits. Your accounts, settings, pins and usage history stay as they are.

### Fixes
- An account whose sign-in has run out now shows **Sign in again** again. Claude Code keeps reporting such an account as signed in, so the card now goes by the sign-in's end date, once Claude Code confirms that date has passed. It stays until you sign in again or Claude renews the sign-in.
- **Sign in again** shows as soon as VS Code opens, instead of after a while. The extension remembers each account's sign-in end date and checks again right when it passes.

## 2.13.0 — 2026-12-17

### New features
- **Smart alerts**, a new group in **Settings**:
  - **Notify me when a session resets** (on by default): after an account's 5-hour session or weekly limit runs out, a notification tells you as soon as it resets, with **Switch to** that account when it isn't the active one. It works for every account, not only the active one.
  - **Warn me when tokens burn faster than my usual pace** (off by default): a notification when an account uses at least 10% of its week within about an hour, around 3 times its usual rate or more, and when it would run out at that pace. At most once a day per account, with **Open Usage**.

## 2.12.0 — 2026-12-17

### New features
- **Signed in with.** Each account's **More details** now says how Claude signs in for that account: Claude subscription, API key, Amazon Bedrock, Google Vertex AI or Microsoft Foundry. When an API key is set next to a subscription, an ⓘ after the value says so (for example "ANTHROPIC_API_KEY is also set"). The line shows only what Claude Code reports for certain, and stays hidden otherwise.

### Design and usability
- In **Settings › Usage alerts**, the **50%**, **80%** and **100%** choices are greyed out while both **5-hour limit** and **Weekly limit** are unticked, since no usage alert can show then. Your picks are kept for when you tick a limit again.
- At least one of **50%**, **80%** and **100%** stays ticked: the last one can't be unticked. To stop usage alerts, untick **5-hour limit** and **Weekly limit**.
- Usage percentages are now rounded down, as in the Claude Code panel, so both show the same number (65.8% shows as 65%). A limit shows as 100% only once it is fully used.

### Fixes
- An account no longer shows **Sign in again** while its sign-in still works. The card used to say the sign-in had expired as soon as Claude's sign-in renewal time passed, even though Claude renews it the next time it's used. It now shows only when Claude Code reports the account as signed out.

### Under the hood
- The extension's own `claude` runs (sign-in, usage refresh, sign-in checks) now get the variables from your User `claudeCode.environmentVariables` setting, as the Claude Code panel does. A project's value is never used.

## 2.11.0 — 2026-12-17

### Design and usability
- Click anywhere on an account card to open or close **More details**. The pill, the pin, the pencil and **More actions** work as before, and a click never switches accounts.
- Every confirmation and error now shows in one place at the top of the Accounts view, newest first, led by the account's name: **Work:** Sign-in timed out. Before, they could appear at the top, inside a card, under a card or under the list. Confirmations still fade after a few seconds; errors stay until you dismiss them.
- Renaming a pinned account now uses the full width of the card for the name.

## 2.10.1 — 2026-12-16

### Fixes
- **Models** in the Usage view now shows the use of the account the Claude desktop app is signed in as. The desktop app keeps its sessions in the default Claude folder whichever account it uses, so they were counted for the default folder's account instead.

## 2.10.0 — 2026-12-16

### New features
- **Weekly pace.** The weekly limit now shows whether you are using it faster or slower than the week is passing: **Under pace**, **On pace** or **Ahead of pace** (you would run out before it resets). A tick on the bar marks how much of the week has gone. It shows in the status bar card and in **More details**, from a day into the week.

### Design and usability
- Usage bars and the avatar ring change colour as a limit fills: warm from 75%, peach from 90% and pale red at 100%. The status bar text follows the same steps.
- The status bar card is smaller and follows the account card: a big % above each limit's bar, with the limit name and reset time below it, and the same names and reset times as **More details**.
- The status bar card's link to switch accounts is now **Switch**.

## 2.9.3 — 2026-12-15

### Design and usability
- The status bar now says which limit its % belongs to: `Work · 5h 42%` for the 5-hour limit, `Work · week 87%` for the weekly one. It still shows whichever limit is closest to full.
- When a limit is reached, the status bar says which one and the day it resets: `5h limit · resets in 25 min` (a countdown in the last 2 hours), `week limit · resets Sun 5:30 pm`, `resets tomorrow 9:05 am`, or the date when it is a week or more away. Before, it showed only the time, which read as today.
- Every account's avatar now looks the same. The active card is marked by its **Active** pill and border, so its avatar no longer changes colour when you switch. The same goes for the status bar card.
- Pointing anywhere on an account card now shows its 5-hour % in the avatar ring, not only pointing at the avatar.
- The account list in **Switch Account** no longer shows avatars, which were too small to read.
- The status bar card shows the plan at the right end of the name row, as its icon and name without an outline, so it no longer runs into the account name.

## 2.9.2 — 2026-12-14

### Design and usability
- Before the weekly forecast starts, Usage now says when it will: "The forecast starts today at 5:30 pm." Empty days in the chart say the same when you point at them.
- When a full past week is saved, the forecast shows from the start of the week, going by last week (or by your usual week once two or more are saved). After the first 24 hours it follows this week's pace.

## 2.9.1 — 2026-12-14

### Under the hood
- The extension's page on the Marketplace and Open VSX loads faster: its pictures are about 0.3 MB in total instead of 7.7 MB. The extension itself is unchanged.

## 2.9.0 — 2026-12-12

### New features
- **Remove anyway.** You can now remove the account Claude is using, or the one this project is pinned to. **Remove…** says what else happens: the account is unpinned, and Claude switches to another signed-in account.
- **Sign out anyway.** **Sign out** now asks inside the card, like **Remove…**, instead of in a dialog. For the account Claude is using, or the pinned one, **Sign out anyway** unpins it and switches Claude to another signed-in account.

### Design and usability
- A card that is not signed in now looks like one whose sign-in expired: the same overlay, with **Sign in**. Signing in opens the code box over the card, and the card then says "… is signed in."
- Adding an email that is already added no longer opens a dialog and adds no card. A notification says so, and the message "This account is already added as … Please try again with another account." stays under the list (or under the card you signed in from) until you dismiss it.
- A wrong sign-in code now shows a short message: "That code didn't work. It may have expired."
- **Add account** stays available while another sign-in is open.

### Fixes
- A card no longer switches to another person's email when another Claude app signs in with a different account in the same folder. The Claude desktop app and `claude` in a plain terminal use the default `~/.claude` folder and write their own account's details there; the card now keeps the details its account signed in with, its usage keeps showing, and the false "Same email as …" warning no longer appears. Signing in through the card, or signing out, updates them.

## 2.8.0 — 2026-12-12

### Design and usability
- **New name: Account Hub for Claude.** The extension was called Account Switcher for Claude. Your accounts, settings, pins and usage history stay as they are, and the extension updates in place.
- The sidebar, settings and commands use the new name (for example **Account Hub: Switch Account**).
- The extension is now listed in the **AI** category of the stores.
- In the account picker each account has a one-letter avatar and its plan in brackets, for example "(Pro)".
- Once an account's weekly limit is used up, the account picker says "Weekly limit reached" and when it resets, instead of its 5-hour %.
- The account menu (**⋯** on a card) and the account picker in **Usage** are more compact, with smaller text and less padding.
- The **What's new** badge in **Settings** is easier to read, with its text centred in the badge.
- When a sign-in code is rejected, the message now sits right under the code box.
- The sign-in code box uses the sidebar's own font at 12 px, so the code is easier to read, and empty boxes show a lighter placeholder.

### Fixes
- With **Usage** and **Settings** both open, pointing at an ⓘ no longer shows a chart tooltip from the other section at the same time. Only one tooltip shows in the sidebar, and it closes as soon as the pointer leaves its section.
- Once the weekly limit is used up, **Usage › Day** no longer shows "usually" bars for the rest of the day, as **Week** already does.
- At the weekly limit, the **Day** card leads with "100% of the weekly limit used", when you reached it and when it resets, instead of today's 0%. Today's amount moves to a **Used today** row.

## 2.7.0 — 2026-12-11

### New features
- **5-hour sessions.** In the **Week** view each day's bar is split into the 5-hour sessions that used it. The stronger a block's colour, the more of its 5-hour limit that session used. Point at a block to see the session's time, how high its 5-hour limit went and how much of the weekly limit it used, for example "Wed 8:20 am – 1:20 pm · 5-hour 93% · +15% of the week". The card below shows how many sessions you had this week and how much of the week a full 5-hour session uses.
- The **Day** view lists that day's sessions under the chart: the time, a bar for the 5-hour %, and its share of the week. The running session says "now" and when it resets. A session that runs past midnight appears on both days, each with its own part, and counts once.
- Use that can't be matched to a session, such as the use before the extension was installed or during a long gap without readings, shows as a striped block and a "No session" row.

## 2.6.1 — 2026-12-11

### Design and usability
- Every time is now shown with am/pm ("Resets Sun 13 Dec · 5:29 pm"), in the account cards, the Usage view, the status bar and its hover card, whatever your system's clock setting.

### Fixes
- When the weekly limit shows 100%, **Usage** now says when you reached it ("You reached the weekly limit today at 4:55 pm. It resets …") instead of predicting when you'll hit 100%.
- After the weekly limit is reached, the days until the reset show no predicted bars; pointing at one says the limit is reached and when it resets. The **Day** view stops showing "usually" bars for the rest of the day.
- The forecast no longer goes past 100%: the day you're expected to reach the limit gets only what's left, and the days after it are marked as likely at the limit.

## 2.6.0 — 2026-12-07

### New features
- **Usage history.** The **Usage** section is now a chart of how an account uses its limits. **Week** shows one bar per calendar day of your weekly limit window, from the day it started to the day it resets (the first and last days only count from or until the reset time): past days, today so far, and dashed bars for the days ahead at your current pace. Below the chart a card shows the % of the weekly limit used, when you'll reach 100% at this pace (or where the week will end), your average per day, your most used day and how this week compares with last week at the same point. Use ‹ › to look at earlier weeks. Point at a bar to see that day's % and the same day last week.
- **Day** shows today hour by hour, with the 5-hour session windows shaded, the current 5-hour session and its reset time, and your most used hour. Use ‹ › to look at earlier days.
- **Models** shows each day split by the models Claude Code used on this computer (the top three by name, the rest as Others) and each model's share of the week's tokens.
- With two or more signed-in accounts, a picker at the top of the Usage section shows the history of any of them, not only the active one, in the same order as the Accounts view. **Refresh** in the Usage section fetches fresh numbers for the account shown there.

### Design and usability
- In a card's **More details**, the plan reads like the other values: its icon and name, without an outline.
- The extra weekly limits some plans have (for example a separate Opus limit) and extra usage in dollars now show as lines in the Week card.

### Security and privacy
- The history is built from the usage numbers Claude Code already saves on your computer. The extension keeps a small reading of each signed-in account's weekly and 5-hour % in `~/.claude-multi-account-history.json` (readable only by you) for 10 weeks, and removes an account's readings when you remove the account. History starts when you install this version.
- **Models** reads the model name, token counts and time of each reply from Claude Code's session files in the account's folder, only while the Models view is open. It never reads or keeps what you or Claude wrote, and nothing is sent anywhere.

## 2.5.0 — 2026-12-06

### New features
- **Help** in the **Settings** view. **How switching works** opens the extension's page in your editor, and **What's new** opens this changelog there; for 10 days after an update a badge says when it was updated, then it shows the date. **Report a problem** opens a new GitHub issue with the extension, editor and system versions already filled in (never your accounts, emails or folders). **Rate the extension** opens the review page of the store you installed from.
- **Buy me a coffee** at the end of the Settings view, next to the version number, for anyone who wants to support the extension.

### Design and usability
- Help links that open your browser end with ↗; links that stay in the editor end with ›.
- **Accounts**, **Usage** and **Settings** start with heights that suit their content, so a section is less likely to open with a scroll bar while there is free room. This applies the first time the sections are laid out; sizes you drag yourself are kept.
- Fewer tooltips. ⓘ icons still open theirs at once. Account names, emails, organizations and the sign-in link show a tooltip only when the text is cut off. The card buttons (**Rename**, **Sign out**, **Remove**), the pin and the sign-in card's open and copy buttons keep theirs, and these now wait a moment before they appear. The status pills, warning lines, **Save**/**Cancel**, dismiss buttons, usage meters and the **Updated** line no longer show one.
- **A new account card.** The avatar sits in a ring that fills as the 5-hour session is used; point at the avatar to see the exact %. The card shows the name and email; the plan badge and organization moved into **More details**, a fold at the bottom of each card that also shows the 5-hour session and weekly limit with a bar, the % used and when each resets. **Active** and **Inactive** are slimmer, without the dot, and only as wide as their word. **Rename** and **⋯** appear over the end of the name row when you point at a card, so they no longer take room from the name. **Sign out** and **Remove…** are in the **⋯** menu, and any signed-in account can be signed out from there. The name uses the full width of the card; the status pill sits at the end of the email row.
- **Pin an account to a project** with the pin icon on its card. When the project opens with another account, a notification asks whether to switch to the pinned one (**Switch** or **Not now**). It asks each time the project opens or the window reloads, but only when the pinned account is signed in and has limit left, and not on the reload right after you switch away from it. Pinning and unpinning don't change the account in use, and nothing switches without asking. Turn the notification off with **Remind me to use the pinned account** in Settings. The pinned card shows a filled pin at all times; on other cards an outline pin appears when you point at them, once you have at least two signed-in accounts. Click the filled pin to unpin. Pinning is no longer in the Accounts view's **⋯** menu (the **Pin Current Account to This Project** command still works).
- Signing out the active account switches to another signed-in account, so Claude Code keeps working. The sign-out message names the account it switches to.
- **Rename** happens in place: the name turns into a field with save (✓) and cancel (✕) beside it, and nothing else on the card moves. A problem with the name shows in place of the email line.

## 2.4.1 — 2026-12-06

### Design and usability
- Usage alerts now start at 80% and 100%. The 50% level is off by default; turn it on in **Settings** › **Usage alerts** if you want an earlier warning. If you already changed the levels, your choice is kept.
- The **Settings** view starts collapsed under Accounts and Usage. Click its heading to open it; VS Code remembers whether you leave it open.
- The account in the status bar moved to the right side, near the notifications bell. Its hover card works as before.

### Fixes
- Tooltips no longer get cut off at the bottom of a view. Every tooltip (ⓘ icons, card buttons, usage meters, names and links) opens below its item when there is room and above it when there is not, always stays inside the view, and never adds a scroll bar. They all share one look.
- The extra space under the last setting in **Settings** is gone.
- The **Warn 1 day before a sign-in expires** tooltip reads more clearly.

## 2.4.0 — 2026-12-06

### New features
- **Usage alerts.** A notification tells you when the active account has used 50%, 80% or 100% of its 5-hour or weekly limit, for example "Work has used 80% of its weekly limit." Each level shows once per limit until the limit resets. **Switch account** opens the account picker; **Not now** closes it.
- **Sign-in expiry warning.** A day before an account's sign-in runs out, a notification offers **Sign in again**. Once a sign-in has run out, its card shows "sign-in expired" with **Sign in again** and a remove button.
- **Settings view** in the Account Switcher sidebar, under Accounts and Usage. **Switching** holds **Reload window after switching** and **New terminals use the active account**; **Usage alerts** holds **5-hour limit**, **Weekly limit**, the 50%, 80% and 100% levels, and **Warn 1 day before a sign-in expires**. Everything is on by default, and each option explains itself in an ⓘ tooltip.

### Design and usability
- **Reload window after switching** moved from under the account list to the Settings view.
- Signing in again keeps the account's card as it is. A slim line under it says "Waiting for your browser…" with the link and **Cancel**, and a **Paste code** box sits over the card for when the browser shows a code. When it's done, "… is signed in again." appears under the card.

## 2.3.0 — 2026-12-06

### New features
- **Rating card.** After a week of use and a few switches, the Accounts view asks once whether you'd rate the extension. **Rate it** opens the review page of the store you installed from: the Visual Studio Marketplace in VS Code, Open VSX in Cursor, Windsurf, VSCodium and other editors. **Later** asks again in 30 days, and **Don't ask again** stops it for good. It never appears during a sign-in.
- **Rate the Extension** in the Accounts view's ⋯ menu and the Command Palette, for whenever you want it.

## 2.2.0 — 2026-12-03

### New features
- **Welcome screen when no account is signed in.** On a computer where Claude Code was never logged in, the sidebar shows a small illustration, "Add your Claude account" and an **Add account** button. It signs in to the default `~/.claude` folder, so Claude Code works straight away and no extra folder is created.
- The Usage view says "Usage appears here after you sign in." until an account is signed in.

### Design and usability
- A signed-out account among signed-in ones shows a single **Sign in** button instead of the email and sign-in method form.
- The sign-in card's **Cancel** is the same outlined button used everywhere else, at the right end of the card next to the link's expiry time.
- Status bar hover card: smaller avatar, name and email; the plan badge shows its icon and lines up with the name; "Updated …" has the clock icon and less space under it.
- Status bar hover when signed out shows only the next step: **Add account** when nothing is signed in, **Sign in** for a signed-out account.
- **Switch account** in the hover appears only when there is another signed-in account to switch to.

### Fixes
- The Usage view no longer shows a scroll bar when everything fits, and its clock icon matches the text size.
- Percentages in the hover card's rings are centred, and 100% fits inside the ring.

### Under the hood
- Automated tests (`npm test`) and a check that runs them and builds the package on every change.

## 2.1.2

### Design and usability
- New high-contrast logo: two accounts as bright peach and sky circles on a dark ink tile, with a cream dot for the active account. It stands out in the extensions list in light and dark themes. The Marketplace icon and README banner use it.

## 2.1.1

### Fixes
- **Usage keeps itself up to date.** Usage no longer shows yesterday's numbers after a night away. When the saved numbers are more than 10 minutes old, the extension asks Claude Code to fetch fresh ones: at start-up, when the window gets focus, every 5 minutes while focused, and after a switch. The refresh button fetches straight away.
- Windows: when Claude Code is installed with npm, cancelling a sign-in or a timed-out command now stops the `claude` process too (`taskkill /T`), not just its `claude.cmd` launcher.

### Design and usability
- The Usage view says "updating…" while it fetches, and suggests checking your connection if the numbers are more than 2 hours old.

### Security and privacy
- The usage fetch runs `claude -p /usage`, which starts no conversation and uses nothing from your limits. It runs with customizations off (`--safe-mode`: no hooks, plugins, MCP servers or CLAUDE.md), with only your user settings (`--setting-sources user`), in a new empty private folder that is deleted afterwards, and saves no session. Only one runs at a time.
- The fetch is skipped for signed-out accounts, for an account pinned by a workspace you haven't trusted, and for Claude Code versions without these options.

## 2.1.0

### New features
- **Status pill on every account card.** Click **Inactive** to make that account active. It says **Switched** for a moment, then **Active**.
- **Reload window after switching** checkbox under the list, with an info tooltip. Unticked, switching offers a Reload button instead.

### Design and usability
- One accent colour, lilac, across the sidebar, Usage view, status bar and hover. Green marks the active account and confirmations; errors are pale red.
- Hover actions are Rename and Remove, plus Sign out on the active account. The ⋯ menu has Activate this account, Rename, Open config folder and Remove….
- Avatars show two letters in black and white: solid for the active account, outlined for the others.
- Plan badges are outlined and carry their plan icon (Free, Pro, Max, Ultra, Team, Enterprise). Other plans show the name only.
- **Add account** is the one way to add; "More options" is gone.
- The sign-in card drops its status badge; the spinner or alert icon and the step text show where it is.
- Status bar hover: each limit is a centred panel with a larger ring, its name and the reset time. The card has an even 12 px inset, and "Updated …" sits inside it.
- Supporting text (hints, errors, reset times) is 11 px with 16 px lines, and the usage % sign matches the number. The info icon matches the rest of the icon set.

## 2.0.0

### New features
- New name, **Account Switcher for Claude**, with its own logo, activity bar icon, status bar icon and interface icons.
- **Rename in place:** Enter saves, Esc cancels, clicking away saves, and duplicate or empty names are caught while typing.
- **Remove asks inline** instead of in a dialog and says what is kept. Moving the folder to the Trash is a checkbox.
- The quick pick shows avatars, plans, emails and session usage, plus **Add account…** and **Manage accounts…**.

### Design and usability
- Accounts are cards with an avatar, plan badge and email/organization. The active one gets a lilac edge and a check. Actions (switch, rename, open folder, sign out, remove) fade in on hover or focus, fold into one "more" button in a narrow sidebar, and open as a menu on right-click.
- Adding an account shows a sign-in card at the top: numbered steps, the link with open and copy, an optional code box (Continue is enabled once a code is pasted), a status badge and a countdown. A short "Signed in as …" confirmation fades out afterwards.
- Usage: bigger numbers, bars that turn peach from 80%, and reset times like "Resets in 53 min · 17:40".
- Status bar: `Personal · 30%`, peach text from 80%, a warning fill with the reset time when a limit is reached, and "Sign in to Claude" when signed out. The hover is a card with the avatar, plan, both limits as rings, and links to switch, refresh and settings.
- Plan badge colours: Pro mint, Team sky, Enterprise lavender, other plans butter. The Marketplace listing uses a cream banner.

## 1.9.0

### New features
- Hovering or focusing a limit in the Usage section shows how much of it is left, and the dollar amounts when Claude Code reports them (plans that only report a percentage say so).

### Design and usability
- Status bar hover: session and week each get their own box with a donut, name and reset time, in colours that follow the light or dark theme.
- Plans have their own pale badge colours (Pro green, Max peach, Team blue, Enterprise lavender) in the sidebar and the hover.
- Bigger percentages in the Usage section.

## 1.8.0

### Design and usability
- Status bar hover: the plan sits next to the account name, the folder line is gone, and usage is shown as donut charts (session and week, with reset times and when the numbers were saved).
- Email and organization have their icons in the sidebar.

## 1.7.0

### Security and privacy
- A project's settings can no longer choose the `claude` program the extension runs (`claudePath` is a user-only setting), and relative PATH entries are ignored.
- Terminals only get `CLAUDE_CONFIG_DIR` for a folder that belongs to one of your accounts, and a project's pin is ignored in Restricted Mode.
- Removing an account deletes its folder only when it is a Claude folder used by that account alone. Your home folder, `~/.claude`, open projects and folders holding other accounts are never deleted.
- Only Anthropic sign-in links are shown, opened or copied. Over Remote SSH, WSL and containers, the link opens in your local browser.
- The account list is written atomically. If it cannot be read, it is saved aside and you are told, instead of being replaced without warning.
- Names, emails and organizations are shown as plain text in tooltips, and files Claude Code writes are checked before use.

### Fixes
- Paths such as `/Users/name2` next to your home folder, folder names that differ only in case on macOS and Windows, `claude.cmd` in a folder with spaces on Windows, and relative folder paths in "More options".

### Under the hood
- `.claude.json` files are read again only when they change, and Claude Code's version is checked again only when the program changes.
- Requires VS Code 1.94 or later, the same as the Claude Code extension. The packaging tool is pinned and `npm audit` reports no vulnerabilities.

## 1.6.0

### Design and usability
- Switching accounts reloads the window right away, so one click is enough. Set `claudeMultiAccount.reloadAfterSwitch` to `ask` to confirm first.

## 1.5.0

### New features
- **Sign in from the sidebar, no terminal.** The browser opens by itself, and the account shows the sign-in link with **Open again** and **Copy**, plus a box to paste the code if the browser shows one. Errors from Claude Code (for example a code that was not accepted) appear right there.
- **Checks what signing in needs.** If Claude Code is not installed, the sidebar says so with an **Install Claude Code** button, and Add and Sign in are disabled instead of failing. It also warns when Claude Code is too old to sign in this way, and when only the CLI is installed (switching then affects terminals only).
- The `claude` program is found on PATH, in the usual install folders or inside the Claude Code extension, so the extension alone is enough. New setting `claudeMultiAccount.claudePath` to point at it by hand.

## 1.4.0

### New features
- **One-click Add account** goes straight to the browser sign-in. The account is named after the login (display name, or the email's first part) and gets its own folder (`~/.claude-account-2`, …). If the sign-in is not finished, nothing is added. **More options** lets you choose a name, email, sign-in method and folder.

### Design and usability
- The Usage section shows only the active account.
- Accounts show the organization only for Team and Enterprise plans, not the "…'s Organization" of personal plans. Row icons no longer take space from the email and organization.

## 1.3.0

### New features
- Removing an account signs it out and moves its folder to the Trash, so nothing is left behind. **Remove, Keep Folder** only takes it off the list.

### Security and privacy
- The default `~/.claude` folder, and a folder another account uses, are never deleted.

## 1.2.0

### New features
- **Usage section** under Accounts: one collapsible entry per signed-in account with the current session and weekly limits, reset times and extra usage, as Claude Code last saved them. The status bar tooltip shows the active account's usage too.

### Design and usability
- Clear messages: signing in with an email that another account already uses shows a dialog and a message on the account itself. Unfinished sign-ins and sign-outs say so on the account too.

### Fixes
- An account no longer shows "Not signed in" after a successful sign-in (sign-in is confirmed with `claude auth status`).

## 1.1.0

### New features
- **New sidebar:** sign in, sign out, add, rename and remove accounts right in the panel, with icon buttons on each account.
- Sign in from the sidebar for that account's folder, with an optional email and a choice of Claude subscription, Anthropic Console or SSO.
- Each Claude account (email) can be connected only once. A sign-in with an email that another account already uses is signed out again, and existing duplicates are marked in the sidebar and cannot be activated.

### Design and usability
- The status bar shows the extension's own icon.

## 1.0.0

### New features
- First release: status bar switcher, accounts sidebar with email, organization and plan, add/rename/remove accounts, terminal follows the account, per-project pinning, account list shared across VS Code profiles, and automatic detection of existing accounts.
