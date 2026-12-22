/* Batch screenshots: a list of URLs × a set of devices, captured in the background with the same
 * device identity as the live panes (openDevicePage). Images are saved with the batch (server/store.js,
 * kept for HISTORY_DAYS), shown as a gallery in the client and downloadable as one ZIP. */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { request } from 'playwright';
import { resolveDevice } from './devices.js';
import { openDevicePage, credentialsFor, sanitizeAuthList, sanitizeStorageState, normalizeUrl, CodedError } from './session.js';
import { writeZip } from './zip.js';
import { sanitizeConditions } from './conditions.js';
import { createStore, keepMs } from './store.js';

const CONCURRENCY = Math.max(1, Number(process.env.BATCH_CONCURRENCY || 2)); // devices captured at once
const MAX_URLS = 200;
const MAX_DEVICES = 24;
const MAX_ITEMS = 600;
const MAX_RUNNING = 2;
const ENGINES = new Set(['chromium', 'webkit', 'firefox']);
const WAIT_CHOICES = [0, 500, 1000, 2000, 3000, 5000, 10000];

// Running batches in memory, finished ones on disk. Staging passwords and cookies are not saved.
const store = createStore('batch', {
  entry: (b) => ({
    id: b.id,
    status: b.status,
    createdAt: b.createdAt,
    label: zipName(b),
    start: b.urls[0],
    urls: b.urls.length,
    devices: b.devices.length,
    ok: b.items.filter((it) => it.status === 'ok').length,
    compare: b.compare?.mode || null,
  }),
  toDisk: ({ dir, refs, auth, storageState, cancelled, removed, ...rest }) => rest,
  fromDisk: (data, dir) => ({ ...data, dir, refs: new Map(), auth: [], storageState: undefined, cancelled: false }),
  // A running before / after batch copies the images of its "before" batch when it starts.
  inUse: () => store.running().filter((b) => b.status === 'running' && b.compare?.mode === 'batch').map((b) => b.compare.baseline.id),
});
const runningCount = () => store.running().filter((b) => b.status === 'running').length;

const httpError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });

/* ---------------- Create ---------------- */

const busyError = () => httpError(429, 'batch_busy', { max: MAX_RUNNING }, `${MAX_RUNNING} batches are already running. Wait for one to finish.`);

export async function createBatch(body = {}) {
  if (runningCount() >= MAX_RUNNING) throw busyError();

  const urls = [];
  for (const raw of Array.isArray(body.urls) ? body.urls : []) {
    const s = String(raw || '').trim();
    if (!s || s.startsWith('#')) continue;
    try {
      const url = normalizeUrl(s);
      if (!urls.includes(url)) urls.push(url);
    } catch {
      /* skip what is not a URL */
    }
  }
  if (!urls.length) throw httpError(400, 'batch_no_urls', {}, 'Enter at least one valid URL.');
  if (urls.length > MAX_URLS) throw httpError(400, 'batch_too_many_urls', { max: MAX_URLS }, `At most ${MAX_URLS} URLs per batch.`);

  const devices = [];
  for (const d of (Array.isArray(body.devices) ? body.devices : []).slice(0, MAX_DEVICES)) {
    const device = resolveDevice(d?.deviceId, d?.custom);
    if (!device) continue;
    const engine = ENGINES.has(d.engine) ? d.engine : device.defaultEngine;
    const landscape = Boolean(d.landscape);
    const desktopSite = device.family === 'ipad' ? d.desktopSite !== false : false;
    if (devices.some((x) => x.device.id === device.id && x.engine === engine && x.landscape === landscape && x.desktopSite === desktopSite && device.id !== 'custom')) continue;
    devices.push({ device, engine, landscape, desktopSite });
  }
  if (!devices.length) throw httpError(400, 'batch_no_devices', {}, 'Pick at least one device.');

  // Visual comparison: the same paths on another site (A vs B), or an earlier batch (before / after).
  const compare = await parseCompare(body.compare, urls);
  const shots = urls.length * devices.length * (compare?.mode === 'origin' ? 2 : 1);
  if (shots > MAX_ITEMS) throw httpError(400, 'batch_too_many_items', { max: MAX_ITEMS, n: shots }, `${shots} screenshots is too many (max ${MAX_ITEMS}).`);

  const id = crypto.randomUUID();
  const dir = store.dir(id);
  await fs.mkdir(dir, { recursive: true });
  const batch = {
    id,
    dir,
    status: 'running',
    createdAt: Date.now(),
    finishedAt: null,
    fullPage: body.fullPage !== false,
    autoScroll: body.autoScroll !== false,
    waitMs: WAIT_CHOICES.includes(Number(body.waitMs)) ? Number(body.waitMs) : 0,
    auth: sanitizeAuthList(body.auth),
    storageState: sanitizeStorageState(body.storageState),
    // Language, time zone, light/dark and reduced motion; no network or CPU throttling in batches.
    conditions: { ...sanitizeConditions(body.conditions), network: 'none', cpu: 1 },
    urls,
    devices: devices.map((d, k) => ({
      k,
      id: d.device.id,
      name: d.device.name,
      category: d.device.category,
      engine: d.engine,
      engineVersion: '',
      landscape: d.landscape,
      desktopSite: d.desktopSite,
      viewport: d.landscape ? { width: d.device.viewport.height, height: d.device.viewport.width } : { ...d.device.viewport },
      dpr: d.device.deviceScaleFactor,
    })),
    items: [],
    cancelled: false,
    compare: compare && { mode: compare.mode, origin: compare.origin, baseline: compare.baseline && { id: compare.baseline.id, createdAt: compare.baseline.createdAt } },
    refs: new Map(), // before/after: item i → the earlier batch's image, copied in when the run starts
  };
  // Item i = url u on device k, row by row: the gallery shows one row per URL.
  urls.forEach((url, u) => devices.forEach((_, k) => batch.items.push({ i: batch.items.length, u, k, url, status: 'pending' })));
  if (compare?.mode === 'origin') {
    for (const it of batch.items) {
      const u = new URL(it.url);
      it.refUrl = compare.origin + u.pathname + u.search;
      it.cmp = 'pending';
    }
  } else if (compare?.mode === 'batch') {
    const prev = compare.baseline;
    const sig = (d) => `${d.id}|${d.engine}|${d.landscape}|${d.desktopSite}|${d.viewport.width}x${d.viewport.height}`;
    for (const it of batch.items) {
      const want = sig(batch.devices[it.k]);
      const old = prev.items.find((x) => x.url === it.url && x.status === 'ok' && sig(prev.devices[x.k]) === want);
      if (!old) {
        it.cmp = 'missing';
        continue;
      }
      it.cmp = 'pending';
      it.ref = pick(old, ['http', 'title', 'finalUrl', 'width', 'height', 'errors', 'failed', 'warning']);
      batch.refs.set(it.i, { dir: prev.dir, i: old.i });
    }
  }
  if (runningCount() >= MAX_RUNNING) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    throw busyError();
  }
  store.start(batch);

  run(batch, devices).catch((err) => console.error('[batch]', err));
  return summary(batch);
}

/* ---------------- Run ---------------- */

async function run(batch, devices) {
  await copyRefs(batch);
  const queue = devices.map((d, k) => ({ ...d, k }));
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await runDevice(batch, job);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  batch.status = batch.cancelled ? 'cancelled' : 'done';
  batch.finishedAt = Date.now();
  await store.finish(batch);
}

/**
 * Before / after: the "before" images go into this batch's own folder (a hard link, so no extra room
 * on most disks), so the comparison stays complete when the earlier batch is deleted or expires.
 */
async function copyRefs(batch) {
  for (const [i, ref] of batch.refs) {
    for (const ext of ['png', 'jpg']) {
      const from = path.join(ref.dir, `${ref.i}.${ext}`);
      const to = path.join(batch.dir, `${i}.b.${ext}`);
      await fs.link(from, to).catch(() => fs.copyFile(from, to)).catch(() => {});
    }
  }
}

async function runDevice(batch, job) {
  const info = batch.devices[job.k];
  const items = batch.items.filter((it) => it.k === job.k);
  let opened = null;
  const close = async () => {
    if (opened) await opened.context.close().catch(() => {});
    opened = null;
  };
  // A device page with the right staging password for this URL (reopened when the origin needs another).
  const ensure = async (url) => {
    const creds = credentialsFor(batch.auth, url);
    if (!opened || (creds?.origin || null) !== opened.authOrigin) {
      await close();
      opened = await openDevicePage({
        device: job.device,
        engine: job.engine,
        landscape: job.landscape,
        desktopSite: job.desktopSite,
        httpCredentials: creds,
        storageState: batch.storageState,
        conditions: batch.conditions,
      });
      opened.authOrigin = creds?.origin || null;
      opened.counts = { errors: 0, failed: 0 };
      const { page, counts } = opened;
      page.on('pageerror', () => counts.errors++);
      page.on('console', (m) => m.type() === 'error' && counts.errors++);
      page.on('requestfailed', (r) => !/ERR_ABORTED|NS_BINDING_ABORTED/.test(r.failure()?.errorText || '') && counts.failed++);
      page.on('response', (r) => r.status() >= 400 && counts.failed++);
      page.on('dialog', (d) => d.accept().catch(() => {}));
      info.engineVersion = opened.engineVersion;
    }
  };
  const firstLine = (err) => String(err?.message || err).split('\n')[0].slice(0, 300);

  for (const item of items) {
    if (batch.cancelled) {
      item.status = 'cancelled';
      if (item.cmp === 'pending') item.cmp = 'cancelled';
      continue;
    }
    item.status = 'running';
    const started = Date.now();
    try {
      await ensure(item.url);
      Object.assign(item, await capture(batch, opened, item.url, String(item.i)));
      item.status = 'ok';
    } catch (err) {
      item.status = 'error';
      item.error = firstLine(err);
      // The page may be unusable now (crash, closed target): start the next URL on a fresh one.
      await close();
    }
    item.ms = Date.now() - started;
    if (batch.compare?.mode === 'batch' && item.cmp === 'pending') {
      if (item.status === 'ok') await diffItem(batch, item, path.join(batch.dir, `${item.i}.b.png`));
      else item.cmp = 'none';
    }
  }

  // A vs B: all B pages after all A pages, so a staging password is not swapped in and out per URL.
  if (batch.compare?.mode === 'origin') {
    for (const item of items) {
      if (item.cmp !== 'pending') continue;
      if (batch.cancelled) {
        item.cmp = 'cancelled';
        continue;
      }
      item.cmp = 'running';
      try {
        await ensure(item.refUrl);
        item.ref = await capture(batch, opened, item.refUrl, `${item.i}.b`);
      } catch (err) {
        item.cmp = 'error';
        item.cmpError = firstLine(err);
        await close();
        continue;
      }
      if (item.status === 'ok') await diffItem(batch, item, path.join(batch.dir, `${item.i}.b.png`));
      else item.cmp = 'none';
    }
  }
  await close();
}

/** Load one URL and save `<base>.png` (+ `<base>.jpg` thumbnail). Returns what the gallery shows. */
async function capture(batch, opened, url, base) {
  const { page, counts } = opened;
  counts.errors = 0;
  counts.failed = 0;
  let response = null;
  let warning;
  try {
    response = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
  } catch (err) {
    // A page that never fires "load" (a stuck tracker, a long poll) is still worth a picture.
    if (!/timeout/i.test(String(err?.message))) throw err;
    warning = 'load_timeout';
  }
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  if (batch.autoScroll) await autoScroll(page);
  if (batch.waitMs) await page.waitForTimeout(batch.waitMs);
  // Comparisons: a running carousel or a blinking caret would show up as a change on every page.
  const still = batch.compare ? { animations: 'disabled', caret: 'hide' } : {};

  const png = await page.screenshot({ type: 'png', fullPage: batch.fullPage, timeout: 60_000, ...still });
  await fs.writeFile(path.join(batch.dir, `${base}.png`), png);
  // Above-the-fold thumbnail for the gallery: small, so 600 of them still load fast.
  const thumb = await page.screenshot({ type: 'jpeg', quality: 60, scale: 'css', timeout: 20_000, ...still }).catch(() => null);
  if (thumb) await fs.writeFile(path.join(batch.dir, `${base}.jpg`), thumb);

  return {
    http: response?.status() ?? null,
    title: (await page.title().catch(() => '')).slice(0, 200),
    finalUrl: page.url(),
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    bytes: png.length,
    errors: counts.errors,
    failed: counts.failed,
    ...(warning && { warning }),
  };
}

/* ---------------- Visual comparison ---------------- */

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

async function parseCompare(input, urls) {
  if (!input || typeof input !== 'object' || !input.mode || input.mode === 'off') return null;
  if (input.mode === 'origin') {
    let origin;
    try {
      origin = new URL(normalizeUrl(String(input.origin || '').trim())).origin;
    } catch {
      throw httpError(400, 'compare_bad_origin', {}, 'Enter the address of the site to compare with (B).');
    }
    if (urls.every((u) => new URL(u).origin === origin)) throw httpError(400, 'compare_same_origin', { origin }, 'Site B is the same as the pages being captured.');
    return { mode: 'origin', origin };
  }
  if (input.mode === 'batch') {
    const baseline = await store.find(String(input.id || ''));
    if (!baseline || baseline.status === 'running') throw httpError(400, 'compare_no_baseline', {}, 'The earlier batch is no longer on the server.');
    return { mode: 'batch', baseline };
  }
  return null;
}

/** Pixel diff in a worker thread (decoding a long full-page PNG takes a moment). */
function runDiff(a, b, out, thumb) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./diff-worker.js', import.meta.url), { workerData: { a, b, out, thumb }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    // Under `node --watch` the worker also posts the files it loads ({ 'watch:import': … }): skip those.
    worker.on('message', (m) => (m?.error ? reject(new Error(m.error)) : m?.stats ? resolve(m.stats) : null));
    worker.once('error', reject);
    worker.once('exit', (code) => code && reject(new Error(`diff worker exited with ${code}`)));
  });
}

async function diffItem(batch, item, refPng) {
  item.cmp = 'running';
  try {
    const stats = await runDiff(path.join(batch.dir, `${item.i}.png`), refPng, path.join(batch.dir, `${item.i}.d.png`), path.join(batch.dir, `${item.i}.dt.png`));
    item.diff = {
      ratio: stats.ratio,
      changed: stats.changed,
      sameSize: stats.sameSize,
      sizeA: stats.sizeA,
      sizeB: stats.sizeB,
      truncated: stats.truncated,
      bands: stats.bands.map(({ y0, y1 }) => [y0, y1]),
    };
    item.cmp = 'ok';
  } catch (err) {
    item.cmp = 'error';
    item.cmpError = String(err?.message || err).slice(0, 300);
  }
}

/** Finished batches with screenshots, newest first: to open again, or as the "before" of a before / after check. */
export function listBatches({ running = false } = {}) {
  return store.lines().filter((b) => (b.status === 'running' ? running : b.ok > 0));
}

/** Scroll to the bottom in steps so lazy images and scroll animations load, then back to the top. */
function autoScroll(page) {
  return page
    .evaluate(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const root = document.scrollingElement || document.documentElement;
      const step = Math.max(200, Math.round(innerHeight * 0.8));
      for (let y = step, i = 0; i < 80; i++, y += step) {
        window.scrollTo(0, y);
        await sleep(120);
        if (y + innerHeight >= root.scrollHeight) break;
      }
      await sleep(400);
      window.scrollTo(0, 0);
      await sleep(250);
    })
    .catch(() => {});
}

/* ---------------- Read / cancel ---------------- */

export async function getBatch(id) {
  const b = await store.find(id);
  if (!b) throw httpError(404, 'batch_gone', {}, 'This batch is no longer on the server: it was deleted or is past its keeping time.');
  return b;
}

export function summary(b) {
  const final = (s) => s !== 'pending' && s !== 'running';
  const done = b.items.filter((it) => final(it.status) && (!it.cmp || final(it.cmp))).length;
  return {
    id: b.id,
    status: b.status,
    createdAt: b.createdAt,
    finishedAt: b.finishedAt,
    expiresAt: b.finishedAt ? b.finishedAt + keepMs() : null,
    fullPage: b.fullPage,
    autoScroll: b.autoScroll,
    waitMs: b.waitMs,
    conditions: b.conditions,
    compare: b.compare,
    urls: b.urls,
    devices: b.devices,
    total: b.items.length,
    done,
    ok: b.items.filter((it) => it.status === 'ok').length,
    failed: b.items.filter((it) => it.status === 'error').length,
    items: b.items,
  };
}

export async function cancelBatch(id) {
  const b = await getBatch(id);
  if (b.status === 'running') b.cancelled = true;
  return summary(b);
}

/** Delete a batch for good (a running one stops). */
export async function removeBatch(id) {
  const b = store.live.get(String(id));
  if (b) b.cancelled = true;
  await store.discard(id);
}

/** variant: '' = A, 'b' = the compared page (B or "before"), 'diff' = the difference image. */
export function shotPath(b, i, thumb, variant = '') {
  const item = b.items[Number(i)];
  const none = () => httpError(404, 'batch_no_shot', {}, 'No screenshot for this item.');
  if (!item) throw none();
  if (variant === 'diff') {
    if (item.cmp !== 'ok') throw none();
    return path.join(b.dir, `${item.i}.${thumb ? 'dt' : 'd'}.png`);
  }
  if (variant === 'b') {
    if (!item.ref) throw none();
    return path.join(b.dir, `${item.i}.b.${thumb ? 'jpg' : 'png'}`);
  }
  if (item.status !== 'ok') throw none();
  return path.join(b.dir, `${item.i}.${thumb ? 'jpg' : 'png'}`);
}

/* ---------------- File names, ZIP ---------------- */

const slug = (s, max = 60) =>
  String(s)
    .normalize('NFKD')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, max) || 'page';

function pageSlug(url) {
  try {
    const u = new URL(url);
    const p = (u.pathname + u.search).replace(/^\/|\/$/g, '');
    return slug(p ? p : 'home');
  } catch {
    return 'page';
  }
}

const deviceFolder = (d) =>
  `${String(d.k + 1).padStart(2, '0')}_${slug(d.name, 40)}_${d.engine}${d.engineVersion ? `-${d.engine === 'webkit' ? d.engineVersion : d.engineVersion.split('.')[0]}` : ''}${d.landscape ? '_landscape' : ''}${d.desktopSite ? '_desktop-site' : ''}`;

export function itemFileName(b, item) {
  const d = b.devices[item.k];
  return `${deviceFolder(d)}/${String(item.u + 1).padStart(3, '0')}_${pageSlug(item.url)}.png`;
}

export function zipName(b) {
  let host = 'batch';
  try {
    host = new URL(b.urls[0]).hostname.replace(/^www\./, '');
  } catch {
    /* ignore */
  }
  const d = new Date(b.createdAt);
  const pad = (n) => String(n).padStart(2, '0');
  return `${slug(host)}_screenshots_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/** ZIP folder of the compared images: B_<host> (other site) or before_<time> (earlier batch). */
function refFolder(b) {
  if (b.compare?.mode === 'origin') return `B_${slug(new URL(b.compare.origin).hostname.replace(/^www\./, ''))}`;
  const d = new Date(b.compare.baseline.createdAt);
  const pad = (n) => String(n).padStart(2, '0');
  return `before_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

const pct = (ratio) => (ratio < 0.0001 && ratio > 0 ? '<0.01' : (Math.round(ratio * 10000) / 100).toString());

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const csv = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

function indexHtml(b) {
  const head = b.devices
    .map((d) => `<th>${esc(d.name)}<small>${d.viewport.width}×${d.viewport.height} · ${esc(d.engine)} ${esc(d.engineVersion)}${d.landscape ? ' · landscape' : ''}${d.desktopSite ? ' · desktop site' : ''}</small></th>`)
    .join('');
  const rows = b.urls
    .map((url, u) => {
      const cells = b.devices
        .map((d) => {
          const it = b.items.find((x) => x.u === u && x.k === d.k);
          if (it?.status !== 'ok') return `<td class="err">${esc(it?.error || it?.status || '')}</td>`;
          const f = esc(itemFileName(b, it));
          const flags = [it.http && it.http >= 400 ? `HTTP ${it.http}` : '', it.errors ? `${it.errors} console errors` : '', it.failed ? `${it.failed} failed requests` : '']
            .filter(Boolean)
            .join(' · ');
          let cmp = '';
          if (b.compare) {
            const links = [it.ref ? `<a href="${esc(`${refFolder(b)}/${itemFileName(b, it)}`)}" target="_blank">${b.compare.mode === 'origin' ? 'B' : 'before'}</a>` : '', it.cmp === 'ok' ? `<a href="${esc(`diff/${itemFileName(b, it)}`)}" target="_blank">diff</a>` : ''].filter(Boolean).join(' · ');
            const label = it.cmp === 'ok' ? `Δ ${pct(it.diff.ratio)}%${it.diff.sameSize ? '' : ` · size ${it.diff.sizeA.join('×')} vs ${it.diff.sizeB.join('×')}`}` : it.cmp === 'missing' ? 'no earlier shot' : it.cmpError || '';
            cmp = `<small class="${it.cmp === 'ok' && it.diff.ratio >= 0.001 ? 'chg' : ''}">${esc(label)}${links ? ` · ${links}` : ''}</small>`;
          }
          return `<td><a href="${f}" target="_blank"><img src="${f}" loading="lazy" alt=""></a>${flags ? `<small class="warn">${esc(flags)}</small>` : ''}${cmp}</td>`;
        })
        .join('');
      return `<tr><th class="url"><a href="${esc(url)}">${esc(url)}</a></th>${cells}</tr>`;
    })
    .join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Screenshots · ${esc(zipName(b))}</title>
<style>
body{font:13px/1.45 system-ui,sans-serif;margin:20px;color:#0b1f44;background:#f4f8fc}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 14px;color:#4a5f85}
table{border-collapse:collapse;background:#fff}th,td{border:1px solid #d6e2f0;padding:8px;vertical-align:top;text-align:left}
thead th{position:sticky;top:0;background:#eef5fb;font-weight:700}th small,td small{display:block;font-weight:400;color:#4a5f85;margin-top:2px}
th.url{max-width:220px;word-break:break-all;font-weight:600}td img{display:block;width:220px;max-height:520px;object-fit:cover;object-position:top;border:1px solid #d6e2f0}
td.err{color:#c62840;max-width:220px}small.warn{color:#a86b00}small.chg{color:#c62840;font-weight:600}
</style></head><body>
<h1>WEBARQ QA · Batch screenshots</h1>
<p>${b.urls.length} URLs × ${b.devices.length} devices${b.compare ? ` · compared with ${esc(b.compare.mode === 'origin' ? b.compare.origin : `the batch of ${new Date(b.compare.baseline.createdAt).toLocaleString('en-GB')}`)}` : ''} · ${b.fullPage ? 'full page' : 'visible area'} · ${esc(b.conditions.locale)} · ${esc(b.conditions.timezone)} · ${b.conditions.colorScheme}${b.conditions.reducedMotion ? ' · reduced motion' : ''} · ${new Date(b.createdAt).toLocaleString('en-GB')}</p>
<table><thead><tr><th>URL</th>${head}</tr></thead><tbody>
${rows}
</tbody></table></body></html>`;
}

function summaryCsv(b) {
  const head = ['url', 'device', 'viewport', 'engine', 'engine_version', 'landscape', 'desktop_site', 'status', 'http', 'console_errors', 'failed_requests', 'width_px', 'height_px', 'file', 'error'];
  if (b.compare) head.push('compared_with', 'compare_status', 'compare_http', 'compare_width_px', 'compare_height_px', 'diff_percent', 'same_size', 'compare_error');
  const lines = [head.join(',')];
  for (const it of b.items) {
    const d = b.devices[it.k];
    const row = [it.url, d.name, `${d.viewport.width}x${d.viewport.height}`, d.engine, d.engineVersion, d.landscape, d.desktopSite, it.status, it.http ?? '', it.errors ?? '', it.failed ?? '', it.width ?? '', it.height ?? '', it.status === 'ok' ? itemFileName(b, it) : '', it.error || it.warning || ''];
    if (b.compare)
      row.push(it.refUrl || (b.compare.mode === 'batch' ? `batch ${new Date(b.compare.baseline.createdAt).toISOString()}` : ''), it.cmp || '', it.ref?.http ?? '', it.ref?.width ?? '', it.ref?.height ?? '', it.cmp === 'ok' ? pct(it.diff.ratio) : '', it.cmp === 'ok' ? it.diff.sameSize : '', it.cmpError || '');
    lines.push(row.map(csv).join(','));
  }
  return lines.join('\r\n');
}

export async function streamZip(b, res) {
  const folder = zipName(b);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${folder}.zip"`);
  async function* entries() {
    yield { name: `${folder}/index.html`, data: Buffer.from(indexHtml(b)) };
    yield { name: `${folder}/summary.csv`, data: Buffer.from(`﻿${summaryCsv(b)}`) };
    for (const it of b.items) {
      if (it.status !== 'ok') continue;
      const data = await fs.readFile(path.join(b.dir, `${it.i}.png`)).catch(() => null);
      if (data) yield { name: `${folder}/${itemFileName(b, it)}`, data };
    }
    if (!b.compare) return;
    for (const it of b.items) {
      if (it.ref) {
        const data = await fs.readFile(shotPath(b, it.i, false, 'b')).catch(() => null);
        if (data) yield { name: `${folder}/${refFolder(b)}/${itemFileName(b, it)}`, data };
      }
      if (it.cmp === 'ok') {
        const data = await fs.readFile(path.join(b.dir, `${it.i}.d.png`)).catch(() => null);
        if (data) yield { name: `${folder}/diff/${itemFileName(b, it)}`, data };
      }
    }
  }
  await writeZip(res, entries());
  res.end();
}

/* ---------------- sitemap.xml ---------------- */

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

/**
 * URLs from a sitemap (or a sitemap index, or the sitemaps listed in robots.txt when the site root is
 * given). Fetched with the staging password of that site, if one is saved.
 */
export async function readSitemap({ url, auth }) {
  let start;
  try {
    start = new URL(normalizeUrl(url));
  } catch (err) {
    throw httpError(400, err.code || 'bad_url', err.params || {}, err.message);
  }
  const fromRoot = !/\.xml(\.gz)?$/i.test(start.pathname);
  const authList = sanitizeAuthList(auth);
  const ctx = await request.newContext({
    ignoreHTTPSErrors: true,
    httpCredentials: credentialsFor(authList, start.href),
    timeout: 20_000,
  });
  try {
    const queue = fromRoot ? [`${start.origin}/sitemap.xml`, `${start.origin}/sitemap_index.xml`] : [start.href];
    if (fromRoot) {
      const robots = await ctx.get(`${start.origin}/robots.txt`).catch(() => null);
      if (robots?.ok()) {
        const listed = [...(await robots.text()).matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
        queue.unshift(...listed);
      }
    }
    const seen = new Set();
    const urls = new Set();
    let sitemaps = 0;
    let lastError = '';
    let needsLogin = false;
    while (queue.length && sitemaps < 30 && urls.size < 2000) {
      const sm = queue.shift();
      if (seen.has(sm)) continue;
      seen.add(sm);
      const res = await ctx.get(sm).catch((err) => ({ ok: () => false, status: () => 0, statusText: () => String(err.message).split('\n')[0] }));
      if (!res.ok()) {
        if (res.status() === 401) needsLogin = true;
        lastError = `${res.status() || ''} ${res.statusText()} (${sm})`.trim();
        continue;
      }
      let body = await res.body();
      if (body[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body);
      const xml = body.toString('utf8');
      if (!/<(urlset|sitemapindex)\b/i.test(xml)) {
        lastError = `Not a sitemap (${sm})`;
        continue;
      }
      sitemaps++;
      const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decode(m[1]));
      if (/<sitemapindex\b/i.test(xml)) queue.push(...locs);
      else for (const l of locs) urls.add(l);
      // A sitemap index was found: the fallbacks at the root are not needed.
      if (fromRoot && sitemaps === 1) for (const f of [`${start.origin}/sitemap.xml`, `${start.origin}/sitemap_index.xml`]) seen.add(f);
    }
    if (!sitemaps && needsLogin)
      throw httpError(401, 'sitemap_auth', { origin: start.origin }, `${start.origin} asks for a password. Save it under Logins first.`);
    if (!sitemaps) throw httpError(404, 'sitemap_not_found', { detail: lastError }, `No sitemap found${lastError ? `: ${lastError}` : ''}.`);
    return { urls: [...urls], sitemaps };
  } finally {
    await ctx.dispose().catch(() => {});
  }
}
