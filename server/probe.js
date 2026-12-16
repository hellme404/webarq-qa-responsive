/* Plain HTTP requests from the server, shared by the security header check and the link checker.
 *
 * Node's http/https rather than a browser: only the status line and headers are needed, so the
 * connection is closed as soon as they arrive (a link to a 200 MB video costs nothing), and the
 * TLS certificate of the connection can be read. Requests carry the device's user agent, the
 * tester's cookies (a page behind a login is checked logged in) and the staging password saved
 * for that origin. Certificate errors do not stop a request (staging sites often have one); the
 * security check reports them instead. */

import http from 'node:http';
import https from 'node:https';

const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 10;
const ACCEPT_HTML = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

/** Does a cookie from a storage state go with a request to `url`? (RFC 6265 domain and path match.) */
export function cookieMatches(c, url) {
  const host = url.hostname.toLowerCase();
  const domain = String(c.domain || '').toLowerCase();
  const hostOnly = !domain.startsWith('.');
  const d = domain.replace(/^\./, '');
  if (hostOnly ? host !== d : host !== d && !host.endsWith(`.${d}`)) return false;
  const path = c.path || '/';
  if (!(url.pathname === path || url.pathname.startsWith(path.endsWith('/') ? path : `${path}/`))) return false;
  if (c.secure && url.protocol !== 'https:') return false;
  if (Number.isFinite(c.expires) && c.expires > 0 && c.expires * 1000 < Date.now()) return false;
  return true;
}

/** "name=value; Path=/; Secure" → { name, value, attrs: { path: '/', secure: true } } (attribute names lower case). */
export function parseSetCookie(header) {
  const [pair, ...rest] = String(header).split(';');
  const eq = pair.indexOf('=');
  const attrs = {};
  for (const part of rest) {
    const i = part.indexOf('=');
    const key = (i < 0 ? part : part.slice(0, i)).trim().toLowerCase();
    if (key) attrs[key] = i < 0 ? true : part.slice(i + 1).trim();
  }
  return { name: (eq < 0 ? pair : pair.slice(0, eq)).trim(), value: eq < 0 ? '' : pair.slice(eq + 1).trim(), attrs };
}

/** A network error in a few words a tester can act on. */
export function describeError(err) {
  const code = err?.code || '';
  const msg = String(err?.message || err);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'dns';
  if (code === 'ECONNREFUSED') return 'refused';
  if (code === 'ECONNRESET' || code === 'EPIPE') return 'reset';
  if (code === 'ETIMEDOUT' || /timeout/i.test(msg)) return 'timeout';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'unreachable';
  if (/HPE_|Parse Error/i.test(code + msg)) return 'bad_response';
  if (/certificate|SSL|TLS|EPROTO/i.test(code + msg)) return 'tls';
  if (code === 'too_many_redirects') return 'too_many_redirects';
  return 'network';
}

/** One request, closed as soon as the headers arrive. */
function requestHead(url, { headers, timeout = TIMEOUT_MS, signal }) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, { method: 'GET', headers, timeout, signal, rejectUnauthorized: false, maxHeaderSize: 64 * 1024, agent: false });
    req.on('response', (res) => {
      let tls = null;
      if (url.protocol === 'https:' && typeof res.socket?.getPeerCertificate === 'function') {
        const cert = res.socket.getPeerCertificate();
        tls = {
          authorized: res.socket.authorized,
          error: res.socket.authorizationError ? String(res.socket.authorizationError.code || res.socket.authorizationError) : null,
          protocol: res.socket.getProtocol?.() || null,
          validTo: cert?.valid_to ? new Date(cert.valid_to).toISOString() : null,
          issuer: cert?.issuer ? cert.issuer.O || cert.issuer.CN || null : null,
          subject: cert?.subject?.CN || null,
        };
      }
      resolve({ status: res.statusCode, headers: res.headers, setCookies: [].concat(res.headers['set-cookie'] || []), tls, ms: Date.now() - started });
      res.destroy();
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end();
  });
}

/**
 * A requester for one device / tester: `follow(url)` walks the redirects one hop at a time and
 * returns every hop. Never throws: a failed hop ends the chain with `error`.
 * @param {{ userAgent?: string, cookies?: object[], authList?: {origin:string,username:string,password:string}[], locale?: string }} opts
 */
export function createProbe({ userAgent, cookies = [], authList = [], locale } = {}) {
  const auth = new Map(authList.map((a) => [a.origin, `Basic ${Buffer.from(`${a.username}:${a.password}`).toString('base64')}`]));

  async function follow(start, { accept = ACCEPT_HTML, maxRedirects = MAX_REDIRECTS, signal } = {}) {
    const chain = [];
    const jar = new Map(); // cookies set along the way (a "cookie check" redirect would loop without them)
    let url = new URL(start);
    for (let hop = 0; ; hop++) {
      const sent = [...cookies.filter((c) => cookieMatches(c, url)).map((c) => [c.name, c.value]), ...[...jar.values()].filter((c) => cookieMatches(c, url)).map((c) => [c.name, c.value])];
      const page = accept === ACCEPT_HTML;
      // What every current browser (Chrome, Safari, Firefox) sends with a request. Bot protection
      // (Akamai, Cloudflare) holds a request without them until it times out. Only the headers of
      // the response are read, so the encoding of the body does not matter.
      const headers = {
        'user-agent': userAgent || 'Mozilla/5.0 (WEBARQ QA)',
        accept,
        'accept-language': locale ? `${locale},${locale.split('-')[0]};q=0.9,en;q=0.5` : 'en;q=0.9',
        'accept-encoding': 'gzip, deflate, br',
        ...(page ? { 'upgrade-insecure-requests': '1', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'none', 'sec-fetch-user': '?1' } : { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'no-cors', 'sec-fetch-site': 'cross-site' }),
        ...(sent.length && { cookie: sent.map(([n, v]) => `${n}=${v}`).join('; ') }),
        ...(auth.has(url.origin) && { authorization: auth.get(url.origin) }),
      };
      let res;
      try {
        res = await requestHead(url, { headers, signal });
      } catch (err) {
        if (signal?.aborted) throw err;
        chain.push({ url: url.href, error: describeError(err), detail: String(err?.message || err).split('\n')[0].slice(0, 200) });
        return chain;
      }
      chain.push({ url: url.href, ...res });
      for (const sc of res.setCookies) {
        const { name, value, attrs } = parseSetCookie(sc);
        if (name) jar.set(`${attrs.domain || url.hostname}|${name}`, { name, value, domain: attrs.domain ? `.${String(attrs.domain).replace(/^\./, '')}` : url.hostname, path: attrs.path || '/', secure: Boolean(attrs.secure) });
      }
      const location = res.status >= 300 && res.status < 400 ? res.headers.location : null;
      if (!location) return chain;
      if (hop >= maxRedirects) {
        chain.push({ url: new URL(location, url).href, error: 'too_many_redirects' });
        return chain;
      }
      try {
        url = new URL(location, url);
      } catch {
        chain.push({ url: String(location).slice(0, 300), error: 'bad_response', detail: 'Invalid Location header' });
        return chain;
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return chain;
    }
  }

  return { follow };
}
