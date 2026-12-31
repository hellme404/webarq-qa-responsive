/* Unit tests: pure functions only, no browser. Run with `npm run test:unit`. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PassThrough } from 'node:stream';

import { writeZip } from '../server/zip.js';
import { decodePng, encodePng, diffImages, thumbnail } from '../server/png.js';
import { sanitizeConditions, sanitizeScroll, DEFAULT_CONDITIONS } from '../server/conditions.js';
import { normalizeUrl, sanitizeAuthList, credentialsFor, sanitizeStorageState, engineOfError } from '../server/session.js';
import { lighthouseConfig, summarize, STANDARD_DEVICES } from '../server/lighthouse.js';
import { parseBreakpoints, sanitizeInspect } from '../server/inspect.js';
import { DEVICES, resolveDevice } from '../server/devices.js';
import { parseSetCookie, cookieMatches, createProbe } from '../server/probe.js';
import { analyzeSecurity, parseCsp } from '../server/security.js';
import { isStagingHost, classifyLink, createLinkChecker, isUnsafeLink } from '../server/links.js';
import { crawlTarget, siteKey, mergeLinks, securityLevel } from '../server/sitecheck.js';
import { overLimits, medianRun, regressions, metricValues, LIMITS } from '../server/perf.js';
import { newStats, record, mergeStats, percentile, statsView, stopReason, planFrom, encodeStats, decodeStats, verdictOf, contentTypeFor, LOAD_LIMITS } from '../server/loadtest.js';
import { cleanForm, formOfRun, formToKeep } from '../server/load-plans.js';
import { fillSecrets, formPrint, maskedParts, openSecrets, plainForm, secretsOf, withSecrets } from '../public/load-projects.js';
import { LOG, createLog, decodeLines, encodeLines, findLines } from '../server/load-log.js';
import { explainVerdict, errorKind } from '../public/load-verdict.js';
import { ADVICE_STRINGS, ADVICE_KEYS, groupLinks, securityAdvice, headerSnippet, seoAdvice, robotsAdvice, sitemapAdvice, a11yAdvice } from '../public/site-advice.js';
import { securityScore, seoScore, a11yScore, scoreLevel } from '../public/site-score.js';
import { readJmx, parseXml, csvWithHeader, JMX_FUNCTIONS } from '../public/jmx.js';
import { scannedUrls, findUrls, markParts } from '../public/scanned-urls.js';
import { fill, refsOf, isVarName, parseJsonPath, jsonPathValues, parseJsonCheck, valueText, parseStatusList, statusIn, parseCsv, newJar, storeCookies, cookieHeader, cookieValue, maskText, maskHeaders, maskResponseHeaders, shownValue, runRegex, MASK, FUNCTIONS } from '../server/scenario.js';
import { createStore, openStores, historySettings } from '../server/store.js';
import { parseRobots, rulesFor, robotsRule, robotsAllows, robotsReport, parseSitemap, sitemapReport, fetchSitemaps, sitemapPages, pageSeo, duplicateGroups, seoTotals, a11yTotals, a11yBrief, checkRows, isHidden } from '../server/seo.js';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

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

test("the Performa module measures as Lighthouse's own phone and desktop", () => {
  const size = ({ viewport, deviceScaleFactor }) => [viewport.width, viewport.height, deviceScaleFactor];
  assert.deepEqual(size(STANDARD_DEVICES.mobile), [412, 823, 1.75]);
  assert.deepEqual(size(STANDARD_DEVICES.desktop), [1350, 940, 1]);
  assert.match(STANDARD_DEVICES.mobile.userAgent, /Android.*Mobile/);
  assert.doesNotMatch(STANDARD_DEVICES.desktop.userAgent, /Mobile/);
});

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

/* ---------- Site Audit module: crawl and links ---------- */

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
  const failed = lhRun({ performance: null });
  assert.equal(medianRun([failed, runs[0], failed]).scores.performance, 70, 'a run that measured nothing does not hide one that did');
  assert.equal(medianRun([failed, failed]), failed);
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
  // With loops every page has to get its result: slow is what the tester wants to see, failing is not.
  assert.equal(stopReason(five(sec(4, { ms: 12_000 })), { elapsedSec: 5, loops: 1 }), null);
  assert.equal(stopReason(five(sec(0)), { elapsedSec: 20, inFlight: 3, loops: 1 }), null);
  assert.equal(stopReason(five(sec(10, { errors: 6 })), { elapsedSec: 5, loops: 1 }).code, 'error_rate');
});

test('load test statistics of a few answers are those of JMeter: lines, average, throughput', () => {
  const s = newStats();
  // Five answers, one a second; the first one, not cached yet, took 6424 ms.
  [6424, 125, 134, 134, 140].forEach((ms, i) => record(s, { ms, status: 200, bytes: 1024 }, null, 6424 + i * 1000));
  const v = statsView(s, 60);
  const near = (a, b) => assert.ok(Math.abs(a - b) <= b * 0.02 + 1, `${a}, expected ${b}`);
  assert.deepEqual([v.meanMs, v.minMs, v.maxMs], [1391, 125, 6424]);
  near(v.p50, 134);
  near(v.p90, 140); // the 4th of 5, not the slowest
  assert.deepEqual([v.p95, v.p99], [6424, 6424]);
  assert.equal(v.rps.toFixed(3), (5 / 10.424).toFixed(3), 'from its first request to its last answer, not over the whole test');
  assert.equal(statsView(mergeStats([s, newStats()]), 60).rps, v.rps);
  const old = newStats();
  record(old, { ms: 10, status: 200 });
  assert.equal(statsView(old, 10).rps, 0.1, 'a result saved before the times were kept');
});

test('load test plan: loops per user (JMeter Loop Count) instead of a duration', () => {
  const plan = (over) => planFrom({ consent: true, requests: [{ url: 'https://staging.example.test/' }], ...over });
  const one = plan({ users: 5, rampSec: 1, loops: 1, thinkMs: 0 });
  assert.deepEqual([one.users, one.rampSec, one.loops, one.thinkMs], [5, 1, 1, 0]);
  assert.equal(one.durationSec, LOAD_LIMITS.durationSec, 'the longest test is still the limit');
  assert.equal(plan({ loops: 3, rampSec: 100 }).rampSec, 100);
  assert.equal(plan({ durationSec: 60 }).loops, null);
  assert.equal(plan({ durationSec: 60, rampSec: 100 }).rampSec, 30, 'with a duration, everyone is in halfway');
  for (const loops of [0, -1, LOAD_LIMITS.loops + 1, 'x']) assert.throws(() => plan({ loops }), { code: 'load_bad_loops' });
});

test('load test plan (URL list): consent, limits, one site, safe links, POST bodies', () => {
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
  assert.equal(code({ consent: true, requests: [{ method: 'DELETE', url }] }), 'load_bad_method', 'a list sends GET and POST only: other methods need a scenario');
  assert.equal(code({ consent: true, requests: Array.from({ length: LOAD_LIMITS.writes + 1 }, () => ({ method: 'POST', url })) }), 'load_too_many_writes');
  assert.ok(Object.isFrozen(LOAD_LIMITS));
  const p = planFrom({ consent: true, users: 20, durationSec: 60, rampSec: 999, requests: [{ url: 'staging.example.test/a' }, { method: 'post', url: `${url}api`, body: '{"a":1}', headers: { Host: 'evil', 'X-Key': 'k\r\nInjected: 1' } }] });
  assert.equal(p.rampSec, 30, 'ramp-up is at most half the test');
  assert.equal(p.mode, 'list');
  assert.equal(p.steps[0].url, 'https://staging.example.test/a');
  assert.equal(p.steps[1].method, 'POST');
  assert.equal(p.steps[1].headers['content-type'], 'application/json');
  assert.equal(p.steps[1].headers.host, undefined, 'Host cannot be set');
  assert.equal(p.steps[1].headers['x-key'], 'k  Injected: 1', 'no header injection');
  assert.deepEqual(p.criteria, { p95Ms: 1000, errorPct: 1 }, 'the usual pass criteria');
  assert.deepEqual(p.apdex, { t: 500, f: 1500 }, 'JMeter defaults');
});

/* ---------- Load test scenarios (as in JMeter) ---------- */

test('scenario variables: ${names}, functions, nesting; unknown names stay as they are', () => {
  assert.equal(fill('/u/${id}?q=${__urlencode(${q})}', { id: '7', q: 'a b&c' }), '/u/7?q=a%20b%26c', 'innermost first');
  assert.equal(fill('${__threadNum}-${__iteration}', {}, { user: 3, iteration: 2 }), '3-2');
  assert.equal(fill('${nope} ${__nope()}'), '${nope} ${__nope()}');
  assert.match(fill('${__UUID()}'), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  for (let i = 0; i < 50; i++) {
    const n = Number(fill('${__Random(5,7)}'));
    assert.ok(n >= 5 && n <= 7, String(n));
  }
  assert.match(fill('${__RandomString(6,ab)}'), /^[ab]{6}$/);
  assert.match(fill('${__time()}'), /^\d{13}$/);
  assert.deepEqual(refsOf('${a}/${__UUID()}/${__urlencode(${b})}'), { vars: ['a', 'b'], functions: ['__UUID', '__urlencode'] });
  assert.ok(isVarName('csrf') && isVarName('user.email') && isVarName('_x'));
  assert.ok(!isVarName('__x') && !isVarName('1a') && !isVarName('a b') && !isVarName(''), 'names of functions, digits first, spaces');
});

test('JSON path: keys, indexes, wildcards, deep scan; JSON checks', () => {
  const doc = { data: { items: [{ id: 1, slug: 'a' }, { id: 2 }], 'odd key': 'x', token: 't' }, n: null };
  const get = (p) => jsonPathValues(doc, parseJsonPath(p));
  assert.deepEqual(get('$.data.items[*].id'), [1, 2]);
  assert.deepEqual(get('$.data.items[-1].id'), [2]);
  assert.deepEqual(get("$.data['odd key']"), ['x']);
  assert.deepEqual(get('$..id'), [1, 2]);
  assert.deepEqual(get('$.data.missing.id'), []);
  assert.deepEqual(get('$.n'), [null]);
  assert.equal(parseJsonPath('data.x'), null, 'starts with $');
  assert.equal(parseJsonPath('$.a b'), null);
  assert.deepEqual(parseJsonCheck('$.status = ok').expected, 'ok');
  assert.equal(parseJsonCheck('$.data.id').expected, undefined, 'exists');
  assert.equal(parseJsonCheck('$.name == "x y"').expected, 'x y');
  assert.equal(parseJsonCheck('status = ok'), null);
  assert.equal(valueText({ a: 1 }), '{"a":1}');
  assert.equal(valueText(null), 'null');
  assert.equal(valueText(12), '12');
});

test('status lists: codes, 2xx, ranges', () => {
  assert.deepEqual(parseStatusList('200, 302'), [[200, 200], [302, 302]]);
  assert.deepEqual(parseStatusList('2xx'), [[200, 299]]);
  assert.deepEqual(parseStatusList('301-308'), [[301, 308]]);
  for (const bad of ['', 'abc', '308-301', '600', '20']) assert.equal(parseStatusList(bad), null, bad);
  assert.ok(statusIn(parseStatusList('2xx, 404'), 404));
  assert.ok(!statusIn(parseStatusList('2xx, 404'), 500));
});

test('CSV test data: delimiter from the header row, quotes, empty lines, errors', () => {
  assert.deepEqual(parseCsv('email;password\r\na@x;"p;w ""1"""\r\n\r\nb@x;pw2'), { columns: ['email', 'password'], rows: [['a@x', 'p;w "1"'], ['b@x', 'pw2']] });
  assert.deepEqual(parseCsv('﻿q\nsepatu merah\n').columns, ['q'], 'Excel BOM');
  assert.deepEqual(parseCsv('a\tb\n1\t2').rows, [['1', '2']]);
  assert.deepEqual(parseCsv('a,b\n1').rows, [['1', '']], 'missing cells are empty');
  assert.deepEqual(parseCsv('note\n"two\nlines"').rows, [['two\nlines']]);
  assert.equal(parseCsv('').error.code, 'load_csv_empty');
  assert.equal(parseCsv('a,b\n').error.code, 'load_csv_empty');
  assert.equal(parseCsv('a,a\n1,2').error.code, 'load_csv_bad_column');
  assert.deepEqual(parseCsv('1st\nx').error, { code: 'load_csv_bad_column', params: { name: '1st' } });
  assert.equal(parseCsv('a\n1\n2\n3', { maxRows: 2 }).error.code, 'load_csv_too_many_rows');
  assert.equal(parseCsv('a,b,c', { maxColumns: 2 }).error.code, 'load_csv_too_many_columns');
});

test('cookie jar: one per user, path, domain, deletion, Laravel XSRF-TOKEN decoded', () => {
  const now = Date.now();
  const at = (u) => new URL(u);
  const login = at('https://shop.example.test/account/login');
  const jar = newJar();
  storeCookies(jar, ['sid=abc; Path=/; HttpOnly', 'XSRF-TOKEN=a%2Fb%3D; Path=/', 'cart=1', 'evil=1; Domain=other.test', 'wide=1; Domain=example.test; Path=/'], login, now);
  assert.ok(!jar.some((c) => c.name === 'evil'), 'a cookie for another site is refused');
  assert.deepEqual(cookieHeader(jar, at('https://shop.example.test/')).split('; ').sort(), ['XSRF-TOKEN=a%2Fb%3D', 'sid=abc', 'wide=1']);
  assert.match(cookieHeader(jar, at('https://shop.example.test/account/orders')), /^cart=1; /, 'the longest path first; default path /account');
  assert.equal(cookieHeader(jar, at('https://www.example.test/')), 'wide=1');
  assert.equal(cookieValue(jar, 'XSRF-TOKEN', login), 'a/b=');
  assert.equal(cookieValue(jar, 'nope', login), undefined);
  storeCookies(jar, 'sid=; Path=/; Max-Age=0', login, now);
  assert.ok(!jar.some((c) => c.name === 'sid'), 'Max-Age=0 deletes');
  storeCookies(jar, 'sid=new; Path=/', login, now);
  storeCookies(jar, 'sid=newer; Path=/', login, now);
  assert.equal(jar.filter((c) => c.name === 'sid').length, 1, 'replaced, not added');
  storeCookies(jar, Array.from({ length: 80 }, (_, i) => `c${i}=1; Path=/`), login, now);
  assert.ok(jar.length <= 50);
  const seeded = newJar([{ name: 'laravel_session', value: 'x', domain: 'shop.example.test', path: '/' }]);
  assert.equal(cookieHeader(seeded, at('https://shop.example.test/')), 'laravel_session=x', 'starts from the shared login');
});

test('masking: passwords, tokens and session cookies are never shown, ${variables} are', () => {
  assert.equal(maskText('_token=abc&email=a%40x&password=p%26w'), `_token=${MASK}&email=a%40x&password=${MASK}`);
  assert.equal(maskText('{"password":"x","user":"u","api_key":123}'), `{"password":"${MASK}","user":"u","api_key":"${MASK}"}`);
  assert.equal(maskText('email=${email}&password=${password}'), 'email=${email}&password=${password}', 'a reference, not a secret');
  assert.equal(maskText('https://x.test/cb?q=a&token=zzz'), `https://x.test/cb?q=a&token=${MASK}`);
  assert.equal(maskText('spin=1&pinned=2&pin=3'), `spin=1&pinned=2&pin=${MASK}`);
  assert.equal(maskText('<meta content="t1" name="csrf-token"><input name=\'_token\' value=\'t2\'><input name="q" value="tea">'), `<meta content="${MASK}" name="csrf-token"><input name='_token' value="${MASK}"><input name="q" value="tea">`);
  assert.deepEqual(maskHeaders({ authorization: 'Bearer x', 'x-xsrf-token': '${xsrf}', 'x-api-key': 'k', accept: 'a' }), { authorization: MASK, 'x-xsrf-token': '${xsrf}', 'x-api-key': MASK, accept: 'a' });
  assert.deepEqual(maskResponseHeaders({ 'set-cookie': ['sid=abc; Path=/; HttpOnly', 'lang=id'], 'content-type': 'text/html' }), { 'set-cookie': [`sid=${MASK}; Path=/; HttpOnly`, `lang=${MASK}`], 'content-type': 'text/html' });
  assert.equal(shownValue('password', 'x'), MASK);
  assert.equal(shownValue('productId', '13'), '13');
  assert.equal(shownValue('q', 'x'.repeat(300)).length, 201, 'long values shortened');
});

test('regular expressions of testers run with a time limit; the server keeps working', async () => {
  const page = '<meta name="csrf-token" content="abc"><meta content="def">';
  assert.deepEqual((await runRegex({ source: 'content="([^"]+)"', text: page })).matches, ['abc']);
  assert.deepEqual((await runRegex({ source: 'content="([^"]+)"', text: page, all: true })).matches, ['abc', 'def']);
  assert.deepEqual((await runRegex({ source: '\\d+', text: 'a12b3', all: true })).matches, ['12', '3'], 'the whole match without a group');
  const bad = await runRegex({ source: '(', text: 'x' });
  assert.ok(bad.error && !bad.matches.length);
  const t0 = Date.now();
  const slow = await runRegex({ source: '(a+)+$', text: `${'a'.repeat(40)}!`, timeoutMs: 200 });
  assert.equal(slow.timeout, true);
  assert.ok(Date.now() - t0 < 3000, `stopped after ${Date.now() - t0} ms`);
  assert.deepEqual((await runRegex({ source: 'b(.)', text: 'abc' })).matches, ['c'], 'a new worker after the timeout');
});

const jmxOf = (group, inner) => `<jmeterTestPlan><hashTree><TestPlan testclass="TestPlan"/><hashTree><ThreadGroup testclass="ThreadGroup" testname="A">${group || '<stringProp name="ThreadGroup.num_threads">1</stringProp>'}</ThreadGroup><hashTree>${inner}</hashTree></hashTree></hashTree></jmeterTestPlan>`;
const jmxHttp = (path, more = '', kids = '') => `<HTTPSamplerProxy testclass="HTTPSamplerProxy" testname="R"><stringProp name="HTTPSampler.path">${path}</stringProp>${more}</HTTPSamplerProxy><hashTree>${kids}</hashTree>`;

test('JMeter import: thread group, requests with what applies to them, and notes for the rest', () => {
  const { form, csv, notes } = readJmx(fs.readFileSync(new URL('./fixtures/shop.jmx', import.meta.url), 'utf8'));
  assert.deepEqual([form.users, form.rampSec, form.loops, form.infinite, form.pauseSec], [25, 120, 3, false, 1.5], 'the disabled group is not read');
  const [page, login, search, ...rest] = form.scenario.steps;
  assert.equal(rest.length, 0, 'the request to another site is left out');
  assert.equal(form.scenario.onError, 'next');
  assert.deepEqual([page.url, page.name, page.once, page.headers], ['https://staging.example.test/login', 'Login page', true, 'Accept: text/html\nX-Env: qa']);
  assert.deepEqual(page.extract, [{ name: 'csrf', pick: 'first', fallback: 'none', from: 'regex', expr: 'name="_token" value="([^"]+)"' }]);
  assert.deepEqual(login.params, [{ name: '_token', value: '${csrf}' }, { name: 'email', value: '${email}' }, { name: 'next', value: '/cart now' }], 'an encoded value is not encoded twice');
  assert.deepEqual(login.assert, [{ type: 'text', value: 'Rp 10.000' }]);
  assert.deepEqual([search.method, search.name, search.once, search.follow, search.params, search.body], ['PUT', '', false, false, [], '{"q": "a & b", "id": "${__UUID()}"}']);
  assert.equal(search.headers, 'accept: application/json\nX-Env: qa', 'the header closest to the request wins');
  assert.deepEqual(search.extract, [{ name: 'id', from: 'json', expr: '$.data[*].id', pick: 'random', fallback: '7' }]);
  assert.deepEqual(search.assert, [{ type: 'json', value: '$.status = ok' }], '20\\d is not a list of codes this tool knows');
  const about = Object.fromEntries(notes.map((n) => [n.id, n.names || [n.key, n.from, n.to]]));
  assert.deepEqual(about, { clamped: ['rampSec', 500, 120], property: ['users'], controller: ['Only members'], unsupported: ['ids (JSONPostProcessor)', 'Code (ResponseAssertion)', 'Groovy script (JSR223PostProcessor)'], otherSite: ['fonts.example.org'] });
  assert.deepEqual(csv, { file: 'accounts.csv', names: ['email', 'password'], delimiter: ',', skipFirst: false });

  // What was read is a plan the server takes.
  const text = csvWithHeader('a@x.test,p1\nb@x.test,p2', csv);
  assert.equal(text, 'email,password\na@x.test,p1\nb@x.test,p2');
  assert.equal(csvWithHeader('E-mail;Pass\r\na;1', { names: ['u', 'p'], delimiter: ';', skipFirst: true }), 'u;p\na;1');
  const steps = form.scenario.steps.map((s) => ({ ...s, headers: Object.fromEntries(s.headers.split('\n').map((h) => h.split(': '))) }));
  const plan = planFrom({ consent: true, users: form.users, loops: form.loops, data: { name: csv.file, text, mode: 'iteration' }, steps });
  assert.equal(plan.origin, 'https://staging.example.test');
  assert.equal(plan.steps.length, 3);
});

test('JMeter import: full URL in the path, defaults, forever, and files that are not a plan', () => {
  const one = readJmx(jmxOf('', jmxHttp('https://staging.example.test/a?x=1&amp;y=2')));
  assert.equal(one.form.scenario.steps[0].url, 'https://staging.example.test/a?x=1&y=2');
  assert.deepEqual([one.form.scenario.steps[0].method, one.form.scenario.steps[0].follow, one.form.pauseSec], ['GET', true, 0]);
  const group = (loops, more = '') => `<stringProp name="ThreadGroup.num_threads">2</stringProp><elementProp name="ThreadGroup.main_controller"><intProp name="LoopController.loops">${loops}</intProp></elementProp>${more}`;
  const timed = '<boolProp name="ThreadGroup.scheduler">true</boolProp><stringProp name="ThreadGroup.duration">90</stringProp>';
  const at = (g) => readJmx(jmxOf(g, jmxHttp('https://a.test/')));
  assert.deepEqual([at(group(-1, timed)).form.infinite, at(group(-1, timed)).form.durationSec, at(group(-1, timed)).notes], [true, 90, []]);
  assert.deepEqual(at(group(-1)).notes, [{ id: 'forever' }]);
  assert.deepEqual(at(group(5, timed)).notes, [{ id: 'lifetime', s: 90 }]);
  const site = (props) => readJmx(jmxOf('', jmxHttp('p', Object.entries(props).map(([k, v]) => `<stringProp name="HTTPSampler.${k}">${v}</stringProp>`).join('')))).form.scenario.steps[0].url;
  assert.equal(site({ domain: 'a.test' }), 'http://a.test/p', 'JMeter: http when no protocol is given');
  assert.equal(site({ domain: 'a.test', port: '443' }), 'https://a.test/p');
  assert.equal(site({ domain: 'a.test', port: '8443', protocol: 'https' }), 'https://a.test:8443/p');
  const ids = (xml) => readJmx(xml).notes.map((n) => n.id);
  assert.deepEqual(ids(jmxOf('', jmxHttp('/x'))), ['noSite']);
  assert.deepEqual(ids(jmxOf('', jmxHttp('https://a.test/${who}/${__groovy(1)}'))), ['unknownVar', 'unknownFunction']);
  const many = readJmx(jmxOf('', Array.from({ length: 25 }, (_, i) => jmxHttp(`https://a.test/${i}`)).join('')));
  assert.equal(many.form.scenario.steps.length, LOAD_LIMITS.steps);
  assert.deepEqual(many.notes, [{ id: 'tooManySteps', n: 25, max: LOAD_LIMITS.steps }]);

  assert.deepEqual(readJmx('hello'), { error: 'notXml' });
  assert.deepEqual(readJmx('<a><b></a>'), { error: 'notXml' });
  assert.deepEqual(readJmx('<html><body/></html>'), { error: 'notJmx' });
  assert.deepEqual(readJmx(jmxOf('', '')), { error: 'noRequests' });
  assert.deepEqual(readJmx('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>'), { error: 'notXml' }, 'no outside files');
  assert.equal(parseXml('<a b="1 &amp; 2">x&#65;<![CDATA[<y>]]><!-- c --></a>').text, 'xA<y>');
  assert.deepEqual(JMX_FUNCTIONS, FUNCTIONS, 'the functions the server fills in');
});

test('load test result in words: why it did not pass, and what to do', () => {
  const ep = (name, p95, minMs) => ({ name, p95, minMs, requests: 5 });
  const summary = (total, over = {}) => {
    const plan = { criteria: { p95Ms: 1000, errorPct: 1 } };
    const tot = { errors: 0, errorRate: 0, ...total };
    const status = over.status || 'done';
    return { status, total: tot, verdict: verdictOf(tot, { status, plan }), endpoints: [], errors: [], ...over };
  };
  const ids = (x) => [x.title, x.facts.map((f) => f.id), x.advice.map((a) => a.id)];
  // Every request answered, none in time: slow, not broken. Few requests: less certain.
  const slow = explainVerdict(summary({ requests: 10, p95: 2633 }, { endpoints: [ep('GET /about', 1680, 391), ep('GET /', 2633, 1752)] }));
  assert.deepEqual(ids(slow), ['slowOnly', ['allAnswered', 'over', 'always'], ['slow', 'few']]);
  assert.deepEqual(slow.facts[1].list.map((e) => e.name), ['GET /', 'GET /about'], 'slowest first');
  assert.equal(slow.facts[2].name, 'GET /', 'only the one whose fastest answer is over the limit too');
  const errors = explainVerdict(summary({ requests: 100, errors: 30, errorRate: 0.3, p95: 300 }, { errors: [{ step: 0, key: '500', count: 30 }] }));
  assert.deepEqual(ids(errors), ['errors', ['topError'], ['server']]);
  assert.equal(explainVerdict(summary({ requests: 100, errors: 5, errorRate: 0.05, p95: 3000 })).title, 'both');
  assert.deepEqual(ids(explainVerdict(summary({ requests: 4, errors: 4, errorRate: 1, p95: null }, { errors: [{ step: 0, key: 'refused', count: 4 }] }))), ['none', ['topError'], ['network']]);
  assert.equal(explainVerdict(summary({ requests: 100, p95: 12_000 }, { status: 'stopped' })).title, 'stopped');
  assert.deepEqual(ids(explainVerdict(summary({ requests: 100, p95: 300 }))), ['pass', [], []]);
  assert.deepEqual(ids(explainVerdict(summary({ requests: 10, p95: 3000 }, { status: 'running' }))), ['slowOnly', [], []], 'no advice before the end');
  assert.equal(explainVerdict({ verdict: null }), null);
  assert.deepEqual(['404', '401', '429', '503', '422', 'assert:0', 'timeout', 'dns'].map(errorKind), ['notFound', 'login', 'blocked', 'server', 'refused', 'check', 'timeout', 'network']);
});

test('load test plan (scenario): steps, variables, checks, CSV data, criteria; errors name the step', () => {
  const origin = 'https://staging.example.test';
  const data = { name: 'users.csv', text: 'email,password\na@x.test,p1\nb@x.test,p2', mode: 'user' };
  const steps = [
    { name: 'Login page', url: '/login', once: true, extract: [{ name: 'csrf', from: 'regex', expr: 'name="csrf-token" content="([^"]+)"' }], assert: [{ type: 'status', value: '200' }] },
    { name: 'Log in', method: 'POST', url: '/login', once: true, follow: true, body: '_token=${csrf}&email=${email}&password=${password}', assert: [{ type: 'text', value: 'Welcome' }] },
    { method: 'get', url: `${origin}/api/search?q=\${__urlencode(\${email})}`, extract: [{ name: 'id', from: 'json', expr: '$.data.items[*].id', pick: 'random' }], assert: [{ type: 'json', value: '$.status = ok' }, { type: 'max_ms', value: '800' }] },
    { method: 'put', url: '/api/profile/${id}', body: '{"name":"${__RandomString(8)}"}', headers: { 'X-XSRF-TOKEN': '${csrf}' } },
  ];
  const p = planFrom({ consent: true, origin, data, steps, onError: 'continue', criteria: { p95Ms: 2500, errorPct: '0' }, apdexMs: 300 });
  assert.equal(p.mode, 'scenario');
  assert.equal(p.origin, origin);
  assert.equal(p.onError, 'continue');
  assert.equal(p.steps.length, 4);
  assert.equal(p.steps[0].once, true);
  assert.equal(p.steps[1].follow, true);
  assert.equal(p.steps[1].headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(p.steps[2].method, 'GET');
  assert.equal(p.steps[3].headers['content-type'], 'application/json');
  assert.equal(p.steps[3].headers['x-xsrf-token'], '${csrf}');
  assert.deepEqual(p.data.columns, ['email', 'password']);
  assert.equal(p.data.rowCount, 2);
  assert.deepEqual(p.criteria, { p95Ms: 2500, errorPct: 0 }, 'pass criteria set by the tester');
  assert.deepEqual(p.apdex, { t: 500, f: 1500 });
  assert.equal(planFrom({ steps: [{ url: '/' }], origin }, { trial: true }).users, 1, 'a trial run needs no consent: one user');

  const err = (body) => {
    try {
      planFrom({ consent: true, origin, data, ...body });
      return null;
    } catch (e) {
      return { code: e.code, ...e.params };
    }
  };
  const one = (step) => err({ steps: [step] });
  assert.deepEqual(one({ url: '/u/${nope}' }), { code: 'load_unknown_var', step: 1, name: 'nope' });
  assert.deepEqual(err({ steps: [{ url: '/' }, { url: '/${__exec(rm)}' }] }), { code: 'load_unknown_function', step: 2, name: '__exec' });
  assert.equal(one({ url: 'https://other.example.test/' }).code, 'load_mixed_hosts');
  assert.equal(one({ url: 'https://${email}/' }).code, 'load_mixed_hosts', 'a variable never changes the site');
  assert.equal(one({ url: '/logout' }).code, 'load_unsafe_url');
  assert.equal(one({ method: 'POST', url: '/logout' }), null, 'a POST is chosen on purpose');
  assert.equal(one({ url: 'ftp://x' }).code, 'load_bad_url');
  assert.equal(one({ url: '' }).code, 'load_step_no_url');
  assert.equal(one({ method: 'TRACE', url: '/' }).code, 'load_bad_method');
  assert.equal(one({ url: '/', extract: [{ name: 'x', from: 'regex', expr: '(' }] }).code, 'load_bad_regex');
  assert.equal(one({ url: '/', extract: [{ name: 'x', from: 'json', expr: 'data.x' }] }).code, 'load_bad_json_path');
  assert.equal(one({ url: '/', extract: [{ name: '1x', from: 'json', expr: '$.x' }] }).code, 'load_bad_var_name');
  assert.equal(one({ url: '/', extract: [{ name: 'x', from: 'header', expr: 'a b' }] }).code, 'load_bad_extract');
  assert.equal(one({ url: '/', extract: Array.from({ length: 6 }, (_, i) => ({ name: `v${i}`, from: 'json', expr: '$.a' })) }).code, 'load_too_many_extract');
  assert.equal(one({ url: '/', assert: [{ type: 'status', value: 'abc' }] }).code, 'load_bad_status');
  assert.equal(one({ url: '/', assert: [{ type: 'json', value: 'status = ok' }] }).code, 'load_bad_json_path');
  assert.equal(one({ url: '/', assert: [{ type: 'max_ms', value: '0' }] }).code, 'load_bad_assert');
  assert.equal(one({ url: '/', assert: [{ type: 'eval', value: 'x' }] }).code, 'load_bad_assert');
  assert.equal(one({ url: '/', assert: Array.from({ length: 6 }, () => ({ type: 'text', value: 'a' })) }).code, 'load_too_many_asserts');
  assert.equal(one({ url: '/', assert: [{ type: 'status', value: '' }] }), null, 'an empty check is left out');
  assert.equal(err({ steps: [] }).code, 'load_no_steps');
  assert.equal(err({ steps: Array.from({ length: LOAD_LIMITS.steps + 1 }, () => ({ url: '/' })) }).code, 'load_too_many_steps');
  assert.equal(err({ origin: '', steps: [{ url: '/' }] }).code, 'load_no_origin');
  assert.equal(err({ origin: '', steps: [{ url: `${origin}/a` }, { url: '/b' }] }), null, 'the site from the first full URL');
  assert.equal(err({ steps: Array.from({ length: LOAD_LIMITS.writes + 1 }, () => ({ method: 'DELETE', url: '/api/x' })) }).code, 'load_too_many_writes');
  assert.equal(err({ data: { text: 'a,a\n1,2' }, steps: [{ url: '/' }] }).code, 'load_csv_bad_column');
  assert.equal(err({ data: { text: 'x'.repeat(LOAD_LIMITS.csvKb * 1024 + 1) }, steps: [{ url: '/' }] }).code, 'load_csv_too_big');
  for (const criteria of [{ p95Ms: 0 }, { p95Ms: LOAD_LIMITS.stopP95Ms + 1 }, { errorPct: -1 }, { errorPct: 51 }, { errorPct: 'x' }]) assert.equal(err({ steps: [{ url: '/' }], criteria }).code, 'load_bad_criteria');
  assert.equal(contentTypeFor('hello'), 'text/plain');
});

test('load test statistics: APDEX, checks that fail, statuses a check accepts, min and std dev', () => {
  const apdex = { t: 500, f: 1500 };
  const s = newStats();
  for (let i = 0; i < 6; i++) record(s, { ms: 100, status: 200, sent: 512 }, apdex);
  record(s, { ms: 1000, status: 200 }, apdex);
  record(s, { ms: 1000, status: 200 }, apdex);
  record(s, { ms: 2000, status: 200 }, apdex);
  record(s, { ms: 50, status: 200, fail: 'assert:0' }, apdex);
  const v = statsView(s, 2);
  assert.equal(v.apdex, 0.7, '(6 satisfied + 2 tolerating / 2) / 10');
  assert.equal(v.errors, 1, 'a failed check is an error even with status 200');
  assert.deepEqual(v.fails, { 'assert:0': 1 });
  assert.equal(v.minMs, 50);
  assert.ok(v.stdMs > 500 && v.stdMs < 700, String(v.stdMs));
  assert.equal(v.sentKbps, 1.5);
  const ok404 = newStats();
  record(ok404, { ms: 10, status: 404, fail: null }, apdex);
  assert.equal(statsView(ok404, 1).errors, 0, 'a status check that expects 404 makes it a success');
});

test('verdict: criteria over the whole test; a test that stopped by itself fails', () => {
  const plan = { criteria: { p95Ms: 1000, errorPct: 1, apdex: null } };
  const total = { requests: 100, errorRate: 0.01, p95: 800, apdex: 0.9 };
  const done = verdictOf(total, { status: 'done', plan });
  assert.deepEqual(done, { pass: true, final: true, complete: true, checks: [{ id: 'p95', limit: 1000, value: 800, pass: true }, { id: 'errors', limit: 1, value: 1, pass: true }] });
  assert.equal(verdictOf({ ...total, errorRate: 0.0101 }, { status: 'done', plan }).pass, false);
  assert.equal(verdictOf({ ...total, p95: 1001 }, { status: 'done', plan }).pass, false);
  const stopped = verdictOf(total, { status: 'stopped', plan });
  assert.equal(stopped.pass, false);
  assert.equal(stopped.complete, false);
  assert.equal(stopped.checks.at(-1).id, 'stopped');
  assert.equal(verdictOf(total, { status: 'running', plan }).final, false);
  assert.equal(verdictOf({ ...total, apdex: 0.6 }, { status: 'done', plan: { criteria: { apdex: 0.7 } } }).pass, false);
  assert.equal(verdictOf({ requests: 0, errorRate: 0, p95: null, apdex: null }, { status: 'done', plan }).pass, false, 'no answers is no pass');
  assert.equal(verdictOf(total, { status: 'done', plan: { criteria: {} } }), null, 'no criteria, no verdict');
});

/* ---------- Saved results (store) ---------- */

const DAY = 86_400_000;
const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-store-'));

test('historySettings: days and size from the environment, defaults otherwise', () => {
  const s = historySettings({ DATA_DIR: 'results', HISTORY_DAYS: '7', HISTORY_MAX_GB: '0.5' });
  assert.equal(s.root, path.resolve('results'));
  assert.equal(s.keepMs, 7 * DAY);
  assert.equal(s.maxBytes, 0.5 * 1024 ** 3);
  const d = historySettings({ HISTORY_DAYS: 'abc', HISTORY_MAX_GB: '-1' });
  assert.equal(d.keepMs, 30 * DAY);
  assert.equal(d.maxBytes, 10 * 1024 ** 3);
  assert.ok(d.root.endsWith('data'));
});

test('store: a finished job is saved without its secrets and read back after a restart', async () => {
  const root = tmpRoot();
  try {
    const store = createStore('unit-save', {
      entry: (j) => ({ id: j.id, status: j.status, createdAt: j.createdAt, n: j.items.length }),
      toDisk: ({ password, handle, ...rest }) => rest,
      fromDisk: (data, dir) => ({ ...data, dir }),
    });
    await openStores({ root, keepMs: DAY, maxBytes: 1024 ** 3 });
    const job = { id: crypto.randomUUID(), status: 'running', createdAt: Date.now(), items: [1, 2], password: 'staging-secret', handle: { cancel() {} } };
    store.start(job);
    assert.deepEqual(store.lines(), [{ id: job.id, status: 'running', createdAt: job.createdAt, n: 2 }], 'a running job is listed from memory');
    assert.equal(await store.find(job.id), job);
    fs.mkdirSync(store.dir(job.id), { recursive: true });
    fs.writeFileSync(path.join(store.dir(job.id), 'shot.png'), Buffer.alloc(5000));

    Object.assign(job, { status: 'done', finishedAt: Date.now() });
    await store.finish(job);
    assert.equal(store.live.size, 0);
    const saved = await store.find(job.id);
    assert.notEqual(saved, job, 'served as it reads back from disk');
    assert.equal(saved.status, 'done');
    assert.equal(saved.password, undefined);
    assert.equal(saved.dir, store.dir(job.id));
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(store.dir(job.id), 'job.json.gz'))).toString();
    assert.ok(!raw.includes('staging-secret'), 'the password is not on disk');
    const meta = JSON.parse(fs.readFileSync(path.join(store.dir(job.id), 'meta.json'), 'utf8'));
    assert.deepEqual(meta.entry, { id: job.id, status: 'done', createdAt: job.createdAt, n: 2 });
    assert.ok(meta.bytes >= 5000, 'its files count towards the size');

    // A folder without meta.json is a run the server never finished: gone after a restart.
    const orphan = path.join(store.folder(), crypto.randomUUID());
    fs.mkdirSync(orphan);
    fs.writeFileSync(path.join(orphan, '0.png'), 'x');
    await openStores({ root, keepMs: DAY, maxBytes: 1024 ** 3 });
    assert.ok(!fs.existsSync(orphan));
    assert.deepEqual(store.lines().map((l) => l.id), [job.id]);
    assert.deepEqual((await store.find(job.id)).items, [1, 2]);
    assert.equal(await store.find('../../etc'), null, 'only saved ids are read');

    await store.discard(job.id);
    assert.equal(await store.find(job.id), null);
    assert.ok(!fs.existsSync(store.dir(job.id)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('store: a job deleted while it runs is not saved when it ends', async () => {
  const root = tmpRoot();
  try {
    const store = createStore('unit-discard', { entry: (j) => ({ id: j.id, createdAt: j.createdAt }), toDisk: (j) => j, fromDisk: (d) => d });
    await openStores({ root, keepMs: DAY, maxBytes: 1024 ** 3 });
    const job = store.start({ id: crypto.randomUUID(), status: 'running', createdAt: Date.now() });
    await store.discard(job.id);
    assert.equal(job.removed, true);
    assert.deepEqual(store.lines(), []);
    fs.mkdirSync(store.dir(job.id), { recursive: true }); // the run still wrote a file
    Object.assign(job, { status: 'cancelled', finishedAt: Date.now() });
    await store.finish(job);
    assert.equal(await store.find(job.id), null);
    assert.ok(!fs.existsSync(store.dir(job.id)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('store: past HISTORY_DAYS, then the oldest over HISTORY_MAX_GB go, never one in use', async () => {
  const root = tmpRoot();
  try {
    const protect = new Set();
    const store = createStore('unit-prune', {
      entry: (j) => ({ id: j.id, createdAt: j.createdAt }),
      toDisk: (j) => j,
      fromDisk: (d) => d,
      inUse: () => protect,
    });
    await openStores({ root, keepMs: 100 * DAY, maxBytes: 1024 ** 3 });
    const now = Date.now();
    const save = async (daysAgo) => {
      const job = { id: crypto.randomUUID(), status: 'done', createdAt: now - daysAgo * DAY, finishedAt: now - daysAgo * DAY };
      fs.mkdirSync(store.dir(job.id), { recursive: true });
      fs.writeFileSync(path.join(store.dir(job.id), 'big.bin'), Buffer.alloc(100_000));
      await store.save(job);
      return job.id;
    };
    const ancient = await save(40);
    const old = await save(20);
    const older = await save(10);
    const recent = await save(1);
    const newest = await save(0);
    protect.add(older);

    // Restart with 30 days: the 40-day-old one goes.
    await openStores({ root, keepMs: 30 * DAY, maxBytes: 1024 ** 3 });
    assert.deepEqual(new Set(store.lines().map((l) => l.id)), new Set([old, older, recent, newest]));

    // Room for three: the oldest goes.
    const bytes = store.list()[0].bytes;
    await openStores({ root, keepMs: 30 * DAY, maxBytes: bytes * 3.5 });
    assert.deepEqual(store.lines().map((l) => l.id), [newest, recent, older]);
    // Room for two: the protected one stays, so the next oldest goes in its place.
    await openStores({ root, keepMs: 30 * DAY, maxBytes: bytes * 2.5 });
    assert.deepEqual(store.lines().map((l) => l.id), [newest, older]);
    protect.clear();
    await openStores({ root, keepMs: 30 * DAY, maxBytes: bytes * 1.5 });
    assert.deepEqual(store.lines().map((l) => l.id), [newest]);
    for (const id of [ancient, old, older, recent]) assert.ok(!fs.existsSync(store.dir(id)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('load test statistics survive saving: same counts and percentiles', () => {
  const s = newStats();
  for (let i = 1; i <= 500; i++) record(s, { ms: i * 3, status: i % 50 ? 200 : 503, bytes: 100 });
  record(s, { error: 'ECONNRESET', ms: 10 });
  const back = decodeStats(JSON.parse(JSON.stringify(encodeStats(s))));
  assert.ok(back.hist instanceof Uint32Array);
  assert.deepEqual(statsView(back, 10), statsView(s, 10));
  assert.ok(encodeStats(s).hist.length < 200, 'only the buckets in use are written');
});

/* ---------- Site Audit: SEO & accessibility ---------- */

test('robots.txt: groups, Google precedence, wildcards, what a failed fetch means', () => {
  const parsed = parseRobots(['User-agent: *', 'Disallow: /private', 'Allow: /private/ok$', 'Disallow: /*.pdf$', '# comment', '', 'User-agent: Googlebot-Image', 'User-agent: Bingbot', 'Disallow: /img', 'Sitemap: https://x.com/s.xml'].join('\r\n'));
  assert.equal(parsed.groups.length, 2);
  assert.deepEqual(parsed.groups[1].agents, ['googlebot-image', 'bingbot']);
  assert.deepEqual(parsed.sitemaps, ['https://x.com/s.xml']);
  assert.deepEqual(rulesFor(parsed, 'bingbot'), [{ allow: false, path: '/img' }]);
  const rules = rulesFor(parsed); // Googlebot has no group of its own: "*"
  assert.equal(rules.length, 3);
  assert.equal(robotsAllows(rules, '/'), true);
  assert.equal(robotsAllows(rules, '/private/a'), false);
  assert.equal(robotsAllows(rules, '/private/ok'), true, 'the longer Allow wins');
  assert.equal(robotsAllows(rules, '/private/ok/more'), false, '$ ends the path');
  assert.equal(robotsAllows(rules, '/files/a.pdf'), false);
  assert.equal(robotsAllows(rules, '/files/a.pdf?v=2'), true);
  assert.deepEqual(robotsRule([{ allow: false, path: '/a' }, { allow: true, path: '/a' }], '/a/b'), { allow: true, path: '/a' }, 'Allow wins a tie');
  assert.equal(robotsRule([{ allow: false, path: '' }], '/x'), null, 'an empty Disallow allows everything');

  assert.equal(robotsReport({ url: 'u', status: 200, text: 'User-agent: *\nDisallow: /' }).blocksAll, true);
  assert.equal(robotsReport({ url: 'u', status: 200, text: 'User-agent: *\nDisallow: /' }).level, 'warn');
  assert.equal(robotsReport({ url: 'u', status: 200, text: 'User-agent: *\nDisallow:' }).level, 'pass');
  assert.equal(robotsReport({ url: 'u', status: 404 }).level, 'info');
  assert.equal(robotsReport({ url: 'u', status: 503 }).blocksAll, true, 'Google crawls nothing when robots.txt answers 5xx');
  assert.equal(robotsReport({ url: 'u', error: 'timeout' }).level, 'warn');
});

test('sitemap: what a file is, where it is looked for, what the report says', async () => {
  assert.deepEqual(parseSitemap('<urlset><url><loc> https://a.com/?x=1&amp;y=2 </loc><image:image><image:loc>https://a.com/i.png</image:loc></image:image></url></urlset>'), { kind: 'urls', locs: ['https://a.com/?x=1&y=2'] });
  assert.equal(parseSitemap('<sitemapindex><sitemap><loc><![CDATA[https://a.com/1.xml]]></loc></sitemap></sitemapindex>').kind, 'index');
  assert.deepEqual(parseSitemap('https://a.com/\r\nhttps://a.com/b\n').locs, ['https://a.com/', 'https://a.com/b']);
  assert.equal(parseSitemap('<!doctype html><title>Not found</title>'), null);
  assert.equal(parseSitemap(''), null);

  // A site as { address: body | status }; what is not there answers 404.
  const site = (pages) => ({
    asked: [],
    async get(url) {
      this.asked.push(url);
      const x = pages[url] ?? 404;
      if (x === 'down') throw new Error('connect ECONNREFUSED');
      const status = typeof x === 'number' ? x : 200;
      return { ok: () => status < 400, status: () => status, body: async () => Buffer.from(x) };
    },
  });
  const O = 'https://www.a.com';
  const set = (...urls) => `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
  const ids = (r) => sitemapAdvice(r).map((a) => a.id);

  // An index with one good file and one that is gone.
  let req = site({ [`${O}/map.xml`]: zlib.gzipSync(`<sitemapindex><loc>${O}/1.xml</loc><loc>${O}/2.xml</loc><loc>${O}/map.xml</loc></sitemapindex>`), [`${O}/1.xml`]: set(`${O}/`, 'https://a.com/about/') });
  let { report, has } = await fetchSitemaps(req, O, ['/map.xml']);
  assert.deepEqual([report.state, report.files, report.urls, report.listed], ['found', 2, 2, true]);
  assert.deepEqual(report.failed, [{ url: `${O}/2.xml`, status: 404, error: null }]);
  assert.equal(report.otherHost.n, 0, 'with or without www is the same site');
  assert.ok(has(`${O}/about`) && !has(`${O}/other`));
  assert.equal(req.asked.length, 3, 'an index that names itself is read once');
  assert.deepEqual(ids(report), ['broken']);

  // Nothing listed: the usual addresses. A "not found" page with status 200 is not a broken sitemap; a server error is.
  assert.equal((await fetchSitemaps(site({}), O)).report.state, 'missing');
  assert.equal((await fetchSitemaps(site({ [`${O}/sitemap.xml`]: '<!doctype html>' }), O)).report.state, 'missing');
  assert.equal((await fetchSitemaps(site({ [`${O}/sitemap.xml`]: 500 }), O)).report.state, 'broken');
  assert.equal((await fetchSitemaps(site({ [`${O}/sitemap.xml`]: 'down' }), O)).report.failed[0].error, 'connect ECONNREFUSED');
  assert.deepEqual(ids((await fetchSitemaps(site({}), O)).report), ['missing']);
  assert.deepEqual(ids((await fetchSitemaps(site({ [`${O}/sitemap.xml`]: set() }), O)).report), ['empty']);
  // robots.txt names a page that is not a sitemap: said, and the usual address still counts.
  ({ report } = await fetchSitemaps(site({ [`${O}/old`]: '<html>', [`${O}/sitemap.xml`]: set(`${O}/`) }), O, [`${O}/old`]));
  assert.deepEqual([report.state, report.failed[0].error], ['found', 'not_sitemap']);

  // Addresses of another host; on a staging site the live domain is normal.
  const mixed = [`${O}/`, 'https://staging.a.com/x', 'https://b.com/y'];
  report = sitemapReport({ origin: O, files: ['f'], urls: mixed });
  assert.deepEqual([report.staging.examples, report.otherHost.examples], [['https://staging.a.com/x'], ['https://b.com/y']]);
  assert.deepEqual(sitemapAdvice(report).map((a) => a.level), ['fail', 'warn']);
  assert.deepEqual(ids(sitemapReport({ origin: 'https://staging.a.com', files: ['f'], urls: [`${O}/`] })), []);

  // Pages of the run: hidden but listed, and visible but left out (a copy is left out on purpose).
  const page = (u, inSitemap, level = 'pass', facts = {}) => ({ u, url: `${O}/${u}`, inSitemap, seo: { state: 'done', checks: [{ id: 'robots', level }], facts } });
  const pages = [page(0, true), page(1, true, 'warn'), page(2, false), page(3, false, 'warn'), page(4, false, 'pass', { canonicalOther: true }), { u: 5, url: `${O}/5`, http: 404 }];
  report = sitemapReport({ origin: O, files: ['f'], urls: [`${O}/0`] });
  assert.deepEqual(sitemapPages(report, pages), { hidden: [1], absent: [2], pages: 5 });
  assert.deepEqual(sitemapPages({ ...report, partial: true }, pages).absent, [], 'part of the sitemap unread: no guess');
});

test('page SEO: nofollow and "none", in the tag and in the header', () => {
  const seo = (robots, header) => {
    const r = pageSeo({ checks: [{ id: 'robots', level: /noindex/i.test(robots || '') ? 'warn' : 'pass', value: robots }], facts: { robots } }, { url: 'https://www.example.com/a', headers: header ? { 'x-robots-tag': header } : {} });
    return ['robots', 'follow'].map((id) => r.checks.find((c) => c.id === id).level).join(' ');
  };
  assert.equal(seo(null), 'pass pass', 'no tag means index, follow');
  assert.equal(seo('index, follow, max-image-preview:none'), 'pass pass');
  assert.equal(seo('index, nofollow'), 'pass warn');
  assert.equal(seo('noindex, follow'), 'warn pass');
  assert.equal(seo('none'), 'warn warn');
  assert.equal(seo('index, follow', 'nofollow'), 'pass warn');
  assert.equal(seo(null, 'googlebot: noindex'), 'warn pass');
  assert.equal(seo(null, 'max-image-preview:none'), 'pass pass');
  assert.equal(seo(null, 'none'), 'warn warn');
});

test('page SEO: header noindex, robots.txt, canonical to the live domain, staging addresses', () => {
  const base = (facts, checks = [{ id: 'robots', level: 'pass', value: null }]) => ({ checks, facts });
  const rules = [{ allow: false, path: '/private' }];

  // X-Robots-Tag noindex turns the robots check into a warning.
  let r = pageSeo(base({ canonical: null }), { url: 'https://www.example.com/a', headers: { 'x-robots-tag': 'noindex, nofollow' }, rules });
  assert.equal(r.checks.find((c) => c.id === 'robots').level, 'warn');
  assert.match(r.checks.find((c) => c.id === 'robots').value, /X-Robots-Tag: noindex/);
  assert.equal(r.checks.find((c) => c.id === 'robotsTxt').level, 'pass');
  assert.ok(isHidden({ state: 'done', ...r }));

  // robots.txt blocks the page.
  r = pageSeo(base({}), { url: 'https://www.example.com/private/x', rules });
  assert.deepEqual(r.checks.find((c) => c.id === 'robotsTxt'), { id: 'robotsTxt', level: 'warn', value: 'Disallow: /private' });
  assert.equal(pageSeo(base({}), { url: 'https://www.example.com/private/x', rules: null }).checks.some((c) => c.id === 'robotsTxt'), false, 'no robots.txt: no check');

  // A staging page whose canonical names the same path on the live domain is not a copy.
  r = pageSeo(base({ canonical: 'https://www.example.com/about/' }), { url: 'https://staging.example.com/about' });
  assert.equal(r.facts.canonicalOther, undefined);
  assert.equal(r.checks.find((c) => c.id === 'stagingMeta').level, 'pass');
  r = pageSeo(base({ canonical: 'https://www.example.com/about' }), { url: 'https://www.example.com/about?sort=asc' });
  assert.equal(r.facts.canonicalOther, true);
  assert.equal(r.checks.find((c) => c.id === 'canonicalOther').level, 'info');

  // A live page that points at a staging or local host.
  r = pageSeo(base({ canonical: 'https://staging.example.com/', ogImage: 'http://localhost:8000/og.jpg', ogUrl: 'https://www.example.com/', hreflang: [{ lang: 'en', href: 'https://dev.example.com/en' }] }), { url: 'https://www.example.com/' });
  const staging = r.checks.find((c) => c.id === 'stagingMeta');
  assert.equal(staging.level, 'fail');
  assert.deepEqual(staging.examples, ['canonical → https://staging.example.com/', 'og:image → http://localhost:8000/og.jpg', 'hreflang en → https://dev.example.com/en']);
});

test('duplicates: case and spaces do not count, empty values and canonical copies are left out', () => {
  assert.deepEqual(duplicateGroups([{ u: 0, value: 'Home' }, { u: 1, value: '  home ' }, { u: 2, value: '' }, { u: 3, value: 'About' }, { u: 4, value: null }]), [{ value: 'Home', pages: [0, 1] }]);

  const page = (u, title, extra = {}) => ({ u, seo: { state: 'done', checks: [{ id: 'title', level: 'pass' }], facts: { title, description: 'Same text', ...extra } } });
  const t = seoTotals([page(0, 'A'), page(1, 'A'), page(2, 'A', { canonicalOther: true }), page(3, 'B'), { u: 4, seo: { state: 'error', error: 'x' } }, { u: 5 }]);
  assert.deepEqual(t.duplicates.title, [{ value: 'A', pages: [0, 1] }]);
  assert.deepEqual(t.duplicates.description, [{ value: 'Same text', pages: [0, 1, 3] }]);
  assert.deepEqual(t.pages, { fail: 0, warn: 0, pass: 4, error: 1, hidden: 0 });
});

test('check rows: pages per level, the worst page as the example', () => {
  const rows = checkRows([
    { u: 0, checks: [{ id: 'h1', level: 'pass', value: 1 }] },
    { u: 1, checks: [{ id: 'h1', level: 'warn', value: 2 }] },
    { u: 2, checks: [{ id: 'h1', level: 'fail', value: 0 }] },
    { u: 3, checks: [{ id: 'h1', level: 'warn', value: 3 }] },
  ]);
  assert.deepEqual(rows[0].counts, { fail: 1, warn: 2, info: 0, pass: 1 });
  assert.deepEqual(rows[0].pages.warn, [1, 3]);
  assert.equal(rows[0].sample.u, 2);
});

test('accessibility totals: rules by impact, then by pages; pages with serious issues', () => {
  const v = (id, impact, count = 1) => ({ id, impact, help: id, description: '', helpUrl: '', tags: [], count, nodes: [{ target: 'x', html: '<x>', summary: '' }] });
  const pages = [
    { u: 0, a11y: { state: 'done', violations: [v('region', 'moderate', 3), v('image-alt', 'critical', 2)] } },
    { u: 1, a11y: { state: 'done', violations: [v('region', 'moderate', 1)] } },
    { u: 2, a11y: { state: 'done', violations: [] } },
    { u: 3, a11y: { state: 'error', error: 'timeout' } },
  ];
  const t = a11yTotals(pages);
  assert.deepEqual(t.pages, { issues: 2, clean: 1, severe: 1, error: 1 });
  assert.deepEqual(t.rules.map((r) => [r.id, r.pages, r.elements]), [['image-alt', [0], 2], ['region', [0, 1], 4]]);
  assert.equal(t.rules[0].sample.u, 0);
  assert.deepEqual(a11yBrief(pages[0].a11y), { state: 'done', rules: 2, elements: 5, worst: 'critical' });
  assert.deepEqual(a11yBrief(pages[3].a11y), { state: 'error', error: 'timeout' });
});

/* ---------- Site Audit: recommendations and scores ---------- */

const auditRow = (id, level, n = 1, extra = {}) => ({ id, counts: { fail: 0, warn: 0, info: 0, pass: 0, [level]: n }, pages: {}, sample: { id, level, ...extra } });

test('site advice: every finding has a title, a reason and a recommendation in both languages', () => {
  for (const lang of ['en', 'id']) {
    for (const key of ADVICE_KEYS) for (const part of ['title', 'why', 'fix']) assert.ok(ADVICE_STRINGS[lang][`adv.${key}.${part}`], `${lang} ${key} ${part}`);
    assert.deepEqual(Object.entries(ADVICE_STRINGS[lang]).filter(([, v]) => /[{}]/.test(v)), [], 'i18n.js would fill in braces');
  }
});

test('site advice: every check and rule the server knows leads to an existing text', () => {
  const known = (a, what) => assert.ok(ADVICE_KEYS.includes(a?.key), `${what}: ${a?.key}`);
  const served = (url) => analyzeSecurity({ url, chain: [{ url, status: 200, headers: {} }] }).checks.map((c) => c.id);
  const ids = [...new Set([...served('http://a.test/'), ...served('https://a.test/'), 'https', 'httpRedirect', 'tls', 'hsts', 'csp', 'frame', 'nosniff', 'referrer', 'permissions', 'cookies', 'leak', 'cors'])];
  for (const id of ids) for (const level of ['fail', 'warn', 'info']) known(securityAdvice({ id, level, value: null }), id);
  for (const id of ['viewport', 'viewportZoom', 'title', 'description', 'h1', 'lang', 'canonical', 'robots', 'og', 'twitter', 'hreflang', 'imgAlt', 'linkText', 'structuredData', 'favicon', 'mixedContent', 'robotsTxt', 'canonicalOther', 'stagingMeta', 'follow']) {
    for (const level of ['fail', 'warn', 'info']) known(seoAdvice({ id, level, value: null }), id);
  }
  for (const id of ['button-name', 'label', 'color-contrast', 'region', 'a-rule-of-next-year']) known(a11yAdvice({ id }), id);
});

test('site advice: the recommendation fits what was found', () => {
  assert.equal(securityAdvice({ id: 'hsts', level: 'warn', value: null }).key, 'sec.hsts');
  assert.equal(securityAdvice({ id: 'hsts', level: 'warn', value: 'max-age=60' }).key, 'sec.hsts.short');
  assert.equal(securityAdvice({ id: 'csp', level: 'warn', value: 'x', examples: ['unsafe_inline'] }).key, 'sec.csp.unsafe');
  assert.equal(securityAdvice({ id: 'tls', level: 'fail', value: { error: 'CERT_HAS_EXPIRED' } }).key, 'sec.tls.expired');
  assert.match(securityAdvice({ id: 'leak', level: 'warn', examples: ['server: nginx/1.18.0', 'x-powered-by: PHP/8.1'] }).code, /expose_php = Off[^]*server_tokens off/);
  assert.equal(seoAdvice({ id: 'h1', level: 'warn', value: 3 }).key, 'seo.h1.many');
  // Only the tags that are missing, with the values of the page, safe to paste.
  assert.equal(seoAdvice({ id: 'og', level: 'fail', examples: ['og:title', 'og:url'] }, { url: 'https://a.test/x?utm=1', title: 'A "B" <C>' }).code, '<meta property="og:title" content="A &quot;B&quot; &lt;C>">\n<meta property="og:url" content="https://a.test/x">');
  assert.equal(robotsAdvice({ status: 200, blocksAll: true }).key, 'seo.robotsfile.blocked');
  assert.equal(robotsAdvice({ status: 503 }).key, 'seo.robotsfile.broken');
  assert.equal(robotsAdvice({ status: 200, sitemaps: ['x'] }).key, null);
});

test('site advice: missing headers as settings for Apache and Nginx', () => {
  const checks = [{ id: 'hsts', level: 'warn', value: null }, { id: 'nosniff', level: 'warn', value: null }, { id: 'frame', level: 'pass', value: 'DENY' }, { id: 'csp', level: 'warn', value: "script-src *", examples: ['wildcard'] }];
  assert.equal(headerSnippet(checks, 'apache'), 'Header always set Strict-Transport-Security "max-age=31536000"\nHeader always set X-Content-Type-Options "nosniff"');
  assert.match(headerSnippet(checks, 'nginx'), /^add_header Strict-Transport-Security "max-age=31536000" always;\n/);
  assert.equal(headerSnippet(checks.slice(1), 'nginx'), null, 'one header alone is in its own recommendation');
});

test('site advice: problem links by what has to be done, broken ones first', () => {
  const groups = groupLinks([
    { url: 'a', level: 'warn', reasons: ['forbidden'] },
    { url: 'b', level: 'fail', reasons: ['dns'] },
    { url: 'c', level: 'fail', reasons: ['not_found', 'redirect'] },
    { url: 'd', level: 'fail', reasons: ['not_found', 'staging'] },
    { url: 'e', level: 'fail', reasons: ['CERT_HAS_EXPIRED'] },
  ]);
  assert.deepEqual(groups.map((g) => [g.id, g.links.length]), [['staging', 1], ['not_found', 1], ['tls', 1], ['network', 1], ['forbidden', 1]]);
});

test('site score: security', () => {
  const ids = ['https', 'httpRedirect', 'tls', 'hsts', 'csp', 'frame', 'nosniff', 'referrer', 'permissions', 'cookies', 'leak', 'cors'];
  const all = (change = {}) => ids.map((id) => change[id] || auditRow(id, 'pass'));
  assert.equal(securityScore([]), null);
  assert.deepEqual(securityScore(all()), { score: 100, gain: {} });
  assert.equal(securityScore(all({ referrer: auditRow('referrer', 'info') })).score, 100, 'optional items cost nothing');
  const weak = securityScore(all({ csp: auditRow('csp', 'warn', 1, { value: 'x' }) })).score;
  const missing = securityScore(all({ csp: auditRow('csp', 'warn') }));
  assert.ok(missing.score < weak && weak < 100);
  assert.equal(missing.gain.csp, 100 - missing.score, 'fixing the only finding gives the full score');
  assert.equal(securityScore(all({ tls: auditRow('tls', 'fail') })).score, 49, 'a problem to fix now is never "needs work"');
});

test('site score: SEO ignores what is right on staging, counts duplicates', () => {
  const pages = { fail: 0, warn: 0, pass: 4 };
  const none = { title: { groups: [] }, description: { groups: [] } };
  const checks = [auditRow('title', 'pass', 4), auditRow('robots', 'warn', 4), auditRow('robotsTxt', 'warn', 4)];
  assert.equal(seoScore({ checks, pages, duplicates: none }).score, 100);
  const dup = seoScore({ checks, pages, duplicates: { ...none, title: { groups: [{ pageCount: 2 }] } } });
  assert.ok(dup.score < 100);
  assert.equal(dup.gain.dupTitle, 100 - dup.score);
  assert.equal(seoScore({ checks: [], pages: { fail: 0, warn: 0, pass: 0 }, duplicates: none }), null);
});

test('site score: accessibility', () => {
  const pages = { issues: 1, clean: 3 };
  assert.equal(a11yScore({ rules: [], pages: { issues: 0, clean: 0 } }), null);
  assert.equal(a11yScore({ rules: [], pages }).score, 100);
  const minor = a11yScore({ rules: [{ id: 'a', impact: 'minor', pageCount: 1 }], pages }).score;
  assert.ok(minor < 100 && minor >= 90);
  assert.equal(a11yScore({ rules: [{ id: 'a', impact: 'serious', pageCount: 1 }], pages }).score, 89, 'a serious problem is never "good"');
  assert.deepEqual([90, 89, 50, 49].map(scoreLevel), ['good', 'fair', 'fair', 'poor']);
});

test('addresses checked before: one line each, newest first, found by any part of them', () => {
  const lists = {
    sitecheck: [{ start: 'https://www.shop.test/', createdAt: 30 }, { start: 'https://blog.test/shop', createdAt: 40 }, { start: 'nothing', createdAt: 99 }, { start: 'javascript:alert(1)', createdAt: 99 }],
    perf: [{ start: 'https://www.shop.test/#top', createdAt: 50 }, { start: 'https://www.shop.test/cart?a=1', createdAt: 10 }],
  };
  const all = scannedUrls(lists);
  assert.deepEqual(all, [
    { url: 'https://www.shop.test/', at: 50, kinds: ['sitecheck', 'perf'] },
    { url: 'https://blog.test/shop', at: 40, kinds: ['sitecheck'] },
    { url: 'https://www.shop.test/cart?a=1', at: 10, kinds: ['perf'] },
  ]);
  assert.deepEqual(scannedUrls(lists, { sites: true }).map((x) => x.url), ['https://www.shop.test', 'https://blog.test']);
  assert.deepEqual(scannedUrls({}), []);

  const find = (q) => findUrls(all, q).map((x) => all.indexOf(x));
  assert.deepEqual(find('  '), [0, 1, 2]);
  assert.deepEqual(find('SHOP'), [0, 2, 1], 'the site with that name before a page that only mentions it');
  assert.deepEqual(find('https://bl'), [1]);
  assert.deepEqual(find('shop cart'), [2], 'every word');
  assert.deepEqual(find('('), []);
  assert.deepEqual(markParts('https://a.test/', 'A.te'), [['https://', false], ['a.te', true], ['st/', false]]);
  assert.deepEqual(markParts('https://a.test/', ''), [['https://a.test/', false]]);
});

test('requests of a load test: room for the failures and for the first answer to each step, a page at a time', () => {
  const line = (step, fail = null) => ({ t: 1, user: 1 + (step % 2), iteration: 1, step, fail, status: fail ? 500 : 200, ms: 5, bytes: 10 });
  const answer = (size = 10) => ({ raw: Buffer.alloc(size), request: { body: '' }, decoded: 'left out' });
  const log = createLog(3);
  for (let i = 0; i < LOG.okResponses + 50; i++) log.add(line(0), answer());
  assert.equal(log.kept.size, LOG.okResponses);
  assert.deepEqual([log.wants(0, 200), log.wants(0, 500), log.wants(1, 200)], [false, true, true]);
  log.add(line(1), answer());
  assert.ok(log.kept.has(log.lines.length - 1), 'the first good answer to a step always');
  for (let i = 0; i < LOG.responses; i++) log.add(line(2, '500'), answer());
  assert.equal(log.kept.size, LOG.responses, 'failures up to the whole room');
  log.add(line(2), answer());
  assert.ok(log.kept.has(log.lines.length - 1));
  assert.equal(log.kept.get(0).decoded, undefined);

  const big = createLog(1);
  const sent = answer(LOG.perResponse + 5);
  for (let i = 0; i * LOG.perResponse <= LOG.okBytes; i++) big.add(line(0), sent);
  assert.deepEqual([big.kept.get(0).raw.length, big.kept.get(0).truncated, big.wants(0, 200), big.wants(0, 404)], [LOG.perResponse, true, false, true]);
  assert.equal(sent.raw.length, LOG.perResponse + 5, 'the answer itself is left as it is');

  const many = createLog(2);
  for (let i = 0; i < LOG.okLines + 10; i++) many.add(line(0), answer());
  many.add(line(0, 'timeout'), answer());
  many.add(line(1), answer());
  assert.equal(many.lines.length, LOG.okLines + 2, 'full for good answers, not for a failure or a new step');

  const lines = [line(0), line(1, 'timeout'), line(2), { ...line(1), at: [0, 7] }, { ...line(0, 'bad_url'), status: null, ms: null }];
  assert.deepEqual(decodeLines(JSON.parse(JSON.stringify(encodeLines(lines)))), lines);
  const found = (q) => findLines(lines, q, (x) => !!x.at).rows.map((x) => x.n);
  assert.deepEqual([found({}), found({ step: '1' }), found({ result: 'fail' }), found({ result: 'ok', user: '2' }), found({ step: '', from: '1', limit: '2' })], [[0, 1, 2, 3, 4], [1, 3], [1, 4], [3], [1, 2]]);
  assert.equal(findLines(lines, { from: '9' }).total, 5);
  assert.deepEqual(findLines(lines, { step: '1' }, (x) => !!x.at).rows.map((x) => x.kept), [false, true]);
});

/* ---------- Load tests saved per project ---------- */

const planStep = (over) => ({ name: '', method: 'GET', url: '', once: false, follow: true, params: [], headers: '', body: '', extract: [], assert: [], ...over });
const planForm = (steps, over) => ({ kind: 'requests', users: '5', rampSec: 1, loops: 2, infinite: false, durationSec: 60, pauseSec: 0, passSec: 1, passErrorPct: 1, urls: '', sitemap: '', ...over, scenario: { onError: 'continue', dataMode: 'user', dataName: '', steps: steps.map(planStep) } });

test('a saved load test keeps every setting, and no passwords or tokens', () => {
  const raw = plainForm(
    planForm([
      { url: 'https://a.test/?api_key=k-1', params: [{ name: 'q', value: 'x' }, { name: 'token', value: 'p-1' }] },
      { method: 'POST', url: '/login', once: true, headers: 'Authorization: Bearer h-1\nX-Shop: 7', body: '{"user":"u","password":"b-1"}', extract: [{ name: 'token', from: 'json', expr: '$.t', pick: 'random', fallback: 'f-1' }], assert: [{ type: 'status', value: '2xx' }] },
      { url: '/me', headers: 'Authorization: Bearer ${token}' },
    ]),
  );
  const kept = cleanForm({ ...raw, extra: 'x' });
  assert.doesNotMatch(JSON.stringify(kept), /[kphbf]-1|"extra"/);
  assert.equal(kept.users, 5);
  const [first, login, me] = kept.scenario.steps;
  assert.deepEqual(first.params, [{ name: 'q', value: 'x' }, { name: 'token', value: MASK }]);
  assert.equal(login.headers, `Authorization: ${MASK}\nX-Shop: 7`);
  assert.deepEqual([login.once, login.assert, login.extract[0].pick], [true, [{ type: 'status', value: '2xx' }], 'random']);
  assert.equal(me.headers, 'Authorization: Bearer ${token}', 'a reference is not a secret');

  // The browser that saved it knows what is behind the •••; another one is told where they are.
  const secrets = secretsOf(raw, kept);
  assert.equal(secrets.length, maskedParts(kept).length);
  assert.equal(formPrint(withSecrets(kept, secrets)), formPrint(raw));
  assert.deepEqual(openSecrets(kept).map((s) => s.step), [0, 1]);
  assert.deepEqual(openSecrets(fillSecrets('unknown', kept)).map((s) => s.step), [0, 1]);
  // Somebody else changed that request since: an old password is not put in the new text.
  const changed = structuredClone(kept);
  changed.scenario.steps[1].headers = `Cookie: ${MASK}`;
  assert.equal(withSecrets(changed, secrets).scenario.steps[1].headers, `Cookie: ${MASK}`);
  // Saved again with a ••• nobody filled in: what was known stays known.
  assert.deepEqual(secretsOf(kept, kept, secrets), secrets);

  assert.throws(() => cleanForm(planForm([{}])), { code: 'load_plan_empty' });
  assert.equal(formToKeep(planForm([{}])), null, 'never a reason not to run the test');
});

test('the form of a result: as it was filled in, or put together from what was sent', () => {
  const form = cleanForm(planForm([{ url: 'https://a.test/' }]));
  assert.deepEqual(formOfRun({ form }), { form, cut: [] });
  const plan = { mode: 'scenario', users: 7, rampSec: 3, loops: null, durationSec: 90, thinkMs: 1500, onError: 'next', criteria: { p95Ms: 2500, errorPct: 5 }, data: { name: 'users.csv', mode: 'iteration' } };
  const old = formOfRun({ plan: { ...plan, steps: [{ name: 'A', method: 'GET', url: 'https://a.test/', headers: {} }, { name: 'B', method: 'POST', url: 'https://a.test/b', headers: { 'x-a': '1', 'x-b': '2' }, body: 'x'.repeat(500), extract: [], assert: [] }] } });
  assert.deepEqual(old.cut, [2], 'the rest of that body is gone');
  assert.deepEqual([old.form.users, old.form.rampSec, old.form.infinite, old.form.durationSec, old.form.pauseSec, old.form.passSec, old.form.passErrorPct], [7, 3, true, 90, 1.5, 2.5, 5]);
  assert.deepEqual([old.form.scenario.onError, old.form.scenario.dataMode, old.form.scenario.dataName, old.form.scenario.steps[1].headers], ['next', 'iteration', 'users.csv', 'x-a: 1\nx-b: 2']);
  const list = formOfRun({ plan: { ...plan, mode: 'list', loops: 4, steps: ['/', '/b'].map((p) => ({ method: 'GET', url: `https://a.test${p}` })) } }).form;
  assert.deepEqual([list.kind, list.urls, list.loops, list.infinite], ['list', 'https://a.test/\nhttps://a.test/b', 4, false]);
});
