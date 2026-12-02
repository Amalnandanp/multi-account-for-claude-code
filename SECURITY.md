# Security policy

## Reporting a problem

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Don't open a public issue for them.

Include the extension version, your operating system and the steps to reproduce. You should get a reply within a week.

## Scope

This extension switches the folder Claude Code uses (`CLAUDE_CONFIG_DIR`) and runs Claude Code's own `claude auth` command to sign in and out. It never reads or stores tokens and makes no network calls of its own. Problems in Claude Code itself should go to Anthropic.
