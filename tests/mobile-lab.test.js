/* Mobile App module, "Test an APK": reading APKs, the Android versions on offer, downloading one, and
 * automatic tests on virtual phones, against stand-ins for Google's server, the emulator and adb. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { cannotRun, expectedAbis, parseManifest } from '../server/apk.js';
import { androidName, imagesOf, parseIndex, parseLicences } from '../server/android-sdk.js';
import { nextTap, screenKey, worst } from '../server/apptest.js';
import { parseScreen } from '../server/mobile-ui.js';
import { bootView } from '../server/virtual.js';
import { binaryManifest, makeApk, zip } from './make-apk.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOP = 'id.webarq.demoshop';
const code = (c) => (err) => err.code === c;

/* ---------------- Pure ---------------- */

const ABI = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64';
const pack = (id, { size = 5, sha1 = 'a'.repeat(40), channel = 0, licence = 'android-sdk-license', url = 'x.zip', host = '' } = {}) =>
  `<remotePackage path="${id}"><revision><major>3</major><minor>1</minor></revision><uses-license ref="${licence}"/><channelRef ref="channel-${channel}"/><archives><archive><complete><size>${size}</size><checksum type="sha1">${sha1}</checksum><url>${url}</url></complete>${host}</archive></archives></remotePackage>`;

test("Google's package list: released Android versions for this processor, newest first", () => {
  const image = (v, o, tag = 'google_apis') => pack(`system-images;android-${v};${tag};${ABI}`, o);
  const xml = `<license id="android-sdk-license" type="text">Terms &amp; "more"</license>${image(34)}${image('36.1')}${image(36)}${image('38.0-beta1')}${image(23)}${image(35, { channel: 2 })}${image(33, {}, 'google_apis_playstore')}${image('37.0')}<remotePackage path="system-images;android-30;google_apis;mips"></remotePackage>`;
  assert.deepEqual(imagesOf(parseIndex(xml), ABI).map((x) => [x.api, x.name]), [['37', '17'], ['36.1', '16 QPR2'], ['36', '16'], ['34', '14']]);
  assert.deepEqual(parseLicences(xml), { 'android-sdk-license': 'Terms & "more"' });
  assert.deepEqual([24, 28, 30, 32, 33].map(androidName), ['7.0', '9', '11', '12L', '13']);
  const host = (os, arch) => `<host-os>${os}</host-os><host-arch>${arch}</host-arch>`;
  const emulator = `<remotePackage path="emulator">${['linux', 'windows'].map((o) => `<archive><complete><size>1</size><checksum type="sha1">${'b'.repeat(40)}</checksum><url>${o}.zip</url></complete>${host(o, 'x64')}</archive>`).join('')}</remotePackage>`;
  assert.equal(parseIndex(emulator, { os: 'windows', arch: 'x64' })[0].archive.url, 'windows.zip');
  assert.equal(parseIndex(emulator, { os: 'macosx', arch: 'aarch64' })[0].archive, null);
});

test('an APK says what it needs, in both string formats', () => {
  for (const utf8 of [false, true]) {
    const m = parseManifest(binaryManifest({ pkg: SHOP, versionCode: 241, versionName: '2.4.1', min: 26, target: 34, utf8 }));
    assert.deepEqual(m, { pkg: SHOP, versionCode: 241, versionName: '2.4.1', minSdk: 26, targetSdk: 34, maxSdk: null, split: false });
  }
  assert.equal(parseManifest(binaryManifest({ pkg: SHOP, min: 21 })).targetSdk, 21);
});

test('on which Android versions an app can run, and why not', () => {
  const app = { minSdk: 26, maxSdk: null, targetSdk: 33, abis: [] };
  const why = (o, api, abis = expectedAbis(api, 'x86_64')) => cannotRun({ ...app, ...o }, api, abis)?.code ?? null;
  assert.deepEqual([why({}, '24'), why({}, '26'), why({}, '36.1')], ['mb_fit_min', null, null]);
  assert.equal(why({ maxSdk: 30 }, '34'), 'mb_fit_max');
  assert.deepEqual([why({ minSdk: 19, targetSdk: 22 }, '33'), why({ minSdk: 19, targetSdk: 22 }, '34'), why({ minSdk: 19, targetSdk: 23 }, '35')], [null, 'mb_fit_target', 'mb_fit_target']);
  // ARM apps: translated from Android 11 up, 32-bit ones in 11 only.
  assert.deepEqual(['29', '30', '34'].map((v) => why({ abis: ['arm64-v8a'] }, v)), ['mb_fit_abi', null, null]);
  assert.deepEqual(['29', '30', '34'].map((v) => why({ abis: ['armeabi-v7a'] }, v)), ['mb_fit_abi', null, 'mb_fit_abi']);
  assert.equal(why({ abis: ['arm64-v8a', 'x86_64'] }, '29'), null);
});

const node = (a, inner = '') => `<node ${Object.entries({ text: '', 'resource-id': '', class: 'android.widget.Button', package: SHOP, 'content-desc': '', clickable: 'true', password: 'false', focused: 'false', ...a }).map(([k, v]) => `${k}="${v}"`).join(' ')}>${inner}</node>`;
test('exploring: the menu first, never what could order, pay or delete, nothing twice', () => {
  const rows = [0, 1, 2, 3, 4].map((i) => node({ text: `Item ${'abcde'[i]}`, 'resource-id': 'a:id/row', bounds: `[0,${400 + i * 60}][300,${450 + i * 60}]` })).join('');
  const nodes = parseScreen(
    `<hierarchy>${node(
      { bounds: '[0,0][300,1000]', clickable: 'false', class: 'android.view.View' },
      node({ text: 'Detail', bounds: '[0,0][100,50]' }) + node({ text: 'Bayar sekarang', bounds: '[0,60][100,110]' }) + node({ 'content-desc': 'Delete account', bounds: '[0,120][100,170]' }) + node({ 'resource-id': 'a:id/btn_logout', bounds: '[0,180][100,230]' }) + node({ text: '14', bounds: '[0,240][100,290]' }) + node({ text: 'Nama', class: 'android.widget.EditText', bounds: '[0,300][100,350]' }) + node({ text: 'Lain', package: 'com.other', bounds: '[0,355][100,390]' }) + rows + node({ text: 'Beranda', bounds: '[0,900][100,990]' }),
    )}</hierarchy>`,
  );
  const done = new Map();
  const order = [];
  for (let n; (n = nextTap(nodes, SHOP, done)); ) {
    order.push(n.label);
    done.set(n.key, 1);
    if (n.row) done.set(n.row, (done.get(n.row) || 0) + 1);
  }
  assert.deepEqual(order, ['Beranda', 'Detail', 'Item a', 'Item b', 'Item c']);
  assert.notEqual(screenKey(nodes), screenKey(nodes.slice(0, 3)));
  assert.deepEqual([worst(['ok', 'bad', 'warn']), worst(['ok', 'skip', 'warn']), worst(['ok', 'skip']), worst(['skip', null])], ['bad', 'warn', 'ok', null]);
});

/* ---------------- The whole module ---------------- */

const PORT = 5297;
const API = `http://127.0.0.1:${PORT}`;
let dir;
let server;
let google;
let log = '';

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-lab-'));
  const image = await zip([[`${ABI}/system.img`, 'system'], [`${ABI}/build.prop`, 'ro.system.product.cpu.abilist=x86_64,arm64-v8a\n']]);
  const sha1 = crypto.createHash('sha1').update(image).digest('hex');
  const licence = '<license id="android-sdk-license" type="text">The licence</license>';
  const files = {
    '/repository2-3.xml': `${licence}${pack('emulator')}${pack('platform-tools')}`,
    '/sys-img/google_apis/sys-img2-3.xml': `${licence}${pack(`system-images;android-34;google_apis;${ABI}`, { size: image.length, sha1, url: 'good.zip' })}${pack(`system-images;android-33;google_apis;${ABI}`, { size: image.length, url: 'good.zip' })}${pack(`system-images;android-24;google_apis;${ABI}`, { size: 1 })}`,
    '/sys-img/google_apis/good.zip': image,
  };
  // The connection breaks halfway the first time: the download has to go on where it stopped.
  let broken = false;
  google = http.createServer((req, res) => {
    const body = files[req.url];
    if (!body) return res.writeHead(404).end();
    const from = Number(req.headers.range?.match(/bytes=(\d+)-/)?.[1] || 0);
    if (from) return res.writeHead(206).end(body.subarray(from));
    if (req.url.endsWith('.zip') && !broken) {
      broken = true;
      res.writeHead(200, { 'content-length': body.length });
      return res.write(body.subarray(0, 100), () => setTimeout(() => res.destroy(), 50));
    }
    return res.end(body);
  });
  await new Promise((r) => google.listen(0, '127.0.0.1', r));
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      QA_AUTH: '',
      DATA_DIR: path.join(dir, 'data'),
      FAKE_ADB_DIR: path.join(dir, 'adb'),
      ADB_PATH: path.join(ROOT, 'tests', 'fake-adb.mjs'),
      EMULATOR_PATH: path.join(ROOT, 'tests', 'fake-emulator.mjs'),
      ANDROID_TOOLS_DIR: path.join(dir, 'tools'),
      ANDROID_EMULATOR_HOME: path.join(dir, 'home'),
      ANDROID_REPO_URL: `http://127.0.0.1:${google.address().port}`,
      EMULATOR_SETTLE_SEC: '0',
    },
  });
  server.stdout.on('data', (c) => (log += c));
  server.stderr.on('data', (c) => (log += c));
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${API}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server did not start\n${log}`);
});
after(async () => {
  server?.kill();
  google?.close();
  // The stand-in emulators end when their file is gone.
  await new Promise((r) => setTimeout(r, 500));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const json = async (url, init) => {
  const res = await fetch(`${API}/api/mobile${url}`, init);
  const body = await res.json();
  return res.ok ? body : Promise.reject(Object.assign(new Error(body.error), body));
};
const post = (url, body) => json(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const until = async (look, what, ms = 60_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const hit = await look();
    if (hit) return hit;
  }
  throw new Error(`timed out: ${what}\n${log}`);
};
const send = (name, body, headers = {}) => json(`/apks?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'content-type': 'application/vnd.android.package-archive', ...headers }, body });
const finished = (id) => until(async () => ((await json(`/apptest/${id}`)).status !== 'running' ? json(`/apptest/${id}`) : null), 'the test to finish', 300_000);
const IMAGE = `system-images;android-34;google_apis;${ABI}`;

test('download an Android version: licence first, a broken connection, a wrong checksum', async () => {
  const lab = await json('/lab');
  assert.deepEqual(lab.images.map((x) => [x.api, x.installed]), [['34', false], ['33', false], ['24', false]]);
  assert.equal((await json('/sdk/licence/android-sdk-license')).text, 'The licence');
  await assert.rejects(post('/sdk', { ids: [IMAGE] }), code('mb_licence'));
  await assert.rejects(post('/sdk', { ids: ['../evil'], licences: ['android-sdk-license'] }), code('mb_no_image'));
  await post('/sdk', { ids: [IMAGE, IMAGE.replace('34', '33')], licences: ['android-sdk-license'] });
  const done = await until(async () => {
    const x = await json('/lab');
    return x.jobs.length === 1 && x.jobs[0].state === 'error' && x;
  }, 'the downloads');
  assert.deepEqual(done.images.map((x) => x.installed), [true, false, false]);
  assert.deepEqual(done.images[0].abis, ['x86_64', 'arm64-v8a']);
  assert.equal(done.jobs[0].error.code, 'mb_sdk_checksum');
  await until(() => fs.readdirSync(path.join(dir, 'tools', '.tmp')).length === 0, 'nothing half-finished to be left');
});

let shop;
let crashing;
test('upload: what the app is, and which versions can run it', async () => {
  shop = await send('toko ánd.apk', await makeApk({ pkg: SHOP, versionName: '2.4.1', min: 24, target: 34, abis: ['arm64-v8a'] }));
  crashing = await send('crash.apk', await makeApk({ pkg: SHOP, min: 26, target: 34, note: 'CRASH-ON-OPEN' }));
  assert.deepEqual([shop.name, shop.pkg, shop.versionName, shop.abis], ['toko ánd.apk', SHOP, '2.4.1', ['arm64-v8a']]);
  await assert.rejects(send('x.apk', 'PK\x03\x04 not really'), code('mb_not_apk'));
  await assert.rejects(send('x.apk', await zip([['base/manifest/AndroidManifest.xml', 'bundle']])), code('mb_not_apk'));
  await assert.rejects(send('x.apk', await makeApk({ pkg: SHOP, min: 24 }), { origin: 'https://evil.example' }), /may not upload/);
  const { apks } = await json('/lab');
  assert.deepEqual(apks.map((a) => a.id).sort(), [shop.id, crashing.id].sort(), 'what was refused is not kept');
  const fit = Object.fromEntries(Object.entries(apks.find((a) => a.id === crashing.id).fit).map(([k, v]) => [k, v?.code ?? null]));
  assert.deepEqual(fit, { 24: 'mb_fit_min', 33: null, 34: null });
});

test('an automatic test on two phones: every check, explored, put back, phones off', async () => {
  await assert.rejects(post('/apptest', { apk: shop.id, phones: [] }), code('mb_no_phones'));
  await assert.rejects(post('/apptest', { apk: shop.id, phones: [{ model: 'pixel-8', api: '33' }] }), code('mb_image_missing'));
  await assert.rejects(post('/apptest', { apk: shop.id, phones: [{ model: 'nokia', api: '34' }] }), code('mb_no_model'));
  const { test: saved } = { test: await post('/tests', { name: 'Masuk', steps: [{ type: 'launch', pkg: SHOP }, { type: 'see', text: 'Masuk ke akun' }, { type: 'tap', sel: { by: 'id', value: `${SHOP}:id/password` } }, { type: 'text', secret: 'password' }] }) };
  const body = { apk: shop.id, phones: [{ model: 'pixel-8', api: '34' }, { model: 'small', api: '34' }], checks: ['dark', 'font', 'landscape', 'offline', 'explore'], testId: saved.id };
  await assert.rejects(post('/apptest', body), code('mb_no_secret'));
  const started = await post('/apptest', { ...body, secrets: { password: 'sangat-rahasia' } });
  await assert.rejects(post('/apptest', body), code('mb_apptest_busy'));
  await assert.rejects(post('/virtual', { model: 'pixel-8', api: '34' }), code('mb_apptest_busy'));

  // Watching is fine, touching is not.
  const serial = await until(async () => (await json(`/apptest/${started.id}`)).phones.find((p) => p.state === 'testing')?.serial, 'testing');
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/mobile?serial=${serial}`);
  const msgs = [];
  ws.on('message', (d, binary) => msgs.push(binary ? { t: 'frame' } : JSON.parse(d)));
  await until(() => msgs.some((x) => x.t === 'frame'), 'a frame');
  assert.equal(msgs.find((x) => x.t === 'state').auto, true);
  ws.send(JSON.stringify({ id: 1, cmd: 'act', args: { type: 'tap', x: 0.5, y: 0.5 } }));
  assert.equal((await until(() => msgs.find((x) => x.t === 'reply' && x.id === 1), 'a reply')).code, 'mb_auto_busy');

  const r = await finished(started.id);
  assert.equal((await until(() => msgs.find((x) => x.t === 'closed'), 'told that it is over')).code, 'mb_auto_done');
  assert.deepEqual(r.phones.map((p) => [p.name, p.error, p.verdict]), [['Pixel 8', null, 'ok'], ['HD+ 6.5"', null, 'ok']], JSON.stringify(r.phones, null, 1));
  const [p] = r.phones;
  assert.deepEqual(p.checks.map((c) => [c.id, c.state]), ['install', 'open', 'test', 'dark', 'font', 'landscape', 'explore', 'offline'].map((id) => [id, 'ok']));
  assert.ok(p.startMs > 800 && p.memMb > 90);
  const explore = p.checks.find((c) => c.id === 'explore');
  assert.ok(explore.taps >= 1 && explore.screens >= 1 && explore.shots.length >= 1, JSON.stringify(explore));
  const shot = await fetch(`${API}/api/mobile/apptest/${r.id}/shot/${p.checks[1].shots[0]}`);
  assert.equal(shot.headers.get('content-type'), 'image/png');
  await assert.rejects(json(`/apptest/${r.id}/shot/..%2F..%2Fjob`), code('mb_shot_gone'));
  const calls = fs.readFileSync(path.join(dir, 'adb', 'calls.txt'), 'utf8');
  assert.ok(calls.lastIndexOf('cmd uimode night no') > calls.lastIndexOf('cmd uimode night yes'), 'dark mode was put back');
  assert.deepEqual((await json('/lab')).phones, [], 'the phones are off');
  const csv = await (await fetch(`${API}/api/mobile/apptest/${r.id}/results.csv`)).text();
  assert.match(csv, /"Pixel 8","14","open","ok"/);
  // The password went to the phone and nowhere else.
  const files = fs.readdirSync(path.join(dir, 'data'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  assert.ok(!files.some((f) => fs.readFileSync(path.join(f.parentPath, f.name)).includes('sangat-rahasia')));
  assert.ok(!JSON.stringify(r).includes('sangat-rahasia'));
});

test('an app that crashes when it opens, and a test that is stopped', async () => {
  const r = await finished((await post('/apptest', { apk: crashing.id, phones: [{ model: 'pixel-8', api: '34' }], checks: ['dark', 'explore'] })).id);
  assert.equal(r.verdict, 'bad');
  assert.deepEqual(r.phones[0].checks.map((c) => [c.id, c.state, c.fail?.code]), [['install', 'ok', undefined], ['open', 'bad', 'mb_app_crashed']]);
  assert.match(r.phones[0].crashes[0].title, /IllegalStateException/);

  const long = await post('/apptest', { apk: shop.id, phones: [{ model: 'pixel-8', api: '34' }, { model: 'small', api: '34' }], checks: ['explore'] });
  await json(`/apptest/${long.id}`, { method: 'DELETE' });
  const stopped = await finished(long.id);
  assert.deepEqual([stopped.status, stopped.phones[1].state], ['cancelled', 'cancelled']);
  assert.deepEqual((await json('/lab')).phones, []);
  assert.equal((await json('/apptests')).tests.length, 3);
  await json(`/apptest/${long.id}?purge=1`, { method: 'DELETE' });
  assert.equal((await json('/apptests')).tests.length, 2);
});

test('an app opened by itself on a virtual phone, with a live screen that follows the finger', async () => {
  await assert.rejects(post('/virtual', { model: 'pixel-8', api: '34', apk: crypto.randomUUID() }), code('mb_apk_gone'));
  const settings = { 'system/font_scale': '2', 'system/accelerometer_rotation': '0', 'system/user_rotation': '1', 'global/wifi_on': '0', 'global/mobile_data': '0' };
  fs.writeFileSync(path.join(dir, 'adb', 'left.json'), JSON.stringify({ night: 'yes', locale: 'ar', settings }));
  const { name, serial } = await post('/virtual', { model: 'pixel-8', api: '34', apk: shop.id });
  assert.equal((await json('/lab')).phones[0].app, 'toko ánd.apk');
  await until(async () => (await json('/lab')).phones[0]?.state === 'ready', 'the phone');
  // Somebody gave this phone a PIN: until it is entered, Android hides the app that was just installed.
  const lock = path.join(dir, 'adb', serial, 'locked');
  fs.writeFileSync(lock, '');
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/mobile?serial=${serial}`);
  const messages = [];
  let picture = null;
  let pictures = 0;
  ws.on('message', (data, isBinary) => (isBinary ? (pictures++, (picture = data)) : messages.push(JSON.parse(data))));
  const last = (t) => messages.findLast((x) => x.t === t);
  try {
    await until(() => last('starting')?.starting?.step === 'unlock', 'the question for the PIN');
    fs.rmSync(lock);
    // Installed and opened without anybody asking for it.
    await until(() => messages.some((x) => x.t === 'starting' && x.starting === null), 'the app');
    assert.deepEqual(messages.filter((x) => x.t === 'starting').map((x) => x.starting?.step ?? null), ['install', 'unlock', 'open', null]);
    await until(() => last('state').pkg === SHOP, 'the state with the app');
    const phone = JSON.parse(fs.readFileSync(path.join(dir, 'adb', serial, 'state.json'), 'utf8'));
    assert.deepEqual([phone.night, phone.locale, ...Object.keys(settings).map((k) => phone.settings[k])], ['no', '', '1.0', '1', '0', '1', '1'], 'nothing left of the conditions of last time');
    assert.equal((await json('/lab')).phones[0].app, null, 'once, not again at the next visit');
    // Two files with the same package and version: which one is on the phone, and that it is open.
    const other = await send('toko ánd (1).apk', await makeApk({ pkg: SHOP, versionName: '2.4.1', min: 24, target: 34, abis: ['arm64-v8a'], note: 'second build' }));
    let n = 0;
    const ask = async (cmd, args) => {
      const id = `ask${++n}`;
      ws.send(JSON.stringify({ id, cmd, args }));
      return (await until(() => messages.find((x) => x.t === 'reply' && x.id === id), cmd)).result;
    };
    await until(() => last('front')?.pkg === SHOP, 'the app in front');
    assert.deepEqual((await ask('installed')).installed, [{ pkg: SHOP, name: shop.name, apks: [shop.id], read: true }]);
    await ask('installApk', { apk: other.id });
    assert.deepEqual((await ask('installed')).installed, [{ pkg: SHOP, name: other.name, apks: [other.id], read: true }]);
    await json(`/apks/${other.id}`, { method: 'DELETE' });
    assert.deepEqual((await ask('installed')).installed[0].apks, [], 'the file is gone, the app is not');
    await ask('app', { action: 'stop' });
    await until(() => last('front').pkg.endsWith('launcher'), 'the home screen in front');
    await ask('app', { action: 'open' });
    await until(() => last('front').pkg === SHOP, 'the app in front again');
    // Pixels, with their size in front.
    await until(() => last('live')?.on && picture?.[0] === 1, 'the live screen');
    assert.deepEqual([picture.readUInt16BE(2), picture.readUInt16BE(4), picture.length], [432, 959, 8 + 432 * 959 * 4]);
    // Looking away and back is not a failure: the live screen is there every time.
    let id = 0;
    const tell = (cmd, args) => ws.send(JSON.stringify({ id: ++id, cmd, args }));
    for (let i = 0; i < 4; i++) {
      tell('view', { on: false });
      await until(() => last('live').on === false, 'the live screen to stop');
      picture = null;
      tell('view', { on: true });
      await until(() => last('live').on && picture?.[0] === 1, `the live screen again, time ${i + 1}`);
    }
    // A picture that is the same as the one before is not sent again.
    const repeat = path.join(dir, 'adb', serial, 'repeat');
    fs.writeFileSync(repeat, '');
    tell('view', { on: false });
    await until(() => last('live').on === false, 'the live screen to stop');
    const shown = pictures;
    tell('view', { on: true });
    await until(() => last('live').on && pictures > shown, 'the live screen with repeated pictures');
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(pictures - shown <= 2, `2 different pictures of 22, sent ${pictures - shown}`);
    fs.rmSync(repeat);
    // One jump of the mouse becomes a finger that slides; then a key.
    const before = pictures;
    tell('touch', { s: 'down', x: 0.5, y: 0.8 });
    tell('touch', { s: 'up', x: 0.5, y: 0.2 });
    tell('act', { type: 'text', text: 'a@B %s' });
    tell('act', { type: 'key', key: 'back' });
    const file = path.join(dir, 'adb', serial, 'touches');
    const seen = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : []);
    await until(() => seen().includes('key GoBack') && seen().some((x) => x.endsWith(',0')), 'the touches');
    const finger = seen().filter((x) => !/^(key|letter)/.test(x)).map((x) => x.split(',').map(Number));
    assert.deepEqual([finger[0], finger.at(-1)], [[540, 1920, 1], [540, 480, 0]]);
    assert.deepEqual(seen().filter((x) => /^(key|letter)/.test(x)), ['letter a', 'letter @', 'letter B', 'letter  ', 'letter %', 'letter s', 'key GoBack'], 'typed on the keyboard of the emulator, in order');
    assert.ok(finger.length > 8, 'in small steps');
    assert.ok(finger.every((x, i) => !i || x[1] <= finger[i - 1][1]), 'all the way up');
    await until(() => pictures > before, 'a new picture');
    // A finger that keeps moving stays with the mouse, however many places it was told.
    const lifts = () => seen().filter((x) => x.endsWith(',0')).length;
    const lifted = lifts();
    tell('touch', { s: 'down', x: 0.5, y: 0.5 });
    for (let i = 0; i < 90; i++) {
      tell('touch', { s: 'move', x: 0.5, y: i % 2 ? 0.5 : 0.6 });
      await new Promise((r) => setTimeout(r, 10));
    }
    tell('touch', { s: 'up', x: 0.5, y: 0.5 });
    const sent = Date.now();
    await until(() => lifts() > lifted, 'the finger to lift');
    assert.ok(Date.now() - sent < 1000, `the finger is ${Date.now() - sent} ms behind`);
    // The graphics card lets go of the phone: every pixel transparent.
    fs.writeFileSync(path.join(dir, 'adb', serial, 'lost'), '');
    tell('touch', { s: 'down', x: 0.5, y: 0.5 });
    tell('touch', { s: 'up', x: 0.5, y: 0.5 });
    assert.equal((await until(() => last('screen'), 'the lost screen')).code, 'mb_screen_lost');
    assert.equal((await json('/lab')).phones[0].broken, true);
    fs.rmSync(path.join(dir, 'adb', serial, 'lost'));
  } finally {
    ws.close();
  }
  await until(async () => !(await json('')).devices.find((d) => d.serial === serial)?.inUse, 'the phone to be free');
  // Opened again: a fresh start instead of the phone without a picture.
  assert.equal((await post('/virtual', { model: 'pixel-8', api: '34' })).name, name);
  assert.deepEqual((await json('/lab')).phones.map((p) => [p.state, p.broken, p.fast]), [['starting', false, false]]);
  await json(`/virtual/${name}`, { method: 'DELETE' });
});

test('how far a phone is with starting: by its steps, and never done before it is', () => {
  const usual = { power: 10_000, android: 60_000, apps: 2000, calm: 8000 };
  const at = (step, inStep, more) => bootView({ at: 0, step, stepAt: 100_000, usual, ...more }, 100_000 + inStep);
  assert.deepEqual(at('power', 0), { step: 'power', ms: 100_000, pct: 0, leftMs: 80_000, late: false, first: false });
  assert.deepEqual([at('android', 30_000).pct, at('android', 30_000).leftMs], [50, 40_000]);
  const long = at('android', 600_000);
  assert.deepEqual([long.pct < 88, long.late, long.leftMs], [true, true, 10_000], 'a step that takes long does not run on into the next');
  assert.ok(at('calm', 600_000).pct <= 99);
  assert.ok(at('calm', 0).pct > long.pct);
  assert.equal(bootView({ at: 0, step: 'power', stepAt: 0, usual: {}, first: true }, 1000).first, true);
});

test('a virtual phone to use by hand, and making room again', async () => {
  const { name, serial } = await post('/virtual', { model: 'galaxy-tab-s9', api: '34' });
  const { boot } = (await json('/lab')).phones[0];
  assert.deepEqual([['power', 'android', 'apps', 'calm'].includes(boot.step), boot.first, boot.pct < 100], [true, true, true]);
  assert.equal((await post('/virtual', { model: 'galaxy-tab-s9', api: '34' })).name, name, 'the same phone, not a second one');
  await assert.rejects(post('/virtual', { model: 'pixel-8', api: '34' }), code('mb_virtual_full'));
  await until(async () => (await json('/lab')).phones[0]?.state === 'ready', 'the phone');
  assert.equal((await json('/lab')).phones[0].boot, null);
  const found = (await json('')).devices.find((d) => d.serial === serial);
  assert.deepEqual([found.name, found.virtual, found.inUse], ['Galaxy Tab S9', true, false]);
  await assert.rejects(json('/sdk/android/34', { method: 'DELETE' }), code('mb_image_used'));
  await json(`/virtual/${name}`, { method: 'DELETE' });
  assert.deepEqual((await json('/lab')).phones, []);
  await json('/sdk/android/34', { method: 'DELETE' });
  assert.equal((await json('/lab')).images[0].installed, false);
  await json(`/apks/${shop.id}`, { method: 'DELETE' });
  assert.deepEqual((await json('/lab')).apks.map((a) => a.id), [crashing.id]);
});
