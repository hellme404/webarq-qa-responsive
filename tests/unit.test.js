/* Unit tests: pure functions only, no browser. Run with `npm run test:unit`. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PassThrough } from 'node:stream';

import { writeZip } from '../server/zip.js';
import { decodePng, encodePng, diffImages, thumbnail } from '../server/png.js';
import { sanitizeConditions, sanitizeScroll, DEFAULT_CONDITIONS } from '../server/conditions.js';
import { normalizeUrl, sanitizeAuthList, credentialsFor, sanitizeStorageState, engineOfError } from '../server/session.js';
import { lighthouseConfig, summarize } from '../server/lighthouse.js';
import { parseBreakpoints, sanitizeInspect } from '../server/inspect.js';
import { DEVICES, resolveDevice } from '../server/devices.js';
import { parseSetCookie, cookieMatches, createProbe } from '../server/probe.js';
import { analyzeSecurity, parseCsp } from '../server/security.js';
import { isStagingHost, classifyLink, createLinkChecker, isUnsafeLink } from '../server/links.js';
import { crawlTarget, siteKey, mergeLinks, securityLevel } from '../server/sitecheck.js';
import { overLimits, medianRun, regressions, metricValues, LIMITS } from '../server/perf.js';
import { newStats, record, mergeStats, percentile, statsView, stopReason, planFrom, LOAD_LIMITS } from '../server/loadtest.js';
import http from 'node:http';

/* ---------- ZIP ---------- */

/** Read a stored (uncompressed) ZIP back: name → data, checking each CRC. */
function readZip(buf) {
  const out = new Map();
  for (let p = 0; buf.readUInt32LE(p) === 0x04034b50; ) {
    const crc = buf.readUInt32LE(p + 14);
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extraLen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 30, p + 30 + nameLen);
    const data = buf.subarray(p + 30 + nameLen + extraLen, p + 30 + nameLen + extraLen + size);
    assert.equal(zlib.crc32(data) >>> 0, crc, `CRC of ${name}`);
    out.set(name, data);
    p += 30 + nameLen + extraLen + size;
  }
  return out;
}

test('writeZip writes entries a ZIP reader can read back', async () => {
  const stream = new PassThrough();
  const chunks = [];
  stream.on('data', (c) => chunks.push(c));
  const big = Buffer.alloc(300_000, 7);
  async function* entries() {
    yield { name: 'a/index.html', data: Buffer.from('<h1>hi</h1>') };
    yield { name: 'a\\b\\ünïcode.png', data: big };
  }
  await writeZip(stream, entries());
  stream.end();
  const buf = Buffer.concat(chunks);
  const files = readZip(buf);
  assert.deepEqual([...files.keys()], ['a/index.html', 'a/b/ünïcode.png']);
  assert.equal(files.get('a/index.html').toString(), '<h1>hi</h1>');
  assert.ok(files.get('a/b/ünïcode.png').equals(big));
  // End of central directory: 2 entries.
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.equal(buf.readUInt16LE(eocd + 10), 2);
});

/* ---------- PNG + diff ---------- */

function solid(width, height, [r, g, b]) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([r, g, b, 255], i * 4);
  return { width, height, data };
}

test('PNG encode → decode keeps every pixel', () => {
  const img = solid(37, 23, [10, 200, 30]);
  for (let i = 0; i < img.data.length; i += 4) img.data[i] = i % 251; // some variety for the filters
  const back = decodePng(encodePng(img));
  assert.equal(back.width, 37);
  assert.equal(back.height, 23);
  assert.deepEqual(Buffer.from(back.data), Buffer.from(img.data));
});

test('decodePng rejects what is not a PNG', () => {
  assert.throws(() => decodePng(Buffer.from('GIF89a........')), /not a PNG/);
});

test('diffImages: identical images have no changes', () => {
  const { stats } = diffImages(solid(20, 10, [255, 255, 255]), solid(20, 10, [255, 255, 255]));
  assert.equal(stats.changed, 0);
  assert.equal(stats.ratio, 0);
  assert.equal(stats.sameSize, true);
  assert.deepEqual(stats.bands, []);
});

test('diffImages: changed rows become bands; tiny colour noise is ignored', () => {
  const a = solid(10, 100, [255, 255, 255]);
  const b = solid(10, 100, [250, 252, 255]); // below the threshold everywhere
  for (let y = 40; y < 50; y++) for (let x = 0; x < 10; x++) b.data.set([0, 0, 0, 255], (y * 10 + x) * 4);
  const { stats, image } = diffImages(a, b);
  assert.equal(stats.changed, 100);
  assert.equal(stats.ratio, 0.1);
  assert.deepEqual(stats.bands, [{ y0: 40, y1: 49, px: 100 }]);
  assert.equal(image.data[(45 * 10) * 4], 230); // changed pixel drawn red
});

test('diffImages: a taller page counts the extra area as changed', () => {
  const { stats } = diffImages(solid(10, 10, [0, 0, 0]), solid(10, 15, [0, 0, 0]));
  assert.equal(stats.sameSize, false);
  assert.equal(stats.height, 15);
  assert.equal(stats.changed, 50);
  assert.deepEqual(stats.sizeB, [10, 15]);
});

test('thumbnail keeps the width and shows thin red changes', () => {
  const img = solid(480, 2000, [255, 255, 255]);
  img.data.set([230, 20, 70, 255], (10 * 480 + 100) * 4); // one red pixel
  const th = thumbnail(img, 240, 1.8);
  assert.equal(th.width, 240);
  assert.equal(th.height, 432);
  assert.deepEqual([...th.data.subarray((5 * 240 + 50) * 4, (5 * 240 + 50) * 4 + 3)], [230, 20, 70]);
});

/* ---------- Visitor conditions, scroll sync ---------- */

test('sanitizeConditions falls back to the defaults for bad input', () => {
  assert.deepEqual(sanitizeConditions(null), { ...DEFAULT_CONDITIONS });
  assert.deepEqual(sanitizeConditions({ colorScheme: 'neon', network: 'warp', cpu: 99, locale: 'not a locale!!', timezone: 'Mars/Base' }), { ...DEFAULT_CONDITIONS });
  const ok = sanitizeConditions({ colorScheme: 'dark', reducedMotion: 1, network: 'slow4g', cpu: '4', locale: 'en-US', timezone: 'Asia/Makassar' });
  assert.deepEqual(ok, { colorScheme: 'dark', reducedMotion: true, network: 'slow4g', cpu: 4, locale: 'en-US', timezone: 'Asia/Makassar' });
});

test('sanitizeScroll clamps numbers and limits the selector', () => {
  const s = sanitizeScroll({ sel: 'x'.repeat(2000), frac: 99, probe: -1, ratio: 'abc' });
  assert.equal(s.sel.length, 600);
  assert.equal(s.frac, 3);
  assert.equal(s.probe, 0);
  assert.equal(s.ratio, 0);
});

/* ---------- URLs and logins ---------- */

test('normalizeUrl adds a scheme and blocks other protocols', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('localhost:3000/a'), 'http://localhost:3000/a');
  assert.equal(normalizeUrl('192.168.1.5'), 'http://192.168.1.5/');
  assert.equal(normalizeUrl(''), 'about:blank');
  assert.throws(() => normalizeUrl('file:///etc/passwd'), (err) => err.code === 'protocol_blocked');
  assert.throws(() => normalizeUrl('javascript:alert(1)'), (err) => err.code === 'protocol_blocked');
});

test('sanitizeAuthList keeps well-formed http(s) logins; credentialsFor matches the origin', () => {
  const list = sanitizeAuthList([
    { origin: 'https://staging.example.com/some/path', username: 'qa', password: 'secret' },
    { origin: 'ftp://x', username: 'a', password: 'b' },
    { origin: 'https://nouser.example.com', username: '', password: 'b' },
    null,
  ]);
  assert.deepEqual(list, [{ origin: 'https://staging.example.com', username: 'qa', password: 'secret' }]);
  assert.deepEqual(credentialsFor(list, 'https://staging.example.com/about'), { username: 'qa', password: 'secret', origin: 'https://staging.example.com' });
  assert.equal(credentialsFor(list, 'https://example.com/'), undefined);
});

test('sanitizeStorageState drops bad cookies and fixes SameSite=None without Secure', () => {
  const s = sanitizeStorageState({
    cookies: [{ name: 'a', value: '1', domain: 'x.com', sameSite: 'None', secure: false }, { name: 5, value: 'x', domain: 'x.com' }],
    origins: [{ origin: 'https://x.com', localStorage: [{ name: 'k', value: 'v' }, { name: 1 }] }],
  });
  assert.equal(s.cookies.length, 1);
  assert.equal(s.cookies[0].sameSite, 'Lax');
  assert.deepEqual(s.origins, [{ origin: 'https://x.com', localStorage: [{ name: 'k', value: 'v' }] }]);
  assert.equal(sanitizeStorageState({ cookies: [], origins: [] }), undefined);
});

/* ---------- Inspect ---------- */

test('parseBreakpoints reads min/max-width, range syntax and em, skips print-only', () => {
  const points = parseBreakpoints([
    '(min-width: 768px)',
    'screen and (max-width: 767.98px)',
    '(width >= 1200px)',
    '(40em <= width)',
    'print and (max-width: 500px)',
    '(min-width: 768px) and (max-width: 1023px)',
    '(prefers-color-scheme: dark)',
  ]);
  assert.deepEqual(points, [
    { width: 640, min: 1, max: 0 },
    { width: 767.98, min: 0, max: 1 },
    { width: 768, min: 2, max: 0 },
    { width: 1023, min: 0, max: 1 },
    { width: 1200, min: 1, max: 0 },
  ]);
});

test('sanitizeInspect keeps only known pin actions', () => {
  assert.deepEqual(sanitizeInspect({ x: '12', y: -5, pin: 'toggle' }), { x: 12, y: 0, pin: 'toggle' });
  assert.equal(sanitizeInspect({ x: 1, y: 1, pin: 'drop tables' }).pin, undefined);
});

/* ---------- Devices ---------- */

test('device presets are complete and custom sizes are clamped', () => {
  assert.ok(DEVICES.length >= 20);
  for (const d of DEVICES) {
    assert.ok(d.id && d.name && d.viewport.width > 0 && d.viewport.height > 0, d.id);
    assert.ok(['desktop', 'tablet', 'mobile'].includes(d.category), d.id);
  }
  const iphone = DEVICES.find((d) => d.id === 'iphone-16');
  assert.ok(iphone.screen && iphone.screen.height > iphone.viewport.height, 'iPhone 16 has its screen size (device bars)');
  const c = resolveDevice('custom', { width: 99999, height: 10 });
  assert.equal(c.viewport.width, 3840);
  assert.equal(c.viewport.height, 240);
});

/* ---------- Crash recovery ---------- */

test('engineOfError tells which engine an uncaught Playwright error came from', () => {
  const stack = (frame) => `Error: Assertion error\n    at ${frame} (C:/app/node_modules/playwright-core/lib/server/x.js:1:1)`;
  assert.equal(engineOfError({ stack: stack('WKPage._onTargetCreated') }), 'webkit');
  assert.equal(engineOfError({ stack: stack('FFPage._onCrashed') }), 'firefox');
  assert.equal(engineOfError({ stack: stack('CRSession._onMessage') }), 'chromium');
  assert.equal(engineOfError({ stack: stack('Connection.dispatch') }), 'unknown');
  // Not from Playwright: a real bug in this server, which must not be swallowed.
  assert.equal(engineOfError(new Error('boom')), null);
  assert.equal(engineOfError(undefined), null);
});

/* ---------- Lighthouse ---------- */

test('lighthouseConfig emulates the device screen and user agent', () => {
  const phone = lighthouseConfig({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, userAgent: 'UA-iPhone', mobile: true });
  assert.equal(phone.extends, 'lighthouse:default');
  assert.equal(phone.settings.formFactor, 'mobile');
  assert.deepEqual(phone.settings.screenEmulation, { mobile: true, width: 393, height: 852, deviceScaleFactor: 3, disabled: false });
  assert.equal(phone.settings.emulatedUserAgent, 'UA-iPhone');
  assert.equal(phone.settings.throttling, undefined, 'mobile keeps Lighthouse\'s standard throttling');

  const desk = lighthouseConfig({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, userAgent: 'UA-desk', mobile: false });
  assert.equal(desk.settings.formFactor, 'desktop');
  assert.equal(desk.settings.screenEmulation.width, 1440);
  assert.equal(desk.settings.emulatedUserAgent, 'UA-desk');
  assert.ok(desk.settings.throttling, 'desktop uses Lighthouse\'s desktop throttling');
});

test('summarize keeps scores, metrics and what to fix first', () => {
  const audit = (id, score, extra = {}) => ({ id, title: `Title of \`${id}\` [Learn more](https://x)`, score, scoreDisplayMode: 'numeric', displayValue: '', ...extra });
  const lhr = {
    finalDisplayedUrl: 'https://example.com/',
    fetchTime: '2026-12-08T09:00:00.000Z',
    lighthouseVersion: '13.7.0',
    configSettings: { formFactor: 'mobile', screenEmulation: { width: 393, height: 852 } },
    categories: {
      performance: { score: 0.42, auditRefs: [{ id: 'largest-contentful-paint', group: 'metrics' }, { id: 'small-win' }, { id: 'big-win' }, { id: 'fine' }, { id: 'info' }] },
      accessibility: { score: 0.9, auditRefs: [{ id: 'image-alt', weight: 10 }, { id: 'color-contrast', weight: 7 }] },
      'best-practices': { score: 1, auditRefs: [] },
      seo: { score: null, auditRefs: [] },
    },
    audits: {
      'largest-contentful-paint': audit('largest-contentful-paint', 0.3, { displayValue: '4.1 s' }),
      'small-win': audit('small-win', 0.5, { metricSavings: { LCP: 100 } }),
      'big-win': audit('big-win', 0, { metricSavings: { LCP: 1200, FCP: 300 }, displayValue: 'Est savings 1.5 s' }),
      fine: audit('fine', 1),
      info: audit('info', 0, { scoreDisplayMode: 'informative' }),
      'image-alt': audit('image-alt', 0),
      'color-contrast': audit('color-contrast', 0),
    },
  };
  const s = summarize(lhr, { reportId: 'r1' });
  assert.deepEqual(s.scores, { performance: 42, accessibility: 90, 'best-practices': 100, seo: null });
  assert.deepEqual(s.metrics.map((m) => [m.id, m.value]), [['largest-contentful-paint', '4.1 s']]);
  assert.deepEqual(s.performance.map((a) => a.id), ['big-win', 'small-win'], 'biggest savings first, passing and informative audits left out');
  assert.equal(s.performance[0].title, 'Title of big-win Learn more', 'markdown removed');
  assert.deepEqual(s.issues.accessibility.map((a) => a.id), ['image-alt', 'color-contrast'], 'heaviest weight first');
  assert.equal(s.reportId, 'r1');
  assert.equal(s.screen.width, 393);
});

/* ---------- Security headers ---------- */

test('parseSetCookie and cookieMatches', () => {
  assert.deepEqual(parseSetCookie('sid=a=b; Path=/app; Secure; HttpOnly; SameSite=Lax'), { name: 'sid', value: 'a=b', attrs: { path: '/app', secure: true, httponly: true, samesite: 'Lax' } });
  const u = (s) => new URL(s);
  assert.equal(cookieMatches({ domain: '.example.com', path: '/' }, u('https://www.example.com/x')), true);
  assert.equal(cookieMatches({ domain: 'example.com', path: '/' }, u('https://www.example.com/x')), false, 'host-only cookie');
  assert.equal(cookieMatches({ domain: 'example.com', path: '/app' }, u('https://example.com/application')), false, 'path prefix stops at /');
  assert.equal(cookieMatches({ domain: 'example.com', path: '/', secure: true }, u('http://example.com/')), false);
  assert.equal(cookieMatches({ domain: 'example.com', path: '/', expires: 1 }, u('https://example.com/')), false, 'expired');
});

const NOW = Date.parse('2026-12-08T00:00:00Z');
const level = (r, id) => r.checks.find((c) => c.id === id)?.level;

test('analyzeSecurity: a well protected https site passes', () => {
  const r = analyzeSecurity({
    url: 'https://example.com/',
    now: NOW,
    chain: [
      {
        url: 'https://example.com/',
        status: 200,
        tls: { authorized: true, error: null, protocol: 'TLSv1.3', validTo: '2027-03-01T00:00:00Z', issuer: "Let's Encrypt" },
        headers: {
          'strict-transport-security': 'max-age=31536000; includeSubDomains',
          'content-security-policy': "default-src 'self'; script-src 'self' 'nonce-abc' 'unsafe-inline'; frame-ancestors 'self'",
          'x-content-type-options': 'nosniff',
          'referrer-policy': 'strict-origin-when-cross-origin',
          'permissions-policy': 'camera=()',
          server: 'nginx',
        },
        setCookies: ['laravel_session=x; Path=/; Secure; HttpOnly; SameSite=Lax', 'XSRF-TOKEN=y; Path=/; Secure; SameSite=Lax'],
      },
    ],
    httpChain: [
      { url: 'http://example.com/', status: 301, headers: { location: 'https://example.com/' } },
      { url: 'https://example.com/', status: 200, headers: {} },
    ],
  });
  for (const c of r.checks) assert.equal(c.level, 'pass', `${c.id}: ${JSON.stringify(c)}`);
  assert.equal(r.checks.find((c) => c.id === 'tls').value.daysLeft, 83);
});

test('analyzeSecurity: what a QA tester must hear about', () => {
  const base = { url: 'https://shop.example.com/', status: 200, headers: {}, setCookies: [] };
  // Expired certificate, http:// served without redirect, session cookie without Secure, versions leaked.
  let r = analyzeSecurity({
    url: base.url,
    now: NOW,
    chain: [{ ...base, tls: { error: 'CERT_HAS_EXPIRED', validTo: '2026-11-01T00:00:00Z', protocol: 'TLSv1.2' }, headers: { server: 'Apache/2.4.41 (Ubuntu)', 'x-powered-by': 'PHP/7.4.3', 'strict-transport-security': 'max-age=300' }, setCookies: ['PHPSESSID=1; path=/'] }],
    httpChain: [{ url: 'http://shop.example.com/', status: 200, headers: {} }],
  });
  assert.equal(level(r, 'tls'), 'fail');
  assert.equal(level(r, 'httpRedirect'), 'fail');
  assert.equal(level(r, 'hsts'), 'warn', 'max-age too short');
  assert.equal(level(r, 'cookies'), 'fail');
  assert.match(r.checks.find((c) => c.id === 'cookies').examples[0], /PHPSESSID: Secure, HttpOnly, SameSite/);
  assert.equal(level(r, 'leak'), 'warn');
  assert.equal(level(r, 'csp'), 'warn');
  assert.equal(level(r, 'frame'), 'warn');

  // Certificate about to expire, temporary redirect, CSP allowing inline scripts.
  r = analyzeSecurity({
    url: base.url,
    now: NOW,
    chain: [{ ...base, tls: { validTo: '2026-12-18T00:00:00Z', protocol: 'TLSv1.3' }, headers: { 'content-security-policy': "script-src 'self' 'unsafe-inline' 'unsafe-eval'", 'x-frame-options': 'DENY' } }],
    httpChain: [
      { url: 'http://shop.example.com/', status: 302, headers: {} },
      { url: 'https://shop.example.com/', status: 200, headers: {} },
    ],
  });
  assert.equal(level(r, 'tls'), 'warn');
  assert.equal(level(r, 'httpRedirect'), 'warn');
  assert.deepEqual(r.checks.find((c) => c.id === 'csp').examples, ['unsafe_inline', 'unsafe_eval']);
  assert.equal(level(r, 'frame'), 'pass');

  // Plain http: no https-only checks, cookies need no Secure.
  r = analyzeSecurity({ url: 'http://dev.example.com/', chain: [{ url: 'http://dev.example.com/', status: 200, headers: {}, setCookies: ['sid=1; HttpOnly; SameSite=Lax'] }] });
  assert.equal(level(r, 'https'), 'fail');
  assert.equal(level(r, 'hsts'), undefined);
  assert.equal(level(r, 'cookies'), 'pass');

  // The page could not be requested at all.
  r = analyzeSecurity({ url: 'https://nope.example/', chain: [{ url: 'https://nope.example/', error: 'dns' }] });
  assert.equal(r.error, 'dns');
  assert.deepEqual(r.checks, []);
  assert.deepEqual(parseCsp("default-src 'self'; Script-Src a b"), { 'default-src': ["'self'"], 'script-src': ['a', 'b'] });
});

/* ---------- Links ---------- */

test('isStagingHost', () => {
  for (const h of ['localhost', 'dev2.example.com', 'staging-api.client.co.id', 'uat.shop.example.com', '192.168.1.20', 'site.test', 'app.local', 'demo.client.com']) assert.equal(isStagingHost(h, []), true, h);
  for (const h of ['www.example.com', 'example.com', 'dev.to', 'devices.example.com', 'developer.example.com', 'test.com', 'cdn.jsdelivr.net']) assert.equal(isStagingHost(h, []), false, h);
  assert.equal(isStagingHost('client-preview.agency.net', []), true);
  assert.equal(isStagingHost('proj.agency.net', ['agency.net']), true, 'STAGING_HOSTS');
});

test('classifyLink', () => {
  const page = 'www.example.com';
  const c = (url, r) => classifyLink({ url }, { finalUrl: url, redirects: 0, ...r }, page);
  assert.deepEqual(c('https://www.example.com/a', { status: 200 }), { level: 'ok', reasons: [] });
  assert.deepEqual(c('https://www.example.com/a', { status: 404 }), { level: 'fail', reasons: ['not_found'] });
  assert.deepEqual(c('https://www.example.com/a', { status: 503 }), { level: 'fail', reasons: ['server_error'] });
  assert.deepEqual(c('https://linkedin.com/x', { status: 999 }), { level: 'warn', reasons: ['forbidden'] });
  assert.deepEqual(c('https://gone.example.org/', { status: null, error: 'dns' }), { level: 'fail', reasons: ['dns'] });
  assert.deepEqual(c('https://x.example.org/', { status: null, error: 'timeout' }), { level: 'warn', reasons: ['timeout'] });
  assert.deepEqual(c('https://www.example.com/a', { status: 200, redirects: 1 }), { level: 'info', reasons: ['redirect'] });
  assert.deepEqual(c('https://www.example.com/a', { status: 200, redirects: 3 }), { level: 'warn', reasons: ['redirect_chain'] });
  assert.deepEqual(c('https://staging.example.com/a', { status: 200 }), { level: 'fail', reasons: ['staging'] });
  assert.deepEqual(classifyLink({ url: 'https://dev.example.com/a' }, { status: 200, finalUrl: 'https://dev.example.com/a', redirects: 0 }, 'dev.example.com'), { level: 'ok', reasons: [] }, 'same host as the page');
  const viaRedirect = classifyLink({ url: 'https://www.example.com/old' }, { status: 200, finalUrl: 'http://localhost:8080/new', redirects: 1 }, page);
  assert.equal(viaRedirect.level, 'fail', 'redirects to a local address');
});

test('link checker: redirects, staging password, cookies, rate limit per host, one request per URL', async () => {
  const hits = new Map();
  let active = 0;
  let maxActive = 0;
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) || 0) + 1);
    active++;
    maxActive = Math.max(maxActive, active);
    setTimeout(() => {
      active--;
      if (req.url === '/a') res.writeHead(301, { location: '/b' }).end();
      else if (req.url === '/b') res.writeHead(302, { location: '/c', 'set-cookie': 'check=1; Path=/' }).end();
      else if (req.url === '/c') res.writeHead(req.headers.cookie?.includes('check=1') ? 200 : 400).end();
      else if (req.url === '/private') res.writeHead(req.headers.authorization === `Basic ${Buffer.from('qa:pw').toString('base64')}` ? 200 : 401).end();
      else if (req.url === '/me') res.writeHead(req.headers.cookie === 'login=yes' ? 200 : 403).end();
      else if (req.url === '/big') res.writeHead(200, { 'content-type': 'video/mp4' }).end(Buffer.alloc(8 << 20));
      else res.writeHead(404).end();
    }, 30);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const checker = createLinkChecker({
      userAgent: 'test',
      authList: [{ origin, username: 'qa', password: 'pw' }],
      cookies: [{ name: 'login', value: 'yes', domain: '127.0.0.1', path: '/me' }],
      perHost: 2,
    });
    const urls = ['/a', '/private', '/me', '/big', '/missing', '/x1', '/x2', '/x3', '/a'].map((p) => origin + p);
    const results = await Promise.all(urls.map((u) => checker.check(u)));
    assert.deepEqual(results[0], { ...results[0], status: 200, redirects: 2, chain: [301, 302, 200], finalUrl: `${origin}/c` });
    assert.equal(results[1].status, 200, 'Basic Auth sent to its origin');
    assert.equal(results[2].status, 200, 'cookie sent on its path');
    assert.equal(results[3].status, 200);
    assert.equal(results[4].status, 404);
    assert.equal(hits.get('/a'), 1, 'the same URL is requested once');
    assert.ok(maxActive <= 2, `at most 2 requests at a time to one host (saw ${maxActive})`);
    assert.equal(checker.size, 8);

    const probe = createProbe({});
    const chain = await probe.follow(`${origin}/private`);
    assert.equal(chain[0].status, 401, 'no password for an origin without a saved login');
  } finally {
    server.close();
  }
});

/* ---------- Security & Link module ---------- */

test('isUnsafeLink: log out, delete and cart links are never requested', () => {
  for (const u of ['https://a.com/logout', 'https://a.com/user/log-out?x=1', 'https://a.com/account/signout', 'https://a.com/keluar', 'https://a.com/cart/add?id=3', 'https://a.com/post/5/delete', 'https://a.com/?action=logout'])
    assert.equal(isUnsafeLink(u), true, u);
  for (const u of ['https://a.com/', 'https://a.com/blog/logo-outline', 'https://a.com/removals-company', 'https://a.com/catalog', 'not a url']) assert.equal(isUnsafeLink(u), false, u);
  assert.deepEqual(classifyLink({ url: 'https://a.com/logout' }, { skipped: true }, 'a.com'), { level: 'info', reasons: ['not_followed'] });
});

test('crawlTarget: same site only, pages only, no #hash', () => {
  const key = siteKey('https://www.example.com/');
  assert.equal(key, 'https://example.com');
  assert.equal(crawlTarget('https://example.com/about#team', key), 'https://example.com/about');
  assert.equal(crawlTarget('https://www.example.com/a?b=1', key), 'https://www.example.com/a?b=1');
  assert.equal(crawlTarget('http://example.com/about', key), null, 'another scheme is another site');
  assert.equal(crawlTarget('https://shop.example.com/', key), null);
  assert.equal(crawlTarget('https://example.com/files/price.PDF', key), null);
  assert.equal(crawlTarget('https://example.com/img/a.jpg', key), null);
  assert.equal(crawlTarget('https://example.com/logout', key), null);
  assert.equal(crawlTarget('mailto:a@example.com', key), null);
});

test('mergeLinks and securityLevel: one row per URL with its pages, worst level per page', () => {
  const link = (url, level, count = 1) => ({ url, level, reasons: level === 'fail' ? ['not_found'] : [], count, kind: 'link' });
  const pages = [
    { u: 0, links: { status: 'done', links: [link('https://a.com/x', 'fail'), link('https://a.com/ok', 'ok')] } },
    { u: 1, links: { status: 'done', links: [link('https://a.com/x', 'fail', 2), link('https://a.com/r', 'warn')] } },
    { u: 2, links: { status: 'running' } },
  ];
  const all = mergeLinks(pages);
  assert.deepEqual(all.map((l) => [l.url, l.pages, l.count]), [
    ['https://a.com/x', [0, 1], 3],
    ['https://a.com/r', [1], 1],
    ['https://a.com/ok', [0], 1],
  ]);
  const sec = (levels, error) => ({ state: 'done', result: { error, checks: levels.map((level, i) => ({ id: `c${i}`, level })) } });
  assert.equal(securityLevel(sec(['pass', 'warn', 'info'])), 'warn');
  assert.equal(securityLevel(sec(['pass', 'fail'])), 'fail');
  assert.equal(securityLevel(sec(['pass', 'info'])), 'pass');
  assert.equal(securityLevel(sec([], 'dns')), 'fail');
  assert.equal(securityLevel({ state: 'running' }), null);
});

/* ---------- Performance module ---------- */

const lhRun = (scores, m = {}) => ({
  scores: { performance: null, accessibility: null, 'best-practices': null, seo: null, ...scores },
  metrics: [
    { id: 'largest-contentful-paint', numeric: m.lcp ?? null },
    { id: 'cumulative-layout-shift', numeric: m.cls ?? null },
    { id: 'total-blocking-time', numeric: m.tbt ?? null },
  ],
});

test('overLimits: scores below their limit, metrics above theirs, missing values skipped', () => {
  assert.deepEqual({ ...LIMITS }, { performance: 50, accessibility: 90, 'best-practices': 90, seo: 90, lcp: 2500, cls: 0.1, tbt: 200 });
  assert.ok(Object.isFrozen(LIMITS));
  const run = lhRun({ performance: 49, accessibility: 90, seo: 80 }, { lcp: 2600, cls: 0.1, tbt: null });
  assert.deepEqual(metricValues(run), { lcp: 2600, cls: 0.1, tbt: null, fcp: null, si: null });
  assert.deepEqual(overLimits(run), [
    { id: 'performance', value: 49, limit: 50 },
    { id: 'seo', value: 80, limit: 90 },
    { id: 'lcp', value: 2600, limit: 2500 },
  ]);
  assert.deepEqual(overLimits(lhRun({ performance: 50, seo: 90 }, { lcp: 2500, cls: 0.1, tbt: 200 })), [], 'a value on the limit is within it');
});

test('medianRun and regressions', () => {
  const runs = [lhRun({ performance: 70 }), lhRun({ performance: 55 }), lhRun({ performance: 62 })];
  assert.equal(medianRun(runs).scores.performance, 62);
  assert.equal(medianRun(runs.slice(0, 2)).scores.performance, 55, 'of two, the lower one');
  assert.equal(medianRun([runs[0]]).scores.performance, 70);
  const before = lhRun({ performance: 80, accessibility: 95, seo: 90 });
  assert.deepEqual(regressions(lhRun({ performance: 70, accessibility: 86, seo: 100 }), before), [{ id: 'performance', before: 80, after: 70 }]);
  assert.deepEqual(regressions(lhRun({ performance: 71 }), before), [], '9 points is noise');
  assert.deepEqual(regressions(lhRun({ performance: 10 }), null), []);
});

test('load test statistics: percentiles within 2 %, errors, merge', () => {
  const s = newStats();
  for (let i = 1; i <= 1000; i++) record(s, { ms: i, status: 200, bytes: 10 });
  record(s, { status: 500, ms: 5 });
  record(s, { error: 'timeout', ms: 30_000 });
  assert.ok(Math.abs(percentile(s, 0.5) - 500) <= 10, String(percentile(s, 0.5)));
  assert.ok(Math.abs(percentile(s, 0.95) - 950) <= 19, String(percentile(s, 0.95)));
  assert.equal(percentile(s, 1), 1000, 'never above the slowest answer');
  assert.equal(percentile(newStats(), 0.5), null);
  const v = statsView(s, 10);
  assert.equal(v.requests, 1002);
  assert.equal(v.errors, 2);
  assert.deepEqual(v.codes, { 200: 1000, 500: 1, timeout: 1 });
  assert.equal(v.rps, 100.2);
  assert.equal(v.maxMs, 1000, 'a timeout is not a response time');
  const m = mergeStats([s, s]);
  assert.equal(m.count, 2004);
  assert.equal(percentile(m, 0.5), percentile(s, 0.5));
});

test('load test stop rules: error rate, slow, stalled, only after 5 seconds', () => {
  const sec = (n, { status = 200, ms = 50, errors = 0 } = {}) => {
    const s = newStats();
    for (let i = 0; i < n; i++) record(s, { status: i < errors ? 500 : status, ms });
    return { stats: s };
  };
  const five = (w) => Array.from({ length: 5 }, () => w);
  assert.equal(stopReason(five(sec(10)), { elapsedSec: 5 }), null);
  assert.equal(stopReason([sec(10, { errors: 10 })], { elapsedSec: 1 }), null, 'not in the first seconds');
  assert.deepEqual(stopReason(five(sec(10, { errors: 6 })), { elapsedSec: 5 }), { code: 'error_rate', params: { rate: 60 } });
  assert.equal(stopReason(five(sec(10, { errors: 5 })), { elapsedSec: 5 }), null, 'exactly half is not more than half');
  assert.equal(stopReason(five(sec(3, { errors: 3 })), { elapsedSec: 5 }), null, 'too few requests to judge');
  assert.equal(stopReason(five(sec(4, { ms: 12_000 })), { elapsedSec: 5 }).code, 'slow');
  assert.equal(stopReason(five(sec(0)), { elapsedSec: 20, inFlight: 3 }).code, 'stalled');
  assert.equal(stopReason(five(sec(0)), { elapsedSec: 20, inFlight: 0 }), null);
});

test('load test plan: consent, limits, one site, safe links, POST bodies', () => {
  const code = (body) => {
    try {
      planFrom(body);
      return 'ok';
    } catch (e) {
      return e.code;
    }
  };
  const url = 'https://staging.example.test/';
  assert.equal(code({ requests: [{ url }] }), 'load_no_consent');
  assert.equal(code({ consent: true, requests: [] }), 'load_no_requests');
  assert.equal(code({ consent: true, users: LOAD_LIMITS.users + 1, requests: [{ url }] }), 'load_too_many_users');
  assert.equal(code({ consent: true, durationSec: LOAD_LIMITS.durationSec + 1, requests: [{ url }] }), 'load_bad_duration');
  assert.equal(code({ consent: true, requests: [{ url }, { url: 'https://other.example.test/' }] }), 'load_mixed_hosts');
  assert.equal(code({ consent: true, requests: [{ url: `${url}logout` }] }), 'load_unsafe_url');
  assert.equal(code({ consent: true, requests: [{ method: 'DELETE', url }] }), 'load_bad_method');
  assert.equal(code({ consent: true, requests: Array.from({ length: 11 }, () => ({ method: 'POST', url })) }), 'load_too_many_posts');
  assert.ok(Object.isFrozen(LOAD_LIMITS));
  const p = planFrom({ consent: true, users: 20, durationSec: 60, rampSec: 999, requests: [{ url: 'staging.example.test/a' }, { method: 'post', url: `${url}api`, body: '{"a":1}', headers: { Host: 'evil', 'X-Key': 'k\r\nInjected: 1' } }] });
  assert.equal(p.rampSec, 30, 'ramp-up is at most half the test');
  assert.equal(p.requests[0].url, 'https://staging.example.test/a');
  assert.equal(p.requests[1].method, 'POST');
  assert.equal(p.requests[1].headers['content-type'], 'application/json');
  assert.equal(p.requests[1].headers.host, undefined, 'Host cannot be set');
  assert.equal(p.requests[1].headers['x-key'], 'k  Injected: 1', 'no header injection');
});
