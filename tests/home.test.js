/* Landing page: the rules of the summary (pure), and the page itself in Chromium with a given summary. Also
 * the address field of the Site Audit and Lighthouse, which suggests what was checked before.
 * Run with `npm run test:home`. The summary of real results is checked in smoke.test.js. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { auditHealth, buildOverview, loadHealth, perfHealth, siteOf } from '../server/overview.js';
import { addressOf } from '../public/home.js';

/* ---------- Pure parts ---------- */

test('addresses: a site is its host, what a tester types becomes a full address', () => {
  assert.equal(siteOf('https://www.example.com/a?b'), 'example.com');
  assert.equal(siteOf('http://localhost:3000/'), 'localhost:3000');
  assert.equal(siteOf('nothing'), null);
  assert.equal(addressOf(' staging.example.com/x '), 'https://staging.example.com/x');
  assert.equal(addressOf('localhost:3000'), 'http://localhost:3000/');
  assert.equal(addressOf('http://example.com'), 'http://example.com/');
  for (const bad of ['', 'not a site', 'word', 'javascript:alert(1)', 'file:///c:/x', 'ftp://example.com']) assert.equal(addressOf(bad), null, bad);
});

test('health of one result: only what was checked, a site that does not open, load tests', () => {
  const audit = (over) => ({ pages: [{ status: 'done' }], checks: { links: true }, links: { counts: { fail: 0 } }, ...over });
  assert.deepEqual(auditHealth(audit()), { cells: { links: { level: 'ok', n: 0 } }, unreachable: false });
  assert.equal(auditHealth(audit({ links: { counts: { fail: 2 } } })).cells.links.level, 'fail');
  assert.deepEqual(auditHealth(audit({ pages: [{ status: 'error' }] })), { cells: {}, unreachable: true });
  assert.equal(auditHealth(audit({ pages: [{ status: 'cancelled' }] })).unreachable, false);

  const page = (performance, more) => ({ status: 'done', result: { scores: { performance } }, ...more });
  assert.deepEqual(perfHealth([page(95), page(70)]).cells.lighthouse, { level: 'ok', score: 70, over: 0, drop: 0, total: 2 });
  assert.equal(perfHealth([page(95, { over: ['lcp'] })]).cells.lighthouse.level, 'warn');
  assert.equal(perfHealth([page(95), page(49)]).cells.lighthouse.level, 'fail');
  assert.equal(perfHealth([{ status: 'error' }]).unreachable, true);

  const load = (e) => loadHealth({ status: 'done', verdict: null, p95: 100, failed: [], ...e }).cells.load;
  assert.equal(load({ verdict: 'pass' }).level, 'ok');
  assert.equal(load({}).level, 'info', 'no pass criteria: neither good nor bad');
  assert.deepEqual(load({ status: 'stopped' }), { level: 'fail', p95: 100, failed: ['stopped'] });
  assert.equal(load({ status: 'cancelled', verdict: 'fail' }), undefined, 'a tester stopped it: says nothing');
});

test('summary: the newest result per check counts, a fixed problem is gone, all parts agree', async () => {
  const site = (kind, id, at, more = {}) => ({ kind, id, createdAt: at, status: 'done', site: 'a.test', url: 'https://a.test/', pages: 1, ...more });
  const cell = (level, more) => ({ level, ...more });
  const health = {
    links: { cells: { links: cell('ok', { n: 0 }) } },
    old: { cells: { links: cell('fail', { n: 3 }), security: cell('fail', { score: 40 }) } },
    slow: { cells: { lighthouse: cell('warn', { score: 60, over: 1, drop: 1, total: 2 }) } },
    down: { cells: {}, unreachable: true },
    b1: { cells: { load: cell('fail', { p95: 3000, failed: ['p95'] }) } },
    app2: { cells: {}, level: 'ok' },
    app1: { cells: {}, level: 'fail' },
    run1: { cells: {}, level: 'fail' },
  };
  const read = [];
  const o = await buildOverview(
    [
      site('sitecheck', 'busy', 100, { status: 'running' }),
      site('loadtest', 'b1', 90, { site: 'b.test', url: 'https://b.test' }),
      site('sitecheck', 'links', 80),
      site('sitecheck', 'down', 75, { site: 'c.test', url: 'https://c.test/' }),
      { kind: 'apptest', id: 'app2', createdAt: 70, status: 'done', pkg: 'x', name: 'x.apk', phones: 1, passed: 1 },
      { kind: 'run', id: 'run1', createdAt: 65, status: 'done', testId: 't', name: 'Login', steps: 4, passed: 2 },
      site('perf', 'slow', 60),
      { kind: 'apptest', id: 'app1', createdAt: 50, status: 'done', pkg: 'x', name: 'x.apk', phones: 1, passed: 0 },
      site('sitecheck', 'old', 40),
      site('batch', 'shots', 30, { status: 'cancelled' }),
    ],
    async (e) => (read.push(e.id), health[e.id]),
  );
  const a = o.sites.find((s) => s.site === 'a.test');
  assert.deepEqual(Object.fromEntries(Object.entries(a.cells).map(([k, c]) => [k, c.id])), { links: 'links', lighthouse: 'slow', security: 'old' }, 'each check from its newest result');
  assert.deepEqual(
    o.attention.map((x) => [x.name, x.level, x.why.map((w) => w.code)]),
    [
      ['b.test', 'fail', ['load.p95']],
      ['c.test', 'fail', ['unreachable']],
      ['Login', 'fail', ['run']],
      ['a.test', 'fail', ['security']],
      ['a.test', 'warn', ['over', 'drop']],
    ],
    'worst first, then newest; the three broken links and the app that failed before are fixed',
  );
  assert.deepEqual(o.modules, { sitecheck: { n: 1, bad: 1 }, perf: { n: 2, bad: 1 }, webtest: { n: 0, bad: 0 }, mobile: { n: 2, bad: 1 } });
  assert.deepEqual(o.sites.map((s) => s.site), ['b.test', 'a.test'], 'a site without any result has no row');
  assert.deepEqual(o.recent.map((r) => [r.id, r.level]), [['b1', 'fail'], ['links', 'ok'], ['down', 'fail'], ['app2', 'ok'], ['run1', 'fail']]);
  assert.ok(!read.includes('busy') && !read.includes('shots'));
});

/* ---------- The page ---------- */

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5195;
const API = `http://127.0.0.1:${PORT}`;
let server;
let browser;
let dataDir;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-home-'));
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', DATA_DIR: dataDir }, stdio: 'ignore' });
  browser = await chromium.launch();
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${API}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    const exited = new Promise((r) => server.once('exit', r));
    server.kill();
    await exited;
  }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

async function openHome({ answer, width = 1300, hash = '' } = {}) {
  const page = await (await browser.newContext({ locale: 'en-US', viewport: { width, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (answer) await page.route('**/api/overview', (r) => r.fulfill(answer));
  await page.goto(`${API}/${hash}`);
  return { page, errors };
}

test('the first page of an empty server: the landing page, no live device is started', { timeout: 60_000 }, async () => {
  const { page, errors } = await openHome();
  await page.getByText('No site has been checked yet').first().waitFor();
  assert.equal(await page.locator('.hm-module').count(), 6);
  assert.equal(await page.locator('#live-bar').isVisible(), false);
  assert.equal((await (await fetch(`${API}/api/health`)).json()).sessions, 0);

  await page.fill('#home-url', 'not a site');
  await page.keyboard.press('Enter');
  assert.match(await page.locator('#home-url-error').innerText(), /address of a website/);
  await page.fill('#home-url', 'staging.example.com/x');
  await page.locator('.hm-start').getByRole('button', { name: 'Lighthouse' }).click();
  await page.waitForURL(/#\/perf$/);
  assert.equal(await page.locator('#mod-perf .sc-input').first().inputValue(), 'https://staging.example.com/x');
  await page.locator('.brand').click();
  await page.locator('.hm-modules').waitFor();
  assert.deepEqual(errors, []);
});

test('a filled landing page: every part, languages, a phone, opening a result', { timeout: 60_000 }, async () => {
  const at = Date.now();
  const cell = (kind, id, level, more) => ({ kind, id, at, level, pages: 1, ...more });
  const many = Array.from({ length: 9 }, (_, i) => ({ site: `s${i}.test`, url: `https://s${i}.test/`, at, level: 'ok', cells: { links: cell('sitecheck', 'gone', 'ok', { n: 0 }) } }));
  many[0].cells.load = cell('loadtest', 'l1', 'fail', { p95: 2500, failed: ['p95'] });
  const summary = {
    attention: [{ kind: 'loadtest', id: 'l1', name: 's0.test', at, level: 'fail', why: [{ code: 'load.p95', p95: 2500 }] }],
    sites: many,
    recent: [{ kind: 'sitecheck', id: 'gone', name: '<img src=x onerror=alert(1)>', at, level: 'ok' }],
    running: [{ kind: 'perf', id: 'p1', name: 's1.test', at, progress: { done: 3, total: 10 } }],
    modules: { sitecheck: { n: 9, bad: 0 }, perf: { n: 1, bad: 1 }, mobile: { n: 0, bad: 0 }, api: { collections: 1, requests: 2, environments: 0 } },
    devices: 2,
    history: { days: 30 },
  };
  const { page, errors } = await openHome({ answer: { json: summary }, width: 390 });
  await page.getByText('Load test: p95 2.5 s, over the limit').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('#mod-home').scrollWidth <= innerWidth), 'fits a phone');
  assert.equal(await page.locator('#mod-tabs .mod-tab').last().isVisible(), true, 'the modules can be reached on a phone');
  assert.equal(await page.locator('.hm-recent progress').getAttribute('value'), '3');
  assert.equal(await page.locator('.hm-recent img').count(), 0, 'a name is text, never HTML');
  assert.deepEqual(await page.locator('.hm-module .hm-chip').allInnerTexts(), ['2 devices open', '9 sites, no problems', '1 of 1 site with problems', 'Not used yet', '1 collection, 2 requests']);
  assert.equal(await page.locator('.hm-sites tbody tr').count(), 8);
  await page.getByRole('button', { name: 'Show all (9)' }).click();
  assert.equal(await page.locator('.hm-sites tbody tr').count(), 9);
  await page.locator('[data-lang=id]').click();
  await page.getByText('Load test: p95 2,5 dtk, melewati batas').waitFor();
  assert.equal(await page.locator('.hm').getByText(/home\.|undefined|\{\w+\}/).count(), 0, 'every text is translated');
  await page.locator('[data-key="site/s1.test/seo"]').click();
  await page.waitForURL(/#\/sitecheck$/);
  assert.equal(await page.locator('#mod-sitecheck .sc-input').first().inputValue(), 'https://s1.test/');
  assert.deepEqual(errors, []);
});

test('a server from before the landing page: says so, the modules still open', { timeout: 60_000 }, async () => {
  const { page } = await openHome({ answer: { status: 404, contentType: 'text/html', body: 'Cannot GET /api/overview' } });
  await page.getByText('older version without this overview').waitFor();
  await page.locator('.hm-module').last().click();
  await page.waitForURL(/#\/api$/);
});

test('Mobile App: both tabs draw, each with its icon', { timeout: 60_000 }, async () => {
  const { page, errors } = await openHome({ hash: '#/mobile' });
  const tabs = page.locator('.mb-start button');
  await tabs.nth(1).click();
  await page.locator('#mod-mobile .sc-card h3').first().waitFor();
  assert.equal(await tabs.locator('svg').count(), 2);
  await tabs.nth(0).click();
  assert.deepEqual(errors, []);
});

test('Site Audit and Lighthouse suggest the addresses checked before', { timeout: 60_000 }, async () => {
  const { page, errors } = await openHome();
  const at = Date.now();
  const started = [];
  const history = { days: 30, usedBytes: 0, maxBytes: 1e9 };
  const audit = (start, ago) => ({ id: start, status: 'done', createdAt: at - ago, mode: 'crawl', start, pages: 3, broken: 0 });
  await page.route('**/api/sitechecks', (r) => r.fulfill({ json: { checks: [audit('https://shop.test/', 5000), audit('https://blog.test/news', 9000)], history } }));
  await page.route('**/api/perfs', (r) => r.fulfill({ json: { checks: [{ id: 'p', status: 'done', createdAt: at, start: 'https://shop.test/', pages: 1, profiles: ['mobile'], over: 0, regress: 0 }, { id: 'q', status: 'done', createdAt: at - 20_000, start: 'https://docs.test/a', pages: 1, profiles: ['mobile'], over: 0, regress: 0 }], history } }));
  for (const what of ['sitecheck', 'perf']) {
    await page.route(`**/api/${what}`, (r) => (started.push([what, r.request().postDataJSON()]), r.fulfill({ status: 400, json: { error: 'not in this test' } })));
  }

  await page.goto(`${API}/#/sitecheck`);
  const input = page.getByRole('combobox');
  const options = page.getByRole('option');
  await input.waitFor();
  assert.equal(await options.count(), 0, 'closed until it is asked for');
  await input.click();
  await options.first().waitFor();
  assert.deepEqual(await page.locator('.uf-url').allTextContents(), ['https://shop.test/', 'https://blog.test/news', 'https://docs.test/a'], 'of both kinds of check, newest first');
  assert.match(await options.first().innerText(), /Site Audit, Lighthouse/);

  // Keyboard: Enter takes the marked address, and only the next Enter starts the check.
  await page.keyboard.type('blo');
  assert.deepEqual(await options.locator('mark').allTextContents(), ['blo']);
  await page.keyboard.press('ArrowDown');
  assert.equal(await input.getAttribute('aria-activedescendant'), await options.first().getAttribute('id'));
  await page.keyboard.press('Enter');
  assert.equal(await input.inputValue(), 'https://blog.test/news');
  assert.equal(await options.count(), 0);
  assert.deepEqual(started, []);
  await page.keyboard.press('Enter');
  await page.getByText('not in this test').waitFor();
  assert.deepEqual(started.map(([what, body]) => [what, body.urls]), [['sitecheck', ['https://blog.test/news']]]);

  // The field still holds the last address: a click shows all of them. Esc closes, nothing fits: no list.
  await input.click();
  assert.equal(await options.count(), 3);
  await page.keyboard.press('Escape');
  assert.equal(await options.count(), 0);
  await input.fill('zzz');
  assert.equal(await options.count(), 0);
  assert.equal(await input.getAttribute('aria-expanded'), 'false');

  // A sitemap belongs to a site, not to a page.
  await page.getByRole('button', { name: 'Sitemap' }).click();
  await input.click();
  assert.deepEqual(await page.locator('.uf-url').allTextContents(), ['https://shop.test', 'https://blog.test', 'https://docs.test']);

  // Mouse, in Lighthouse: the comparison with the earlier measurement of that site is offered at once.
  await page.goto(`${API}/#/perf`);
  await page.locator('#mod-perf .sc-input').click();
  await page.locator('#mod-perf').getByRole('option', { name: /docs/ }).click();
  assert.equal(await page.locator('#mod-perf .sc-input').inputValue(), 'https://docs.test/a');
  assert.equal(await page.locator('#mod-perf .pf-field select').isVisible(), true);
  assert.equal(started.length, 1, 'picking an address starts nothing');
  assert.deepEqual(errors, []);
});
