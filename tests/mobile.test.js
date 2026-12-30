/* Mobile App module: the readers of Android's output, selectors and steps, and the whole module end to
 * end against a stand-in for adb (tests/fake-adb.mjs). No phone, emulator or Android tools needed, so
 * it cannot show that a real phone answers the same way. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import * as A from '../server/adb.js';
import { parseScreen, selectorAt, findOne, screenHas, typingSecret, cleanSteps, secretsOf, deepLink } from '../server/mobile-ui.js';
import { reportHtml } from '../server/mobile-report.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOP = 'id.webarq.demoshop';
const code = (c) => (err) => err.code === c;

/* ---------------- Pure ---------------- */

test('values in a shell line cannot break out of their quotes', () => {
  assert.equal(A.q('a b'), "'a b'");
  assert.equal(A.q("it's; reboot"), `'it'\\''s; reboot'`);
  for (const bad of ['', 'nodots', 'a.b; reboot', 'a.b$(id)', '-a.b', 'a..b']) assert.throws(() => A.packageName(bad), code('mb_bad_package'), bad);
  assert.equal(A.packageName(SHOP), SHOP);
  assert.equal(A.deviceAddress('192.168.1.20'), '192.168.1.20:5555');
  for (const bad of ['', '-x:1', 'a b', '1.2.3.4:99999', '--help']) assert.throws(() => A.deviceAddress(bad), code('mb_bad_address'), bad);
  assert.deepEqual(A.typedLines('a b\nc$'), ['a%sb', 'c$']);
  assert.throws(() => A.typedLines('é'), code('mb_text_ascii'));
});

test('device list: states, emulators and phones on the network', () => {
  const d = A.parseDevices('List of devices attached\nemulator-5554          device product:sdk model:sdk_gphone64 device:emu transport_id:1\nR58X unauthorized usb:1\n192.168.1.5:5555 offline\nadb-R5-x._adb-tls-connect._tcp device model:Pixel_8\n* daemon started successfully\n');
  assert.deepEqual(d.map((x) => [x.serial, x.state, x.emulator, x.network]), [
    ['emulator-5554', 'device', true, false],
    ['R58X', 'unauthorized', false, false],
    ['192.168.1.5:5555', 'offline', false, true],
    ['adb-R5-x._adb-tls-connect._tcp', 'device', false, true],
  ]);
  assert.equal(d[3].model, 'Pixel 8');
});

test('the app in front, and where its APK is', () => {
  const focus = (app, win = 'NotificationShade') => `  mCurrentFocus=Window{ba6d722 u0 ${win}}\n  mFocusedApp=${app}\n`;
  assert.equal(A.parseFront(focus('ActivityRecord{3f72626 u0 id.shop.uat/id.shop.MainActivity t28}')), 'id.shop.uat', 'also under the notifications');
  assert.equal(A.parseFront(focus('AppWindowToken{1 token=Token{2 ActivityRecord{3 u10 id.shop/.Main t5}}}')), 'id.shop', 'Android 9 and older');
  assert.equal(A.parseFront(focus('null', 'id.shop/id.shop.Main')), 'id.shop');
  assert.equal(A.parseFront(focus('ActivityRecord{3 u0 com.google.android.permissioncontroller/.Grant t5}')), null);
  assert.equal(A.parseFront(''), null);
  assert.equal(A.parsePath('package:/data/app/~~rm-ks_9Q==/id.shop-nYs_5==/base.apk\npackage:/data/app/~~rm-ks_9Q==/id.shop-nYs_5==/split_x.apk\n'), '/data/app/~~rm-ks_9Q==/id.shop-nYs_5==/base.apk');
  assert.equal(A.parsePath(''), null);
});

test('app start, memory, frames, CPU and install results', () => {
  const r = A.parseAmStart('Status: ok\nLaunchState: COLD\nActivity: a/.B\nTotalTime: 812\nWaitTime: 830\nComplete');
  assert.deepEqual([r.ok, r.state, r.totalMs], [true, 'COLD', 812]);
  assert.equal(A.parseAmStart('Error: Activity class {a/.B} does not exist.').error, 'Activity class {a/.B} does not exist.');
  assert.equal(A.parseMemory('        TOTAL    98304    90000\n App Summary\n   TOTAL PSS:    99000    TOTAL RSS: 1'), 99000);
  assert.equal(A.parseMemory('        TOTAL    98304    90000\n'), 98304);
  assert.equal(A.parseMemory('No process found for: a.b'), null);
  assert.deepEqual(A.parseFrames('Total frames rendered: 400\nJanky frames: 22 (5.50%)\nJanky frames (legacy): 40\n50th percentile: 9ms\n95th percentile: 19ms\n'), { total: 400, janky: 22, p50: 9, p90: null, p95: 19, p99: null });
  assert.equal(A.parseFrames('Total frames rendered: 0'), null);
  assert.equal(A.parseCpuTicks('123 (a) b) c) S 1 1 0 0 -1 1 1 0 0 0 250 50 0 0 10'), 300);
  assert.equal(A.installFailure('Performing Streamed Install\nSuccess'), null);
  assert.equal(A.installFailure('adb: failed to install a.apk: Failure [INSTALL_FAILED_OLDER_SDK: Requires newer sdk version]'), 'INSTALL_FAILED_OLDER_SDK');
});

test('crashes in the log: Java, ANR and native; other apps do not mix in', () => {
  const found = [];
  const f = A.crashFinder((c) => found.push(c));
  const feed = (pid, level, tag, text) => f.feed(A.parseLogLine(`12-14 10:00:00.000 ${pid} ${pid} ${level} ${tag}: ${text}`));
  feed(50, 'E', 'AndroidRuntime', 'FATAL EXCEPTION: main');
  feed(50, 'E', 'AndroidRuntime', 'Process: com.a.app, PID: 50');
  feed(77, 'I', 'Other', 'noise');
  feed(50, 'E', 'AndroidRuntime', 'java.lang.IllegalStateException: boom');
  feed(50, 'E', 'AndroidRuntime', '\tat com.a.Main.go(Main.kt:1)');
  feed(60, 'E', 'ActivityManager', 'ANR in com.b.app (com.b.app/.Main)');
  feed(60, 'E', 'ActivityManager', 'Reason: Input dispatching timed out');
  feed(70, 'F', 'DEBUG', '*** *** *** *** *** *** *** ***');
  feed(70, 'F', 'DEBUG', 'pid: 9, tid: 9, name: x  >>> com.c.app <<<');
  feed(70, 'F', 'DEBUG', 'signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0');
  f.flush();
  assert.deepEqual(found.map((c) => [c.type, c.app]), [['java', 'com.a.app'], ['anr', 'com.b.app'], ['native', 'com.c.app']]);
  assert.equal(found[0].title, 'java.lang.IllegalStateException: boom');
  assert.ok(!found[0].text.includes('noise'));
  assert.match(found[1].title, /Input dispatching/);
});

test('crashes in the log: a command line tool of Android that stops is not an app', () => {
  const found = [];
  const f = A.crashFinder((c) => found.push(c));
  const feed = (pid, ...lines) => lines.forEach((text) => f.feed(A.parseLogLine(`12-23 13:15:12.979 ${pid} ${pid} E AndroidRuntime: ${text}`)));
  // Two programs that run "uiautomator dump" at the same time.
  feed(2346, 'FATAL EXCEPTION: main', 'PID: 2346', 'java.lang.IllegalStateException: UiAutomationService android.accessibilityservice.IAccessibilityServiceClient$Stub$Proxy@8f289adalready registered!', '\tat com.android.commands.uiautomator.Launcher.main(Launcher.java:83)');
  feed(50, 'FATAL EXCEPTION: main', 'Process: com.a.app, PID: 50', 'java.lang.IllegalStateException: boom');
  feed(606, 'FATAL EXCEPTION: main', 'PID: 606', "java.lang.NullPointerException: Attempt to invoke interface method 'void android.view.accessibility.IAccessibilityManager.x()' on a null object reference");
  f.flush();
  assert.deepEqual(found.map((c) => [c.app, c.title]), [['com.a.app', 'java.lang.IllegalStateException: boom']]);
});

const node = (a, inner = '') => `<node ${Object.entries({ text: '', 'resource-id': '', class: 'android.view.View', 'content-desc': '', clickable: 'false', password: 'false', focused: 'false', ...a }).map(([k, v]) => `${k}="${v}"`).join(' ')}>${inner}</node>`;

test('a tapped element is found again by what identifies it', () => {
  const card = (i, name) => node({ bounds: `[0,${i * 100}][300,${i * 100 + 90}]`, clickable: 'true', 'resource-id': 'a:id/card' }, node({ text: name, bounds: `[0,${i * 100}][100,${i * 100 + 90}]` }) + node({ text: 'Beli', 'resource-id': 'a:id/buy', clickable: 'true', bounds: `[200,${i * 100}][300,${i * 100 + 90}]` }));
  const nodes = parseScreen(`<hierarchy>${node({ bounds: '[0,0][300,1000]' }, card(0, 'Kopi &amp; Teh') + card(1, 'Susu') + node({ 'resource-id': 'a:id/pay', text: 'Bayar', clickable: 'true', bounds: '[0,800][300,890]' }))}</hierarchy>`);
  // A card by its own label, not by the label of the button inside it.
  assert.deepEqual(selectorAt(nodes, 150, 50), { by: 'text', value: 'Kopi & Teh', index: 0, label: 'Kopi & Teh' });
  // The second of two equal buttons.
  const second = selectorAt(nodes, 250, 150);
  assert.deepEqual([second.by, second.value, second.index], ['text', 'Beli', 1]);
  assert.deepEqual(findOne(nodes, second).box, [200, 100, 300, 190]);
  assert.deepEqual(selectorAt(nodes, 10, 810), { by: 'id', value: 'a:id/pay', index: 0, label: 'Bayar' });
  // Nothing there to name: keep the position.
  assert.equal(selectorAt(nodes, 150, 500), null);
  assert.ok(screenHas(nodes, 'kopi & teh'));
  assert.ok(!screenHas(nodes, 'Gula'));
});

test('a password field is noticed, also when the screen cannot be read', () => {
  assert.equal(typingSecret(parseScreen(node({ password: 'true', focused: 'true', bounds: '[0,0][1,1]' }))), true);
  assert.equal(typingSecret(parseScreen(node({ password: 'true', bounds: '[0,0][1,1]' }))), false);
  assert.equal(typingSecret(parseScreen('ERROR: could not get idle state.')), true);
});

test('steps of a test are checked and cleaned', () => {
  const steps = cleanSteps([{ type: 'launch', pkg: SHOP, evil: 1 }, { type: 'tap', x: 2, y: 0.5, sel: { by: 'id', value: 'a', index: 'x' } }, { type: 'text', secret: 'password', text: 'must not be saved' }, { type: 'see', text: ' Halo ' }]);
  assert.deepEqual(steps[0], { type: 'launch', pkg: SHOP, clear: false });
  assert.deepEqual(steps[1], { type: 'tap', sel: { by: 'id', value: 'a', index: 0, label: '' }, x: 1, y: 0.5 });
  assert.deepEqual(steps[2], { type: 'text', secret: 'password' });
  assert.equal(steps[3].text, 'Halo');
  assert.deepEqual(secretsOf(steps), ['password']);
  assert.throws(() => cleanSteps([]), code('mb_no_steps'));
  assert.throws(() => cleanSteps([{ type: 'wait' }, { type: 'shell', line: 'reboot' }]), (e) => e.code === 'mb_bad_step' && e.params.n === 2);
  assert.throws(() => cleanSteps([{ type: 'key', key: 'toString' }]), code('mb_bad_step'));
  assert.equal(deepLink('myapp://product/1?x=2&y=3'), 'myapp://product/1?x=2&y=3');
  for (const bad of ['file:///sdcard/x', 'javascript:alert(1)', 'intent://x', 'example.com', 'a b://x']) assert.throws(() => deepLink(bad), code('mb_bad_link'), bad);
});

test('the bug report escapes what comes from the app', () => {
  const html = reportHtml({ device: { name: '<b>X', android: '14' }, app: null, actions: [{ type: 'tap', at: 0, label: '<script>' }], crashes: [{ type: 'java', time: 't', app: 'a', title: '<img>', text: '</pre>' }], shots: [], videos: [] }, { lang: 'id', note: '<i>x' });
  assert.ok(!/<script>|<img>|<b>X|<i>x/.test(html));
  assert.match(html, /Laporan bug/);
});

/* ---------------- The whole module, with the fake adb ---------------- */

const PORT = 5750 + Math.floor(Math.random() * 200);
const API = `http://127.0.0.1:${PORT}`;
let server;
let dir;
let log = '';
const fake = (name) => path.join(dir, 'adb', name);
const phone = () => JSON.parse(fs.readFileSync(fake('state.json'), 'utf8'));
const calls = () => fs.readFileSync(fake('calls.txt'), 'utf8');

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-mobile-test-'));
  server = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', DATA_DIR: path.join(dir, 'data'), ADB_PATH: path.join(ROOT, 'tests', 'fake-adb.mjs'), FAKE_ADB_DIR: path.join(dir, 'adb'), MOBILE_GRACE_SEC: '2' },
  });
  server.stdout.on('data', (c) => (log += c));
  server.stderr.on('data', (c) => (log += c));
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${API}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start:\n${log}`);
});

after(async () => {
  server?.kill();
  await new Promise((r) => setTimeout(r, 500));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const json = async (url, init) => {
  const res = await fetch(API + url, init);
  const body = await res.json();
  return res.ok ? body : Promise.reject(Object.assign(new Error(body.error), body));
};
const post = (url, body) => json(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** One tester's page. */
async function use(serial = 'FAKE0001', headers = {}, query = '') {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/mobile?serial=${encodeURIComponent(serial)}${query}`, { headers });
  const p = { ws, msgs: [], frames: [], state: null };
  const waiting = new Map();
  let n = 0;
  ws.on('message', (data, binary) => {
    if (binary) return p.frames.push(data);
    const m = JSON.parse(data);
    if (m.t === 'reply') {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      return m.error ? w.reject(Object.assign(new Error(m.error), m)) : w.resolve(m.result);
    }
    if (m.t === 'state') p.state = m;
    p.msgs.push(m);
  });
  p.call = (cmd, args) =>
    new Promise((resolve, reject) => {
      waiting.set(++n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, cmd, args }));
    });
  p.until = async (look, what, ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
      const hit = look();
      if (hit) return hit;
    }
    throw new Error(`timed out: ${what}\n${log}`);
  };
  p.tap = (x, y) => p.call('act', { type: 'tap', x: x / 360, y: y / 800 });
  await new Promise((resolve, reject) => (ws.on('open', resolve), ws.on('error', reject)));
  await p.until(() => p.state || p.msgs.some((m) => m.t === 'closed'), 'state');
  return p;
}

test('devices: a ready phone, one that has to allow this computer, and Wi-Fi', async () => {
  const d = await json('/api/mobile');
  assert.equal(d.adb, true);
  assert.deepEqual(d.devices.map((x) => [x.serial, x.state, x.name]), [['FAKE0001', 'device', 'Webarq Fake Phone'], ['ASKME123', 'unauthorized', undefined]]);
  assert.equal((await post('/api/mobile/connect', { address: '192.168.1.20' })).serial, '192.168.1.20:5555');
  await assert.rejects(post('/api/mobile/connect', { address: '10.0.0.1' }), code('mb_connect_failed'));
  assert.equal((await post('/api/mobile/pair', { address: '192.168.1.20:41234', code: '123 456' })).ok, true);
  await assert.rejects(post('/api/mobile/pair', { address: '192.168.1.20:41234', code: '000000' }), code('mb_pair_failed'));
});

test('another website may not drive the phone, and neither may a second tab', async () => {
  await assert.rejects(use('FAKE0001', { origin: 'https://evil.example' }), /401/);
  const a = await use('FAKE0001', { origin: API });
  const b = await use();
  assert.equal(b.msgs.find((m) => m.t === 'closed').code, 'mb_in_use');
  const c = await use('ASKME123');
  assert.equal(c.msgs.find((m) => m.t === 'closed').code, 'mb_unauthorized');
  await assert.rejects(a.call('constructor'), code('mb_command_failed'));
  await a.call('release');
  a.ws.close();
});

test('a tab that asks for it takes the phone over from another tab, not from another computer', async () => {
  const a = await use();
  assert.equal((await json('/api/mobile')).devices[0].canTake, true);
  const far = await use('FAKE0001', { 'x-forwarded-for': '10.0.0.9' }, '&take=1');
  assert.equal(far.msgs.find((m) => m.t === 'closed').code, 'mb_in_use');
  const b = await use('FAKE0001', {}, '&take=1');
  assert.ok(b.state, 'the new tab has the phone');
  assert.equal(a.msgs.find((m) => m.t === 'closed').code, 'mb_taken');
  await b.until(() => b.frames.length, 'its screen');
  a.ws.close();
  await b.call('release');
  b.ws.close();
  const c = await use('FAKE0001', { 'x-forwarded-for': '10.0.0.9' });
  assert.equal((await json('/api/mobile')).devices[0].canTake, false);
  const d = await use('FAKE0001', {}, '&take=1');
  assert.equal(d.msgs.find((m) => m.t === 'closed').code, 'mb_in_use');
  await c.call('release');
  c.ws.close();
});

test('use an app: screen, install, evidence, conditions, performance, record and replay', async (t) => {
  let p = await use();
  let testId;

  await t.test('the screen arrives, and only again when it changed', async () => {
    await p.until(() => p.frames.length, 'first frame');
    assert.deepEqual([...p.frames[0].subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    const n = p.frames.length;
    await new Promise((r) => setTimeout(r, 900));
    assert.equal(p.frames.length, n);
    assert.deepEqual((await p.call('apps')).apps, [SHOP]);
    const { app } = await p.call('select', { pkg: SHOP });
    assert.deepEqual([app.versionName, app.targetSdk, app.debuggable, app.permissions.length], ['2.4.1', 34, true, 2]);
    await p.call('app', { action: 'open' });
    await p.until(() => p.frames.length > n, 'frame of the opened app');
  });

  await t.test('install an APK', async () => {
    const send = (body, name) => json(`/api/mobile/session/${p.state.id}/apk?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': 'application/vnd.android.package-archive' }, body });
    const r = await send('PK\x03\x04 package=id.webarq.other', 'other 1.apk');
    assert.deepEqual([r.added, r.apps], ['id.webarq.other', [SHOP, 'id.webarq.other']]);
    // Not kept as an upload, and it says nothing about itself: still known by the name of its file.
    assert.deepEqual((await p.call('installed')).installed.find((x) => x.pkg === 'id.webarq.other'), { pkg: 'id.webarq.other', name: 'other 1.apk', apks: [], read: true });
    await assert.rejects(send('PK\x03\x04 TOO-OLD', 'old.apk'), (e) => e.code === 'mb_install_failed' && e.params.reason === 'INSTALL_FAILED_VERSION_DOWNGRADE');
    await assert.rejects(send('hello', 'x.apk'), code('mb_not_apk'));
    await assert.rejects(send('PK\x03\x04', 'bundle.aab'), code('mb_not_apk'));
    await p.call('app', { action: 'uninstall' });
    assert.deepEqual((await p.call('apps')).apps, [SHOP]);
    await p.call('select', { pkg: SHOP });
  });

  await t.test('record: elements, a password that is not kept, a check', async () => {
    await p.call('app', { action: 'stop' });
    // Locked since its start: not "not installed", which is what Android says.
    fs.writeFileSync(fake('locked'), '');
    await assert.rejects(p.call('app', { action: 'open' }), code('mb_locked')).finally(() => fs.rmSync(fake('locked')));
    await p.call('record');
    await p.call('app', { action: 'open' });
    await p.tap(100, 160);
    await p.call('act', { type: 'text', text: 'ani@shop' });
    await p.call('act', { type: 'text', text: '.test' });
    await p.tap(100, 230);
    await p.call('act', { type: 'text', text: 'rahasia' });
    await p.call('act', { type: 'text', text: ' 1$' });
    await p.tap(100, 310);
    await p.tap(290, 250); // "Beli" of the 2nd product
    assert.equal((await p.call('check', { text: 'halo, ani' })).ok, true);
    assert.equal((await p.call('check', { text: 'Email atau password salah', type: 'gone' })).ok, true);
    const { steps } = await p.call('recordStop');
    assert.deepEqual(steps.map((s) => s.sel?.label || s.secret || s.text || s.type), ['launch', 'email', 'ani@shop.test', 'password', 'password', 'Masuk', 'Beli', 'halo, ani', 'Email atau password salah']);
    assert.ok(!JSON.stringify(steps).includes('rahasia'));
    assert.deepEqual([steps[6].sel.by, steps[6].sel.index], ['text', 1]);
    assert.equal(phone().cart, 1);
    const saved = await post('/api/mobile/tests', { name: 'Login dan beli', pkg: SHOP, steps });
    testId = saved.id;
    assert.deepEqual((await json('/api/mobile/tests')).tests.map((x) => [x.name, x.steps, x.secrets]), [['Login dan beli', 9, ['password']]]);
  });

  const play = async (id, secrets) => {
    const { run } = await p.call('replay', { testId: id, secrets });
    await p.until(() => p.msgs.some((m) => m.t === 'run' && m.run.id === run && m.run.status !== 'running'), 'end of the run', 60_000);
    return json(`/api/mobile/runs/${run}`);
  };

  await t.test('replay passes, with a picture of each step except the typed password', async () => {
    await assert.rejects(p.call('replay', { testId }), (e) => e.code === 'mb_no_secret' && e.params.name === 'password');
    const started = p.call('replay', { testId, secrets: { password: 'rahasia 1$' } });
    const { run } = await started;
    await assert.rejects(p.tap(10, 10), code('mb_run_busy'));
    await p.until(() => p.msgs.some((m) => m.t === 'run' && m.run.id === run && m.run.status === 'done'), 'end of the run', 60_000);
    const r = await json(`/api/mobile/runs/${run}`);
    assert.equal(r.pass, true, JSON.stringify(r.results));
    assert.deepEqual(r.results.map((x) => x.shot), [true, true, true, true, false, true, true, true, true]);
    assert.equal(r.app, '2.4.1');
    assert.equal(phone().cart, 2);
    const shot = await fetch(`${API}/api/mobile/runs/${run}/shot/6`);
    assert.equal(shot.headers.get('content-type'), 'image/png');
    assert.equal((await fetch(`${API}/api/mobile/runs/${run}/shot/4`)).status, 404);
  });

  await t.test('replay fails at the step that went wrong and stops there', async () => {
    const r = await play(testId, { password: 'salah' });
    assert.equal(r.pass, false);
    assert.equal(r.results.length, 7);
    assert.deepEqual([r.results.at(-1).fail.code, r.results.at(-1).fail.params.label], ['mb_not_found', 'Beli']);
  });

  await t.test('a crash is seen, belongs to the app and fails a replay', async () => {
    const steps = [{ type: 'launch', pkg: SHOP }, { type: 'tap', x: 0.5, y: 0.2, sel: null }, { type: 'text', text: 'ani' }, { type: 'tap', x: 0.5, y: 0.29, sel: null }, { type: 'text', secret: 'password' }, { type: 'tap', x: 0, y: 0, sel: { by: 'text', value: 'Masuk' } }, { type: 'tap', x: 0, y: 0, sel: { by: 'text', value: 'Bayar' } }, { type: 'wait', ms: 100 }];
    const { id } = await post('/api/mobile/tests', { name: 'Bayar', steps });
    const r = await play(id, { password: 'rahasia 1$' });
    assert.equal(r.pass, false);
    assert.equal(r.results.at(-1).fail.code, 'mb_app_crashed');
    assert.match(r.crashes[0].title, /NullPointerException/);
    const c = p.msgs.find((m) => m.t === 'crash').crash;
    assert.deepEqual([c.type, c.app], ['java', SHOP]);
    assert.ok(p.msgs.some((m) => m.t === 'log' && m.lines.some((l) => l.app && l.text === 'login ok')));
    await fetch(`${API}/api/mobile/tests/${id}`, { method: 'DELETE' });
    await assert.rejects(p.call('replay', { testId: id }), code('mb_test_gone'));
  });

  await t.test('performance: cold starts, samples and the CSV', async () => {
    const r = await p.call('coldStarts');
    assert.equal(r.starts.length, 5);
    assert.ok(r.starts.every((s) => s.state === 'COLD') && r.medianMs >= 820);
    await p.call('watchPerf', { on: true });
    await p.until(() => p.msgs.some((m) => m.t === 'perf' && m.perf.samples.length >= 2), 'two samples');
    const view = await p.call('watchPerf', { on: false });
    const s = view.samples[1];
    assert.ok(s.mb > 90 && s.mb < 110, `memory ${s.mb}`);
    assert.ok(s.cpu > 5 && s.cpu < 60, `cpu ${s.cpu}`); // the fake uses a fifth of a core
    assert.deepEqual([view.frames.total, view.frames.janky, view.frames.p95], [400, 22, 19]);
    const csv = await fetch(`${API}/api/mobile/session/${p.state.id}/performance.csv`).then((x) => x.text());
    assert.match(csv, /"cold_start","1","","\d+","COLD"/);
    assert.match(csv, /"sample","2"/);
  });

  await t.test('conditions are set, and a reload of the page finds everything', async () => {
    await p.call('condition', { key: 'dark', value: true });
    await p.call('condition', { key: 'font', value: 1.3 });
    await p.call('condition', { key: 'rotation', value: 'landscape' });
    await p.call('condition', { key: 'locale', value: 'id-ID' });
    await p.call('condition', { key: 'permission', value: { name: 'android.permission.CAMERA', granted: true } });
    const { conditions: c, app } = await p.call('condition', { key: 'offline', value: true });
    assert.deepEqual([c.dark, c.font, c.rotation, c.held, c.locale, c.offline], [true, 1.3, 'landscape', false, 'id-ID', true]);
    assert.equal(app.permissions.find((x) => /CAMERA/.test(x.name)).granted, true);
    await assert.rejects(p.call('condition', { key: 'locale', value: 'x; reboot' }), code('mb_bad_locale'));
    await assert.rejects(p.call('condition', { key: 'font', value: 9 }), code('mb_condition_failed'));
    const { id } = p.state;
    p.ws.close();
    await new Promise((r) => setTimeout(r, 300));
    p = await use();
    assert.equal(p.state.id, id);
    assert.deepEqual([p.state.pkg, p.state.crashes.length, p.state.perf.starts.length], [SHOP, 1, 5]);
    await p.until(() => p.frames.length, 'frame after the reload');
    assert.equal(p.frames[0].readUInt32BE(16), 800); // on its side
  });

  await t.test('screenshot, video and the bug report', async () => {
    await p.call('shot');
    await p.call('videoStart');
    await new Promise((r) => setTimeout(r, 400));
    await p.call('videoStop');
    assert.ok(p.msgs.find((m) => m.t === 'video')?.video, JSON.stringify(p.msgs.filter((m) => m.t === 'video')));
    const res = await fetch(`${API}/api/mobile/session/${p.state.id}/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: 'id', note: 'Tombol bayar' }) });
    assert.match(res.headers.get('content-disposition'), /bug_id\.webarq\.demoshop_\d{8}-\d{4}\.zip/);
    const zip = Buffer.from(await res.arrayBuffer()).toString('latin1');
    for (const name of ['report.html', 'logcat.txt', 'crashes/1.txt', 'screenshots/1.png', 'video/1.mp4', 'Tombol bayar', 'not really an mp4']) assert.ok(zip.includes(name), name);
    assert.ok(!zip.includes('rahasia'), 'a password must not be in the report');
  });

  await t.test('when the page does not come back, the phone is put back as it was', async () => {
    p.ws.close();
    await p.until(() => phone().settings['system/accelerometer_rotation'] === '1' && phone().settings['global/wifi_on'] === '1', 'conditions restored');
    await new Promise((r) => setTimeout(r, 800));
    const s = phone();
    assert.deepEqual([s.night, s.settings['system/font_scale'], s.locale, s.apps[SHOP].perms['android.permission.CAMERA'], s.settings['global/mobile_data']], ['no', '1', '', false, '1']);
    assert.equal((await json('/api/mobile')).devices[0].inUse, false);
    assert.ok(!calls().includes('reboot'));
    assert.deepEqual((await json('/api/mobile/runs')).runs.map((r) => r.pass), [false, false, true]);
    // Nothing the tester typed as a password is on the disk of the server.
    const saved = fs.readdirSync(path.join(dir, 'data', 'mobile-tests')).map((f) => fs.readFileSync(path.join(dir, 'data', 'mobile-tests', f), 'utf8')).join('');
    assert.ok(!saved.includes('rahasia'));
  });

  await t.test('a phone that is unplugged is noticed', async () => {
    p = await use();
    await p.until(() => p.frames.length, 'frame');
    fs.writeFileSync(fake('state.json'), JSON.stringify({ ...phone(), gone: true }));
    const m = await p.until(() => p.msgs.find((x) => x.t === 'screen' && !x.ok), 'message');
    assert.equal(m.code, 'mb_device_gone');
    await assert.rejects(p.tap(10, 10), code('mb_device_gone'));
    p.ws.close();
  });
});
