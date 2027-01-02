// Dashboard: Account Hub in one editor tab, for things the side panel has no room for. A left menu of sections
// and an account picker in the header.
//
// Sections that show data register a loader with registerSection(id, { load }). load(account, { force }) gets the
// picked account ({ id, label, configDir, folder }) and returns the section's data (anything JSON can carry); the
// panel posts it to the webview as { type: 'section', id, accountId, data }. Each section's view lives in
// window.DashboardSections[id] in the webview (see media/dashboard.js).
const vscode = require('vscode');
const crypto = require('crypto');

const VIEW_TYPE = 'claudeMultiAccount.dashboard';
const PICK_KEY = 'dashboard.accountId';

/** The left menu, top to bottom. A section is added here once it is built. */
const SECTIONS = [
  { id: 'usage', label: 'Usage', icon: 'usage' },
  { id: 'skills', label: 'Skills', icon: 'sparkle' },
  { id: 'connectors', label: 'Connectors', icon: 'plug' },
  { id: 'plugins', label: 'Plugins', icon: 'package' },
  { id: 'rules', label: 'Rules & instructions', icon: 'book' },
  { id: 'claude', label: 'Claude settings', icon: 'toggles' },
  // At the bottom of the menu, for the extension itself: no account picker, and they show without an account too.
  { id: 'extension', label: 'Extension settings', icon: 'settings', foot: true },
];
const isLive = (id) => SECTIONS.some((s) => s.id === id);
const forAll = (id) => SECTIONS.some((s) => s.id === id && s.foot);
/** What the links under the menu may open. */
const HELP = ['readme', 'changelog', 'issue', 'rate', 'github', 'coffee'];
const DEFAULT_SECTION = 'skills';

/**
 * The page until its scripts run: the menu and the title as grey shapes (media/skeleton.js draws the rest). Only empty boxes:
 * before the styles are in they show nothing, where a picture would fill the whole tab.
 */
const FIRST = `<div class="dash dash-load" aria-busy="true" aria-label="Loading"><div class="dash-nav ld">${'<i></i>'.repeat(7)}</div><div class="dash-main"><div class="dash-head ld"><i class="ld-title"></i></div></div></div>`;

/** Two letters: the first letters of the first two words, or the first two letters of a single word (as in the sidebar). */
function initials(label) {
  const words = String(label || '')
    .trim()
    .split(/\s+/)
    .map((w) => w.match(/[\p{L}\p{N}]/gu) || [])
    .filter((w) => w.length);
  if (!words.length) return '?';
  const pair = words.length > 1 ? [words[0][0], words[1][0]] : words[0].slice(0, 2);
  return pair.join('').toUpperCase();
}

class Dashboard {
  /**
   * Section providers: { load(account, { force }), onMessage?(message, account, dashboard), onClose?() } (onClose runs
   * when the tab is closed).
   * @param {object} o
   * @param {vscode.Uri} o.extensionUri
   * @param {vscode.Memento} o.memento  globalState: the picked account is remembered across windows and restarts.
   * @param {() => Array<{id: string, label: string, configDir: string, folder: string, active: boolean}>} o.accounts
   *        The account list in sidebar order, with the active one marked.
   * @param {() => { colours: string, mode: string }} [o.look]  The look settings (src/look.js).
   * @param {() => { version: string, updated: object | null }} [o.help]  What the menu's Help shows.
   * @param {(what: string) => any} [o.openHelp]
   * @param {(m: object) => any} [o.onAccent]  The theme's colours, read by the page (media/look.js).
   */
  constructor({ extensionUri, memento, accounts, look, help, openHelp, onAccent }) {
    this.extensionUri = extensionUri;
    this.memento = memento;
    this.accounts = accounts;
    this.look = look || (() => ({ colours: 'editor', mode: 'editor' }));
    this.help = help || (() => null);
    this.openHelp = openHelp || (() => {});
    this.onAccent = onAccent || (() => {});
    this.panel = undefined;
    this.section = DEFAULT_SECTION;
    /** id -> { load }. */
    this.sections = new Map();
    /** Section scripts loaded after media/dashboard.js (each sets window.DashboardSections[id]). */
    this.scripts = [];
    /** Bumped on every load, so an older answer that arrives late is dropped. */
    this.loadSeq = 0;
    /** The account (id and folder) whose data was last loaded. */
    this.shownKey = '';
  }

  /** The hook for a section's data (script: one file in media/ or a list of them): returns a disposable that removes it. */
  registerSection(id, provider, script) {
    this.sections.set(id, provider);
    for (const sc of [].concat(script || [])) if (!this.scripts.includes(sc)) this.scripts.push(sc);
    if (this.panel) this.load(id);
    return { dispose: () => this.sections.get(id) === provider && this.sections.delete(id) };
  }

  /** The account shown: the one picked before if it is still in the list, else the active one, else the first. */
  picked(list = this.accounts()) {
    const id = this.memento && this.memento.get(PICK_KEY);
    return list.find((a) => a.id === id) || list.find((a) => a.active) || list[0] || null;
  }

  /** Opens the dashboard, or brings the open one to the front (there is only ever one), for `accountId` when given. */
  open(section, accountId) {
    if (isLive(section)) this.section = section;
    if (this.memento && accountId && this.accounts().some((a) => a.id === accountId)) this.memento.update(PICK_KEY, accountId);
    if (this.panel) {
      this.panel.reveal(this.panel.viewColumn);
      if (section) {
        this.post();
        this.load();
      }
      return this.panel;
    }
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Account Hub', vscode.ViewColumn.Active, this.options());
    this.attach(panel);
    return panel;
  }

  /** After a reload VS Code hands back the tab it saved; the webview's saved state says which section was open. */
  restore(panel, saved) {
    if (saved && isLive(saved.section)) this.section = saved.section;
    if (this.panel && this.panel !== panel) {
      panel.dispose();
      return;
    }
    panel.webview.options = this.options();
    this.attach(panel);
  }

  /** Closes the tab: nobody is signed in any more. */
  close() {
    if (this.panel) this.panel.dispose();
  }

  options() {
    return {
      enableScripts: true,
      retainContextWhenHidden: false,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media'), vscode.Uri.joinPath(this.extensionUri, 'images')],
    };
  }

  attach(panel) {
    this.panel = panel;
    const img = (name) => vscode.Uri.joinPath(this.extensionUri, 'images', name);
    panel.iconPath = { light: img('tab-light.svg'), dark: img('tab-dark.svg') };
    panel.webview.html = this.html(panel.webview);
    const subs = [
      panel.webview.onDidReceiveMessage((m) => this.onMessage(m)),
      panel.onDidChangeViewState(() => panel.visible && this.post()),
    ];
    panel.onDidDispose(() => {
      subs.forEach((s) => s && s.dispose && s.dispose());
      if (this.panel === panel) this.panel = undefined;
      // Sections stop their watchers until the tab opens again.
      for (const provider of this.sections.values()) if (typeof provider.onClose === 'function') provider.onClose();
    });
  }

  state() {
    const list = this.accounts();
    const acc = this.picked(list);
    return {
      type: 'state',
      section: this.section,
      sections: SECTIONS.map(({ id, label, icon, foot }) => ({ id, label, icon, foot: !!foot })),
      accounts: list.map((a) => ({ id: a.id, label: a.label, initials: initials(a.label), active: !!a.active })),
      accountId: acc ? acc.id : '',
      hasData: this.sections.has(this.section),
      look: this.look(),
      help: this.help(),
    };
  }

  /** Sends the frame (menu, header, picker) to the webview. Called on start-up, on every refresh and when the tab shows again. */
  post(message = this.state()) {
    if (!this.panel) return;
    this.panel.webview.postMessage(message);
  }

  /** Loads the open section's data for the picked account, if a section registered a loader. */
  async load(id = this.section, force = false) {
    const provider = this.sections.get(id);
    if (!this.panel || !provider || id !== this.section) return;
    const acc = this.picked();
    if (!acc && !forAll(id)) return;
    const accountId = acc ? acc.id : '';
    this.shownKey = acc ? `${acc.id}\n${acc.folder}` : '';
    const seq = ++this.loadSeq;
    this.post({ type: 'section', id, accountId, loading: true });
    let data = null;
    let error = '';
    try {
      data = await provider.load(acc, { force });
    } catch (e) {
      error = (e && e.message) || 'Could not read this section.';
    }
    if (seq !== this.loadSeq) return;
    this.post({ type: 'section', id, accountId, data, error, loading: false });
  }

  /**
   * The extension calls this after anything changes (accounts, switch, focus): redraws the frame, and reloads the
   * section's data only when the account shown or its folder changed (sections keep their own caches and watchers).
   */
  refresh() {
    if (!this.panel) return;
    this.post();
    const acc = this.picked();
    const key = acc ? `${acc.id}\n${acc.folder}` : '';
    if (key !== this.shownKey) this.load();
  }

  async onMessage(m) {
    if (!m || typeof m.type !== 'string') return;
    switch (m.type) {
      case 'ready':
        this.post();
        return this.load();
      case 'nav': {
        if (!isLive(m.id)) return;
        this.section = m.id;
        this.post();
        return this.load();
      }
      case 'pick': {
        if (typeof m.id !== 'string' || !this.accounts().some((a) => a.id === m.id)) return;
        if (this.memento) await this.memento.update(PICK_KEY, m.id);
        this.post();
        return this.load();
      }
      case 'help':
        return HELP.includes(m.what) ? this.openHelp(m.what) : undefined;
      case 'accent':
        return this.onAccent(m);
      case 'refresh': {
        this.post();
        // A section with its own refresh() does more than read again (Skills also syncs claude.ai skills).
        const own = this.sections.get(this.section);
        const acc = this.picked();
        return own && typeof own.refresh === 'function' && acc ? own.refresh(acc, this) : this.load(this.section, true);
      }
    }
    // Anything else belongs to the open section.
    const provider = this.sections.get(this.section);
    if (provider && typeof provider.onMessage === 'function') {
      const acc = this.picked();
      if (acc || forAll(this.section)) return provider.onMessage(m, acc, this);
    }
  }

  html(webview) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    const uri = (p) => webview.asWebviewUri(vscode.Uri.joinPath(media, p));
    const script = (p) => `<script nonce="${nonce}" src="${uri(p)}"></script>`;
    const { colours, mode } = this.look();
    return `<!DOCTYPE html>
<html lang="en" data-colours="${colours}" data-mode="${mode}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data: https://avatars.githubusercontent.com; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('sidebar.css')}">
<link rel="stylesheet" href="${uri('dashboard.css')}">
<link rel="stylesheet" href="${uri('usage-board.css')}">
<title>Account Hub</title>
</head>
<body class="dashboard">
<div id="app">${FIRST}</div>
${script('look.js')}
${script('icons.js')}
${script('tooltips.js')}
${script('dropdown.js')}
${script('popup.js')}
${script('skeleton.js')}
${script('dashboard.js')}
${this.scripts.map(script).join('\n')}
</body>
</html>`;
  }
}

/** Restores the dashboard tab after a reload, or closes it when nobody is signed in (`ready()` resolves false). */
const serializer = (dashboard, ready = async () => true) => ({
  async deserializeWebviewPanel(panel, saved) {
    if (!(await ready())) return panel.dispose();
    dashboard.restore(panel, saved);
  },
});

module.exports = { Dashboard, serializer, SECTIONS, VIEW_TYPE, PICK_KEY, initials };
