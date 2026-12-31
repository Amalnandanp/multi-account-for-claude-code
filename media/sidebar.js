// Accounts sidebar. Renders the state sent by src/extension.js and sends user actions back.
// Layout follows the Account Hub design: account cards, a sign-in card while adding,
// inline rename and remove, and a menu on right-click (or "more" in a narrow sidebar).
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  if (window.Look) window.Look.report((m) => vscode.postMessage(m));
  // Only one tooltip in the whole sidebar: the extension tells the other views to close theirs.
  window.addEventListener('tip-shown', () => vscode.postMessage({ type: 'tipShown' }));
  const app = document.getElementById('app');
  const ICONS = window.ICONS || {};

  let state = { accounts: [], pinned: false };
  const ui = Object.assign({ renaming: '', confirming: '', addOpen: false, folderEdited: false, errors: {}, more: [] }, vscode.getState() || {});
  // The detailed add form has no entry point any more; never restore it from a saved view state.
  ui.addOpen = false;
  ui.errors = {};
  ui.confirming = '';
  ui.menu = null;

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, cls = '') =>
    `<span class="i ${cls}" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none">${ICONS[name] || ''}</svg></span>`;
  // Only icon buttons whose meaning isn't obvious get a tooltip (tip = true); every button keeps its aria-label.
  const iconBtn = (action, id, name, label, cls = '', extra = '', tip = false) =>
    `<button type="button" class="icon-btn ${cls}" data-action="${action}" data-id="${esc(id)}"${tip ? ` data-tip="${esc(label)}"` : ''} aria-label="${esc(label)}" ${extra}>${icon(name)}</button>`;
  const err = (form, field) => {
    const e = ui.errors[form];
    return e && e.field === field ? esc(e.message) : '';
  };
  const invalid = (form, field) => (err(form, field) ? 'aria-invalid="true"' : '');
  const slug = (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const EMAIL_RE = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
  const emailOwner = (email, exceptId) => {
    const k = email.trim().toLowerCase();
    return state.accounts.find((a) => a.id !== exceptId && a.signedIn && a.email.toLowerCase() === k);
  };
  const byId = (id) => state.accounts.find((a) => a.id === id);
  const methodSelect = (id) => `
    <select id="${id}">
      <option value="claudeai">Claude subscription (Pro, Max, Team, Enterprise)</option>
      <option value="console">Anthropic Console (API billing)</option>
      <option value="sso">Single sign-on (SSO)</option>
    </select>`;

  /** Two letters: the first letters of the first two words, or the first two letters of a single word. */
  const initials = (label) => {
    const words = String(label).trim().split(/\s+/).map((w) => w.match(/[\p{L}\p{N}]/gu) || []).filter((w) => w.length);
    if (!words.length) return '?';
    const pair = words.length > 1 ? [words[0][0], words[1][0]] : words[0].slice(0, 2);
    return pair.join('').toUpperCase();
  };
  /** Monochrome avatars, the same on every card; the active card is marked by its Active pill and border. */
  const avatar = (a, cls = '') => `<span class="avatar ${cls}" aria-hidden="true">${esc(initials(a.label))}</span>`;
  const PLAN_ICONS = { free: 'plan-free', pro: 'plan-pro', max: 'plan-max', ultra: 'plan-ultra', team: 'plan-team', enterprise: 'plan-enterprise' };
  const planBadge = (plan) => {
    if (!plan) return '';
    const name = PLAN_ICONS[plan.toLowerCase()];
    const glyph = name && ICONS[name] ? icon(name, 'sm') : '';
    return `<span class="badge ${glyph ? '' : 'plain'}">${glyph}${esc(plan)}</span>`;
  };

  /** Times are am/pm ("5:29 pm"), whatever the system's clock setting. */
  const clock = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  };

  /** "in 1 hr 40 min", "today 5:40 pm", "Mon 8 Dec · 9:00 am". */
  function resetText(iso) {
    const t = new Date(iso).getTime();
    if (!iso || isNaN(t)) return '';
    const d = t - Date.now();
    const time = clock(t);
    if (d < 5 * 3600000) {
      const mins = Math.max(1, Math.ceil(d / 60000));
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return `Resets in ${[h && `${h} hr`, m && `${m} min`].filter(Boolean).join(' ')}`;
    }
    if (new Date(t).toDateString() === new Date().toDateString()) return `Resets today · ${time}`;
    return `Resets ${new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`;
  }

  /** The avatar inside a ring that fills clockwise with the 5-hour use (the weekly use on a plan without a 5-hour limit); pointing at it shows the %. */
  function ringAvatar(a) {
    const f = a.usage && (a.usage.five || a.usage.weekly);
    if (!f) return `<span class="avatar-ring">${avatar(a)}</span>`;
    const p = f.percent;
    return `<span class="avatar-ring${f.level ? ` ${f.level}` : ''}" tabindex="0" role="img" aria-label="${f === a.usage.five ? '5-hour session' : 'Weekly limit'}: ${p}% used">
      <svg class="ring" viewBox="0 0 40 40" aria-hidden="true"><circle class="ring-track" cx="20" cy="20" r="18.5" pathLength="100"/>
        <circle class="ring-fill" cx="20" cy="20" r="18.5" pathLength="100" stroke-dasharray="${p} 100" transform="rotate(-90 20 20)"/></svg>
      ${avatar(a)}<span class="ring-pct" aria-hidden="true">${p}%</span></span>`;
  }

  /** What "(2x)" on a card means, with the end in this computer's time. */
  const doubleTip = (until, five) =>
    `Anthropic's holiday offer: until ${new Date(until).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${clock(until)}, what you use counts half towards ${five ? 'the 5-hour and weekly limits' : 'the weekly limit'}. The % already includes it.`;

  let pointedId = '';

  /** Cards with More details open and close it from a click anywhere on the card. */
  const canOpen = (a) => a.signedIn && !a.duplicateOf && !a.pending && !a.expired;

  /** More details: plan, organization and both limits, folded under a divider. */
  function moreDetails(a) {
    if (!a.signedIn || a.duplicateOf || a.pending) return '';
    const open = ui.more.includes(a.id);
    const row = (k, html) => `<div class="more-row"><span>${esc(k)}</span>${html}</div>`;
    // Bar colour shows how full the limit is (level); a weekly limit also shows its pace: a tick for the time gone and a label.
    const PACE = { under: 'Under pace', on: 'On pace', ahead: 'Ahead of pace' };
    const limit = (name, l) => {
      if (!l) return '';
      const pace = l.pace && PACE[l.pace] ? `<span class="pace ${l.pace}"><i aria-hidden="true"></i>${PACE[l.pace]}</span>` : '';
      // Without a reset time no 5-hour session is running: say so, or the empty bar looks like missing data.
      const idle = l === a.usage.five && !l.resetsAt ? '<div class="caption">Not started · starts with your next message</div>' : '';
      const caption = l.resetsAt || pace ? `<div class="caption limit-caption"><span>${esc(l.resetsAt ? resetText(l.resetsAt) : '')}</span>${pace}</div>` : idle;
      return `<div class="more-limit"><div class="more-row">${l.double > Date.now() ? `<span class="more-with"><b>${name} (2x)</b>${info(doubleTip(l.double, a.usage.five))}</span>` : `<b>${name}</b>`}<b class="more-val">${l.percent}%</b></div>
            <div class="track" aria-hidden="true"><div class="fill${l.level ? ` ${l.level}` : ''}" data-pct="${l.percent}"></div>${
              pace ? `<i class="tick" data-tick="${Number(l.time) || 0}"></i>` : ''}</div>
            ${caption}</div>`;
    };
    const u = a.usage;
    // Shown only when claude auth status says it outright (see signedInWith() in extension.js).
    const w = a.signedInWith;
    // The extra fact (e.g. "ANTHROPIC_API_KEY is also set") sits in an ⓘ tooltip after the value.
    const info = (text) =>
      `<span class="info" tabindex="0" aria-label="${esc(text)}">${icon('info', 'xs')}<span class="tipbox" role="tooltip">${esc(text)}</span></span>`;
    const signIn = w && w.value
      ? row('Signed in with', `<span class="more-with"><b class="more-val">${esc(w.value)}</b>${w.note ? info(w.note) : ''}</span>`)
      : '';
    const body = open
      ? `<div class="more-body" id="more-body-${esc(a.id)}">
          ${a.plan ? row('Plan', planBadge(a.plan)) : ''}${a.org ? row('Organization', `<b class="more-val">${esc(a.org)}</b>`) : ''}${signIn}
          ${u ? limit('5-hour session', u.five) + limit('Weekly limit', u.weekly) + (u.others || []).map((l) => limit(esc(l.name), l)).join('') : `<div class="caption">${esc(a.noLimits || 'Usage shows here after Claude Code runs as this account.')}</div>`}
        </div>`
      : '';
    return `<div class="more-details">
        <button type="button" class="more-toggle" id="more-${esc(a.id)}" data-action="toggleMore" data-id="${esc(a.id)}" aria-expanded="${open}">
          More details${icon('chevron-right', 'xs')}</button>${body}</div>`;
  }

  /** Rename problems are caught while typing, so Save is only enabled for a usable name. */
  function nameProblem(id, value) {
    const v = value.trim();
    if (!v) return 'Enter a name.';
    if (v.length > 40) return 'Use 40 characters or fewer.';
    if (state.accounts.some((a) => a.id !== id && a.label.toLowerCase() === v.toLowerCase())) return `You already have an account named ${v}.`;
    return '';
  }

  // ---------- account card ----------

  function actionList(a) {
    return [['startRename', 'rename', 'Rename']];
  }

  /**
   * Pin = the account this project should use (a reminder when it opens with another). The outline pin (on hover)
   * appears only when there are at least two signed-in accounts to choose between; a pinned card always keeps its
   * filled pin, even if it is signed out or now the only account, so the pin can still be removed.
   */
  function pinBtn(a) {
    if (!state.hasWorkspace) return '';
    if (state.pinnedId === a.id)
      return iconBtn('unpin', a.id, 'pin-filled', 'Pinned to this project. Click to unpin', 'pinned', 'aria-pressed="true"', true);
    const usable = state.accounts.filter((x) => x.signedIn && !x.duplicateOf).length;
    if (!a.signedIn || a.duplicateOf || usable < 2) return '';
    return iconBtn('pin', a.id, 'pin', 'Pin to this project', '', 'aria-pressed="false"', true);
  }

  /** Always in view, last in the row. Signed out (or expired) it is greyed out and says why. */
  function terminalBtn(a) {
    const ready = a.signedIn && !a.expired;
    const label = ready ? `Open Claude in a terminal as ${a.label}` : 'Sign in first';
    return iconBtn(ready ? 'openTerminal' : 'none', a.id, 'terminal', label, `term${ready ? '' : ' off'}`, ready ? '' : 'aria-disabled="true"', true);
  }

  /** The ⋯ menu: activate, open a terminal, rename, open the folder, remove. */
  function menuList(a) {
    const list = [];
    if (!a.active && !a.duplicateOf && a.signedIn) list.push(['use', 'switch', 'Activate this account']);
    if (a.signedIn && !a.expired) list.push(['openTerminal', 'terminal', 'Open terminal']);
    list.push(['startRename', 'rename', 'Rename']);
    list.push(['reveal', 'folder', 'Open config folder']);
    if (a.signedIn) list.push(['signOut', 'sign-out', 'Sign out']);
    list.push(['confirmRemove', 'trash', 'Remove…', 'danger']);
    return list;
  }

  function actions(a) {
    if (a.pending) return '';
    const buttons = actionList(a)
      .map(([action, name, label, cls]) => iconBtn(action, a.id, name, label, cls || '', '', true))
      .join('');
    const open = ui.menu && ui.menu.id === a.id;
    // The icons float over the end of the name row, so they take no room of their own. Sign out and Remove are in
    // the ⋯ menu; the pin stays visible (filled) once the project is pinned, and Open terminal always is.
    return `
      <div class="tools">
        <div class="actions" role="toolbar" aria-label="Actions for ${esc(a.label)}">${buttons}</div>
        ${iconBtn('menu', a.id, 'more', 'More actions', 'more', `aria-haspopup="menu" aria-expanded="${open}"`, true)}
        ${pinBtn(a)}
        ${terminalBtn(a)}
      </div>`;
  }

  /** The status pill is the only control on the card that activates an account. */
  function pill(a) {
    if (a.pending === 'logout') return `<span class="pill">${icon('spinner', 'xs spin')}Signing out</span>`;
    if (ui.switched === a.id) return `<span class="pill switched" role="status">${icon('check', 'xs')}Switched</span>`;
    if (a.active) return `<span class="pill active">Active</span>`;
    if (a.duplicateOf || !a.signedIn) return `<span class="pill inactive">Inactive</span>`;
    return `<button type="button" class="pill inactive" data-action="use" data-id="${esc(a.id)}" aria-label="Activate ${esc(a.label)}">Inactive</button>`;
  }

  /** The email row ends with the status pill, so the name row above has the full width. */
  function subRow(a, extra = '') {
    return `<div class="sub-row"><div class="subs">${details(a)}${extra}</div>${pill(a)}</div>`;
  }

  /** "2 days", "1 day", "5 hr", "20 min" (short, so it fits a narrow side panel): what is left of a sign-in. */
  function timeLeft(ms) {
    const h = ms / 36e5;
    if (h >= 24) return h >= 36 ? '2 days' : '1 day';
    return h >= 1 ? `${Math.floor(h)} hr` : `${Math.max(1, Math.ceil(ms / 6e4))} min`;
  }

  function details(a) {
    // Email and organization show their full text in a tooltip only when it is cut off.
    const line = (name, text, label, cls = '', trunc = false) =>
      `<div class="sub ${cls}" aria-label="${esc(label)}">${icon(name, 'sm')}<span class="sub-text"${trunc ? ' data-tip-trunc' : ''}>${esc(text)}</span></div>`;
    if (a.duplicateOf) return line('alert', `Same email as ${a.duplicateOf}`, `${a.email} is already connected as ${a.duplicateOf}`, 'warn');
    if (a.checking) return line('account', 'Checking…', 'Checking whether this account is signed in');
    if (!a.signedIn) return line('account', 'Not signed in', 'This account is not signed in', 'warn');
    if (a.endsAt > Date.now()) {
      // The last 2 days: when the sign-in ends takes the email's place; the tooltip has the exact time and the email.
      const text = `Sign-in expires in ${timeLeft(a.endsAt - Date.now())}`;
      const day = new Date(a.endsAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const tip = `Expires ${day}, ${clock(a.endsAt)}\n${a.email}`;
      const about = `${text}. ${tip.replace('\n', '. Email: ')}`;
      const now = `${icon('alert', 'sm')}<span class="sub-text">${esc(text)}</span>`;
      if (!cliReady() || a.pending) return `<div class="sub soon" data-tip="${esc(tip)}" aria-label="${esc(about)}">${now}</div>`;
      // Pointing at the line (or focusing it) turns it into a button in the same place; both layers share one spot, so nothing moves.
      return `<button type="button" class="soon-btn" data-action="signIn" data-id="${esc(a.id)}" data-tip="${esc(tip)}" aria-label="${esc(`Sign in again. ${about}`)}"><span class="sub soon">${now}</span><span class="soon-act">Sign in again</span></button>`;
    }
    return line('mail', a.email, `Email: ${a.email}`, '', true);
  }


  /** A signed-out account now uses the same overlay as an expired sign-in (see expiredOverlay). */
  function signInForm() {
    return '';
  }

  function duplicateActions(a) {
    if (!a.duplicateOf || a.pending) return '';
    return `<div class="btns">
      <button type="button" class="btn ghost" data-action="signOut" data-id="${esc(a.id)}">${icon('sign-out')}Sign out</button>
    </div>`;
  }

  /** Rename in place: the name becomes a field with Save and Cancel beside it; nothing else on the card moves. */
  function renameRow(a, problem) {
    const id = esc(a.id);
    return `
      <form class="top edit-inline" data-form="rename" data-id="${id}">
        <label class="sr" for="rn-${id}">Account name</label>
        <input id="rn-${id}" class="name-input" value="${esc(a.label)}" maxlength="60" autocomplete="off" spellcheck="false"
          ${problem ? 'aria-invalid="true"' : ''} aria-describedby="rn-hint-${id}">
        ${iconBtn('saveRename', a.id, 'check', 'Save name', 'ok', problem ? 'disabled' : '')}
        ${iconBtn('cancelRename', a.id, 'close', 'Cancel')}
      </form>`;
  }

  /** Remove and Sign out ask first, in the card. An active or pinned account can still go: "… anyway" says what else happens. */
  function confirmCard(a) {
    const id = esc(a.id);
    const signOut = ui.confirmKind === 'signOut';
    const pinned = state.pinnedId === a.id;
    const next = state.accounts.find((o) => o.id !== a.id && o.signedIn && !o.duplicateOf);
    const reason =
      a.active && pinned
        ? 'Claude is using this account now, and this project is pinned to it.'
        : a.active
          ? 'Claude is using this account now.'
          : pinned
            ? 'This project is pinned to this account.'
            : '';
    const effects = [pinned && 'unpins it', a.active && (next ? `switches to ${next.label}` : !signOut && 'makes it inactive')].filter(Boolean);
    const anyway = !!reason;
    let text;
    if (signOut) {
      text = `${reason ? `${reason} ${effects.length ? `Sign out anyway ${effects.join(' and ')}.` : ''} ` : ''}Signs out of Claude Code in ${a.folder}. Its settings and history are kept.`;
    } else {
      const forget = a.isDefault
        ? `forgets it in VS Code. Claude Code's own login in ${a.folder} is kept`
        : a.signedIn
          ? 'signs it out and forgets it in VS Code'
          : 'forgets it in VS Code';
      const plain = a.isDefault
        ? `Forgets this account in VS Code. Claude Code's own login in ${a.folder} is kept, and your Claude account and chats are not deleted.`
        : a.signedIn
          ? 'Signs out and forgets this account in VS Code. Your Claude account and chats are not deleted.'
          : 'Forgets this account in VS Code. Your Claude account and chats are not deleted.';
      text = anyway ? `${reason} Remove anyway ${effects.join(' and ')}, then ${forget}. Your Claude account and chats are not deleted.` : plain;
    }
    const folder =
      !signOut && a.deletable
        ? `<label class="check-row" data-tip="${esc(a.folder)}"><input type="checkbox" id="rm-folder-${id}" checked> Also move this account's Claude folder to the Trash</label>`
        : '';
    const primary = signOut
      ? `<button type="button" class="btn remove" data-action="doSignOut" data-id="${id}">${icon('sign-out')}${anyway ? 'Sign out anyway' : 'Sign out'}</button>`
      : `<button type="button" class="btn remove" data-action="remove" data-id="${id}">${icon('trash')}${anyway ? 'Remove anyway' : 'Remove'}</button>`;
    const title = signOut ? `Sign out of ${esc(a.label)}?` : `Remove ${esc(a.label)}?`;
    return `
      <li class="card confirm" data-id="${id}" role="group" aria-label="${title}">
        ${avatar(a)}
        <div class="confirm-body">
          <div class="title">${title}</div>
          <p>${esc(text)}</p>
          ${folder}<div class="btns">
            ${primary}
            <button type="button" class="btn ghost" data-action="cancelRemove" data-id="${id}">Cancel</button></div>
        </div>
      </li>`;
  }

  /** An expired sign-in, or an account that is not signed in: one overlay on the card, which itself stays as it is. */
  function expiredOverlay(a) {
    const out = !a.signedIn && !a.duplicateOf && !a.checking;
    if ((!a.expired && !out) || a.pending) return '';
    const [what, hint, button] = out
      ? ['not signed in', 'Sign in to use it.', 'Sign in']
      : ['sign-in expired', 'Sign in to keep using it.', 'Sign in again'];
    return `<div class="expired-overlay" role="group" aria-label="${esc(a.label)}: ${what}">
        <div class="expired-text"><span class="t">${esc(a.label)} · ${what}</span><span class="s">${hint}</span></div>
        <div class="expired-btns">
          <button type="button" class="btn" data-action="signIn" data-id="${esc(a.id)}" ${cliReady() ? '' : 'disabled'}>${button}</button>
          ${iconBtn('confirmRemove', a.id, 'trash', 'Remove account', 'danger')}
        </div>
      </div>`;
  }

  /** Signing in again: the code box sits over the card (the browser usually finishes without one). */
  function codeOverlay(a) {
    const id = esc(a.id);
    const error = a.loginError ? esc(a.loginError) : err(`code:${a.id}`, 'code');
    const mode = a.codeSent ? 'checking' : error ? 'error' : 'waiting';
    const button =
      mode === 'checking'
        ? `<button type="button" class="btn busy" disabled>${icon('spinner', 'spin')}Checking</button>`
        : `<button type="submit" class="btn" ${a.loginUrl ? '' : 'disabled'} data-continue>${mode === 'error' ? 'Try again' : 'Continue'}</button>`;
    return `<div class="code-overlay ${mode}">
        <form data-form="code" data-id="${id}">
          <div class="code-row">
            <label class="sr" for="code-${id}">Code from the browser, if it shows one</label>
            <input id="code-${id}" autocomplete="off" spellcheck="false" placeholder="Paste code" ${mode === 'checking' ? 'readonly' : ''}>
            ${button}
          </div>
        </form>
      </div>`;
  }

  /** The footer joined under the card while signing in again: what is happening, the link, Cancel. */
  function againFoot(a) {
    const error = a.loginError ? esc(a.loginError) : err(`code:${a.id}`, 'code');
    const text = error
      ? `<span class="wait msg" role="alert">${error}</span>`
      : `${icon('spinner', 'xs spin')}<span class="wait">${a.codeSent ? 'Checking the code…' : a.loginUrl ? 'Waiting for your browser…' : 'Opening your browser…'}</span>`;
    return `<div class="again-foot">
        ${text}
        ${a.loginUrl ? iconBtn('openUrl', a.id, 'open-external', 'Open the sign-in page again', 'xs', '', true) : ''}
        <button type="button" class="soft-btn" data-action="cancel" data-id="${esc(a.id)}">Cancel</button>
      </div>`;
  }

  function accountCard(a) {
    // Signing in again keeps the card and shows the steps under it; a new or signed-out account shows only the steps.
    if (a.pending === 'login' && !a.again) return signInCard(a);
    if (ui.confirming === a.id) return confirmCard(a);
    const again = a.pending === 'login';
    const tag = again ? 'div' : 'li';
    const editing = ui.renaming === a.id;
    const problem = editing && ui.errors[`rename:${a.id}`] ? ui.errors[`rename:${a.id}`].message : '';
    const cls = ['card', pointedId === a.id && 'pointed', canOpen(a) && !editing && 'clickable', editing && 'editing', problem && 'bad', a.active && 'active', state.pinnedId === a.id && 'pinned', !a.signedIn && 'signedout', a.duplicateOf && 'bad'].filter(Boolean).join(' ');
    const status =
      (a.duplicateOf ? 'duplicate' : a.active ? 'active' : a.signedIn ? 'signed in' : 'not signed in') +
      (state.pinnedId === a.id ? ', pinned to this project' : '');
    const card = `
      <${tag} class="${cls}" data-id="${esc(a.id)}" tabindex="-1" aria-label="${esc(a.label)}, ${esc(again ? 'signing in again' : status)}">
        ${ringAvatar(a)}
        <div class="body">
          ${editing ? renameRow(a, problem) : `<div class="top"><span class="name" data-tip-trunc>${esc(a.label)}</span></div>`}
          ${subRow(a, editing ? `<p id="rn-hint-${esc(a.id)}" class="rename-err" role="alert">${esc(problem)}</p>` : '')}
          ${duplicateActions(a)}
        </div>
        ${editing ? '' : actions(a)}
        ${moreDetails(a)}
        ${signInForm(a) ? `<div class="card-extra">${signInForm(a)}</div>` : ''}
        ${expiredOverlay(a)}
        ${again ? codeOverlay(a) : ''}
      </${tag}>`;
    // Signing in again: the same card with a footer joined under a divider.
    if (again) return `<li class="joined" data-id="${esc(a.id)}">${card}${againFoot(a)}</li>`;
    return card;
  }



  // ---------- sign-in card ----------

  function countdown(a) {
    if (!a.expiresAt) return '';
    const left = Math.max(0, a.expiresAt - Date.now());
    const m = Math.floor(left / 60000);
    const s = Math.floor((left % 60000) / 1000);
    return `Link expires in ${m}:${String(s).padStart(2, '0')}`;
  }

  /** Pending sign-in: numbered steps, the link with open and copy, an optional code, and Cancel. */
  function signInCard(a) {
    const id = esc(a.id);
    const error = a.loginError ? esc(a.loginError) : err(`code:${a.id}`, 'code');
    const mode = a.codeSent ? 'checking' : error ? 'error' : 'waiting';
    const status = { waiting: 'Waiting for sign-in', checking: 'Checking code', error: "Code didn't work" }[mode];
    const title = a.isNew ? 'New account' : `Sign in to ${a.label}`;
    const copied = ui.copied === a.id;
    const link = a.loginUrl
      ? `<div class="url-row">
          <span class="url" data-tip-trunc="${esc(a.loginUrl)}">${esc(a.loginUrl.replace(/^https:\/\//, ''))}</span>
          ${iconBtn('openUrl', a.id, 'open-external', 'Open the sign-in page again', '', '', true)}
          ${iconBtn('copyUrl', a.id, copied ? 'check' : 'copy', copied ? 'Link copied' : 'Copy sign-in link', '', '', true)}
        </div>`
      : `<div class="url-row"><span class="url muted">Opening your browser…</span></div>`;
    const button =
      mode === 'checking'
        ? `<button type="button" class="btn busy" disabled>${icon('spinner', 'spin')}Checking</button>`
        : `<button type="submit" class="btn" ${a.loginUrl ? '' : 'disabled'} data-continue>${mode === 'error' ? 'Try again' : 'Continue'}</button>`;
    return `
      <li class="signin ${mode}" data-id="${id}" aria-label="${esc(title)}: ${esc(status)}">
        <div class="head">
          ${mode === 'error' ? icon('alert') : icon('spinner', 'spin')}
          <span class="name">${esc(title)}</span>
        </div>
        <div class="step"><span class="num">1</span>Finish signing in in your browser</div>
        ${link}
        <div class="step"><span class="num">2</span>If the browser shows a code, paste it</div>
        <form data-form="code" data-id="${id}">
          <div class="code-row">
            <label class="sr" for="code-${id}">Code from the browser</label>
            <input id="code-${id}" autocomplete="off" spellcheck="false" placeholder="Paste code" ${mode === 'checking' ? 'readonly' : ''}>
            ${button}
          </div>
          ${mode === 'error' ? `<p class="msg" role="alert">${error}</p>` : ''}
        </form>
        <div class="foot">
          <span class="note" data-countdown="${id}">${mode === 'checking' ? 'Verifying with Claude…' : esc(countdown(a))}</span>
          <button type="button" class="btn ghost" data-action="cancel" data-id="${id}">Cancel</button>
        </div>
      </li>`;
  }

  // ---------- page ----------

  /** A warning across the top when Claude Code is missing or too old. */
  function depsBanner() {
    const d = state.deps;
    if (!d || !d.checked) return '';
    const recheck = `<button type="button" class="btn ghost" data-action="recheck">Check again</button>`;
    if (!d.cli) {
      const fix = d.extension
        ? `<button type="button" class="btn" data-action="openClaudePathSetting">Set path</button>`
        : `<button type="button" class="btn" data-action="installClaude">${icon('add')}Install Claude Code</button>`;
      const text = d.extension
        ? 'The claude command was not found, so accounts cannot sign in. Set its path in Settings.'
        : 'Claude Code is not installed. Signing in and switching accounts need it. The extension includes everything required.';
      return `<div class="banner error" role="alert">${icon('alert')}<div><p>${text}</p><div class="btns">${fix}${recheck}</div></div></div>`;
    }
    if (!d.authOk) {
      return `<div class="banner" role="alert">${icon('alert')}<div><p>Claude Code ${esc(d.version)} is too old to sign in from here. Update it (run <code>claude update</code>, or update the extension), then check again.</p><div class="btns">${recheck}</div></div></div>`;
    }
    if (!d.extension) {
      return `<div class="banner" role="status">${icon('alert')}<div><p>The Claude Code extension is not installed, so switching only changes the account in terminals.</p><div class="btns"><button type="button" class="btn" data-action="installClaude">${icon('add')}Install Claude Code</button></div></div></div>`;
    }
    return '';
  }

  const cliReady = () => !state.deps || !state.deps.checked || (state.deps.cli && state.deps.authOk);

  /** The message text, led by the account name in bold: "Work: Sign-in timed out.", or "Work is pinned…" when it already starts with the name. */
  function messageText(label, text) {
    if (!label) return esc(text);
    if (text.startsWith(label)) return `<b>${esc(label)}</b>${esc(text.slice(label.length))}`;
    return `<b>${esc(label)}:</b> ${esc(text)}`;
  }

  /** Every confirmation and error, in one place at the top, newest first. Confirmations fade; errors stay until dismissed. */
  function messages() {
    const list = state.accounts
      .filter((a) => a.notice && !a.pending)
      .map((a) => ({ id: a.id, label: a.label, ...a.notice }));
    if (state.listNotice) list.push({ id: '', label: '', kind: 'error', text: state.listNotice, at: state.listNoticeAt || 0 });
    if (!list.length) return '';
    list.sort((x, y) => (y.at || 0) - (x.at || 0));
    const one = (m) =>
      m.kind === 'error'
        ? `<div class="toast error-note" role="alert">${icon('alert', 'sm')}<p>${messageText(m.label, m.text)}</p>${iconBtn('dismiss', m.id, 'close', 'Dismiss')}</div>`
        : `<div class="toast" role="status">${icon('active')}<p>${messageText(m.label, m.text)}</p>${iconBtn('dismiss', m.id, 'close', 'Dismiss')}</div>`;
    return `<div class="messages">${list.map(one).join('')}</div>`;
  }

  /** Asks once for a store rating (the extension decides when). Rate it opens the store's review page. */
  function ratingCard() {
    if (ui.rated) {
      return `<div class="toast rate-thanks" role="status">${icon('active')}<p>Thanks! The review page is open in your browser.</p></div>`;
    }
    if (!state.rating || ui.addOpen) return '';
    const logo = document.body.dataset.logo || '';
    return `
      <section class="rate" aria-labelledby="rate-title">
        <div class="rate-head">
          ${logo ? `<img class="rate-logo" src="${esc(logo)}" alt="" width="28" height="28">` : ''}
          <h2 id="rate-title">Enjoying Account Hub?</h2>
          <p>If it's been useful, a quick rating helps us improve and helps others find it.</p>
        </div>
        <div class="rate-actions">
          <button type="button" class="btn quiet" data-action="rateNever">Don't ask again</button>
          <span class="rate-gap"></span>
          <button type="button" class="btn ghost" data-action="rateLater">Later</button>
          <button type="button" class="btn" data-action="rate">${icon('star')}Rate it</button>
        </div>
      </section>`;
  }

  /**
   * A dated tip from the Claude docs, cut to two lines. It stays at the bottom of the view while the accounts scroll above
   * it. A click anywhere on it opens the tips in Claude settings, with the whole text; once read there, it no longer shows here.
   */
  function tipCard() {
    const t = state.tip;
    if (!t || state.rating || ui.rated || ui.addOpen) return '';
    return `
      <div class="tip-dock"><section class="tip-card" aria-labelledby="tip-title">
        <div class="tip-head">${icon('bulb')}<h2 id="tip-title"><button type="button" class="tip-open" data-action="tipShow" aria-describedby="tip-text">Claude tip</button></h2>${t.more ? `<span class="tip-count">${Number(t.more)} more</span>` : ''}</div>
        <p id="tip-text"><b>${esc(t.title)}.</b> ${esc(t.text)}</p>
      </section></div>`;
  }

  /** The New tag on Open Dashboard: true in a release that adds something to the dashboard, false in the others. */
  const DASHBOARD_NEW = false;
  /** Under the accounts: opens the dashboard tab, where there is room for more. */
  function dashboardLink() {
    return `
      <div class="dash-link-row">
        <button type="button" class="dash-link" data-action="openDashboard">
          ${icon('sparkle', 'sm')}<span class="dash-link-text">Open Dashboard</span>${DASHBOARD_NEW ? '<span class="tag-new">New</span>' : ''}
        </button>
      </div>`;
  }

  function addSection() {
    if (!ui.addOpen) {
      return `
        <div class="add">
          <button type="button" class="btn wide" data-action="quickAdd" ${cliReady() ? '' : 'disabled'}>${icon('add')}Add account</button>
        </div>`;
    }
    return `
      <section class="add" aria-labelledby="add-title">
        <h2 id="add-title">Add account</h2>
        <form data-form="add">
          <div class="field">
            <label for="add-label">Name <span class="opt">(optional)</span></label>
            <input id="add-label" placeholder="Named after the account" maxlength="40" autocomplete="off" ${invalid('add', 'label')}>
            <p class="err" role="alert">${err('add', 'label')}</p>
          </div>
          <div class="field">
            <label for="add-email">Email <span class="opt">(optional)</span></label>
            <input id="add-email" type="email" placeholder="name@example.com" autocomplete="email" ${invalid('add', 'email')}>
            <p class="err" role="alert">${err('add', 'email')}</p>
          </div>
          <div class="field">
            <label for="add-method">Sign in with</label>
            ${methodSelect('add-method')}
          </div>
          <div class="field">
            <label for="add-dir">Folder <span class="opt">(optional)</span></label>
            <input id="add-dir" placeholder="Created for you" autocomplete="off" spellcheck="false" ${invalid('add', 'dir')}>
            <p class="err" role="alert">${err('add', 'dir')}</p>
          </div>
          <div class="btns">
            <button type="submit" class="btn" ${cliReady() ? '' : 'disabled'}>${icon('account')}Add and sign in</button>
            <button type="button" class="btn ghost" data-action="closeAdd">Cancel</button>
          </div>
        </form>
      </section>`;
  }

  /** No account signed in yet: a small illustration, one line of help and the Add account button. */
  function emptyState() {
    // Claude Code hasn't said yet whether it is signed in: same page, so nothing moves when the answer comes.
    const checking = state.signIn === 'checking';
    return `
      <section class="empty-state" aria-labelledby="empty-title">
        <svg class="empty-art" viewBox="0 0 104 76" width="104" height="76" aria-hidden="true">
          <defs><clipPath id="empty-clip"><circle cx="39" cy="35" r="23"/></clipPath></defs>
          <circle class="spark" cx="10.5" cy="10.5" r="2.5"/>
          <circle class="spark faint" cx="98" cy="8" r="2"/>
          <circle class="spark faint" cx="5.5" cy="55.5" r="1.5"/>
          <circle class="acc-a" cx="39" cy="35" r="23"/>
          <circle class="acc-b" cx="65" cy="35" r="23"/>
          <circle class="acc-both" cx="65" cy="35" r="23" clip-path="url(#empty-clip)"/>
          <circle class="badge-ring" cx="79" cy="53" r="16"/>
          <circle class="badge" cx="79" cy="53" r="13"/>
          <rect class="plus" x="73" y="51.75" width="12" height="2.5" rx="1.25"/>
          <rect class="plus" x="77.75" y="47" width="2.5" height="12" rx="1.25"/>
        </svg>
        <h2 id="empty-title">Add your Claude account</h2>
        <p>Sign in once, then switch between your work and personal accounts in one click.</p>
        <button type="button" class="btn wide" data-action="quickAdd" ${cliReady() && !checking ? '' : 'disabled'}>${checking ? `${icon('spinner', 'spin')}Checking…` : `${icon('add')}Add account`}</button>
        <p class="hint">Your browser opens to sign in. No terminal needed.</p>
      </section>`;
  }

  function menuHtml() {
    const a = ui.menu && byId(ui.menu.id);
    if (!a || a.pending) return '';
    const items = menuList(a)
      .map(([action, name, label, cls]) => {
        const text = label;
        const sep = action === 'confirmRemove' ? '<hr>' : '';
        return `${sep}<button type="button" role="menuitem" class="${cls || ''}" data-action="${action}" data-id="${esc(a.id)}">${icon(name)}${esc(text)}</button>`;
      })
      .join('');
    return `<div class="menu" role="menu" aria-label="Actions for ${esc(a.label)}" data-menu>${items}</div>`;
  }

  /** The sign-in card goes first while it is open, then the accounts in list order. */
  const ordered = () => [...state.accounts].sort((x, y) => (y.isNew && y.pending ? 1 : 0) - (x.isNew && x.pending ? 1 : 0));

  /** Re-renders while keeping typed values, focus and caret, so refreshes never lose input. */
  function render() {
    const values = {};
    app.querySelectorAll('input[id], select[id]').forEach((el) => (values[el.id] = el.type === 'checkbox' ? el.checked : el.value));
    const focused = document.activeElement && document.activeElement.id;
    const caret = focused && document.activeElement.selectionStart;

    if (ui.renaming && !byId(ui.renaming)) ui.renaming = '';
    if (ui.confirming && !byId(ui.confirming)) ui.confirming = '';
    const anyIn = state.accounts.some((a) => a.signedIn);
    const signingIn = state.accounts.filter((a) => a.pending === 'login');
    const main = anyIn
      ? `<ul class="list" aria-label="Claude accounts">${ordered().map(accountCard).join('')}</ul>${dashboardLink()}${addSection()}${ratingCard()}${tipCard()}${menuHtml()}`
      : signingIn.length
        ? `<ul class="list" aria-label="Claude accounts">${signingIn.map(accountCard).join('')}</ul>`
        : emptyState();
    app.innerHTML = `${depsBanner()}${messages()}${main}`;

    for (const [id, v] of Object.entries(values)) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = v;
      else if (!id.startsWith('rn-') || ui.renaming) el.value = v;
    }
    app.querySelectorAll('[data-continue]').forEach(syncContinue);
    if (focused) {
      const el = document.getElementById(focused);
      if (el) {
        el.focus();
        if (typeof caret === 'number' && el.setSelectionRange && el.type !== 'email' && el.type !== 'checkbox') el.setSelectionRange(caret, caret);
      }
    }
    app.querySelectorAll('.fill[data-pct]').forEach((el) => (el.style.width = `${el.dataset.pct}%`));
    app.querySelectorAll('.tick[data-tick]').forEach((el) => (el.style.left = `${el.dataset.tick}%`));
    placeMenu();
    vscode.setState({ addOpen: ui.addOpen, folderEdited: ui.folderEdited, more: ui.more });
  }

  /** Continue stays disabled until a code is pasted; most sign-ins finish on their own without one. */
  function syncContinue(btn) {
    const form = btn.closest('form');
    const input = form && form.querySelector('input');
    const card = btn.closest('.signin, .code-overlay');
    if (card && card.classList.contains('error')) return (btn.disabled = false);
    btn.disabled = !input || !input.value.trim();
  }

  function placeMenu() {
    const el = app.querySelector('[data-menu]');
    if (!el || !ui.menu) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = `${Math.max(4, Math.min(ui.menu.x, window.innerWidth - w - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(ui.menu.y, window.innerHeight - h - 4))}px`;
    if (ui.menu.focus) {
      const first = el.querySelector('button');
      if (first) first.focus();
      ui.menu.focus = false;
    }
  }

  function openMenu(id, x, y, focus) {
    ui.menu = { id, x, y, focus };
    render();
  }

  function closeMenu() {
    if (!ui.menu) return;
    const id = ui.menu.id;
    ui.menu = null;
    render();
    const btn = app.querySelector(`.more[data-id="${CSS.escape(id)}"]`);
    if (btn && document.activeElement === document.body) btn.focus();
  }

  function setError(form, field, message) {
    ui.errors[form] = { field, message };
    render();
    const el = app.querySelector('[aria-invalid="true"]');
    if (el) el.focus();
  }

  function startRename(id) {
    ui.renaming = id;
    ui.confirming = '';
    delete ui.errors[`rename:${id}`];
    render();
    const el = document.getElementById(`rn-${id}`);
    if (el) {
      el.focus();
      el.select();
    }
  }

  function submitRename(id) {
    const el = document.getElementById(`rn-${id}`);
    if (!el) return;
    const a = byId(id);
    const label = el.value.trim();
    const problem = nameProblem(id, label);
    if (problem) return setError(`rename:${id}`, 'label', problem);
    if (a && label === a.label) {
      ui.renaming = '';
      return render();
    }
    vscode.postMessage({ type: 'rename', id, label });
  }

  // ---------- events ----------

  /** A click on a card's free space opens or closes More details. Never switches: that stays on the pill. */
  function toggleMore(id) {
    ui.more = ui.more.includes(id) ? ui.more.filter((x) => x !== id) : ui.more.concat(id);
    render();
  }
  // The card under the pointer, so a redraw keeps its % shown instead of fading it out and in again.
  app.addEventListener('mouseover', (e) => {
    const card = e.target.closest('.card');
    pointedId = card ? card.dataset.id : '';
    app.querySelectorAll('.card.pointed').forEach((c) => c !== card && c.classList.remove('pointed'));
  });
  app.addEventListener('mouseleave', () => {
    pointedId = '';
    app.querySelectorAll('.card.pointed').forEach((c) => c.classList.remove('pointed'));
  });
  // A double or triple click on a card would select a word or line: the second and later clicks only toggle.
  app.addEventListener('mousedown', (e) => {
    if (e.detail > 1 && e.target.closest('.card.clickable') && !e.target.closest('input, textarea, select, .more-body')) e.preventDefault();
  });
  function cardClick(e) {
    const card = e.target.closest('.card.clickable');
    if (!card || e.target.closest('input, textarea, select, a, label, [data-menu], .expired-overlay, .more-body')) return;
    // Selecting text (an email, say) is not a click on the card.
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && card.contains(sel.anchorNode)) return;
    toggleMore(card.dataset.id);
    const t = app.querySelector(`#more-${CSS.escape(card.dataset.id)}`);
    if (t) t.focus({ preventScroll: true });
  }

  app.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) {
      if (ui.menu && !e.target.closest('[data-menu]')) return closeMenu();
      return cardClick(e);
    }
    const { action, id } = btn.dataset;
    const wasOpen = !!ui.menu && action !== 'menu';
    if (wasOpen) ui.menu = null;
    switch (action) {
      case 'pin':
      case 'unpin':
        // The pin changes on the card at once; the extension saves it (and switches, if needed) in the background.
        state.pinnedId = action === 'pin' ? id : '';
        render();
        return vscode.postMessage({ type: action, id });
      case 'none':
        return wasOpen && render();
      case 'toggleMore':
        return toggleMore(id);
      case 'menu': {
        if (ui.menu && ui.menu.id === id) return closeMenu();
        const r = btn.getBoundingClientRect();
        return openMenu(id, r.right - 200, r.bottom + 4, true);
      }
      case 'startRename':
        return startRename(id);
      case 'cancelRename':
        ui.renaming = '';
        delete ui.errors[`rename:${id}`];
        return render();
      case 'saveRename':
        return submitRename(id);
      case 'confirmRemove':
      case 'signOut':
        ui.confirming = id;
        ui.confirmKind = action === 'signOut' ? 'signOut' : 'remove';
        ui.renaming = '';
        render();
        {
          const first = app.querySelector('.card.confirm button');
          if (first) first.focus();
        }
        return;
      case 'cancelRemove':
        ui.confirming = '';
        return render();
      case 'doSignOut':
        ui.confirming = '';
        render();
        return vscode.postMessage({ type: 'signOut', id });
      case 'remove': {
        const box = document.getElementById(`rm-folder-${id}`);
        ui.confirming = '';
        render();
        return vscode.postMessage({ type: 'remove', id, deleteFolder: !!(box && box.checked) });
      }
      case 'openAdd':
        ui.addOpen = true;
        render();
        return document.getElementById('add-label').focus();
      case 'closeAdd':
        ui.addOpen = false;
        ui.folderEdited = false;
        delete ui.errors.add;
        return render();
      case 'use':
        ui.switchTo = id;
        if (wasOpen) render();
        return vscode.postMessage({ type: 'use', id });
      default:
        if (wasOpen) render();
        vscode.postMessage({ type: action, id });
    }
  });

  // Right-click on an account opens the same actions as a menu.
  app.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.card[data-id]');
    if (!card || card.classList.contains('editing') || card.classList.contains('confirm') || e.target.closest('input')) return;
    e.preventDefault();
    e.stopPropagation();
    openMenu(card.dataset.id, e.clientX, e.clientY, false);
  });

  app.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    const id = form.dataset.id;
    if (form.dataset.form === 'rename') return submitRename(id);
    if (form.dataset.form === 'code') {
      const code = document.getElementById(`code-${id}`).value.trim();
      if (!code) return setError(`code:${id}`, 'code', 'Paste the code from the browser.');
      delete ui.errors[`code:${id}`];
      return vscode.postMessage({ type: 'submitCode', id, code });
    }
    if (form.dataset.form === 'add') {
      const label = document.getElementById('add-label').value.trim();
      const email = document.getElementById('add-email').value.trim();
      const dir = document.getElementById('add-dir').value.trim();
      if (label && state.accounts.some((a) => a.label.toLowerCase() === label.toLowerCase())) return setError('add', 'label', 'That name is already used');
      if (email && !EMAIL_RE.test(email)) return setError('add', 'email', 'Enter a valid email address');
      const owner = email && emailOwner(email);
      if (owner) return setError('add', 'email', `Already connected as "${owner.label}"`);
      delete ui.errors.add;
      vscode.postMessage({ type: 'add', label, email, dir, method: document.getElementById('add-method').value, signIn: true });
    }
  });

  app.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'add-dir') ui.folderEdited = el.value.trim() !== '';
    if (el.id === 'add-label' && !ui.folderEdited) {
      const s = slug(el.value);
      document.getElementById('add-dir').value = s ? `~/.claude-${s}` : '';
    }
    if (el.id.startsWith('code-')) {
      const btn = el.closest('form').querySelector('[data-continue]');
      if (btn) syncContinue(btn);
      return;
    }
    if (el.id.startsWith('rn-')) {
      // Duplicate or empty names are caught inline; Save is disabled until it is fixed.
      const id = el.id.slice(3);
      const problem = nameProblem(id, el.value);
      const card = el.closest('.card');
      const hint = document.getElementById(`rn-hint-${id}`);
      const save = card.querySelector('[data-action="saveRename"]');
      card.classList.toggle('bad', !!problem);
      el.toggleAttribute('aria-invalid', !!problem);
      if (problem) el.setAttribute('aria-invalid', 'true');
      hint.textContent = problem;
      save.disabled = !!problem;
      if (problem) ui.errors[`rename:${id}`] = { field: 'label', message: problem };
      else delete ui.errors[`rename:${id}`];
      return;
    }
    // Clear a field's error as soon as the user edits it.
    if (el.getAttribute('aria-invalid') === 'true') {
      el.removeAttribute('aria-invalid');
      const msg = el.parentElement.querySelector('.err');
      if (msg) msg.textContent = '';
      for (const k of Object.keys(ui.errors)) delete ui.errors[k];
    }
  });

  // Clicking away from a rename saves it (Esc cancels).
  app.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!el.id || !el.id.startsWith('rn-') || !ui.renaming) return;
    const next = e.relatedTarget;
    if (next && el.closest('.card').contains(next)) return;
    const id = el.id.slice(3);
    setTimeout(() => {
      if (ui.renaming !== id) return;
      if (nameProblem(id, el.value)) return;
      submitRename(id);
    }, 0);
  });

  document.addEventListener('keydown', (e) => {
    const card = e.target instanceof Element && e.target.matches('.card.clickable') ? e.target : null;
    if (card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      return toggleMore(card.dataset.id);
    }
    if (e.key === 'Escape') {
      if (ui.menu) return closeMenu();
      if (ui.renaming) {
        ui.renaming = '';
        return render();
      }
      if (ui.confirming) {
        ui.confirming = '';
        return render();
      }
    }
    if (ui.menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = [...app.querySelectorAll('[data-menu] button')];
      const i = items.indexOf(document.activeElement);
      const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) next.focus();
      e.preventDefault();
    }
  });
  window.addEventListener('blur', () => ui.menu && closeMenu());
  window.addEventListener('scroll', () => ui.menu && closeMenu(), true);

  // Below 260 px wide the row icons fold into one "more" button.
  const fit = () => document.body.classList.toggle('narrow', window.innerWidth < 260);
  // The ⋯ menu is placed for the old width, and ⋯ itself may have gone: close it.
  window.addEventListener('resize', () => {
    fit();
    if (ui.menu) closeMenu();
  });
  fit();

  // The sign-in countdown ticks without re-rendering the whole list.
  setInterval(() => {
    for (const el of app.querySelectorAll('[data-countdown]')) {
      const a = byId(el.dataset.countdown);
      if (a && !a.codeSent) el.textContent = countdown(a);
    }
  }, 1000);

  window.addEventListener('message', ({ data: m }) => {
    if (m.type === 'state') {
      const hadToast = new Set(state.accounts.filter((a) => a.notice && a.notice.kind === 'info').map((a) => a.id));
      state = m;
      // After a switch the pill says "Switched" for a moment, then "Active".
      const target = ui.switchTo && byId(ui.switchTo);
      if (target && target.active) {
        ui.switched = target.id;
        ui.switchTo = '';
        setTimeout(() => {
          if (ui.switched === target.id) {
            ui.switched = '';
            render();
          }
        }, 1600);
      }
      // Confirmations fade after a few seconds.
      for (const a of state.accounts) {
        if (a.notice && a.notice.kind === 'info' && !hadToast.has(a.id)) {
          setTimeout(() => {
            const now = byId(a.id);
            if (now && now.notice && now.notice.kind === 'info') vscode.postMessage({ type: 'dismiss', id: a.id });
          }, 6000);
        }
      }
      return render();
    }
    if (m.type === 'formError') return setError(m.form, m.field, m.message);
    if (m.type === 'formDone') {
      delete ui.errors[m.form];
      if (m.form.startsWith('rename:')) ui.renaming = '';
      if (m.form === 'add') {
        ui.addOpen = false;
        ui.folderEdited = false;
        ['add-label', 'add-email', 'add-dir'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.value = '';
        });
      }
      return render();
    }
    if (m.type === 'rated') {
      // "Thanks!" replaces the card, then fades.
      ui.rated = true;
      render();
      setTimeout(() => {
        ui.rated = false;
        render();
      }, 3000);
      return;
    }
    if (m.type === 'copied') {
      ui.copied = m.id;
      render();
      clearTimeout(ui.copiedTimer);
      ui.copiedTimer = setTimeout(() => {
        ui.copied = '';
        render();
      }, 1500);
      return;
    }
    if (m.type === 'openAdd') {
      ui.addOpen = true;
      render();
      const el = document.getElementById('add-label');
      if (el) el.focus();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
