# Security policy

## Reporting a problem

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Don't open a public issue for them.

Include the extension version, your operating system and the steps to reproduce. You should get a reply within a week.

## Scope

This extension switches the folder Claude Code uses (`CLAUDE_CONFIG_DIR`). It runs Claude Code's own `claude auth` command to sign in and out, and `claude -p /usage` to refresh usage numbers, about once a minute while Claude is used. That refresh starts no conversation, and it runs with customizations and project settings off, in an empty private folder. The extension never reads or stores tokens and makes no network calls of its own, except the ones listed here. One is when the person clicks **Search** in Discover skills with **skills.sh** ticked as a source (ticked by default). Then it sends the search words to skills.sh and reads public data and profile pictures from GitHub, without a sign-in. **Search** and the quick searches (except **From claude.ai**) in Discover connectors send the search words to the MCP Registry (`registry.modelcontextprotocol.io`), also without a sign-in. Opening a plugin's details in Discover plugins reads its public file list from GitHub, unless **skills.sh** is unticked; the search itself uses Claude Code's own list. At most once a day, while the Accounts view or Claude settings is open, it reads one small public file (`src/model-guide.json`) from this repository, without a sign-in and without sending anything about the person; what it reads is checked field by field and can only name models, setups and short tips that link to the Claude docs. Installing, updating, turning off and uninstalling plugins are done by Claude Code. The Connectors section runs `claude mcp list` in an empty private folder, which starts no local program; Claude Code itself contacts the account's web connectors, and adds, removes and signs in to them. Problems in Claude Code itself should go to Anthropic.

## Supported versions

Only the latest release gets security fixes.
