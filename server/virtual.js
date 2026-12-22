/* Mobile App module: virtual phones, the Android emulator started without a window. Each is one screen
 * size (a phone model) with one Android version. It is Google's Android, not the software of Samsung
 * or Xiaomi: what differs per model here is the size and density of the screen.
 *
 * A phone that was used before starts faster; its files are in tools/avd. Phones nobody uses are
 * stopped after a while, and all of them when the server stops: each takes 2 GB of memory. */

import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { adb, shell, command, mobileError } from './adb.js';
import { centre, parseScreen } from './mobile-ui.js';
import { sdkDir, emulatorBin, findImage, androidName, hostAbi } from './android-sdk.js';

/** Screen sizes in pixels and dots per inch, as the phones report them, and from corner to corner in inches. */
export const MODELS = Object.freeze([
  { id: 'pixel-8', name: 'Pixel 8', w: 1080, h: 2400, dpi: 420, inch: 6.2 },
  { id: 'galaxy-s24', name: 'Galaxy S24', w: 1080, h: 2340, dpi: 480, inch: 6.2 },
  { id: 'galaxy-a55', name: 'Galaxy A55', w: 1080, h: 2340, dpi: 420, inch: 6.6 },
  { id: 'small', name: 'HD+ 6.5"', w: 720, h: 1600, dpi: 320, inch: 6.5, small: true },
  { id: 'galaxy-tab-s9', name: 'Galaxy Tab S9', w: 1600, h: 2560, dpi: 340, inch: 11, tablet: true },
]);

const MAX = Math.max(1, Number(process.env.MAX_EMULATORS) || 1);
const IDLE_MS = 15 * 60_000;
const BOOT_MS = Number(process.env.EMULATOR_BOOT_SEC || 600) * 1000;
const SETTLE_MS = Number(process.env.EMULATOR_SETTLE_SEC ?? 120) * 1000;
const PORTS = Array.from({ length: 8 }, (_, i) => 5570 + i * 2); // adb looks for emulators up to 5585 by itself
const avdHome = () => path.join(sdkDir(), 'avd');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @type {Map<string, {name: string, model: object, api: string, port: number, serial: string, state: 'starting'|'ready'|'stopping', at: number, used: number, child: object, log: string, ready: Promise<void>, ended: Promise<void>}>} */
const phones = new Map();
let isBusy = () => false; // is somebody using this serial? Given by mobile.js.
export const whenBusy = (fn) => (isBusy = fn);

const nameOf = (model, api) => `wqa_${model.id}_${String(api).replace('.', '_')}`;
export const phoneTitle = (p) => `${p.model.name} · Android ${androidName(p.api)}`;
export const virtualPhones = () => [...phones.values()].map((p) => ({ name: p.name, model: p.model.id, title: p.model.name, android: androidName(p.api), api: p.api, serial: p.serial, state: p.state, fast: p.fast, broken: !!p.broken, at: p.at, app: p.app?.name || null, boot: p.state === 'starting' ? bootView(p) : null }));
export const virtualBySerial = (serial) => [...phones.values()].find((p) => p.serial === serial) || null;

/* ---- How far a phone is with starting ---- */

/** The steps of a start, as they really happen (see boot), and how long each takes the first time on a laptop. */
const BOOT_STEPS = { power: 10_000, android: 120_000, apps: 5000, calm: 25_000 };
const timesFile = (name) => path.join(avdHome(), `${name}.avd`, 'wqa-boot.json');

/** On to the next step; without a step the start is over, and how long it took is kept for the next time. */
function bootStep(p, step) {
  const now = Date.now();
  if (p.step) p.took[p.step] = now - p.stepAt;
  p.step = step;
  p.stepAt = now;
  if (!step) fs.writeFile(timesFile(p.name), JSON.stringify(p.took)).catch(() => {});
}

/**
 * How far a start is: { step, ms, pct, leftMs, late, first }. A step that is done counts in full; the one going on by
 * the time it took this phone before, and never as done before it is. `late`: it takes longer than last time.
 */
export function bootView({ at, step, stepAt, usual, first }, now = Date.now()) {
  const ids = Object.keys(BOOT_STEPS);
  const i = Math.max(0, ids.indexOf(step));
  const time = (id) => Math.max(500, usual[id] ?? BOOT_STEPS[id]);
  const sum = (list) => list.reduce((n, id) => n + time(id), 0);
  const inStep = now - stepAt;
  const done = sum(ids.slice(0, i)) + Math.min(inStep, time(step) * 0.95);
  return { step, ms: now - at, pct: Math.min(99, Math.floor((100 * done) / sum(ids))), leftMs: sum(ids.slice(i)) - Math.min(inStep, time(step)), late: inStep > time(step) * 1.2 + 3000, first: !!first };
}

export function findModel(id) {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw mobileError(404, 'mb_no_model', {}, 'This phone is not in the list.');
  return m;
}

/* ---------------- Can this computer do it? ---------------- */

let accel = null;
/** Without the processor's virtualisation the emulator is too slow to use: { ok, message }. */
export function acceleration() {
  accel ??= new Promise((resolve) => {
    const [cmd, args] = command(emulatorBin(), ['-accel-check']);
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    const read = (c) => (text += c);
    p.stdout.on('data', read);
    p.stderr.on('data', read);
    const timer = setTimeout(() => p.kill(), 20_000);
    p.on('error', (err) => (clearTimeout(timer), resolve({ ok: false, message: err.message })));
    p.on('close', () => {
      clearTimeout(timer);
      const [, code, message] = text.match(/accel:\s*\n(\d+)\s*\n([^\n]*)/) || [];
      resolve({ ok: code === '0', message: (message || text.trim().split('\n')[0] || '').trim().slice(0, 300) });
    });
  }).then((r) => {
    if (!r.ok) accel = null; // turned on later: look again
    return r;
  });
  return accel;
}

/* ---------------- Starting ---------------- */

/** The files that describe a virtual phone (what avdmanager would write, without needing Java). */
async function writeAvd(name, model, image) {
  const dir = path.join(avdHome(), `${name}.avd`);
  await fs.mkdir(dir, { recursive: true });
  const ini = (o) => `${Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n')}\n`;
  await fs.writeFile(path.join(avdHome(), `${name}.ini`), ini({ 'avd.ini.encoding': 'UTF-8', path: dir, 'path.rel': `avd/${name}.avd`, target: `android-${image.dir}` }));
  await fs.writeFile(
    path.join(dir, 'config.ini'),
    ini({
      AvdId: name,
      'PlayStore.enabled': 'false',
      'abi.type': hostAbi(),
      'avd.ini.displayname': `${model.name} Android ${image.name}`,
      'avd.ini.encoding': 'UTF-8',
      'disk.dataPartition.size': '6G',
      'hw.accelerometer': 'yes',
      'hw.audioInput': 'no',
      'hw.battery': 'yes',
      'hw.camera.back': 'emulated',
      'hw.camera.front': 'emulated',
      'hw.cpu.arch': hostAbi() === 'arm64-v8a' ? 'arm64' : hostAbi(),
      'hw.cpu.ncore': Math.min(4, Math.max(2, Math.floor(os.cpus().length / 2))),
      'hw.gpu.enabled': 'yes',
      'hw.gpu.mode': 'auto', // -gpu decides at every start
      'hw.initialOrientation': 'portrait',
      'hw.keyboard': 'yes',
      'hw.lcd.density': model.dpi,
      'hw.lcd.height': model.h,
      'hw.lcd.width': model.w,
      'hw.mainKeys': 'no',
      'hw.ramSize': Number(image.api) >= 37 ? 4096 : 2048, // the least Android 17 starts with
      'hw.sdCard': 'no',
      'image.sysdir.1': `system-images/android-${image.dir}/google_apis/${hostAbi()}/`,
      showDeviceFrame: 'no',
      'tag.display': 'Google APIs',
      'tag.id': 'google_apis',
      'vm.heapSize': 256,
    }),
  );
}

const portFree = (port) =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });

const GRPC = 3000;
async function freePort() {
  for (const port of PORTS) {
    if ([...phones.values()].some((p) => p.port === port)) continue;
    if ((await portFree(port)) && (await portFree(port + 1)) && (await portFree(port + GRPC))) return port;
  }
  throw mobileError(409, 'mb_virtual_full', { max: MAX }, 'No room for another virtual phone.');
}

let starting = Promise.resolve();
/** Start a virtual phone, or return the one that runs already. `ready` resolves when Android is up. */
export function startPhone({ model: id, api, app, fast = false } = {}) {
  const go = starting.then(() => launch(findModel(id), api, fast === true)).then((p) => {
    if (app) p.app = app; // installed and opened as soon as somebody opens the phone (mobile.js)
    return p;
  });
  starting = go.catch(() => {});
  return go;
}

// Drawn by the processor: 5 to 9 pictures per second instead of about 20, but always right. With the graphics
// card ("host") an Intel laptop showed a black or garbled screen now and then, while the app itself ran fine.
export const FIXED_GPU = process.env.EMULATOR_GPU || null; // else the tester picks: steady or fast

async function launch(model, api, fast) {
  const gpu = FIXED_GPU || (fast ? 'host' : 'swiftshader');
  const image = await findImage(api);
  if (!image.installed) throw mobileError(409, 'mb_image_missing', { name: image.name }, `Android ${image.name} is not downloaded yet.`);
  const name = nameOf(model, image.api);
  const running = phones.get(name);
  if (running && running.state !== 'stopping') return running;
  if (running) await running.ended;
  if (phones.size >= MAX) throw mobileError(409, 'mb_virtual_full', { max: MAX }, `At most ${MAX} virtual phone(s) at the same time: stop the other one first.`);
  const hw = await acceleration();
  if (!hw.ok) throw mobileError(409, 'mb_no_accel', { message: hw.message }, `This computer cannot run virtual phones: ${hw.message}`);
  await writeAvd(name, model, image);
  // The emulator only accepts a folder as the SDK when these two are in it.
  for (const d of ['platforms', 'platform-tools']) await fs.mkdir(path.join(sdkDir(), d), { recursive: true });
  await adb(['start-server']).catch(() => {});
  const port = await freePort();
  const grpc = port + GRPC; // its live screen and touch (emulator-screen.js), with a token only this user can read
  // Without Vulkan: apps that draw with it (Flutter) left the screen blank after a few starts. They use OpenGL
  // instead. With the graphics card Android also has to put the screen together itself: when the emulator did
  // that, the screen turned black after switching apps or rotating.
  const off = gpu === 'host' ? '-Vulkan,-HostComposition' : '-Vulkan';
  const vulkan = process.env.EMULATOR_VULKAN === '1' ? [] : ['-feature', off];
  const [cmd, args] = command(emulatorBin(), ['-avd', name, '-port', String(port), '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-snapstorage', '-no-metrics', '-gpu', gpu, ...vulkan, '-grpc', String(grpc), '-grpc-use-token']);
  const before = await fs.readFile(timesFile(name), 'utf8').then(JSON.parse).catch(() => null);
  const child = spawn(cmd, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ANDROID_SDK_ROOT: sdkDir(), ANDROID_HOME: sdkDir(), ANDROID_AVD_HOME: avdHome() },
  });
  const p = { name, model, api: image.api, port, grpc, serial: `emulator-${port}`, state: 'starting', fast: gpu === 'host', at: Date.now(), used: Date.now(), child, log: '', exited: false, step: 'power', stepAt: Date.now(), took: {}, usual: before || {}, first: !before };
  const read = (c) => (p.log = (p.log + c).slice(-6000));
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  p.ended = new Promise((resolve) => {
    child.on('error', (err) => (read(`ERROR | ${err.message}\n`), resolve()));
    child.on('exit', resolve);
  }).then(() => {
    p.exited = true;
    if (phones.get(name) === p) phones.delete(name);
  });
  phones.set(name, p);
  if (p.fast) watchSleep(p);
  p.ready = boot(p).then(
    () => {
      bootStep(p, null);
      p.state = 'ready';
      p.used = Date.now();
    },
    async (err) => {
      await stopPhone(name).catch(() => {});
      throw err;
    },
  );
  p.ready.catch(() => {}); // whoever waits for it hears about it
  return p;
}

/**
 * A phone drawn by the graphics card does not survive the sleep of a laptop: Android and the app go on, but
 * the picture stays garbled until the phone starts again. Sleep is seen as a clock that jumps.
 */
function watchSleep(p) {
  let last = Date.now();
  const timer = setInterval(() => {
    if (p.exited) return clearInterval(timer);
    if (Date.now() - last > 30_000) p.broken = true;
    last = Date.now();
  }, 5000);
  timer.unref();
}

const lastError = (log) => (log.match(/^(?:ERROR|FATAL|PANIC)\s*[|:].*$/gm)?.at(-1) || log.trim().split('\n').at(-1) || '').replace(/^\w+\s*[|:]\s*/, '').trim().slice(0, 300);

async function boot(p) {
  const end = Date.now() + BOOT_MS;
  for (;;) {
    if (p.exited || p.state === 'stopping') throw mobileError(500, 'mb_boot_failed', { message: lastError(p.log) }, `The virtual phone did not start: ${lastError(p.log)}`);
    if (Date.now() > end) throw mobileError(504, 'mb_boot_slow', { min: Math.round(BOOT_MS / 60_000) }, 'The virtual phone took too long to start.');
    const up = await shell(p.serial, 'getprop sys.boot_completed', { timeoutMs: 8000 }).catch(() => null);
    if (up && p.step === 'power') bootStep(p, 'android'); // it answers: Android itself is loading now
    if (up?.out.trim() === '1') break;
    await sleep(1500);
  }
  bootStep(p, 'apps');
  // The package manager answers a little later than "boot completed".
  for (let i = 0; i < 30; i++) {
    const r = await shell(p.serial, 'pm path android', { timeoutMs: 15_000 }).catch(() => null);
    if (/^package:/m.test(r?.out || '')) break;
    await sleep(1000);
  }
  bootStep(p, 'calm');
  // No "… isn't responding" boxes over the app under test: crashes are read from the log.
  // Stays on and unlocked, and without animations: those keep Android from reading the screen's texts.
  await shell(p.serial, 'settings put global hide_error_dialogs 1; svc power stayon true; settings put system screen_off_timeout 1800000; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; wm dismiss-keyguard; input keyevent 224', { timeoutMs: 60_000 }).catch(() => {});
  // Conditions somebody set last time stay when the phone goes off without being released: start without them.
  await shell(p.serial, 'wm size reset; wm density reset; cmd uimode night no; settings put system font_scale 1.0; settings put system user_rotation 0; settings put system accelerometer_rotation 1; svc wifi enable; svc data enable', { timeoutMs: 60_000 }).catch(() => {});
  await settle(p);
  // A box that was already there (Android's own parts often hang during a slow start).
  for (let i = 0; i < 4; i++) {
    const { out } = await shell(p.serial, 'F=/data/local/tmp/wqa-boot.xml; uiautomator dump $F >/dev/null 2>&1; cat $F; rm -f $F', { timeoutMs: 30_000 }).catch(() => ({ out: '' }));
    const box = parseScreen(out).find((n) => /^android:id\/aerr_(wait|close)$/.test(n.id));
    if (!box) break;
    await shell(p.serial, `input tap ${centre(box).join(' ')}`).catch(() => {});
    await sleep(1500);
  }
}

/** Right after its start Android is busy for a while, and an app opened now looks slow or hangs: wait until it calms down. */
async function settle(p) {
  const cpu = async () => {
    const { out } = await shell(p.serial, 'head -1 /proc/stat', { timeoutMs: 15_000 });
    const n = out.trim().split(/\s+/).slice(1).map(Number);
    return { idle: n[3] + n[4], all: n.slice(0, 8).reduce((a, b) => a + b, 0) };
  };
  const end = Date.now() + SETTLE_MS;
  let calm = 0;
  let last = null;
  while (Date.now() < end && !p.exited && p.state !== 'stopping') {
    const now = await cpu().catch(() => null);
    if (last && now && now.all > last.all) calm = (now.idle - last.idle) / (now.all - last.all) > 0.5 ? calm + 1 : 0;
    if (calm >= 2) return;
    last = now;
    await sleep(3000);
  }
}

/* ---------------- Stopping ---------------- */

export async function stopPhone(name) {
  const p = phones.get(name);
  if (!p) return {};
  p.state = 'stopping';
  await adb(['emu', 'kill'], { serial: p.serial, timeoutMs: 10_000 }).catch(() => {});
  await Promise.race([p.ended, sleep(15_000)]);
  if (!p.exited) {
    // The emulator is two processes; on Windows ending the first one leaves the second.
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(p.child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => p.child.kill());
    else p.child.kill('SIGKILL');
    await Promise.race([p.ended, sleep(5000)]);
  }
  phones.delete(name);
  return {};
}

/** The files of the phones with this Android version (it is being removed). */
export async function dropPhones(api) {
  const names = MODELS.map((m) => nameOf(m, api));
  if (names.some((n) => phones.has(n))) throw mobileError(409, 'mb_image_used', {}, 'A virtual phone with this Android version is running: stop it first.');
  for (const n of names) {
    await fs.rm(path.join(avdHome(), `${n}.avd`), { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    await fs.rm(path.join(avdHome(), `${n}.ini`), { force: true });
  }
}

export const stopAllPhones = () => Promise.all([...phones.keys()].map((n) => stopPhone(n).catch(() => {})));

setInterval(() => {
  for (const p of phones.values()) {
    if (p.state !== 'ready') continue;
    if (isBusy(p.serial)) p.used = Date.now();
    else if (Date.now() - p.used > IDLE_MS) stopPhone(p.name).catch(() => {});
  }
}, 30_000).unref();
