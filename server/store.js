/* Saved results. Every finished Batch, Site Audit check, Lighthouse measurement and load test is
 * written to disk and kept for HISTORY_DAYS (30 by default), so results survive a restart of the
 * server and a before / after comparison can span days, not just the hour the server used to keep.
 *
 * One folder per result, DATA_DIR/<kind>/<id>/:
 *   - its own files (screenshots, Lighthouse reports), written while it runs;
 *   - job.json.gz: everything its result page, CSV and ZIP need. Never staging passwords, cookies or
 *     secret request headers: those are only needed while it runs;
 *   - meta.json: its line in the history list, written last. A folder without one is a run that never
 *     finished (the server stopped during it) and is removed when the server starts.
 *
 * Only the history lines are held in memory; a result is read from disk when it is opened, and the
 * last few opened stay cached. Old results go first: past HISTORY_DAYS, or the oldest ones while all
 * results together take more than HISTORY_MAX_GB. */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const DAY = 86_400_000;
const GB = 1024 ** 3;
const PROJECT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRUNE_EVERY = 10 * 60_000;

const positive = (v, fallback) => (Number(v) > 0 ? Number(v) : fallback);

/** Where results go and how long they stay, from the environment. */
export function historySettings(env = process.env) {
  return {
    root: path.resolve(env.DATA_DIR || path.join(PROJECT, 'data')),
    keepMs: positive(env.HISTORY_DAYS, 30) * DAY,
    maxBytes: positive(env.HISTORY_MAX_GB, 10) * GB,
  };
}

let settings = historySettings();
let pruneTimer = null;
/** @type {Map<string, ReturnType<typeof createStore>>} */
const stores = new Map();

/** How long a result stays, in ms (for "expires at" in the summaries). */
export const keepMs = () => settings.keepMs;

/** For the history lists: how long results stay, and how much room they take. */
export function historyInfo() {
  const usedBytes = [...stores.values()].reduce((n, s) => n + s.list().reduce((m, x) => m + (x.bytes || 0), 0), 0);
  return { days: Math.round((settings.keepMs / DAY) * 100) / 100, usedBytes, maxBytes: settings.maxBytes };
}

async function dirSize(dir) {
  let total = 0;
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else total += (await fs.stat(p).catch(() => null))?.size || 0;
  }
  return total;
}

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, file);
}

/**
 * The saved results of one kind.
 * @param {string} kind  folder name: batch, sitecheck, perf, loadtest
 * @param {object} o
 * @param {(job: object) => object} o.entry      its line in the history list (small: kept in memory)
 * @param {(job: object) => object} o.toDisk     plain data to save (no secrets, no live handles)
 * @param {(data: object, dir: string) => object} o.fromDisk  the saved data as a job again
 * @param {() => Iterable<string>} [o.inUse]     ids that must not be removed now (read by a running job)
 * @param {number} [o.cacheSize]
 */
export function createStore(kind, { entry, toDisk, fromDisk, inUse = () => [], cacheSize = 4 }) {
  /** @type {Map<string, {id: string, kind: string, createdAt: number, finishedAt: number, bytes: number, entry: object}>} */
  const index = new Map();
  const cache = new Map(); // id → job, most recently used last
  const reading = new Map(); // id → Promise<job>
  const live = new Map(); // id → job that runs now (or finished and is being saved)

  const remember = (id, job) => {
    cache.delete(id);
    cache.set(id, job);
    while (cache.size > cacheSize) cache.delete(cache.keys().next().value);
    return job;
  };

  const store = {
    kind,
    inUse,
    folder: () => path.join(settings.root, kind),
    dir: (id) => path.join(settings.root, kind, id),
    has: (id) => index.has(String(id)),
    /** Saved results, newest first: { id, createdAt, finishedAt, bytes, entry }. */
    list: () => [...index.values()].sort((a, b) => b.createdAt - a.createdAt),

    /* ---- Jobs of this server run: in memory while they run, saved when they finish ---- */

    live,
    /** A job that starts now. */
    start(job) {
      live.set(job.id, job);
      return job;
    },
    /** Jobs in memory (running, or finished and being saved). */
    running: () => [...live.values()],
    /** The job finished: save it, then serve it from disk. Kept in memory when it cannot be saved. */
    async finish(job) {
      if (job.removed) {
        live.delete(job.id);
        await fs.rm(store.dir(job.id), { recursive: true, force: true }).catch(() => {});
        return;
      }
      try {
        await store.save(job);
        live.delete(job.id);
      } catch (err) {
        console.error(`[store] could not save ${kind}/${job.id}:`, err.message);
      }
    },
    /** A running or saved job, or null. */
    find: (id) => live.get(String(id)) || store.get(id),
    /** History lines of running and saved jobs, newest first. */
    lines: () => [...[...live.values()].map(entry), ...[...index.values()].filter((m) => !live.has(m.id)).map((m) => m.entry)].sort((a, b) => b.createdAt - a.createdAt),
    /** Remove a job for good: a running one is marked (its run stops by itself), a saved one deleted. */
    async discard(id) {
      const job = live.get(String(id));
      if (job) {
        job.removed = true;
        live.delete(job.id);
        await fs.rm(store.dir(job.id), { recursive: true, force: true }).catch(() => {});
      }
      await store.remove(id);
    },

    /** Save a finished job. Returns the job as it reads back from disk, which is what is served from now on. */
    async save(job) {
      const dir = store.dir(job.id);
      await fs.mkdir(dir, { recursive: true });
      const json = JSON.stringify(toDisk(job));
      await writeAtomic(path.join(dir, 'job.json.gz'), await gzip(json));
      const meta = { id: job.id, kind, createdAt: job.createdAt, finishedAt: job.finishedAt || Date.now(), bytes: 0, entry: entry(job) };
      meta.bytes = (await dirSize(dir)) + 512;
      await writeAtomic(path.join(dir, 'meta.json'), JSON.stringify(meta));
      index.set(job.id, meta);
      return remember(job.id, fromDisk(JSON.parse(json), dir));
    },

    /** A saved job, or null. */
    async get(id) {
      id = String(id);
      if (!index.has(id)) return null;
      if (cache.has(id)) return remember(id, cache.get(id));
      if (!reading.has(id)) {
        const dir = store.dir(id);
        reading.set(
          id,
          fs
            .readFile(path.join(dir, 'job.json.gz'))
            .then((buf) => gunzip(buf))
            .then((buf) => (index.has(id) ? remember(id, fromDisk(JSON.parse(buf.toString('utf8')), dir)) : null))
            .catch((err) => {
              // Unreadable (disk trouble, a file edited by hand): leave it out of the history.
              console.error(`[store] ${kind}/${id}:`, err.message);
              index.delete(id);
              return null;
            })
            .finally(() => reading.delete(id)),
        );
      }
      return reading.get(id);
    },

    async remove(id) {
      id = String(id);
      if (!ID.test(id)) return;
      index.delete(id);
      cache.delete(id);
      await fs.rm(store.dir(id), { recursive: true, force: true }).catch(() => {});
    },

    /** Read the history lines from disk; drop the folders of runs that never finished. */
    async scan() {
      index.clear();
      cache.clear();
      const folder = store.folder();
      await fs.mkdir(folder, { recursive: true });
      for (const e of await fs.readdir(folder, { withFileTypes: true })) {
        if (!e.isDirectory() || !ID.test(e.name)) continue;
        const dir = path.join(folder, e.name);
        let meta = null;
        try {
          meta = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8'));
        } catch {
          /* no meta.json: removed below */
        }
        if (meta?.id === e.name && meta.kind === kind && meta.entry && Number.isFinite(meta.createdAt)) index.set(meta.id, meta);
        else await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
  stores.set(kind, store);
  return store;
}

/**
 * Remove what is past its time, then the oldest results while all of them take more room than allowed.
 * Never a result a running job still reads (a "before" batch, an earlier measurement).
 */
export async function prune(now = Date.now()) {
  const busy = new Set([...stores.values()].flatMap((s) => [...s.inUse()].map((id) => `${s.kind}/${id}`)));
  const all = [...stores.values()].flatMap((s) => s.list().map((m) => ({ s, m })));
  const keep = [];
  for (const x of all) {
    if (now - x.m.finishedAt > settings.keepMs && !busy.has(`${x.s.kind}/${x.m.id}`)) await x.s.remove(x.m.id);
    else keep.push(x);
  }
  let total = keep.reduce((n, x) => n + (x.m.bytes || 0), 0);
  for (const x of keep.sort((a, b) => a.m.finishedAt - b.m.finishedAt)) {
    if (total <= settings.maxBytes) break;
    if (busy.has(`${x.s.kind}/${x.m.id}`)) continue;
    await x.s.remove(x.m.id);
    total -= x.m.bytes || 0;
  }
}

/**
 * Read every store from disk and start removing old results. Called once by the server before it
 * listens; until then nothing is read or removed (importing a module, as the unit tests do, leaves a
 * running server's results alone).
 * @param {Partial<ReturnType<typeof historySettings>>} [options]  overrides (tests)
 */
export async function openStores(options = {}) {
  settings = { ...historySettings(), ...options };
  await fs.mkdir(settings.root, { recursive: true });
  for (const s of stores.values()) await s.scan();
  await prune();
  clearInterval(pruneTimer);
  pruneTimer = setInterval(() => prune().catch((err) => console.error('[store] prune:', err.message)), PRUNE_EVERY).unref();
  return settings;
}

