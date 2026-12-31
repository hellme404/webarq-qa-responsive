/* Smoke tests: start the real server on a spare port, open devices on a local test site in all three
 * engines and run the main features end to end, including recovery after a browser or a tab
 * crashes (by killing the real processes), a Lighthouse run behind Basic Auth, and the security
 * header and broken link checks (on a device and as a whole-site crawl), and saved results surviving a
 * restart of the server. Needs the Playwright browsers (`npm run setup:browsers`). Takes about three minutes.
 * Run with `npm run test:smoke`. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATEGORIES } from '../server/perf.js';
import WebSocket from 'ws';
import { chromium } from 'playwright';
import { a11yScore, securityScore, seoScore } from '../public/site-score.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5300 + Math.floor(Math.random() * 400);
const API = `http://127.0.0.1:${PORT}`;
let site; // local test site
let SITE_PORT;
let server;
let dataDir; // saved results (server/store.js), kept across the restart test
const saved = {}; // ids of results made by the tests, opened again after the restart
const PRIVATE_AUTH = { username: 'qa', password: 'smoke-secret' };
let privateHits = 0; // authorized requests for /private
let movingTicks = 0; // requests /moving makes while its animation runs
let logoutHits = 0; // nothing may ever request /logout
const echoed = []; // bodies and content types of POST /api/echo (load test)
const shop = { sessions: new Map(), logins: 0, searches: [], saves: 0 }; // load test scenario: /shop/*
const SHOP_ACCOUNTS = { 'a@shop.test': 'pw-a-111', 'b@shop.test': 'pw-b-222' };
let serverLog = '';

/* ---------- Test site ---------- */

const PAGE = (title) => `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<meta name="description" content="A small test page for the WEBARQ QA smoke tests, long enough for the check.">
<style>
  body { margin: 0; font: 16px system-ui; }
  header { padding: 16px; background: #00123a; color: #fff; }
  .wide { width: 420px; height: 40px; background: #0081c3; } /* sideways scroll on phones under 420px */
  section { height: 900px; padding: 16px; }
  @media (min-width: 768px) { section { padding: 32px; } }
  @media (max-width: 767.98px) { header { padding: 8px; } }
</style></head><body>
<header id="top"><h1>Smoke test</h1></header>
<main><div class="wide"></div>${[1, 2, 3, 4].map((i) => `<section id="s${i}"><h2>Section ${i}</h2><p>Text ${i}</p></section>`).join('')}</main>
</body></html>`;

function startSite() {
  return new Promise((resolve) => {
    const urls = ['/', '/about', '/contact'];
    site = http.createServer((req, res) => {
      const host = `http://${req.headers.host}`;
      if (req.url === '/moving/tick') {
        movingTicks++;
        return res.end();
      }
      if (req.url === '/moving') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(`<!doctype html><title>Moving</title><style>div{width:150px;height:150px;background:red;animation:m 1s infinite alternate linear}@keyframes m{to{transform:translate(150px,300px)}}</style><div></div>
<script>let last = 0; (function draw(now) { if (now - last > 200) { last = now; fetch('/moving/tick'); } requestAnimationFrame(draw); })(0);</script>`);
      }
      if (req.url === '/robots.txt') return res.end(`User-agent: *\nDisallow: /from-script\nSitemap: ${host}/sitemap_index.xml\n`);
      if (req.url === '/sitemap_index.xml') {
        res.setHeader('content-type', 'application/xml');
        return res.end(`<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${host}/pages.xml.gz</loc></sitemap></sitemapindex>`);
      }
      if (req.url === '/pages.xml.gz') {
        res.setHeader('content-type', 'application/gzip');
        return res.end(zlib.gzipSync(`<urlset>${urls.map((u) => `<url><loc><![CDATA[${host}${u}]]></loc></url>`).join('')}</urlset>`));
      }
      if (req.url === '/private') {
        const expected = `Basic ${Buffer.from(`${PRIVATE_AUTH.username}:${PRIVATE_AUTH.password}`).toString('base64')}`;
        if (req.headers.authorization !== expected) {
          res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="smoke"' });
          return res.end('Authentication required');
        }
        privateHits++;
      }
      if (req.url === '/logout') logoutHits++;
      if (req.url === '/gone') return res.writeHead(404).end('gone');
      if (req.method === 'POST' && req.url === '/api/echo') {
        let b = '';
        req.on('data', (c) => (b += c));
        return req.on('end', () => {
          echoed.push({ body: b, type: req.headers['content-type'], key: req.headers['x-api-key'] });
          res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
        });
      }
      if (req.url.startsWith('/shop/')) return shopRoute(req, res);
      if (req.url === '/hop1') return res.writeHead(302, { location: '/hop2' }).end();
      if (req.url === '/hop2') return res.writeHead(301, { location: '/about' }).end();
      if (req.url === '/links') {
        res.writeHead(200, { 'content-type': 'text/html', server: 'Apache/2.4.41 (Ubuntu)', 'set-cookie': 'laravel_session=1; Path=/', 'x-frame-options': 'DENY', 'x-robots-tag': 'noindex' });
        return res.end(`<!doctype html><html lang="en"><head><title>Links</title><link rel="canonical" href="http://localhost:${SITE_PORT}/links"></head><body><button></button>
<a href="/about">About</a> <a href="/gone">Gone</a> <a href="/hop1">Chain</a> <a href="#nowhere">Anchor</a> <a href="#s1">Fine</a>
<a href="http://localhost:${SITE_PORT}/about">Staging</a> <a href="/logout">Log out</a> <img src="/missing.png" alt=""><section id="s1"></section>
<script>const a = document.createElement('a'); a.href = '/gone'; a.textContent = 'Added by a script'; document.body.append(a);
const b = document.createElement('a'); b.href = '/from-script'; b.textContent = 'x'; document.body.append(b);</script></body></html>`);
      }
      if (req.url === '/missing.png') return res.writeHead(404).end();
      // A page that blocks the main thread for 1.2 s after it first paints: TBT far over the 200 ms limit.
      if (req.url === '/slow') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><html lang="en"><head><title>Slow</title><meta name="viewport" content="width=device-width"></head><body><h1>Slow page</h1><script>setTimeout(() => { const t = Date.now(); while (Date.now() - t < 1200) {} }, 300);</script></body></html>');
      res.setHeader('content-type', 'text/html');
      res.end(PAGE(req.url === '/' ? 'Smoke home' : req.url === '/from-script' ? 'Smoke /about' : `Smoke ${req.url}`));
    });
    site.listen(0, '127.0.0.1', () => {
      SITE_PORT = site.address().port;
      resolve();
    });
  });
}

/** A shop as Laravel builds one: the login page has a CSRF token, the session is a cookie, the API
 * wants the XSRF-TOKEN cookie back in a header. For the load test scenario. */
function shopRoute(req, res) {
  const cookies = Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)]));
  let sid = cookies.shop_session;
  if (!shop.sessions.has(sid)) {
    sid = crypto.randomUUID();
    shop.sessions.set(sid, { csrf: crypto.randomUUID(), user: null });
    res.setHeader('set-cookie', [`shop_session=${sid}; Path=/shop; HttpOnly`, `XSRF-TOKEN=${encodeURIComponent(shop.sessions.get(sid).csrf + '=')}; Path=/`]);
  }
  const sess = shop.sessions.get(sid);
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (url.pathname === '/shop/login' && req.method === 'GET') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<meta name="csrf-token" content="${sess.csrf}"><form method="post"><input name="email"></form>`);
    if (url.pathname === '/shop/login' && req.method === 'POST') {
      shop.logins++;
      const form = new URLSearchParams(body);
      if (form.get('_token') !== sess.csrf) return res.writeHead(419).end('Page expired');
      if (SHOP_ACCOUNTS[form.get('email')] !== form.get('password')) return res.writeHead(302, { location: '/shop/login?error=1' }).end();
      sess.user = form.get('email');
      return res.writeHead(302, { location: '/shop/account' }).end();
    }
    if (!sess.user) return res.writeHead(401, { 'content-type': 'application/json' }).end('{"message":"Unauthenticated."}');
    if (url.pathname === '/shop/account') return res.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>Welcome ${sess.user}</h1>`);
    if (url.pathname === '/shop/api/search') {
      shop.searches.push({ q: url.searchParams.get('q'), user: sess.user });
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', data: { items: [{ id: 11 }, { id: 12 }], token: 'tok-from-api' } }));
    }
    if (url.pathname.startsWith('/shop/api/wishlist/') && req.method === 'PUT') {
      if (req.headers['x-xsrf-token'] !== decodeURIComponent(cookies['XSRF-TOKEN'] || '')) return res.writeHead(419).end('CSRF token mismatch');
      shop.saves++;
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ saved: Number(url.pathname.split('/').pop()) }));
    }
    res.writeHead(404).end();
  });
}

/* ---------- Server ---------- */

async function startServer() {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', DATA_DIR: dataDir, HISTORY_DAYS: '30', HISTORY_MAX_GB: '5' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => ((log += d), (serverLog += d)));
  server.stderr.on('data', (d) => ((log += d), (serverLog += d)));
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${API}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start:\n${log}`);
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await exited;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-test-'));
  await startSite();
  await startServer();
});

after(async () => {
  await stopServer();
  site?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/* ---------- Helpers ---------- */

/** One live device over the same WebSocket protocol the UI uses. */
function openDevice(start) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const dev = { ws, messages: [], frames: 0, waiters: [] };
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      dev.frames++;
      dev.frameAfter = dev.messages.length; // a frame arrived after this many messages
      return;
    }
    const msg = JSON.parse(data.toString());
    msg._at = Date.now();
    dev.messages.push(msg);
    for (const w of [...dev.waiters]) if (w.pred(msg)) w.resolve(msg);
  });
  dev.send = (msg) => ws.send(JSON.stringify(msg));
  dev.waitFor = (pred, ms = 30_000, label = 'message') =>
    new Promise((resolve, reject) => {
      const hit = dev.messages.find(pred);
      if (hit) return resolve(hit);
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}; got ${dev.messages.map((m) => m.t).join(', ')}`)), ms);
      const w = {
        pred,
        resolve: (m) => {
          clearTimeout(timer);
          dev.waiters.splice(dev.waiters.indexOf(w), 1);
          resolve(m);
        },
      };
      dev.waiters.push(w);
    });
  dev.close = () => ws.close();
  return new Promise((resolve, reject) => {
    ws.once('open', () => {
      dev.send({ t: 'start', ...start });
      resolve(dev);
    });
    ws.once('error', reject);
  });
}

const json = async (p, body) => {
  const res = await fetch(`${API}/api${p}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const out = await res.json();
  assert.ok(res.ok, `${p}: ${JSON.stringify(out)}`);
  return out;
};

/* ---------- Live devices ---------- */

const CASES = [
  { deviceId: 'galaxy-a55', engine: 'chromium', narrow: false },
  { deviceId: 'iphone-16', engine: 'webkit', narrow: true, ua: /iPhone/ },
  { deviceId: 'desktop-1280', engine: 'firefox', narrow: false },
];

for (const c of CASES) {
  test(`live device: ${c.deviceId} on ${c.engine}`, { timeout: 120_000 }, async () => {
    const url = `http://127.0.0.1:${SITE_PORT}/`;
    const dev = await openDevice({ deviceId: c.deviceId, engine: c.engine, url, conditions: { locale: 'id-ID', timezone: 'Asia/Jakarta' } });
    try {
      const ready = await dev.waitFor((m) => m.t === 'ready' || (m.t === 'error' && m.fatal), 60_000, 'ready');
      assert.equal(ready.t, 'ready', JSON.stringify(ready));
      assert.equal(ready.engine, c.engine);
      if (c.ua) assert.match(ready.userAgent, c.ua);
      const loaded = await dev.waitFor((m) => m.t === 'loaded' && m.url?.startsWith(url), 30_000, 'loaded');
      assert.equal(loaded.title, 'Smoke home');
      // Frames arrive (poll / screencast).
      for (let i = 0; i < 50 && !dev.frames; i++) await new Promise((r) => setTimeout(r, 200));
      assert.ok(dev.frames > 0, 'received frames');

      // Inspect: the header at the top, and the site's breakpoints.
      dev.send({ t: 'inspect', x: 30, y: 10 });
      const ins = await dev.waitFor((m) => m.t === 'inspect', 15_000, 'inspect');
      assert.ok(['header', 'h1'].includes(ins.el?.tag), `inspect found ${ins.el?.tag}`);
      dev.send({ t: 'breakpoints' });
      const bp = await dev.waitFor((m) => m.t === 'breakpoints', 15_000, 'breakpoints');
      assert.deepEqual(bp.points.map((p) => p.width), [767.98, 768]);

      // Audit: sideways scrolling only where the screen is narrower than the 420px block.
      dev.send({ t: 'audit' });
      const audit = await dev.waitFor((m) => m.t === 'audit', 60_000, 'audit');
      assert.ok(!audit.error, audit.error);
      const overflow = audit.checks.find((x) => x.id === 'overflow');
      assert.equal(overflow.level, c.narrow ? 'fail' : 'pass');
      assert.equal(audit.checks.find((x) => x.id === 'lang').level, 'pass');
      assert.ok(Array.isArray(audit.axe.violations));

      // Scroll sync: scrolling the page reports its position.
      dev.send({ t: 'wheel', x: 100, y: 300, dx: 0, dy: 900 });
      const scroll = await dev.waitFor((m) => m.t === 'scroll', 15_000, 'scroll report');
      assert.ok(scroll.ratio > 0, 'scrolled down');

      // Visitor conditions: dark mode applies without reopening.
      dev.send({ t: 'conditions', conditions: { colorScheme: 'dark', locale: 'id-ID', timezone: 'Asia/Jakarta' } });
      const cond = await dev.waitFor((m) => m.t === 'conditions', 30_000, 'conditions');
      assert.equal(cond.conditions.colorScheme, 'dark');
    } finally {
      dev.close();
    }
  });
}

for (const [deviceId, engine] of [['galaxy-a55', 'chromium'], ['iphone-16', 'webkit'], ['desktop-1280', 'firefox']]) {
  test(`a device nobody looks at sends no frames and holds its animations: ${engine}`, { timeout: 120_000 }, async () => {
    const dev = await openDevice({ deviceId, engine, url: `http://127.0.0.1:${SITE_PORT}/moving` });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const framesIn = async (ms) => {
      const from = dev.frames;
      await pause(ms);
      return dev.frames - from;
    };
    try {
      await dev.waitFor((m) => m.t === 'loaded' && m.url?.endsWith('/moving'), 60_000, 'loaded');
      for (let i = 0; i < 50 && dev.frames < 5; i++) await pause(200);
      assert.ok((await framesIn(2000)) > 1, 'moves while shown');
      dev.send({ t: 'pause', on: true });
      await pause(3000);
      const ticks = movingTicks;
      assert.equal(await framesIn(2000), 0, 'nothing while another module is open');
      assert.equal(movingTicks, ticks, 'the page draws nothing either');
      dev.send({ t: 'pause', on: false });
      await pause(1500);
      assert.ok((await framesIn(2500)) > 1, 'goes on afterwards');
      assert.ok(movingTicks > ticks);
    } finally {
      dev.close();
    }
  });
}

test('starting the server twice leaves the running work of the first alone', { timeout: 30_000 }, async () => {
  // The folder of a run that is not finished yet: a server removes those when it starts.
  const run = path.join(dataDir, 'apptest', '11111111-2222-4333-8444-555555555555');
  fs.mkdirSync(run, { recursive: true });
  fs.writeFileSync(path.join(run, 'p1-open.png'), 'x');
  const second = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  second.stderr.on('data', (d) => (out += d));
  const code = await new Promise((r) => second.once('exit', r));
  assert.equal(code, 1);
  assert.match(out, /Port \d+ is in use: the dashboard is probably running already/);
  assert.ok(fs.existsSync(path.join(run, 'p1-open.png')), 'the unfinished run is still there');
  fs.rmSync(run, { recursive: true, force: true });
});

/* ---------- Crash recovery ---------- */

/** Every process on the machine: { pid, ppid, cmd }. */
function processes() {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'], {
      encoding: 'utf8',
      maxBuffer: 64 << 20,
    });
    return JSON.parse(out).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, cmd: p.CommandLine || '' }));
  }
  return execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', maxBuffer: 64 << 20 })
    .split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l))
    .filter(Boolean)
    .map(([, pid, ppid, cmd]) => ({ pid: Number(pid), ppid: Number(ppid), cmd }));
}

function descendants(all, pid) {
  const out = [];
  for (let level = [pid]; level.length; ) {
    level = all.filter((p) => level.includes(p.ppid)).map((p) => (out.push(p), p.pid));
  }
  return out;
}

// The browser Playwright launched for an engine is a child of the server process.
const ENGINE_PROCESS = { chromium: /chrom(e|ium)/i, firefox: /firefox/i, webkit: /webkit|playwright\.exe|minibrowser|pw_run/i };
// The process that renders the page: killing it crashes the tab but leaves the browser running.
const RENDERER_PROCESS = { chromium: /--type=renderer/, firefox: /-contentproc\b.*(-isForBrowser|\btab\b)/, webkit: /WebKitWebProcess/i };

/** Kill the engine's whole browser (what = 'browser') or only its page renderers (what = 'tab'). */
function crash(engine, what) {
  const all = processes();
  const roots = all.filter((p) => p.ppid === server.pid && ENGINE_PROCESS[engine].test(p.cmd));
  assert.equal(roots.length, 1, `one ${engine} browser under the server, found ${roots.length}`);
  const tree = descendants(all, roots[0].pid);
  const victims = what === 'browser' ? [roots[0], ...tree] : tree.filter((p) => RENDERER_PROCESS[engine].test(p.cmd));
  assert.ok(victims.length, `found ${what} processes of ${engine}`);
  for (const p of victims) {
    try {
      process.kill(p.pid, 'SIGKILL');
    } catch {
      /* already gone with its parent */
    }
  }
}

/** Waits for a message that arrives after the first `since` messages. */
const later = (dev, since, pred, ms, label) => dev.waitFor((m) => dev.messages.indexOf(m) >= since && pred(m), ms, label);

async function openLoaded(deviceId, engine, url) {
  const dev = await openDevice({ deviceId, engine, url });
  const ready = await dev.waitFor((m) => m.t === 'ready' || (m.t === 'error' && m.fatal), 60_000, 'ready');
  assert.equal(ready.t, 'ready', JSON.stringify(ready));
  await dev.waitFor((m) => m.t === 'loaded' && m.url === url, 30_000, 'loaded');
  return dev;
}

/**
 * After a crash: the error code, a fresh `ready`, the URL loaded again and frames of the new page.
 * Firefox sends no repeated frame of a still page, so frames are counted from `ready`, not from
 * `loaded` (the last one may arrive before that).
 */
async function expectReopened(dev, since, code, url) {
  const err = await later(dev, since, (m) => m.t === 'error', 30_000, code);
  assert.equal(err.code, code, JSON.stringify(err));
  assert.ok(!err.fatal, 'not fatal');
  const idx = dev.messages.indexOf(err);
  const ready = await later(dev, idx, (m) => m.t === 'ready' || (m.t === 'error' && m.fatal), 60_000, 'ready after the crash');
  assert.equal(ready.t, 'ready', JSON.stringify(ready));
  if (url) await later(dev, idx, (m) => m.t === 'loaded' && m.url === url, 30_000, 'page loaded again');
  const readyIdx = dev.messages.indexOf(ready);
  for (let i = 0; i < 50 && !(dev.frameAfter > readyIdx); i++) await new Promise((r) => setTimeout(r, 200));
  const t0 = dev.messages[since]?._at || Date.now();
  const timeline = () => dev.messages.slice(since).map((m) => `+${m._at - t0}ms ${m.t}${m.code ? `:${m.code}` : ''}${m.url ? ` ${m.url}` : ''}`).join('\n');
  assert.ok(dev.frameAfter > readyIdx, `frames flow again\n${timeline()}\nserver log:\n${serverLog.slice(-3000)}`);
}

const CRASH_CASES = [
  { deviceId: 'galaxy-a55', engine: 'chromium' },
  { deviceId: 'iphone-16', engine: 'webkit' },
  { deviceId: 'desktop-1280', engine: 'firefox' },
];

for (const c of CRASH_CASES) {
  test(`recovery: ${c.engine} browser process killed`, { timeout: 120_000 }, async () => {
    const url = `http://127.0.0.1:${SITE_PORT}/about`;
    const dev = await openLoaded(c.deviceId, c.engine, url);
    try {
      let since = dev.messages.length;
      crash(c.engine, 'browser');
      await expectReopened(dev, since, 'engine_recovered', url);
      assert.ok((await fetch(`${API}/api/health`)).ok, 'the server is still up');

      // A second crash within a minute: the URL itself may cause it, so reopen on a blank page.
      since = dev.messages.length;
      crash(c.engine, 'browser');
      await expectReopened(dev, since, 'engine_failed_again', null);
    } finally {
      dev.close();
    }
  });

  test(`recovery: ${c.engine} tab crash (renderer killed)`, { timeout: 120_000 }, async () => {
    const url = `http://127.0.0.1:${SITE_PORT}/contact`;
    const dev = await openLoaded(c.deviceId, c.engine, url);
    try {
      const since = dev.messages.length;
      crash(c.engine, 'tab');
      await expectReopened(dev, since, 'page_crashed', url);
    } finally {
      dev.close();
    }
  });
}

/* ---------- Lighthouse ---------- */

test('lighthouse: a page behind Basic Auth, emulating an iPhone, cancel and report', { timeout: 240_000 }, async () => {
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  const url = `${origin}/private`;
  const dev = await openDevice({ deviceId: 'iphone-16', engine: 'webkit', url, auth: [{ origin, ...PRIVATE_AUTH }] });
  try {
    await dev.waitFor((m) => m.t === 'loaded' && m.url === url, 60_000, 'loaded');

    // Cancel while it runs.
    let since = dev.messages.length;
    dev.send({ t: 'lighthouse', locale: 'en' });
    await later(dev, since, (m) => m.t === 'lighthouse' && m.status === 'running', 30_000, 'running');
    dev.send({ t: 'lighthouse', cancel: true });
    await later(dev, since, (m) => m.t === 'lighthouse' && m.status === 'cancelled', 30_000, 'cancelled');

    const hitsBefore = privateHits;
    since = dev.messages.length;
    dev.send({ t: 'lighthouse', locale: 'id' });
    const end = await later(dev, since, (m) => m.t === 'lighthouse' && (m.status === 'done' || m.status === 'error'), 200_000, 'lighthouse result');
    assert.equal(end.status, 'done', end.error);
    const r = end.result;
    assert.equal(end.url, url);
    assert.ok(privateHits > hitsBefore, 'Lighthouse got through Basic Auth');
    assert.equal(r.formFactor, 'mobile');
    assert.deepEqual(r.screen, { width: 393, height: 659 }, 'the iPhone 16 viewport (screen minus Safari bars)');
    for (const cat of ['performance', 'accessibility', 'best-practices', 'seo']) {
      assert.ok(r.scores[cat] >= 0 && r.scores[cat] <= 100, `${cat} score ${r.scores[cat]}`);
    }
    assert.equal(r.metrics.length, 5);
    assert.ok(!r.runtimeError, r.runtimeError);

    const report = await fetch(`${API}/api/lighthouse/${r.reportId}`);
    assert.equal(report.status, 200);
    assert.match(report.headers.get('content-security-policy'), /sandbox/);
    assert.match(await report.text(), /Lighthouse/);
    assert.equal((await fetch(`${API}/api/lighthouse/not-a-report`)).status, 404);
  } finally {
    dev.close();
  }
});

test('performance module: fixed limits, before / after, CSV, report and ZIP', { timeout: 240_000 }, async () => {
  const url = `http://127.0.0.1:${SITE_PORT}/about`;
  const finish = async (j) => {
    for (let i = 0; i < 200 && j.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      j = await json(`/perf/${j.id}`);
    }
    return j;
  };
  // The limits and the screen are fixed: what a client sends for them is ignored.
  const a = await finish(await json('/perf', { urls: [url, `http://127.0.0.1:${SITE_PORT}/slow`, `http://127.0.0.1:${SITE_PORT}/gone`], profiles: ['desktop'], devices: { desktop: 'desktop-1280' }, budget: { lcp: 0 }, limits: { lcp: 0 } }));
  assert.equal(a.status, 'done');
  const [ok, slow, gone] = a.items;
  assert.equal(ok.status, 'done', ok.error);
  assert.ok(CATEGORIES.every((c) => ok.scores[c] >= 0 && ok.scores[c] <= 100), JSON.stringify(ok.scores));
  assert.ok(ok.metrics.lcp > 0);
  // The client's LCP limit of 0 was not used. (TBT may be over on a busy computer: not this test's business.)
  assert.ok(ok.over.every((o) => o.id === 'tbt' && o.value > 200 && o.limit === 200), JSON.stringify([ok.over, ok.metrics]));
  assert.equal(a.limits.lcp, 2500);
  assert.equal(slow.status, 'done', slow.error);
  assert.ok(slow.over.some((o) => o.id === 'tbt' && o.value > 200 && o.limit === 200), JSON.stringify([slow.over, slow.metrics]));
  assert.equal(gone.status, 'error', 'a 404 page is not measured');
  assert.match(gone.error, /404/);
  assert.deepEqual(a.devices.desktop.viewport, { width: 1350, height: 940 }, "Lighthouse's own desktop screen");

  saved.perf = a.id;
  const b = await finish(await json('/perf', { urls: [url], profiles: ['desktop'], compareWith: a.id, auth: [{ origin: new URL(url).origin, ...PRIVATE_AUTH }] }));
  assert.equal(b.status, 'done');
  assert.deepEqual(b.compare.id, a.id);
  assert.deepEqual(b.items[0].before.scores, ok.scores);

  const csv = await (await fetch(`${API}/api/perf/${b.id}/lighthouse.csv`)).text();
  assert.match(csv, /performance_before/);
  assert.ok(csv.includes(`"${url}","desktop"`), csv);
  const report = await fetch(`${API}/api/perf/${a.id}/report/0`);
  assert.equal(report.status, 200);
  assert.match(report.headers.get('content-security-policy'), /sandbox/);
  assert.match(await report.text(), /Lighthouse/);
  assert.equal((await fetch(`${API}/api/perf/${a.id}/report/2`)).status, 404, 'no report for a page that did not load');
  const zip = Buffer.from(await (await fetch(`${API}/api/perf/${a.id}/zip`)).arrayBuffer()).toString('latin1');
  assert.ok(zip.includes('/lighthouse.csv') && zip.includes('/reports/001_about_desktop.html'), 'ZIP has the CSV and the report');
  const detail = await json(`/perf/${a.id}/item/0`);
  assert.ok(Array.isArray(detail.result.performance));
  const tooMany = await fetch(`${API}/api/perf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ urls: Array.from({ length: 51 }, (_, i) => `${url}?${i}`), profiles: ['mobile', 'desktop'] }) });
  assert.equal((await tooMany.json()).code, 'perf_too_many_runs');
});

test('load test (URL list): GET and POST, per URL and per second, CSV, guards', { timeout: 120_000 }, async () => {
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  const post = (body) => fetch(`${API}/api/loadtest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  assert.equal((await post({ requests: [{ url: `${origin}/about` }] })).code, 'load_no_consent');
  assert.equal((await post({ consent: true, users: 500, requests: [{ url: `${origin}/about` }] })).code, 'load_too_many_users');
  assert.equal((await post({ consent: true, requests: [{ url: `${origin}/about` }, { url: 'https://example.com/' }] })).code, 'load_mixed_hosts');
  assert.equal((await post({ consent: true, requests: [{ url: `${origin}/logout` }] })).code, 'load_unsafe_url');

  let j = await json('/loadtest', { consent: true, users: 5, durationSec: 10, rampSec: 2, thinkMs: 0, requests: [{ url: `${origin}/about` }, { method: 'POST', url: `${origin}/api/echo`, body: '{"q":"test"}', headers: { 'X-Api-Key': 'secret-1' } }] });
  assert.equal((await post({ consent: true, requests: [{ url: `${origin}/about` }] })).code, 'load_busy', 'one load test at a time');
  const lh = await fetch(`${API}/api/perf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ urls: [`${origin}/about`], profiles: ['mobile'] }) });
  assert.equal((await lh.json()).code, 'perf_load_running', 'no Lighthouse while a load test runs');
  for (let i = 0; i < 30 && j.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    j = await json(`/loadtest/${j.id}`);
  }
  assert.equal(j.status, 'done', JSON.stringify(j.stop));
  assert.ok(j.timeline.length >= 9 && j.timeline.length <= 11, `one entry a second: ${j.timeline.length}`);
  assert.ok(j.total.requests > 50 && j.total.errors === 0, JSON.stringify(j.total));
  assert.equal(j.endpoints.length, 2);
  assert.ok(j.endpoints.every((e) => e.requests > 20 && e.p95 >= e.p50), JSON.stringify(j.endpoints));
  assert.ok(echoed.length > 20 && echoed.every((e) => e.body === '{"q":"test"}' && e.type === 'application/json' && e.key === 'secret-1'));
  assert.equal(j.mode, 'list');
  assert.deepEqual(
    j.verdict.checks.map((c) => [c.id, c.limit]),
    [
      ['p95', 1000],
      ['errors', 1],
    ],
    'the usual pass criteria',
  );
  assert.equal(j.config.steps[1].headers['x-api-key'], '•••', 'secret headers are not shown back');
  assert.equal(logoutHits, 0);
  const ep = await (await fetch(`${API}/api/loadtest/${j.id}/aggregate.csv`)).text();
  assert.ok(ep.startsWith('"Label","# Samples","Average","Median","90% Line"'), ep);
  assert.ok(ep.includes(`"POST","${origin}/api/echo"`) && ep.includes('"TOTAL"'), ep);
  assert.equal((await (await fetch(`${API}/api/loadtest/${j.id}/errors.csv`)).text()).trim().split('\n').length, 1, 'no errors: the header row only');
  const tl = await fetch(`${API}/api/loadtest/${j.id}/timeline.csv`);
  assert.match(tl.headers.get('content-disposition'), /loadtest_127\.0\.0\.1_.*_timeline\.csv/);
  assert.equal((await json('/loadtests')).tests[0].id, j.id);
  saved.loadtest = j.id;
  saved.loadRequests = j.total.requests;
});

test('load test (loops): ends once every user has done its loops, with the exact number of requests', { timeout: 60_000 }, async () => {
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  const finish = async (body) => {
    let j = await json('/loadtest', { consent: true, thinkMs: 0, ...body });
    for (let i = 0; i < 40 && j.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 250));
      j = await json(`/loadtest/${j.id}`);
    }
    return j;
  };
  // JMeter's 5 threads, ramp-up 1, loop count 1. No site needed next to a full URL.
  const a = await finish({ users: 5, rampSec: 1, loops: 1, steps: [{ url: `${origin}/about`, follow: true }] });
  assert.equal(a.status, 'done', JSON.stringify(a.stop));
  assert.equal(a.total.requests, 5);
  assert.deepEqual(a.loops, { done: 5, total: 5, timeUp: false });
  assert.ok(a.elapsedSec <= 5, `over as soon as the users are: ${a.elapsedSec} s`);
  assert.equal(a.timeline.reduce((n, w) => n + w.requests, 0), 5, 'the last, unfinished second counts too');
  assert.ok(a.timeline.filter((w) => w.requests).every((w) => w.users >= 1), JSON.stringify(a.timeline));
  // Two requests in order, the first one only once per user; then a list, all of it in every loop.
  const b = await finish({ users: 3, rampSec: 0, loops: 4, criteria: { p95Ms: 100, errorPct: 0 }, origin, steps: [{ url: '/about', once: true }, { url: '/about?x=1' }] });
  assert.deepEqual(b.endpoints.map((e) => e.requests), [3, 12]);
  assert.equal(b.iterations.requests, 12);
  assert.deepEqual(b.verdict.checks.map((c) => [c.id, c.limit]), [['p95', 100], ['errors', 0]], 'criteria set by the tester');
  const c = await finish({ users: 2, rampSec: 0, loops: 3, requests: [{ url: `${origin}/about` }, { url: `${origin}/about?x=1` }] });
  assert.deepEqual(c.endpoints.map((e) => e.requests), [6, 6]);
  assert.deepEqual(c.loops, { done: 6, total: 6, timeUp: false });
  // Nothing listens there: every request fails, and the history says which criteria were not met.
  const d = await finish({ users: 1, loops: 1, steps: [{ url: 'http://127.0.0.1:9/' }] });
  const [last, previous] = (await json('/loadtests')).tests;
  assert.deepEqual([last.id, last.verdict, last.failed], [d.id, 'fail', ['p95', 'errors']]);
  assert.equal(previous.loops, 3);
});

test('load test (loops): a very slow page does not end the test; the recap has every page, as in JMeter', { timeout: 90_000 }, async () => {
  // The first visit to a page is slow, one of them slower than what ends a test without loops.
  const first = { '/waits': 10_600, '/b': 1500 };
  const seen = new Set();
  let hits = 0;
  const site = http.createServer((req, res) => {
    const wait = seen.has(req.url) ? 20 : (seen.add(req.url), first[req.url] || 60);
    setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>${req.url} ${++hits}</h1>`), wait);
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  try {
    const steps = ['/waits', '/b', '/c', '/d'].map((url) => ({ name: `Page ${url.slice(1)}`, url }));
    let j = await json('/loadtest', { consent: true, origin: `http://127.0.0.1:${site.address().port}`, users: 1, rampSec: 0, thinkMs: 0, loops: 5, onError: 'continue', steps });
    for (let i = 0; i < 80 && j.status === 'running'; i++) {
      await new Promise((r) => setTimeout(r, 500));
      j = await json(`/loadtest/${j.id}`);
    }
    assert.deepEqual([j.status, j.stop, j.total.requests, j.total.errors], ['done', null, 20, 0]);
    assert.ok(j.total.maxMs > 10_000);
    assert.ok(j.endpoints.every((e) => e.requests === 5 && e.meanMs > 0 && e.p90 < 1000), JSON.stringify(j.endpoints));

    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((id) => (sessionStorage.setItem('wqa:load', id), localStorage.setItem('wqa:perf:tool', 'load')), j.id);
    await page.goto(`${API}/#/perf`);
    const table = page.locator('.lt-aggregate');
    await table.waitFor(); // the recap is what opens first
    assert.deepEqual(await table.locator('th').allInnerTexts(), ['Page or request', '# Samples', 'Average', 'Median', '90% Line', '95% Line', '99% Line', 'Min', 'Maximum', 'Error %', 'Throughput', 'Received KB/s', 'Sent KB/s']);
    const names = () => table.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.querySelector('.lt-req span:not(.lt-method)')?.textContent.replace('GET', '').trim() || r.className));
    assert.deepEqual(await names(), ['Page waits', 'Page b', 'Page c', 'Page d', 'lt-iteration', 'lt-total']);
    assert.equal(await table.locator('tbody tr').first().locator('td').nth(2).innerText(), j.endpoints[0].meanMs.toLocaleString('en-US'));
    assert.deepEqual(await page.locator('.lt-bar-value').allTextContents(), j.endpoints.map((e) => e.meanMs.toLocaleString('en-US')), 'one bar per page');
    await page.locator('.lt-metrics').getByRole('button', { name: '95% Line' }).click();
    assert.equal(await page.locator('.lt-bar.over').count(), 2, 'over the limit of 1 s');
    await table.getByRole('button', { name: 'Page or request' }).click();
    assert.equal((await names())[0], 'Page b', 'sorted by name');
    await table.getByRole('button', { name: 'Maximum' }).click();
    assert.deepEqual((await names()).slice(0, 2), ['Page waits', 'Page b'], 'the slowest first');

    // Every request, each with its response a click away.
    await page.getByRole('tab', { name: 'All requests' }).click();
    const log = page.locator('.lt-log-table tbody tr');
    await log.nth(19).waitFor();
    assert.equal(await log.count(), 20);
    assert.equal(await page.locator('.lt-log .sc-note').first().isVisible(), false, 'nothing is left out, so nothing to say about it');
    await page.locator('.lt-log-bar select').selectOption('1');
    await page.waitForFunction(() => document.querySelectorAll('.lt-log-table tbody tr').length === 5);
    await log.nth(3).getByRole('button', { name: 'View response' }).click();
    const dialog = page.locator('.lt-sample-modal');
    const heard = await json(`/loadtest/${j.id}/requests?step=1`);
    const answer = async (i) => (await json(`/loadtest/${j.id}/sample/${heard.rows[i].n}`)).response.body;
    const shows = (i) => answer(i).then((text) => dialog.locator('.lt-pre').first().getByText(text, { exact: true }).waitFor());
    await shows(3);
    await dialog.getByText('4 of 5 on this page').waitFor();
    await dialog.getByRole('button', { name: 'Next' }).click();
    await dialog.getByText('User 1 · loop 5').waitFor();
    await shows(4);
    assert.equal(await dialog.getByRole('button', { name: 'Next' }).isDisabled(), true);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Failed', exact: true }).click();
    await page.getByText('No request matches this choice.').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    site.closeAllConnections();
    site.close();
  }
});

test('load test: saved in a project, opened again after another test, and changed by two testers', { timeout: 90_000 }, async () => {
  const send = (method, path, body) => fetch(`${API}/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const step = (over) => ({ method: 'GET', params: [], extract: [], assert: [], ...over });
    const first = { v: 2, kind: 'requests', users: 2, rampSec: 0, loops: 1, scenario: { steps: [step({ name: 'About', url: `${origin}/about` }), step({ name: 'Echo', method: 'POST', url: '/api/echo', headers: 'Authorization: Bearer kept-here', body: '{"q":1}' })] } };
    await page.goto(`${API}/#/perf`);
    await page.evaluate((f) => (localStorage.setItem('wqa:perf:tool', 'load'), localStorage.setItem('wqa:load:form', JSON.stringify(f))), first);
    await page.reload();
    const urls = () => page.locator('.lt-step-url').evaluateAll((all) => all.map((i) => i.value));
    const card = page.locator('.lp-card');
    const bar = page.locator('.lp-bar');
    const run = async () => {
      await page.locator('.lt-consent input').check();
      await page.locator('.lt-start').click();
      await page.getByRole('button', { name: 'Open in the form' }).waitFor({ timeout: 30_000 });
    };

    // A test that was run, and then a different one: the first is not lost.
    await run();
    await page.getByRole('button', { name: 'New load test' }).click();
    await bar.getByText('Not saved yet').waitFor();
    await card.getByRole('button', { name: 'New test' }).click();
    assert.deepEqual(await urls(), ['']);
    assert.equal(await bar.getByRole('button').count(), 0); // nothing to save
    await page.getByRole('button', { name: 'Back to the previous form' }).click();
    assert.deepEqual(await urls(), [`${origin}/about`, '/api/echo']);
    await card.getByRole('button', { name: 'New test' }).click();
    await page.locator('.lt-step-url').fill(`${origin}/other`);
    await run();
    await page.locator('.sc-hist-open').nth(1).click();
    await page.locator('.rs-chips').getByText('2 users').waitFor();
    await page.getByRole('button', { name: 'Save this test' }).click();
    const dialog = page.locator('.confirm-modal');
    assert.equal(await dialog.getByLabel('Name of the test').inputValue(), '2 URLs, 2 users');
    assert.equal(await dialog.getByLabel('Project').inputValue(), '127.0.0.1');
    await dialog.getByLabel('Project').fill('Shop');
    await dialog.getByLabel('Name of the test').fill('Two requests');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await page.locator('.rs-hero .lp-tag').getByText('Shop / Two requests').waitFor();
    await page.getByRole('button', { name: 'Open in the form' }).click();
    await bar.getByText('Saved', { exact: true }).waitFor();
    assert.equal(await bar.locator('strong').textContent(), 'Two requests');
    assert.deepEqual(await urls(), [`${origin}/about`, '/api/echo']);
    assert.equal(await card.locator('.lp-tile.on').getByText('Open now').count(), 1);

    // The server has no secrets; this browser fills them in.
    const [line] = (await json('/loadplans')).plans;
    assert.deepEqual([line.project, line.name, line.requests, line.users, line.runs.length], ['Shop', 'Two requests', 2, 2, 1]);
    const plan = await json(`/loadplans/${line.id}`);
    assert.equal(plan.form.scenario.steps[1].headers, 'Authorization: •••');
    assert.match(await page.evaluate(() => localStorage.getItem('wqa:load:form')), /Bearer kept-here/);

    // Changed here, and by somebody else in the meantime.
    assert.equal((await send('PUT', `/loadplans/${line.id}`, { form: { ...plan.form, users: 9 }, base: plan.rev })).rev, 2);
    await page.locator('.lt-num').first().fill('4');
    await bar.getByText('Changes not saved').waitFor();
    await card.getByText('Open the saved version').waitFor();
    await bar.getByRole('button', { name: 'Save changes' }).click();
    await dialog.getByRole('button', { name: 'Overwrite' }).click();
    await card.getByText('4 users').waitFor();
    assert.deepEqual(await json(`/loadplans/${line.id}`).then((p) => [p.rev, p.form.users]), [3, 4]);

    // Only the results of that project.
    await page.locator('.lp-hist-head select').selectOption('Shop');
    assert.equal(await page.locator('.sc-hist-open .lp-tag').count(), 1);

    // Another browser is asked for the password instead of sending •••.
    await page.evaluate(() => localStorage.removeItem('wqa:load:secrets'));
    await card.locator('.lp-open').click();
    await page.getByText('Request 2: type the password or token again').waitFor();

    // A second test: the project of this site is picked already, and the name is free.
    await bar.getByRole('button', { name: 'Save as another test' }).click();
    assert.equal(await dialog.getByRole('radio', { name: 'Shop' }).isChecked(), true);
    assert.equal(await dialog.getByLabel('Name of the test').inputValue(), 'Two requests (2)');
    await dialog.getByRole('radio', { name: '+ New project' }).check();
    await dialog.getByLabel('Name of the new project').fill('Office');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await bar.getByText('Office').waitFor();
    assert.equal(await card.locator('.lp-tile').count(), 2);
    await card.getByRole('button', { name: 'Office' }).first().click();
    assert.equal(await card.locator('.lp-tile').count(), 1);
    await card.getByRole('button', { name: 'Delete this saved test' }).click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await bar.getByText('Not saved yet').waitFor();
    await card.locator('.lp-open').click();
    await bar.getByText('Shop').waitFor();

    const same = await send('POST', '/loadplans', { project: 'shop', name: 'TWO requests', form: plan.form });
    assert.deepEqual([same.status, same.code], [409, 'load_plan_exists']);
    assert.equal((await send('PUT', '/loadplans/00000000-0000-4000-8000-000000000000', { name: 'x' })).status, 404);
    await card.getByRole('button', { name: 'Delete this saved test' }).click();
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await bar.getByText('Not saved yet').waitFor();
    await card.getByText('Nothing saved yet.').waitFor();
    assert.deepEqual((await json('/loadplans')).plans, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('load test (scenario): login with CSRF and cookies per user, CSV accounts, checks, trial run, report', { timeout: 120_000 }, async () => {
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  const steps = [
    { name: 'Login page', url: '/shop/login', once: true, extract: [{ name: 'csrf', from: 'regex', expr: 'name="csrf-token" content="([^"]+)"' }], assert: [{ type: 'status', value: '200' }] },
    { name: 'Log in', method: 'POST', url: '/shop/login', once: true, follow: true, body: '_token=${csrf}&email=${email}&password=${password}', assert: [{ type: 'text', value: 'Welcome ${email}' }] },
    { name: 'Search', url: '/shop/api/search?q=${__urlencode(${email})}', extract: [{ name: 'productId', from: 'json', expr: '$.data.items[*].id', pick: 'random' }, { name: 'xsrf', from: 'cookie', expr: 'XSRF-TOKEN' }], assert: [{ type: 'json', value: '$.status = ok' }] },
    { name: 'Wishlist', method: 'PUT', url: '/shop/api/wishlist/${productId}', headers: { 'X-XSRF-TOKEN': '${xsrf}' }, body: '{"note":"${__RandomString(6)}"}', assert: [{ type: 'json', value: '$.saved = ${productId}' }] },
  ];
  const data = (text) => ({ name: 'accounts.csv', text, mode: 'user' });
  const accounts = `email,password\n${Object.entries(SHOP_ACCOUNTS)
    .map(([e, p]) => `${e},${p}`)
    .join('\n')}\n`;
  const passwords = Object.values(SHOP_ACCOUNTS);
  const tryPlan = (body) => fetch(`${API}/api/loadtest/try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

  // A trial run: one user, every step once, every request and response; secrets masked.
  const t1 = await tryPlan({ origin, steps, data: data(accounts) });
  assert.equal(t1.samples?.length, 4, JSON.stringify(t1));
  assert.ok(t1.samples.every((s) => s.ok), JSON.stringify(t1.samples.map((s) => [s.step, s.status, s.fail, s.detail])));
  const login = t1.samples[1];
  assert.deepEqual(login.hops.map((h) => h.status), [302], 'the redirect after the login was followed');
  assert.match(login.finalUrl, /\/shop\/account$/);
  assert.equal(login.request.body, '_token=•••&email=a@shop.test&password=•••');
  assert.equal(login.request.headers.cookie, '•••');
  assert.ok(t1.samples[0].response.headers['set-cookie'].every((c) => /^[\w-]+=•••/.test(c)));
  assert.equal(t1.samples[0].vars.csrf.length, 36, 'the CSRF token taken from the page');
  assert.equal(t1.samples[2].vars.xsrf, `${t1.samples[0].vars.csrf}=`, 'the XSRF-TOKEN cookie, URL-decoded');
  assert.equal(t1.samples[3].status, 200, 'the X-XSRF-TOKEN header matched the cookie');
  assert.equal(t1.vars.password, '•••');
  assert.equal(t1.vars.email, 'a@shop.test');
  assert.ok(passwords.every((pw) => !JSON.stringify(t1).includes(pw)), 'no password of the test data in the answer');

  const t2 = await tryPlan({ origin, steps, data: data('email,password\na@shop.test,wrong\n') });
  assert.equal(t2.samples[1].ok, false);
  assert.equal(t2.samples[1].fail, 'assert:0', 'the check "Welcome" failed');
  assert.deepEqual(t2.samples.slice(2).map((s) => s.skipped), ['failed', 'failed'], 'the next steps need the login');

  const bad = await tryPlan({ origin, steps: [{ url: '/shop/x/${nope}' }] });
  assert.equal(bad.status, 400);
  assert.deepEqual([bad.code, bad.params?.step, bad.params?.name], ['load_unknown_var', 1, 'nope']);

  // The load test: 4 users, two accounts of the CSV file, a login each, then search and save again and again.
  shop.logins = 0;
  shop.searches.length = 0;
  let j = await json('/loadtest', { consent: true, users: 4, durationSec: 10, rampSec: 0, thinkMs: 100, origin, steps, data: data(accounts) });
  for (let i = 0; i < 30 && j.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    j = await json(`/loadtest/${j.id}`);
  }
  assert.equal(j.status, 'done', JSON.stringify(j.stop));
  assert.equal(j.mode, 'scenario');
  assert.equal(shop.logins, 4, 'logged in once per user');
  assert.deepEqual(
    j.endpoints.map((e) => [e.name, e.once]),
    [
      ['Login page', true],
      ['Log in', true],
      ['Search', false],
      ['Wishlist', false],
    ],
  );
  assert.equal(j.endpoints[1].requests, 4);
  assert.ok(j.endpoints[2].requests > 20 && j.endpoints[3].requests > 20, JSON.stringify(j.endpoints.map((e) => e.requests)));
  assert.equal(j.total.errors, 0, JSON.stringify(j.errors));
  assert.deepEqual(j.errors, []);
  assert.deepEqual([...new Set(shop.searches.map((x) => x.user))].sort(), Object.keys(SHOP_ACCOUNTS).sort(), 'one CSV row per user');
  assert.ok(shop.searches.every((x) => x.q === x.user), 'each user keeps its own session cookie');
  assert.ok(j.iterations.requests > 20 && j.iterations.errors === 0, JSON.stringify(j.iterations));
  assert.equal(j.verdict.pass, true, JSON.stringify(j.verdict));
  assert.deepEqual(
    j.verdict.checks.map((c) => c.id),
    ['p95', 'errors'],
  );
  assert.ok(j.total.apdex > 0.9, String(j.total.apdex));
  assert.equal(j.config.data.rowCount, 2);
  assert.equal(j.config.data.rows, undefined, 'the rows of the CSV file are not shown back');
  assert.ok(passwords.every((pw) => !JSON.stringify(j).includes(pw)));
  // Every request is listed, with its response.
  assert.deepEqual(j.log, { lines: j.total.requests, responses: j.total.requests, few: false });
  const list = (query) => json(`/loadtest/${j.id}/requests?${query}`);
  const logins = await list('step=1');
  assert.deepEqual([logins.total, logins.rows.map((x) => x.user).sort(), logins.rows.every((x) => x.ok && x.kept && x.status === 200)], [4, [1, 2, 3, 4], true]);
  assert.equal((await list('result=fail')).total, 0);
  const part = await list('user=2&from=1&limit=2');
  assert.deepEqual([part.rows.length, part.rows.every((x) => x.user === 2)], [2, true]);
  assert.equal((await list('limit=1000')).rows.length, j.total.requests);
  const sample = await json(`/loadtest/${j.id}/sample/${logins.rows[0].n}`);
  assert.match(sample.request.body, /password=•••$/);
  assert.match(sample.response.body, /Welcome/);
  const token = (await json(`/loadtest/${j.id}/sample/${(await list('step=0')).rows[0].n}`)).response.body;
  assert.match(token, /name="csrf-token" content="•••"/, 'a token in a page is hidden too');
  assert.equal((await fetch(`${API}/api/loadtest/${j.id}/sample/99999`)).status, 404);
  const all = await (await fetch(`${API}/api/loadtest/${j.id}/requests.csv`)).text();
  assert.equal(all.trim().split('\r\n').length, 1 + j.total.requests);
  assert.match(all, /"Log in","POST","[^"]*\/shop\/login","200","ok"/);
  const agg = await (await fetch(`${API}/api/loadtest/${j.id}/aggregate.csv`)).text();
  assert.ok(agg.includes('"Log in",') && agg.includes('"Scenario iteration"') && agg.includes('"TOTAL"'), agg);
  saved.scenario = j.id;
  saved.scenarioIterations = j.iterations.requests;

  // A wrong password is tried 3 times, then that user stops; the others go on.
  const run = async (text, users) => {
    shop.logins = 0;
    let r = await json('/loadtest', { consent: true, users, durationSec: 10, rampSec: 0, thinkMs: 100, origin, steps, data: data(text) });
    for (let i = 0; i < 30 && r.status === 'running'; i++) {
      await new Promise((res) => setTimeout(res, 500));
      r = await json(`/loadtest/${r.id}`);
    }
    return r;
  };
  const some = await run('email,password\na@shop.test,pw-a-111\nb@shop.test,wrong\n', 2);
  assert.equal(some.status, 'done', JSON.stringify(some.stop));
  assert.deepEqual(some.gaveUp, { users: [2], tries: 3 });
  assert.equal(shop.logins, 1 + 3, 'one good login, three failed ones');
  assert.equal(some.timeline.at(-3).users, 1, 'the user that stopped is no longer counted');
  assert.ok(some.endpoints[2].requests > 5, 'the other user went on'); // how many depends on how busy this computer is
  const none = await run('email,password\na@shop.test,wrong\n', 3);
  assert.deepEqual([none.status, none.stop.code], ['stopped', 'gave_up'], 'nobody left: the test ends');
  assert.ok(none.elapsedSec < 8, `ended early: ${none.elapsedSec} s`);
  assert.equal(shop.logins, 9);
});

/* ---------- Security headers and links ---------- */

test('security headers and link check of a live device', { timeout: 120_000 }, async () => {
  const url = `http://127.0.0.1:${SITE_PORT}/links`;
  const dev = await openDevice({ deviceId: 'galaxy-a55', engine: 'chromium', url });
  try {
    await dev.waitFor((m) => m.t === 'loaded' && m.url === url, 60_000, 'loaded');
    dev.send({ t: 'security' });
    const sec = await dev.waitFor((m) => m.t === 'security', 30_000, 'security');
    const lvl = (id) => sec.checks.find((c) => c.id === id)?.level;
    assert.equal(sec.status, 200);
    assert.equal(lvl('https'), 'fail');
    assert.equal(lvl('leak'), 'warn');
    assert.equal(lvl('frame'), 'pass');
    assert.match(sec.checks.find((c) => c.id === 'cookies').examples.join(), /laravel_session: HttpOnly/);

    dev.send({ t: 'links' });
    const end = await dev.waitFor((m) => m.t === 'links' && ['done', 'error'].includes(m.status), 60_000, 'links done');
    assert.equal(end.status, 'done', end.error);
    const r = end.result;
    const find = (p) => r.links.find((l) => new URL(l.url).pathname === p && (p !== '/about' || new URL(l.url).hostname === '127.0.0.1'));
    assert.deepEqual([find('/gone').level, find('/gone').reasons], ['fail', ['not_found']]);
    assert.equal(find('/gone').count, 2, 'the link added by a script counts too');
    assert.equal(find('/missing.png').kind, 'resource');
    assert.deepEqual(find('/hop1').chain, [302, 301, 200]);
    assert.equal(find('/about').level, 'ok');
    assert.ok(find('/from-script'), 'links added by scripts are checked');
    assert.equal(r.staging, 1, 'link to localhost from a 127.0.0.1 page');
    assert.deepEqual(r.anchors.map((a) => a.href), ['#nowhere']);
    assert.ok(dev.messages.some((m) => m.t === 'links' && m.status === 'running'), 'progress reported');
  } finally {
    dev.close();
  }
});

test('site audit: crawl a site (security, links, SEO, accessibility)', { timeout: 120_000 }, async () => {
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  let j = await json('/sitecheck', { mode: 'crawl', start: `${origin}/links`, maxPages: 20, deviceId: 'iphone-16', checks: { seo: true, a11y: true } });
  for (let i = 0; i < 90 && j.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    j = await json(`/sitecheck/${j.id}`);
  }
  assert.equal(j.status, 'done');
  const page = (p) => j.pages.find((x) => new URL(x.url).pathname === p);
  // Same-site pages only (no localhost link, no image, never /logout); the redirect is checked once.
  assert.deepEqual(j.pages.map((x) => new URL(x.url).pathname).sort(), ['/about', '/from-script', '/gone', '/hop1', '/links'].sort());
  assert.equal(page('/hop1').sameAs, page('/about').u);
  assert.equal(page('/gone').http, 404);
  assert.equal(page('/gone').security, undefined, 'a broken page gets no checks of its own');
  assert.equal(page('/about').depth, 1);
  assert.equal(logoutHits, 0, 'the log out link was never requested');

  const gone = j.links.problems.find((l) => l.url === `${origin}/gone`);
  assert.deepEqual(gone.pages, [page('/links').u]);
  assert.equal(j.links.staging, 1);
  assert.equal(j.links.done, j.links.todo);
  assert.ok(j.security.checks.find((c) => c.id === 'leak').counts.warn >= 1);
  assert.equal(j.security.checks.find((c) => c.id === 'https').counts.fail, j.security.pages.fail);

  const detail = await json(`/sitecheck/${j.id}/page/${page('/links').u}`);
  assert.deepEqual(detail.links.links.find((l) => l.url === `${origin}/logout`).reasons, ['not_followed']);
  assert.deepEqual(detail.links.anchors.map((a) => a.href), ['#nowhere']);
  const links = await (await fetch(`${API}/api/sitecheck/${j.id}/links.csv`)).text();
  assert.match(links, /"fail","not_found","http:\/\/127\.0\.0\.1:\d+\/gone"/);
  assert.match(links, /"missing_anchor"/);
  assert.match(await (await fetch(`${API}/api/sitecheck/${j.id}/security.csv`)).text(), /"leak","warn"/);
  assert.match(await (await fetch(`${API}/api/sitecheck/${j.id}/pages.csv`)).text(), /same as http:\/\/127\.0\.0\.1:\d+\/about/);

  // SEO: robots.txt, the noindex header, the page robots.txt blocks, a title on two pages, a local canonical.
  assert.equal(j.checks.seo, true);
  assert.equal(j.seo.robots.length, 1);
  assert.equal(j.seo.robots[0].status, 200);
  assert.equal(j.seo.robots[0].blocksAll, false);
  assert.equal(j.seo.robots[0].sitemaps.length, 1);
  // Its sitemap: an index in robots.txt, with a gzipped file.
  assert.equal(j.seo.sitemaps.length, 1);
  const map = j.seo.sitemaps[0];
  assert.deepEqual([map.state, map.listed, map.files, map.urls > 0, map.failedCount], ['found', true, 2, true, 0]);
  assert.equal(map.compared, 3, '/links, /about, /from-script');
  assert.deepEqual([map.hidden.total, map.absent.total], [0, 0], '/about is listed; the two that are not are hidden from search engines');
  assert.equal(j.seo.checks.find((c) => c.id === 'follow').counts.warn, 0);
  assert.equal(page('/links').seo.hidden, true, 'X-Robots-Tag: noindex');
  assert.equal(page('/from-script').seo.hidden, true, 'Disallow: /from-script');
  assert.equal(page('/about').seo.hidden, false);
  assert.equal(page('/gone').seo, undefined, 'a broken page gets no SEO check');
  assert.equal(j.seo.pages.hidden, 2);
  assert.deepEqual(j.seo.duplicates.title.groups.map((g) => g.pages.sort()), [[page('/about').u, page('/from-script').u].sort()]);
  const staging = j.seo.checks.find((c) => c.id === 'stagingMeta');
  assert.deepEqual(staging.pages.fail, [page('/links').u]);
  assert.match(staging.sample.examples[0], /^canonical → http:\/\/localhost:\d+\/links$/);
  assert.equal(j.seo.checks.find((c) => c.id === 'canonicalOther'), undefined, 'same path on another host is not a copy');
  const seoDetail = (await json(`/sitecheck/${j.id}/page/${page('/links').u}`)).seo;
  assert.equal(seoDetail.facts.robotsHeader, 'noindex');
  assert.ok(!seoDetail.checks.some((c) => c.id === 'overflow' || c.id === 'smallText'), 'responsive checks stay in Responsive Live');
  const seoCsv = await (await fetch(`${API}/api/sitecheck/${j.id}/seo.csv`)).text();
  assert.match(seoCsv, /"X-Robots-Tag: noindex"/);
  assert.match(seoCsv, /"Disallow: \/from-script"/);

  // Accessibility: the button with no name on /links.
  assert.match(j.a11y.axeVersion, /^\d+\.\d+/);
  const buttonName = j.a11y.rules.find((r) => r.id === 'button-name');
  assert.ok(buttonName, JSON.stringify(j.a11y.rules.map((r) => r.id)));
  assert.deepEqual(buttonName.pages, [page('/links').u]);
  assert.equal(page('/links').a11y.worst, 'critical');
  assert.match(await (await fetch(`${API}/api/sitecheck/${j.id}/a11y.csv`)).text(), /"button-name","critical"/);

  const line = (await json('/sitechecks')).checks.find((c) => c.id === j.id);
  assert.ok(line);
  assert.ok(line.seoFail >= 1 && line.a11ySevere >= 1);
  saved.sitecheck = j.id;
});

test('landing page: the summary has the same scores as the results themselves', { timeout: 30_000 }, async () => {
  assert.ok(saved.sitecheck && saved.perf, 'run it with the site audit and performance tests');
  const o = await (await fetch(`${API}/api/overview`)).json();
  const cells = o.sites.flatMap((x) => Object.entries(x.cells));
  const audit = Object.fromEntries(cells.filter(([, c]) => c.id === saved.sitecheck));
  const s = await (await fetch(`${API}/api/sitecheck/${saved.sitecheck}`)).json();
  assert.equal(audit.links.n, s.links.counts.fail);
  assert.equal(audit.security.score, securityScore(s.security.checks).score);
  assert.equal(audit.seo.score, seoScore(s.seo).score);
  assert.equal(audit.a11y.score, a11yScore(s.a11y).score);
  assert.ok(o.attention.some((x) => x.id === saved.sitecheck && x.why.some((w) => w.code === 'links')));
  assert.ok(cells.some(([area, c]) => area === 'lighthouse' && c.kind === 'perf' && c.score >= 0));
  assert.ok(cells.some(([area]) => area === 'load'));
  assert.equal(o.running.length, 0);
});

/* ---------- Batch + comparison ---------- */

test('HTML report of a site audit and a measurement: one file that needs neither this server nor a network', { timeout: 120_000 }, async () => {
  assert.ok(saved.sitecheck && saved.perf, 'run it with the site audit and performance tests');
  const browser = await chromium.launch();
  try {
    for (const [mod, key, id, words] of [
      ['sitecheck', 'wqa:sitecheck', saved.sitecheck, ['sitemap.xml', 'Index / follow', 'CSP (script rules)', 'Site Audit report', 'Details per page', '/links']],
      ['perf', 'wqa:perf', saved.perf, ['Performance report', 'Best practices']],
    ]) {
      const context = await browser.newContext({ acceptDownloads: true });
      const page = await context.newPage();
      await page.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [key, id]);
      await page.goto(`${API}/#/${mod}`);
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download report (HTML)' }).locator('visible=true').click()]);
      const at = path.join(dataDir, file.suggestedFilename());
      await file.saveAs(at);
      const errors = [];
      const reader = await (await browser.newContext({ offline: true })).newPage();
      reader.on('pageerror', (e) => errors.push(e.message));
      reader.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await reader.goto(pathToFileURL(at).href);
      const text = await reader.locator('body').innerText();
      for (const w of words) assert.ok(text.includes(w), `${mod}: "${w}" is in the report`);
      assert.deepEqual(errors, []);
      const left = await reader.evaluate(() => ({
        buttons: document.querySelectorAll('button').length,
        toServer: [...document.querySelectorAll('[href], [src]')].map((x) => x.getAttribute('href') || x.getAttribute('src')).filter((u) => !/^(https?:|data:|#|mailto:|tel:)/.test(u)),
        dead: [...document.querySelectorAll('a[href^="#"]')].filter((a) => !document.getElementById(decodeURIComponent(a.hash.slice(1)))).length,
      }));
      assert.deepEqual(left, { buttons: 0, toServer: [], dead: 0 }, mod);
      // A row opens its details in a dialog; closed, they are back in their place.
      const row = reader.locator('tr[data-to]').first();
      const item = reader.locator('.rp-item').first();
      const size = () => item.evaluate((x) => x.childNodes.length);
      const full = await size();
      await row.locator('td').nth(1).click();
      assert.ok((await reader.locator('dialog.modal[open] .modal-body').innerText()).includes('http://127.0.0.1'), `${mod}: the details are in the dialog`);
      assert.equal(await size(), 1);
      await reader.keyboard.press('Escape');
      await reader.locator('dialog').waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(await size(), full);
      fs.rmSync(at);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('batch with A vs B comparison and ZIP', { timeout: 180_000 }, async () => {
  let b = await json('/batch', {
    urls: [`http://127.0.0.1:${SITE_PORT}/`, `http://127.0.0.1:${SITE_PORT}/about`],
    devices: [{ deviceId: 'desktop-1280' }],
    fullPage: true,
    autoScroll: false,
    compare: { mode: 'origin', origin: `http://localhost:${SITE_PORT}` },
  });
  for (let i = 0; i < 150 && b.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    b = await json(`/batch/${b.id}`);
  }
  assert.equal(b.status, 'done');
  for (const it of b.items) {
    assert.equal(it.status, 'ok', it.error);
    assert.equal(it.cmp, 'ok', it.cmpError);
    assert.ok(it.diff.ratio < 0.01, `same page on both origins differs by ${it.diff.ratio}`);
    assert.equal(it.refUrl.startsWith(`http://localhost:${SITE_PORT}/`), true);
  }
  const diff = await fetch(`${API}/api/batch/${b.id}/shot/0?v=diff`);
  assert.equal(diff.headers.get('content-type'), 'image/png');
  const zip = Buffer.from(await (await fetch(`${API}/api/batch/${b.id}/zip`)).arrayBuffer());
  const text = zip.toString('latin1');
  assert.ok(text.includes('/index.html') && text.includes('/summary.csv') && text.includes('/diff/') && text.includes('/B_localhost/'), 'ZIP has the gallery, A, B and diffs');

  // Same batch again as "after": compared with the first one.
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  let after = await json('/batch', { urls: [`${origin}/`], devices: [{ deviceId: 'desktop-1280' }], autoScroll: false, compare: { mode: 'batch', id: b.id }, auth: [{ origin, ...PRIVATE_AUTH }] });
  for (let i = 0; i < 90 && after.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    after = await json(`/batch/${after.id}`);
  }
  assert.equal(after.items[0].cmp, 'ok', after.items[0].cmpError);
  saved.batch = b.id;
  saved.after = after.id;
});

test('batch rejects a comparison with the same site', async () => {
  const res = await fetch(`${API}/api/batch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ urls: [`http://127.0.0.1:${SITE_PORT}/`], devices: [{ deviceId: 'desktop-1280' }], compare: { mode: 'origin', origin: `127.0.0.1:${SITE_PORT}` } }),
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'compare_same_origin');
});

test('sitemap: robots.txt → sitemap index → gzipped sitemap', { timeout: 60_000 }, async () => {
  const res = await json('/sitemap', { url: `http://127.0.0.1:${SITE_PORT}/` });
  assert.deepEqual(
    res.urls.map((u) => new URL(u).pathname),
    ['/', '/about', '/contact'],
  );
});

/* ---------- Saved results (server/store.js) ---------- */

test('saved results: no secrets on disk, all four modules open again after a restart, delete', { timeout: 120_000 }, async () => {
  assert.ok(saved.batch && saved.after && saved.perf && saved.sitecheck && saved.loadtest && saved.scenario, `run the whole file: ${JSON.stringify(saved)}`);
  // Staging passwords, cookies and secret request headers are only used while a job runs.
  const files = fs.readdirSync(dataDir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  assert.ok(files.some((f) => f.name === 'job.json.gz') && files.some((f) => f.name === 'meta.json'));
  for (const f of files) {
    const file = path.join(f.parentPath ?? f.path, f.name);
    let data = fs.readFileSync(file);
    if (file.endsWith('.gz')) data = zlib.gunzipSync(data);
    const text = data.toString('latin1');
    assert.ok(!text.includes(PRIVATE_AUTH.password), `staging password in ${file}`);
    assert.ok(!text.includes('secret-1'), `secret header in ${file}`);
    for (const pw of Object.values(SHOP_ACCOUNTS)) assert.ok(!text.includes(pw), `a password of the test data in ${file}`);
  }

  await stopServer();
  // A folder of a run that never finished (the server stopped during it) is cleared at start.
  const orphan = path.join(dataDir, 'batch', '00000000-0000-4000-8000-000000000000');
  fs.mkdirSync(orphan, { recursive: true });
  fs.writeFileSync(path.join(orphan, '0.png'), 'x');
  await startServer();
  assert.ok(!fs.existsSync(orphan), 'unfinished run removed');
  assert.equal((await json('/health')).history.days, 30);

  // Batch: summary, screenshots, the "before" image of the after batch, ZIP.
  assert.ok((await json('/batches')).batches.some((x) => x.id === saved.batch));
  const b = await json(`/batch/${saved.batch}`);
  assert.equal(b.status, 'done');
  assert.ok(b.items.every((it) => it.status === 'ok' && it.cmp === 'ok'));
  const thumb = await fetch(`${API}/api/batch/${saved.batch}/shot/0?thumb=1`);
  assert.equal(thumb.headers.get('content-type'), 'image/jpeg');
  const before = await fetch(`${API}/api/batch/${saved.after}/shot/0?v=b`);
  assert.equal(before.status, 200, 'the "before" image was copied into the after batch');
  const zip = Buffer.from(await (await fetch(`${API}/api/batch/${saved.batch}/zip`)).arrayBuffer()).toString('latin1');
  assert.ok(zip.includes('/summary.csv') && zip.includes('/diff/'));

  // Performa: summary, report, CSV.
  const perf = await json(`/perf/${saved.perf}`);
  assert.equal(perf.status, 'done');
  assert.ok(perf.items[0].scores.performance >= 0);
  assert.equal((await fetch(`${API}/api/perf/${saved.perf}/report/0`)).status, 200);
  assert.match(await (await fetch(`${API}/api/perf/${saved.perf}/lighthouse.csv`)).text(), /"desktop"/);

  // Site Audit: summary, page detail, CSV, SEO and accessibility results.
  const sc = await json(`/sitecheck/${saved.sitecheck}`);
  assert.equal(sc.status, 'done');
  assert.equal(sc.pages.length, 5);
  assert.equal(sc.seo.duplicates.title.total, 1);
  assert.equal(sc.seo.robots[0].status, 200);
  assert.ok(sc.a11y.rules.some((r) => r.id === 'button-name'));
  assert.ok((await json(`/sitecheck/${saved.sitecheck}/page/0`)).links.links.length > 0);
  assert.match(await (await fetch(`${API}/api/sitecheck/${saved.sitecheck}/links.csv`)).text(), /not_found/);

  // Load test: the same totals and percentiles, CSV.
  const lt = await json(`/loadtest/${saved.loadtest}`);
  assert.equal(lt.total.requests, saved.loadRequests);
  assert.ok(lt.total.p95 > 0 && lt.timeline.length >= 9);
  assert.equal(lt.config.steps[1].headers['x-api-key'], '•••');
  assert.match(await (await fetch(`${API}/api/loadtest/${saved.loadtest}/aggregate.csv`)).text(), /"TOTAL"/);
  const sc2 = await json(`/loadtest/${saved.scenario}`);
  assert.equal(sc2.mode, 'scenario');
  assert.equal(sc2.verdict.pass, true);
  assert.equal(sc2.config.data.rowCount, 2);
  assert.equal(sc2.iterations.requests, saved.scenarioIterations);
  assert.deepEqual(sc2.log, { lines: sc2.total.requests, responses: sc2.total.requests, few: false }, 'every request is kept');
  const [first] = (await json(`/loadtest/${saved.scenario}/requests?step=1`)).rows;
  const login = await json(`/loadtest/${saved.scenario}/sample/${first.n}`);
  assert.deepEqual([login.step, login.user, login.ms], [1, first.user, first.ms]);
  assert.match(login.response.body, /Welcome/, 'with its response');
  assert.match(login.request.body, /password=•••$/);
  assert.match(await (await fetch(`${API}/api/loadtest/${saved.scenario}/aggregate.csv`)).text(), /"Scenario iteration"/);

  // Before / after across the restart: the saved batch is the "before".
  let again = await json('/batch', { urls: [`http://127.0.0.1:${SITE_PORT}/`], devices: [{ deviceId: 'desktop-1280' }], autoScroll: false, compare: { mode: 'batch', id: saved.batch } });
  for (let i = 0; i < 90 && again.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    again = await json(`/batch/${again.id}`);
  }
  assert.equal(again.items[0].cmp, 'ok', again.items[0].cmpError);

  // Delete for good: gone from the list, the API and the disk; the after batch keeps its "before" image.
  assert.equal((await fetch(`${API}/api/batch/${saved.batch}?purge=1`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${API}/api/batch/${saved.batch}`)).status, 404);
  assert.ok(!(await json('/batches')).batches.some((x) => x.id === saved.batch));
  assert.ok(!fs.existsSync(path.join(dataDir, 'batch', saved.batch)));
  assert.equal((await fetch(`${API}/api/batch/${again.id}/shot/0?v=b`)).status, 200);
  assert.equal((await fetch(`${API}/api/sitecheck/${saved.sitecheck}?purge=1`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${API}/api/sitecheck/${saved.sitecheck}`)).status, 404);
});
