/* API Testing module: Postman files (collection v2.0 / v2.1, environment, globals) and cURL commands to
 * and from the collections of this tool. No page needed: also used by the unit tests. */

import { blankRequest, buildRequest, contentTypeOf, emptyBody, paramsFromUrl, pathVarsFromUrl, splitUrl, urlFromParams, used } from './api-model.js';

const text = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const docsOf = (d) => (typeof d === 'object' && d ? text(d.content) : text(d));
const LANG = { json: 'json', xml: 'xml', html: 'html', javascript: 'javascript', text: 'text' };

/* ---------------- Postman → this tool ---------------- */

const rows = (list) => (Array.isArray(list) ? list : []).filter((r) => r && typeof r === 'object').map((r) => ({ on: !r.disabled, key: text(r.key), value: text(r.value), desc: docsOf(r.description) }));

/** v2.1 writes [{ key, value }], v2.0 an object. */
const authFields = (a) => (Array.isArray(a) ? Object.fromEntries(a.map((x) => [x.key, x.value])) : a || {});

function authFrom(a, note, fallback) {
  if (!a) return { type: fallback };
  const f = authFields(a[a.type]);
  switch (a.type) {
    case 'noauth':
      return { type: 'none' };
    case 'bearer':
      return { type: 'bearer', token: text(f.token) };
    case 'basic':
      return { type: 'basic', username: text(f.username), password: text(f.password) };
    case 'apikey':
      return { type: 'apikey', key: text(f.key), value: text(f.value), in: f.in === 'query' ? 'query' : 'header' };
    case 'oauth2':
      note('oauth2');
      return { type: 'bearer', token: text(f.accessToken) };
    default:
      note('auth', a.type);
      return { type: 'none' };
  }
}

function scriptsFrom(events) {
  const of = (name) =>
    (Array.isArray(events) ? events : [])
      .filter((e) => e?.listen === name && !e.disabled)
      .map((e) => [].concat(e.script?.exec ?? []).join('\n'))
      .filter((s) => s.trim())
      .join('\n\n');
  return { pre: of('prerequest'), test: of('test') };
}

function urlFrom(u) {
  if (!u) return { url: '', params: [], pathVars: [] };
  if (typeof u === 'string') return { url: u, params: paramsFromUrl(u), pathVars: pathVarsFromUrl(u) };
  const params = rows(u.query);
  let url = text(u.raw);
  if (!url) {
    const host = [].concat(u.host ?? []).join('.');
    const path = [].concat(u.path ?? []).map((p) => (typeof p === 'object' ? p.value : p)).join('/');
    url = `${u.protocol ? `${u.protocol}://` : ''}${host}${u.port ? `:${u.port}` : ''}${path ? `/${path}` : ''}`;
  }
  if (params.length && splitUrl(url).query === null) url = urlFromParams(url, params);
  return { url, params: params.length ? params : paramsFromUrl(url), pathVars: pathVarsFromUrl(url, rows(u.variable)) };
}

function bodyFrom(b, headers, note) {
  const out = emptyBody();
  if (!b || b.disabled) return out;
  switch (b.mode) {
    case 'raw': {
      const type = headers.find((h) => h.on && h.key.toLowerCase() === 'content-type')?.value || '';
      const lang = LANG[b.options?.raw?.language] || (/json/i.test(type) ? 'json' : /xml/i.test(type) ? 'xml' : /html/i.test(type) ? 'html' : /^\s*[[{]/.test(b.raw || '') ? 'json' : 'text');
      return { ...out, mode: b.raw ? 'raw' : 'none', raw: text(b.raw), lang };
    }
    case 'urlencoded':
      return { ...out, mode: 'urlencoded', urlencoded: rows(typeof b.urlencoded === 'string' ? [...new URLSearchParams(b.urlencoded)].map(([key, value]) => ({ key, value })) : b.urlencoded) };
    case 'formdata':
      return {
        ...out,
        mode: 'form',
        form: (b.formdata || []).map((r) => {
          const [row] = rows([r]);
          if (r.type !== 'file') return row;
          note('file');
          return { ...row, value: '', type: 'file', file: text([].concat(r.src ?? '')[0]).split(/[\\/]/).pop() };
        }),
      };
    case 'file':
      note('file');
      return { ...out, mode: 'file', file: text(b.file?.src).split(/[\\/]/).pop() };
    case 'graphql':
      return { ...out, mode: 'graphql', graphql: { query: text(b.graphql?.query), variables: text(b.graphql?.variables) } };
    default:
      return out;
  }
}

function requestFrom(item, note) {
  const r = typeof item.request === 'string' ? { method: 'GET', url: item.request } : item.request || {};
  const headers = typeof r.header === 'string' ? rows(r.header.split(/\r?\n/).filter(Boolean).map((l) => ({ key: l.split(':')[0].trim(), value: l.slice(l.indexOf(':') + 1).trim() }))) : rows(r.header);
  const how = item.protocolProfileBehavior || {};
  const settings = {};
  if (how.followRedirects === false) settings.follow = false;
  if (how.strictSSL === true) settings.verifyTls = true;
  return blankRequest({
    name: text(item.name),
    docs: docsOf(r.description) || docsOf(item.description),
    method: text(r.method || 'GET').toUpperCase(),
    ...urlFrom(r.url),
    headers,
    auth: authFrom(r.auth, note, 'inherit'),
    body: bodyFrom(r.body, headers, note),
    scripts: scriptsFrom(item.event),
    settings,
    examples: (Array.isArray(item.response) ? item.response : []).filter(Boolean).map((x) => ({
      name: text(x.name),
      status: Number(x.code) || 0,
      statusText: text(x.status),
      headers: rows(Array.isArray(x.header) ? x.header : []).map((h) => [h.key, h.value]),
      body: text(x.body),
      ms: Number(x.responseTime) || null,
    })),
  });
}

const itemFrom = (x, note) =>
  Array.isArray(x.item)
    ? { type: 'folder', name: text(x.name), docs: docsOf(x.description), auth: authFrom(x.auth, note, 'inherit'), scripts: scriptsFrom(x.event), items: x.item.filter(Boolean).map((y) => itemFrom(y, note)) }
    : requestFrom(x, note);

const isSecret = (v) => v.type === 'secret';
const varsFrom = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((v) => v && (v.key || v.id))
    .map((v) => ({ on: v.enabled !== false && !v.disabled, key: text(v.key || v.id), value: text(v.value), secret: isSecret(v) }));

/**
 * What a file or pasted text holds.
 * @returns {{ kind: 'collection' | 'environment' | 'globals' | 'curl', data: object, notes: { code: string, detail?: string, n: number }[] }}
 * @throws {Error} with a `code`: import_not_json, import_v1, import_unknown
 */
export function readImport(source) {
  const src = String(source ?? '').replace(/^\uFEFF/, '').trim();
  const counts = new Map();
  const note = (code, detail = '') => counts.set(`${code}|${detail}`, (counts.get(`${code}|${detail}`) || 0) + 1);
  const notes = () => [...counts].map(([k, n]) => ({ code: k.split('|')[0], detail: k.split('|')[1], n }));
  const fail = (code) => Object.assign(new Error(code), { code });
  if (/^\$?\s*curl(\.exe)?\s/i.test(src)) return { kind: 'curl', data: parseCurl(src), notes: [] };
  let x;
  try {
    x = JSON.parse(src);
  } catch {
    throw fail('import_not_json');
  }
  if (x?.collection && !x.info) x = x.collection; // as the Postman API returns it
  if (x?.environment?.values) x = x.environment;
  if (Array.isArray(x?.item)) {
    const data = {
      name: text(x.info?.name),
      docs: docsOf(x.info?.description),
      auth: authFrom(x.auth, note, 'none'),
      scripts: scriptsFrom(x.event),
      vars: varsFrom(x.variable),
      items: x.item.filter(Boolean).map((y) => itemFrom(y, note)),
    };
    return { kind: 'collection', data, notes: notes() };
  }
  if (Array.isArray(x?.values)) return { kind: x._postman_variable_scope === 'globals' ? 'globals' : 'environment', data: { name: text(x.name), vars: varsFrom(x.values) }, notes: [] };
  if (Array.isArray(x?.requests)) throw fail('import_v1');
  throw fail('import_unknown');
}

/* ---------------- This tool → Postman ---------------- */

const outRows = (list) => list.filter(used).map((r) => ({ key: r.key, value: r.value, ...(r.desc ? { description: r.desc } : {}), ...(r.on ? {} : { disabled: true }) }));

function authTo(a) {
  const f = (o) => Object.entries(o).map(([key, value]) => ({ key, value, type: 'string' }));
  if (a.type === 'none') return { type: 'noauth' };
  if (a.type === 'bearer') return { type: 'bearer', bearer: f({ token: a.token }) };
  if (a.type === 'basic') return { type: 'basic', basic: f({ username: a.username, password: a.password }) };
  if (a.type === 'apikey') return { type: 'apikey', apikey: f({ key: a.key, value: a.value, in: a.in }) };
  return undefined; // inherit
}

function eventsTo(s) {
  const one = (listen, code) => (code?.trim() ? [{ listen, script: { type: 'text/javascript', exec: code.split('\n') } }] : []);
  const list = [...one('prerequest', s?.pre), ...one('test', s?.test)];
  return list.length ? { event: list } : {};
}

function urlTo(r) {
  const { base } = splitUrl(r.url);
  const m = /^(?:([a-z][\w+.-]*):\/\/)?([^/]*)(?:\/(.*))?$/i.exec(base) || [];
  const query = outRows(r.params);
  const variable = r.pathVars.map((p) => ({ key: p.key, value: p.value, ...(p.desc ? { description: p.desc } : {}) }));
  const [host, port] = /\{\{/.test(m[2] || '') ? [m[2], ''] : (m[2] || '').split(':');
  return { raw: r.url, ...(m[1] ? { protocol: m[1] } : {}), ...(host ? { host: host.includes('{{') ? [host] : host.split('.') } : {}), ...(port ? { port } : {}), ...(m[3] ? { path: m[3].split('/') } : {}), ...(query.length ? { query } : {}), ...(variable.length ? { variable } : {}) };
}

function bodyTo(b) {
  if (b.mode === 'raw') return { body: { mode: 'raw', raw: b.raw, options: { raw: { language: b.lang } } } };
  if (b.mode === 'urlencoded') return { body: { mode: 'urlencoded', urlencoded: outRows(b.urlencoded).map((r) => ({ ...r, type: 'text' })) } };
  if (b.mode === 'form') return { body: { mode: 'formdata', formdata: b.form.filter(used).map((r) => (r.type === 'file' ? { key: r.key, type: 'file', src: r.file || '', ...(r.desc ? { description: r.desc } : {}), ...(r.on ? {} : { disabled: true }) } : { ...outRows([r])[0], type: 'text' })) } };
  if (b.mode === 'file') return { body: { mode: 'file', file: { src: b.file } } };
  if (b.mode === 'graphql') return { body: { mode: 'graphql', graphql: { query: b.graphql.query, variables: b.graphql.variables } } };
  return {};
}

function itemTo(x) {
  if (x.type === 'folder') return { name: x.name, item: x.items.map(itemTo), ...(x.docs ? { description: x.docs } : {}), ...(authTo(x.auth) ? { auth: authTo(x.auth) } : {}), ...eventsTo(x.scripts) };
  const request = { ...(authTo(x.auth) ? { auth: authTo(x.auth) } : {}), method: x.method, header: outRows(x.headers).map((r) => ({ ...r, type: 'text' })), ...bodyTo(x.body), url: urlTo(x), ...(x.docs ? { description: x.docs } : {}) };
  const how = { ...(x.settings.follow === false ? { followRedirects: false } : {}), ...(x.settings.verifyTls ? { strictSSL: true } : {}) };
  return {
    name: x.name,
    ...eventsTo(x.scripts),
    ...(Object.keys(how).length ? { protocolProfileBehavior: how } : {}),
    request,
    response: x.examples.map((e) => ({ name: e.name, originalRequest: request, status: e.statusText, code: e.status, _postman_previewlanguage: /json/i.test(e.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] || '') ? 'json' : 'text', header: e.headers.map(([key, value]) => ({ key, value })), cookie: [], body: e.body })),
  };
}

export const toPostman = (c) => ({
  info: { _postman_id: c.id, name: c.name, ...(c.docs ? { description: c.docs } : {}), schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  item: c.items.map(itemTo),
  ...(c.auth.type !== 'none' ? { auth: authTo(c.auth) } : {}),
  ...eventsTo(c.scripts),
  ...(c.vars.length ? { variable: c.vars.map((v) => ({ key: v.key, value: v.value, ...(v.secret ? { type: 'secret' } : {}), ...(v.on ? {} : { disabled: true }) })) } : {}),
});

export const envToPostman = (e) => ({
  id: e.id,
  name: e.name,
  values: e.vars.map((v) => ({ key: v.key, value: v.value, type: v.secret ? 'secret' : 'default', enabled: v.on })),
  _postman_variable_scope: e.id === 'globals' ? 'globals' : 'environment',
});

/* ---------------- cURL ---------------- */

/** A command line as words, as bash (and the "cmd" copy of Chrome) reads it. */
function shellWords(src) {
  let s = src.replace(/\\\r?\n/g, ' ');
  if (/\^\r?\n|\^"/.test(s)) s = s.replace(/\^\r?\n/g, ' ').replace(/\^(.)/g, '$1');
  s = s.replace(/`\r?\n/g, ' ');
  const out = [];
  let word = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      const ansi = word === '$'; // $'line\nbreak'
      let v = '';
      for (i++; i < s.length && s[i] !== "'"; i++) {
        if (ansi && s[i] === '\\') {
          const e = s[++i];
          const code = /^(?:u([\da-f]{4})|x([\da-f]{2}))/i.exec(s.slice(i));
          if (code) (v += String.fromCharCode(parseInt(code[1] || code[2], 16))), (i += code[0].length - 1);
          else v += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[e] ?? e;
        } else v += s[i];
      }
      word = (ansi ? '' : (word ?? '')) + v;
    } else if (c === '"') {
      word ??= '';
      for (i++; i < s.length && s[i] !== '"'; i++) {
        if (s[i] === '\\' && '"\\$`'.includes(s[i + 1])) i++;
        word += s[i];
      }
    } else if (/\s/.test(c)) {
      if (word !== null) out.push(word);
      word = null;
    } else if (c === '\\' && i + 1 < s.length) word = (word ?? '') + s[++i];
    else word = (word ?? '') + c;
  }
  if (word !== null) out.push(word);
  return out;
}

const VALUE_OPTIONS = new Set(['-X', '--request', '-H', '--header', '-d', '--data', '--data-raw', '--data-ascii', '--data-binary', '--data-urlencode', '--json', '-F', '--form', '--form-string', '-u', '--user', '-A', '--user-agent', '-b', '--cookie', '-e', '--referer', '--url', '-m', '--max-time', '--connect-timeout', '-o', '--output', '-x', '--proxy', '--resolve', '--cacert', '--cert', '--key', '-w', '--write-out', '-c', '--cookie-jar', '-T', '--upload-file', '--retry', '--max-redirs', '--ciphers', '-r', '--range']);

/** A cURL command as a request (without a name). */
export function parseCurl(src) {
  const words = shellWords(String(src).trim().replace(/^\$\s*/, '')).slice(1);
  const r = blankRequest({ auth: { type: 'none' }, settings: { follow: false } });
  const data = [];
  let method = '';
  let get = false;
  let json = false;
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    let value;
    if (/^--[\w-]+=/.test(w)) [w, value] = [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)];
    else if (/^-[XHdFuAbeom]./.test(w) && !w.startsWith('--')) [w, value] = [w.slice(0, 2), w.slice(2)];
    if (VALUE_OPTIONS.has(w)) value ??= words[++i] ?? '';
    const header = (key, v) => r.headers.push({ on: true, key, value: v, desc: '' });
    switch (w) {
      case '-X': case '--request': method = value.toUpperCase(); break;
      case '-H': case '--header': {
        const at = value.indexOf(':');
        if (at > 0) header(value.slice(0, at).trim(), value.slice(at + 1).trim());
        break;
      }
      case '-d': case '--data': case '--data-raw': case '--data-ascii': case '--data-binary': data.push(value); break;
      case '--json': data.push(value); json = true; break;
      case '--data-urlencode': {
        const at = value.indexOf('=');
        data.push(at < 0 ? encodeURIComponent(value) : `${value.slice(0, at)}${at ? '=' : ''}${encodeURIComponent(value.slice(at + 1))}`);
        break;
      }
      case '-F': case '--form': case '--form-string': {
        const at = value.indexOf('=');
        const v = value.slice(at + 1);
        r.body.mode = 'form';
        r.body.form.push(v.startsWith('@') && w !== '--form-string' ? { on: true, key: value.slice(0, at), value: '', desc: '', type: 'file', file: v.slice(1).split(';')[0].replace(/^"|"$/g, '').split(/[\\/]/).pop() } : { on: true, key: value.slice(0, at), value: v, desc: '' });
        break;
      }
      case '-u': case '--user': r.auth = { type: 'basic', username: value.split(':')[0], password: value.split(':').slice(1).join(':') }; break;
      case '-A': case '--user-agent': header('User-Agent', value); break;
      case '-e': case '--referer': header('Referer', value); break;
      case '-b': case '--cookie': if (value.includes('=')) header('Cookie', value); break;
      case '-G': case '--get': get = true; break;
      case '-I': case '--head': method ||= 'HEAD'; break;
      case '-L': case '--location': delete r.settings.follow; break;
      case '-m': case '--max-time': if (Number(value) > 0) r.settings.timeoutMs = Math.round(Number(value) * 1000); break;
      case '--url': r.url = value; break;
      default: if (!w.startsWith('-') && !r.url) r.url = w;
    }
  }
  const type = r.headers.find((h) => h.key.toLowerCase() === 'content-type')?.value || '';
  if (data.length && get) r.url += `${r.url.includes('?') ? '&' : '?'}${data.join('&')}`;
  else if (data.length) {
    const body = data.join('&');
    const isJson = json || /json/i.test(type) || (!type && /^\s*[[{]/.test(body));
    if (!isJson && (!type || /x-www-form-urlencoded/i.test(type))) {
      r.body.mode = 'urlencoded';
      r.body.urlencoded = [...new URLSearchParams(body)].map(([key, value]) => ({ on: true, key, value, desc: '' }));
    } else Object.assign(r.body, { mode: 'raw', raw: body, lang: isJson ? 'json' : /xml/i.test(type) ? 'xml' : /html/i.test(type) ? 'html' : 'text' });
    // The body type already says it; a copy of the same header would only be in the way.
    if (type.split(';')[0].trim().toLowerCase() === contentTypeOf(r.body)) r.headers = r.headers.filter((h) => h.key.toLowerCase() !== 'content-type');
  }
  if (r.body.mode === 'form') r.headers = r.headers.filter((h) => h.key.toLowerCase() !== 'content-type');
  const bearer = r.auth.type === 'none' && r.headers.find((h) => /^authorization$/i.test(h.key) && /^bearer\s/i.test(h.value));
  if (bearer) {
    r.auth = { type: 'bearer', token: bearer.value.replace(/^bearer\s+/i, '') };
    r.headers = r.headers.filter((h) => h !== bearer);
  }
  r.method = method || (!get && r.body.mode !== 'none' ? 'POST' : 'GET');
  r.params = paramsFromUrl(r.url);
  return r;
}

const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const AUTO = /^(user-agent|accept|accept-encoding)$/i;

/** The request as a command or code: 'curl' or 'fetch'. */
export function toCode(kind, request, context) {
  const { spec } = buildRequest(request, context);
  const typed = new Set(request.headers.filter((h) => h.on).map((h) => h.key.trim().toLowerCase()));
  const multipart = spec.body.mode === 'multipart';
  const headers = spec.headers.filter(([k]) => (typed.has(k.toLowerCase()) || !AUTO.test(k)) && !(multipart && /^content-type$/i.test(k)));
  if (kind === 'fetch') {
    const lines = [];
    let body = '';
    if (multipart) {
      lines.push('const form = new FormData();', ...spec.body.parts.map((p) => `form.append(${JSON.stringify(p.name)}, ${p.file ? `fileInput.files[0] /* ${p.file.name || 'file'} */` : JSON.stringify(p.value)});`), '');
      body = 'form';
    } else if (spec.body.mode === 'text') body = JSON.stringify(spec.body.text);
    else if (spec.body.mode === 'file') body = `fileInput.files[0] /* ${request.body.file || 'file'} */`;
    lines.push(`const response = await fetch(${JSON.stringify(spec.url)}, {`, `  method: ${JSON.stringify(spec.method)},`);
    if (headers.length) lines.push('  headers: {', ...headers.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)},`), '  },');
    if (body) lines.push(`  body: ${body},`);
    lines.push('});', 'console.log(response.status, await response.text());');
    return lines.join('\n');
  }
  const parts = [`curl ${spec.follow ? '-L ' : ''}-X ${spec.method} ${sq(spec.url)}`, ...headers.map(([k, v]) => `-H ${sq(`${k}: ${v}`)}`)];
  if (multipart) parts.push(...spec.body.parts.map((p) => (p.file ? `-F ${sq(`${p.name}=@${p.file.name || 'file'}`)}` : `--form-string ${sq(`${p.name}=${p.value}`)}`)));
  else if (spec.body.mode === 'text' && spec.body.text) parts.push(`--data-raw ${sq(spec.body.text)}`);
  else if (spec.body.mode === 'file') parts.push(`--data-binary ${sq(`@${request.body.file || 'file'}`)}`);
  return parts.join(' \\\n  ');
}
