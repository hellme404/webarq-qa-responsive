/* Smoke tests: start the real server on a spare port, open devices on a local test site in all three
 * engines and run the main features end to end, including recovery after a browser or a tab
 * crashes (by killing the real processes), a Lighthouse run behind Basic Auth, and the security
 * header and broken link checks (on a device and as a whole-site crawl). Needs the Playwright browsers (`npm run setup:browsers`). Takes
 * about two minutes.
 * Run with `npm run test:smoke`. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../server/perf.js';
import WebSocket from 'ws';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5300 + Math.floor(Math.random() * 400);
const API = `http://127.0.0.1:${PORT}`;
let site; // local test site
let SITE_PORT;
let server;
let batchDir;
const PRIVATE_AUTH = { username: 'qa', password: 'smoke-secret' };
let privateHits = 0; // authorized requests for /private
let logoutHits = 0; // nothing may ever request /logout
const echoed = []; // bodies and content types of POST /api/echo (load test)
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
      if (req.url === '/robots.txt') return res.end(`User-agent: *\nSitemap: ${host}/sitemap_index.xml\n`);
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
      if (req.url === '/hop1') return res.writeHead(302, { location: '/hop2' }).end();
      if (req.url === '/hop2') return res.writeHead(301, { location: '/about' }).end();
      if (req.url === '/links') {
        res.writeHead(200, { 'content-type': 'text/html', server: 'Apache/2.4.41 (Ubuntu)', 'set-cookie': 'laravel_session=1; Path=/', 'x-frame-options': 'DENY' });
        return res.end(`<!doctype html><html lang="en"><head><title>Links</title></head><body>
<a href="/about">About</a> <a href="/gone">Gone</a> <a href="/hop1">Chain</a> <a href="#nowhere">Anchor</a> <a href="#s1">Fine</a>
<a href="http://localhost:${SITE_PORT}/about">Staging</a> <a href="/logout">Log out</a> <img src="/missing.png" alt=""><section id="s1"></section>
<script>const a = document.createElement('a'); a.href = '/gone'; a.textContent = 'Added by a script'; document.body.append(a);
const b = document.createElement('a'); b.href = '/from-script'; b.textContent = 'x'; document.body.append(b);</script></body></html>`);
      }
      if (req.url === '/missing.png') return res.writeHead(404).end();
      // A page that blocks the main thread for 1.2 s after it first paints: TBT far over the 200 ms limit.
      if (req.url === '/slow') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><html lang="en"><head><title>Slow</title><meta name="viewport" content="width=device-width"></head><body><h1>Slow page</h1><script>setTimeout(() => { const t = Date.now(); while (Date.now() - t < 1200) {} }, 300);</script></body></html>');
      res.setHeader('content-type', 'text/html');
      res.end(PAGE(req.url === '/' ? 'Smoke home' : `Smoke ${req.url}`));
    });
    site.listen(0, '127.0.0.1', () => {
      SITE_PORT = site.address().port;
      resolve();
    });
  });
}

/* ---------- Server ---------- */

async function startServer() {
  batchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-test-'));
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', BATCH_DIR: batchDir, PERF_DIR: path.join(batchDir, 'perf') },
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

before(async () => {
  await startSite();
  await startServer();
});

after(async () => {
  server?.kill('SIGTERM');
  await new Promise((r) => (server ? server.once('exit', r) : r()));
  site?.close();
  fs.rmSync(batchDir, { recursive: true, force: true });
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
  // The limits are fixed: limits sent by a client are ignored.
  const a = await finish(await json('/perf', { urls: [url, `http://127.0.0.1:${SITE_PORT}/slow`, `http://127.0.0.1:${SITE_PORT}/gone`], profiles: ['desktop'], devices: { desktop: 'desktop-1280' }, budget: { lcp: 0 }, limits: { lcp: 0 } }));
  assert.equal(a.status, 'done');
  const [ok, slow, gone] = a.items;
  assert.equal(ok.status, 'done', ok.error);
  assert.ok(CATEGORIES.every((c) => ok.scores[c] >= 0 && ok.scores[c] <= 100), JSON.stringify(ok.scores));
  assert.ok(ok.metrics.lcp > 0);
  assert.deepEqual(ok.over, [], JSON.stringify(ok.metrics));
  assert.equal(a.limits.lcp, 2500);
  assert.equal(slow.status, 'done', slow.error);
  assert.ok(slow.over.some((o) => o.id === 'tbt' && o.value > 200 && o.limit === 200), JSON.stringify([slow.over, slow.metrics]));
  assert.equal(gone.status, 'error', 'a 404 page is not measured');
  assert.match(gone.error, /404/);
  assert.equal(a.devices.desktop.name, 'Small Laptop');

  const b = await finish(await json('/perf', { urls: [url], profiles: ['desktop'], compareWith: a.id }));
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

test('load test: GET and POST, per URL and per second, CSV, guards', { timeout: 120_000 }, async () => {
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
  assert.equal(j.config.requests[1].headers['x-api-key'], '•••', 'secret headers are not shown back');
  assert.equal(logoutHits, 0);
  const ep = await (await fetch(`${API}/api/loadtest/${j.id}/endpoints.csv`)).text();
  assert.ok(ep.includes(`"POST","${origin}/api/echo"`) && ep.includes('"TOTAL"'), ep);
  const tl = await fetch(`${API}/api/loadtest/${j.id}/timeline.csv`);
  assert.match(tl.headers.get('content-disposition'), /loadtest_127\.0\.0\.1_.*_timeline\.csv/);
  assert.equal((await json('/loadtests')).tests[0].id, j.id);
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

test('security & link module: crawl a site', { timeout: 120_000 }, async () => {
  const origin = `http://127.0.0.1:${SITE_PORT}`;
  let j = await json('/sitecheck', { mode: 'crawl', start: `${origin}/links`, maxPages: 20, deviceId: 'iphone-16' });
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
  assert.ok((await json('/sitechecks')).checks.some((c) => c.id === j.id));
});

/* ---------- Batch + comparison ---------- */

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
  let after = await json('/batch', { urls: [`http://127.0.0.1:${SITE_PORT}/`], devices: [{ deviceId: 'desktop-1280' }], autoScroll: false, compare: { mode: 'batch', id: b.id } });
  for (let i = 0; i < 90 && after.status === 'running'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    after = await json(`/batch/${after.id}`);
  }
  assert.equal(after.items[0].cmp, 'ok', after.items[0].cmpError);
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
