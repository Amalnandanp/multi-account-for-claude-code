// Connectors (MCP servers) of one account, as `claude mcp list` prints them. parseList() turns that text, which is
// written for people, into { name, group, transport, status, reason, service?, open? }. Addresses, commands, arguments and error text can
// hold secrets, so they are only used to find the parts of a line and are never part of the result.
//
// Lines look like `<name>: <address or command> (HTTP) - <mark> <status>`:
//   claude.ai Gmail: https://… - ✔ Connected
//   plugin:design:google calendar:  (HTTP) - - Not configured
//   my-tool: node server.js --x - - Not checked (folder not trusted; run `claude` here)
// Names may hold colons and spaces, and a command may hold ` - ` or a line break.
'use strict';

const stripAnsi = (t) => String(t).replace(/\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g, '').replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');

/**
 * Names that may be passed to `claude mcp …`: they start with a letter, digit or underscore (never an option) and hold
 * nothing a Windows command line would read as more than text. Others are listed without a button.
 */
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9 ._:-]{0,199}$/;

/** Statuses at the end of a line, most specific first. The last ` - ` before one ends the command. */
const MARK = String.raw` - (?:\S{1,3} )?`;
const STATUSES = [
  ['partial', /Connected · tools fetch failed/],
  ['connected', /Connected/],
  ['needs-auth', /Needs authentication/],
  ['not-configured', /Not configured/],
  ['not-checked', /Not checked(?: \(.*\))?/],
  ['pending', /Pending approval(?: \(.*\))?/],
  ['disabled', /Disabled(?: for this project)?(?: \(.*\))?/],
].map(([id, re]) => [id, new RegExp(`^(.*)${MARK}${re.source}\\s*$`, 's')]);
const FAILED = new RegExp(`^(.*)${MARK}Failed to connect(?: — (.*))?\\s*$`, 's');
/** Error codes of `Failed to connect — CODE: text`; only a code known here is kept, never the text. */
const FAIL_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ENOENT', 'CONNECTION_CLOSED']);

/** { head, status, reason } of a whole line, or null when it has no status this version knows. */
function readStatus(line) {
  for (const [status, re] of STATUSES) {
    const m = re.exec(line);
    // Not configured and Not checked have `-` as their mark, which the head then still ends with.
    if (m) return { head: m[1].replace(/ -$/, ''), status, reason: '' };
  }
  const f = FAILED.exec(line);
  if (!f) return null;
  const code = (/^([A-Z_]+)\b/.exec(f[2] || '') || [])[1];
  const reason = FAIL_CODES.has(code) ? code : /^MCP endpoint not found/.test(f[2] || '') ? 'NOT_FOUND' : '';
  return { head: f[1], status: 'failed', reason };
}

/** Services known by the domain of their address. Only the service's name leaves this file, never the address. */
const SERVICES = {
  'airtable.com': 'airtable',
  'asana.com': 'asana',
  'atlassian.com': 'atlassian',
  'box.com': 'box',
  'canva.com': 'canva',
  'clickup.com': 'clickup',
  'cloudflare.com': 'cloudflare',
  'exa.ai': 'exa',
  'figma.com': 'figma',
  'githubcopilot.com': 'github',
  'gitlab.com': 'gitlab',
  'hubspot.com': 'hubspot',
  'intercom.com': 'intercom',
  'linear.app': 'linear',
  'monday.com': 'monday.com',
  'notion.com': 'notion',
  'paypal.com': 'paypal',
  'sentry.dev': 'sentry',
  'slack.com': 'slack',
  'stripe.com': 'stripe',
  'supabase.com': 'supabase',
  'vercel.com': 'vercel',
  'webflow.com': 'webflow',
  'zapier.com': 'zapier',
};
/** The domain (`example.com`) of an https address, or ''. */
function domainOf(address) {
  try {
    const u = new URL(address);
    return u.protocol === 'https:' ? u.hostname.split('.').slice(-2).join('.') : '';
  } catch {
    return '';
  }
}
function serviceOf(address) {
  const domain = domainOf(address);
  const google = domain === 'googleapis.com' && /^https:\/\/(gmail|calendar|docs|drive|sheets|slides)mcp\./i.exec(address);
  if (google) return google[1].toLowerCase() === 'gmail' ? 'gmail' : `google ${google[1].toLowerCase()}`;
  return Object.prototype.hasOwnProperty.call(SERVICES, domain) ? SERVICES[domain] : '';
}

/** The name a line starts with, or ''. claude.ai names are free text, so theirs ends at the address. */
function readName(line) {
  const web = /^(claude\.ai .+?): +https?:\/\//.exec(line);
  if (web) return web[1];
  const m = /^(plugin:[^:\s]+:.+?|[^\s:][^:]*?): /.exec(line);
  return m && m[1].length <= 200 ? m[1] : '';
}

const groupOf = (name) => (name.startsWith('claude.ai ') ? 'claudeai' : /^plugin:[^:]+:./.test(name) ? 'plugin' : 'added');

/**
 * Reads the output of `claude mcp list`.
 * @returns {{ ok: boolean, servers: Array<{name: string, group: string, transport: string, status: string, reason: string}>, unread: number }}
 *   ok is false when the text isn't an answer this version understands; unread counts entries that couldn't be read.
 */
function parseList(output) {
  const text = stripAnsi(output);
  const none = /^No MCP servers configured/m.test(text);
  const servers = [];
  let unread = 0;
  /** An entry whose status hasn't come yet: a command can run over several lines. */
  let open = '';
  const add = (line, found) => {
    const name = readName(line);
    // Without a status it may be a message, not an entry: it needs a connector's kind of name and a ` - `.
    if (!name || (!found && (!line.includes(' - ') || (groupOf(name) === 'added' && /\s/.test(name))))) {
      if (found || (name && groupOf(name) !== 'added')) unread++;
      return;
    }
    // A project's own servers come only from the folder the list ran in, which is empty: never one of the account's.
    if (found && found.status === 'pending') return;
    const t = found && /\((HTTP|SSE|WS|WebSocket)\)\s*$/i.exec(found.head);
    const group = groupOf(name);
    const transport = t || group === 'claudeai' ? 'web' : found ? 'local' : '';
    const address = found && transport === 'web' ? found.head.slice(name.length + 1, t ? t.index : undefined).trim() : '';
    const service = t && group !== 'claudeai' ? serviceOf(address) : '';
    // Google's servers answer without a sign-in, so `Connected` only says that they were reached.
    const open = !!found && found.status === 'connected' && domainOf(address) === 'googleapis.com';
    if (!servers.some((s) => s.name === name)) servers.push({ name, group, transport, status: found ? found.status : 'unknown', reason: found ? found.reason : '', ...(service && { service }), ...(open && { open }) });
  };
  for (const line of text.split('\n')) {
    if (/^MCP config diagnostics/.test(line)) break;
    if (/^(Checking MCP server|No MCP servers configured)/.test(line)) continue;
    if (!open && !line.trim()) continue;
    const alone = readStatus(line);
    if (open && alone && readName(line)) {
      // A complete entry follows one that never got a status.
      add(open, null);
      open = '';
    }
    const whole = open ? `${open}\n${line}` : line;
    const found = open ? readStatus(whole) : alone;
    if (found) {
      add(whole, found);
      open = '';
    } else if (open && line.trim() && !readName(line)) open = whole;
    else if (line.trim()) {
      if (open) add(open, null);
      // Only text that starts like an entry is one; anything else is a message.
      open = readName(line) ? line : '';
    }
  }
  if (open) add(open, null);
  return { ok: none || servers.length > 0, servers, unread };
}

/** Names whose usual spelling isn't just a capital first letter. */
const SPELLED = { github: 'GitHub', gitlab: 'GitLab', hubspot: 'HubSpot', clickup: 'ClickUp', bigquery: 'BigQuery', mongodb: 'MongoDB', docs: 'Docs' };
const words = (t) =>
  /[A-Z]/.test(t)
    ? t
    : t
        .split(/[\s_-]+/)
        .filter(Boolean)
        .map((w) => SPELLED[w] || w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

/** The name people know, and the plugin it comes from. A name someone typed themselves stays as it is. */
function readable(name) {
  const group = groupOf(name);
  if (group === 'claudeai') return { title: name.slice('claude.ai '.length), plugin: '' };
  if (group === 'added') return { title: name, plugin: '' };
  const [, plugin, server] = /^plugin:([^:]+):(.+)$/s.exec(name);
  return { title: words(server), plugin };
}

module.exports = { parseList, readable, words, groupOf, stripAnsi, SAFE_NAME, serviceOf };
