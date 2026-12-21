/**
 * Lighthouse (performance, accessibility, best practices, SEO) for the page a device shows.
 *
 * Lighthouse only runs in Chromium, so every run uses its own short-lived Chromium (Playwright's
 * build, driven through puppeteer-core as Lighthouse expects) emulating the device's screen and
 * user agent, with Lighthouse's standard throttling: scores compare with PageSpeed Insights,
 * not with the device's own engine or network conditions.
 *
 * Runs are queued (LIGHTHOUSE_CONCURRENCY, default 1): performance measured while other runs
 * compete for the CPU is not worth much. A tester's run from the audit panel goes ahead of the
 * background runs of the Performa module (`background: true`). The full HTML report is kept in
 * memory for an hour, or handed back with the result (`keepReport: false`) for the caller to keep.
 */
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import lighthouse, { desktopConfig } from 'lighthouse';
import { screenEmulationMetrics, userAgents } from 'lighthouse/core/config/constants.js';
import puppeteer from 'puppeteer-core';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
export const LIGHTHOUSE_VERSION = require('lighthouse/package.json').version;

const CONCURRENCY = Math.max(1, Number(process.env.LIGHTHOUSE_CONCURRENCY || 1));
const TIMEOUT_MS = Math.max(30, Number(process.env.LIGHTHOUSE_TIMEOUT_S || 150)) * 1000;
const REPORT_TTL_MS = 60 * 60_000;
const MAX_REPORTS = 30;
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
const METRICS = ['first-contentful-paint', 'largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift', 'speed-index'];

/** The phone and the desktop Lighthouse itself measures as, and PageSpeed Insights with it. */
const standard = (id, name) => {
  const { width, height, deviceScaleFactor } = screenEmulationMetrics[id];
  return Object.freeze({ id: `lighthouse-${id}`, name, viewport: { width, height }, deviceScaleFactor, userAgent: userAgents[id] });
};
export const STANDARD_DEVICES = Object.freeze({ mobile: standard('mobile', 'Moto G Power'), desktop: standard('desktop', 'Desktop') });

const queue = []; // jobs waiting for a slot
let running = 0;
const reports = new Map(); // id -> { html, at, name }

/**
 * Queue a run. `job.onUpdate` receives { status: 'queued', position } | { status: 'running' } |
 * { status: 'done', result } | { status: 'error', error } | { status: 'cancelled' }.
 * @returns {{ cancel: () => void }}
 */
export function requestLighthouse(job) {
  job.state = 'queued';
  const firstBackground = job.background ? -1 : queue.findIndex((j) => j.background);
  if (firstBackground < 0) queue.push(job);
  else queue.splice(firstBackground, 0, job);
  announceQueue();
  pump();
  return { cancel: () => cancel(job) };
}

function announceQueue() {
  queue.forEach((job, i) => job.onUpdate({ status: 'queued', position: i + 1 + running }));
}

function pump() {
  while (running < CONCURRENCY && queue.length) {
    const job = queue.shift();
    running++;
    job.state = 'running';
    job.onUpdate({ status: 'running' });
    runJob(job)
      .then(
        (result) => job.state !== 'cancelled' && job.onUpdate({ status: 'done', result }),
        (err) => job.state !== 'cancelled' && job.onUpdate({ status: 'error', error: shortError(err) }),
      )
      .finally(() => {
        running--;
        if (job.state !== 'cancelled') job.state = 'finished';
        announceQueue();
        pump();
      });
  }
  if (queue.length) announceQueue();
}

function cancel(job) {
  if (job.state === 'queued') {
    queue.splice(queue.indexOf(job), 1);
    announceQueue();
  }
  if (job.state === 'queued' || job.state === 'running') {
    job.state = 'cancelled';
    job.onUpdate({ status: 'cancelled' });
    job.browser?.close().catch(() => {}); // makes the running Lighthouse throw and free the slot
  }
}

const shortError = (err) => String(err?.friendlyMessage || err?.message || err).split('\n')[0].slice(0, 300);

/** Lighthouse settings that make Chromium look like the device: its screen, its user agent. */
export function lighthouseConfig({ viewport, deviceScaleFactor, userAgent, mobile }) {
  const screenEmulation = { mobile, width: viewport.width, height: viewport.height, deviceScaleFactor: deviceScaleFactor || 1, disabled: false };
  if (!mobile) return { ...desktopConfig, settings: { ...desktopConfig.settings, screenEmulation, emulatedUserAgent: userAgent || desktopConfig.settings.emulatedUserAgent } };
  return { extends: 'lighthouse:default', settings: { formFactor: 'mobile', screenEmulation, ...(userAgent && { emulatedUserAgent: userAgent }) } };
}

async function runJob(job) {
  const started = Date.now();
  const browser = await puppeteer.launch({
    executablePath: chromium.executablePath(),
    headless: true,
    acceptInsecureCerts: true, // staging servers often use self-signed certs
    defaultViewport: null,
    // --no-sandbox: what Playwright uses too (the sandbox needs privileges a container lacks).
    // No spare renderer: a page that must open in a new process (Cross-Origin-Opener-Policy) would
    // start in one the trace does not watch yet, and Lighthouse then finds no start (NO_NAVSTART).
    args: ['--no-sandbox', '--ignore-certificate-errors', '--disable-dev-shm-usage', '--no-first-run', '--disable-features=SpareRendererForSitePerProcess'],
  });
  job.browser = browser;
  if (job.state === 'cancelled') await browser.close().catch(() => {});
  let timer;
  try {
    const page = await browser.newPage();
    if (job.cookies?.length) await setCookies(page, job.cookies);
    if (job.auth) await answerBasicAuth(page, job.auth);
    const run = lighthouse(
      job.url,
      { output: 'html', logLevel: 'error', onlyCategories: CATEGORIES, locale: job.locale === 'id' ? 'id' : 'en-US', maxWaitForLoad: 45_000 },
      lighthouseConfig(job),
      page,
    );
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Lighthouse took longer than ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS);
    });
    const res = await Promise.race([run, timeout]);
    if (!res?.lhr) throw new Error('Lighthouse returned no result');
    if (job.keepReport === false) return summarize(res.lhr, { durationMs: Date.now() - started, html: String(Array.isArray(res.report) ? res.report[0] : res.report || '') });
    const id = keepReport(Array.isArray(res.report) ? res.report[0] : res.report, res.lhr);
    return summarize(res.lhr, { reportId: id, durationMs: Date.now() - started });
  } finally {
    clearTimeout(timer);
    await browser.close().catch(() => {});
  }
}

/** Cookies of the login shared from another device (Playwright's storage-state shape). */
async function setCookies(page, cookies) {
  const cdp = await page.createCDPSession();
  const list = cookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path || '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    ...(c.sameSite && { sameSite: c.sameSite }),
    ...(c.expires > 0 && { expires: c.expires }),
  }));
  await cdp.send('Network.setCookies', { cookies: list }).catch(() => {});
  await cdp.detach().catch(() => {});
}

/**
 * Basic Auth for one origin only. Lighthouse's extraHeaders would send the password with every
 * request, third parties included; this answers the challenge of that origin and nothing else.
 */
async function answerBasicAuth(page, { origin, username, password }) {
  const cdp = await page.createCDPSession();
  cdp.on('Fetch.requestPaused', (e) => cdp.send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {}));
  cdp.on('Fetch.authRequired', (e) => {
    let same = false;
    try {
      same = new URL(e.request.url).origin === origin && e.authChallenge?.source === 'Server';
    } catch {
      /* not a URL */
    }
    const response = same ? { response: 'ProvideCredentials', username, password } : { response: 'Default' };
    cdp.send('Fetch.continueWithAuth', { requestId: e.requestId, authChallengeResponse: response }).catch(() => {});
  });
  await cdp.send('Fetch.enable', { handleAuthRequests: true, patterns: [{ urlPattern: `${origin}/*` }] });
}

function keepReport(html, lhr) {
  const now = Date.now();
  for (const [id, r] of reports) if (now - r.at > REPORT_TTL_MS) reports.delete(id);
  while (reports.size >= MAX_REPORTS) reports.delete(reports.keys().next().value);
  const id = crypto.randomUUID();
  let host = 'page';
  try {
    host = new URL(lhr.finalDisplayedUrl || lhr.requestedUrl).hostname || host;
  } catch {
    /* keep the default */
  }
  const d = new Date(now);
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  reports.set(id, { html: String(html || ''), at: now, name: `lighthouse_${host}_${lhr.configSettings?.formFactor || ''}_${stamp}.html` });
  return id;
}

export function getReport(id) {
  const r = reports.get(String(id));
  if (!r || Date.now() - r.at > REPORT_TTL_MS) return null;
  return r;
}

const score100 = (s) => (typeof s === 'number' ? Math.round(s * 100) : null);
const plain = (s) => String(s || '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`/g, '').slice(0, 300);

/** What the client shows: scores, the core metrics, what to fix first. The rest is in the report. */
export function summarize(lhr, extra = {}) {
  const audits = lhr.audits || {};
  const scores = Object.fromEntries(CATEGORIES.map((c) => [c, score100(lhr.categories?.[c]?.score)]));
  const metrics = METRICS.filter((id) => audits[id]).map((id) => ({
    id,
    title: plain(audits[id].title),
    value: audits[id].displayValue || '',
    numeric: typeof audits[id].numericValue === 'number' ? audits[id].numericValue : null,
    score: audits[id].score,
  }));
  const failing = (category) =>
    (lhr.categories?.[category]?.auditRefs || [])
      .filter((ref) => ref.group !== 'metrics' && !METRICS.includes(ref.id))
      .map((ref) => ({ ref, a: audits[ref.id] }))
      .filter(({ a }) => a && typeof a.score === 'number' && a.score < 0.9 && a.scoreDisplayMode !== 'informative' && a.scoreDisplayMode !== 'manual');
  // Performance: biggest estimated savings first (LCP and FCP savings in ms, then bytes).
  const savings = (a) => (a.metricSavings?.LCP || 0) + (a.metricSavings?.FCP || 0) + (a.metricSavings?.TBT || 0) + (a.details?.overallSavingsMs || 0);
  // "Score 50, estimated savings 0 KiB" says nothing worth fixing first.
  const trivial = (a) => a.score >= 0.5 && savings(a) === 0 && !(a.details?.overallSavingsBytes > 0);
  const performance = failing('performance')
    .filter(({ a }) => !trivial(a))
    .sort((x, y) => savings(y.a) - savings(x.a) || x.a.score - y.a.score)
    .slice(0, 10)
    .map(({ a }) => ({ id: a.id, title: plain(a.title), value: plain(a.displayValue), score: a.score }));
  const issues = Object.fromEntries(
    ['accessibility', 'best-practices', 'seo'].map((c) => [
      c,
      failing(c)
        .sort((x, y) => (y.ref.weight || 0) - (x.ref.weight || 0) || x.a.score - y.a.score)
        .slice(0, 15)
        .map(({ a }) => ({ id: a.id, title: plain(a.title), value: plain(a.displayValue), score: a.score })),
    ]),
  );
  return {
    url: lhr.finalDisplayedUrl || lhr.requestedUrl || '',
    at: Date.parse(lhr.fetchTime) || Date.now(),
    version: lhr.lighthouseVersion || LIGHTHOUSE_VERSION,
    formFactor: lhr.configSettings?.formFactor || '',
    screen: lhr.configSettings?.screenEmulation ? { width: lhr.configSettings.screenEmulation.width, height: lhr.configSettings.screenEmulation.height } : null,
    scores,
    metrics,
    performance,
    issues,
    warnings: (lhr.runWarnings || []).slice(0, 5).map(plain),
    runtimeError: lhr.runtimeError ? plain(lhr.runtimeError.message || lhr.runtimeError.code) : '',
    ...extra,
  };
}
