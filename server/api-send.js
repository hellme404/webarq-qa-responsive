/* API Testing module: sends one request for the tester and returns everything about the answer. It goes
 * out from this server, not from the browser, so CORS does not get in the way, every header can be set
 * and read, and staging sites with their own certificate work.
 *
 * The browser has already filled in the variables. Nothing is kept here: the cookie jar comes with the
 * request and goes back with the answer. */

import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { CodedError, normalizeUrl } from './session.js';
import { cookieHeader, storeCookies } from './scenario.js';
import { cookieMatches } from './probe.js';

export const SEND_LIMITS = Object.freeze({ timeoutMs: 30_000, maxTimeoutMs: 300_000, bodyBytes: 20 * 1024 * 1024, redirects: 10, headers: 200, cookies: 500 });
const TOKEN = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const OWN_HEADER = /^(content-length|connection|transfer-encoding|keep-alive|upgrade|te|trailer|proxy-connection)$/i; // set by Node
const TEXT_TYPE = /^(text\/|application\/(json|[\w.+-]*\+json|xml|[\w.+-]*\+xml|javascript|ecmascript|x-www-form-urlencoded|graphql|x-ndjson|yaml|x-yaml)|image\/svg|multipart\/)/i;
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const un = { gzip: promisify(zlib.gunzip), br: promisify(zlib.brotliDecompress), deflate: promisify(zlib.inflate), raw: promisify(zlib.inflateRaw) };

const bad = (code, params, message) => Object.assign(new CodedError(code, params, message), { status: 400 });

/* ---------------- Body ---------------- */

const quoted = (s) => String(s).replace(/"/g, '%22').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

/** The parts of a form as multipart/form-data: { buffer, type }. */
export function multipart(parts) {
  const boundary = `----WEBARQQA${crypto.randomBytes(12).toString('hex')}`;
  const chunks = [];
  for (const p of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${quoted(p.name ?? '')}"`;
    if (p.file) head += `; filename="${quoted(p.file.name || 'file')}"\r\nContent-Type: ${String(p.file.type || 'application/octet-stream').replace(/[\r\n]/g, '')}`;
    chunks.push(Buffer.from(`${head}\r\n\r\n`), p.file ? Buffer.from(String(p.file.data || ''), 'base64') : Buffer.from(String(p.value ?? '')), Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { buffer: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` };
}

function bodyOf(body) {
  if (!body || body.mode === 'none') return { buffer: null };
  if (body.mode === 'multipart') return multipart(Array.isArray(body.parts) ? body.parts : []);
  if (body.mode === 'file') return { buffer: Buffer.from(String(body.file?.data || ''), 'base64') };
  return { buffer: Buffer.from(String(body.text ?? '')) };
}

/** Headers as [name, value] pairs, in the tester's order; names used twice are sent twice. */
function headersOf(raw) {
  const out = [];
  for (const h of (Array.isArray(raw) ? raw : []).slice(0, SEND_LIMITS.headers)) {
    const name = String(h?.[0] ?? '').trim();
    const value = String(h?.[1] ?? '');
    if (!name) continue;
    if (!TOKEN.test(name)) throw bad('api_bad_header_name', { name: name.slice(0, 60) }, `"${name.slice(0, 60)}" is not a header name.`);
    if (/[^\t\x20-\x7e\x80-\xff]/.test(value)) throw bad('api_bad_header_value', { name }, `The value of ${name} has characters a header cannot hold (a line break, an emoji).`);
    if (!OWN_HEADER.test(name)) out.push([name, value]);
  }
  return out;
}

/* ---------------- One hop ---------------- */

function sendOnce({ method, url, headers, buffer, timeoutMs, verifyTls, signal, onRequest }) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const at = {};
    const since = () => Math.round((performance.now() - t0) * 10) / 10;
    let settled = false;
    let req;
    const done = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      const ms = since();
      const phase = (from, to) => (at[to] === undefined ? null : Math.max(0, Math.round((at[to] - (from ? (at[from] ?? 0) : 0)) * 10) / 10));
      resolve({
        ...r,
        ms,
        timing: { dns: phase(null, 'dns'), tcp: phase('dns', 'tcp'), tls: phase('tcp', 'tls'), wait: phase(at.tls === undefined ? 'tcp' : 'tls', 'first'), download: at.first === undefined ? null : Math.round((ms - at.first) * 10) / 10 },
      });
    };
    const stop = () => (req?.destroy(), done({ error: 'cancelled' }));
    const timer = setTimeout(() => (req?.destroy(), done({ error: 'timeout' })), timeoutMs);
    signal.addEventListener('abort', stop);
    if (signal.aborted) return stop();
    const flat = headers.flat();
    if (buffer) flat.push('Content-Length', String(buffer.length));
    else if (['POST', 'PUT', 'PATCH'].includes(method)) flat.push('Content-Length', '0');
    if (!headers.some(([k]) => k.toLowerCase() === 'host')) flat.unshift('Host', url.host);
    onRequest(flat);
    try {
      req = (url.protocol === 'https:' ? https : http).request(url, { method, headers: flat, agent: false, rejectUnauthorized: !!verifyTls }, (res) => {
        at.first = since();
        const tls = res.socket.encrypted ? { ok: res.socket.authorized, error: res.socket.authorizationError ? String(res.socket.authorizationError.code || res.socket.authorizationError) : null, protocol: res.socket.getProtocol() } : null;
        const chunks = [];
        let size = 0;
        let truncated = false;
        const finish = () => {
          const list = [];
          for (let i = 0; i < res.rawHeaders.length; i += 2) list.push([res.rawHeaders[i], res.rawHeaders[i + 1]]);
          done({ status: res.statusCode, statusText: res.statusMessage, http: res.httpVersion, headers: list, setCookie: res.headers['set-cookie'], location: res.headers.location, encoding: res.headers['content-encoding'], type: res.headers['content-type'] || '', raw: Buffer.concat(chunks), size, truncated, tls, remote: res.socket.remoteAddress ? `${res.socket.remoteAddress}:${res.socket.remotePort}` : null });
        };
        res.on('data', (c) => {
          size += c.length;
          if (size <= SEND_LIMITS.bodyBytes) return chunks.push(c);
          truncated = true; // enough to look at: do not fetch the rest of a huge file
          finish();
          req.destroy();
        });
        res.on('end', finish);
        res.on('error', (err) => done({ error: errorOf(err), detail: err.message }));
      });
    } catch (err) {
      return done({ error: 'bad_request', detail: err.message });
    }
    req.on('socket', (s) => {
      s.once('lookup', () => (at.dns = since()));
      s.once('connect', () => (at.tcp = since()));
      s.once('secureConnect', () => (at.tls = since()));
    });
    req.on('error', (err) => done({ error: errorOf(err), detail: err.message }));
    req.end(buffer || undefined);
  });
}

const ERRORS = { ENOTFOUND: 'dns', EAI_AGAIN: 'dns', ECONNREFUSED: 'refused', ECONNRESET: 'reset', EPIPE: 'reset', ETIMEDOUT: 'timeout', EHOSTUNREACH: 'unreachable', ENETUNREACH: 'unreachable' };
function errorOf(err) {
  const e = err.errors?.[0] || err; // "localhost" tried over IPv6 and IPv4
  if (ERRORS[e.code]) return ERRORS[e.code];
  if (/CERT|SELF_SIGNED|UNABLE_TO|ERR_TLS/.test(e.code || '')) return 'certificate';
  if (/EPROTO|ERR_SSL/.test(e.code || '')) return 'tls';
  if (/^HPE_/.test(e.code || '')) return 'not_http';
  return 'network';
}

async function decode(r) {
  if (!r.raw?.length || !r.encoding) return r.raw;
  const opts = { maxOutputLength: SEND_LIMITS.bodyBytes };
  let buf = r.raw;
  for (const enc of String(r.encoding).toLowerCase().split(',').map((s) => s.trim()).reverse()) {
    if (enc === 'gzip' || enc === 'x-gzip') buf = await un.gzip(buf, { ...opts, finishFlush: zlib.constants.Z_SYNC_FLUSH });
    else if (enc === 'br') buf = await un.br(buf, { ...opts, finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH });
    else if (enc === 'deflate') buf = await un.deflate(buf, opts).catch(() => un.raw(buf, opts));
  }
  return buf;
}

/** Text with the character set the server names (UTF-8 when it names none), or null for a binary body. */
function textOf(buf, type) {
  if (type && !TEXT_TYPE.test(type)) return null;
  if (!type && buf.subarray(0, 1000).includes(0)) return null;
  try {
    return new TextDecoder(/charset=["']?([\w-]+)/i.exec(type)?.[1] || 'utf-8').decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

/* ---------------- The whole request ---------------- */

const cleanJar = (raw) =>
  (Array.isArray(raw) ? raw : [])
    .filter((c) => c && typeof c.name === 'string' && typeof c.value === 'string' && typeof c.domain === 'string')
    .slice(-SEND_LIMITS.cookies)
    .map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: String(c.path || '/'), secure: !!c.secure, expires: Number.isFinite(c.expires) ? c.expires : -1 }));

/** Send it, following redirects. A site that cannot be reached is a result ({ error }), not an exception. */
export async function sendRequest(spec = {}, signal = new AbortController().signal) {
  let method = String(spec.method || 'GET').toUpperCase();
  if (!TOKEN.test(method) || method === 'CONNECT') throw bad('api_bad_method', { method: method.slice(0, 20) }, 'This method cannot be sent.');
  let url;
  try {
    url = new URL(normalizeUrl(spec.url));
  } catch (err) {
    if (err instanceof CodedError) throw Object.assign(err, { status: 400 });
    throw bad('api_bad_url', {}, 'This is not a valid address.');
  }
  if (url.protocol === 'about:') throw bad('api_no_url', {}, 'Enter an address first.');
  let headers = headersOf(spec.headers);
  let { buffer, type } = bodyOf(spec.body);
  // The boundary is made here, so a Content-Type the tester typed for a form cannot be right.
  if (type) headers = [...headers.filter(([k]) => k.toLowerCase() !== 'content-type'), ['Content-Type', type]];
  const has = (name) => headers.some(([k]) => k.toLowerCase() === name);
  if ((url.username || url.password) && !has('authorization')) headers.push(['Authorization', `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}`]);
  url.username = url.password = '';
  const follow = spec.follow !== false;
  const timeoutMs = Math.min(Math.max(Math.round(Number(spec.timeoutMs)) || SEND_LIMITS.timeoutMs, 100), SEND_LIMITS.maxTimeoutMs);
  const deadline = Date.now() + timeoutMs;
  let jar = cleanJar(spec.cookies);
  const hops = [];
  let total = 0;
  for (;;) {
    const cookie = has('cookie') ? '' : cookieHeader(jar, url);
    let sent = [];
    const r = await sendOnce({ method, url, headers: cookie ? [...headers, ['Cookie', cookie]] : headers, buffer, timeoutMs: Math.max(1, deadline - Date.now()), verifyTls: spec.verifyTls === true, signal, onRequest: (flat) => (sent = flat) });
    total += r.ms;
    const request = { method, url: url.href, headers: Array.from({ length: sent.length / 2 }, (_, i) => [sent[2 * i], sent[2 * i + 1]]), bytes: buffer?.length || 0 };
    if (r.setCookie) {
      // The jar holds the cookies of every site: the limit of storeCookies is for this one.
      const mine = jar.filter((c) => cookieMatches({ ...c, path: '/', secure: false, expires: -1 }, url));
      const others = jar.filter((c) => !mine.includes(c));
      storeCookies(mine, r.setCookie, url);
      jar = [...others, ...mine];
    }
    if (r.error) return { error: r.error, detail: r.detail, ms: Math.round(total), timing: r.timing, request, hops, cookies: jar };
    let next = null;
    if (follow && REDIRECT.has(r.status) && r.location && URL.canParse(r.location, url)) next = new URL(r.location, url);
    if (next && /^https?:$/.test(next.protocol) && hops.length < SEND_LIMITS.redirects) {
      hops.push({ status: r.status, method, url: url.href, location: next.href, ms: Math.round(r.ms) });
      if (r.status === 303 || ((r.status === 301 || r.status === 302) && method === 'POST')) {
        if (method !== 'HEAD') method = 'GET';
        buffer = null;
        headers = headers.filter(([k]) => !/^content-/i.test(k));
      }
      // Another site gets no password, token or cookie that was meant for this one.
      if (next.origin !== url.origin) headers = headers.filter(([k]) => !/^(authorization|cookie|host)$|token|api[-_]?key|secret/i.test(k));
      next.hash ||= url.hash;
      url = next;
      continue;
    }
    let body;
    let undecodable = false;
    try {
      body = await decode(r);
    } catch {
      body = r.raw;
      undecodable = true;
    }
    const text = undecodable ? null : textOf(body, r.type);
    return {
      status: r.status,
      statusText: r.statusText,
      http: r.http,
      headers: r.headers,
      type: r.type,
      text,
      base64: text === null && body.length ? body.toString('base64') : null,
      size: { body: r.size, decoded: body.length, headers: r.headers.reduce((n, [k, v]) => n + k.length + v.length + 4, 0) + 20 },
      truncated: r.truncated,
      undecodable,
      ms: Math.round(total),
      timing: r.timing,
      tls: r.tls,
      remote: r.remote,
      request,
      hops,
      tooManyRedirects: !!next && hops.length >= SEND_LIMITS.redirects,
      cookies: jar,
    };
  }
}
