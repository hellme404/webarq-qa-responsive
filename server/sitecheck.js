/* Site Audit module: the security headers, broken links, SEO & content and accessibility of a list
 * of pages, or of a whole site by following its internal links (crawl), without opening live devices.
 *
 * Every page is rendered in a headless Chromium with the chosen device's identity (screen, user
 * agent) so links added by scripts are found too. Links are checked from the server through one
 * shared checker (every URL once per run, at most LINK_PER_HOST requests at a time per site); the
 * security headers come from an ordinary request per page (server/security.js). SEO and axe run in
 * the open page (server/audit.js); robots.txt, sitemap.xml, duplicates across pages and the totals are in
 * server/seo.js. Finished checks are saved like batches (server/store.js). */

import crypto from 'node:crypto';
import { request as playwrightRequest } from 'playwright';
import { resolveDevice } from './devices.js';
import { openDevicePage, credentialsFor, sanitizeAuthList, sanitizeStorageState, normalizeUrl, CodedError } from './session.js';
import { createProbe } from './probe.js';
import { checkSecurity } from './security.js';
import { collectLinksInPage, createLinkChecker, checkCollectedLinks, isUnsafeLink, MAX_LINKS_PER_PAGE } from './links.js';
import { createStore, keepMs } from './store.js';
import { auditForSite, AXE_VERSION } from './audit.js';
import { fetchRobots, fetchSitemaps, sitemapPages, pageSeo, seoLevel, seoTotals, a11yTotals, a11yBrief, checkRows, isHidden } from './seo.js';

export const MAX_PAGES = Math.max(1, Math.min(2000, Number(process.env.SITECHECK_MAX_PAGES || 500)));
const PAGE_CONCURRENCY = Math.max(1, Number(process.env.SITECHECK_CONCURRENCY || 2)); // pages rendered at once
const SECURITY_CONCURRENCY = 2;
const MAX_RUNNING = 2;
const DEFAULT_DEVICE = 'desktop-1440';

// Running checks in memory, finished ones on disk. Passwords, cookies and the live crawl state
// (browser pages, link checker, pending requests) are not saved.
const SAVED = ['id', 'status', 'createdAt', 'finishedAt', 'mode', 'start', 'startKey', 'maxPages', 'checks', 'locale', 'userAgent', 'pages', 'skipped', 'robots', 'sitemaps'];
const store = createStore('sitecheck', {
  entry: (j) => {
    const s = totals(j);
    return {
      id: j.id,
      status: j.status,
      createdAt: j.createdAt,
      mode: j.mode,
      start: j.start,
      pages: j.pages.length,
      broken: s.links.counts.fail,
      securityFail: s.security.pages.fail,
      ...(j.checks.seo && { seoFail: s.seo.pages.fail }),
      ...(j.checks.a11y && { a11ySevere: s.a11y.pages.severe }),
    };
  },
  toDisk: (j) => ({ ...pick(j, SAVED), device: pick(j.device, ['id', 'name', 'viewport', 'category']) }),
  fromDisk: (data) => ({ robots: [], sitemaps: [], ...data, cancelled: false }),
});

const httpError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });
const firstLine = (err) => String(err?.message || err).split('\n')[0].slice(0, 300);
const isAbort = (err) => err?.name === 'AbortError' || /cancelled|aborted/i.test(String(err?.message));

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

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
  const running = store.running().filter((j) => j.status === 'running').length;
  if (running >= MAX_RUNNING) throw httpError(429, 'sitecheck_busy', { max: MAX_RUNNING }, `${MAX_RUNNING} checks are already running. Wait for one to finish.`);

  // Security and links are on unless turned off; SEO and accessibility (slower) only when asked for.
  const checks = { security: body.checks?.security !== false, links: body.checks?.links !== false, seo: body.checks?.seo === true, a11y: body.checks?.a11y === true };
  if (!Object.values(checks).some(Boolean)) throw httpError(400, 'sitecheck_no_checks', {}, 'Pick at least one check.');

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
    robots: [], // robots.txt of each site in the run (SEO)
    robotsReq: new Map(), // origin → pending fetchRobots
    sitemaps: [], // sitemap.xml of each site in the run (SEO)
    inSitemap: new Map(), // origin → is this page in its sitemap?
    work: [],
    abort: new AbortController(),
    cancelled: false,
  };
  for (const url of urls) addPage(job, url, 0, null);
  store.start(job);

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
  for (const p of job.pages) {
    const has = p.seo?.state === 'done' && job.inSitemap.get(originOf(p.finalUrl));
    if (has) p.inSitemap = has(p.finalUrl);
  }
  job.status = job.cancelled ? 'cancelled' : 'done';
  job.finishedAt = Date.now();
  await store.finish(job);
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
  if (job.checks.seo || job.checks.a11y) await auditVisit(job, tab, page, response);
}

/** SEO and axe while the page is still open (the next page replaces it). */
async function auditVisit(job, tab, page, response) {
  let result;
  try {
    result = await auditForSite(tab, { seo: job.checks.seo, a11y: job.checks.a11y });
  } catch (err) {
    if (job.cancelled) return;
    const failed = { state: 'error', error: firstLine(err) };
    if (job.checks.seo) page.seo = failed;
    if (job.checks.a11y) page.a11y = failed;
    return;
  }
  if (job.checks.a11y) page.a11y = { state: 'done', violations: result.axe.violations, incomplete: result.axe.incomplete };
  if (job.checks.seo) {
    const headers = response ? await response.allHeaders().catch(() => response.headers()) : {};
    const robots = await robotsOf(job, tab, page.finalUrl);
    page.seo = { state: 'done', ...pageSeo(result.seo, { url: page.finalUrl, headers, rules: robots?.status && robots.status < 400 ? robots.rules : null }) };
  }
}

/** robots.txt of a page's site, fetched once per run and origin (with the crawl's login). */
async function robotsOf(job, tab, url) {
  const origin = originOf(url);
  if (!origin) return null;
  if (!job.robotsReq.has(origin)) {
    if (job.robotsReq.size >= 10) return null; // a list of many sites: the first ten
    job.robotsReq.set(
      origin,
      fetchRobots(tab.context().request, origin).then((r) => {
        job.robots.push({ origin, ...r });
        job.work.push(readSitemaps(job, origin, r.sitemaps));
        return r;
      }),
    );
  }
  return job.robotsReq.get(origin);
}

/** The sitemap of a site, next to the crawl: with its own connection, since the pages' browsers come and go. */
async function readSitemaps(job, origin, listed) {
  const ctx = await playwrightRequest.newContext({
    ignoreHTTPSErrors: true,
    userAgent: job.userAgent,
    httpCredentials: credentialsFor(job.auth, origin),
    storageState: job.storageState,
  });
  try {
    const { report, has } = await fetchSitemaps(ctx, origin, listed, { stopped: () => job.cancelled });
    if (job.cancelled) return;
    job.sitemaps.push(report);
    if (report.state === 'found') job.inSitemap.set(origin, has);
  } finally {
    await ctx.dispose().catch(() => {});
  }
}

/* ---------------- Read / cancel ---------------- */

export async function getSiteCheck(id) {
  const j = await store.find(id);
  if (!j) throw httpError(404, 'sitecheck_gone', {}, 'This check is no longer on the server: it was deleted or is past its keeping time.');
  return j;
}

export async function cancelSiteCheck(id) {
  const j = await getSiteCheck(id);
  if (j.status === 'running') {
    j.cancelled = true;
    j.abort.abort();
  }
  return summary(j);
}

/** Delete a check for good (a running one stops). */
export async function removeSiteCheck(id) {
  const j = store.live.get(String(id));
  if (j?.status === 'running') {
    j.cancelled = true;
    j.abort.abort();
  }
  await store.discard(id);
}

/** Running and saved checks, newest first. */
export function listSiteChecks() {
  return store.lines();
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
  const secDone = [];
  for (const p of j.pages) {
    const level = securityLevel(p.security);
    if (!level) continue;
    if (p.security.result.error) secPages.error++;
    secPages[level]++;
    secDone.push({ u: p.u, checks: p.security.result.checks });
  }
  return {
    links: { list: links, counts, staging: links.filter((l) => l.reasons.includes('staging')).length },
    // The first page with the worst level shows what is wrong.
    security: { pages: secPages, checks: checkRows(secDone) },
    seo: seoTotals(j.pages),
    a11y: a11yTotals(j.pages),
  };
}

const GROUPS_SHOWN = 100;
const groupView = (g) => ({ value: g.value.slice(0, 300), pages: g.pages.slice(0, 20), pageCount: g.pages.length });

export function summary(j) {
  const t = totals(j);
  const final = (s) => s !== 'pending' && s !== 'running';
  const problems = t.links.list.filter((l) => l.level === 'fail' || l.level === 'warn');
  return {
    id: j.id,
    status: j.status,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    expiresAt: j.finishedAt ? j.finishedAt + keepMs() : null,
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
      seo: p.seo && (p.seo.state === 'done' ? { state: 'done', level: seoLevel(p.seo), hidden: isHidden(p.seo), ...countLevels(p.seo.checks) } : pick(p.seo, ['state', 'error'])),
      a11y: p.a11y && a11yBrief(p.a11y),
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
    ...(j.checks.seo && {
      seo: {
        pages: t.seo.pages,
        checks: t.seo.checks,
        duplicates: {
          title: { groups: t.seo.duplicates.title.slice(0, GROUPS_SHOWN).map(groupView), total: t.seo.duplicates.title.length, pages: t.seo.duplicates.title.reduce((n, g) => n + g.pages.length, 0) },
          description: { groups: t.seo.duplicates.description.slice(0, GROUPS_SHOWN).map(groupView), total: t.seo.duplicates.description.length, pages: t.seo.duplicates.description.reduce((n, g) => n + g.pages.length, 0) },
        },
        robots: (j.robots || []).map((r) => pick(r, ['origin', 'url', 'status', 'error', 'level', 'blocksAll', 'sitemaps', 'text', 'truncated'])),
        sitemaps: (j.sitemaps || []).map((r) => {
          const x = sitemapPages(r, j.pages);
          const list = (us) => ({ pages: us.slice(0, 50), total: us.length });
          return { ...r, hidden: list(x.hidden), absent: list(x.absent), compared: x.pages };
        }),
      },
    }),
    ...(j.checks.a11y && {
      a11y: {
        axeVersion: AXE_VERSION,
        pages: t.a11y.pages,
        rules: t.a11y.rules.map((r) => ({ ...r, pages: r.pages.slice(0, 50), pageCount: r.pages.length })),
      },
    }),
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
    seo: p.seo,
    a11y: p.a11y,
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

/** One row per page: its title, description, headings and indexing, the SEO problems, and the pages it shares a title or description with. */
export function seoCsv(j) {
  const head = ['page', 'http_status', 'title', 'title_length', 'title_shared_with', 'description', 'description_length', 'description_shared_with', 'h1_count', 'h1', 'canonical', 'robots', 'robots_txt', 'in_sitemap', 'lang', 'hreflang', 'problems', 'to_check', 'error'];
  const lines = [head.join(',')];
  const t = seoTotals(j.pages);
  const sharedWith = (groups) => {
    const out = new Map();
    for (const g of groups) for (const u of g.pages) out.set(u, g.pages.length - 1);
    return out;
  };
  const titles = sharedWith(t.duplicates.title);
  const descriptions = sharedWith(t.duplicates.description);
  for (const p of j.pages) {
    if (!p.seo) continue;
    if (p.seo.state !== 'done') {
      lines.push([p.url, p.http ?? '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', p.seo.error || p.seo.state].map(csv).join(','));
      continue;
    }
    const f = p.seo.facts;
    const ids = (level) => p.seo.checks.filter((c) => c.level === level).map((c) => c.id).join(' ');
    const h1 = p.seo.checks.find((c) => c.id === 'h1');
    lines.push(
      [
        p.finalUrl || p.url,
        p.http ?? '',
        f.title || '',
        f.title ? f.title.length : 0,
        titles.get(p.u) || '',
        f.description || '',
        f.description ? f.description.length : 0,
        descriptions.get(p.u) || '',
        h1?.value ?? '',
        (f.h1 || []).join(' | '),
        f.canonical || '',
        [f.robots, f.robotsHeader && `X-Robots-Tag: ${f.robotsHeader}`].filter(Boolean).join(', '),
        f.robotsTxt || '',
        typeof p.inSitemap === 'boolean' ? (p.inSitemap ? 'yes' : 'no') : '',
        f.lang || '',
        (f.hreflang || []).map((h) => `${h.lang} ${h.href}`).join(' | '),
        ids('fail'),
        ids('warn'),
        '',
      ]
        .map(csv)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

/** One row per page and axe rule that fails there. */
export function a11yCsv(j) {
  const head = ['page', 'rule', 'impact', 'problem', 'elements', 'wcag', 'example', 'how_to_fix'];
  const lines = [head.join(',')];
  for (const p of j.pages) {
    if (!p.a11y) continue;
    if (p.a11y.state !== 'done') {
      lines.push([p.url, 'audit', 'error', p.a11y.error || p.a11y.state, '', '', '', ''].map(csv).join(','));
      continue;
    }
    for (const v of p.a11y.violations) lines.push([p.finalUrl || p.url, v.id, v.impact, v.help, v.count, v.tags.join(' '), v.nodes[0]?.target || '', v.helpUrl].map(csv).join(','));
  }
  return lines.join('\r\n');
}

/** One row per page: how it loaded, how deep the crawl found it, its checks in short. */
export function pagesCsv(j) {
  const head = ['url', 'status', 'http_status', 'final_url', 'title', 'depth', 'found_on', 'security', 'security_fail', 'security_warn', 'links', 'links_broken', 'links_to_check', 'missing_anchors', 'seo', 'seo_fail', 'seo_warn', 'a11y_rules', 'a11y_worst', 'error'];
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
        seoLevel(p.seo) || '',
        p.seo?.state === 'done' ? p.seo.checks.filter((c) => c.level === 'fail').length : '',
        p.seo?.state === 'done' ? p.seo.checks.filter((c) => c.level === 'warn').length : '',
        p.a11y?.state === 'done' ? p.a11y.violations.length : '',
        p.a11y?.state === 'done' ? a11yBrief(p.a11y).worst || '' : '',
        p.sameAs !== undefined ? `same as ${j.pages[p.sameAs].url}` : p.error || p.warning || p.seo?.error || p.a11y?.error || '',
      ]
        .map(csv)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
