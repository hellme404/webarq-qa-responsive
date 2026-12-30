/* Mobile App module: testing an Android app on a real phone or an emulator, through adb.
 *
 * A DeviceSession is one device in use by one tester: its screen streamed to the page (screenshots
 * one after another, sent only when something changed), taps and typing sent back, apps installed and
 * opened, conditions changed (dark mode, font size, …), evidence collected (screenshots, video, log,
 * crashes), performance measured, and steps recorded and played back as a test.
 *
 * The session lives on the server: reloading the page takes it up again. When nobody comes back for
 * a few minutes, or the tester releases the device, every condition is put back as it was found and
 * the collected evidence is removed. Test runs are saved results (server/store.js); saved tests are
 * in DATA_DIR/mobile-tests until deleted. Passwords are never saved: see `secret` in mobile-ui.js. */

import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { createStore, keepMs } from './store.js';
import { APK_MB, apkHash, findApk, hashFile, listApks, readApk, receiveApk } from './apk.js';
import { stopAllPhones, stopPhone, virtualBySerial, virtualPhones, whenBusy } from './virtual.js';
import { openScreen } from './emulator-screen.js';
import { stopAppTests } from './apptest.js';
import {
  adb,
  shell,
  spawnAdb,
  q,
  findAdb,
  command,
  findEmulator,
  mobileError,
  packageName,
  permissionName,
  deviceAddress,
  typedLines,
  parseDevices,
  parseProps,
  parsePackages,
  parseFront,
  parsePath,
  parsePackageInfo,
  parseLauncher,
  parseAmStart,
  installFailure,
  parseMemory,
  parseFrames,
  parseCpuTicks,
  parseLogLine,
  crashFinder,
} from './adb.js';
import { parseScreen, selectorAt, findOne, screenHas, typingSecret, centre, cleanSteps, secretsOf, deepLink, KEYCODES } from './mobile-ui.js';

export const MOBILE_LIMITS = Object.freeze({
  apkMb: APK_MB,
  videoSec: 180, // the most `screenrecord` allows
  coldStarts: 5,
  coldStartMs: 5000, // Android vitals: a cold start from 5 s up is excessive
  findSec: 10, // how long a replayed step waits for its element or text
  shots: 100,
  videos: 10,
});
const GRACE_MS = Number(process.env.MOBILE_GRACE_SEC || 300) * 1000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LOG_KEEP = 5000;
const FONT_SCALES = [0.85, 1, 1.15, 1.3, 1.5, 2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const oneLine = (s) => String(s ?? '').trim().split('\n')[0].slice(0, 300);

/** @type {Map<string, DeviceSession>} by serial */
const sessions = new Map();
const opening = new Map(); // serial → Promise<DeviceSession>
whenBusy((serial) => sessions.has(serial) || opening.has(serial));

/* ---------------- Devices and emulators ---------------- */

const props = new Map(); // serial → what does not change while it is connected

async function describe(serial) {
  const virtual = virtualBySerial(serial);
  // The next virtual phone can get the serial of the one before.
  const known = props.get(serial);
  if (known && known.of === (virtual?.name || '')) return known.d;
  const p = parseProps((await shell(serial, 'getprop', { timeoutMs: 8000 })).out);
  const d = {
    name: virtual?.model.name || [p['ro.product.manufacturer'], p['ro.product.model']].filter(Boolean).join(' ') || serial,
    android: p['ro.build.version.release'] || '?',
    sdk: Number(p['ro.build.version.sdk']) || 0,
    abi: p['ro.product.cpu.abi'] || '',
    virtual: !!virtual,
    avd: p['ro.boot.qemu.avd_name'] || p['ro.kernel.qemu.avd_name'] || '',
  };
  if (d.sdk) props.set(serial, { of: virtual?.name || '', d });
  return d;
}

/** The emulators created on this computer; null when the Android emulator is not installed. */
let avdList = { at: 0, names: null };
async function avds() {
  const bin = findEmulator();
  if (!bin) return null;
  if (Date.now() - avdList.at < 60_000) return avdList.names; // the page asks every few seconds
  const names = await new Promise((resolve) => {
    const [cmd, args] = command(bin, ['-list-avds']);
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => p.kill(), 8000);
    const done = () => {
      clearTimeout(timer);
      resolve(out.split(/\r?\n/).map((s) => s.trim()).filter((s) => /^[\w.-]+$/.test(s)));
    };
    p.stdout.on('data', (c) => (out += c));
    p.on('error', done);
    p.on('close', done);
  }).catch(() => []); // a broken emulator must not hide the connected phones
  avdList = { at: Date.now(), names };
  return names;
}

export async function listDevices() {
  if (!findAdb()) return { adb: false, devices: [], avds: null, limits: MOBILE_LIMITS };
  const [list, names] = await Promise.all([adb(['devices', '-l']), avds()]);
  // A virtual phone that is still starting is shown with the virtual phones only.
  const found = parseDevices(list.out).filter((d) => !['starting', 'stopping'].includes(virtualBySerial(d.serial)?.state));
  for (const serial of props.keys()) if (!found.some((d) => d.serial === serial && d.state === 'device')) props.delete(serial);
  const devices = await Promise.all(
    found.map(async (d) => ({
      ...d,
      ...(d.state === 'device' ? await describe(d.serial).catch(() => ({})) : {}),
      inUse: !!sessions.get(d.serial)?.client,
      canTake: canTake(sessions.get(d.serial)), // by a page on this computer
    })),
  );
  const running = new Set(devices.map((d) => d.avd).filter(Boolean));
  return { adb: true, devices, avds: names && names.map((name) => ({ name, running: running.has(name) })), limits: MOBILE_LIMITS };
}

/** A phone on the same network (developer options → Wireless debugging). */
export async function connectDevice({ address } = {}) {
  const to = deviceAddress(address);
  const { out, err } = await adb(['connect', to], { timeoutMs: 20_000 });
  if (!/^(already )?connected to/m.test(out)) throw mobileError(409, 'mb_connect_failed', { message: oneLine(out || err) }, oneLine(out || err));
  return { ok: true, serial: to };
}

export async function pairDevice({ address, code } = {}) {
  const to = deviceAddress(address, 0);
  const digits = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(digits)) throw mobileError(400, 'mb_bad_code', {}, 'The pairing code has 6 digits.');
  const { out, err } = await adb(['pair', to, digits], { timeoutMs: 20_000 });
  if (!/Successfully paired/i.test(out)) throw mobileError(409, 'mb_pair_failed', { message: oneLine(out || err) }, oneLine(out || err));
  return { ok: true };
}

export async function startEmulator({ name } = {}) {
  const known = (await avds()) || [];
  if (!known.includes(name)) throw mobileError(404, 'mb_no_avd', {}, 'This emulator does not exist on the QA server.');
  const p = spawn(...command(findEmulator(), ['-avd', name]), { detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    p.on('error', (e) => reject(mobileError(500, 'mb_adb_failed', { message: e.message }, e.message)));
    setTimeout(resolve, 500);
  });
  p.unref();
  return { ok: true };
}

/* ---------------- Saved tests ---------------- */

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const testGone = () => mobileError(404, 'mb_test_gone', {}, 'This test no longer exists.');
const testsDir = () => path.join(path.dirname(runs.folder()), 'mobile-tests');
const testFile = (id) => {
  if (!UUID.test(String(id))) throw testGone();
  return path.join(testsDir(), `${id}.json`);
};

export async function listTests() {
  const files = (await fs.readdir(testsDir()).catch(() => [])).filter((f) => f.endsWith('.json') && UUID.test(f.slice(0, -5)));
  const all = await Promise.all(files.map((f) => fs.readFile(path.join(testsDir(), f), 'utf8').then(JSON.parse).catch(() => null)));
  return all
    .filter((x) => x && Array.isArray(x.steps))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((x) => ({ id: x.id, name: x.name, pkg: x.pkg, steps: x.steps.length, secrets: secretsOf(x.steps), updatedAt: x.updatedAt }));
}

export async function getTest(id) {
  const file = testFile(id);
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    throw testGone();
  }
}

export async function saveTest({ id, name, pkg, steps } = {}) {
  const clean = cleanSteps(steps);
  const title = String(name ?? '').trim().slice(0, 120);
  if (!title) throw mobileError(400, 'mb_no_name', {}, 'Give the test a name.');
  const before = id ? await getTest(id) : null;
  const test = {
    id: before?.id || crypto.randomUUID(),
    name: title,
    pkg: pkg ? packageName(pkg) : clean.find((s) => s.type === 'launch')?.pkg || '',
    steps: clean,
    createdAt: before?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  await fs.mkdir(testsDir(), { recursive: true });
  const tmp = `${testFile(test.id)}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(test, null, 1));
  await fs.rename(tmp, testFile(test.id));
  return test;
}

export const removeTest = (id) => fs.rm(testFile(id), { force: true });

/* ---------------- Test runs (saved results) ---------------- */

const RUN_FIELDS = ['id', 'status', 'createdAt', 'finishedAt', 'name', 'testId', 'pkg', 'app', 'device', 'steps', 'results', 'crashes', 'stop', 'pass'];
const runView = (j) => Object.fromEntries(RUN_FIELDS.map((k) => [k, j[k] ?? null]));
const runs = createStore('mobile', {
  entry: (j) => ({
    id: j.id,
    status: j.status,
    createdAt: j.createdAt,
    name: j.name,
    testId: j.testId,
    pkg: j.pkg,
    device: j.device.name,
    android: j.device.android,
    steps: j.steps.length,
    passed: j.results.filter((r) => r.ok).length,
    pass: j.pass === true,
  }),
  toDisk: runView,
  fromDisk: (data) => data,
});
export const listRuns = () => runs.lines();
export async function getRun(id) {
  const j = await runs.find(id);
  if (!j) throw mobileError(404, 'mb_run_gone', {}, 'This test run is no longer on the server: it was deleted or is past its keeping time.');
  return { ...runView(j), expiresAt: j.finishedAt ? j.finishedAt + keepMs() : null };
}
export const removeRun = (id) => runs.discard(id);
export async function runShot(id, i) {
  const run = await getRun(id);
  if (!run.results[Number(i)]?.shot) throw mobileError(404, 'mb_shot_gone', {}, 'This file no longer exists.');
  return path.join(runs.dir(run.id), `step-${Number(i) + 1}.png`);
}

/* ---------------- One device in use ---------------- */

const lockedPhone = () => mobileError(409, 'mb_locked', {}, 'This phone has been locked since it started: enter its PIN first.');
const noApp = () => mobileError(400, 'mb_no_app', {}, 'Pick the app to test first.');
const autoBusy = () => mobileError(409, 'mb_auto_busy', {}, 'An automatic test is using this phone: you can watch, not touch.');
const runBusy = () => mobileError(409, 'mb_run_busy', {}, 'A test is running on this device: wait for it or stop it.');

const LIVE_SIDE = 960; // longest side of a picture of the live screen (shown at most 860 high): sharp enough to read, and quick
const ASKED = { dark: ['dark'], font: ['font'], rotation: ['auto', 'rotation', 'turned'], offline: ['wifi', 'data'], locale: ['locale'] };
/** A screen is never transparent: RGBA pixels that are, all over, mean that nothing is drawn any more. */
function seeThrough(pixels) {
  for (let i = 3; i < pixels.length; i += 4 * 1009) if (pixels[i]) return false;
  return true;
}
const TURN_MS = 2500; // how often to ask which way up the screen is
const LETTER_MS = 20; // without a pause between them letters get lost
const LIVE_TRIES = 3; // in a row, before screenshots over adb take over
const LIVE_KEYS = { back: 'GoBack', home: 'GoHome', recent: 'AppSwitch', enter: 'Enter', delete: 'Backspace', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };

const ROTATION = "dumpsys window displays | grep -m1 -oE 'mCurrentRotation=[A-Z_0-9]+|mRotation=[0-9]'";
/** "mCurrentRotation=ROTATION_90" or "mRotation=1" → 1; null when Android said something else. */
function quarterTurns(out) {
  const n = Number(/mCurrentRotation=ROTATION_(\d+)/.exec(out)?.[1] ?? NaN) / 90;
  const m = Number(/mRotation=(\d)/.exec(out)?.[1] ?? NaN);
  const v = Number.isInteger(n) ? n : m;
  return v >= 0 && v <= 3 ? v : null;
}

/** Before Android 10 the part about the displays does not name the app; asking for everything takes half as long again. */
const FRONT = (sdk) => `dumpsys window${sdk >= 29 ? ' displays' : ''} | grep -E 'mFocusedApp=|mCurrentFocus='`;
const sent = new Map(); // SHA-256 → { name, pkg } of the APKs installed from here, also those that are not kept

class DeviceSession {
  constructor(serial, info) {
    this.id = crypto.randomUUID();
    this.serial = serial;
    this.info = info;
    // Beside the saved runs: what a server that stopped suddenly left here is removed when it starts again.
    this.dir = runs.dir(this.id);
    this.client = null; // { json(obj), frame(buf) → Promise }
    this.closed = false;
    this.viewing = false;
    this.queue = Promise.resolve();
    this.size = { w: 0, h: 0 };
    this.screen = null; // live screen of a virtual phone (emulator-screen.js)
    this.turned = 0; // how Android draws on the screen, in quarter turns
    this.fingers = []; // what the finger still has to do
    this.touching = null;
    this.starting = null; // the app this phone was started for: { name, step: 'install'|'unlock'|'open'|'bad', code, params }
    this.lastInput = 0;
    this.pkg = null;
    this.app = null;
    this.front = null; // the package on the screen right now
    this.contents = new Map(); // path of an installed APK → its SHA-256
    this.pids = new Set();
    this.log = [];
    this.logOut = [];
    this.crashes = [];
    this.actions = [];
    this.shots = [];
    this.videos = [];
    this.video = null;
    this.before = new Map(); // condition → the command that puts it back as it was found
    this.perf = { pkg: null, starts: [], samples: [], frames: null, on: false, measuring: false };
    this.recording = null;
    this.run = null;
    this.auto = false; // an automatic test drives it (apptest.js); testers can only watch
    this.timers = [];
  }

  async open() {
    await fs.mkdir(this.dir, { recursive: true });
    this.followLog();
    this.timers.push(
      setInterval(() => this.sendLog(), 300),
      setInterval(() => {
        this.track().catch(() => {});
        // Not while the tester is busy on the screen: a virtual phone needs its time for drawing then.
        if (this.client && this.viewing && !this.finger && Date.now() - this.lastInput > 700) this.lookFront().catch(() => {});
      }, 3000),
    );
    for (const x of this.timers) x.unref();
    this.stream().catch((err) => console.error('[mobile] screen:', err.message));
  }

  send(obj) {
    this.client?.json(obj);
  }

  /** What the page needs to draw everything (again, after a reload). */
  state() {
    return {
      t: 'state',
      id: this.id,
      serial: this.serial,
      device: this.info,
      pkg: this.pkg,
      app: this.app,
      front: this.front,
      crashes: this.crashes,
      shots: this.shots.map(({ n, at }) => ({ n, at })),
      videos: this.videos.map(({ n, at, sec }) => ({ n, at, sec })),
      video: this.video && { at: this.video.at },
      perf: this.perfView(),
      recording: this.recording,
      run: this.run && runView(this.run),
      auto: this.auto,
      live: !!this.screen,
      starting: this.starting,
      fontScales: FONT_SCALES,
    };
  }

  attach(client) {
    clearTimeout(this.grace);
    this.client = client;
    this.viewing = true;
    this.lastHash = null;
    this.logOut = [];
    this.send(this.state());
    this.send({ t: 'log', lines: this.log.slice(-1000), reset: true });
  }

  detach(client) {
    if (this.client !== client) return;
    this.client = null;
    this.viewing = false;
    if (this.auto) return;
    this.grace = setTimeout(() => this.close().catch(() => {}), GRACE_MS);
    this.grace.unref();
  }

  /** One thing at a time on the device: taps and typing arrive in the order they were made. */
  turn(fn) {
    const next = this.queue.then(() => {
      if (this.closed) throw mobileError(404, 'mb_session_gone', {}, 'This device is no longer open.');
      return fn();
    });
    this.queue = next.catch(() => {});
    return next;
  }

  /** Nothing else may touch the device while a test is played back. */
  free() {
    if (this.auto) throw autoBusy();
    if (this.run) throw runBusy();
  }

  sh(line, opts) {
    return shell(this.serial, line, opts);
  }

  note(action) {
    this.actions.push({ at: Date.now(), ...action });
    if (this.actions.length > 300) this.actions.shift();
  }

  /* ---- Screen ---- */

  async capture() {
    const { out, err } = await adb(['exec-out', 'screencap', '-p'], { serial: this.serial, binary: true, timeoutMs: 15_000 });
    const at = out.subarray(0, 4096).indexOf(PNG); // phones with two screens print a warning first
    if (at < 0 || out.length < at + 33) throw mobileError(409, 'mb_no_screen', { message: oneLine(err) }, 'The screen cannot be read.');
    const png = out.subarray(at);
    this.size = { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
    return png;
  }

  /**
   * The screen of a virtual phone, pushed by the emulator at every change. Returns when nobody looks
   * any more (true) or when it does not work (false: then screenshots over adb take over).
   */
  async live(phone) {
    const client = this.client;
    const { w, h } = phone.model;
    const scale = Math.min(1, LIVE_SIDE / Math.max(w, h));
    const size = { width: Math.round(w * scale), height: Math.round(h * scale), raw: !!client.local };
    let next = null; // only the newest picture waits, so a slow connection never runs behind
    let last = null;
    let sending = false;
    let moved = true;
    let asked = 0;
    let lost = 0; // since when the pictures are empty
    let told = false;
    let end = null;
    let real = size; // the size the pictures really have
    const push = async (image) => {
      next = image;
      if (sending) return;
      sending = true;
      while (next) {
        const head = Buffer.from([size.raw ? 1 : 2, this.turned, real.width >> 8, real.width & 255, real.height >> 8, real.height & 255, 0, 0]);
        const now = Buffer.concat([head, next]);
        next = null;
        await client.frame(now);
      }
      sending = false;
    };
    // The emulator repeats the picture about 20 times per second while nothing changes. Passing all of those on kept
    // this server and the browser busy, and took processor time from the phone itself.
    const onFrame = (image, width, height) => {
      if (last?.equals(image)) return;
      last = image;
      real = { width, height };
      moved = true;
      lost = size.raw && seeThrough(image) ? lost || Date.now() : 0;
      push(image);
    };
    const screen = await openScreen(phone.grpc, { onFrame, onEnd: (err) => (end = err || true) }, size).catch((err) => ((end = err), null));
    const from = Date.now();
    const on = () => !end && !this.closed && this.client === client && this.viewing;
    while (on()) {
      // The question costs the phone time it needs for drawing: not while a finger moves, and not all the time.
      const quiet = !this.finger && Date.now() - this.lastInput > 700 && Date.now() - asked > TURN_MS;
      if (moved && (quiet || !asked || this.turning)) {
        moved = this.turning = false;
        asked = Date.now();
        const { out } = await this.sh(ROTATION, { timeoutMs: 8000 }).catch(() => ({ out: '' }));
        const turned = quarterTurns(out);
        if (turned !== null && turned !== this.turned) {
          this.turned = turned;
          if (last) push(last);
        }
        this.size = this.turned % 2 ? { w: h, h: w } : { w, h };
      }
      if (last && !this.screen && on()) {
        this.screen = screen;
        this.send({ t: 'live', on: true });
      }
      // The graphics card let go of the phone (a laptop that slept, or went on or off its charger).
      if (lost && Date.now() - lost > 3000) phone.broken = true;
      if (phone.broken && !told) this.send({ t: 'screen', ok: false, code: 'mb_screen_lost', message: 'The graphics card lost the screen of this phone: start the phone again.' });
      told = !!phone.broken;
      // No picture at all: this emulator cannot do it.
      if (!last && Date.now() - from > 8000) end = new Error('no picture');
      for (let i = 0; i < 8 && on(); i++) await sleep(100);
    }
    const broken = end; // closing it here, because nobody looks any more, is not a failure
    screen?.close();
    if (this.screen) {
      this.screen = null;
      if (this.client) this.send({ t: 'live', on: false });
    }
    if (broken && !this.closed) console.error('[mobile] live screen:', broken.message || 'ended');
    return !broken;
  }

  async stream() {
    let same = 0;
    let failed = 0;
    let liveTries = LIVE_TRIES;
    while (!this.closed) {
      if (!this.client || !this.viewing) {
        await sleep(200);
        continue;
      }
      const phone = virtualBySerial(this.serial);
      if (phone && liveTries > 0) {
        const from = Date.now();
        // One that broke after working for a while says nothing about the next one.
        if (!(await this.live(phone))) liveTries = Date.now() - from > 20_000 ? LIVE_TRIES : liveTries - 1;
        this.lastHash = null;
        continue;
      }
      const client = this.client;
      const started = Date.now();
      try {
        const png = await this.capture();
        const hash = crypto.createHash('sha1').update(png).digest('base64');
        if (hash !== this.lastHash) {
          same = 0;
          await client.frame(png);
          if (client === this.client) this.lastHash = hash;
        } else same++;
        if (failed) this.send({ t: 'screen', ok: true });
        failed = 0;
      } catch (err) {
        if (this.closed) return;
        failed++;
        this.lastHash = null;
        if (failed === 1) this.send({ t: 'screen', ok: false, code: err.code, message: err.message, params: err.params });
        if (failed > 20 && err.code === 'mb_device_gone') {
          this.send({ t: 'closed', code: 'mb_device_gone' });
          return this.close();
        }
        await sleep(1500);
      }
      // A still screen is looked at less often, so the phone stays cool; any input speeds it up again.
      const idle = same > 10 && Date.now() - this.lastInput > 5000;
      await sleep(Math.max(0, (idle ? 700 : 80) - (Date.now() - started)));
    }
  }

  async elements() {
    const file = '/data/local/tmp/wqa-screen.xml';
    const { out } = await this.sh(`rm -f ${file}; uiautomator dump ${file} >/dev/null 2>&1; cat ${file} 2>/dev/null`, { timeoutMs: 20_000 });
    return parseScreen(out);
  }

  /* ---- Input. Positions are 0..1 of the screen, so the size of the picture on the page does not matter. ---- */

  px(x, y) {
    if (!this.size.w) throw mobileError(409, 'mb_no_screen', {}, 'The screen cannot be read.');
    const at = (v, n) => Math.min(n - 1, Math.max(0, Math.round(Number(v) * n) || 0));
    return [at(x, this.size.w), at(y, this.size.h)];
  }

  async input(line) {
    this.lastInput = Date.now();
    const { code, out, err } = await this.sh(line);
    if (/SecurityException|INJECT_EVENTS/.test(out + err)) throw mobileError(403, 'mb_input_blocked', {}, 'This phone blocks taps from a computer: turn on "USB debugging (Security settings)" in its developer options.');
    if (code) throw mobileError(500, 'mb_command_failed', { message: oneLine(err || out) }, oneLine(err || out));
    this.lastInput = Date.now();
  }

  tapPx(x, y, long) {
    return this.input(long ? `input swipe ${x} ${y} ${x} ${y} 800` : `input tap ${x} ${y}`);
  }

  /** A finger that is down, moves or is lifted, as it happens (virtual phones with a live screen). */
  touch({ x, y, s }) {
    this.free();
    const down = s !== 'up';
    // What was typed or pressed just before comes first: it belongs to the screen of that moment.
    const step = { x, y, s, before: s === 'down' ? this.queue : null };
    if (s === 'down') {
      this.finger = { x, y, at: Date.now() };
    }
    const from = this.finger;
    if (!down && from) {
      this.finger = null;
      const far = Math.hypot((x - from.x) * this.size.w, (y - from.y) * this.size.h) > 24;
      this.note(far ? { type: 'swipe' } : { type: Date.now() - from.at > 500 ? 'long' : 'tap', label: '' });
    }
    // Only the newest place counts: a finger that has to pass all of them runs further and further behind the mouse.
    if (s === 'move' && this.fingers.at(-1)?.s === 'move') this.fingers.pop();
    this.fingers.push(step);
    this.touching ||= this.followFinger().finally(() => (this.touching = null));
    return this.touching.then(() => ({}));
  }

  async followFinger() {
    while (this.fingers.length) {
      const { x, y, s, before } = this.fingers.shift();
      await before?.catch(() => {});
      await this.moveFinger(...this.px(x, y), s);
    }
  }

  async moveFinger(x, y, s) {
    const put = (a, b, down) => {
      if (!this.screen) return;
      this.lastInput = Date.now();
      const { w, h } = this.size;
      // The emulator counts from the screen held upright, whichever way Android draws on it.
      const at = [[a, b], [h - 1 - b, a], [w - 1 - a, h - 1 - b], [b, w - 1 - a]][this.turned];
      this.screen.touch(...at, down);
    };
    const last = this.fingerAt;
    if (s === 'down' || !last) {
      this.fingerAt = { x, y, at: Date.now() };
      if (s !== 'up') put(x, y, true);
      return;
    }
    // A finger slides, also when the mouse or its wheel jumps: apps take one big step for no swipe at all.
    const steps = Math.min(this.fingers.length ? 3 : 10, Math.ceil(Math.hypot(x - last.x, y - last.y) / (Math.max(this.size.w, this.size.h) * 0.02)));
    for (let i = 1; i <= steps; i++) {
      put(Math.round(last.x + ((x - last.x) * i) / steps), Math.round(last.y + ((y - last.y) * i) / steps), true);
      if (i < steps) await sleep(8);
    }
    Object.assign(last, { x, y });
    if (s !== 'up') return;
    await sleep(Math.max(0, 50 - (Date.now() - last.at))); // the shortest tap a finger makes
    put(x, y, false);
    this.fingerAt = null;
  }

  swipe({ x, y, x2, y2, ms }) {
    return this.input(`input swipe ${this.px(x, y).join(' ')} ${this.px(x2, y2).join(' ')} ${ms}`);
  }

  async typeText(text) {
    const lines = typedLines(text);
    // The keyboard of the emulator: `input text` starts a program on the phone each time, which takes seconds there.
    if (this.screen) {
      this.lastInput = Date.now();
      for (const c of String(text).replace(/\r\n?/g, '\n').slice(0, 1000)) {
        if (c === '\n') this.screen?.key('Enter');
        else this.screen?.letter(c);
        await sleep(LETTER_MS);
      }
      return;
    }
    for (const [i, line] of lines.entries()) {
      if (i) await this.input(`input keyevent ${KEYCODES.enter}`);
      if (line) await this.input(`input text ${q(line)}`);
    }
  }

  record(step) {
    const steps = this.recording.steps;
    const last = steps.at(-1);
    if (step.type === 'text' && last?.type === 'text' && !!step.secret === !!last.secret) {
      if (!step.secret) last.text += step.text; // else: still typing the same password
    } else steps.push(step);
    this.send({ t: 'recording', recording: this.recording });
  }

  secretName() {
    const last = this.recording.steps.at(-1);
    if (last?.secret) return last.secret;
    const n = secretsOf(this.recording.steps).length;
    return n ? `password${n + 1}` : 'password';
  }

  /** Taps, swipes, keys and text of the tester. */
  act(a) {
    this.free();
    return this.turn(async () => {
      const rec = this.recording;
      if (a.type === 'tap' || a.type === 'long') {
        const [x, y] = this.px(a.x, a.y);
        // While recording, the element is looked up before the tap changes the screen.
        const sel = rec ? selectorAt(await this.elements().catch(() => []), x, y) : null;
        await this.tapPx(x, y, a.type === 'long');
        this.note({ type: a.type, label: sel?.label || '' });
        if (rec) this.record({ type: a.type, sel, x: a.x, y: a.y });
      } else if (a.type === 'swipe') {
        const s = { type: 'swipe', x: a.x, y: a.y, x2: a.x2, y2: a.y2, ms: Math.min(5000, Math.max(50, Math.round(Number(a.ms)) || 300)) };
        await this.swipe(s);
        this.note({ type: 'swipe' });
        if (rec) this.record(s);
      } else if (a.type === 'text') {
        const text = String(a.text ?? '');
        typedLines(text); // say what cannot be typed before anything is
        const last = rec?.steps.at(-1);
        let password = a.secret === true;
        if (rec && !password) password = last?.type === 'text' ? !!last.secret : typingSecret(await this.elements().catch(() => []));
        await this.typeText(text);
        this.note({ type: 'text', n: text.length }); // never the text itself: this list ends up in the report
        if (rec) this.record(password ? { type: 'text', secret: this.secretName() } : { type: 'text', text });
      } else if (a.type === 'key' && Object.hasOwn(KEYCODES, a.key)) {
        if (this.screen && LIVE_KEYS[a.key]) {
          this.screen.key(LIVE_KEYS[a.key]); // at once; over adb it takes half a second
          await sleep(LETTER_MS);
        } else await this.input(`input keyevent ${KEYCODES[a.key]}`);
        this.note({ type: 'key', key: a.key });
        if (rec) this.record({ type: 'key', key: a.key });
      } else throw mobileError(400, 'mb_command_failed', { message: String(a.type).slice(0, 40) }, 'Unknown input.');
      return {};
    });
  }

  /* ---- Apps ---- */

  async apps() {
    return { apps: parsePackages((await this.sh('pm list packages -3')).out) };
  }

  async lookFront() {
    const pkg = parseFront((await this.sh(FRONT(this.info.sdk), { timeoutMs: 8000 })).out);
    if (!pkg || pkg === this.front || this.closed) return;
    this.front = pkg;
    this.send({ t: 'front', pkg });
  }

  /** Which files the installed apps came from: { pkg, name, apks: ids of the same uploaded files }. */
  async installed() {
    const files = await listApks();
    const known = new Set([...files, ...sent.values()].map((x) => x.pkg));
    const pkgs = (await this.apps()).apps.filter((p) => known.has(p));
    if (!pkgs.length) return { installed: [] };
    const { out } = await this.sh(pkgs.map((p) => `echo "@@${p}"; pm path ${q(p)}`).join('; '));
    const at = new Map(out.split('@@').slice(1).map((x) => [x.slice(0, x.indexOf('\n')).trim(), parsePath(x)]));
    const installed = [];
    for (const pkg of pkgs) {
      const where = at.get(pkg);
      if (where && !this.contents.has(where)) {
        const hash = (await this.sh(`sha256sum ${q(where)}`, { timeoutMs: 60_000 })).out.match(/^[0-9a-f]{64}\b/)?.[0];
        if (hash) this.contents.set(where, hash);
      }
      const hash = this.contents.get(where);
      const same = [];
      if (hash) for (const x of files) if (x.pkg === pkg && (await apkHash(x.id)) === hash) same.push(x);
      installed.push({ pkg, name: sent.get(hash)?.name || same[0]?.name || null, apks: same.map((x) => x.id), read: !!hash });
    }
    return { installed };
  }

  async select(pkg) {
    const name = pkg ? packageName(pkg) : null;
    if (name !== this.pkg) this.pids.clear();
    this.pkg = name;
    this.app = null;
    if (name) {
      const { out } = await this.sh(`dumpsys package ${q(name)}`);
      this.app = { pkg: name, ...parsePackageInfo(out) };
      await this.track().catch(() => {});
    }
    return { pkg: this.pkg, app: this.app };
  }

  needApp() {
    if (!this.pkg) throw noApp();
    return this.pkg;
  }

  /** From its start until its PIN is entered. Android then answers about most apps as if they were not installed. */
  async locked() {
    const { out } = await this.sh('am get-started-user-state 0', { timeoutMs: 15_000 }).catch(() => ({ out: '' }));
    return /\b(BOOTING|RUNNING_LOCKED|RUNNING_UNLOCKING)\b/.test(out);
  }

  async launch(pkg) {
    const main = '-a android.intent.action.MAIN -c android.intent.category.LAUNCHER';
    const comp = parseLauncher((await this.sh(`cmd package resolve-activity --brief ${main} ${q(pkg)}`)).out);
    if (!comp?.startsWith(`${pkg}/`) && (await this.locked())) throw lockedPhone();
    if (!comp?.startsWith(`${pkg}/`)) throw mobileError(404, 'mb_no_launcher', { pkg }, `${pkg} is not installed, or has no screen to open.`);
    const { out, err } = await this.sh(`am start -W ${main} -n ${q(comp)}`, { timeoutMs: 40_000 });
    const r = parseAmStart(`${out}\n${err}`);
    if (!r.ok && r.error) throw mobileError(500, 'mb_command_failed', { message: oneLine(r.error) }, oneLine(r.error));
    this.lastInput = Date.now();
    return r;
  }

  async openLink(url) {
    const { out, err } = await this.sh(`am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d ${q(deepLink(url))}`, { timeoutMs: 40_000 });
    if (/unable to resolve Intent|No Activity found|^Error/im.test(`${out}\n${err}`)) {
      if (await this.locked()) throw lockedPhone();
      throw mobileError(404, 'mb_link_unknown', {}, 'No app on this device opens this link.');
    }
    this.lastInput = Date.now();
  }

  appAction({ action }) {
    const pkg = this.needApp();
    this.free();
    return this.turn(async () => {
      if (action === 'open') {
        await this.launch(pkg);
        if (this.starting?.step === 'bad') this.tellStarting(null); // it opened after all
        if (this.recording) this.record({ type: 'launch', pkg, clear: false });
      } else if (action === 'stop') await this.sh(`am force-stop ${q(pkg)}`);
      else if (action === 'clear') {
        const { out, err } = await this.sh(`pm clear ${q(pkg)}`);
        if (!/Success/.test(out)) throw mobileError(500, 'mb_command_failed', { message: oneLine(out || err) }, oneLine(out || err));
        await this.select(pkg); // its permissions are asked for again
      } else if (action === 'uninstall') {
        const { out, err } = await adb(['uninstall', pkg], { serial: this.serial, timeoutMs: 60_000 });
        if (!/^Success/m.test(out)) throw mobileError(500, 'mb_command_failed', { message: oneLine(out || err) }, oneLine(out || err));
        // Nothing of this app is left to put back.
        for (const k of this.before.keys()) if (k.includes(`:${pkg}`)) this.before.delete(k);
        await this.select(null);
      } else throw mobileError(400, 'mb_command_failed', { message: String(action).slice(0, 40) }, 'Unknown action.');
      this.note({ type: action, pkg });
      return { pkg: this.pkg, app: this.app };
    });
  }

  link({ url }) {
    this.free();
    const to = deepLink(url);
    return this.turn(async () => {
      await this.openLink(to);
      if (this.recording) this.record({ type: 'link', url: to });
      this.note({ type: 'link' });
      return {};
    });
  }

  /** Install an APK that arrives as the body of a request. */
  async install(stream, name) {
    this.free();
    const file = path.join(this.dir, `${crypto.randomUUID()}.apk`);
    try {
      await receiveApk(stream, name, file);
      return await this.installFile(file, name);
    } finally {
      await fs.rm(file, { force: true });
    }
  }

  tellStarting(x) {
    this.starting = x;
    this.send({ t: 'starting', starting: x });
  }

  /** The app this virtual phone was started for: install it and open it. Its permissions are asked for, as on a new phone. */
  async startApp({ id, name, pkg }) {
    const tell = (x) => this.tellStarting(x);
    tell({ name, step: 'install' });
    try {
      const { file } = await findApk(id);
      await this.installFile(file, name);
      await this.turn(() => this.select(pkg));
      if (this.info.sdk >= 33) await this.sh(`cmd locale set-app-locales ${q(pkg)} --user 0`).catch(() => {}); // a language left from last time
      // Somebody gave this phone a PIN: only the tester can enter it, on the screen.
      if (await this.locked()) {
        tell({ name, step: 'unlock' });
        while (!this.closed && (await this.locked())) await sleep(1500);
        if (this.closed) return;
      }
      tell({ name, step: 'open' });
      await this.appAction({ action: 'open' });
      tell(null);
      this.send(this.state());
    } catch (err) {
      if (!this.closed) tell({ name, step: 'bad', code: err.code || 'mb_command_failed', params: err.params || { message: oneLine(err.message) } });
    }
  }

  /** One of the APKs uploaded for automatic tests. */
  async installUploaded({ apk }) {
    this.free();
    const { file, name } = await findApk(apk);
    return this.installFile(file, name);
  }

  installFile(file, name) {
    return this.turn(async () => {
      const before = (await this.apps()).apps;
      const { out, err } = await adb(['install', '-r', '-t', file], { serial: this.serial, timeoutMs: 300_000 });
      const failure = installFailure(`${out}\n${err}`);
      if (failure) throw mobileError(422, 'mb_install_failed', { reason: failure }, `Android refused the app: ${failure}`);
      const { apps } = await this.apps();
      const added = apps.find((p) => !before.includes(p)) || null;
      // An app that was there already: its name is in the APK.
      const { pkg } = added ? { pkg: added } : await readApk(file).catch(() => ({}));
      const hash = pkg && (await hashFile(file).catch(() => null));
      if (hash) sent.set(hash, { name: String(name).slice(0, 120), pkg });
      if (apps.includes(pkg) || this.pkg) await this.select(apps.includes(pkg) ? pkg : this.pkg);
      this.note({ type: 'install', name: String(name).slice(0, 120) });
      return { apps, added, pkg: this.pkg, app: this.app };
    });
  }

  /* ---- Conditions ---- */

  /** All of them, or only what belongs to one: every question takes a virtual phone about a third of a second. */
  async conditions(only = null) {
    const known = this.asked?.pkg === this.pkg ? this.asked.part : null;
    let ask = [
      ['dark', 'cmd uimode night'],
      ['font', 'settings get system font_scale'],
      ['auto', 'settings get system accelerometer_rotation'],
      ['rotation', 'settings get system user_rotation'],
      ['wifi', 'settings get global wifi_on'],
      ['data', 'settings get global mobile_data'],
      ['turned', ROTATION],
    ];
    if (this.pkg && this.info.sdk >= 33) ask.push(['locale', `cmd locale get-app-locales ${q(this.pkg)} --user 0`]);
    if (only && known) ask = ask.filter(([k]) => ASKED[only]?.includes(k));
    const out = ask.length ? (await this.sh(ask.map(([k, line]) => `echo "@@${k}"; ${line}`).join('; '))).out : '';
    const answers = Object.fromEntries(
      out
        .split('@@')
        .slice(1)
        .map((s) => [s.split('\n')[0].trim(), s.slice(s.indexOf('\n') + 1).trim()]),
    );
    const part = { ...known, ...answers };
    this.asked = { pkg: this.pkg, part };
    const night = part.dark?.match(/Night mode: (yes|no|auto|custom_schedule|custom_bedtime)\b/)?.[1] || null;
    const on = (v) => /^[12]$/.test(v || ''); // wifi_on is 2 when it stays on in airplane mode
    return {
      night,
      dark: night === 'yes' ? true : night === 'no' ? false : null,
      font: Number(part.font) || 1,
      rotation: part.auto === '1' ? 'auto' : Number(part.rotation) % 2 ? 'landscape' : 'portrait',
      held: part.auto !== '1' && Number(part.rotation) % 2 === 1 && quarterTurns(part.turned) === 0, // the app in front stays upright
      wifi: on(part.wifi),
      data: on(part.data),
      offline: !on(part.wifi) && !on(part.data),
      locale: part.locale === undefined ? null : (part.locale.match(/\[([\w,-]*)\]/)?.[1] ?? ''),
      network: !this.info.emulator && (/:\d+$|_adb-tls-connect/.test(this.serial)),
      changed: [...this.before.keys()],
    };
  }

  /** Change one condition; how it was before the first change is kept, to put it back. */
  setCondition({ key, value }, auto = false) {
    if (!auto) this.free();
    return this.turn(async () => {
      const now = await this.conditions(key);
      const keep = (k, undo) => this.before.has(k) || this.before.set(k, undo);
      const run = async (line) => {
        const { code, out, err } = await this.sh(line);
        if (code || /SecurityException|Unknown command|can't find service/i.test(out + err)) throw mobileError(409, 'mb_condition_failed', { message: oneLine(err || out) }, `This device does not allow it: ${oneLine(err || out)}`);
      };
      const rotate = (v) => (v === 'auto' ? 'settings put system accelerometer_rotation 1' : `settings put system accelerometer_rotation 0; settings put system user_rotation ${v === 'landscape' ? 1 : 0}`);
      const net = (wifi, data) => `svc wifi ${wifi ? 'enable' : 'disable'}; svc data ${data ? 'enable' : 'disable'}`;
      let shown = value;
      if (key === 'dark') {
        await run(`cmd uimode night ${value ? 'yes' : 'no'}`);
        if (now.night) keep('dark', `cmd uimode night ${now.night}`);
      } else if (key === 'font' && FONT_SCALES.includes(Number(value))) {
        await run(`settings put system font_scale ${Number(value)}`);
        keep('font', `settings put system font_scale ${now.font}`);
      } else if (key === 'rotation' && ['auto', 'portrait', 'landscape'].includes(value)) {
        await run(rotate(value));
        this.turning = true;
        keep('rotation', rotate(now.rotation));
      } else if (key === 'offline') {
        // Over Wi-Fi this would cut the connection to the phone itself, and only the phone could undo it.
        if (value && now.network) throw mobileError(409, 'mb_offline_network', {}, 'This phone is connected over Wi-Fi: going offline would cut the connection. Use a USB cable for this.');
        if (value) {
          keep('offline', net(now.wifi, now.data));
          await run(net(false, false));
        } else {
          await run(this.before.get('offline') ?? net(true, true));
          this.before.delete('offline');
        }
      } else if (key === 'locale') {
        const pkg = this.needApp();
        if (this.info.sdk < 33) throw mobileError(409, 'mb_locale_old', {}, 'The language of one app can be set from Android 13 up.');
        const tag = String(value ?? '').trim();
        if (tag && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(tag)) throw mobileError(400, 'mb_bad_locale', {}, 'Not a language code: use id-ID, en-US, …');
        const set = (v) => `cmd locale set-app-locales ${q(pkg)} --user 0${v ? ` --locales ${q(v)}` : ''}`;
        await run(set(tag));
        keep(`locale:${pkg}`, set(now.locale));
      } else if (key === 'permission') {
        const pkg = this.needApp();
        const name = permissionName(value?.name);
        const was = this.app?.permissions.find((p) => p.name === name);
        const set = (g) => `pm ${g ? 'grant' : 'revoke'} ${q(pkg)} ${q(name)}`;
        await run(set(value.granted === true));
        if (was) keep(`permission:${pkg}:${name}`, set(was.granted));
        await this.select(pkg);
        shown = value.granted === true;
      } else throw mobileError(400, 'mb_condition_failed', { message: String(key).slice(0, 40) }, 'Unknown condition.');
      this.note({ type: 'condition', key: key === 'permission' ? value.name.replace(/^.*\./, '') : key, value: shown });
      await sleep(400);
      let after = await this.conditions(key);
      // A slow phone needs a moment to turn; an app that only runs upright never does.
      for (let i = 0; i < 3 && key === 'rotation' && after.held; i++) {
        await sleep(500);
        after = await this.conditions(key);
      }
      return { conditions: after, app: this.app };
    });
  }

  async restoreConditions() {
    for (const line of this.before.values()) await this.sh(line).catch(() => {});
    this.before.clear();
    this.turning = true;
    if (this.closed) return {};
    if (this.pkg) await this.select(this.pkg).catch(() => {});
    return { conditions: await this.conditions(), app: this.app };
  }

  /* ---- Log and crashes ---- */

  followLog() {
    const finder = crashFinder((c) => {
      const crash = { n: (this.crashes.at(-1)?.n || 0) + 1, at: Date.now(), ...c };
      this.crashes.push(crash);
      if (this.crashes.length > 100) this.crashes.shift();
      this.note({ type: 'crash', label: c.app || '' });
      this.send({ t: 'crash', crash });
    });
    let rest = '';
    let quiet = null;
    let child;
    const again = () => {
      if (!this.closed) setTimeout(() => !this.closed && this.followLog(), 3000).unref();
    };
    try {
      child = spawnAdb(['logcat', '-v', 'threadtime', '-T', '1'], { serial: this.serial, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return again(); // adb was removed meanwhile
    }
    this.logcat = child;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const raw of lines) {
        const l = parseLogLine(raw);
        if (!l) continue;
        if (finder.feed(l)) {
          clearTimeout(quiet);
          quiet = setTimeout(finder.flush, 800);
        }
        const line = { ...l, text: l.text.slice(0, 2000), app: this.pids.has(l.pid) };
        this.log.push(line);
        this.logOut.push(line);
      }
      if (this.log.length > LOG_KEEP) this.log.splice(0, this.log.length - LOG_KEEP);
      if (this.logOut.length > LOG_KEEP) this.logOut.splice(0, this.logOut.length - LOG_KEEP);
    });
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      clearTimeout(quiet);
      finder.flush();
      again();
    };
    child.on('error', end);
    child.on('exit', end);
  }

  sendLog() {
    if (this.client && this.logOut.length) this.send({ t: 'log', lines: this.logOut.splice(0).slice(-400) });
  }

  /** Process ids of the app under test: its log lines are marked, also the ones from before a crash. */
  async track() {
    if (!this.pkg || this.closed) return;
    const { out } = await this.sh(`pidof ${q(this.pkg)}`, { timeoutMs: 8000 });
    for (const pid of out.trim().split(/\s+/).map(Number)) {
      if (!pid || this.pids.has(pid)) continue;
      this.pids.add(pid);
      for (const l of this.log) if (l.pid === pid) l.app = true;
      this.send({ t: 'pid', pid });
    }
  }

  /* ---- Screenshots and video ---- */

  async shot() {
    if (this.shots.length >= MOBILE_LIMITS.shots) throw mobileError(409, 'mb_many_shots', { max: MOBILE_LIMITS.shots }, 'Too many screenshots: download the report, then release the device and open it again.');
    const png = await this.capture();
    const s = { n: (this.shots.at(-1)?.n || 0) + 1, at: Date.now() };
    s.file = path.join(this.dir, `shot-${s.n}.png`);
    this.shots.push(s);
    await fs.writeFile(s.file, png);
    this.note({ type: 'shot', n: s.n });
    return { n: s.n, at: s.at };
  }

  startVideo() {
    if (this.video) return { at: this.video.at };
    if (this.videos.length >= MOBILE_LIMITS.videos) throw mobileError(409, 'mb_many_videos', { max: MOBILE_LIMITS.videos }, 'Too many videos: download the report, then release the device and open it again.');
    const n = (this.videoCount = (this.videoCount || 0) + 1);
    const remote = `/sdcard/wqa-${this.id.slice(0, 8)}-${n}.mp4`;
    const child = spawnAdb(['shell', `screenrecord --time-limit ${MOBILE_LIMITS.videoSec} ${remote} & echo "pid:$!"; wait $!`], { serial: this.serial });
    const video = (this.video = { n, at: Date.now(), remote, child, pid: null });
    let text = '';
    const read = (c) => {
      text = (text + c).slice(-2000);
      video.pid ??= Number(text.match(/pid:(\d+)\s/)?.[1]) || null;
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    video.ended = new Promise((resolve) => {
      child.on('exit', resolve);
      child.on('error', resolve);
    }).then(async () => {
      if (this.video === video) this.video = null;
      const sec = Math.max(1, Math.round((Date.now() - video.at) / 1000));
      const file = path.join(this.dir, `video-${n}.mp4`);
      const { code } = await adb(['pull', remote, file], { serial: this.serial, timeoutMs: 120_000 }).catch(() => ({ code: 1 }));
      await this.sh(`rm -f ${remote}`).catch(() => {});
      const size = (await fs.stat(file).catch(() => null))?.size || 0;
      if (code || !size) {
        const message = oneLine(text.replace(/pid:\d+\s*/, ''));
        this.send({ t: 'video', video: null, error: { code: 'mb_video_failed', params: { message }, message: `The video could not be recorded. ${message}` } });
        return;
      }
      this.videos.push({ n, at: video.at, sec, file });
      this.note({ type: 'video', n });
      this.send({ t: 'video', video: { n, at: video.at, sec } });
    });
    return { at: video.at };
  }

  async stopVideo() {
    const v = this.video;
    if (!v) return {};
    // Stopped right after the start: a slow phone has not said yet which process it is.
    for (let i = 0; i < 50 && !v.pid && this.video === v; i++) await sleep(100);
    // Interrupted, not killed: screenrecord needs a moment to finish the file.
    if (v.pid) await this.sh(`kill -2 ${v.pid}`).catch(() => {});
    else v.child.kill();
    await Promise.race([v.ended, sleep(20_000)]);
    return {};
  }

  /* ---- Performance ---- */

  perfView() {
    const p = this.perf;
    const ms = p.starts.map((s) => s.ms).sort((a, b) => a - b);
    return { ...p, medianMs: ms.length ? ms[Math.floor((ms.length - 1) / 2)] : null, limitMs: MOBILE_LIMITS.coldStartMs };
  }

  sendPerf() {
    this.send({ t: 'perf', perf: this.perfView() });
  }

  /** The measurements on the page are of one app: another app starts a new list. */
  perfOf(pkg) {
    if (this.perf.pkg !== pkg) {
      this.perf.on = false;
      this.perf = { pkg, starts: [], samples: [], frames: null, on: false, measuring: false };
    }
    return this.perf;
  }

  /** The app closed and opened again a few times, as if for the first time. */
  async coldStarts() {
    const pkg = this.needApp();
    this.free();
    const p = this.perfOf(pkg);
    if (p.measuring) return this.perfView();
    Object.assign(p, { measuring: true, starts: [] });
    this.sendPerf();
    try {
      await this.turn(async () => {
        for (let i = 0; i < MOBILE_LIMITS.coldStarts && !this.closed; i++) {
          await this.sh(`am force-stop ${q(pkg)}`);
          await sleep(1000);
          const r = await this.launch(pkg);
          if (r.totalMs === null) throw mobileError(500, 'mb_start_unmeasured', {}, 'Android did not report how long the start took.');
          p.starts.push({ ms: r.totalMs, state: r.state });
          this.sendPerf();
          await sleep(1000);
        }
      });
    } finally {
      p.measuring = false;
      this.sendPerf();
    }
    return this.perfView();
  }

  async watchPerf({ on }) {
    if (!on) {
      this.perf.on = false;
      return this.perfView();
    }
    const pkg = this.needApp();
    const p = this.perfOf(pkg);
    if (p.on) return this.perfView();
    Object.assign(p, { on: true, samples: [], frames: null });
    const run = (p.run = (p.run || 0) + 1); // stopped and started again within one sample: only the newest goes on
    await this.sh(`dumpsys gfxinfo ${q(pkg)} reset >/dev/null`).catch(() => {});
    this.samplePerf(p, pkg, () => p.on && p.run === run && this.perf === p && !this.closed).catch((err) => console.error('[mobile] perf:', err.message));
    return this.perfView();
  }

  async samplePerf(p, pkg, going) {
    const started = Date.now();
    let last = null;
    while (going()) {
      const at = Date.now();
      try {
        const app = q(pkg);
        const { out } = await this.sh(`P=$(pidof ${app} | cut -d' ' -f1); echo "@@$P"; [ -n "$P" ] && cat /proc/$P/stat; echo "@@"; dumpsys meminfo ${app}; echo "@@"; dumpsys gfxinfo ${app}`);
        if (!going()) return;
        const [, head = '', mem = '', gfx = ''] = out.split('@@');
        const pid = Number(head.split('\n')[0]) || null;
        const ticks = pid ? parseCpuTicks(head.slice(head.indexOf('\n') + 1)) : null;
        // % of one processor core since the sample before, of the same process. A tick is 10 ms.
        const cpu = last && last.pid === pid && ticks !== null && last.ticks !== null ? Math.max(0, Math.round(((ticks - last.ticks) * 1000) / (at - last.at))) : null;
        last = { pid, ticks, at };
        const kb = pid ? parseMemory(mem) : null;
        p.frames = parseFrames(gfx) || p.frames;
        p.samples.push({ t: Math.round((at - started) / 100) / 10, mb: kb === null ? null : Math.round(kb / 102.4) / 10, cpu, frames: p.frames?.total ?? null, janky: p.frames?.janky ?? null });
        if (p.samples.length >= 1800) p.on = false; // an hour
        this.sendPerf();
      } catch (err) {
        if (err.code === 'mb_device_gone' || err.code === 'mb_no_adb') {
          p.on = false;
          this.sendPerf();
        }
      }
      await sleep(Math.max(200, 2000 - (Date.now() - at)));
    }
  }

  perfCsv() {
    const p = this.perf;
    const rows = [['type', 'n', 'seconds', 'cold_start_ms', 'launch_state', 'memory_mb', 'cpu_pct_of_one_core', 'frames_total', 'frames_janky']];
    p.starts.forEach((s, i) => rows.push(['cold_start', i + 1, '', s.ms, s.state || '', '', '', '', '']));
    p.samples.forEach((s, i) => rows.push(['sample', i + 1, s.t, '', '', s.mb ?? '', s.cpu ?? '', s.frames ?? '', s.janky ?? '']));
    return `${rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`;
  }

  /* ---- Record and replay ---- */

  startRecording() {
    this.free();
    this.recording ??= { at: Date.now(), pkg: this.pkg, steps: [] };
    return { recording: this.recording };
  }

  async stopRecording() {
    await this.queue; // a tap still on its way belongs to it
    const r = this.recording;
    this.recording = null;
    return { steps: r?.steps || [], pkg: r?.pkg || this.pkg || '' };
  }

  /** "This text is on the screen", as a step; looked up now as well, so a typo shows right away. */
  checkText({ text, type }) {
    this.free();
    const [step] = cleanSteps([{ type: type === 'gone' ? 'gone' : 'see', text }]);
    return this.turn(async () => {
      const nodes = await this.elements();
      if (!nodes.length) throw mobileError(409, 'mb_no_elements', {}, 'Android could not read the texts on this screen (an animation or a video may be playing). Try again.');
      if (this.recording) this.record(step);
      return { ok: screenHas(nodes, step.text) === (step.type === 'see') };
    });
  }

  /** A saved test as one of the checks of an automatic test: resolves with the finished run. */
  async autoReplay(args, cancelled) {
    this.auto = false;
    try {
      await this.replay(args);
    } finally {
      this.auto = true;
    }
    const job = this.run;
    while (this.run === job) {
      if (cancelled()) this.stopReplay();
      await sleep(300);
    }
    return job;
  }

  async replay({ testId, secrets }) {
    const test = await getTest(testId);
    this.free();
    if (this.recording) throw mobileError(409, 'mb_recording', {}, 'Stop recording first.');
    const values = Object.fromEntries(secretsOf(test.steps).map((name) => [name, String(secrets?.[name] ?? '')]));
    for (const [name, v] of Object.entries(values)) {
      if (!v) throw mobileError(400, 'mb_no_secret', { name }, `Fill in "${name}".`);
      typedLines(v);
    }
    const job = {
      id: crypto.randomUUID(),
      status: 'running',
      createdAt: Date.now(),
      finishedAt: null,
      name: test.name,
      testId: test.id,
      pkg: test.pkg,
      app: null,
      device: { name: this.info.name, android: this.info.android },
      steps: test.steps,
      results: [],
      crashes: [],
      stop: null,
      pass: null,
    };
    this.run = runs.start(job);
    this.send({ t: 'run', run: runView(job) });
    this.turn(() => this.play(job, values))
      .catch((err) => {
        job.stop = { code: err.code || 'mb_command_failed', params: err.params || { message: oneLine(err.message) } };
      })
      .then(async () => {
        job.pass = !job.stop && !job.cancelled && job.results.length === job.steps.length && job.results.every((r) => r.ok);
        job.status = job.cancelled ? 'cancelled' : 'done';
        job.finishedAt = Date.now();
        this.run = null;
        await runs.finish(job);
        this.send({ t: 'run', run: runView(job) });
      })
      .catch((err) => console.error('[mobile] replay:', err));
    return { run: job.id };
  }

  stopReplay() {
    if (this.run) this.run.cancelled = true;
    return {};
  }

  async play(job, secrets) {
    const dir = runs.dir(job.id);
    await fs.mkdir(dir, { recursive: true });
    if (job.pkg) job.app = await this.sh(`dumpsys package ${q(job.pkg)}`).then(({ out }) => parsePackageInfo(out).versionName);
    const firstNew = (this.crashes.at(-1)?.n || 0) + 1;
    const crashed = () => this.crashes.filter((c) => c.n >= firstNew && (!job.pkg || c.app === job.pkg));
    const stopped = () => job.cancelled || this.closed || crashed().length > 0;
    for (const [i, step] of job.steps.entries()) {
      if (job.cancelled || this.closed) break;
      const at = Date.now();
      const r = { ok: false, ms: 0, fail: null, how: null, shot: false };
      try {
        r.how = await this.playStep(step, secrets, stopped);
        r.ok = true;
      } catch (err) {
        r.fail = { code: err.code || 'mb_command_failed', params: err.params || { message: oneLine(err.message) } };
      }
      r.ms = Date.now() - at;
      // What the step changed gets on the screen; after the last one, a crash also gets time to show in the log.
      await sleep(i === job.steps.length - 1 ? 1500 : 400);
      if (job.cancelled) break;
      // Right after a password is typed it could be readable in the picture.
      if (!step.secret)
        r.shot = await this.capture()
          .then((png) => fs.writeFile(path.join(dir, `step-${i + 1}.png`), png))
          .then(() => true, () => false);
      job.crashes = crashed().map(({ type, time, app, title, text }) => ({ type, time, app, title, text }));
      if (job.crashes.length) {
        r.ok = false;
        r.fail = { code: 'mb_app_crashed', params: {} };
      }
      job.results.push(r);
      this.send({ t: 'run', run: runView(job) });
      if (!r.ok) break; // the next steps build on this one
    }
  }

  /** Wait until `look(elements)` finds something; null when the time is up. */
  async waitFor(look, stopped) {
    const end = Date.now() + MOBILE_LIMITS.findSec * 1000;
    for (;;) {
      const nodes = await this.elements();
      const hit = look(nodes);
      if (hit) return hit;
      if (Date.now() >= end || stopped()) return null;
      await sleep(400);
    }
  }

  /** Returns how a tap found its place: "element" or "position". */
  async playStep(s, secrets, stopped) {
    const limit = { s: MOBILE_LIMITS.findSec };
    switch (s.type) {
      case 'launch':
        await this.sh(s.clear ? `pm clear ${q(s.pkg)}` : `am force-stop ${q(s.pkg)}`);
        await this.launch(s.pkg);
        return null;
      case 'tap':
      case 'long': {
        if (!s.sel) {
          await this.capture(); // its size now: the phone may have been turned
          await this.tapPx(...this.px(s.x, s.y), s.type === 'long');
          return 'position';
        }
        const node = await this.waitFor((nodes) => findOne(nodes, s.sel), stopped);
        if (!node) throw mobileError(404, 'mb_not_found', { label: s.sel.label || s.sel.value, ...limit }, 'The element did not appear.');
        await this.tapPx(...centre(node), s.type === 'long');
        return 'element';
      }
      case 'swipe':
        await this.capture();
        await this.swipe(s);
        return null;
      case 'text':
        await this.typeText(s.secret ? secrets[s.secret] : s.text);
        return null;
      case 'key':
        await this.input(`input keyevent ${KEYCODES[s.key]}`);
        return null;
      case 'link':
        await this.openLink(s.url);
        return null;
      case 'see':
        if (!(await this.waitFor((nodes) => screenHas(nodes, s.text), stopped))) throw mobileError(404, 'mb_text_missing', { text: s.text, ...limit }, 'The text did not appear.');
        return null;
      case 'gone':
        // An empty list is a screen that could not be read, not a screen without the text.
        if (!(await this.waitFor((nodes) => nodes.length && !screenHas(nodes, s.text), stopped))) throw mobileError(409, 'mb_text_present', { text: s.text, ...limit }, 'The text is still there.');
        return null;
      default:
        await sleep(s.ms);
        return null;
    }
  }

  /* ---- The end ---- */

  /** `reason`: told to a tester who is looking at the phone. */
  async close(reason) {
    if (this.closed) return;
    this.closed = true;
    this.auto = false;
    if (reason) this.send({ t: 'closed', ...reason });
    clearTimeout(this.grace);
    for (const x of this.timers) clearInterval(x);
    if (this.run) this.run.cancelled = true;
    this.perf.on = false;
    this.logcat?.kill();
    if (this.video) await this.stopVideo().catch(() => {});
    await this.restoreConditions().catch(() => {});
    // Only now may the device be opened again: what it reads as "before" must be the restored state.
    sessions.delete(this.serial);
    this.client = null;
    await fs.rm(this.dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** The app a virtual phone was started for (startPhone), once. */
function startWanted(s) {
  const phone = virtualBySerial(s.serial);
  if (!phone?.app || s.auto) return;
  const { app } = phone;
  phone.app = null;
  s.startApp(app);
}

/** Somebody on this computer looks at it: another page on this computer may take it over. Not from a tester elsewhere, or from an automatic test. */
const canTake = (s) => !!s?.client?.here && !s.auto && !s.closed;
const TAKEN = { code: 'mb_taken', error: 'This phone was opened in another tab.' };

/** Use a device. A tester who reloads the page finds the session as it was left. `take`: also when another tab on this computer has it. */
export async function openSession(serial, client, { take = false } = {}) {
  const inUse = () => mobileError(409, 'mb_in_use', {}, 'Another tester (or another tab) is using this device.');
  // A new session, not the old one: the other tab may have lost the phone's screen.
  if (take && client.here && canTake(sessions.get(serial))) await sessions.get(serial).close(TAKEN);
  const held = sessions.get(serial);
  if (held) {
    if (held.client || held.closed) throw inUse();
    held.attach(client);
    startWanted(held);
    return held;
  }
  if (opening.has(serial)) throw inUse();
  const start = (async () => {
    const d = parseDevices((await adb(['devices', '-l'])).out).find((x) => x.serial === serial);
    if (!d) throw mobileError(404, 'mb_device_gone', {}, 'The device is not connected any more.');
    if (d.state === 'unauthorized') throw mobileError(409, 'mb_unauthorized', {}, 'The phone has not allowed this computer yet: accept "Allow USB debugging" on its screen.');
    if (['starting', 'stopping'].includes(virtualBySerial(serial)?.state)) throw mobileError(409, 'mb_virtual_starting', {}, 'This virtual phone is still starting.');
    if (d.state !== 'device') throw mobileError(409, 'mb_not_ready', { state: d.state }, `The device is not ready (${d.state}).`);
    const s = new DeviceSession(serial, { ...(await describe(serial)), emulator: d.emulator });
    await s.open();
    sessions.set(serial, s);
    return s;
  })();
  opening.set(serial, start);
  try {
    const s = await start;
    s.attach(client);
    startWanted(s);
    return s;
  } finally {
    opening.delete(serial);
  }
}

/** The session of an automatic test: nobody has to look at it, and whoever does cannot touch it. */
export async function openAuto(serial) {
  if (sessions.has(serial) || opening.has(serial)) throw mobileError(409, 'mb_in_use', {}, 'Another tester (or another tab) is using this device.');
  const start = describe(serial).then(async (info) => {
    const s = new DeviceSession(serial, { ...info, emulator: true });
    s.auto = true;
    await s.open();
    sessions.set(serial, s);
    return s;
  });
  opening.set(serial, start);
  return start.finally(() => opening.delete(serial));
}

export async function stopVirtual(name, { take = false } = {}) {
  const p = virtualPhones().find((x) => x.name === name);
  const s = p && sessions.get(p.serial);
  if (s?.auto) throw autoBusy();
  if (s?.client && !(take && canTake(s))) throw mobileError(409, 'mb_in_use', {}, 'Another tester (or another tab) is using this device.');
  await s?.close(s.client ? TAKEN : undefined);
  return stopPhone(name);
}

export function getSession(id) {
  const s = [...sessions.values()].find((x) => x.id === id && !x.closed);
  if (!s) throw mobileError(404, 'mb_session_gone', {}, 'This device is no longer open.');
  return s;
}

/** Commands of the page, by name. What is not listed here cannot be called. */
const COMMANDS = {
  act: (s, a) => s.act(a),
  touch: (s, a) => s.touch(a),
  view: (s, a) => ((s.viewing = a.on === true), {}),
  apps: (s) => s.apps(),
  installed: (s) => s.installed(),
  select: (s, a) => (s.free(), s.turn(() => s.select(a.pkg))),
  app: (s, a) => s.appAction(a),
  installApk: (s, a) => s.installUploaded(a),
  link: (s, a) => s.link(a),
  conditions: (s) => s.conditions(),
  condition: (s, a) => s.setCondition(a),
  restore: (s) => (s.free(), s.turn(() => s.restoreConditions())),
  shot: (s) => s.shot(),
  videoStart: (s) => s.startVideo(),
  videoStop: (s) => s.stopVideo(),
  coldStarts: (s) => s.coldStarts(),
  watchPerf: (s, a) => s.watchPerf(a),
  record: (s) => s.startRecording(),
  recordStop: (s) => s.stopRecording(),
  check: (s, a) => s.checkText(a),
  replay: (s, a) => s.replay(a),
  replayStop: (s) => (s.auto ? {} : s.stopReplay()),
  release: (s) => (s.auto ? (s.detach(s.client), {}) : s.close().then(() => ({}))),
};

export async function runCommand(session, name, args) {
  if (!Object.hasOwn(COMMANDS, name)) throw mobileError(400, 'mb_command_failed', { message: String(name).slice(0, 40) }, 'Unknown command.');
  return COMMANDS[name](session, args && typeof args === 'object' ? args : {});
}

/** The server stops: phones are left as they were found. */
export async function closeMobile() {
  await stopAppTests();
  await Promise.all([...sessions.values()].map((s) => s.close().catch(() => {})));
  await stopAllPhones();
}

export function sessionFile(s, kind, n) {
  const x = (kind === 'video' ? s.videos : s.shots).find((y) => y.n === Number(n));
  if (!x) throw mobileError(404, 'mb_shot_gone', {}, 'This file no longer exists.');
  return x.file;
}
