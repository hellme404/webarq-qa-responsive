/* Web Tests: flows on a website, recorded once on a live device (see webtest-page.js and session.js) and
 * played back on any number of devices and engines.
 *
 * A test is a file of its own in DATA_DIR/web-tests: steps, how to find each element, and for a password
 * only its name. A run is a saved result (store.js) with, for every device, what each step did, a
 * screenshot after it, and why it failed. Passwords come with the request to run and are never written. */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { resolveDevice } from './devices.js';
import { openDevicePage, credentialsFor, sanitizeAuthList, CodedError, GuestSession } from './session.js';
import { sanitizeConditions } from './conditions.js';
import { createStore, keepMs } from './store.js';
import { installToolkit } from './webtest-page.js';
import { createFilm } from './webtest-film.js';
import { clean, playStep, redactor, settle, shoot, watchPage } from './webtest-play.js';
import { cleanWebSteps, secretNames, STEP_LIMITS } from '../public/webtest-steps.js';

const ENGINES = new Set(['chromium', 'webkit', 'firefox']);
const CONCURRENCY = 2; // devices of one run at the same time
const MAX_RUNNING = 2;
const MAX_DEVICES = 12;
const MAX_DEVICE_MS = 10 * 60_000; // without the time a step by hand takes
const HAND_MS = 10 * 60_000; // how long a step by hand waits for somebody
const TAIL_MS = 900; // what the last click led to belongs in the picture
const TIMEOUTS = [5, 10, 20, 30]; // seconds a step may take to find its element
const UUID = /^[0-9a-f-]{36}$/i;

const problem = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });

/* ---------------- Saved tests ---------------- */

const runs = createStore('webtest', {
  entry: (j) => ({
    id: j.id,
    status: j.status,
    createdAt: j.createdAt,
    name: j.name,
    testId: j.testId,
    start: j.start,
    steps: j.steps.length,
    devices: j.devices.length,
    passed: j.devices.filter((d) => d.status === 'pass').length,
    pass: j.pass === true,
  }),
  toDisk: (j) => view(j),
  fromDisk: (data) => data,
});

const FIELDS = ['id', 'status', 'createdAt', 'finishedAt', 'testId', 'name', 'start', 'timeoutSec', 'steps', 'devices', 'pass'];
/** What is saved and sent: named one by one, so that logins and passwords cannot slip in. */
const view = (j) => Object.fromEntries(FIELDS.map((k) => [k, j[k] ?? null]));

const testsDir = () => path.join(path.dirname(runs.folder()), 'web-tests');
const testGone = () => problem(404, 'wt_test_gone', {}, 'This test is no longer on the server: another tester may have deleted it.');
const testFile = (id) => {
  if (!UUID.test(String(id))) throw testGone();
  return path.join(testsDir(), `${id}.json`);
};
const startOf = (steps) => steps.find((s) => s.type === 'goto')?.url || '';

export async function listTests() {
  const files = (await fs.readdir(testsDir()).catch(() => [])).filter((f) => f.endsWith('.json') && UUID.test(f.slice(0, -5)));
  const all = await Promise.all(files.map((f) => fs.readFile(path.join(testsDir(), f), 'utf8').then(JSON.parse).catch(() => null)));
  return all
    .filter((x) => x && Array.isArray(x.steps))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((x) => ({ id: x.id, name: x.name, start: startOf(x.steps), steps: x.steps.length, secrets: secretNames(x.steps), manual: x.steps.filter((s) => s.type === 'manual').length, deviceId: x.deviceId, updatedAt: x.updatedAt }));
}

export async function getTest(id) {
  const file = testFile(id);
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    throw testGone();
  }
}

/** Steps as they may be saved. A test that cannot start is refused, not repaired. */
function readSteps(input) {
  const steps = cleanWebSteps(input);
  if (Array.isArray(input) && input.length > STEP_LIMITS.steps) throw problem(400, 'wt_too_long', { max: STEP_LIMITS.steps }, `A test has at most ${STEP_LIMITS.steps} steps.`);
  if (!steps.length || steps.length !== input.length) throw problem(400, 'wt_bad_steps', {}, 'One of the steps is not complete.');
  if (steps[0].type !== 'goto') throw problem(400, 'wt_no_start', {}, 'The first step has to open a page.');
  return steps;
}

export async function saveTest({ id, name, steps, deviceId } = {}) {
  const title = String(name ?? '').trim().slice(0, 120);
  if (!title) throw problem(400, 'wt_no_name', {}, 'Give the test a name.');
  const clean = readSteps(steps);
  const before = id ? await getTest(id) : null;
  const test = {
    id: before?.id || crypto.randomUUID(),
    name: title,
    deviceId: resolveDevice(deviceId)?.id || before?.deviceId || null, // recorded on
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

/* ---------------- Runs ---------------- */

const runGone = () => problem(404, 'wt_run_gone', {}, 'This test run is no longer on the server: it was deleted or is past its keeping time.');
export const listRuns = () => runs.lines();
export async function getRun(id) {
  const j = await runs.find(id);
  if (!j) throw runGone();
  return { ...view(j), expiresAt: j.finishedAt ? j.finishedAt + keepMs() : null };
}
export const removeRun = (id) => {
  runs.live.get(String(id))?.abort?.abort();
  return runs.discard(id);
};
export async function cancelRun(id) {
  const j = await runs.find(id);
  if (!j) throw runGone();
  if (j.status === 'running') {
    j.cancelled = true;
    j.abort.abort();
  }
  return getRun(id);
}
export async function runShot(id, k, i) {
  const run = await getRun(id);
  const shot = run.devices[Number(k)]?.results[Number(i)]?.shot;
  if (!shot) throw runGone();
  return path.join(runs.dir(run.id), `${Number(k)}-${Number(i)}.jpg`);
}

/** The film of a device: see webtest-film.js. */
export async function runFilm(id, k) {
  const run = await getRun(id);
  if (!run.devices[Number(k)]?.film) throw runGone();
  return path.join(runs.dir(run.id), `${Number(k)}.film`);
}

/**
 * @param {object} body  { testId, devices: [{ deviceId, engine, landscape }], secrets: { name: value }, auth, conditions, timeoutSec }
 */
export async function startRun(body = {}) {
  const test = await getTest(body.testId);
  const steps = readSteps(test.steps);
  const given = body.secrets && typeof body.secrets === 'object' ? body.secrets : {};
  const missing = secretNames(steps).filter((n) => typeof given[n] !== 'string' || !given[n]);
  if (missing.length) throw problem(400, 'wt_secret_missing', { names: missing.join(', ') }, `Fill in: ${missing.join(', ')}`);

  const picked = [];
  for (const d of Array.isArray(body.devices) ? body.devices : []) {
    const device = resolveDevice(d?.deviceId);
    if (!device) continue;
    const engine = ENGINES.has(d.engine) ? d.engine : device.defaultEngine;
    const landscape = d.landscape === true;
    if (picked.some((x) => x.device.id === device.id && x.engine === engine && x.landscape === landscape)) continue;
    picked.push({ device, engine, landscape });
  }
  if (!picked.length) throw problem(400, 'wt_no_devices', {}, 'Pick at least one device.');
  if (picked.length > MAX_DEVICES) throw problem(400, 'wt_too_many_devices', { max: MAX_DEVICES }, `At most ${MAX_DEVICES} devices per run.`);
  if (runs.running().filter((j) => j.status === 'running').length >= MAX_RUNNING) throw problem(409, 'wt_busy', { max: MAX_RUNNING }, `${MAX_RUNNING} test runs are going already: wait for one to finish or stop it.`);

  const job = {
    id: crypto.randomUUID(),
    status: 'running',
    createdAt: Date.now(),
    finishedAt: null,
    testId: test.id,
    name: test.name,
    start: startOf(steps),
    timeoutSec: TIMEOUTS.includes(Number(body.timeoutSec)) ? Number(body.timeoutSec) : 10,
    steps,
    devices: picked.map(({ device, engine, landscape }) => ({
      id: device.id,
      name: device.name,
      category: device.category,
      engine,
      engineVersion: '',
      landscape,
      viewport: landscape ? { width: device.viewport.height, height: device.viewport.width } : { ...device.viewport },
      status: 'pending',
      results: [],
      errors: [], // uncaught JavaScript errors: { step, text }
      failures: [], // answers with status 500 and up: { step, status, url }
      ms: 0,
    })),
    pass: null,
    // Only while it runs, see view():
    secrets: Object.fromEntries(secretNames(steps).map((n) => [n, given[n].slice(0, STEP_LIMITS.value)])),
    auth: sanitizeAuthList(body.auth),
    conditions: { ...sanitizeConditions(body.conditions), network: 'none', cpu: 1 },
    abort: new AbortController(),
    hands: new Map(), // devices that wait for a person, see byHand()
  };
  await fs.mkdir(runs.dir(job.id), { recursive: true });
  runs.start(job);
  run(job, picked).catch((err) => console.error('[webtest]', err));
  return getRun(job.id);
}

async function run(job, picked) {
  const queue = picked.map((d, k) => ({ ...d, k }));
  const worker = async () => {
    for (let d = queue.shift(); d; d = queue.shift()) {
      const info = job.devices[d.k];
      if (job.cancelled || job.removed) info.status = 'cancelled';
      else await runDevice(job, d, info).catch((err) => Object.assign(info, { status: 'error', error: redactor(job.secrets)(firstLine(err)) }));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  job.status = job.cancelled ? 'cancelled' : 'done';
  job.pass = job.status === 'done' && job.devices.every((d) => d.status === 'pass');
  job.finishedAt = Date.now();
  job.secrets = job.auth = null;
  await runs.finish(job);
}

const pause = (ms, signal) => sleep(ms, undefined, { signal }).catch(() => {});
const firstLine = (err) => String(err?.message || err).split('\n')[0];

/** All steps on one device, in a browser of its own: no cookies or logins of an earlier run. */
async function runDevice(job, { device, engine, landscape, k }, info) {
  const began = Date.now();
  const limit = stopwatch(MAX_DEVICE_MS);
  const signal = AbortSignal.any([job.abort.signal, limit.signal]);
  info.status = 'running';
  const say = redactor(job.secrets);
  const tooLong = () => ({ ok: false, code: 'too_long', params: { min: MAX_DEVICE_MS / 60_000 }, ms: 0, shot: false });
  const ctx = { page: null, touch: device.hasTouch, secrets: job.secrets, typed: new Set(), say, timeout: job.timeoutSec * 1000, signal, step: 0, began, marks: [], hush: () => film.hush() };
  const film = createFilm({ file: path.join(runs.dir(job.id), `${k}.film`), began, look: () => (ctx.page ? clean(ctx) : null) });
  const roll = () => film.start(opened.page, opened.viewport, device.deviceScaleFactor);
  let opened = null;
  const close = async () => {
    const o = opened;
    opened = null;
    if (o) await o.context.close().catch(() => {});
  };
  const open = async (url, storageState) => {
    const login = credentialsFor(job.auth, url);
    opened = await openDevicePage({ device, engine, landscape, desktopSite: device.family === 'ipad', httpCredentials: login, storageState, conditions: job.conditions });
    if (signal.aborted) throw new Error('stopped'); // while the browser was starting: closed below
    opened.login = login?.origin || null;
    info.engineVersion = opened.engineVersion;
    await opened.context.addInitScript(installToolkit);
    ctx.page = opened.page;
    ctx.watch = watchPage(opened, {
      say,
      error: (text) => info.errors.length < 20 && info.errors.push({ step: ctx.step, text }),
      failure: (status, url) => info.failures.length < 20 && info.failures.push({ step: ctx.step, status, url }),
    });
    await roll();
  };
  const stop = () => close(); // ends whatever the browser is waiting for
  signal.addEventListener('abort', stop, { once: true });
  try {
    await open(startOf(job.steps));
    for (const [i, step] of job.steps.entries()) {
      if (signal.aborted) break;
      ctx.step = i;
      // The staging password belongs to the browser context: another site with its own needs a new one, with the same cookies.
      const login = step.type === 'goto' && credentialsFor(job.auth, step.url)?.origin;
      if (login && login !== opened.login) {
        const state = await opened.context.storageState().catch(() => undefined);
        await film.pause();
        await close();
        await open(step.url, state);
      }
      const at = Date.now();
      let result;
      if (step.type === 'manual') {
        // Not in the film: what a person does is theirs, and the browser can show its screen only once.
        limit.hold();
        await film.pause();
        result = await byHand({ job, k, info, signal, page: { ...opened, device, engine } });
        if (!signal.aborted) await roll();
        limit.go();
        ctx.going = null;
        ctx.marks = [];
      } else result = await playStep(ctx, step);
      // The tester allowed it: the website does not show this at every screen size.
      if (result.code === 'hidden' && step.maySkip) result = { ok: true, skipped: true, note: 'skipped' };
      if (result.ok && !result.skipped) await settle(ctx);
      if (signal.aborted && job.cancelled) break;
      if (signal.aborted && !result.ok) result = tooLong(); // not the fault of this step
      result.at = at - began;
      result.ms = Date.now() - at;
      if (ctx.marks.length) result.marks = ctx.marks;
      if (result.ok && i === job.steps.length - 1 && !signal.aborted && ['click', 'key'].includes(step.type)) await pause(TAIL_MS, signal);
      const shot = path.join(runs.dir(job.id), `${k}-${i}.jpg`);
      result.shot = !signal.aborted && (await shoot(ctx, shot));
      await film.mark(result.shot && shot);
      info.results.push(result);
      info.ms = Date.now() - began;
      if (!result.ok) break;
    }
    const last = info.results.at(-1);
    if (job.cancelled) info.status = 'cancelled';
    else if (info.results.length === job.steps.length && last.ok) info.status = 'pass';
    else {
      info.status = 'fail';
      if (last?.ok) info.results.push(tooLong());
    }
  } catch (err) {
    info.status = job.cancelled ? 'cancelled' : signal.aborted ? 'fail' : 'error';
    if (info.status === 'fail') info.results.push(tooLong());
    if (info.status === 'error') info.error = say(firstLine(err));
  } finally {
    signal.removeEventListener('abort', stop);
    limit.hold();
    info.ms = Date.now() - began;
    info.film = await film.end();
    await close();
  }
}

/** A time limit that can stand still. */
function stopwatch(ms) {
  const over = new AbortController();
  let left = ms;
  let since = 0;
  let timer = null;
  const go = () => {
    since = Date.now();
    timer = setTimeout(() => over.abort(), Math.max(0, left));
  };
  const hold = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    left -= Date.now() - since;
  };
  go();
  return { signal: over.signal, go, hold };
}

/* ---------------- Steps by hand ---------------- */

/**
 * The test stands still until a person has done what a program cannot or should not do, such as a CAPTCHA.
 * The dashboard shows the page of this very test (same cookies, same half-filled form) and passes on mouse
 * and keys; whoever does it says whether the test can go on.
 */
async function byHand({ job, k, info, signal, page }) {
  let guest = null;
  let over = false;
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  // One after the other: two dashboards may ask for the screen at the same time.
  let turn = Promise.resolve();
  const next = (fn) => (turn = turn.then(fn).catch((err) => console.error('[webtest] by hand:', firstLine(err))));
  const hand = {
    answer: (ok) => answer(ok ? { ok: true } : { ok: false, code: 'by_hand', params: {} }),
    /** The newest dashboard gets the screen; the one before is told. */
    show: (client) =>
      next(async () => {
        const before = guest;
        guest = null;
        await before?.leave();
        before?.io.end();
        if (over) return client.end();
        const g = new GuestSession(client);
        try {
          await g.adopt(page);
          guest = g;
        } catch (err) {
          await g.leave();
          client.end();
          throw err;
        }
      }),
    leave: (client) => next(() => guest?.io === client && guest.leave().then(() => (guest = null))),
    input: (client, msg) => (guest?.io === client ? guest.handle(msg) : Promise.resolve()),
  };
  const stopped = () => answer({ ok: false, code: 'stopped', params: {} });
  const gone = () => answer({ ok: false, code: 'browser', params: {} });
  const late = setTimeout(() => answer({ ok: false, code: 'no_answer', params: { min: HAND_MS / 60_000 } }), HAND_MS);
  signal.addEventListener('abort', stopped, { once: true });
  page.context.once('close', gone);
  page.page.once('crash', gone);
  info.status = 'waiting';
  info.waitUntil = Date.now() + HAND_MS;
  job.hands.set(k, hand);
  try {
    if (signal.aborted) stopped();
    return await answered;
  } finally {
    over = true;
    clearTimeout(late);
    job.hands.delete(k);
    signal.removeEventListener('abort', stopped);
    page.context.off('close', gone);
    page.page.off('crash', gone);
    delete info.waitUntil;
    info.status = 'running';
    await next(async () => {
      await guest?.leave();
      guest?.io.end();
      guest = null;
    });
  }
}

/** @returns the waiting step of a device, to show it and to answer it. */
export function handOf(id, k) {
  const hand = runs.live.get(String(id))?.hands?.get(Number(k));
  if (!hand) throw problem(409, 'wt_not_waiting', {}, 'This device is not waiting for you (any more).');
  return hand;
}
export function answerHand(id, k, body) {
  handOf(id, k).answer(body?.ok === true);
  return getRun(id);
}
