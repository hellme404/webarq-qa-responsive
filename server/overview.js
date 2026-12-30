/* The landing page: one summary of what every module has found (GET /api/overview).
 *
 * All parts come from the same facts, the health of single results, so they cannot disagree: the table has
 * the newest result per site and per kind of check, "needs attention" is what is wrong in that table, and
 * the module cards count its rows. A problem disappears as soon as a newer check of that site is fine. */

import { getSiteCheck, listSiteChecks, summary as siteSummary } from './sitecheck.js';
import { getPerfCheck, listPerfChecks } from './perf.js';
import { getLoadTest, listLoadTests } from './loadtest.js';
import { getBatch, listBatches } from './batch.js';
import { getAppTest, listAppTests } from './apptest.js';
import { getRun, listRuns } from './mobile.js';
import { getRun as getWebRun, listRuns as listWebRuns } from './webtest.js';
import * as apiStore from './api-store.js';
import { a11yScore, scoreLevel, securityScore, seoScore } from '../public/site-score.js';

const RECENT = 5;
const LOOK_BACK = 5; // how many audits of one site are read to fill its row (one may check only the links)
const RANK = { fail: 3, warn: 2, info: 1, ok: 0 };
const LEVEL = { good: 'ok', fair: 'warn', poor: 'fail' };
const AREAS = { sitecheck: ['security', 'links', 'seo', 'a11y'], perf: ['lighthouse'], loadtest: ['load'] };
const worst = (levels) => levels.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'ok');

/** "example.com" or "example.com:8080", without www. Null when it is not an address. */
export function siteOf(url) {
  try {
    return new URL(url).host.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/* ---------------- The health of one result ---------------- */

/** @param {object} s  summary of a site audit */
export function auditHealth(s) {
  const cells = {};
  const put = (area, scored) => scored && (cells[area] = { level: LEVEL[scoreLevel(scored.score)], score: scored.score });
  // Without one page that opened there is nothing to judge, only that the site did not answer.
  if (!s.pages.some((p) => p.status === 'done')) return { cells, unreachable: s.pages.some((p) => p.status === 'error') };
  if (s.checks.security) put('security', securityScore(s.security.checks));
  if (s.checks.links) cells.links = { level: s.links.counts.fail ? 'fail' : 'ok', n: s.links.counts.fail };
  if (s.checks.seo) put('seo', seoScore(s.seo));
  if (s.checks.a11y) put('a11y', a11yScore(s.a11y));
  return { cells, unreachable: false };
}

/** @param {object[]} items  measured pages of a Lighthouse measurement */
export function perfHealth(items) {
  const done = items.filter((it) => typeof it.result?.scores?.performance === 'number');
  if (!done.length) return { cells: {}, unreachable: items.some((it) => it.status === 'error') };
  const score = Math.min(...done.map((it) => it.result.scores.performance)); // the slowest page counts
  const over = done.filter((it) => it.over?.length).length;
  const drop = done.filter((it) => it.regress?.length).length;
  return { cells: { lighthouse: { level: scoreLevel(score) === 'poor' ? 'fail' : over || drop ? 'warn' : 'ok', score, over, drop, total: done.length } }, unreachable: false };
}

/** @param {object} e  history line of a load test */
export function loadHealth(e) {
  if (e.status === 'cancelled') return { cells: {}, unreachable: false };
  const cut = e.status !== 'done'; // stopped by a guard, or an error
  const level = e.verdict === 'pass' ? 'ok' : e.verdict === 'fail' || cut ? 'fail' : 'info'; // info: no pass criteria
  return { cells: { load: { level, p95: e.p95, failed: e.failed?.length ? e.failed : cut ? ['stopped'] : [] } }, unreachable: false };
}

const flat = (level) => ({ cells: {}, unreachable: false, level });
const KINDS = {
  sitecheck: { list: listSiteChecks, url: (e) => e.start, health: async (e) => auditHealth(siteSummary(await getSiteCheck(e.id))) },
  perf: { list: listPerfChecks, url: (e) => e.start, health: async (e) => perfHealth((await getPerfCheck(e.id)).items) },
  loadtest: { list: listLoadTests, url: (e) => e.origin, health: loadHealth },
  batch: { list: () => listBatches({ running: true }), url: (e) => e.start, health: (e) => flat(e.ok === e.urls * e.devices ? 'ok' : 'warn') },
  apptest: { list: listAppTests, health: (e) => flat({ ok: 'ok', warn: 'warn' }[e.verdict] || 'fail') },
  run: { list: listRuns, health: (e) => flat(e.pass ? 'ok' : 'fail') },
  webtest: { list: listWebRuns, health: (e) => flat(e.pass ? 'ok' : 'fail') },
};

/** Finished results do not change: what was read once is kept. "kind/id" → health. */
const known = new Map();
async function healthOf(e) {
  const key = `${e.kind}/${e.id}`;
  if (!known.has(key)) {
    try {
      known.set(key, await KINDS[e.kind].health(e));
    } catch {
      return { cells: {}, unreachable: false }; // deleted in the meantime
    }
  }
  return known.get(key);
}

/* ---------------- Putting it together ---------------- */

const nameOf = (e) => e.site || e.name || e.label || '';

/** What is wrong with one result, as codes the page puts into words. */
function reasons(cells) {
  const why = [];
  for (const [area, c] of Object.entries(cells)) {
    if (area === 'lighthouse') {
      if (c.level === 'fail') why.push({ code: 'slow', score: c.score });
      else if (c.over) why.push({ code: 'over', n: c.over, total: c.total });
      if (c.drop) why.push({ code: 'drop', n: c.drop });
    } else if (c.level !== 'fail') continue;
    else if (area === 'load') why.push(...c.failed.map((id) => ({ code: `load.${id}`, p95: c.p95 })));
    else why.push({ code: area, score: c.score, n: c.n });
  }
  return why;
}

/**
 * @param {object[]} entries  history lines of all modules with their kind and site, newest first
 * @param {(e: object) => Promise<object>} health  of a finished one
 */
export async function buildOverview(entries, health) {
  const finished = entries.filter((e) => e.status !== 'running');
  const rows = new Map();
  const attention = [];

  for (const e of finished) {
    if (!e.site || !AREAS[e.kind]) continue;
    let row = rows.get(e.site);
    if (!row) rows.set(e.site, (row = { site: e.site, url: e.url, at: e.createdAt, cells: {}, read: {}, down: {} }));
    const missing = AREAS[e.kind].filter((a) => !row.cells[a]);
    if (!missing.length || (row.read[e.kind] || 0) >= LOOK_BACK) continue;
    row.read[e.kind] = (row.read[e.kind] || 0) + 1;
    const h = await health(e);
    // Only the newest one tells whether the site answers now.
    if (h.unreachable && row.read[e.kind] === 1) attention.push({ kind: e.kind, id: e.id, name: e.site, at: e.createdAt, level: 'fail', why: [{ code: 'unreachable' }] });
    for (const a of missing) if (h.cells[a]) row.cells[a] = { ...h.cells[a], kind: e.kind, id: e.id, at: e.createdAt, pages: e.pages ?? null };
  }

  const sites = [...rows.values()]
    .map(({ site, url, at, cells }) => ({ site, url, at, cells, level: worst(Object.values(cells).map((c) => c.level)) }))
    .filter((s) => Object.keys(s.cells).length);
  for (const s of sites) {
    const results = new Map(); // one line per result, with everything wrong in it
    for (const [area, c] of Object.entries(s.cells)) {
      const r = results.get(c.id) || { kind: c.kind, id: c.id, name: s.site, at: c.at, cells: {} };
      r.cells[area] = c;
      results.set(c.id, r);
    }
    for (const { cells, ...r } of results.values()) {
      const why = reasons(cells);
      if (why.length) attention.push({ ...r, level: worst(Object.values(cells).map((c) => c.level)), why });
    }
  }

  // Apps and recorded tests: the newest run of each.
  const seen = new Set();
  const apps = { n: 0, bad: 0 };
  const flows = { n: 0, bad: 0 };
  for (const e of finished) {
    if (!['apptest', 'run', 'webtest'].includes(e.kind) || e.status === 'cancelled') continue;
    const key = e.kind === 'apptest' ? `app ${e.pkg}` : `${e.kind} ${e.testId}`;
    const of = e.kind === 'webtest' ? flows : apps;
    if (seen.has(key)) continue;
    seen.add(key);
    const { level } = await health(e);
    of.n++;
    if (level === 'ok' || !level) continue;
    of.bad++;
    attention.push({ kind: e.kind, id: e.id, name: nameOf(e), at: e.createdAt, level, why: [{ code: e.kind, passed: e.passed, total: { apptest: e.phones, webtest: e.devices }[e.kind] ?? e.steps }] });
  }
  const order = (a, b) => RANK[b.level] - RANK[a.level] || b.at - a.at;

  const recent = [];
  for (const e of finished.slice(0, RECENT)) {
    const h = e.status === 'cancelled' ? null : await health(e);
    const levels = h && Object.values(h.cells).map((c) => c.level);
    recent.push({ kind: e.kind, id: e.id, name: nameOf(e), at: e.createdAt, level: !h ? 'cancelled' : h.unreachable ? 'fail' : h.level || (levels.length ? worst(levels) : 'info') });
  }

  const count = (areas) => {
    const of = sites.filter((s) => areas.some((a) => s.cells[a]));
    return { n: of.length, bad: of.filter((s) => areas.some((a) => s.cells[a]?.level === 'fail')).length };
  };
  return {
    attention: attention.sort(order),
    sites: sites.sort(order),
    recent,
    modules: { sitecheck: count(AREAS.sitecheck), perf: count([...AREAS.perf, ...AREAS.loadtest]), webtest: flows, mobile: apps },
  };
}

/* ---------------- From the stores ---------------- */

const over = (s) => s !== 'pending' && s !== 'running';
const share = (list, done) => ({ done: list.filter(done).length, total: list.length });
/** How far a running job is, or null when that is not known. */
const PROGRESS = {
  // A crawl finds its pages on the way: the total grows.
  sitecheck: async (e) => share((await getSiteCheck(e.id)).pages, (p) => over(p.status)),
  perf: async (e) => share((await getPerfCheck(e.id)).items, (it) => over(it.status)),
  batch: async (e) => share((await getBatch(e.id)).items, (it) => over(it.status)),
  apptest: async (e) => share((await getAppTest(e.id)).phones, (p) => p.state === 'done'),
  run: async (e) => ({ done: (await getRun(e.id)).results.length, total: e.steps }),
  webtest: async (e) => {
    const j = await getWebRun(e.id);
    return { done: j.devices.reduce((n, d) => n + (['pending', 'running', 'waiting'].includes(d.status) ? d.results.length : j.steps.length), 0), total: j.steps.length * j.devices.length };
  },
  loadtest: async (e) => {
    const j = await getLoadTest(e.id);
    return e.durationSec && j.startedAt ? { done: Math.min(e.durationSec, Math.round((Date.now() - j.startedAt) / 1000)), total: e.durationSec, unit: 's' } : null;
  },
};

const requestsIn = (items) => items.reduce((n, x) => n + (x.items ? requestsIn(x.items) : 1), 0);
async function apiCounts() {
  const { collections, environments } = await apiStore.workspace();
  const all = await Promise.all(collections.map((c) => apiStore.getCollection(c.id).catch(() => ({ items: [] }))));
  return { collections: collections.length, requests: all.reduce((n, c) => n + requestsIn(c.items), 0), environments: environments.length };
}

async function read() {
  const entries = Object.entries(KINDS)
    .flatMap(([kind, k]) => k.list().map((e) => ({ ...e, kind, url: k.url?.(e) || null, site: k.url ? siteOf(k.url(e)) : null })))
    .sort((a, b) => b.createdAt - a.createdAt);
  const keep = new Set(entries.map((e) => `${e.kind}/${e.id}`));
  for (const key of known.keys()) if (!keep.has(key)) known.delete(key);

  const [view, running, api] = await Promise.all([
    buildOverview(entries, healthOf),
    Promise.all(entries.filter((e) => e.status === 'running').map(async (e) => ({ kind: e.kind, id: e.id, name: nameOf(e), at: e.createdAt, progress: await PROGRESS[e.kind](e).catch(() => null) }))),
    apiCounts(),
  ]);
  return { ...view, running, modules: { ...view.modules, api } };
}

let reading = null; // several pages that ask at the same time share one answer
export const overview = () => (reading ??= read().finally(() => (reading = null)));
