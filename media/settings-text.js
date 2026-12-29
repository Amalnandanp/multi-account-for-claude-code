// The ⓘ texts and alert levels of the dashboard's Extension settings page.
window.SettingsText = {
  LEVELS: [50, 80, 100],
  TIPS: {
    reload: 'Claude Code reads the account when it starts, so the window reloads to use the new one. Unsaved files are kept.',
    terminal: 'The claude command in new terminals runs as the active account. Open terminals keep theirs.',
    claudeName: 'Claude shows the account under its input box, like [Work], in every terminal, also outside VS Code. On by default. A card\'s Open terminal always shows it, even when this is off. Adds a status line to each account\'s Claude settings, which hides a few of Claude\'s hints. Your own status line is kept. Untick to remove it.',
    noClaudeName: 'Not available on Windows yet.',
    pinReminder: "When a project opens with an account other than its pinned one, a notification offers to switch. It shows only while the pinned account has limit left.",
    levels: 'Both limits use the same levels.',
    noLimit: 'Tick 5-hour limit or weekly limit to choose when alerts show.',
    lastLevel: 'At least one level is needed. To stop usage alerts, untick both limits.',
    signIn: "A day before an account's sign-in runs out, you get a notification. From there, you can sign in again.",
    sessionReset: "When an account's 5-hour session or weekly limit runs out, you get a notification as soon as it resets, so you know you can work again.",
    fastUse: 'You get a notification when an account is using its weekly limit much faster than it usually does, so you can slow down before it runs out.',
    tryIt: 'Shows an example notification',
  },
  /** What the levels need to know: no limit ticked (all greyed out), and the last ticked level, which stays on. */
  levels(alerts) {
    const off = !alerts.fiveHour && !alerts.weekly;
    const ticked = this.LEVELS.filter((l) => alerts.levels.includes(l));
    return { off, on: (l) => ticked.includes(l), locked: (l) => !off && ticked.length === 1 && ticked[0] === l };
  },
};
