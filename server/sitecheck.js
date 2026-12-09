/* Security & Link module: the security headers and broken links of a list of pages, or of a whole
 * site by following its internal links (crawl), without opening live devices.
 *
 * Every page is rendered in a headless Chromium with the chosen device's identity (screen, user
 * agent) so links added by scripts are found too. Links are checked from the server through one
 * shared checker (every URL once per run, at most LINK_PER_HOST requests at a time per site); the
 * security headers come from an ordinary request per page (server/security.js). Results are kept
 * in memory for an hour, like batches. */

import crypto from 'node:crypto';
import { resolveDevice } from './devices.js';
import { openDevicePage, credentialsFor, sanitizeAuthList, sanitizeStorageState, normalizeUrl, CodedError } from './session.js';
import { createProbe } from './probe.js';
import { checkSecurity } from './security.js';
import { collectLinksInPage, createLinkChecker, checkCollectedLinks, isUnsafeLink, MAX_LINKS_PER_PAGE } from './links.js';

export const MAX_PAGES = Math.max(1, Math.min(2000, Number(process.env.SITECHECK_MAX_PAGES || 500)));
const KEEP_MS = Number(process.env.BATCH_KEEP_MIN || 60) * 60_000;
const PAGE_CONCURRENCY = Math.max(1, Number(process.env.SITECHECK_CONCURRENCY || 2)); // pages rendered at once
const SECURITY_CONCURRENCY = 2;
const MAX_RUNNING = 2;
const MAX_KEPT = 20;
const DEFAULT_DEVICE = 'desktop-1440';

/** @type {Map<string, object>} */
const jobs = new Map();

setInterval(() => {
  const now = Date.now();
  for (const j of jobs.values()) if (j.finishedAt && now - j.finishedAt > KEEP_MS) jobs.delete(j.id);
}, 5 * 60_000).unref();

const httpError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });
const firstLine = (err) => String(err?.message || err).split('\n')[0].slice(0, 300);
const isAbort = (err) => err?.name === 'AbortError' || /cancelled|aborted/i.test(String(err?.message));

/* ---------------- Crawl scope ---------------- */

/** Same site: same host, with or without "www.". */
export const siteKey = (url) => {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.hostname.replace(/^www\./, '')}${u.port ? `:${u.port}` : ''}`;
  } catch {
    return '';
  }
};

// Files, not pages: checked as links, never opened as pages.
const NOT_A_PAGE = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|zip|rar|7z|gz|tar|docx?|xlsx?|pptx?|odt|ods|csv|txt|xml|json|rss|atom|mp4|m4v|webm|mov|avi|mkv|mp3|wav|ogg|m4a|css|js|mjs|map|woff2?|ttf|otf|eot|apk|exe|dmg|msi)$/i;

/** The page URL a crawl would open for this link (no #hash), or null when it stays out. Pure. */
export function crawlTarget(href, startKey) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  if (siteKey(u.href) !== startKey) return null;
  // Log out ends the tester's login; a cart or delete link changes data (see isUnsafeLink).
  if (NOT_A_PAGE.test(u.pathname) || isUnsafeLink(u.href)) return null;
  return u.href;
}

/* ---------------- Create ---------------- */

export function createSiteCheck(body = {}) {
  const running = [...jobs.values()].filter((j) => j.status === 'running').length;
  if (running >= MAX_RUNNING) throw httpError(429, 'sitecheck_busy', { max: MAX_RUNNING }, `${MAX_RUNNING} checks are already running. Wait for one to finish.`);

  const checks = { security: body.checks?.security !== false, links: body.checks?.links !== false };
  if (!checks.security && !checks.links) throw httpError(400, 'sitecheck_no_checks', {}, 'Pick at least one check.');

  const crawl = body.mode === 'crawl';
  const urls = [];
  for (const raw of crawl ? [body.start] : Array.isArray(body.urls) ? body.urls : []) {
    const s = String(raw || '').trim();
    if (!s || s.startsWith('#')) continue;
    try {
      const url = normalizeUrl(s);
      if (!urls.includes(url)) urls.push(url);
    } catch (err) {
      if (crawl) throw httpError(400, err.code || 'bad_url', err.params || {}, err.message);
    }
  }
  if (!urls.length) throw httpError(400, 'sitecheck_no_urls', {}, 'Enter at least one valid URL.');
  if (urls.length > MAX_PAGES) throw httpError(400, 'sitecheck_too_many_urls', { max: MAX_PAGES }, `At most ${MAX_PAGES} pages per check.`);
  const maxPages = crawl ? Math.max(1, Math.min(MAX_PAGES, Math.round(Number(body.maxPages) || 100))) : urls.length;

  const device = resolveDevice(body.deviceId, body.custom) || resolveDevice(DEFAULT_DEVICE);
  const id = crypto.randomUUID();
  const job = {
    id,
    status: 'running',
    createdAt: Date.now(),
    finishedAt: null,
    mode: crawl ? 'crawl' : 'list',
    start: urls[0],
    startKey: siteKey(urls[0]),
    maxPages,
    device,
    checks,
    auth: sanitizeAuthList(body.auth),
    storageState: sanitizeStorageState(body.storageState),
    locale: typeof body.locale === 'string' ? body.locale.slice(0, 20) : undefined,
    pages: [],
    seen: new Set(),
    finals: new Map(), // final URL (after redirects) → page that has it
    skipped: 0, // pages found by the crawl past maxPages
    work: [],
    abort: new AbortController(),
    cancelled: false,
  };
  for (const url of urls) addPage(job, url, 0, null);
  jobs.set(id, job);
  // Old results go first when too many are kept.
  const done = [...jobs.values()].filter((j) => j.status !== 'running').sort((a, b) => a.createdAt - b.createdAt);
  while (jobs.size > MAX_KEPT && done.length) jobs.delete(done.shift().id);

  run(job).catch((err) => console.error('[sitecheck]', err));
  return summary(job);
}

function addPage(job, url, depth, from) {
  if (job.seen.has(url)) return;
  job.seen.add(url);
  if (job.pages.length >= job.maxPages) {
    job.skipped++;
    return;
  }
  job.pages.push({ u: job.pages.length, url, depth, from, status: 'pending' });
}

/* ---------------- Run ---------------- */

async function run(job) {
  job.userAgent = undefined; // known once the first page is open
  let next = 0;
  const worker = async () => {
    let opened = null;
    const close = async () => {
      if (opened) await opened.context.close().catch(() => {});
      opened = null;
    };
    // New pages are added while others are still loading: wait for those before giving up.
    for (;;) {
      if (job.cancelled) break;
      const page = job.pages[next];
      if (!page) {
        if (!job.pages.some((p) => p.status === 'running')) break;
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      next++;
      page.status = 'running';
      const creds = credentialsFor(job.auth, page.url);
      try {
        if (!opened || (creds?.origin || null) !== opened.authOrigin) {
          await close();
          opened = await openDevicePage({ device: job.device, engine: 'chromium', desktopSite: true, httpCredentials: creds, storageState: job.storageState });
          opened.authOrigin = creds?.origin || null;
          opened.page.on('dialog', (d) => d.dismiss().catch(() => {}));
          job.userAgent ||= opened.identity?.userAgent;
        }
        await visit(job, opened, page);
        page.status = 'done';
      } catch (err) {
        page.status = job.cancelled ? 'cancelled' : 'error';
        page.error = firstLine(err);
        await close(); // the page may be unusable now (crash, closed target)
      }
    }
    await close();
  };
  await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, worker));
  for (const p of job.pages) if (p.status === 'pending') p.status = 'cancelled';
  await Promise.allSettled(job.work);
  job.status = job.cancelled ? 'cancelled' : 'done';
  job.finishedAt = Date.now();
}

function requesters(job) {
  if (!job.probe) {
    const identity = { userAgent: job.userAgent, cookies: job.storageState?.cookies || [], authList: job.auth, locale: job.locale };
    job.probe = createProbe(identity);
    job.checker = createLinkChecker({ ...identity, signal: job.abort.signal });
    job.securitySlots = limiter(SECURITY_CONCURRENCY);
  }
  return job;
}

/** At most n tasks at once. */
function limiter(n) {
  let active = 0;
  const waiting = [];
  const next = () => {
    if (active >= n || !waiting.length) return;
    active++;
    const { task, resolve, reject } = waiting.shift();
    task()
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  return (task) =>
    new Promise((resolve, reject) => {
      waiting.push({ task, resolve, reject });
      next();
    });
}

/** Open one page, collect its links (and the next pages of a crawl), start its checks in the background. */
async function visit(job, opened, page) {
  const { page: tab } = opened;
  let response = null;
  try {
    response = await tab.goto(page.url, { waitUntil: 'load', timeout: 45_000 });
  } catch (err) {
    if (!/timeout/i.test(String(err?.message))) throw err;
    page.warning = 'load_timeout';
  }
  await tab.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
  page.http = response?.status() ?? null;
  page.finalUrl = tab.url();
  page.title = (await tab.title().catch(() => '')).slice(0, 200);
  if (job.cancelled) return;
  // A redirect to a page the run already has (/promo → /products): checked once, under its own address.
  const final = page.finalUrl.split('#')[0];
  if (final !== page.url) {
    const same = job.finals.get(final) ?? job.pages.find((p) => p.url === final)?.u;
    if (same !== undefined && same !== page.u) {
      page.sameAs = same;
      return;
    }
    job.seen.add(final);
  }
  job.finals.set(final, page.u);
  // A broken page is already a broken link of the page that links to it; its headers say nothing.
  if (page.http >= 400) return;
  const collected = await tab.evaluate(collectLinksInPage, { max: MAX_LINKS_PER_PAGE });
  page.found = collected.links.length;

  if (job.mode === 'crawl' && siteKey(page.finalUrl) === job.startKey) {
    for (const l of collected.links) {
      if (l.kind !== 'link') continue;
      const target = crawlTarget(l.url, job.startKey);
      if (target) addPage(job, target, page.depth + 1, page.u);
    }
  }

  const { probe, checker, securitySlots } = requesters(job);
  if (job.checks.security) {
    page.security = { state: 'running' };
    job.work.push(
      securitySlots(() => checkSecurity(probe, page.url, { signal: job.abort.signal })).then(
        (result) => (page.security = { state: 'done', result }),
        (err) => (page.security = { state: isAbort(err) ? 'cancelled' : 'error', error: firstLine(err) }),
      ),
    );
  }
  if (job.checks.links) {
    page.links = { status: 'running', done: 0, total: collected.links.length };
    job.work.push(
      checkCollectedLinks({ collected, checker, onProgress: (done) => (page.links.done = done) }).then(
        (r) => (page.links = { status: 'done', done: r.total, ...r }),
        (err) => (page.links = { ...page.links, status: isAbort(err) ? 'cancelled' : 'error', error: firstLine(err) }),
      ),
    );
  }
}

/* ---------------- Read / cancel ---------------- */

export function getSiteCheck(id) {
  const j = jobs.get(String(id));
  if (!j) throw httpError(404, 'sitecheck_gone', {}, 'This check no longer exists (results are kept for an hour).');
  return j;
}

export function cancelSiteCheck(id) {
  const j = getSiteCheck(id);
  if (j.status === 'running') {
    j.cancelled = true;
    j.abort.abort();
  }
  return summary(j);
}

export function removeSiteCheck(id) {
  const j = jobs.get(String(id));
  if (!j) return;
  j.cancelled = true;
  j.abort.abort();
  jobs.delete(j.id);
}

/** Checks still on the server, newest first. */
export function listSiteChecks() {
  return [...jobs.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((j) => {
      const s = totals(j);
      return { id: j.id, status: j.status, createdAt: j.createdAt, mode: j.mode, start: j.start, pages: j.pages.length, broken: s.links.counts.fail, securityFail: s.security.pages.fail };
    });
}

const LEVEL_RANK = { ok: 0, info: 1, warn: 2, fail: 3 };
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/** Every checked link of the run, once, with the pages it is on (problems first). */
export function mergeLinks(pages) {
  const all = new Map();
  for (const p of pages) {
    if (p.links?.status !== 'done') continue;
    for (const l of p.links.links) {
      const hit = all.get(l.url);
      if (hit) {
        hit.pages.push(p.u);
        hit.count += l.count;
      } else all.set(l.url, { ...l, pages: [p.u] });
    }
  }
  return [...all.values()].sort((x, y) => LEVEL_RANK[y.level] - LEVEL_RANK[x.level] || y.pages.length - x.pages.length || x.url.localeCompare(y.url));
}

/** Worst level of one page's security checks. */
export function securityLevel(sec) {
  if (sec?.state !== 'done') return null;
  if (sec.result.error) return 'fail';
  const levels = sec.result.checks.map((c) => c.level);
  return levels.includes('fail') ? 'fail' : levels.includes('warn') ? 'warn' : 'pass';
}

/**
 * Site-wide numbers: links (unique URLs) and security, per check across the pages (headers are
 * usually the same on every page, so "CSP missing on 40 of 40 pages" reads better than 40 lists).
 */
function totals(j) {
  const links = mergeLinks(j.pages);
  const counts = { fail: 0, warn: 0, info: 0, ok: 0 };
  for (const l of links) counts[l.level]++;
  const secPages = { fail: 0, warn: 0, pass: 0, error: 0 };
  const byCheck = new Map();
  for (const p of j.pages) {
    const level = securityLevel(p.security);
    if (!level) continue;
    if (p.security.result.error) secPages.error++;
    secPages[level]++;
    for (const c of p.security.result.checks) {
      if (!byCheck.has(c.id)) byCheck.set(c.id, { id: c.id, fail: [], warn: [], info: [], pass: [], sample: null });
      const row = byCheck.get(c.id);
      row[c.level].push(p.u);
      // The first page with the worst level shows what is wrong.
      if (!row.sample || LEVEL_RANK[c.level === 'pass' ? 'ok' : c.level] > LEVEL_RANK[row.sample.level === 'pass' ? 'ok' : row.sample.level]) row.sample = { ...c, u: p.u };
    }
  }
  const checks = [...byCheck.values()].map((r) => ({ id: r.id, counts: { fail: r.fail.length, warn: r.warn.length, info: r.info.length, pass: r.pass.length }, pages: { fail: r.fail.slice(0, 50), warn: r.warn.slice(0, 50) }, sample: r.sample }));
  return { links: { list: links, counts, staging: links.filter((l) => l.reasons.includes('staging')).length }, security: { pages: secPages, checks } };
}

export function summary(j) {
  const t = totals(j);
  const final = (s) => s !== 'pending' && s !== 'running';
  const problems = t.links.list.filter((l) => l.level === 'fail' || l.level === 'warn');
  return {
    id: j.id,
    status: j.status,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    expiresAt: j.finishedAt ? j.finishedAt + KEEP_MS : null,
    mode: j.mode,
    start: j.start,
    maxPages: j.maxPages,
    skipped: j.skipped,
    device: { id: j.device.id, name: j.device.name, viewport: j.device.viewport, category: j.device.category },
    checks: j.checks,
    pagesDone: j.pages.filter((p) => final(p.status)).length,
    pages: j.pages.map((p) => ({
      ...pick(p, ['u', 'url', 'depth', 'from', 'status', 'http', 'finalUrl', 'title', 'warning', 'error', 'found', 'sameAs']),
      security: p.security && (p.security.state === 'done' ? { state: 'done', level: securityLevel(p.security), error: p.security.result.error, ...countLevels(p.security.result.checks) } : pick(p.security, ['state', 'error'])),
      links: p.links && { status: p.links.status, done: p.links.done || 0, total: p.links.total || 0, counts: p.links.counts, anchors: p.links.anchors?.length || 0, staging: p.links.staging, error: p.links.error },
    })),
    links: {
      total: t.links.list.length,
      done: j.pages.reduce((n, p) => n + (p.links?.done || 0), 0),
      todo: j.pages.reduce((n, p) => n + (p.links?.total || 0), 0),
      counts: t.links.counts,
      staging: t.links.staging,
      anchors: j.pages.reduce((n, p) => n + (p.links?.anchors?.length || 0), 0),
      problems: problems.slice(0, 500).map((l) => ({ ...pick(l, ['url', 'kind', 'tag', 'text', 'status', 'finalUrl', 'redirects', 'chain', 'error', 'level', 'reasons', 'count']), pages: l.pages.slice(0, 50), pageCount: l.pages.length })),
    },
    security: t.security,
  };
}

const countLevels = (checks) => ({ fail: checks.filter((c) => c.level === 'fail').length, warn: checks.filter((c) => c.level === 'warn').length });

/** Everything about one page: its security checks and all its links. */
export function pageDetail(j, u) {
  const p = j.pages[Number(u)];
  if (!p) throw httpError(404, 'sitecheck_no_page', {}, 'No such page in this check.');
  return {
    ...pick(p, ['u', 'url', 'depth', 'from', 'status', 'http', 'finalUrl', 'title', 'warning', 'error', 'found', 'sameAs']),
    fromUrl: p.from !== null && p.from !== undefined ? j.pages[p.from]?.url : undefined,
    security: p.security && (p.security.result ? { state: 'done', ...p.security.result } : p.security),
    links: p.links,
  };
}

/* ---------------- CSV ---------------- */

const csv = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

export function fileStem(j, kind) {
  let host = 'site';
  try {
    host = new URL(j.start).hostname.replace(/^www\./, '');
  } catch {
    /* keep the default */
  }
  const d = new Date(j.createdAt);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${host.replace(/[^\w.-]+/g, '-')}_${kind}_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
}

/** Every checked link (problems first) and every #anchor with no target, with the pages they are on. */
export function linksCsv(j) {
  const head = ['level', 'problem', 'url', 'type', 'element', 'http_status', 'final_url', 'redirects', 'error', 'pages', 'found_on', 'link_text'];
  const lines = [head.join(',')];
  const pageList = (us) => us.slice(0, 10).map((u) => j.pages[u].url).join(' | ') + (us.length > 10 ? ` | +${us.length - 10}` : '');
  for (const l of mergeLinks(j.pages)) {
    lines.push([l.level, l.reasons.join(' '), l.url, l.kind, l.tag, l.status ?? '', l.finalUrl !== l.url ? l.finalUrl : '', l.redirects || '', l.error || '', l.pages.length, pageList(l.pages), l.text].map(csv).join(','));
  }
  for (const p of j.pages) {
    for (const a of p.links?.anchors || []) lines.push(['warn', 'missing_anchor', new URL(a.href, p.url).href, 'anchor', 'a', '', '', '', '', 1, p.url, a.text].map(csv).join(','));
  }
  return lines.join('\r\n');
}

export function checkValueText(c) {
  const v = c.value;
  if (v && typeof v === 'object') return [v.protocol, v.issuer, v.validTo && `valid until ${v.validTo.slice(0, 10)} (${v.daysLeft} days)`, v.error].filter(Boolean).join(' · ');
  return v ?? '';
}

/** One row per page and check. */
export function securityCsv(j) {
  const head = ['page', 'final_url', 'http_status', 'check', 'level', 'value', 'details'];
  const lines = [head.join(',')];
  for (const p of j.pages) {
    const r = p.security?.result;
    if (!r) {
      if (p.security) lines.push([p.url, '', '', 'request', 'error', '', p.security.error || p.security.state].map(csv).join(','));
      continue;
    }
    if (r.error) lines.push([p.url, r.finalUrl, '', 'request', 'fail', r.error, r.detail || ''].map(csv).join(','));
    for (const c of r.checks) lines.push([p.url, r.finalUrl, r.status ?? '', c.id, c.level, checkValueText(c), (c.examples || []).join(' | ')].map(csv).join(','));
  }
  return lines.join('\r\n');
}

/** One row per page: how it loaded, how deep the crawl found it, its checks in short. */
export function pagesCsv(j) {
  const head = ['url', 'status', 'http_status', 'final_url', 'title', 'depth', 'found_on', 'security', 'security_fail', 'security_warn', 'links', 'links_broken', 'links_to_check', 'missing_anchors', 'error'];
  const lines = [head.join(',')];
  for (const p of j.pages) {
    const sec = p.security?.result;
    lines.push(
      [
        p.url,
        p.status,
        p.http ?? '',
        p.finalUrl && p.finalUrl !== p.url ? p.finalUrl : '',
        p.title || '',
        p.depth,
        p.from !== null && p.from !== undefined ? j.pages[p.from]?.url : '',
        securityLevel(p.security) || '',
        sec ? sec.checks.filter((c) => c.level === 'fail').length : '',
        sec ? sec.checks.filter((c) => c.level === 'warn').length : '',
        p.links?.total ?? '',
        p.links?.counts?.fail ?? '',
        p.links?.counts?.warn ?? '',
        p.links?.anchors?.length ?? '',
        p.sameAs !== undefined ? `same as ${j.pages[p.sameAs].url}` : p.error || p.warning || '',
      ]
        .map(csv)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
