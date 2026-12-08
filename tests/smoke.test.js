/* Smoke tests: start the real server on a spare port, open devices on a local test site in all three
 * engines and run the main features end to end. Needs the Playwright browsers
 * (`npm run setup:browsers`). Takes about a minute. Run with `npm run test:smoke`. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5300 + Math.floor(Math.random() * 400);
const API = `http://127.0.0.1:${PORT}`;
let site; // local test site
let SITE_PORT;
let server;
let batchDir;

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
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', BATCH_DIR: batchDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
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
    if (isBinary) return void dev.frames++;
    const msg = JSON.parse(data.toString());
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
