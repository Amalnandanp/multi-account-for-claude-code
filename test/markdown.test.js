// The SKILL.md preview (media/markdown.js): what it formats, that nothing from the file becomes HTML or a link, that
// nothing in the file is lost, and that hostile files don't make it slow. Run: npm test
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'media', 'markdown.js'), 'utf8'), sandbox);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const md = (s) => sandbox.window.Markdown.html(s, esc);
const is = (s, html) => assert.strictEqual(md(s), html, s);
const has = (s, ...parts) => parts.forEach((p) => assert(md(s).includes(p), `${s}\n→ ${md(s)}\nmissing ${p}`));

// ---------- formatting ----------
has('# One\n\nTwo\n---\n### Three ###', 'md-h1" role="heading" aria-level="4">One</p>', 'md-h2" role="heading" aria-level="5">Two</p>', '>Three</p>');
is('a **b** _c_ ***d*** ~~e~~ `f*g*`', '<p>a <strong>b</strong> <em>c</em> <em><strong>d</strong></em> <del>e</del> <code>f*g*</code></p>'.replace('<em><strong>d</strong></em>', '<strong><em>d</em></strong>'));
is('snake_case_name 2 * 3 * 4 **open', '<p>snake_case_name 2 * 3 * 4 **open</p>');
is('**`a`: b**', '<p><strong><code>a</code>: b</strong></p>');
is('\\*a\\* C:\\dir', '<p>*a* C:\\dir</p>');
is('one\ntwo  \nthree', '<p>one two  <br>three</p>');
is('- a\n- b\n  - c\n\n1. x\n2. y', '<ul><li><p>a</p></li><li><p>b</p><ul><li><p>c</p></li></ul></li></ul><ol><li><p>x</p></li><li><p>y</p></li></ol>');
has('3. x\n   ```sh\n   run\n   ```\n4. y', '<ol start="3">', '<span class="md-lang">sh</span><pre>run</pre>', '<li><p>y</p></li></ol>');
has('- [ ] a\n- [x] b', '☐</span> a', '☑</span> b');
is('> a\n> - b', '<blockquote><p>a</p><ul><li><p>b</p></li></ul></blockquote>');
is('***', '<hr>');
has('| A | B |\n|---|:-:|\n| `x|y` | b | extra |\n\nafter', '<th>A</th><th>B</th>', '<td><code>x|y</code></td><td>b</td><td>extra</td>', '<p>after</p>');
has('````md\n```\nin\n```\n````', '<pre>```\nin\n```</pre>');
has('text\n\n\tindented <b>', '<pre>indented &lt;b&gt;</pre>');
has('---\nname: x\ndescription: >\n  long\n  text\n---\n# T', '<dl class="md-head"><dt>name</dt><dd>x</dd><dt>description</dt><dd>&gt;\n  long\n  text</dd></dl>', '>T</p>');
has('---\r\nname: x\r\n---\r\nbody\r\n', '<dt>name</dt><dd>x</dd>', '<p>body</p>');
is('', '');
console.log('PASS headings, lists, tables, quotes, code, emphasis and the header are formatted');

// ---------- nothing hidden, nothing active ----------
has('a <!-- secret --> b', 'md-hidden', '&lt;!-- secret --&gt;');
has('<!-- one\n\n# two\n-->after', '&lt;!-- one\n\n# two\n--&gt;', '<p>after</p>');
has('<!-- never closed\n\nx', 'never closed\n\nx');
has('[docs](https://a.example/x_(y) "do this")', '<span class="md-link">docs</span>', '(https://a.example/x_(y) &quot;do this&quot;)');
has('![pic](https://a.example/p.png)', '[Picture: pic · https://a.example/p.png]');
has('[![b](i.svg)](https://a.example)', '[Picture: b · i.svg]', '(https://a.example)');
has('[](https://a.example)', 'https://a.example');
has('[x]: https://a.example "hidden"', '[x]: https://a.example &quot;hidden&quot;');
has('```sh do this\nx\n```', 'sh do this');
const evil = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '[a](javascript:alert(1))', '[a](<" onclick="x>)', '`<b>`', '# <i>', '| <u> |\n|---|\n| <s> |', '```"><script>\n</pre><script>\n```', '---\n"><b>: x\nname: <b>\n---\n'];
const TAGS = /^(?:p|ul|ol|li|dl|dt|dd|em|strong|del|code|pre|br|hr|blockquote|table|thead|tbody|tr|th|td|div|span)$/;
const safe = (html) => {
  for (const [, name, attrs] of html.matchAll(/<\/?([a-z]*)([^>]*)>/g)) {
    assert(TAGS.test(name), `<${name}> in ${html}`);
    assert(/^(?: (?:class="md-[a-z0-9 -]+"|role="(?:heading|img)"|aria-level="\d"|aria-label="(?:Not done|Done)"|data-tip="[^"<>]+"|start="\d+"))*$/.test(attrs), attrs);
  }
};
evil.forEach((s) => safe(md(s)));
// Random files: only our own tags, properly nested, and every word still there.
const bits = ['# ', '- ', '1. ', '> ', '```', '`', '**', '*', '_', '~~', '[', '](', ')', '![', '<!--', '-->', '<b>', '|', '|---|', '\n', '\n\n', '    ', '  ', '---\n', '===\n', '\\', '"', '\t', '- [ ] '];
let seed = 7;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
for (let i = 0; i < 20000; i++) {
  let s = '';
  const words = [];
  for (let k = 0; k < 14; k++) {
    s += bits[rnd(bits.length)];
    if (rnd(2)) s += words[words.push(`w${k}q`) - 1];
  }
  const html = md(s);
  safe(html);
  const stack = [];
  for (const [t, end, name] of html.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) {
    if (/^<(br|hr)/.test(t)) continue;
    if (!end) stack.push(name);
    else assert.strictEqual(stack.pop(), name, `${JSON.stringify(s)}\n${html}`);
  }
  assert(!stack.length, JSON.stringify(s));
  for (const w of words) assert(html.includes(w), `${w} lost from ${JSON.stringify(s)}\n${html}`);
}
console.log('PASS comments and addresses stay readable, HTML never runs, no word is lost');

// ---------- hostile files ----------
for (const s of ['[', '![', '[a](', '[a [b] ', '`', '` `` ', '*', '**a ', '*a_b ', '> ', '- ', '<!--', '|', '|-', '\\', '(', '[](', '[a](b ', '- - ', '# ', '   ', '-\n', '- a\n', '> a\n', '| a |\n|---|\n', '```\n', '<!-- -->', '<!-- -->\n', ' -', '_ _ ']) {
  const t = Date.now();
  safe(md(s.repeat(Math.ceil(40000 / s.length))));
  const ms = Date.now() - t;
  assert(ms < 1500, `${JSON.stringify(s)} took ${ms} ms`);
}
let deep = '';
for (let i = 0; i < 280; i++) deep += `${'  '.repeat(i)}- a\n`;
safe(md(deep));
console.log('PASS repeated and deeply nested marks stay fast\nall passed');
