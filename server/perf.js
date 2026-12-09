/* Performa module: Lighthouse for a list of pages (typed, or read from a sitemap) as a phone and / or
 * a desktop, held against the limits the team sets (budget) and, optionally, against an earlier run
 * of the same pages (before / after a deploy).
 *
 * Runs go through the Lighthouse queue of the audit panel (server/lighthouse.js), one at a time, as
 * background runs: a tester's own run from the audit panel goes first. Each page can be measured 3×
 * and the median run kept, since the performance score moves by a few points between runs. Results
 * are kept for an hour, the HTML reports on disk. */

import fs from 'node:fs/promises';
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveDevice } from './devices.js';
import { credentialsFor, sanitizeAuthList, sanitizeStorageState, normalizeUrl, CodedError } from './session.js';
import { requestLighthouse } from './lighthouse.js';
import { writeZip } from './zip.js';

const ROOT = process.env.PERF_DIR || path.join(os.tmpdir(), 'wqa-perf');
const KEEP_MS = Number(process.env.BATCH_KEEP_MIN || 60) * 60_000;
export const MAX_RUNS = Math.max(1, Math.min(1000, Number(process.env.PERF_MAX_RUNS || 100)));
const MAX_RUNNING = 2;
const MAX_KEPT = 20;
export const PROFILES = ['mobile', 'desktop'];
// Close to what PageSpeed Insights emulates (a 412 px wide phone, a 1350 px wide desktop).
const DEFAULT_DEVICE = { mobile: 'pixel-8', desktop: 'desktop-1366' };
export const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
export const METRICS = { lcp: 'largest-contentful-paint', cls: 'cumulative-layout-shift', tbt: 'total-blocking-time', fcp: 'first-contentful-paint', si: 'speed-index' };
// Scores: at least this. LCP, CLS, TBT: at most this (Google's "good" thresholds; TBT stands in for
// INP, which a lab run cannot measure).
export const DEFAULT_BUDGET = { performance: 50, accessibility: 90, 'best-practices': 90, seo: 90, lcp: 2500, cls: 0.1, tbt: 200 };
const BUDGET_MAX = { performance: 100, accessibility: 100, 'best-practices': 100, seo: 100, lcp: 60_000, cls: 10, tbt: 60_000 };
export const DROP = 10; // a score that falls this many points since the earlier run is flagged

/** @type {Map<string, object>} */
const jobs = new Map();

// Reports of an earlier run of the server are of no use any more. Cleared on the first measurement,
// not on import, so that importing this file (the unit tests) leaves a running server's reports alone.
let cleared = false;
setInterval(() => {
  const now = Date.now();
  for (const j of jobs.values()) if (j.finishedAt && now - j.finishedAt > KEEP_MS) removePerfCheck(j.id);
}, 5 * 60_000).unref();

const httpError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });
const firstLine = (err) => String(err?.message || err).split('\n')[0].slice(0, 300);
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/* ---------------- Budget, median, comparison (pure) ---------------- */

/** The limits a run is held against. A limit left empty (null, '') is not checked. */
export function sanitizeBudget(b) {
  if (!b || typeof b !== 'object') return { ...DEFAULT_BUDGET };
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_BUDGET)) {
    const v = b[k] === undefined ? def : b[k];
    const n = Number(v);
    out[k] = v === null || v === '' || v === false || !Number.isFinite(n) ? null : Math.min(BUDGET_MAX[k], Math.max(0, k === 'cls' ? Math.round(n * 1000) / 1000 : Math.round(n)));
  }
  return out;
}

/** LCP, CLS, TBT, FCP, Speed Index as numbers (ms, CLS unitless), from a Lighthouse summary. */
export function metricValues(result) {
  const out = {};
  for (const [k, id] of Object.entries(METRICS)) {
    const m = result?.metrics?.find((x) => x.id === id);
    out[k] = typeof m?.numeric === 'number' ? m.numeric : null;
  }
  return out;
}

/** What a run does not meet: scores below their limit, metrics above theirs. */
export function overBudget(result, budget) {
  const over = [];
  for (const c of CATEGORIES) {
    const v = result?.scores?.[c];
    if (budget[c] !== null && typeof v === 'number' && v < budget[c]) over.push({ id: c, value: v, limit: budget[c] });
  }
  const m = metricValues(result);
  for (const k of ['lcp', 'cls', 'tbt']) {
    if (budget[k] !== null && typeof m[k] === 'number' && m[k] > budget[k]) over.push({ id: k, value: m[k], limit: budget[k] });
  }
  return over;
}

/** The run with the median performance score (of 2, the lower one). */
export function medianRun(results) {
  const sorted = [...results].sort((a, b) => (a.scores?.performance ?? -1) - (b.scores?.performance ?? -1));
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Scores that fell by DROP points or more since the earlier run. */
export function regressions(now, before) {
  if (!now || !before) return [];
  return CATEGORIES.filter((c) => typeof now.scores?.[c] === 'number' && typeof before.scores?.[c] === 'number' && before.scores[c] - now.scores[c] >= DROP).map((c) => ({
    id: c,
    before: before.scores[c],
    after: now.scores[c],
  }));
}

/* ---------------- Create ---------------- */

export function createPerfCheck(body = {}) {
  if (!cleared) {
    rmSync(ROOT, { recursive: true, force: true });
    cleared = true;
  }
  const running = [...jobs.values()].filter((j) => j.status === 'running').length;
  if (running >= MAX_RUNNING) throw httpError(429, 'perf_busy', { max: MAX_RUNNING }, `${MAX_RUNNING} measurements are already running. Wait for one to finish.`);

  const profiles = PROFILES.filter((p) => Array.isArray(body.profiles) && body.profiles.includes(p));
  if (!profiles.length) throw httpError(400, 'perf_no_profile', {}, 'Pick mobile, desktop or both.');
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
  if (!urls.length) throw httpError(400, 'perf_no_urls', {}, 'Enter at least one valid URL.');
  const repeat = Number(body.repeat) === 3 ? 3 : 1;
  const runs = urls.length * profiles.length * repeat;
  if (runs > MAX_RUNS) throw httpError(400, 'perf_too_many_runs', { max: MAX_RUNS, n: runs }, `${runs} Lighthouse runs; at most ${MAX_RUNS} per measurement.`);

  let ref = null;
  if (body.compareWith) {
    const r = jobs.get(String(body.compareWith));
    if (!r) throw httpError(404, 'perf_compare_gone', {}, 'The earlier measurement no longer exists (results are kept for an hour).');
    // A copy: the earlier run may expire while this one runs.
    ref = { id: r.id, createdAt: r.createdAt, results: new Map(r.items.filter((it) => it.result).map((it) => [`${it.profile} ${it.url}`, { scores: it.result.scores, metrics: metricValues(it.result) }])) };
  }

  const devices = {};
  for (const p of profiles) {
    const d = resolveDevice(body.devices?.[p]) || resolveDevice(DEFAULT_DEVICE[p]);
    devices[p] = d;
  }
  const id = crypto.randomUUID();
  const job = {
    id,
    status: 'running',
    createdAt: Date.now(),
    finishedAt: null,
    dir: path.join(ROOT, id),
    urls,
    profiles,
    devices,
    repeat,
    budget: sanitizeBudget(body.budget),
    ref,
    auth: sanitizeAuthList(body.auth),
    cookies: sanitizeStorageState(body.storageState)?.cookies || [],
    locale: body.locale === 'id' ? 'id' : 'en',
    // Page by page, both profiles of a page together: the first pages are complete early.
    items: urls.flatMap((url, u) => profiles.map((profile) => ({ u, url, profile, status: 'pending' }))).map((it, i) => ({ i, ...it })),
    cancelled: false,
    handle: null,
  };
  jobs.set(id, job);
  const done = [...jobs.values()].filter((j) => j.status !== 'running').sort((a, b) => a.createdAt - b.createdAt);
  while (jobs.size > MAX_KEPT && done.length) removePerfCheck(done.shift().id);

  run(job).catch((err) => console.error('[perf]', err));
  return summary(job);
}

/* ---------------- Run ---------------- */

async function run(job) {
  await fs.mkdir(job.dir, { recursive: true });
  for (const item of job.items) {
    if (job.cancelled) break;
    item.status = 'running';
    const results = [];
    let lastError = '';
    for (let r = 0; r < job.repeat && !job.cancelled; r++) {
      item.run = r + 1;
      try {
        const res = await measure(job, item);
        if (res.runtimeError && CATEGORIES.every((c) => res.scores[c] === null)) lastError = res.runtimeError;
        else results.push(res);
      } catch (err) {
        lastError = firstLine(err);
      }
      // A page that does not load (404, timeout) will not load the next time either.
      if (lastError) break;
    }
    delete item.queue;
    if (!results.length) {
      item.status = job.cancelled ? 'cancelled' : 'error';
      if (!job.cancelled) item.error = lastError;
      continue;
    }
    const best = medianRun(results);
    await fs.writeFile(path.join(job.dir, `${item.i}.html`), best.html || '').catch(() => {});
    for (const r of results) delete r.html;
    item.result = best;
    item.runScores = job.repeat > 1 ? results.map((r) => r.scores.performance) : undefined;
    item.over = overBudget(best, job.budget);
    item.before = job.ref?.results.get(`${item.profile} ${item.url}`) || null;
    item.regress = regressions(best, item.before);
    item.status = 'done';
  }
  for (const it of job.items) if (it.status === 'pending' || it.status === 'running') it.status = 'cancelled';
  job.status = job.cancelled ? 'cancelled' : 'done';
  job.finishedAt = Date.now();
}

/** One Lighthouse run, in the shared queue behind the testers' own runs. */
function measure(job, item) {
  const d = job.devices[item.profile];
  return new Promise((resolve, reject) => {
    job.handle = requestLighthouse({
      url: item.url,
      viewport: { ...d.viewport },
      deviceScaleFactor: d.deviceScaleFactor,
      userAgent: d.userAgent,
      mobile: item.profile === 'mobile',
      locale: job.locale,
      auth: credentialsFor(job.auth, item.url),
      cookies: job.cookies,
      background: true,
      keepReport: false,
      onUpdate: (m) => {
        if (m.status === 'queued') item.queue = m.position;
        else if (m.status === 'running') {
          delete item.queue;
          item.startedAt = Date.now();
        } else if (m.status === 'done') resolve(m.result);
        else if (m.status === 'cancelled') reject(new Error('cancelled'));
        else if (m.status === 'error') reject(new Error(m.error));
      },
    });
  });
}

/* ---------------- Read / cancel ---------------- */

export function getPerfCheck(id) {
  const j = jobs.get(String(id));
  if (!j) throw httpError(404, 'perf_gone', {}, 'This measurement no longer exists (results are kept for an hour).');
  return j;
}

export function cancelPerfCheck(id) {
  const j = getPerfCheck(id);
  if (j.status === 'running') {
    j.cancelled = true;
    j.handle?.cancel();
  }
  return summary(j);
}

export function removePerfCheck(id) {
  const j = jobs.get(String(id));
  if (!j) return;
  j.cancelled = true;
  j.handle?.cancel();
  jobs.delete(j.id);
  fs.rm(j.dir, { recursive: true, force: true }).catch(() => {});
}

/** Measurements still on the server, newest first. */
export function listPerfChecks() {
  return [...jobs.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((j) => ({
      id: j.id,
      status: j.status,
      createdAt: j.createdAt,
      start: j.urls[0],
      pages: j.urls.length,
      profiles: j.profiles,
      over: j.items.filter((it) => it.over?.length).length,
      regress: j.items.filter((it) => it.regress?.length).length,
    }));
}

function averages(j) {
  const out = {};
  for (const p of j.profiles) {
    const done = j.items.filter((it) => it.profile === p && it.result);
    out[p] = Object.fromEntries(
      CATEGORIES.map((c) => {
        const vals = done.map((it) => it.result.scores[c]).filter((v) => typeof v === 'number');
        return [c, vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null];
      }),
    );
  }
  return out;
}

export function summary(j) {
  const finished = (it) => it.status !== 'pending' && it.status !== 'running';
  const running = j.items.find((it) => it.status === 'running');
  return {
    id: j.id,
    status: j.status,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    expiresAt: j.finishedAt ? j.finishedAt + KEEP_MS : null,
    start: j.urls[0],
    pages: j.urls.length,
    profiles: j.profiles,
    devices: Object.fromEntries(Object.entries(j.devices).map(([p, d]) => [p, { id: d.id, name: d.name, viewport: d.viewport }])),
    repeat: j.repeat,
    budget: j.budget,
    compare: j.ref && { id: j.ref.id, createdAt: j.ref.createdAt },
    done: j.items.filter(finished).length,
    total: j.items.length,
    current: running && { i: running.i, run: running.run, queue: running.queue, startedAt: running.startedAt },
    averages: averages(j),
    items: j.items.map((it) => ({
      ...pick(it, ['i', 'u', 'url', 'profile', 'status', 'error', 'runScores', 'over', 'regress', 'before']),
      ...(it.result && {
        finalUrl: it.result.url,
        scores: it.result.scores,
        metrics: metricValues(it.result),
        display: Object.fromEntries(Object.entries(METRICS).map(([k, id]) => [k, it.result.metrics.find((m) => m.id === id)?.value || ''])),
        runtimeError: it.result.runtimeError || undefined,
        durationMs: it.result.durationMs,
      }),
    })),
  };
}

/** Everything about one measured page: the full summary (what to fix first, issues per category). */
export function itemDetail(j, i) {
  const it = j.items[Number(i)];
  if (!it) throw httpError(404, 'perf_no_item', {}, 'No such page in this measurement.');
  return { ...summary(j).items[it.i], device: summary(j).devices[it.profile], result: it.result || null };
}

export function reportPath(j, i) {
  const it = j.items[Number(i)];
  if (!it?.result) throw httpError(404, 'perf_no_report', {}, 'No report for this page.');
  return path.join(j.dir, `${it.i}.html`);
}

/* ---------------- CSV, ZIP ---------------- */

const csv = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

export function fileStem(j, kind = 'lighthouse') {
  let host = 'site';
  try {
    host = new URL(j.urls[0]).hostname.replace(/^www\./, '');
  } catch {
    /* keep the default */
  }
  const d = new Date(j.createdAt);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${host.replace(/[^\w.-]+/g, '-')}_${kind}_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
}

const round = (v, digits = 0) => (typeof v === 'number' ? Number(v.toFixed(digits)) : '');

/** One row per page and profile: scores, metrics, what is over budget, the change since the earlier run. */
export function lighthouseCsv(j) {
  const head = [
    'url', 'profile', 'device', 'status', 'performance', 'accessibility', 'best_practices', 'seo', 'lcp_ms', 'cls', 'tbt_ms', 'fcp_ms', 'speed_index_ms',
    'over_budget', 'performance_before', 'performance_change', 'dropped', 'runs', 'final_url', 'error',
  ];
  const lines = [head.join(',')];
  for (const it of j.items) {
    const r = it.result;
    const m = r ? metricValues(r) : {};
    const before = it.before?.scores?.performance;
    lines.push(
      [
        it.url,
        it.profile,
        j.devices[it.profile].name,
        it.status,
        r?.scores.performance ?? '',
        r?.scores.accessibility ?? '',
        r?.scores['best-practices'] ?? '',
        r?.scores.seo ?? '',
        round(m.lcp),
        round(m.cls, 3),
        round(m.tbt),
        round(m.fcp),
        round(m.si),
        (it.over || []).map((o) => o.id).join(' '),
        before ?? '',
        typeof before === 'number' && typeof r?.scores.performance === 'number' ? r.scores.performance - before : '',
        (it.regress || []).map((x) => x.id).join(' '),
        (it.runScores || []).join(' '),
        r && r.url !== it.url ? r.url : '',
        it.error || r?.runtimeError || '',
      ]
        .map(csv)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

/** A file name per report: the page path and the profile. */
function reportName(j, it) {
  let p = 'home';
  try {
    p = new URL(it.url).pathname.replace(/^\/+|\/+$/g, '').replace(/[^\w.-]+/g, '-') || 'home';
  } catch {
    /* keep the default */
  }
  return `${String(it.u + 1).padStart(3, '0')}_${p.slice(0, 80)}_${it.profile}.html`;
}

export function reportFileName(j, i) {
  return reportName(j, j.items[Number(i)]);
}

export async function streamPerfZip(j, res) {
  const folder = fileStem(j);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${folder}.zip"`);
  async function* entries() {
    yield { name: `${folder}/lighthouse.csv`, data: Buffer.from(`﻿${lighthouseCsv(j)}`) };
    for (const it of j.items) {
      if (!it.result) continue;
      const data = await fs.readFile(path.join(j.dir, `${it.i}.html`)).catch(() => null);
      if (data) yield { name: `${folder}/reports/${reportName(j, it)}`, data };
    }
  }
  await writeZip(res, entries());
  res.end();
}
