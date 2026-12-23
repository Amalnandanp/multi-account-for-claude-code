// A small Markdown formatter for files other people wrote (the SKILL.md preview in Discover skills).
// window.Markdown.html(text, esc) returns HTML. Every piece of the file goes through esc(); only this file's own tags
// are added, links can't be clicked, nothing is loaded, and HTML in the file shows as text. Things a viewer usually
// hides stay readable: comments, link and picture addresses, link titles, the words after ```.
(function () {
  'use strict';
  /** Quotes and lists inside each other, and links inside links; deeper ones show as plain text. */
  const DEPTH = 8;
  const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
  const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*))?$/;
  const RULE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
  const QUOTE = /^ {0,3}>\s?/;
  const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])(\s+|$)/;
  const DIVIDER = /^ {0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
  const LINK = /(!?)\[((?:[^[\]\\]|\\.|\[[^[\]]{0,300}\]){0,500})\]\(\s{0,9}(<[^<>\n]{0,2000}>|[^\s()<>]{0,2000}(?:\([^\s()]{0,500}\)[^\s()]{0,500}){0,3})(?:\s{1,9}("[^"]{0,500}"|'[^']{0,500}'))?\s{0,9}\)/y;
  const blank = (s) => !s.trim();
  const word = (c) => !!c && /[\p{L}\p{N}_]/u.test(c);
  const space = (c) => !c || /\s/.test(c);

  const comment = (s, esc) => `<span class="md-hidden" data-tip="A comment. Most Markdown viewers hide it.">${esc(s)}</span>`;

  /** Text inside one paragraph, heading, cell or link. */
  function inline(s, esc, depth = 0) {
    const out = [];
    const open = []; // emphasis marks still waiting for their end: { c, n, at }
    let plain = '';
    const flush = () => {
      if (plain) out.push(esc(plain));
      plain = '';
    };
    const add = (html) => {
      flush();
      out.push(html);
    };
    const tag = (c, n) => (c === '~' ? 'del' : n === 2 ? 'strong' : 'em');
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '\\' && i + 1 < s.length) {
        if (s[i + 1] === '\n') add('<br>');
        else plain += /[!-/:-@[-`{-~]/.test(s[i + 1]) ? s[i + 1] : c + s[i + 1];
        i += 2;
      } else if (c === '\n') {
        const hard = / {2,}$/.test(plain.slice(-3));
        if (hard) add('<br>');
        else plain += ' ';
        i++;
      } else if (c === '`') {
        let n = 1;
        while (s[i + n] === '`') n++;
        let end = i + n;
        for (;;) {
          end = s.indexOf('`', end);
          if (end < 0) break;
          let m = 1;
          while (s[end + m] === '`') m++;
          if (m === n) break;
          end += m;
        }
        if (end < 0) plain += s.slice(i, i + n);
        else add(`<code>${esc(s.slice(i + n, end).replace(/\n/g, ' ').replace(/^ (.*\S.*) $/, '$1'))}</code>`);
        i = end < 0 ? i + n : end + n;
      } else if (c === '<' && s.startsWith('<!--', i)) {
        const end = s.indexOf('-->', i + 4);
        const stop = end < 0 ? s.length : end + 3;
        add(comment(s.slice(i, stop), esc));
        i = stop;
      } else if ((c === '[' || (c === '!' && s[i + 1] === '[')) && depth < DEPTH) {
        LINK.lastIndex = i;
        const m = LINK.exec(s);
        if (!m) {
          plain += c;
          i++;
          continue;
        }
        const url = m[3].replace(/^<(.*)>$/, '$1');
        const where = [url, m[4]].filter(Boolean).join(' ');
        if (m[1]) add(`<span class="md-url">[Picture${m[2] ? `: ${esc(m[2])}` : ''}${where ? ` · ${esc(where)}` : ''}]</span>`);
        else if (!m[2].trim() || m[2] === where) add(`<span class="md-link">${esc(where)}</span>`);
        else add(`<span class="md-link">${inline(m[2], esc, depth + 1)}</span> <span class="md-url">(${esc(where)})</span>`);
        i += m[0].length;
      } else if (c === '*' || c === '_' || c === '~') {
        let n = 1;
        while (s[i + n] === c) n++;
        const before = s[i - 1];
        const after = s[i + n];
        const canOpen = !space(after) && (c !== '_' || !word(before));
        const canClose = !space(before) && (c !== '_' || !word(after));
        let left = n > 3 || (c === '~' && n !== 2) ? 0 : n;
        if (!left) plain += s.slice(i, i + n);
        while (left) {
          let k = -1;
          if (canClose) for (k = open.length - 1; k >= 0 && !(open[k].c === c && open[k].n <= left); k--);
          if (k >= 0) {
            const o = open[k];
            open.length = k;
            out[o.at] = `<${tag(c, o.n)}>`;
            add(`</${tag(c, o.n)}>`);
            left -= o.n;
          } else {
            const take = Math.min(2, left);
            if (canOpen && open.length < 50) {
              flush();
              open.push({ c, n: take, at: out.length });
              out.push(c.repeat(take)); // stays as typed when it never ends
            } else plain += c.repeat(take);
            left -= take;
          }
        }
        i += n;
      } else {
        plain += c;
        i++;
      }
    }
    flush();
    return out.join('');
  }

  /** The cells of a table row; a | in `code` or after \ doesn't split. */
  function cells(line) {
    const out = [''];
    let code = false;
    const s = line.trim().replace(/^\|/, '').replace(/([^\\]|^)\|$/, '$1');
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '\\' && s[i + 1] === '|') out[out.length - 1] += s[++i];
      else if (s[i] === '|' && !code) out.push('');
      else {
        if (s[i] === '`') code = !code;
        out[out.length - 1] += s[i];
      }
    }
    return out.map((x) => x.trim());
  }

  const isTable = (lines, i) => lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && lines[i + 1].includes('|') && DIVIDER.test(lines[i + 1]);
  /** True for a line that ends the paragraph before it. */
  const starts = (lines, i) => FENCE.test(lines[i]) || HEADING.test(lines[i]) || RULE.test(lines[i]) || QUOTE.test(lines[i]) || ITEM.test(lines[i]) || /^\s*<!--/.test(lines[i]) || isTable(lines, i);
  const pre = (lines, esc, label = '') => `<div class="md-code">${label ? `<span class="md-lang">${esc(label)}</span>` : ''}<pre>${esc(lines.join('\n'))}</pre></div>`;
  const heading = (n, text, esc) => `<p class="md-h md-h${n}" role="heading" aria-level="${Math.min(6, n + 3)}">${inline(text, esc)}</p>`;

  function blocks(lines, esc, depth = 0) {
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      let m;
      if (blank(line)) {
        i++;
      } else if (depth > DEPTH) {
        out.push(`<p class="md-raw">${esc(lines.slice(i).join('\n'))}</p>`);
        break;
      } else if ((m = FENCE.exec(line)) && !(m[1][0] === '`' && m[2].includes('`'))) {
        const pad = /^ */.exec(line)[0].length;
        const body = [];
        for (i++; i < lines.length; i++) {
          const end = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[i]);
          if (end && end[1][0] === m[1][0] && end[1].length >= m[1].length) break;
          body.push(lines[i].startsWith(' '.repeat(pad)) ? lines[i].slice(pad) : lines[i]);
        }
        i++;
        out.push(pre(body, esc, m[2].trim()));
      } else if (/^ {4}/.test(line)) {
        const body = [];
        for (; i < lines.length && (/^ {4}/.test(lines[i]) || blank(lines[i])); i++) body.push(lines[i].slice(4));
        while (blank(body[body.length - 1])) body.pop();
        out.push(pre(body, esc));
      } else if (/^\s*<!--/.test(line)) {
        const body = [];
        let rest = '';
        for (; i < lines.length; i++) {
          const from = body.length ? 0 : lines[i].indexOf('<!--') + 4;
          const end = lines[i].indexOf('-->', from);
          body.push(end < 0 ? lines[i] : lines[i].slice(0, end + 3));
          if (end < 0) continue;
          rest = lines[i].slice(end + 3);
          i++;
          break;
        }
        out.push(`<p class="md-raw">${comment(body.join('\n').trim(), esc)}</p>`);
        if (!blank(rest)) lines[--i] = rest.trimStart();
      } else if ((m = HEADING.exec(line))) {
        out.push(heading(m[1].length, (m[2] || '').trim().replace(/(^|\s)#+$/, ''), esc));
        i++;
      } else if (RULE.test(line)) {
        out.push('<hr>');
        i++;
      } else if (QUOTE.test(line)) {
        const body = [];
        for (; i < lines.length && !blank(lines[i]) && (QUOTE.test(lines[i]) || !starts(lines, i)); i++) body.push(lines[i].replace(QUOTE, ''));
        out.push(`<blockquote>${blocks(body, esc, depth + 1)}</blockquote>`);
      } else if ((m = ITEM.exec(line))) {
        const ordered = /\d/.test(m[2]);
        const kind = m[2].slice(-1);
        const items = [];
        while (i < lines.length && (m = ITEM.exec(lines[i])) && m[2].slice(-1) === kind && !RULE.test(lines[i])) {
          const wide = m[3].length > 4 || !m[3];
          const pad = m[1].length + m[2].length + (wide ? 1 : m[3].length);
          const body = [lines[i].slice(pad)];
          for (i++; i < lines.length; i++) {
            if (blank(lines[i])) body.push('');
            else if (/^ */.exec(lines[i])[0].length >= pad) body.push(lines[i].slice(pad));
            else if (!blank(body[body.length - 1]) && !starts(lines, i)) body.push(lines[i].trimStart()); // the same paragraph, not indented
            else break;
          }
          let box = '';
          const t = /^\[([ xX])\]\s+/.exec(body[0]);
          if (t) {
            box = `<span class="md-box" role="img" aria-label="${t[1] === ' ' ? 'Not done' : 'Done'}">${t[1] === ' ' ? '☐' : '☑'}</span> `;
            body[0] = body[0].slice(t[0].length);
          }
          const html = blocks(body, esc, depth + 1);
          items.push(`<li${box ? ' class="md-task"' : ''}>${box && html.startsWith('<p>') ? `<p>${box}${html.slice(3)}` : box + html}</li>`);
        }
        const from = ordered ? parseInt(line.trim(), 10) : 1;
        out.push(ordered ? `<ol${from === 1 ? '' : ` start="${from}"`}>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
      } else if (isTable(lines, i)) {
        const row = (l, t) => `<tr>${cells(l).map((x) => `<${t}>${inline(x, esc)}</${t}>`).join('')}</tr>`;
        const head = row(line, 'th');
        const body = [];
        for (i += 2; i < lines.length && !blank(lines[i]) && lines[i].includes('|'); i++) body.push(row(lines[i], 'td'));
        out.push(`<div class="md-table"><table><thead>${head}</thead><tbody>${body.join('')}</tbody></table></div>`);
      } else {
        const body = [line.trimStart()];
        let under = 0;
        for (i++; i < lines.length && !blank(lines[i]); i++) {
          const u = /^ {0,3}(=+|-+)\s*$/.exec(lines[i]);
          if (u) {
            under = u[1][0] === '=' ? 1 : 2;
            i++;
            break;
          }
          if (starts(lines, i)) break;
          body.push(lines[i].trimStart());
        }
        const text = body.join('\n').trimEnd();
        out.push(under ? heading(under, text, esc) : `<p>${inline(text, esc)}</p>`);
      }
    }
    return out.join('');
  }

  /** The header between the --- lines: each name with its value as typed. */
  function header(lines, esc) {
    const rows = [];
    for (const l of lines) {
      const m = /^([\w-]+):(?:\s+(.*))?$/.exec(l);
      if (m) rows.push([m[1], m[2] ? [m[2]] : []]);
      else if (!rows.length) rows.push(['', [l]]);
      else rows[rows.length - 1][1].push(l);
    }
    const out = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v.join('\n').trimEnd())}</dd>`).join('');
    return out ? `<dl class="md-head">${out}</dl>` : '';
  }

  function html(text, esc) {
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).map((l) => l.replace(/^[ \t]+/, (s) => s.replace(/\t/g, '    ')));
    const end = /^---\s*$/.test(lines[0]) ? lines.findIndex((l, i) => i && /^---\s*$/.test(l)) : -1;
    return (end > 0 ? header(lines.slice(1, end), esc) : '') + blocks(lines.slice(end > 0 ? end + 1 : 0), esc);
  }

  window.Markdown = { html };
})();
