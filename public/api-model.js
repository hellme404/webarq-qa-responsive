/* API Testing module, without any page: what a request is, {{variables}}, the query parameters that
 * follow the address (and the other way round), and turning an edited request into the one that is sent.
 * Used by the pages (api-*.js) and by the unit tests. */

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const BODY_MODES = ['none', 'form', 'urlencoded', 'raw', 'file', 'graphql'];
export const RAW_LANGS = ['json', 'text', 'xml', 'html', 'javascript'];
export const AUTH_TYPES = ['inherit', 'none', 'bearer', 'basic', 'apikey'];
const RAW_TYPE = { json: 'application/json', text: 'text/plain', xml: 'application/xml', html: 'text/html', javascript: 'application/javascript' };
export const USER_AGENT = 'WEBARQ-QA-API/1.0';

export const emptyRow = () => ({ on: true, key: '', value: '', desc: '' });
export const emptyBody = () => ({ mode: 'none', raw: '', lang: 'json', urlencoded: [], form: [], file: '', graphql: { query: '', variables: '' } });

export function blankRequest(over = {}) {
  return { type: 'request', name: '', docs: '', method: 'GET', url: '', params: [], pathVars: [], headers: [], auth: { type: 'inherit' }, body: emptyBody(), scripts: { pre: '', test: '' }, settings: {}, examples: [], ...over };
}

/** A row the tester filled in (the empty last row of a table is not one). */
export const used = (r) => !!(r.key || r.value || r.desc || r.file);

/* ---------------- Variables ---------------- */

const VAR = /\{\{\s*([^{}]+?)\s*\}\}/g;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const int = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const chars = (n, set = 'abcdefghijklmnopqrstuvwxyz0123456789') => Array.from({ length: n }, () => set[int(0, set.length - 1)]).join('');
const FIRST = ['Adi', 'Ayu', 'Bayu', 'Citra', 'Dewi', 'Eka', 'Fajar', 'Gita', 'Hana', 'Indra', 'Joko', 'Kartika', 'Lestari', 'Maya', 'Nanda', 'Putri', 'Rizky', 'Sari', 'Tono', 'Wulan'];
const LAST = ['Halim', 'Hidayat', 'Kusuma', 'Lestari', 'Nugroho', 'Pratama', 'Purnama', 'Santoso', 'Saputra', 'Setiawan', 'Siregar', 'Utami', 'Wibowo', 'Wijaya'];
const WORDS = ['alpha', 'bravo', 'cabin', 'delta', 'ember', 'forest', 'garden', 'harbor', 'island', 'jungle', 'lagoon', 'meadow', 'ocean', 'pebble', 'river', 'summit', 'timber', 'valley'];

function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID(); // only on https and localhost
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Postman's dynamic variables: a new value every time a request is sent. */
export const DYNAMIC = {
  $guid: uuid,
  $randomUUID: uuid,
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(int(0, 1000)),
  $randomBoolean: () => String(Math.random() < 0.5),
  $randomAlphaNumeric: () => chars(1),
  $randomFirstName: () => pick(FIRST),
  $randomLastName: () => pick(LAST),
  $randomFullName: () => `${pick(FIRST)} ${pick(LAST)}`,
  $randomUserName: () => `${pick(FIRST).toLowerCase()}${int(10, 9999)}`,
  $randomEmail: () => `${pick(FIRST).toLowerCase()}.${chars(6)}@example.com`,
  $randomPassword: () => `${chars(10)}A1!`,
  $randomPhoneNumber: () => `08${int(11, 99)}${chars(8, '0123456789')}`,
  $randomWord: () => pick(WORDS),
  $randomWords: () => [pick(WORDS), pick(WORDS), pick(WORDS)].join(' '),
  $randomLoremSentence: () => `${Array.from({ length: 8 }, () => pick(WORDS)).join(' ')}.`,
  $randomPrice: () => `${int(1, 999)}.${chars(2, '0123456789')}`,
  $randomIP: () => [int(1, 223), int(0, 255), int(0, 255), int(1, 254)].join('.'),
  $randomUrl: () => `https://${pick(WORDS)}.example.com`,
};

/**
 * Looks a variable up, nearest scope first: { value, scope } or undefined.
 * @param {{ name: string, vars: Record<string, string> }[]} scopes
 */
export const lookup = (scopes) => (key) => {
  for (const s of scopes) if (Object.hasOwn(s.vars, key)) return { value: String(s.vars[key]), scope: s.name };
  return undefined;
};

/** Every {{name}} in `text` replaced; a value may contain variables itself. Unknown names stay. */
export function fillVars(text, get) {
  let s = String(text ?? '');
  for (let pass = 0; pass < 8 && s.includes('{{'); pass++) {
    let changed = false;
    s = s.replace(VAR, (all, name) => {
      const v = name.startsWith('$') && Object.hasOwn(DYNAMIC, name) ? { value: DYNAMIC[name]() } : get(name);
      if (!v || v.value === all) return all;
      changed = true;
      return v.value;
    });
    if (!changed) break;
  }
  return s;
}

/** Names of the variables in `text`. */
export const varsIn = (text) => [...new Set([...String(text ?? '').matchAll(VAR)].map((m) => m[1]))];

/* ---------------- Address and parameters ---------------- */

/** An address as { base, query, hash }; `query` is null without "?". A "?" inside {{ }} does not count. */
export function splitUrl(url) {
  const hidden = String(url ?? '').replace(/\{\{[^{}]*\}\}/g, (m) => '_'.repeat(m.length));
  const h = hidden.indexOf('#');
  const end = h < 0 ? hidden.length : h;
  const q = hidden.slice(0, end).indexOf('?');
  return { base: url.slice(0, q < 0 ? end : q), query: q < 0 ? null : url.slice(q + 1, end), hash: url.slice(end) };
}

/** The parameter rows after the tester changed the address: switched-off rows and descriptions stay. */
export function paramsFromUrl(url, old = []) {
  const { query } = splitUrl(url);
  const parts = query ? query.split('&') : [];
  const before = old.filter((r) => r.on && used(r));
  const fresh = parts.map((p, i) => {
    const eq = p.replace(/\{\{[^{}]*\}\}/g, (m) => '_'.repeat(m.length)).indexOf('=');
    const row = { on: true, key: eq < 0 ? p : p.slice(0, eq), value: eq < 0 ? '' : p.slice(eq + 1), desc: before[i]?.desc || '' };
    if (eq < 0) row.bare = true;
    return row;
  });
  const out = [];
  for (const r of old) {
    if (!r.on && used(r)) out.push(r);
    else if (r.on && fresh.length) out.push(fresh.shift());
  }
  return [...out, ...fresh];
}

const safe = (s, set) => String(s ?? '').replace(/\{\{[^{}]*\}\}|./gsu, (m) => (m.length > 1 && m.startsWith('{{') ? m : set.includes(m) ? encodeURIComponent(m) : m));

/** The address after the tester changed a parameter. */
export function urlFromParams(url, params) {
  const { base, hash } = splitUrl(url);
  const query = params
    .filter((r) => r.on && (r.key || r.value))
    .map((r) => (r.bare && !r.value ? safe(r.key, '&#=') : `${safe(r.key, '&#=')}=${safe(r.value, '&#')}`))
    .join('&');
  return `${base}${query ? `?${query}` : ''}${hash}`;
}

const PATH_VAR = /\/:([A-Za-z_][\w-]*)/g;
const pathOf = (url) => splitUrl(url).base.replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, (m) => ' '.repeat(m.length));

/** Rows for the /:name parts of the address, keeping the values typed before. */
export function pathVarsFromUrl(url, old = []) {
  const names = [...new Set([...pathOf(url).matchAll(PATH_VAR)].map((m) => m[1]))];
  return names.map((key) => old.find((r) => r.key === key) || { on: true, key, value: '', desc: '' });
}

/* ---------------- The request that is sent ---------------- */

const headerNamed = (rows, name) => rows.find((r) => r.on && r.key.trim().toLowerCase() === name);

/** The authorization that counts: the request's own, or that of the nearest folder above it. */
export function authOf(request, above = []) {
  for (const x of [request, ...[...above].reverse()]) if (x?.auth && x.auth.type !== 'inherit') return { auth: x.auth, from: x === request ? null : x };
  return { auth: { type: 'none' }, from: null };
}

const base64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** What an authorization adds: { header: [name, value] } or { query: [name, value] }, or null. */
function authPart(auth, fill) {
  if (auth.type === 'bearer') return auth.token ? { header: ['Authorization', `Bearer ${fill(auth.token).replace(/^bearer\s+/i, '')}`] } : null;
  if (auth.type === 'basic') return auth.username || auth.password ? { header: ['Authorization', `Basic ${base64(`${fill(auth.username)}:${fill(auth.password)}`)}`] } : null;
  if (auth.type === 'apikey') return auth.key ? { [auth.in === 'query' ? 'query' : 'header']: [fill(auth.key), fill(auth.value)] } : null;
  return null;
}

export function contentTypeOf(body) {
  if (body.mode === 'raw') return RAW_TYPE[body.lang] || 'text/plain';
  if (body.mode === 'urlencoded') return 'application/x-www-form-urlencoded';
  if (body.mode === 'graphql') return 'application/json';
  if (body.mode === 'form') return 'multipart/form-data';
  if (body.mode === 'file') return 'application/octet-stream';
  return null;
}

/** Headers this tool adds by itself, unless the tester sets one with the same name: [name, value]. */
export function autoHeaders(request, auth = { type: 'none' }, fill = (s) => s) {
  const out = [];
  const part = authPart(auth, fill);
  if (part?.header) out.push(part.header);
  const type = contentTypeOf(request.body);
  if (type) out.push(['Content-Type', type]);
  out.push(['User-Agent', USER_AGENT], ['Accept', '*/*'], ['Accept-Encoding', 'gzip, deflate, br']);
  return out.filter(([k]) => !headerNamed(request.headers, k.toLowerCase()));
}

/**
 * The request with every variable filled in, ready for the server; files are still to be read.
 * @returns {{ spec: object, files: { at: 'file' | number, key: string, name: string }[], missing: string[], missingUrl: string[] }}
 */
export function buildRequest(request, { get = () => undefined, auth = { type: 'none' } } = {}) {
  const fill = (s) => fillVars(s, get);
  const missing = new Set();
  const note = (s) => (varsIn(s).forEach((v) => missing.add(v)), s);

  // The names in the path first: a variable's own value ("http://localhost:3000") is no path name.
  const { base } = splitUrl(request.url);
  const hostEnd = base.length - pathOf(base).trimStart().length;
  const path = base.slice(hostEnd).replace(PATH_VAR, (all, name) => {
    const row = (request.pathVars || []).find((r) => r.key === name);
    return row?.value ? `/${encodeURIComponent(fill(row.value))}` : all;
  });
  let url = fill(base.slice(0, hostEnd) + path + request.url.slice(base.length)).trim();
  const missingUrl = varsIn(url);
  missingUrl.forEach((v) => missing.add(v));

  const part = authPart(auth, fill);
  if (part?.query) {
    const { base: b, query, hash } = splitUrl(url);
    url = `${b}?${query ? `${query}&` : ''}${encodeURIComponent(part.query[0])}=${encodeURIComponent(part.query[1])}${hash}`;
  }
  const headers = [...autoHeaders(request, auth, fill), ...request.headers.filter((r) => r.on && r.key.trim()).map((r) => [fill(r.key).trim(), fill(r.value).trim()])];
  headers.forEach(([k, v]) => note(`${k} ${v}`));

  const files = [];
  const rows = (list) => list.filter((r) => r.on && (r.key || r.value || r.file));
  const b = request.body;
  let body = { mode: 'none' };
  if (b.mode === 'raw') body = { mode: 'text', text: note(fill(b.raw)) };
  else if (b.mode === 'urlencoded') body = { mode: 'text', text: new URLSearchParams(rows(b.urlencoded).map((r) => [note(fill(r.key)), note(fill(r.value))])).toString() };
  else if (b.mode === 'graphql') {
    let variables;
    const text = note(fill(b.graphql.variables)).trim();
    try {
      variables = text ? JSON.parse(text) : undefined;
    } catch {
      variables = text; // the server says what is wrong with it
    }
    body = { mode: 'text', text: JSON.stringify({ query: note(fill(b.graphql.query)), variables }) };
  } else if (b.mode === 'form') {
    body = {
      mode: 'multipart',
      parts: rows(b.form).map((r, i) => {
        if (r.type !== 'file') return { name: note(fill(r.key)), value: note(fill(r.value)) };
        files.push({ at: i, key: r.key, name: r.file || '' });
        return { name: note(fill(r.key)), file: { name: r.file || '', type: '', data: '' } };
      }),
    };
  } else if (b.mode === 'file') {
    files.push({ at: 'file', key: '', name: b.file });
    body = { mode: 'file', file: { data: '' } };
  }
  const s = request.settings || {};
  return { spec: { method: request.method, url, headers, body, follow: s.follow !== false, verifyTls: s.verifyTls === true, timeoutMs: s.timeoutMs || undefined }, files, missing: [...missing], missingUrl };
}

/* ---------------- Trees ---------------- */

/** Visit every item: fn(item, foldersAbove). */
export function walk(items, fn, above = []) {
  for (const x of items) {
    fn(x, above);
    if (x.items) walk(x.items, fn, [...above, x]);
  }
}

/** { item, above, siblings, index } of an item in a tree, or null. */
export function findItem(items, id, above = []) {
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (item.id === id) return { item, above, siblings: items, index };
    const deeper = item.items && findItem(item.items, id, [...above, item]);
    if (deeper) return deeper;
  }
  return null;
}

/* ---------------- Text ---------------- */

/**
 * JSON with indentation, or null when it is not JSON. Written from its text, not from its value: numbers
 * keep all their digits (an id of 19 digits does not fit a JavaScript number), and {{variables}} without
 * quotes stay.
 */
export function prettyJson(text) {
  if (jsonProblem(text) || !String(text).trim()) return null;
  let out = '';
  let depth = 0;
  const line = () => `\n${'  '.repeat(depth)}`;
  const tokens = String(text).match(/"(?:[^"\\]|\\.)*"|\{\{[^{}]*\}\}|[{}[\],:]|[^\s"{}[\],:]+/g);
  tokens.forEach((x, i) => {
    if (x === '{' || x === '[') {
      depth++;
      out += x + (/^[}\]]$/.test(tokens[i + 1]) ? '' : line());
    } else if (x === '}' || x === ']') {
      depth--;
      out += (/^[{[]$/.test(tokens[i - 1]) ? '' : line()) + x;
    } else if (x === ',') out += x + line();
    else if (x === ':') out += ': ';
    else out += x[0] === '"' ? JSON.stringify(JSON.parse(x)) : x; // "\/" and "\u00e9" are written out
  });
  return out;
}

/** Where a JSON text goes wrong, as { line, message }, or null when it is fine. */
export function jsonProblem(text) {
  if (!String(text).trim()) return null;
  const masked = String(text).replace(/"(?:[^"\\]|\\.)*"|\{\{[^{}]*\}\}/g, (m) => (m.startsWith('{{') ? '0'.padEnd(m.length) : m));
  try {
    JSON.parse(masked);
    return null;
  } catch (err) {
    const pos = Number(/position (\d+)/.exec(err.message)?.[1] ?? NaN);
    const line = Number.isFinite(pos) ? masked.slice(0, pos).split('\n').length : Number(/line (\d+)/.exec(err.message)?.[1]) || masked.trimEnd().split('\n').length;
    return { line, message: err.message };
  }
}

/** XML or HTML with one tag per line, indented. Good enough to read, never sent. */
export function prettyXml(text) {
  let depth = 0;
  const out = [];
  for (const token of String(text).replace(/>\s+</g, '><').match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]+>|[^<]+/g) || []) {
    const closes = /^<\//.test(token);
    if (closes) depth = Math.max(0, depth - 1);
    const last = out.at(-1);
    if (closes && last?.open && last.depth === depth) last.text += token; // <a>text</a> on one line
    else if (!token.startsWith('<') && last?.open) last.text += token.trim();
    else if (token.trim()) out.push({ depth, text: token.trim(), open: /^<[^!?/]/.test(token) && !/\/>$/.test(token) });
    if (/^<[^!?/]/.test(token) && !/\/>$/.test(token) && !/^<(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)\b/i.test(token)) depth++;
  }
  return out.map((l) => '  '.repeat(l.depth) + l.text).join('\n');
}

export const sizeOf = (n) => (n < 1000 ? `${n} B` : n < 1_000_000 ? `${(n / 1000).toFixed(n < 10_000 ? 2 : 1)} KB` : `${(n / 1_000_000).toFixed(2)} MB`);
export const timeOf = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
