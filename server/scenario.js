/* Performa module, Load test scenarios: the JMeter-like part of a load test.
 *  - ${variables} and functions in URLs, headers and bodies (fill)
 *  - values taken from responses: JSON path, regular expression, header, cookie (extractors)
 *  - checks on responses: status, text, JSON value, time (assertions)
 *  - a cookie jar per simulated user (newJar, storeCookies, cookieHeader)
 *  - CSV test data (parseCsv)
 *  - masking of passwords, tokens and session cookies before anything is shown or saved (maskText)
 * Pure functions, no network: server/loadtest.js sends the requests. Regular expressions written by a
 * tester run in a worker thread with a time limit (runRegex), so a pattern that backtracks for ever
 * cannot freeze the QA server for everyone. */

import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { cookieMatches, parseSetCookie } from './probe.js';

export const STEP_LIMITS = Object.freeze({ extract: 5, asserts: 5, pattern: 300, name: 60, value: 500 });
export const EXTRACT_FROM = ['json', 'regex', 'header', 'cookie'];
export const ASSERT_TYPES = ['status', 'text', 'not_text', 'json', 'max_ms'];
export const FUNCTIONS = ['__threadNum', '__iteration', '__UUID', '__time', '__Random', '__RandomString', '__urlencode'];
export const MASK = '•••';
const VAR_NAME = /^[A-Za-z_][\w.-]{0,39}$/;
const REF = /\$\{([^${}]+)\}/g; // the innermost ${...}

export const isVarName = (s) => VAR_NAME.test(s) && !String(s).startsWith('__');

/* ---------------- Variables and functions ---------------- */

const ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function valueOf(name, vars, ctx) {
  const fn = /^(__\w+)\s*(?:\(([\s\S]*)\))?$/.exec(name);
  if (!fn) return Object.hasOwn(vars, name) ? String(vars[name]) : undefined;
  const args = (fn[2] ?? '').split(',').map((a) => a.trim());
  switch (fn[1]) {
    case '__threadNum':
      return String(ctx.user ?? 1);
    case '__iteration':
      return String(ctx.iteration ?? 1);
    case '__UUID':
      return crypto.randomUUID();
    case '__time':
      return String(Date.now());
    case '__Random': {
      const lo = Math.ceil(Number(args[0]));
      const hi = Math.floor(Number(args[1]));
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) return undefined;
      return String(lo + Math.floor(Math.random() * (hi - lo + 1)));
    }
    case '__RandomString': {
      const n = Math.min(Math.max(1, Math.round(Number(args[0])) || 8), 100);
      const chars = args[1] || ALNUM;
      let s = '';
      for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)];
      return s;
    }
    case '__urlencode':
      return encodeURIComponent(fn[2] ?? '');
    default:
      return undefined;
  }
}

/** "${name}" → its value, "${__UUID()}" → a function's result, innermost first (so
 * ${__urlencode(${q})} works). A name that is not defined stays as it is, as in JMeter. */
export function fill(template, vars = {}, ctx = {}) {
  let s = String(template ?? '');
  for (let pass = 0; pass < 3 && s.includes('${'); pass++) {
    let changed = false;
    s = s.replace(REF, (all, inner) => {
      const v = valueOf(inner.trim(), vars, ctx);
      if (v === undefined) return all;
      changed = true;
      return v;
    });
    if (!changed) break;
  }
  return s;
}

/** The variables and functions a template refers to: { vars: [...], functions: [...] }. */
export function refsOf(template) {
  const vars = new Set();
  const functions = new Set();
  for (const m of String(template ?? '').matchAll(/\$\{\s*(__\w+|[A-Za-z_][\w.-]*)\s*[}(]/g)) (m[1].startsWith('__') ? functions : vars).add(m[1]);
  return { vars: [...vars], functions: [...functions] };
}

export const hasRefs = (s) => String(s ?? '').includes('${');

/* ---------------- JSON path ($.data.token, $.items[0].id, $..id, $.items[*].slug) ---------------- */

/** A JSON path as steps, or null when it is not one this tool reads. */
export function parseJsonPath(expr) {
  const s = String(expr ?? '').trim();
  if (!s.startsWith('$') || s.length > STEP_LIMITS.pattern) return null;
  const out = [];
  const part = /^(?:(\.\.?)([A-Za-z_$][\w$-]*|\*)|\[\s*(?:(-?\d+)|(\*)|'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*\])/;
  let i = 1;
  while (i < s.length) {
    const m = part.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    if (m[1]) out.push({ deep: m[1] === '..', key: m[2] });
    else if (m[3] !== undefined) out.push({ index: Number(m[3]) });
    else if (m[4]) out.push({ key: '*' });
    else out.push({ key: (m[5] ?? m[6]).replace(/\\(.)/g, '$1') });
  }
  return out;
}

/** Every value a parsed path finds in `root`. */
export function jsonPathValues(root, steps) {
  let nodes = [root];
  for (const st of steps) {
    const next = [];
    const take = (n) => {
      if (n === null || typeof n !== 'object') return;
      if (st.index !== undefined) {
        if (Array.isArray(n) && n.at(st.index) !== undefined) next.push(n.at(st.index));
      } else if (st.key === '*') next.push(...(Array.isArray(n) ? n : Object.values(n)));
      else if (Object.hasOwn(n, st.key)) next.push(n[st.key]);
    };
    if (st.deep) {
      const walk = (n, depth) => {
        if (n === null || typeof n !== 'object' || depth > 64) return;
        take(n);
        for (const v of Array.isArray(n) ? n : Object.values(n)) walk(v, depth + 1);
      };
      for (const n of nodes) walk(n, 0);
    } else for (const n of nodes) take(n);
    nodes = next.length > 10_000 ? next.slice(0, 10_000) : next;
    if (!nodes.length) break;
  }
  return nodes;
}

export const valueText = (v) => (v === null ? 'null' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** "$.status" (exists) or "$.status = ok" (equals) → { steps, expected }, or null. */
export function parseJsonCheck(text) {
  const m = /^(\$[^=]*?)\s*(?:={1,2}\s*([\s\S]*))?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const steps = parseJsonPath(m[1].trim());
  if (!steps) return null;
  const expected = m[2] === undefined ? undefined : m[2].trim().replace(/^"([\s\S]*)"$/, '$1').replace(/^'([\s\S]*)'$/, '$1');
  return { steps, expected };
}

/* ---------------- Status codes ("200", "200, 302", "2xx", "301-308") ---------------- */

export function parseStatusList(text) {
  const parts = String(text ?? '')
    .split(/[\s,|]+/)
    .filter(Boolean);
  if (!parts.length || parts.length > 10) return null;
  const out = [];
  for (const p of parts) {
    let m;
    if ((m = /^([1-5])xx$/i.exec(p))) out.push([+m[1] * 100, +m[1] * 100 + 99]);
    else if ((m = /^([1-5]\d\d)(?:-([1-5]\d\d))?$/.exec(p)) && +(m[2] || m[1]) >= +m[1]) out.push([+m[1], +(m[2] || m[1])]);
    else return null;
  }
  return out;
}

export const statusIn = (ranges, status) => ranges.some(([lo, hi]) => status >= lo && status <= hi);

/* ---------------- CSV test data ---------------- */

function splitCsv(text, delim, maxRows) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0].trim() !== '' || wasQuoted) rows.push(row);
    row = [];
    cell = '';
    wasQuoted = false;
  };
  for (let i = 0; i < text.length && rows.length <= maxRows; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = wasQuoted = true;
    else if (c === delim) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else cell += c;
  }
  if (cell !== '' || row.length) endRow();
  return rows;
}

/** CSV text with a header row → { columns, rows }; or { error: { code, params } }. The delimiter
 * (comma, semicolon or tab, as Excel writes them) is read from the header row. */
export function parseCsv(text, { maxRows = 10_000, maxColumns = 20 } = {}) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const first = s.slice(0, s.search(/\r|\n|$/));
  const counts = [',', ';', '\t'].map((d) => [d, first.split(d).length - 1]);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][1] ? counts[0][0] : ',';
  const all = splitCsv(s, delim, maxRows + 1);
  if (!all.length) return { error: { code: 'load_csv_empty', params: {} } };
  const columns = all[0].map((c) => c.trim());
  if (columns.length > maxColumns) return { error: { code: 'load_csv_too_many_columns', params: { max: maxColumns } } };
  const bad = columns.find((c) => !isVarName(c));
  if (bad !== undefined) return { error: { code: 'load_csv_bad_column', params: { name: bad.slice(0, 40) } } };
  const dup = columns.find((c, i) => columns.indexOf(c) !== i);
  if (dup) return { error: { code: 'load_csv_bad_column', params: { name: dup } } };
  const rows = all.slice(1).map((r) => columns.map((_, i) => r[i] ?? ''));
  if (!rows.length) return { error: { code: 'load_csv_empty', params: {} } };
  if (rows.length > maxRows) return { error: { code: 'load_csv_too_many_rows', params: { max: maxRows } } };
  return { columns, rows };
}

/* ---------------- Cookie jar (one per simulated user) ---------------- */

/** A jar, started from the cookies of a shared login (Playwright storageState shape). */
export function newJar(seed = []) {
  return seed.map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path || '/', secure: !!c.secure, expires: Number.isFinite(c.expires) ? c.expires : -1 }));
}

function defaultPath(pathname) {
  if (!pathname.startsWith('/')) return '/';
  const i = pathname.lastIndexOf('/');
  return i <= 0 ? '/' : pathname.slice(0, i);
}

/** Keep the Set-Cookie headers of a response from `url` (a URL), as a browser would. */
export function storeCookies(jar, setCookie, url, now = Date.now()) {
  if (!setCookie) return;
  for (const header of [].concat(setCookie)) {
    const { name, value, attrs } = parseSetCookie(header);
    if (!name) continue;
    const host = url.hostname.toLowerCase();
    let domain = host;
    if (typeof attrs.domain === 'string' && attrs.domain) {
      const d = attrs.domain.replace(/^\./, '').toLowerCase();
      if (host !== d && !host.endsWith(`.${d}`)) continue; // a cookie for another site
      domain = `.${d}`;
    }
    const path = typeof attrs.path === 'string' && attrs.path.startsWith('/') ? attrs.path : defaultPath(url.pathname);
    let expires = -1;
    if (/^-?\d+$/.test(attrs['max-age'] ?? '')) expires = now / 1000 + Number(attrs['max-age']);
    else if (typeof attrs.expires === 'string' && Number.isFinite(Date.parse(attrs.expires))) expires = Date.parse(attrs.expires) / 1000;
    const i = jar.findIndex((c) => c.name === name && c.domain === domain && c.path === path);
    if (i >= 0) jar.splice(i, 1);
    if (expires !== -1 && expires * 1000 <= now) continue; // the site deleted it
    if (jar.length >= 50) jar.shift();
    jar.push({ name, value, domain, path, secure: attrs.secure === true, expires });
  }
}

/** The Cookie header for a request to `url`, or ''. */
export function cookieHeader(jar, url) {
  return jar
    .filter((c) => cookieMatches(c, url))
    .sort((a, b) => b.path.length - a.path.length)
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
}

/** The value of cookie `name` that a request to `url` would send, URL-decoded (Laravel's
 * XSRF-TOKEN is sent back decoded in the X-XSRF-TOKEN header); undefined when there is none. */
export function cookieValue(jar, name, url) {
  const c = jar.find((x) => x.name === name && cookieMatches(x, url)) || jar.find((x) => x.name === name);
  if (!c) return undefined;
  try {
    return decodeURIComponent(c.value);
  } catch {
    return c.value;
  }
}

/* ---------------- Masking ---------------- */

const SECRET_NAME = /pass(?:word|wd|phrase)?(?![a-z])|pwd|secret|token|api[-_]?key|(?<![a-z])otp(?![a-z])|(?<![a-z])pin(?![a-z])|authori[sz]ation|session|cookie|credential|private[-_]?key/i;
const SECRET_HEADER = /authorization|cookie|token|secret|api[-_]?key|password|session|csrf|xsrf/i;
export const isSecretName = (name) => SECRET_NAME.test(String(name ?? ''));
/** Nothing but ${variables}, such as ${password} or Bearer ${token}: that says where a secret comes from, not what it is. */
export const onlyRefs = (v) => /^(?:(?:bearer|basic|token)\s+)?(?:\$\{(?:[^{}]|\{[^{}]*\})*\})+$/i.test(String(v).trim());
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};

const TAG_NAME = /\s(?:name|property)\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const TAG_VALUE = /(\s(?:value|content)\s*=\s*)(?:"[^"]+"|'[^']+')/i;

/** Values of fields named like a password, token or session in JSON, a form body, a query string or a
 * page (<input>, <meta>) → •••, unless the value is a ${variable} (a reference, not a secret). */
export function maskText(text) {
  return String(text ?? '')
    .replace(/<(?:input|meta)\s[^<>]{1,2000}>/gi, (tag) => {
      const name = TAG_NAME.exec(tag);
      return name && isSecretName(name[1] ?? name[2]) ? tag.replace(TAG_VALUE, `$1"${MASK}"`) : tag;
    })
    .replace(/("((?:[^"\\]|\\.){1,80})"\s*:\s*)("(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*)/g, (all, pre, name, v) => (isSecretName(name) && !onlyRefs(v.replace(/^"|"$/g, '')) ? `${pre}"${MASK}"` : all))
    .replace(/(^|[?&;\s])([\w.%[\]-]{1,80})=([^&;\s"<>]*)/g, (all, pre, name, v) => (v && isSecretName(safeDecode(name)) && !onlyRefs(safeDecode(v)) ? `${pre}${name}=${MASK}` : all));
}

/** Request headers with the values of secret ones (Authorization, Cookie, tokens, keys) as •••. */
export const maskHeaders = (h = {}) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, SECRET_HEADER.test(k) && !onlyRefs(String(v)) ? MASK : v]));

/** Response headers to show: Set-Cookie keeps the cookie's name and attributes, not its value. */
export function maskResponseHeaders(h = {}) {
  const out = {};
  for (const [k, v] of Object.entries(h).slice(0, 40)) {
    if (k === 'set-cookie') out[k] = [].concat(v).map((c) => String(c).replace(/^([^=;]*)=[^;]*/, `$1=${MASK}`));
    else out[k] = SECRET_HEADER.test(k) && k !== 'set-cookie' ? MASK : String(v).slice(0, 1000);
  }
  return out;
}

/** An extracted value to show: secret names masked, long values shortened. */
export const shownValue = (name, v) => (isSecretName(name) ? MASK : String(v).length > 200 ? `${String(v).slice(0, 200)}…` : String(v));

/* ---------------- Regular expressions, in a worker with a time limit ---------------- */

const WORKER_SOURCE = `
const { parentPort } = process.getBuiltinModule('node:worker_threads');
parentPort.on('message', ({ id, source, text, all }) => {
  let out = [];
  try {
    for (const m of text.matchAll(new RegExp(source, 'g'))) {
      out.push(m.length > 1 ? (m[1] ?? '') : m[0]);
      if (!all || out.length >= 1000) break;
    }
  } catch {
    out = null;
  }
  parentPort.postMessage({ id, out });
});`;

const regex = { worker: null, queue: [], busy: null, seq: 0 };

function regexWorker() {
  if (regex.worker) return regex.worker;
  const w = new Worker(WORKER_SOURCE, { eval: true });
  w.on('message', ({ id, out }) => {
    const b = regex.busy;
    if (!b || b.id !== id) return;
    clearTimeout(b.timer);
    regex.busy = null;
    b.resolve({ matches: out || [], error: out === null });
    pump();
  });
  w.on('error', () => restart({ error: true }));
  w.unref(); // after the listeners, which would ref it again: never keeps the server running
  regex.worker = w;
  return w;
}

function restart(result) {
  const b = regex.busy;
  regex.busy = null;
  const w = regex.worker;
  regex.worker = null;
  w?.terminate().catch(() => {});
  if (b) {
    clearTimeout(b.timer);
    b.resolve({ matches: [], ...result });
  }
  pump();
}

function pump() {
  if (regex.busy || !regex.queue.length) return;
  const job = regex.queue.shift();
  const id = ++regex.seq;
  regex.busy = { id, resolve: job.resolve, timer: setTimeout(() => restart({ timeout: true }), job.timeoutMs) };
  regexWorker().postMessage({ id, source: job.source, text: job.text, all: job.all });
}

/** The matches of `source` in `text` (group 1 when the pattern has one, else the whole match):
 * { matches, timeout?, error? }. The first match only unless `all`. Never throws. */
export function runRegex({ source, text, all = false, timeoutMs = 500 }) {
  return new Promise((resolve) => {
    regex.queue.push({ source, text: String(text ?? ''), all, timeoutMs, resolve });
    pump();
  });
}
