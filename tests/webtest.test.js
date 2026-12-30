/* Web Tests: record on a live device over the same socket the page uses, play back in all three engines,
 * and what a failing test says. Needs the Playwright browsers. Run with `npm run test:web`. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { chromium, firefox, webkit } from 'playwright';
import { cleanStep, cleanWebSteps, mergeStep, secretNames, webAddress } from '../public/webtest-steps.js';
import { installToolkit } from '../server/webtest-page.js';
import { createFilm } from '../server/webtest-film.js';
import { redactor } from '../server/webtest-play.js';
import { PACE, frameAt, sceneAt, startOfStep, timeline } from '../public/webtest-timeline.js';
import { startShop } from './webtest-site.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5700 + Math.floor(Math.random() * 250);
const API = `http://127.0.0.1:${PORT}/api`;
const PASSWORD = 'shop-pass-1';
let shop;
let server;
let dataDir;
let log = '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(url, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = await res.json();
  return { ...data, status: res.status, data };
}

function startServer() {
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, QA_AUTH: '' } });
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => fetch(`${API}/health`).then(() => (clearInterval(t), resolve()), () => {}), 150);
    setTimeout(() => (clearInterval(t), reject(new Error(`server did not start:\n${log}`))), 20_000).unref();
  });
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-webtest-'));
  [shop] = await Promise.all([startShop(), startServer()]);
});
after(async () => {
  server?.kill();
  shop?.close();
  await sleep(300);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/** A live device that records, driven the way the page drives it: by points on the picture. */
async function recorder(deviceId, url, engine) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const r = { ws, steps: [{ type: 'goto', url }], notes: [], options: null, picks: [], loaded: 0, url: '', touch: false };
  ws.on('message', (d, bin) => {
    if (bin) return;
    const m = JSON.parse(d);
    if (m.t === 'ready') r.touch = m.device.hasTouch;
    if (m.t === 'loaded') r.loaded++;
    if (m.t === 'url') r.url = m.url;
    if (m.t !== 'rec') return;
    if (m.step) r.steps = mergeStep(r.steps, m.step);
    if (m.note) r.notes.push(m.note);
    if (m.options) r.options = m.options;
    if ('pick' in m) r.picks.push(m.pick || {});
  });
  await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
  const send = (m) => ws.send(JSON.stringify(m));
  r.until = async (fn, what, seconds = 20) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
      const v = fn();
      if (v) return v;
      await sleep(100);
    }
    throw new Error(`waited for ${what}; steps: ${JSON.stringify(r.steps.map((s) => [s.type, s.sel?.label, s.value]))}\n${log.slice(-800)}`);
  };
  send({ t: 'start', deviceId, engine, url, record: true });
  await r.until(() => r.loaded, 'the page');
  // Where something is comes from the page itself, through the message that also picks an element to check.
  r.look = async (points) => {
    r.picks = [];
    for (const [x, y] of points) send({ t: 'rec_pick', x, y });
    return r.until(() => r.picks.length === points.length && r.picks, 'the elements', 60);
  };
  r.seek = async (label, kind, n) => {
    const points = [];
    for (let y = 8; y < 600; y += 16) for (let x = 30; x < 380; x += 25) points.push([x, y]);
    for (let tries = 0; tries < 6; tries++) {
      const p = (await r.look(points)).filter((q) => q.sel?.label === label && (!kind || q.sel.kind === kind) && (n === undefined || q.sel.any[0].n === n))[0];
      if (p) return { x: p.rect.x + p.rect.w / 2, y: p.rect.y + p.rect.h / 2 };
      await sleep(200);
    }
    throw new Error(`${label} is not on the page`);
  };
  r.click = async (label, kind, n) => {
    const at = await r.seek(label, kind, n);
    if (r.touch) send({ t: 'tap', ...at });
    else for (const a of ['move', 'down', 'up']) send({ t: 'mouse', a, ...at, button: 'left' });
  };
  r.type = (text) => [...text].forEach((key) => send({ t: 'key', a: 'type', key }));
  r.key = (key) => ['down', 'up'].forEach((a) => send({ t: 'key', a, key }));
  r.send = send;
  r.close = () => ws.close();
  return r;
}

const brief = (steps) => steps.map((s) => [s.type, s.sel?.label ?? s.url?.replace(shop.url, '') ?? s.text ?? '', s.secret ? `secret:${s.secret}` : s.label ?? s.value ?? s.key ?? ''].filter(Boolean).join(' | '));

async function save(name, steps) {
  const t = await api('/webtest/tests', { method: 'POST', body: { name, steps } });
  assert.equal(t.status, 200, JSON.stringify(t.data));
  return t;
}
async function play(testId, devices, extra = {}) {
  const started = await api('/webtest/runs', { method: 'POST', body: { testId, devices: devices.map(([deviceId, engine]) => ({ deviceId, engine })), timeoutSec: 5, ...extra } });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  for (;;) {
    const run = await api(`/webtest/runs/${started.id}`);
    if (run.data.status !== 'running') return run.data;
    await sleep(200);
  }
}
const why = (run) => JSON.stringify(run.devices.map((d) => [d.name, d.engine, d.status, d.error, d.results.at(-1)]));
const css = (value, label = value) => ({ label, kind: 'button', any: [{ by: 'css', value, n: 0, of: 1 }] });
const named = (role, value) => ({ label: value, kind: role, any: [{ by: 'name', role, value, n: 0, of: 1 }] });

let loginTest;
let orderSteps;

test('step rules: nothing incomplete, no password, one step per field', () => {
  const sel = css('#a');
  assert.equal(cleanStep({ type: 'click' }), null);
  assert.equal(cleanStep({ type: 'goto', url: 'javascript:alert(1)' }), null);
  assert.equal(cleanStep({ type: 'goto', url: 'https://user:pw@shop.test/' }).url, 'https://shop.test/');
  assert.deepEqual(cleanStep({ type: 'fill', sel, secret: 'Password', value: 'never' }), { type: 'fill', sel, secret: 'Password' });
  assert.equal(cleanStep({ type: 'key', key: 'F12' }), null);
  assert.equal(cleanWebSteps([{ type: 'see', text: '  a  b ' }, { type: 'eval', code: 'x' }]).length, 1);
  assert.deepEqual(secretNames([{ secret: 'Password' }, { secret: 'Password' }, {}]), ['Password']);
  assert.equal(webAddress('shop.test/a'), 'https://shop.test/a');
  let steps = mergeStep([], { type: 'click', sel, el: 'p.1' });
  for (const value of ['r', 're', 'red']) steps = mergeStep(steps, { type: 'fill', sel, el: 'p.1', value });
  assert.deepEqual(steps.map((s) => [s.type, s.value]), [['fill', 'red']]);
  steps = mergeStep(steps, { type: 'click', sel, el: 'p.2' });
  assert.equal(steps.length, 2);
});

for (const [device, engine] of [['desktop-1366', 'chromium'], ['iphone-15', 'webkit'], ['desktop-1366', 'firefox']])
  test(`record a login on ${device} (${engine}): the password never leaves the page`, { timeout: 90_000 }, async () => {
    const r = await recorder(device, `${shop.url}/login`, engine);
    try {
      await r.click('Email', 'field');
      r.type('ana@shop.test');
      await r.until(() => r.steps.at(-1).value === 'ana@shop.test', 'the email');
      await r.click('Password', 'field');
      r.type(PASSWORD);
      await r.until(() => r.steps.at(-1).secret, 'the password step');
      await sleep(400);
      const logins = shop.logins.length;
      await r.click('Log in', 'button');
      await r.until(() => shop.logins.length > logins && /account/.test(r.url), 'the login');
      assert.equal(shop.logins.at(-1).password, PASSWORD, 'typed on the page');
      await sleep(300);
      assert.deepEqual(brief(r.steps), ['goto | /login', 'fill | Email | ana@shop.test', 'fill | Password | secret:Password', 'click | Log in']);
      assert.ok(!JSON.stringify(r.steps).includes(PASSWORD));
      if (engine === 'chromium') loginTest = await save('Login', [...r.steps, { type: 'see', text: 'hello ana' }, { type: 'url', value: '/account' }, { type: 'gone', text: 'Wrong password' }]);
    } finally {
      r.close();
    }
  });

for (const [device, engine] of [['desktop-1366', 'chromium'], ['pixel-8', 'chromium'], ['iphone-15', 'webkit']])
  test(`record an order on ${device} (${engine}): suggestions, choices, a dialog, a new tab`, { timeout: 120_000 }, async () => {
    const r = await recorder(device, `${shop.url}/order`, engine);
    try {
      await r.click('Search', 'field');
      r.type('red');
      await r.until(() => r.steps.at(-1).value === 'red', 'the search');
      await sleep(500);
      await r.click('Red shoes');
      await r.until(() => r.steps.at(-1).sel.label === 'Red shoes', 'the suggestion');
      for (const [label, option, value] of [['Province', 'West Java', '32'], ['City', 'Bandung', '3273']]) {
        r.options = null;
        await r.click(label, 'field');
        await r.until(() => r.options?.options.some((o) => o.text === option), `the options of ${label}`);
        assert.equal(r.options.label, label);
        r.send({ t: 'rec_select', value });
        await r.until(() => r.steps.at(-1).type === 'select' && r.steps.at(-1).label === option, option);
        await sleep(700);
      }
      await r.click('Plain area');
      await r.until(() => r.steps.at(-1).sel.label === 'Plain area', 'the plain area');
      await r.click('Order now');
      await r.until(() => r.steps.at(-1).sel.label === 'Order now', 'the order');
      await sleep(200);
      await r.click('Close', 'button');
      await r.click('Terms', 'link');
      await r.until(() => /about/.test(r.url), 'the new tab in the same one');
      await sleep(200);
      assert.deepEqual(brief(r.steps), ['goto | /order', 'fill | Search | red', 'click | Red shoes', 'select | Province | West Java', 'select | City | Bandung', 'click | Plain area', 'click | Order now', 'click | Close', 'click | Terms']);
      if (device === 'pixel-8') orderSteps = r.steps;
    } finally {
      r.close();
    }
  });

test('play a recorded login on five devices in three engines', { timeout: 120_000 }, async () => {
  const devices = [['desktop-1366', 'chromium'], ['desktop-1366', 'firefox'], ['desktop-1440', 'webkit'], ['iphone-15', 'webkit'], ['pixel-8', 'chromium']];
  const refused = await api('/webtest/runs', { method: 'POST', body: { testId: loginTest.id, devices: [{ deviceId: 'pixel-8' }] } });
  assert.deepEqual([refused.status, refused.code], [400, 'wt_secret_missing']);
  const run = await play(loginTest.id, devices, { secrets: { Password: PASSWORD } });
  assert.equal(run.pass, true, why(run));
  assert.ok(run.devices.every((d) => d.results.length === 7 && d.results.every((x) => x.ok && x.shot && !x.note)), why(run));
  const shot = await fetch(`${API}/webtest/runs/${run.id}/shot/3/3`);
  assert.equal(shot.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(`${API}/webtest/runs/${run.id}/shot/9/9`)).status, 404);
  // Nowhere on disk: not in the test, not in the result.
  const files = fs.readdirSync(dataDir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /json/.test(f.name));
  const { gunzipSync } = await import('node:zlib');
  for (const f of files) {
    const raw = fs.readFileSync(path.join(f.parentPath, f.name));
    assert.ok(!(f.name.endsWith('.gz') ? gunzipSync(raw) : raw).toString().includes(PASSWORD), f.name);
  }
  const wrong = await play(loginTest.id, [['desktop-1366', 'chromium']], { secrets: { Password: 'nope' } });
  assert.deepEqual([wrong.pass, wrong.devices[0].results.at(-1).code, wrong.devices[0].results.length], [false, 'no_text', 5]);
});

test('play an order recorded on a phone on other devices', { timeout: 120_000 }, async () => {
  const t = await save('Order', [...orderSteps.slice(0, 7), { type: 'see', text: 'order received' }, { type: 'see', text: 'Bandung' }, { type: 'see', text: 'Plain clicked' }, ...orderSteps.slice(7), { type: 'shown', sel: css('h1') }, { type: 'gone', text: 'Order received' }]);
  const run = await play(t.id, [['pixel-8', 'chromium'], ['iphone-15', 'webkit'], ['desktop-1366', 'chromium'], ['desktop-1366', 'firefox']]);
  assert.equal(run.pass, true, why(run));
});

test('the right one of several, a menu under the mouse, and a menu that is closed on a phone', { timeout: 120_000 }, async () => {
  const r = await recorder('desktop-1366', `${shop.url}/products`, 'chromium');
  let steps;
  try {
    await r.click('Add', 'button', 1); // the second of three
    await r.until(() => r.steps.length === 2, 'the click');
    const more = await r.seek('More', 'link');
    r.send({ t: 'mouse', a: 'move', ...more });
    await sleep(200);
    await r.click('About us', 'link');
    await r.until(() => /about/.test(r.url), 'About');
    steps = r.steps;
  } finally {
    r.close();
  }
  const t = await save('Second', [...steps.slice(0, 2), { type: 'see', text: 'In cart: Shoes' }, steps[2], { type: 'url', value: '/about' }]);
  const run = await play(t.id, [['desktop-1366', 'chromium'], ['desktop-1366', 'firefox'], ['pixel-8', 'chromium']]);
  assert.deepEqual(run.devices.map((d) => d.status), ['pass', 'pass', 'fail'], why(run));
  assert.deepEqual([run.devices[2].results.length, run.devices[2].results.at(-1).code], [4, 'hidden']);
});

test('a menu next to the screen on a phone is opened first, but not for a check', { timeout: 90_000 }, async () => {
  const go = { type: 'goto', url: `${shop.url}/drawer` };
  const devices = [['pixel-8', 'chromium'], ['iphone-15', 'webkit'], ['desktop-1366', 'chromium']];
  const find = named('field', 'Find');
  const [use, text, seen] = await Promise.all([
    save('Drawer', [go, { type: 'fill', sel: find, value: 'socks' }, { type: 'click', sel: named('button', 'Go') }, { type: 'see', text: 'Found: socks' }, { type: 'click', sel: named('link', 'Our story') }, { type: 'url', value: '/about' }]),
    save('Text in the drawer', [go, { type: 'see', text: 'Company' }]),
    save('Field in the drawer', [go, { type: 'shown', sel: find }]),
  ]);
  const run = await play(use.id, devices);
  assert.equal(run.pass, true, why(run));
  const notes = (d) => d.results.map((x) => (x.note ? `${x.note}:${x.menu}` : ''));
  assert.deepEqual(notes(run.devices[0]), ['', 'menu:≡ All', '', '', 'menu:≡ All', '']);
  assert.deepEqual(notes(run.devices[1]), notes(run.devices[0]));
  assert.deepEqual(notes(run.devices[2]), ['', '', '', '', 'menu:Company', '']);
  const [a, b] = await Promise.all([play(text.id, devices), play(seen.id, devices)]);
  assert.deepEqual([a, b].map((r) => r.devices.map((d) => d.results.at(-1).code ?? 'ok')), [['no_text', 'no_text', 'ok'], ['hidden', 'hidden', 'ok']]);
});

test('a step the website hides on a phone: skipped only when the test allows it, and only when it is there', { timeout: 90_000 }, async () => {
  const devices = [['pixel-8', 'chromium'], ['iphone-15', 'webkit'], ['desktop-1366', 'chromium']];
  const steps = (name, maySkip) => [{ type: 'goto', url: `${shop.url}/related` }, { type: 'click', sel: named('link', name), maySkip }, { type: 'shown', sel: css('h1'), maySkip }];
  const [strict, allowed, gone] = await Promise.all([save('Strict', steps('Fourth')), save('Allowed', steps('Fourth', true)), save('Gone', steps('Fifth', true))]);
  assert.deepEqual((await api(`/webtest/tests/${allowed.id}`)).steps.map((s) => s.maySkip), [undefined, true, undefined], 'a check is never skipped');
  const [a, b] = await Promise.all([play(strict.id, devices), play(allowed.id, devices)]);
  assert.deepEqual(a.devices.map((d) => d.results.at(-1).code ?? 'ok'), ['hidden', 'hidden', 'ok'], why(a));
  assert.equal(b.pass, true, why(b));
  assert.deepEqual(b.devices.map((d) => Boolean(d.results[1].skipped)), [true, true, false]);
  const c = await play(gone.id, devices.slice(0, 1));
  assert.equal(c.devices[0].results.at(-1).code, 'not_found');

  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1400, height: 900 } })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${API.replace('/api', '')}/#/webtest`);
    await page.locator('.wt-runs .sc-hist-open', { hasText: 'Strict' }).click();
    await page.getByRole('button', { name: 'Skip it where it is hidden' }).click();
    await page.getByText('step 2 is skipped on screens that hide it').waitFor();
    assert.equal((await api(`/webtest/tests/${strict.id}`)).steps[1].maySkip, true);
    await page.locator('.wt-runs .sc-hist-open', { hasText: 'Allowed' }).click();
    await page.getByText('Passed on 3 of 3 devices · steps skipped on 2 devices').waitFor();
    assert.match(await page.locator('.wt-tab').first().innerText(), /passed · 2 of 3 steps · 1 skipped/);
    // Taken back in the editor.
    await page.locator('.wt-tests li', { hasText: 'Strict' }).getByRole('button', { name: 'Edit' }).click();
    const row = page.locator('.wt-steps li').nth(1);
    await row.getByText('may be skipped where it is hidden').waitFor();
    await row.getByRole('button', { name: 'Change' }).click();
    await row.getByText('May be skipped on screens').click();
    await row.getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Save test' }).click();
    await page.locator('.wt-tests li', { hasText: 'Strict' }).waitFor();
    assert.equal((await api(`/webtest/tests/${strict.id}`)).steps[1].maySkip, undefined);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('what a failing step says', { timeout: 120_000 }, async () => {
  const go = (p) => ({ type: 'goto', url: `${shop.url}${p}` });
  const cases = {
    covered: [go('/covered'), { type: 'click', sel: named('button', 'Pay') }],
    not_found: [go('/'), { type: 'click', sel: named('button', 'Nowhere') }],
    no_text: [go('/'), { type: 'see', text: 'Goodbye' }],
    still_text: [go('/'), { type: 'gone', text: 'Prices from Rp 10.000' }],
    other_url: [go('/'), { type: 'url', value: '/order' }],
    http: [go('/fail')],
    no_option: [go('/order'), { type: 'select', sel: css('[name=city]'), value: '1', label: 'Nowhere' }],
    open_failed: [{ type: 'goto', url: 'http://127.0.0.1:9/' }],
  };
  const results = await Promise.all(Object.entries(cases).map(async ([code, steps], i) => {
    const t = await save(code, steps);
    await sleep(Math.floor(i / 2) * 50);
    // Two runs at a time are allowed: wait for a place.
    for (;;) {
      const res = await api('/webtest/runs', { method: 'POST', body: { testId: t.id, devices: [{ deviceId: 'desktop-1366' }], timeoutSec: 5 } });
      if (res.status === 200) {
        let run;
        do {
          await sleep(200);
          run = (await api(`/webtest/runs/${res.id}`)).data;
        } while (run.status === 'running');
        return [code, run.devices[0].results.at(-1)?.code];
      }
      assert.equal(res.code, 'wt_busy');
      await sleep(300);
    }
  }));
  for (const [wanted, got] of results) assert.equal(got, wanted);
});

test('a film: every step stays long enough, waits are cut short, clicks are pointed out', () => {
  const frames = [[300, 10], [900, 10], [1000, 10], [1350, 10], [12_000, 10]];
  const mark = { t: 1300, x: 0.1, y: 0.1, w: 0.2, h: 0.1 };
  const line = timeline([{ at: 100, ms: 800 }, { at: 1000, ms: 500, marks: [mark] }, { at: 1600, ms: 60_000 }, { at: 62_000, ms: 10_400 }, { ms: 0 }], frames, (i) => i === 2);
  const len = (step) => line.parts.filter((p) => p.step === step).reduce((n, p) => n + p.len, 0);
  assert.equal(len(0), PACE.step, 'opened in 0.7 s');
  assert.equal(len(1), 600 + PACE.mark);
  assert.equal(len(2), PACE.manual, 'a minute by hand');
  assert.equal(len(3), PACE.still, 'nothing changed in ten seconds');
  assert.equal(line.total, [0, 1, 2, 3].reduce((n, i) => n + len(i), 0), 'a step that never began is not in it');
  const click = line.parts.find((p) => p.mark);
  assert.deepEqual(sceneAt(line, click.at + 100), { t: 1300, step: 1, mark });
  assert.equal(sceneAt(line, startOfStep(line, 1)).step, 1);
  assert.equal(sceneAt(line, line.total + 5).step, 3);
  assert.deepEqual([0, 300, 899, 900, 99_999].map((t) => frameAt(frames, t)), [0, 0, 0, 1, 4]);
});

test('a film keeps no picture from around the time a secret could be read', { timeout: 20_000 }, async () => {
  const file = path.join(dataDir, 'secret.film');
  const still = path.join(dataDir, 'dots.jpg');
  fs.writeFileSync(still, 'dots');
  const began = Date.now();
  let seen = null; // what the page shows: null before a secret was typed
  let give;
  const page = { screencast: { start: async (o) => (give = (s) => o.onFrame({ data: Buffer.from(s), timestamp: Date.now() })), stop: async () => {} } };
  const film = createFilm({ file, began, look: () => (seen === null ? null : Promise.resolve(!seen)) });
  await film.start(page, { width: 100, height: 100 }, 1);
  give('before');
  await sleep(300);
  film.hush();
  seen = true;
  give('1234');
  await sleep(300);
  give('123456');
  await film.mark(still);
  seen = false;
  give('late 123456'); // taken before the page went on, handed over after
  await sleep(200);
  await sleep(600);
  give('after');
  await sleep(300);
  give('after'); // the same picture again
  const { frames } = await film.end();
  assert.equal(fs.readFileSync(file, 'utf8'), 'beforedotsafter');
  assert.deepEqual(frames.map((f) => f[1]), [6, 4, 5]);
});

test('a film of every device, also when it fails, and with a secret on the page', { timeout: 90_000 }, async () => {
  const go = (p) => ({ type: 'goto', url: `${shop.url}${p}` });
  const t = await save('Film', [go('/eye'), { type: 'click', sel: named('button', 'Show') }, { type: 'fill', sel: css('[name=password]', 'Password'), secret: 'Password' }, { type: 'click', sel: named('button', 'Go') }, { type: 'see', text: 'Mirror' }, go('/products'), { type: 'click', sel: { ...named('button', 'Add'), any: [{ by: 'name', role: 'button', value: 'Add', n: 1, of: 3 }] } }, { type: 'see', text: 'never there' }]);
  const run = await play(t.id, [['desktop-1366', 'chromium'], ['desktop-1366', 'firefox'], ['iphone-15', 'webkit']], { secrets: { Password: PASSWORD } });
  for (const [k, d] of run.devices.entries()) {
    assert.equal(d.results.at(-1).code, 'no_text', why(run));
    const res = await fetch(`${API}/webtest/runs/${run.id}/film/${k}`);
    const all = Buffer.from(await res.arrayBuffer());
    assert.equal(d.film.frames.reduce((n, f) => n + f[1], 0), all.length);
    let at = 0;
    for (const [, length] of d.film.frames) {
      assert.equal(all.readUInt16BE(at), 0xffd8, 'each one is a JPEG');
      at += length;
    }
    assert.ok(d.results[6].marks[0].w > 0, 'where the click landed');
    // Between typing the password in plain letters and leaving the page that repeats it: only the pictures with dots.
    const [from, to] = [d.results[2].marks[0].t, d.results[5].at];
    const stills = [2, 3, 4].map((i) => fs.readFileSync(path.join(dataDir, 'webtest', run.id, `${k}-${i}.jpg`)));
    at = 0;
    for (const [time, length] of d.film.frames) {
      if (time > from + 20 && time < to) assert.ok(stills.some((s) => s.equals(all.subarray(at, at + length))), `${d.engine}: a picture at ${time} of ${from}–${to}`);
      at += length;
    }
    assert.ok(d.film.frames.some((f) => f[0] >= to), 'it goes on after that');
  }
  assert.equal((await fetch(`${API}/webtest/runs/${run.id}/film/7`)).status, 404);
});

test('a secret is taken out of texts, plain or encoded, before they are cut', () => {
  const say = redactor({ Password: 'p@ss w/"1"é', Pin: '12' });
  const url = `http://x/?${new URLSearchParams({ a: 'p@ss w/"1"é' })}`;
  assert.equal(say(url), 'http://x/?a=•••');
  assert.equal(say(`x ${encodeURIComponent('p@ss w/"1"é')} 12`), 'x ••• 12');
  assert.equal(say('<input value="p@ss w/&quot;1&quot;é">'), '<input value="•••">');
  assert.equal(say('0123 p@ss w/"1"é', 9), '0123 •••');
  assert.equal(redactor({})('a.b', 2), 'a.');
});

test('a secret in a screenshot: dots in every engine, and the page is put back', { timeout: 60_000 }, async () => {
  await Promise.all(Object.entries({ chromium, firefox, webkit }).map(async ([name, engine]) => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 400, height: 200 } });
      await page.addInitScript(installToolkit);
      await page.goto(shop.url);
      const picture = async (card, mask) => {
        await page.evaluate((c) => (document.body.innerHTML = `<input id="c" value="${c}" style="font:20px monospace"><p style="font:20px monospace">Card ${c}</p>`), card);
        if (mask) assert.equal(await page.evaluate((s) => window.__wqaT.mask([s]), card.replaceAll(' ', '')), 2, name);
        const shot = (await page.screenshot()).toString('base64');
        await page.evaluate(() => window.__wqaT.unmask());
        return [shot, (await page.screenshot()).toString('base64')];
      };
      const [a, back] = await picture('4111 1111', true);
      const [b] = await picture('5299 8637', true);
      const [plain] = await picture('4111 1111', false);
      assert.ok(a !== plain && back === plain, `${name}: dots only during the screenshot`);
      assert.ok(a === b, `${name}: the picture does not depend on the number`);
    } finally {
      await browser.close();
    }
  }));
});

test('a password after the eye button: not recorded, and in no text of the result', { timeout: 90_000 }, async () => {
  const r = await recorder('desktop-1366', `${shop.url}/eye`, 'chromium');
  let steps;
  try {
    await r.click('Show', 'button');
    await r.click('Password', 'field');
    r.type(PASSWORD);
    await r.until(() => r.steps.at(-1).secret, 'the password step');
    await sleep(300);
    await r.click('Go', 'button');
    await r.until(() => /mirror/.test(r.url), 'the next page');
    steps = r.steps;
  } finally {
    r.close();
  }
  assert.deepEqual(brief(steps), ['goto | /eye', 'click | Show', 'fill | Password | secret:Password', 'click | Go']);
  assert.ok(!JSON.stringify(steps).includes(PASSWORD));
  const t = await save('Eye', [...steps, { type: 'see', text: 'You typed' }, { type: 'url', value: '/account' }]);
  const run = await play(t.id, [['desktop-1366', 'chromium'], ['desktop-1366', 'firefox']], { secrets: { Password: PASSWORD } });
  for (const d of run.devices) {
    assert.deepEqual(d.results.map((x) => x.ok), [true, true, true, true, true, false], why(run));
    assert.match(d.results.at(-1).params.url, /mirror\?password=•••$/);
    assert.match(d.errors[0].text, /bad password •••/);
    assert.match(d.failures[0].url, /password=•••$/);
    assert.ok(d.results.every((x) => x.shot), 'every step has its picture');
  }
  assert.ok(!JSON.stringify(run).includes(PASSWORD));
});

test('checks that must not pass by accident', { timeout: 90_000 }, async () => {
  const go = { type: 'goto', url: `${shop.url}/fade` };
  const thanks = { label: 'Thank you', kind: 'element', any: [{ by: 'text', value: 'Thank you', n: 0, of: 1 }, { by: 'path', value: 'body > main > h1', n: 0, of: 1 }] };
  const last = async (...steps) => (await play((await save('Check', [go, ...steps])).id, [['desktop-1366', 'chromium']])).devices[0].results.at(-1);
  const third = { ...named('button', 'Delete'), any: [{ ...named('button', 'Delete').any[0], n: 2, of: 3 }] };
  const [other, toast, gone, scrolled, shown, back, fewer] = [
    ...(await Promise.all([last({ type: 'shown', sel: thanks }), last({ type: 'see', text: 'Changes saved' })])),
    ...(await Promise.all([last({ type: 'gone', text: 'Changes saved' }), last({ type: 'see', text: 'Our clients' })])),
    ...(await Promise.all([last({ type: 'shown', sel: css('#s') }), last({ type: 'back' })])),
    await last({ type: 'click', sel: third }),
  ];
  assert.equal(other.code, 'not_found', 'another heading at the same place');
  assert.equal(toast.code, 'no_text', 'a see-through message');
  assert.equal(gone.ok, true);
  assert.equal(scrolled.ok, true, 'a text that appears once it is scrolled to');
  assert.equal(shown.ok, true);
  assert.equal(back.code, 'no_back');
  assert.deepEqual([fewer.ok, fewer.note], [true, 'many']);
});

/** The screen of a device that waits for a step by hand. */
async function handScreen(run, k) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/webtest?run=${run}&device=${k}`);
  const h = { ws, frames: 0, ready: false, closed: false, options: null, send: (m) => ws.send(JSON.stringify(m)) };
  ws.on('message', (d, bin) => {
    if (bin) return h.frames++;
    const m = JSON.parse(d);
    if (m.t === 'ready') h.ready = true;
    if (m.options) h.options = m.options;
    return undefined;
  });
  ws.on('close', () => (h.closed = true));
  h.until = async (fn, what) => {
    for (let i = 0; i < 100; i++) {
      if (fn()) return;
      await sleep(100);
    }
    throw new Error(`waited for ${what}\n${log.slice(-500)}`);
  };
  await h.until(() => (h.ready && h.frames) || h.closed, 'the screen');
  return h;
}
const waits = async (id, k) => {
  for (const end = Date.now() + 60_000; Date.now() < end; ) { // Firefox alone may take 15 s to start
    const run = (await api(`/webtest/runs/${id}`)).data;
    if (run.devices[k].status === 'waiting') return run;
    if (run.status !== 'running') throw new Error(`did not wait: ${why(run)}`);
    await sleep(100);
  }
  throw new Error('nobody waits');
};
const ended = async (id) => {
  for (let run; ; await sleep(150)) if ((run = (await api(`/webtest/runs/${id}`)).data).status !== 'running') return run;
};
const contact = (end) => [
  { type: 'goto', url: `${shop.url}/captcha` },
  { type: 'fill', sel: css('[name=name]'), value: 'Ana' },
  { type: 'manual', text: 'Confirm that you are not a robot' },
  { type: 'click', sel: css('#send') },
  { type: 'see', text: end },
];
const begin = async (test, devices) => {
  const run = await api('/webtest/runs', { method: 'POST', body: { testId: test.id, devices: devices.map(([deviceId, engine]) => ({ deviceId, engine })), timeoutSec: 5 } });
  assert.equal(run.status, 200, JSON.stringify(run.data));
  return run.data;
};

test('a step by hand: a person does it in a frame of another website, on every kind of device', { timeout: 120_000 }, async () => {
  const t = await save('Contact', contact('Thank you Ana'));
  assert.equal((await api('/webtest')).tests.find((x) => x.id === t.id).manual, 1);
  const devices = [['desktop-1366', 'chromium'], ['desktop-1366', 'firefox'], ['iphone-15', 'webkit'], ['pixel-8', 'chromium']];
  const run = await begin(t, devices);
  await Promise.all(devices.map(async ([id], k) => {
    const now = await waits(run.id, k);
    assert.ok(now.devices[k].waitUntil > Date.now() + 9 * 60_000);
    const h = await handScreen(run.id, k);
    h.send({ t: 'goto', url: `${shop.url}/about` }); // not a hand's work: ignored
    const at = { x: 120, y: 390 };
    if (/iphone|pixel/.test(id)) h.send({ t: 'tap', ...at });
    else for (const a of ['move', 'down', 'up']) h.send({ t: 'mouse', a, ...at, button: 'left' });
    await sleep(800);
    assert.equal((await api(`/webtest/runs/${run.id}/hand/${k}`, { method: 'POST', body: { ok: true } })).status, 200);
    await h.until(() => h.closed, 'the screen to be given back');
  }));
  const done = await ended(run.id);
  assert.equal(done.pass, true, why(done));
  assert.ok(done.devices.every((d) => d.results.length === 5 && d.results.every((r) => r.shot) && !('waitUntil' in d)));
  assert.equal((await api(`/webtest/runs/${run.id}/hand/0`, { method: 'POST', body: { ok: true } })).code, 'wt_not_waiting');
});

test('a step by hand: a dropdown, somebody else takes over, not possible, stopped', { timeout: 90_000 }, async () => {
  const t = await save('Topic', contact('Thank you Anas'));
  const run = await begin(t, [['desktop-1366', 'chromium'], ['desktop-1366', 'webkit'], ['desktop-1366', 'firefox']]);
  await Promise.all([waits(run.id, 0), waits(run.id, 1)]);
  const first = await handScreen(run.id, 0);
  first.send({ t: 'pause', on: true }); // looked at another tab, and did not come back
  const h = await handScreen(run.id, 0);
  await first.until(() => first.closed, 'the first screen to end');
  const real = await chromium.launch();
  let box;
  try {
    const page = await real.newPage({ viewport: { width: 1366, height: 768 } });
    await page.goto(`${shop.url}/captcha`);
    box = await page.locator('select').boundingBox();
  } finally {
    await real.close();
  }
  const click = (x, y) => ['move', 'down', 'up'].forEach((a) => h.send({ t: 'mouse', a, x, y, button: 'left' }));
  click(box.x + 20, box.y + 10);
  await h.until(() => h.options, 'the options');
  h.send({ t: 'rec_select', value: 's' });
  click(120, 390);
  await sleep(800);
  await api(`/webtest/runs/${run.id}/hand/0`, { method: 'POST', body: { ok: true } });
  await api(`/webtest/runs/${run.id}/hand/1`, { method: 'POST', body: { ok: false } });
  await waits(run.id, 2);
  const last = await handScreen(run.id, 2);
  await api(`/webtest/runs/${run.id}`, { method: 'DELETE' });
  const done = await ended(run.id);
  await last.until(() => last.closed, 'the screen to end');
  assert.deepEqual(done.devices.map((d) => d.results.at(-1).code || 'ok'), ['ok', 'by_hand', 'ok'], why(done));
  assert.deepEqual([done.status, done.devices[0].results.length, done.devices[2].status], ['cancelled', 5, 'cancelled'], why(done));
  assert.ok((await handScreen(run.id, 0)).closed, 'nothing to show any more');
});

test('the page: a step by hand while recording and while running', { timeout: 90_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1400, height: 900 } })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${API.replace('/api', '')}/#/webtest`);
    await page.fill('#wt-url', `${shop.url}/captcha`);
    await page.click('.wt-new [type=submit]');
    await page.locator('.wt-over').waitFor({ state: 'hidden' });
    const press = async (x, y) => {
      const c = await page.locator('.wt-screen canvas').boundingBox();
      await page.mouse.click(c.x + (x / 1366) * c.width, c.y + (y / 768) * c.height);
    };
    const real = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    await real.goto(`${shop.url}/captcha`);
    const middle = async (s) => {
      const b = await real.locator(s).boundingBox();
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const steps = page.locator('.wt-steps li');
    await page.getByRole('button', { name: 'Do by hand' }).click();
    assert.equal(await page.locator('.wt-check input').inputValue(), 'Complete the CAPTCHA');
    await page.keyboard.press('Enter');
    await page.getByText('Recording is paused').waitFor();
    await press(120, 390);
    await press(...(await middle('[name=name]')));
    await page.keyboard.type('Ana');
    await sleep(800);
    assert.equal(await steps.count(), 2, 'done by hand: not recorded');
    await page.getByRole('button', { name: 'Go on recording' }).click();
    await press(...(await middle('#send')));
    await steps.filter({ hasText: 'Click the button "Send"' }).waitFor();
    await page.getByRole('button', { name: 'Text is shown' }).click();
    await page.fill('.wt-check input', 'Thank you Bo');
    await page.keyboard.press('Enter');
    await page.fill('.wt-name', 'By hand');
    await page.click('.wt-bar .btn.primary');

    await page.locator('.wt-tests li', { hasText: 'By hand' }).getByRole('button', { name: 'Run' }).click();
    await page.getByText('This test has 1 step(s) by hand').waitFor();
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.locator('.wt-play .batch-device', { hasText: 'HD Laptop' }).locator('input').check();
    await page.click('.wt-play [type=submit]');
    await page.getByRole('heading', { name: 'Your turn: HD Laptop' }).waitFor({ timeout: 30_000 });
    await page.locator('.wt-hand .wt-over').waitFor({ state: 'hidden' });
    await press(120, 390);
    await press(...(await middle('[name=name]')));
    await page.keyboard.type('Bo');
    await sleep(500);
    await page.getByRole('button', { name: 'Done, go on' }).click();
    await page.locator('.rs-hero.pass').waitFor({ timeout: 30_000 });
    assert.equal(await page.locator('.wt-hand').innerText(), '');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('JavaScript errors are reported, without failing the test', { timeout: 60_000 }, async () => {
  const t = await save('Errors', [{ type: 'goto', url: `${shop.url}/break` }, { type: 'see', text: 'Welcome' }]);
  const run = await play(t.id, [['desktop-1366', 'chromium']]);
  assert.equal(run.pass, true, why(run));
  assert.match(run.devices[0].errors[0].text, /shop is broken/);
});

test('the page: record, choose from a list, check, save, change, run and read the result', { timeout: 120_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1400, height: 900 } })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${API.replace('/api', '')}/#/webtest`);
    await page.fill('#wt-url', 'nothing here');
    await page.click('.wt-new [type=submit]');
    await page.getByText('Enter the address of a website').waitFor();
    await page.fill('#wt-url', `${shop.url}/order`);
    await page.click('.wt-new [type=submit]');
    await page.locator('.wt-over').waitFor({ state: 'hidden' });

    // Points on the website, as places in the picture.
    const real = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    await real.goto(`${shop.url}/order`);
    const steps = page.locator('.wt-steps li');
    const press = async (selector) => {
      const b = await real.locator(selector).boundingBox();
      const c = await page.locator('.wt-screen canvas').boundingBox();
      await page.mouse.click(c.x + ((b.x + b.width / 2) / 1366) * c.width, c.y + ((b.y + b.height / 2) / 768) * c.height);
    };
    await press('textarea');
    await page.keyboard.type('Ring the bell');
    await steps.filter({ hasText: 'Type "Ring the bell" in "Note"' }).waitFor();
    await press('[name=province]');
    await page.getByRole('option', { name: 'West Java' }).click();
    await steps.filter({ hasText: 'Choose "West Java" in "Province"' }).waitFor();
    await press('#buy');
    await steps.filter({ hasText: 'Click the button "Order now"' }).waitFor();
    assert.equal(await page.getByText('does not check anything yet').isVisible(), true);

    await page.getByRole('button', { name: 'Text is shown' }).click();
    await press('#plain');
    await page.waitForFunction(() => document.querySelector('.wt-check input')?.value === 'Plain area');
    await page.fill('.wt-check input', 'Order received');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Element is visible' }).click();
    await press('#plain');
    await steps.filter({ hasText: 'Check: the element "Plain area" is visible' }).waitFor();
    assert.equal(await steps.count(), 6, 'choosing an element for a check does not click it');
    await page.click('.wt-bar .btn.primary');
    await page.getByText('Give the test a name.').waitFor();
    await page.fill('.wt-name', 'From the page');
    await page.click('.wt-bar .btn.primary');

    const row = page.locator('.wt-tests li', { hasText: 'From the page' });
    await row.getByRole('button', { name: 'Edit' }).click();
    await steps.nth(1).getByRole('button', { name: 'Change' }).click();
    await steps.nth(1).getByText('Secret: ask for it').click();
    await steps.nth(1).getByLabel('Name of the secret').fill('Note text');
    await steps.nth(1).getByRole('button', { name: 'Done' }).click();
    await page.getByRole('button', { name: 'Save test' }).click();
    await row.getByRole('button', { name: 'Run' }).click();
    await page.fill('.wt-play [name="Note text"]', 'hush-hush');
    await page.getByRole('button', { name: 'Clear' }).click();
    assert.equal(await page.locator('.wt-play [type=submit]').isDisabled(), true);
    await page.locator('.wt-play .batch-device', { hasText: 'HD Laptop' }).locator('input').check();
    await page.locator('.wt-play .batch-device', { hasText: 'Pixel 8' }).locator('input').check();
    await page.click('.wt-play [type=submit]');
    await page.locator('.rs-hero.pass').waitFor({ timeout: 60_000 });
    assert.equal(await page.locator('.wt-tab.pass').count(), 2);
    assert.equal(await page.locator('.wt-out .ok').count(), 6);
    await page.locator('.wt-out button').nth(3).click();
    await page.waitForFunction(() => document.querySelector('.wt-shot img')?.naturalWidth === 1366);
    // The film plays on from the chosen step to the end; the list follows; a chosen step shows its screenshot again.
    await page.locator('.wt-film select').selectOption('4');
    await page.getByRole('button', { name: 'Play the run' }).or(page.getByRole('button', { name: 'Play on' })).click();
    await page.getByRole('button', { name: 'Play again' }).waitFor({ timeout: 15_000 });
    assert.match(await page.locator('.wt-shot figcaption').innerText(), /^Step 6 of 6: /);
    assert.equal(await page.locator('.wt-out li').nth(5).evaluate((x) => x.classList.contains('sel')), true);
    const drawnOn = () => page.locator('.wt-shot canvas').evaluate((c) => new Set(c.getContext('2d').getImageData(0, 0, c.width, c.height).data).size > 5);
    assert.equal(await drawnOn(), true);
    await page.locator('.wt-film-bar').fill('0');
    await page.getByText('Step 1 of 6: ').waitFor();
    await page.locator('.wt-out button').nth(2).click();
    assert.deepEqual([await page.locator('.wt-shot canvas').count(), await page.locator('.wt-shot img').count()], [0, 1]);
    await page.locator('.wt-tab').nth(1).click();
    await page.getByRole('button', { name: 'Play the run' }).waitFor();
    assert.match(await page.locator('.wt-runs').innerText(), /From the page/);
    const saved = await api('/webtest');
    assert.ok(!JSON.stringify([saved.data, (await api(`/webtest/runs/${saved.runs[0].id}`)).data]).includes('hush-hush'));
    assert.deepEqual(errors, []);

    // The files of the page can be newer than the server that runs.
    await page.route('**/api/webtest', (r) => r.fulfill({ status: 404, contentType: 'text/html', body: 'Cannot GET' }));
    await page.reload();
    await page.getByText('Restart the dashboard to use them.').waitFor();
  } finally {
    await browser.close();
  }
});

test('refused tests, stop, history, summary and delete', { timeout: 60_000 }, async () => {
  const post = (body) => api('/webtest/tests', { method: 'POST', body });
  assert.equal((await post({ name: '', steps: [] })).code, 'wt_no_name');
  assert.equal((await post({ name: 'x', steps: [] })).code, 'wt_bad_steps');
  assert.equal((await post({ name: 'x', steps: [{ type: 'see', text: 'a' }] })).code, 'wt_no_start');
  assert.equal((await post({ name: 'x', steps: [{ type: 'goto', url: shop.url }, { type: 'click' }] })).code, 'wt_bad_steps');
  assert.equal((await api('/webtest/tests/..%2f..%2fpackage')).status, 404);

  const t = await save('Slow', [{ type: 'goto', url: shop.url }, { type: 'wait', ms: 30_000 }]);
  const started = await api('/webtest/runs', { method: 'POST', body: { testId: t.id, devices: [{ deviceId: 'desktop-1366' }, { deviceId: 'pixel-8' }, { deviceId: 'pixel-10' }] } });
  await sleep(1500);
  const o = await api('/overview');
  assert.deepEqual(o.running.map((x) => [x.kind, x.name, x.progress.total]), [['webtest', 'Slow', 6]]);
  await api(`/webtest/runs/${started.id}`, { method: 'DELETE' });
  let run;
  for (let i = 0; i < 50 && (run = (await api(`/webtest/runs/${started.id}`)).data).status === 'running'; i++) await sleep(100);
  assert.equal(run.status, 'cancelled');
  assert.deepEqual([...new Set(run.devices.map((d) => d.status))], ['cancelled']);

  const member = await save('Member', [{ type: 'goto', url: shop.url }, { type: 'fill', sel: css('#pw'), secret: 'Password', value: PASSWORD }]);
  const bad = await play(member.id, [['desktop-1366', 'chromium']], { secrets: { Password: PASSWORD } });
  assert.equal(bad.devices[0].results.at(-1).code, 'not_found');
  const list = await api('/webtest');
  assert.deepEqual(list.tests.find((x) => x.name === 'Member').secrets, ['Password']);
  assert.deepEqual(list.runs.slice(0, 2).map((x) => x.name), ['Member', 'Slow']);
  const after = await api('/overview');
  assert.ok(after.modules.webtest.n >= 1 && after.modules.webtest.bad >= 1, JSON.stringify(after.modules));
  assert.deepEqual(after.attention.find((x) => x.id === bad.id).why, [{ code: 'webtest', passed: 0, total: 1 }]);
  assert.equal((await api(`/webtest/runs/${started.id}?purge=1`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/webtest/runs/${started.id}`)).status, 404);
  assert.equal((await api(`/webtest/tests/${t.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/webtest/tests/${t.id}`)).status, 404);
});
