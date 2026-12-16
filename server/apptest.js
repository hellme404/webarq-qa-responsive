/* Mobile App module, "Test an APK": an uploaded app installed and tried out by itself on a list of
 * virtual phones, one after another, without a tester or a real phone.
 *
 * What the server can judge is whether the app installs, opens, and keeps running: crashes and "not
 * responding" are found in the log. Whether a screen looks right is for a person, so every check
 * leaves a screenshot. "Explore" taps its way through the app like an impatient user; it never types,
 * and leaves buttons alone that could order, pay, send or delete something. */

import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { createStore, keepMs } from './store.js';
import { adb, q, mobileError, installFailure, parseMemory } from './adb.js';
import { centre, selectorAt, secretsOf } from './mobile-ui.js';
import { cannotRun, expectedAbis, findApk, listApks } from './apk.js';
import { androidName, findImage, hostAbi, installedAbis, sdkState } from './android-sdk.js';
import { FIXED_GPU, MODELS, acceleration, findModel, startPhone, stopPhone, virtualPhones } from './virtual.js';

export const APPTEST_LIMITS = Object.freeze({ phones: 12, taps: 30, exploreSec: 180, screens: 12 });
export const CHECKS = Object.freeze(['dark', 'font', 'landscape', 'offline', 'explore']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const oneLine = (s) => String(s ?? '').trim().split('\n')[0].slice(0, 300);

/* ---------------- Saved results ---------------- */

const FIELDS = ['id', 'status', 'createdAt', 'finishedAt', 'apk', 'checks', 'test', 'phones', 'verdict'];
const view = (j) => Object.fromEntries(FIELDS.map((k) => [k, j[k] ?? null]));
const store = createStore('apptest', {
  entry: (j) => ({ id: j.id, status: j.status, createdAt: j.createdAt, name: j.apk.name, pkg: j.apk.pkg, version: j.apk.versionName, phones: j.phones.length, passed: j.phones.filter((p) => p.verdict === 'ok').length, verdict: j.verdict }),
  toDisk: view,
  fromDisk: (data) => data,
});
export const listAppTests = () => store.lines();
export async function getAppTest(id) {
  const j = await store.find(id);
  if (!j) throw mobileError(404, 'mb_run_gone', {}, 'This test run is no longer on the server: it was deleted or is past its keeping time.');
  return { ...view(j), expiresAt: j.finishedAt ? j.finishedAt + keepMs() : null };
}
export async function removeAppTest(id) {
  if (current?.id === id) cancelAppTest(id);
  await store.discard(id);
}
export async function appTestShot(id, name) {
  const j = await store.find(id);
  if (!j || !/^[a-z0-9-]{1,40}$/.test(String(name))) throw mobileError(404, 'mb_shot_gone', {}, 'This file no longer exists.');
  return path.join(store.dir(j.id), `${name}.png`);
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; // never a formula in a spreadsheet
};
export async function appTestCsv(id) {
  const j = await getAppTest(id);
  const rows = [['phone', 'android', 'check', 'result', 'problem', 'seconds', 'start_ms', 'memory_mb', 'screens_found', 'taps']];
  for (const p of j.phones) {
    if (p.error) rows.push([p.name, p.android, 'start_phone', 'bad', `${p.error.code} ${p.error.params?.message || ''}`.trim(), '', '', '', '', '']);
    for (const c of p.checks) rows.push([p.name, p.android, c.id, c.state, c.fail ? `${c.fail.code} ${Object.values(c.fail.params || {}).join(' ')}`.trim() : '', Math.round(c.ms / 100) / 10, c.id === 'open' ? (p.startMs ?? '') : '', c.id === 'open' ? (p.memMb ?? '') : '', c.screens ?? '', c.taps ?? '']);
  }
  return { name: `${j.apk.pkg}_${j.apk.versionName || j.apk.versionCode || ''}`.replace(/[^\w.-]+/g, '-'), csv: `${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n` };
}

/* ---------------- What the page shows ---------------- */

/** Uploaded apps, phones and Android versions; per app, why a version cannot run it. */
export async function labState() {
  const apks = await listApks();
  const sdk = await sdkState().catch((err) => ({ tools: [], images: [], jobs: [], error: { code: err.code, params: err.params } }));
  const host = hostAbi();
  const emulator = sdk.tools.find((x) => x.id === 'emulator')?.installed;
  return {
    models: MODELS,
    ...sdk,
    accel: emulator ? await acceleration() : null,
    phones: virtualPhones(),
    chooseGpu: !FIXED_GPU,
    apks: apks.map((a) => ({ ...a, fit: Object.fromEntries(sdk.images.map((x) => [x.api, cannotRun(a, x.api, x.abis || expectedAbis(x.api, host))])) })),
    running: appTestRunning(),
    limits: APPTEST_LIMITS,
  };
}

/* ---------------- Starting ---------------- */

/** @type {object|null} */
let current = null;
export const appTestRunning = () => current?.id || null;

/** The uploaded app, when this Android version can run it: { id, name, pkg }. */
export async function appFor(apkId, api) {
  const apk = await findApk(apkId);
  const image = await findImage(api);
  if (!image.installed) throw mobileError(409, 'mb_image_missing', { name: image.name }, `Android ${image.name} is not downloaded yet.`);
  const no = cannotRun(apk, image.api, installedAbis(image.path) || expectedAbis(image.api, hostAbi()));
  if (no) throw mobileError(409, no.code, no.params, `This app cannot run on Android ${image.name}.`);
  return { id: apk.id, name: apk.name, pkg: apk.pkg };
}

/** Which checks to run on which phones. `deps` are given by mobile.js: openAuto(serial, info), getTest(id). */
export async function startAppTest({ apk: apkId, phones, checks, testId, secrets } = {}, deps) {
  if (current) throw mobileError(409, 'mb_apptest_busy', {}, 'A test is running already: wait for it or stop it.');
  const apk = await findApk(apkId);
  const list = [];
  for (const p of Array.isArray(phones) ? phones : []) {
    const model = findModel(p?.model);
    const image = await findImage(p?.api);
    if (!image.installed) throw mobileError(409, 'mb_image_missing', { name: image.name }, `Android ${image.name} is not downloaded yet.`);
    if (list.some((x) => x.model === model.id && x.api === image.api)) continue;
    const no = cannotRun(apk, image.api, installedAbis(image.path) || expectedAbis(image.api, hostAbi()));
    if (no) throw mobileError(409, no.code, no.params, `This app cannot run on Android ${image.name}.`);
    list.push({ model: model.id, api: image.api, name: model.name, android: androidName(image.api), size: `${model.w}×${model.h}`, state: 'waiting', verdict: null, error: null, serial: null, checks: [], startMs: null, memMb: null, crashes: [], runId: null });
  }
  if (!list.length) throw mobileError(400, 'mb_no_phones', {}, 'Pick at least one phone.');
  if (list.length > APPTEST_LIMITS.phones) throw mobileError(400, 'mb_many_phones', { max: APPTEST_LIMITS.phones }, `At most ${APPTEST_LIMITS.phones} phones in one test.`);
  let test = null;
  const values = {};
  if (testId) {
    const saved = await deps.getTest(testId);
    test = { id: saved.id, name: saved.name };
    for (const name of secretsOf(saved.steps)) {
      values[name] = String(secrets?.[name] ?? '');
      if (!values[name]) throw mobileError(400, 'mb_no_secret', { name }, `Fill in "${name}".`);
    }
  }
  if (current) throw mobileError(409, 'mb_apptest_busy', {}, 'A test is running already: wait for it or stop it.');
  const { file, ...about } = apk;
  const job = (current = store.start({
    id: crypto.randomUUID(),
    status: 'running',
    createdAt: Date.now(),
    finishedAt: null,
    apk: about,
    checks: CHECKS.filter((c) => Array.isArray(checks) && checks.includes(c)),
    test,
    phones: list,
    verdict: null,
  }));
  await fs.mkdir(store.dir(job.id), { recursive: true });
  // Kept out of the job: what is in it is saved and shown.
  job.done = runAll(job, { ...deps, file, secrets: values })
    .catch((err) => console.error('[apptest]', err))
    .then(async () => {
      job.status = job.cancelled ? 'cancelled' : 'done';
      job.finishedAt = Date.now();
      job.verdict = worst(job.phones.map((p) => p.verdict));
      current = null;
      await store.finish(job);
    });
  return view(job);
}

export function cancelAppTest(id) {
  if (current && current.id === id) {
    current.cancelled = true;
    current.phone?.(); // stop waiting for a phone that is starting
  }
  return {};
}
export async function stopAppTests() {
  const job = current;
  if (!job) return;
  cancelAppTest(job.id);
  await Promise.race([job.done, sleep(20_000)]);
}

const RANK = ['ok', 'warn', 'bad'];
export const worst = (list) => list.reduce((w, v) => (RANK.indexOf(v) > RANK.indexOf(w) ? v : w), list.some((v) => v === 'ok') ? 'ok' : null);

async function runAll(job, ctx) {
  // Same Android version after another: nothing to gain from switching back and forth.
  for (const phone of job.phones) {
    if (job.cancelled) {
      phone.state = 'cancelled';
      continue;
    }
    let virtual = null;
    let session = null;
    phone.state = 'starting';
    phone.at = Date.now();
    try {
      virtual = await startPhone({ model: phone.model, api: phone.api });
      phone.serial = virtual.serial;
      await Promise.race([virtual.ready, new Promise((_, reject) => (job.phone = () => reject(new Error('cancelled'))))]);
      if (!job.cancelled) {
        session = await ctx.openAuto(virtual.serial);
        phone.state = 'testing';
        await tryApp(job, phone, session, ctx);
      }
    } catch (err) {
      if (!job.cancelled) phone.error = { code: err.code || 'mb_command_failed', params: err.params || { message: oneLine(err.message) } };
    }
    job.phone = null;
    if (session) {
      await session.sh(`am force-stop ${q(job.apk.pkg)}`).catch(() => {});
      await session.close({ code: 'mb_auto_done' }).catch(() => {});
      await adb(['uninstall', job.apk.pkg], { serial: virtual.serial, timeoutMs: 60_000 }).catch(() => {});
    }
    if (virtual) await stopPhone(virtual.name).catch(() => {});
    phone.ms = Date.now() - phone.at;
    phone.verdict = phone.error ? 'bad' : worst(phone.checks.map((c) => c.state));
    phone.state = job.cancelled ? 'cancelled' : 'done';
  }
}

/* ---------------- The checks on one phone ---------------- */

async function tryApp(job, phone, s, ctx) {
  const { pkg } = job.apk;
  const index = job.phones.indexOf(phone) + 1;
  const crashCount = () => s.crashes.filter((c) => c.app === pkg).length;
  const alive = async () => !!(await s.sh(`pidof ${q(pkg)}`)).out.trim();

  /** One check: what it does, then whether the app survived it, and a picture. */
  const check = async (id, run) => {
    if (job.cancelled || s.closed) return false;
    const c = { id, state: 'running', ms: 0, fail: null, shots: [] };
    phone.checks.push(c);
    const at = Date.now();
    const before = crashCount();
    const picture = async () => {
      const name = `p${index}-${id}${c.shots.length ? `-${c.shots.length + 1}` : ''}`;
      const png = await stillScreen(s);
      await fs.writeFile(path.join(store.dir(job.id), `${name}.png`), png);
      c.shots.push(name);
    };
    try {
      await run(c, picture);
      if (c.state === 'running') c.state = 'ok';
      if (!c.shots.length && id !== 'install') await picture().catch(() => {});
      await sleep(1200); // a crash needs a moment to show up in the log
      const found = s.crashes.filter((x) => x.app === pkg).slice(before);
      phone.crashes.push(...found.map(({ type, time, app, title, text }) => ({ check: id, type, time, app, title, text })));
      if (found.some((x) => x.type !== 'anr')) Object.assign(c, { state: 'bad', fail: { code: 'mb_app_crashed', params: {} } });
      // Not certain: a computer that is too slow for the emulator makes apps "not respond" as well.
      else if (found.length) Object.assign(c, { state: 'warn', fail: { code: 'mb_app_anr', params: {} } });
      else if (id !== 'install' && c.state === 'ok' && !(await alive())) Object.assign(c, { state: 'bad', fail: { code: 'mb_app_closed', params: {} } });
    } catch (err) {
      if (!job.cancelled) Object.assign(c, { state: 'bad', fail: { code: err.code || 'mb_command_failed', params: err.params || { message: oneLine(err.message) } } });
      else c.state = 'skip';
    }
    c.ms = Date.now() - at;
    return c.state !== 'bad';
  };
  const reopen = async () => {
    await s.sh(`am force-stop ${q(pkg)}`);
    await s.launch(pkg);
  };
  const under = (id, key, value) =>
    job.checks.includes(id) &&
    check(id, async (c, picture) => {
      try {
        await s.setCondition({ key, value }, true);
        await reopen();
        await appShown(s, pkg);
        await picture();
        if (id === 'landscape' && s.size.h > s.size.w) Object.assign(c, { state: 'skip', fail: { code: 'mb_stays_portrait', params: {} } });
      } finally {
        await s.restoreConditions().catch(() => {});
      }
    });

  const installed = await check('install', async () => {
    await adb(['uninstall', pkg], { serial: s.serial, timeoutMs: 60_000 }).catch(() => {}); // left by a run that was cut off
    // -g: with its permissions. Otherwise the same question of Android covers the app in every check.
    const { out, err } = await adb(['install', '-r', '-t', '-g', ctx.file], { serial: s.serial, timeoutMs: 600_000 });
    const failure = installFailure(`${out}\n${err}`);
    if (failure) throw mobileError(422, 'mb_install_failed', { reason: failure }, `Android refused the app: ${failure}`);
    await s.select(pkg);
  });
  if (!installed) return;

  const opened = await check('open', async (_c, picture) => {
    const r = await s.launch(pkg);
    phone.startMs = r.totalMs;
    await appShown(s, pkg);
    await picture();
    const kb = parseMemory((await s.sh(`dumpsys meminfo ${q(pkg)}`)).out);
    phone.memMb = kb ? Math.round(kb / 102.4) / 10 : null;
  });
  if (!opened) return; // an app that does not open says nothing about dark mode

  if (ctx.secrets && job.test)
    await check('test', async (c) => {
      const run = await s.autoReplay({ testId: job.test.id, secrets: ctx.secrets }, () => job.cancelled);
      c.runId = run.id;
      c.steps = { passed: run.results.filter((r) => r.ok).length, total: run.steps.length };
      const bad = run.results.find((r) => !r.ok);
      if (!run.pass) Object.assign(c, { state: 'bad', fail: run.stop || bad?.fail || { code: 'mb_command_failed', params: { message: '' } } });
    });
  await under('dark', 'dark', true);
  await under('font', 'font', 1.3);
  await under('landscape', 'rotation', 'landscape');
  if (job.checks.includes('explore'))
    await check('explore', async (c, picture) => {
      await reopen();
      await explore({ s, pkg, c, picture, crashed: () => s.crashes.filter((x) => x.app === pkg && x.type !== 'anr').length, stopped: () => job.cancelled || s.closed, reopen });
    });
  await under('offline', 'offline', true); // last: the connection needs a while to come back
}

/** Wait until the splash screen is gone: there is something of the app to read or tap. A question
 *  of Android in front of it (a permission) is answered with yes. An app that Android cannot read (a
 *  game) is waited for a few seconds only. */
async function appShown(s, pkg) {
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(500)) {
    const nodes = await s.elements();
    const allow = nodes.find((n) => ALLOW.test(n.id));
    if (allow) await s.tapPx(...centre(allow));
    else if (nodes.some((n) => n.pkg === pkg && (n.text || n.desc || n.clickable))) return;
  }
}

/** A picture once two in a row are the same (loading finished), or after a few seconds. */
async function stillScreen(s) {
  let last = null;
  const end = Date.now() + 8000;
  for (;;) {
    const png = await s.capture();
    const hash = crypto.createHash('sha1').update(png).digest('hex');
    if (hash === last || Date.now() > end) return png;
    last = hash;
    await sleep(700);
  }
}

/* ---------------- Explore ---------------- */

/** Buttons that could do something in the real world. */
const HANDS_OFF =
  /\b(log ?out|sign ?out|keluar|delete|remove|hapus|erase|reset|pay|bayar|buy|beli|order|pesan sekarang|checkout|purchase|subscribe|langganan|berlangganan|send|kirim|submit|call|telepon|hubungi|transfer|top ?up|donate|donasi|confirm|konfirmasi|share|bagikan|post|publish|unggah|upload|uninstall|copot)\b/i;
const ALLOW = /:id\/permission_allow(_foreground_only|_one_time)?_button$/;
const area = (n) => Math.max(0, n.box[2] - n.box[0]) * Math.max(0, n.box[3] - n.box[1]);

/** What identifies a screen: its parts, not its texts, which change by themselves. */
export const screenKey = (nodes) => [...new Set(nodes.map((n) => `${n.cls}#${n.id}${n.clickable ? `#${n.text || n.desc}` : ''}`))].sort().join('|');

/** The next thing to tap on this screen, or null: { x, y, key, label }. */
export function nextTap(nodes, pkg, done) {
  const screen = Math.max(1, ...nodes.map(area));
  // The menu at the bottom first: every part of the app gets looked at before one of them in depth.
  const menu = Math.max(...nodes.map((n) => n.box[3])) * 0.88;
  const isMenu = (n) => centre(n)[1] > menu;
  for (const n of [...nodes.filter(isMenu), ...nodes.filter((n) => !isMenu(n))]) {
    if (n.pkg !== pkg || !n.clickable || area(n) < 200 || area(n) > screen * 0.5 || /EditText|AutoComplete|SeekBar/.test(n.cls)) continue;
    const [x, y] = centre(n);
    const sel = selectorAt(nodes, x, y);
    const label = sel?.label || '';
    if (HANDS_OFF.test(label) || HANDS_OFF.test(n.desc) || HANDS_OFF.test(n.id.replace(/^.*\//, '').replace(/_/g, ' '))) continue;
    if (/^\d{1,4}$/.test(label)) continue; // the days of a calendar, the digits of a keypad
    const key = sel ? `${sel.by}|${sel.value}|${sel.index}|${label}` : `at|${x}|${y}`;
    // A long list is the same screen again and again: three of its rows are enough.
    const row = n.id ? `row|${n.id}` : null;
    if (done.has(key) || (row && (done.get(row) || 0) >= 3)) continue;
    return { x, y, key, row, label };
  }
  return null;
}

async function explore({ s, pkg, c, picture, crashed, stopped, reopen }) {
  const done = new Map();
  const screens = new Set();
  const end = Date.now() + APPTEST_LIMITS.exploreSec * 1000;
  const before = crashed();
  c.path = []; // the way to a crash, for the bug report
  c.taps = 0;
  c.screens = 0;
  let empty = 0;
  let dry = 0; // times in a row without anything to tap
  const leave = async () => {
    if (dry % 2) await s.input('input keyevent 4');
    else await reopen();
    c.path.push({ type: dry % 2 ? 'back' : 'reopen', label: '' });
    await sleep(1000);
  };
  while (c.taps < APPTEST_LIMITS.taps && Date.now() < end && !stopped() && crashed() === before) {
    const nodes = await s.elements();
    if (!nodes.length) {
      if (++empty >= 3) break;
      await sleep(1000);
      continue;
    }
    empty = 0;
    const allow = nodes.find((n) => ALLOW.test(n.id));
    if (allow) {
      await s.tapPx(...centre(allow));
      c.path.push({ type: 'allow', label: allow.text });
      await sleep(800);
      continue;
    }
    if (!nodes.some((n) => n.pkg === pkg)) {
      // A browser, the camera, a file picker: back into the app; closing it first if that is not enough.
      if (++dry > 6) break;
      await leave();
      continue;
    }
    const key = screenKey(nodes.filter((n) => n.pkg === pkg));
    if (!screens.has(key)) {
      screens.add(key);
      c.screens = screens.size;
      if (screens.size <= APPTEST_LIMITS.screens) await picture();
    }
    const tap = nextTap(nodes, pkg, done);
    if (!tap) {
      if (++dry > 4) break;
      await leave();
      continue;
    }
    dry = 0;
    done.set(tap.key, 1);
    if (tap.row) done.set(tap.row, (done.get(tap.row) || 0) + 1);
    c.taps++;
    c.path.push({ type: 'tap', label: tap.label });
    await s.tapPx(tap.x, tap.y);
    await sleep(900);
  }
  if (!c.screens) Object.assign(c, { state: 'skip', fail: { code: 'mb_explore_blind', params: {} } });
}
