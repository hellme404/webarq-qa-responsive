/* Performa module, Load test: many simulated users send HTTP requests to one site at the same time,
 * for a few minutes, to see how the server, its cache and its CDN hold up: requests per second,
 * response times (p50 / p95 / p99) and errors, second by second and per URL.
 *
 * Plain HTTP from this server (node:http with keep-alive), not browsers: a page is one request, its
 * images, scripts and API calls are not fetched unless they are listed. Each user sends a request,
 * waits for the whole response, pauses (think time) and sends the next one of the list, in turn.
 *
 * The limits are fixed (LOAD_LIMITS), so that one tester cannot take down a shared staging server, and
 * the test stops by itself when most requests fail or responses get very slow. One load test at a
 * time, and not while a Lighthouse measurement runs (the two would skew each other). */

import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { credentialsFor, sanitizeAuthList, sanitizeStorageState, normalizeUrl, CodedError } from './session.js';
import { cookieMatches, describeError } from './probe.js';
import { isUnsafeLink } from './links.js';

export const LOAD_LIMITS = Object.freeze({
  users: 200, // simulated users at the same time
  durationSec: 300, // length of one test
  rampSec: 120, // the longest ramp-up
  requests: 100, // URLs / API requests in one test
  posts: 10, // of which POST requests
  stopErrorRate: 0.5, // stop when more than half of the requests of the last 5 s failed
  stopP95Ms: 10_000, // or when p95 of the last 5 s is over 10 s
  timeoutMs: 30_000, // one request
});
export const LOAD_METHODS = ['GET', 'POST'];
const KEEP_MS = Number(process.env.BATCH_KEEP_MIN || 60) * 60_000;
const MAX_KEPT = 10;
const WINDOW_SEC = 5;
const MAX_BODY = 64 * 1024;
const USER_AGENT = 'Mozilla/5.0 (compatible; WEBARQ-QA-LoadTest/1.0)';
const SENSITIVE_HEADER = /authorization|cookie|token|secret|api[-_]?key|password|session/i;
const BLOCKED_HEADER = /^(host|content-length|connection|transfer-encoding|keep-alive|upgrade|te|trailer)$/i;

/** @type {Map<string, object>} */
const jobs = new Map();
setInterval(() => {
  const now = Date.now();
  for (const j of jobs.values()) if (j.finishedAt && now - j.finishedAt > KEEP_MS) jobs.delete(j.id);
}, 5 * 60_000).unref();

const httpError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });

/* ---------------- Histogram (pure) ----------------
 * Response times in buckets 2 % apart, from 1 ms to over a minute: percentiles within 2 %, in a
 * fixed 560 counters however many requests are made. */

const GROWTH = 1.02;
const BUCKETS = Math.ceil(Math.log(120_000) / Math.log(GROWTH)) + 1;
const bucketOf = (ms) => (ms <= 1 ? 0 : Math.min(BUCKETS - 1, Math.ceil(Math.log(ms) / Math.log(GROWTH))));

export function newStats() {
  return { count: 0, errors: 0, sumMs: 0, maxMs: 0, bytes: 0, codes: {}, hist: new Uint32Array(BUCKETS) };
}

/** Count one response (or failure) in `s`. */
export function record(s, { ms, status, error, bytes = 0 }) {
  s.count++;
  const code = error || String(status);
  s.codes[code] = (s.codes[code] || 0) + 1;
  if (error || status >= 400) s.errors++;
  if (!error) {
    s.sumMs += ms;
    s.maxMs = Math.max(s.maxMs, ms);
    s.bytes += bytes;
    s.hist[bucketOf(ms)]++;
  }
}

export function mergeStats(list) {
  const out = newStats();
  for (const s of list) {
    out.count += s.count;
    out.errors += s.errors;
    out.sumMs += s.sumMs;
    out.maxMs = Math.max(out.maxMs, s.maxMs);
    out.bytes += s.bytes;
    for (const [k, v] of Object.entries(s.codes)) out.codes[k] = (out.codes[k] || 0) + v;
    for (let i = 0; i < BUCKETS; i++) out.hist[i] += s.hist[i];
  }
  return out;
}

/** The response time (ms) that `p` (0..1) of the answered requests stayed under; null with no answer. */
export function percentile(s, p) {
  let total = 0;
  for (const v of s.hist) total += v;
  if (!total) return null;
  const target = Math.max(1, Math.ceil(p * total));
  let seen = 0;
  for (let i = 0; i < BUCKETS; i++) {
    seen += s.hist[i];
    if (seen >= target) return Math.round(Math.min(GROWTH ** i, s.maxMs || Infinity));
  }
  return Math.round(s.maxMs);
}

/** What a tester reads: counts, error rate and response times of a set of requests. */
export function statsView(s, seconds) {
  const answered = s.count - Object.entries(s.codes).filter(([k]) => !/^\d+$/.test(k)).reduce((a, [, v]) => a + v, 0);
  return {
    requests: s.count,
    errors: s.errors,
    errorRate: s.count ? s.errors / s.count : 0,
    rps: seconds > 0 ? s.count / seconds : null,
    meanMs: answered ? Math.round(s.sumMs / answered) : null,
    p50: percentile(s, 0.5),
    p90: percentile(s, 0.9),
    p95: percentile(s, 0.95),
    p99: percentile(s, 0.99),
    maxMs: answered ? Math.round(s.maxMs) : null,
    bytes: s.bytes,
    codes: s.codes,
  };
}

/** Why the test should stop now, given the last few seconds of the timeline; null to go on. */
export function stopReason(window, { limits = LOAD_LIMITS, elapsedSec, inFlight } = {}) {
  if (window.length < WINDOW_SEC) return null;
  const s = mergeStats(window.map((w) => w.stats));
  if (s.count >= 20 && s.errors / s.count > limits.stopErrorRate) return { code: 'error_rate', params: { rate: Math.round((100 * s.errors) / s.count) } };
  const p95 = percentile(s, 0.95);
  if (p95 !== null && p95 > limits.stopP95Ms) return { code: 'slow', params: { p95 } };
  if (!s.count && inFlight > 0 && elapsedSec >= 15) return { code: 'stalled', params: { s: WINDOW_SEC } };
  return null;
}

/* ---------------- Plan (validation) ---------------- */

const int = (v, def) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : def);

function cleanHeaders(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw).slice(0, 20)) {
    const name = String(k).trim().toLowerCase();
    if (!/^[a-z0-9!#$%&'*+.^_`|~-]+$/.test(name) || BLOCKED_HEADER.test(name)) continue;
    out[name] = String(v ?? '').replace(/[\r\n]/g, ' ').slice(0, 4096);
  }
  return out;
}

/** The body of a POST /api/loadtest as a plan to run, or a CodedError a tester can act on. */
export function planFrom(body = {}) {
  if (body.consent !== true) throw httpError(400, 'load_no_consent', {}, 'Confirm that you may put load on this server.');
  const list = Array.isArray(body.requests) ? body.requests : [];
  const requests = [];
  for (const raw of list) {
    const method = String(raw?.method || 'GET').toUpperCase();
    if (!LOAD_METHODS.includes(method)) throw httpError(400, 'load_bad_method', { method }, `${method} is not supported: use GET or POST.`);
    const s = String(raw?.url || '').trim();
    if (!s || s.startsWith('#')) continue;
    let url;
    try {
      url = normalizeUrl(s);
    } catch {
      throw httpError(400, 'load_bad_url', { url: s.slice(0, 200) }, `Not a valid URL: ${s.slice(0, 200)}`);
    }
    if (method === 'GET' && isUnsafeLink(url)) throw httpError(400, 'load_unsafe_url', { url }, `${url} looks like a logout, delete or cart link: it is not sent.`);
    const reqBody = method === 'POST' ? String(raw?.body ?? '') : '';
    if (reqBody.length > MAX_BODY) throw httpError(400, 'load_body_too_big', { kb: MAX_BODY / 1024 }, `A request body can be at most ${MAX_BODY / 1024} KB.`);
    const headers = cleanHeaders(raw?.headers);
    if (method === 'POST' && reqBody && !headers['content-type']) headers['content-type'] = /^\s*[[{]/.test(reqBody) ? 'application/json' : 'text/plain';
    requests.push({ method, url, headers, body: reqBody });
  }
  if (!requests.length) throw httpError(400, 'load_no_requests', {}, 'Enter at least one URL.');
  if (requests.length > LOAD_LIMITS.requests) throw httpError(400, 'load_too_many_requests', { max: LOAD_LIMITS.requests, n: requests.length }, `At most ${LOAD_LIMITS.requests} URLs in one test.`);
  const posts = requests.filter((r) => r.method === 'POST').length;
  if (posts > LOAD_LIMITS.posts) throw httpError(400, 'load_too_many_posts', { max: LOAD_LIMITS.posts }, `At most ${LOAD_LIMITS.posts} POST requests in one test.`);
  const origin = new URL(requests[0].url).origin;
  const other = requests.find((r) => new URL(r.url).origin !== origin);
  if (other) throw httpError(400, 'load_mixed_hosts', { origin, url: other.url }, `All URLs must be on ${origin}: one test puts load on one site.`);

  const users = int(body.users, 10);
  if (users < 1 || users > LOAD_LIMITS.users) throw httpError(400, 'load_too_many_users', { max: LOAD_LIMITS.users }, `Between 1 and ${LOAD_LIMITS.users} users.`);
  const durationSec = int(body.durationSec, 60);
  if (durationSec < 10 || durationSec > LOAD_LIMITS.durationSec) throw httpError(400, 'load_bad_duration', { max: LOAD_LIMITS.durationSec }, `Between 10 and ${LOAD_LIMITS.durationSec} seconds.`);
  const rampSec = Math.max(0, Math.min(int(body.rampSec, 0), LOAD_LIMITS.rampSec, Math.floor(durationSec / 2)));
  const thinkMs = Math.max(0, Math.min(int(body.thinkMs, 1000), 10_000));
  return {
    origin,
    requests,
    users,
    durationSec,
    rampSec,
    thinkMs,
    auth: sanitizeAuthList(body.auth),
    cookies: sanitizeStorageState(body.storageState)?.cookies || [],
    locale: body.locale === 'id' ? 'id' : 'en',
  };
}

/* ---------------- Jobs ---------------- */

export const loadTestRunning = () => [...jobs.values()].some((j) => j.status === 'running');

/** Start a load test. `busy()` says whether something else that must not overlap is running. */
export function createLoadTest(body = {}, { busy } = {}) {
  if (loadTestRunning()) throw httpError(409, 'load_busy', {}, 'A load test is already running. Wait for it to finish or stop it.');
  if (busy?.()) throw httpError(409, 'load_perf_running', {}, 'A Lighthouse measurement is running: the two would skew each other. Wait for it to finish.');
  const plan = planFrom(body);
  const id = crypto.randomUUID();
  const job = {
    id,
    status: 'running',
    stop: null, // why it ended early: { code, params }
    createdAt: Date.now(),
    startedAt: Date.now(),
    finishedAt: null,
    plan,
    timeline: [], // one entry a second: { t, users, stats }
    endpoints: plan.requests.map(() => newStats()),
    active: 0,
    inFlight: 0,
    cancelled: false,
  };
  jobs.set(id, job);
  const done = [...jobs.values()].filter((j) => j.status !== 'running').sort((a, b) => a.createdAt - b.createdAt);
  while (jobs.size > MAX_KEPT && done.length) jobs.delete(done.shift().id);
  run(job).catch((err) => {
    console.error('[loadtest]', err);
    job.status = 'error';
    job.stop = { code: 'internal', params: {} };
    job.finishedAt = Date.now();
  });
  return loadSummary(job);
}

export function getLoadTest(id) {
  const j = jobs.get(String(id));
  if (!j) throw httpError(404, 'load_gone', {}, 'This load test no longer exists (results are kept for an hour).');
  return j;
}

export function cancelLoadTest(id) {
  const j = getLoadTest(id);
  if (j.status === 'running') j.cancelled = true;
  return loadSummary(j);
}

export function removeLoadTest(id) {
  const j = jobs.get(String(id));
  if (!j) return;
  j.cancelled = true;
  jobs.delete(j.id);
}

/* ---------------- Run ---------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());

function headersFor(plan, req) {
  const url = new URL(req.url);
  const cookies = plan.cookies.filter((c) => cookieMatches(c, url));
  const cred = credentialsFor(plan.auth, req.url);
  return {
    'user-agent': USER_AGENT,
    accept: req.method === 'GET' ? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' : 'application/json, text/plain, */*',
    'accept-language': plan.locale === 'id' ? 'id,en;q=0.5' : 'en;q=0.9',
    'accept-encoding': 'gzip, deflate, br',
    ...(cookies.length && { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') }),
    ...(cred && { authorization: `Basic ${Buffer.from(`${cred.username}:${cred.password}`).toString('base64')}` }),
    ...req.headers,
  };
}

/** One request; the time is until the whole (still compressed) body has arrived. Never throws. */
function send(req, headers, agent) {
  return new Promise((resolve) => {
    const started = performance.now();
    const mod = req.url.startsWith('https:') ? https : http;
    let settled = false;
    const done = (r) => {
      if (settled) return;
      settled = true;
      resolve({ ...r, ms: performance.now() - started });
    };
    const body = req.body ? Buffer.from(req.body) : null;
    const r = mod.request(req.url, { method: req.method, headers: body ? { ...headers, 'content-length': body.length } : headers, agent, rejectUnauthorized: false }, (res) => {
      let bytes = 0;
      res.on('data', (chunk) => (bytes += chunk.length));
      res.on('end', () => done({ status: res.statusCode, bytes }));
      res.on('error', (err) => done({ error: describeError(err) }));
    });
    r.setTimeout(LOAD_LIMITS.timeoutMs, () => r.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    r.on('error', (err) => done({ error: describeError(err) }));
    r.end(body || undefined);
  });
}

async function run(job) {
  const { plan } = job;
  const agents = {
    'http:': new http.Agent({ keepAlive: true, maxSockets: plan.users }),
    'https:': new https.Agent({ keepAlive: true, maxSockets: plan.users, rejectUnauthorized: false }),
  };
  const headers = plan.requests.map((r) => headersFor(plan, r));
  const startedAt = performance.now();
  const endAt = startedAt + plan.durationSec * 1000;
  let second = newStats();
  let stopping = false;
  let stopped;
  const whenStopped = new Promise((r) => (stopped = r));
  const nap = (ms) => Promise.race([sleep(ms), whenStopped]); // a wait that the end of the test cuts short

  const user = async (i) => {
    await nap(plan.users > 1 ? (i * plan.rampSec * 1000) / plan.users : 0);
    if (stopping) return;
    job.active++;
    let k = i % plan.requests.length; // users start on different URLs, so every URL gets load at once
    while (!stopping && performance.now() < endAt) {
      const req = plan.requests[k];
      job.inFlight++;
      const res = await send(req, headers[k], agents[new URL(req.url).protocol]);
      job.inFlight--;
      if (stopping) break; // cut off by the end of the test: not a real answer
      record(second, res);
      record(job.endpoints[k], res);
      k = (k + 1) % plan.requests.length;
      if (plan.thinkMs) await nap(plan.thinkMs * (0.5 + Math.random())); // ± 50 %, so users do not move in step
    }
    job.active--;
  };

  const tick = setInterval(() => {
    const t = job.timeline.length + 1;
    job.timeline.push({ t, users: job.active, stats: second });
    second = newStats();
    const reason = job.cancelled ? { code: 'cancelled', params: {} } : stopReason(job.timeline.slice(-WINDOW_SEC), { elapsedSec: t, inFlight: job.inFlight });
    if (reason || performance.now() >= endAt) {
      stopping = true;
      if (reason) job.stop = reason;
      stopped();
    }
  }, 1000);

  const users = Array.from({ length: plan.users }, (_, i) => user(i));
  // Requests still open when the test ends are not waited for: closing the sockets ends them.
  await whenStopped;
  clearInterval(tick);
  for (const a of Object.values(agents)) a.destroy();
  await Promise.all(users);
  job.durationMs = Math.min(performance.now(), endAt) - startedAt;
  job.status = job.stop?.code === 'cancelled' ? 'cancelled' : job.stop ? 'stopped' : 'done';
  job.finishedAt = Date.now();
}

/* ---------------- Views ---------------- */

const maskHeaders = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, SENSITIVE_HEADER.test(k) ? '•••' : v]));

function seconds(j) {
  return (j.status === 'running' ? j.timeline.length : (j.durationMs ?? j.timeline.length * 1000) / 1000) || 0;
}

/** Signs that a firewall or CDN, not the site, answered: many 403 / 429 / 503. */
function hints(total) {
  const out = [];
  const n = (c) => total.codes[c] || 0;
  if (n('403') + n('429') > total.count * 0.05) out.push('blocked');
  if (n('503') > total.count * 0.05) out.push('unavailable');
  return out;
}

export function loadSummary(j) {
  const total = mergeStats(j.endpoints);
  const secs = seconds(j);
  return {
    id: j.id,
    status: j.status,
    stop: j.stop,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    expiresAt: j.finishedAt ? j.finishedAt + KEEP_MS : null,
    elapsedSec: j.status === 'running' ? Math.round((Date.now() - j.startedAt) / 1000) : Math.round(secs),
    origin: j.plan.origin,
    config: {
      users: j.plan.users,
      durationSec: j.plan.durationSec,
      rampSec: j.plan.rampSec,
      thinkMs: j.plan.thinkMs,
      requests: j.plan.requests.map((r) => ({ method: r.method, url: r.url, headers: maskHeaders(r.headers), body: r.body.slice(0, 500) })),
    },
    active: j.active,
    limits: LOAD_LIMITS,
    total: statsView(total, secs),
    hints: hints(total),
    endpoints: j.endpoints.map((s, i) => ({ i, method: j.plan.requests[i].method, url: j.plan.requests[i].url, ...statsView(s, secs) })),
    timeline: j.timeline.map((w) => ({ t: w.t, users: w.users, requests: w.stats.count, errors: w.stats.errors, p50: percentile(w.stats, 0.5), p95: percentile(w.stats, 0.95) })),
  };
}

export function listLoadTests() {
  return [...jobs.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((j) => {
      const total = mergeStats(j.endpoints);
      return { id: j.id, status: j.status, stop: j.stop?.code || null, createdAt: j.createdAt, origin: j.plan.origin, users: j.plan.users, durationSec: j.plan.durationSec, requests: j.plan.requests.length, p95: percentile(total, 0.95), errorRate: total.count ? total.errors / total.count : 0 };
    });
}

/* ---------------- CSV ---------------- */

const csv = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;

export function loadFileStem(j) {
  const host = new URL(j.plan.origin).hostname.replace(/[^a-z0-9.-]/gi, '_');
  const d = new Date(j.createdAt);
  const pad = (n) => String(n).padStart(2, '0');
  return `loadtest_${host}_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

/** Second by second: users, requests, errors, p50 and p95. */
export function timelineCsv(j) {
  const rows = [['second', 'users', 'requests', 'errors', 'p50_ms', 'p95_ms']];
  for (const w of loadSummary(j).timeline) rows.push([w.t, w.users, w.requests, w.errors, w.p50 ?? '', w.p95 ?? '']);
  return rows.map((r) => r.map(csv).join(',')).join('\r\n') + '\r\n';
}

/** Per URL / API request, and a total row. */
export function endpointsCsv(j) {
  const s = loadSummary(j);
  const rows = [['method', 'url', 'requests', 'errors', 'error_rate_pct', 'rps', 'mean_ms', 'p50_ms', 'p90_ms', 'p95_ms', 'p99_ms', 'max_ms', 'status_codes']];
  const row = (method, url, v) => [method, url, v.requests, v.errors, (100 * v.errorRate).toFixed(1), v.rps === null ? '' : v.rps.toFixed(1), v.meanMs ?? '', v.p50 ?? '', v.p90 ?? '', v.p95 ?? '', v.p99 ?? '', v.maxMs ?? '', Object.entries(v.codes).map(([k, n]) => `${k}:${n}`).join(' ')];
  for (const e of s.endpoints) rows.push(row(e.method, e.url, e));
  rows.push(row('', 'TOTAL', s.total));
  return rows.map((r) => r.map(csv).join(',')).join('\r\n') + '\r\n';
}
