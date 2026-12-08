/* Security headers of a page: HTTPS and its redirect, the TLS certificate, the usual protective
 * headers, cookie flags and headers that give away server versions. Passive: one ordinary request
 * for the page (and one for its http:// address), the same a visitor's browser makes.
 *
 * Levels: fail = fix before go-live (no HTTPS, bad certificate, http:// not redirected, a session
 * cookie that can travel over plain http), warn = a missing or weak protection, info = good to have. */

import { parseSetCookie } from './probe.js';

const DAY = 86_400_000;
const HSTS_MIN_S = 180 * 24 * 3600; // what most scanners ask for (6 months)
const CERT_WARN_DAYS = 21;
const SESSION_COOKIE = /sess|^sid$|_sid$|auth|token|login|remember|jwt|identity/i;
const READABLE_BY_DESIGN = /xsrf|csrf/i; // frameworks let scripts read these on purpose
const LEAK_HEADERS = ['server', 'x-powered-by', 'x-aspnet-version', 'x-aspnetmvc-version', 'x-generator', 'x-drupal-cache', 'x-runtime'];

const clip = (s, n = 300) => (s && s.length > n ? `${s.slice(0, n)}…` : s);

/** "default-src 'self'; script-src a b" → { 'default-src': ["'self'"], 'script-src': ['a', 'b'] } */
export function parseCsp(value) {
  const out = {};
  for (const part of String(value || '').split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !(name.toLowerCase() in out)) out[name.toLowerCase()] = sources;
  }
  return out;
}

function cspCheck(csp, reportOnly) {
  if (!csp) return reportOnly ? { level: 'warn', value: `Report-Only: ${clip(reportOnly)}`, examples: ['report_only'] } : { level: 'warn' };
  const d = parseCsp(csp);
  const script = d['script-src'] || d['default-src'];
  const notes = [];
  if (!script) notes.push('no_script_src');
  else {
    const strict = script.some((s) => /^'(nonce-|sha(256|384|512)-|strict-dynamic')/i.test(s));
    if (script.includes("'unsafe-inline'") && !strict) notes.push('unsafe_inline');
    if (script.includes("'unsafe-eval'")) notes.push('unsafe_eval');
    if (script.some((s) => s === '*' || /^(https?:|data:)$/i.test(s))) notes.push('wildcard');
  }
  return { level: notes.length ? 'warn' : 'pass', value: clip(csp), examples: notes };
}

function cookieCheck(setCookies, https) {
  const byName = new Map();
  for (const sc of setCookies) {
    const c = parseSetCookie(sc);
    if (!c.name) continue;
    // A cookie being deleted needs no flags.
    if (c.attrs['max-age'] !== undefined && Number(c.attrs['max-age']) <= 0) continue;
    if (typeof c.attrs.expires === 'string' && Date.parse(c.attrs.expires) < Date.now()) continue;
    byName.set(c.name, c);
  }
  let worst = 'pass';
  const rank = { pass: 0, info: 1, warn: 2, fail: 3 };
  const raise = (l) => rank[l] > rank[worst] && (worst = l);
  const examples = [];
  for (const { name, attrs } of byName.values()) {
    const session = SESSION_COOKIE.test(name) && !READABLE_BY_DESIGN.test(name);
    const missing = [];
    const sameSite = typeof attrs.samesite === 'string' ? attrs.samesite.toLowerCase() : null;
    if (https && !attrs.secure) {
      missing.push('Secure');
      raise(session ? 'fail' : 'warn');
    }
    if (session && !attrs.httponly) {
      missing.push('HttpOnly');
      raise('warn');
    }
    if (sameSite === 'none' && !attrs.secure) {
      missing.push('Secure (SameSite=None)');
      raise('fail');
    } else if (!sameSite) {
      missing.push('SameSite');
      raise('info');
    }
    if (missing.length) examples.push(`${name}: ${missing.join(', ')}`);
  }
  return { level: worst, value: byName.size, examples };
}

/**
 * The checks for one page, from the redirect chain of the page and of its http:// address
 * (see probe.js). Pure, so it is unit tested with made-up responses.
 * Each check: { id, level: pass|warn|fail|info, value?, examples? } (as in audit.js).
 */
export function analyzeSecurity({ url, chain, httpChain, now = Date.now() }) {
  const final = chain[chain.length - 1];
  const base = { url, finalUrl: final.url, redirects: chain.length - 1, chain: chain.map((h) => ({ url: h.url, status: h.status ?? null, ...(h.error && { error: h.error }) })), at: now };
  if (final.error) return { ...base, error: final.error, detail: final.detail, checks: [] };

  const h = final.headers || {};
  const https = final.url.startsWith('https:');
  const checks = [];
  const add = (id, level, value, examples) =>
    checks.push({ id, level, ...(value !== undefined && value !== null && value !== '' && { value }), ...(examples?.length && { examples: examples.slice(0, 10) }) });

  add('https', https ? 'pass' : 'fail');

  if (https && httpChain?.length) {
    const first = httpChain[0];
    const last = httpChain[httpChain.length - 1];
    if (first.error) add('httpRedirect', 'info', first.error);
    else {
      const hops = httpChain.filter((x) => x.status >= 300 && x.status < 400);
      const path = `${hops.map((x) => x.status).join(' → ')} → ${last.url}`;
      if (last.error || !last.url.startsWith('https:')) add('httpRedirect', 'fail', last.error ? `${path} (${last.error})` : `HTTP ${first.status}`);
      else add('httpRedirect', hops.every((x) => x.status === 301 || x.status === 308) ? 'pass' : 'warn', path);
    }
  }

  const tls = final.tls;
  if (https && tls) {
    const daysLeft = tls.validTo ? Math.floor((Date.parse(tls.validTo) - now) / DAY) : null;
    const old = /^(SSLv3|TLSv1(\.1)?)$/.test(tls.protocol || '');
    const level = tls.error || (daysLeft !== null && daysLeft < 0) ? 'fail' : (daysLeft !== null && daysLeft < CERT_WARN_DAYS) || old ? 'warn' : 'pass';
    add('tls', level, { protocol: tls.protocol, issuer: tls.issuer, validTo: tls.validTo, daysLeft, error: tls.error });
  }

  if (https) {
    const hsts = h['strict-transport-security'];
    const maxAge = Number(/max-age\s*=\s*"?(\d+)/i.exec(hsts || '')?.[1] ?? NaN);
    add('hsts', hsts && maxAge >= HSTS_MIN_S ? 'pass' : 'warn', hsts);
  }

  const csp = cspCheck(h['content-security-policy'], h['content-security-policy-report-only']);
  add('csp', csp.level, csp.value, csp.examples);

  const xfo = h['x-frame-options'];
  const ancestors = parseCsp(h['content-security-policy'])['frame-ancestors'];
  if (ancestors) add('frame', ancestors.includes('*') ? 'warn' : 'pass', `frame-ancestors ${ancestors.join(' ')}`);
  else if (xfo) add('frame', /^(deny|sameorigin)$/i.test(xfo.trim()) ? 'pass' : 'warn', xfo);
  else add('frame', 'warn');

  const nosniff = h['x-content-type-options'];
  add('nosniff', /^nosniff$/i.test((nosniff || '').trim()) ? 'pass' : 'warn', nosniff);

  const referrer = h['referrer-policy'];
  // Without the header browsers use strict-origin-when-cross-origin, which is fine.
  add('referrer', !referrer ? 'info' : /(^|,)\s*(unsafe-url|no-referrer-when-downgrade)\s*$/i.test(referrer) ? 'warn' : 'pass', referrer);

  add('permissions', h['permissions-policy'] ? 'pass' : 'info', clip(h['permissions-policy'], 200));

  const cookies = cookieCheck(chain.flatMap((x) => x.setCookies || []), https);
  add('cookies', cookies.level, cookies.value, cookies.examples);

  const leaks = LEAK_HEADERS.filter((k) => h[k]).map((k) => `${k}: ${clip(String(h[k]), 120)}`);
  const versioned = leaks.filter((l) => /\d/.test(l.split(': ')[1]));
  add('leak', versioned.length ? 'warn' : leaks.some((l) => !l.startsWith('server:')) ? 'info' : 'pass', undefined, leaks);

  const acao = h['access-control-allow-origin'];
  if (acao) add('cors', acao.trim() === '*' ? (/^true$/i.test(h['access-control-allow-credentials'] || '') ? 'fail' : 'info') : 'pass', acao);

  return { ...base, status: final.status, checks };
}

/** Request the page (and its http:// address) with the device's identity, then analyze. */
export async function checkSecurity(probe, url, { signal } = {}) {
  const chain = await probe.follow(url, { signal });
  const final = chain[chain.length - 1];
  let httpChain = null;
  if (!final.error && final.url.startsWith('https:')) {
    if (chain[0].url.startsWith('http:')) httpChain = chain; // the tester typed http://: that is the test
    else {
      const u = new URL(final.url);
      if (!u.port) {
        u.protocol = 'http:';
        httpChain = await probe.follow(u.href, { maxRedirects: 5, signal });
      }
    }
  }
  return analyzeSecurity({ url, chain, httpChain });
}
