// Accounts sidebar. Renders the state sent by src/extension.js and sends user actions back.
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');

  let state = { accounts: [], pinned: false };
  const ui = Object.assign({ renaming: '', addOpen: false, folderEdited: false, errors: {} }, vscode.getState() || {});
  ui.errors = {};

  const esc = (v) =>
    String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const icon = (name, extra = '') => `<span class="codicon codicon-${name} ${extra}" aria-hidden="true"></span>`;
  const iconBtn = (action, id, name, label, cls = '') =>
    `<button type="button" class="icon-btn ${cls}" data-action="${action}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(name)}</button>`;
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
  const methodSelect = (id) => `
    <select id="${id}">
      <option value="claudeai">Claude subscription (Pro, Max, Team, Enterprise)</option>
      <option value="console">Anthropic Console (API billing)</option>
      <option value="sso">Single sign-on (SSO)</option>
    </select>`;

  // ---------- rendering ----------

  function statusIcon(a) {
    if (a.pending) return icon('loading', 'codicon-modifier-spin');
    if (a.duplicateOf) return icon('error');
    if (a.active) return icon('pass-filled');
    if (!a.signedIn) return icon('circle-large-outline');
    return icon('account');
  }

  function statusText(a) {
    if (a.duplicateOf) return 'Duplicate';
    if (a.active) return state.pinned ? 'Active, pinned to this project' : 'Active';
    return a.signedIn ? 'Signed in' : 'Not signed in';
  }

  function actions(a) {
    if (a.pending) return '';
    const b = [];
    if (!a.active && !a.duplicateOf) b.push(iconBtn('use', a.id, 'check', `Use ${a.label}`));
    b.push(iconBtn('startRename', a.id, 'edit', `Rename ${a.label}`));
    if (a.signedIn) b.push(iconBtn('signOut', a.id, 'sign-out', `Sign out of ${a.label}`));
    b.push(iconBtn('reveal', a.id, 'folder-opened', `Open folder ${a.folder}`));
    if (!a.active) b.push(iconBtn('remove', a.id, 'trash', `Remove ${a.label}`, 'danger'));
    return `<div class="actions" role="toolbar" aria-label="Actions for ${esc(a.label)}">${b.join('')}</div>`;
  }

  function header(a) {
    if (ui.renaming === a.id) {
      const form = `rename:${a.id}`;
      return `
        <form class="rename" data-form="rename" data-id="${esc(a.id)}">
          <label class="sr" for="rn-${esc(a.id)}">Account name</label>
          <input id="rn-${esc(a.id)}" value="${esc(a.label)}" maxlength="40" ${invalid(form, 'label')} autocomplete="off">
          ${iconBtn('saveRename', a.id, 'check', 'Save name')}
          ${iconBtn('cancelRename', a.id, 'close', 'Cancel')}
          <p class="err" role="alert">${err(form, 'label')}</p>
        </form>`;
    }
    const pin = a.active && state.pinned ? icon('pinned', 'pin') : '';
    const plan = a.plan ? `<span class="tag">${esc(a.plan)}</span>` : '';
    return `<div class="line1"><span class="name" title="${esc(a.folder)}">${esc(a.label)}</span>${plan}${pin}</div>`;
  }

  function details(a) {
    if (ui.renaming === a.id) return '';
    if (!a.signedIn) return `<div class="sub warn">Not signed in</div>`;
    const line = (name, text, label) =>
      `<div class="sub" title="${esc(label)}: ${esc(text)}">${icon(name)}<span class="sub-text">${esc(text)}</span></div>`;
    return line('mail', a.email, 'Email') + (a.org ? line('organization', a.org, 'Organization') : '');
  }

  function notice(a) {
    if (!a.notice || a.pending) return '';
    const error = a.notice.kind === 'error';
    return `
      <div class="notice ${error ? 'error' : 'ok'}" role="${error ? 'alert' : 'status'}">
        ${icon(error ? 'error' : 'pass')}
        <p>${esc(a.notice.text)}</p>
        ${iconBtn('dismiss', a.id, 'close', 'Dismiss')}
      </div>`;
  }

  function panel(a) {
    const body = panelBody(a);
    const n = notice(a);
    return body || n ? `<div class="panel">${n}${body}</div>` : '';
  }

  /** Sign-in in progress: the link the CLI printed, with open and copy, and a box for the code. */
  function loginPanel(a) {
    const id = esc(a.id);
    const cancel = `<button type="button" class="btn secondary" data-action="cancel" data-id="${id}">Cancel</button>`;
    if (!a.loginUrl) {
      return `<div class="login"><p class="muted">${icon('loading', 'codicon-modifier-spin')} Starting sign-in…</p><div class="btns">${cancel}</div></div>`;
    }
    const form = `code:${a.id}`;
    const copied = ui.copied === a.id;
    const codeArea = a.codeSent
      ? `<p class="muted">${icon('loading', 'codicon-modifier-spin')} Checking the code…</p>`
      : `
        <form class="code-form" data-form="code" data-id="${id}">
          <label for="code-${id}">If the browser shows a code, paste it here</label>
          <div class="code-row">
            <input id="code-${id}" autocomplete="off" spellcheck="false" placeholder="Paste code" ${invalid(form, 'code')}>
            <button type="submit" class="btn">Continue</button>
          </div>
          <p class="err" role="alert">${err(form, 'code') || esc(a.loginError)}</p>
        </form>`;
    return `
      <div class="login">
        <p>Sign in in the browser window that opened. ${a.isNew ? 'The account is added and named when you finish.' : 'This updates by itself when you finish.'}</p>
        <div class="url-row">
          <span class="url" title="${esc(a.loginUrl)}">${esc(a.loginUrl.replace(/^https:\/\//, ''))}</span>
          ${iconBtn('openUrl', a.id, 'link-external', 'Open sign-in page again')}
          ${iconBtn('copyUrl', a.id, copied ? 'check' : 'copy', copied ? 'Link copied' : 'Copy sign-in link')}
        </div>
        ${codeArea}
        <div class="btns">${cancel}</div>
      </div>`;
  }

  /** A warning across the top when Claude Code is missing or too old. */
  function depsBanner() {
    const d = state.deps;
    if (!d || !d.checked) return '';
    const recheck = `<button type="button" class="btn secondary" data-action="recheck">Check again</button>`;
    if (!d.cli) {
      const fix = d.extension
        ? `<button type="button" class="btn" data-action="openClaudePathSetting">Set path</button>`
        : `<button type="button" class="btn" data-action="installClaude">${icon('extensions')}Install Claude Code</button>`;
      const text = d.extension
        ? 'The claude command was not found, so accounts cannot sign in. Set its path in Settings.'
        : 'Claude Code is not installed. Signing in and switching accounts need it. The extension includes everything required.';
      return `<div class="banner error" role="alert">${icon('error')}<div><p>${text}</p><div class="btns">${fix}${recheck}</div></div></div>`;
    }
    if (!d.authOk) {
      return `<div class="banner warn" role="alert">${icon('warning')}<div><p>Claude Code ${esc(d.version)} is too old to sign in from here. Update it (run <code>claude update</code>, or update the extension), then check again.</p><div class="btns">${recheck}</div></div></div>`;
    }
    if (!d.extension) {
      return `<div class="banner warn" role="status">${icon('warning')}<div><p>The Claude Code extension is not installed, so switching only changes the account in terminals.</p><div class="btns"><button type="button" class="btn" data-action="installClaude">${icon('extensions')}Install Claude Code</button></div></div></div>`;
    }
    return '';
  }

  const cliReady = () => !state.deps || !state.deps.checked || (state.deps.cli && state.deps.authOk);

  function panelBody(a) {
    if (a.pending === 'login') {
      return loginPanel(a);
    }
    if (a.pending === 'logout') {
      return `<div><p class="muted">Signing out…</p></div>`;
    }
    if (a.duplicateOf) {
      return `
        <div>
          <div class="notice error">${icon('error')}<p>Same email as <strong>${esc(a.duplicateOf)}</strong>. A Claude account can be connected only once. Sign this one out or remove it.</p></div>
          <div class="btns">
            <button type="button" class="btn" data-action="signOut" data-id="${esc(a.id)}">${icon('sign-out')}Sign out</button>
            <button type="button" class="btn secondary" data-action="remove" data-id="${esc(a.id)}">${icon('trash')}Remove</button>
          </div>
        </div>`;
    }
    if (!a.signedIn) {
      const form = `signin:${a.id}`;
      return `
        <div>
          <form data-form="signin" data-id="${esc(a.id)}">
            <div class="field">
              <label for="si-email-${esc(a.id)}">Email <span class="opt">(optional)</span></label>
              <input id="si-email-${esc(a.id)}" type="email" placeholder="name@example.com" autocomplete="email" ${invalid(form, 'email')}>
              <p class="err" role="alert">${err(form, 'email')}</p>
            </div>
            <div class="field">
              <label for="si-method-${esc(a.id)}">Sign in with</label>
              ${methodSelect(`si-method-${esc(a.id)}`)}
            </div>
            <div class="btns"><button type="submit" class="btn" ${cliReady() ? '' : 'disabled'}>${icon('sign-in')}Sign in</button></div>
          </form>
        </div>`;
    }
    return '';
  }

  function account(a) {
    const cls = ['acct', a.active && 'active', a.duplicateOf && 'dup', !a.signedIn && 'signedout'].filter(Boolean).join(' ');
    return `
      <li class="${cls}" aria-label="${esc(a.label)}, ${esc(statusText(a))}">
        <div class="row">
          <span class="status" title="${esc(statusText(a))}">${statusIcon(a)}</span>
          <div class="text">${header(a)}${details(a)}</div>
          ${ui.renaming === a.id ? '' : actions(a)}
        </div>
        ${panel(a)}
      </li>`;
  }

  function addSection() {
    if (!ui.addOpen) {
      const adding = state.accounts.some((a) => a.isNew && a.pending);
      return `
        <div class="add">
          <button type="button" class="btn wide" data-action="quickAdd" ${adding || !cliReady() ? 'disabled' : ''}>${icon('add')}Add account</button>
          <p class="hint">Opens your browser to sign in. The account is named after it.
            <button type="button" class="link" data-action="openAdd">More options</button></p>
        </div>`;
    }
    const cancel = `<button type="button" class="btn secondary" data-action="closeAdd">Cancel</button>`;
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
            <button type="submit" class="btn">${icon('sign-in')}Add and sign in</button>
            ${cancel}
          </div>
        </form>
      </section>`;
  }

  /** Re-renders while keeping typed values, focus and caret, so refreshes never lose input. */
  function render() {
    const values = {};
    app.querySelectorAll('input[id], select[id]').forEach((el) => (values[el.id] = el.value));
    const focused = document.activeElement && document.activeElement.id;
    const caret = focused && document.activeElement.selectionStart;

    if (ui.renaming && !state.accounts.some((a) => a.id === ui.renaming)) ui.renaming = '';
    app.innerHTML = `${depsBanner()}<ul class="list" aria-label="Claude accounts">${state.accounts.map(account).join('')}</ul>${addSection()}`;

    for (const [id, v] of Object.entries(values)) {
      const el = document.getElementById(id);
      if (el) el.value = v;
    }
    if (focused) {
      const el = document.getElementById(focused);
      if (el) {
        el.focus();
        if (typeof caret === 'number' && el.setSelectionRange && el.type !== 'email') el.setSelectionRange(caret, caret);
      }
    }
    vscode.setState({ addOpen: ui.addOpen, folderEdited: ui.folderEdited });
  }

  function setError(form, field, message) {
    ui.errors[form] = { field, message };
    render();
    const el = app.querySelector('[aria-invalid="true"]');
    if (el) el.focus();
  }

  // ---------- events ----------

  app.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    switch (action) {
      case 'startRename':
        ui.renaming = id;
        delete ui.errors[`rename:${id}`];
        render();
        {
          const el = document.getElementById(`rn-${id}`);
          if (el) { el.focus(); el.select(); }
        }
        return;
      case 'cancelRename':
        ui.renaming = '';
        delete ui.errors[`rename:${id}`];
        return render();
      case 'saveRename':
        return submitRename(id);
      case 'openAdd':
        ui.addOpen = true;
        render();
        return document.getElementById('add-label').focus();
      case 'closeAdd':
        ui.addOpen = false;
        ui.folderEdited = false;
        delete ui.errors.add;
        return render();
      default:
        vscode.postMessage({ type: action, id });
    }
  });

  app.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target;
    const id = form.dataset.id;
    if (form.dataset.form === 'rename') return submitRename(id);
    if (form.dataset.form === 'code') {
      const code = document.getElementById(`code-${id}`).value.trim();
      if (!code) return setError(`code:${id}`, 'code', 'Paste the code from the browser');
      delete ui.errors[`code:${id}`];
      return vscode.postMessage({ type: 'submitCode', id, code });
    }
    if (form.dataset.form === 'signin') {
      const email = document.getElementById(`si-email-${id}`).value.trim();
      const key = `signin:${id}`;
      if (email && !EMAIL_RE.test(email)) return setError(key, 'email', 'Enter a valid email address');
      const owner = email && emailOwner(email, id);
      if (owner) return setError(key, 'email', `Already connected as "${owner.label}"`);
      delete ui.errors[key];
      return vscode.postMessage({ type: 'signIn', id, email, method: document.getElementById(`si-method-${id}`).value });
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
    // Clear a field's error as soon as the user edits it.
    if (el.getAttribute('aria-invalid') === 'true') {
      el.removeAttribute('aria-invalid');
      const msg = el.parentElement.querySelector('.err');
      if (msg) msg.textContent = '';
      for (const k of Object.keys(ui.errors)) delete ui.errors[k];
    }
  });

  app.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (e.target.id && e.target.id.startsWith('rn-')) {
      ui.renaming = '';
      render();
    }
  });

  function submitRename(id) {
    const el = document.getElementById(`rn-${id}`);
    const label = el ? el.value.trim() : '';
    if (!label) return setError(`rename:${id}`, 'label', 'Enter a name');
    vscode.postMessage({ type: 'rename', id, label });
  }

  window.addEventListener('message', ({ data: m }) => {
    if (m.type === 'state') {
      state = m;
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
