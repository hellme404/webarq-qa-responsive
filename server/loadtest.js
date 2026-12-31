/* Performa module, Load test: many simulated users send HTTP requests to one site at the same time,
 * for a few minutes, to see how the server, its cache and its CDN hold up: requests per second,
 * response times (p50 / p95 / p99), APDEX and errors, second by second and per step.
 *
 * Two ways to describe the load:
 *  - a list of URLs (pages by GET, API calls by POST): each user sends the next one of the list;
 *  - a scenario, as in JMeter: each user runs the steps in order, again and again (iterations), with
 *    its own cookies, steps done once per user (log in), ${variables} from CSV test data and from
 *    earlier responses (a CSRF token, an id), and checks on every response (assertions). See
 *    server/scenario.js.
 * How long: until the time is up, or a number of loops per user (JMeter's Loop Count: one pass over the
 * steps, or over the whole list), after which the test ends by itself.
 * Plain HTTP from this server (node:http with keep-alive), not browsers: a page is one request, its
 * images, scripts and API calls are not fetched unless they are steps. Redirects are followed only by
 * the steps that ask for it, and never to another site.
 *
 * The limits are fixed (LOAD_LIMITS), so that one tester cannot take down a shared staging server, and
 * the test stops by itself when most requests fail. A test for a set time also stops when responses get
 * very slow; one with loops goes on, so that every page gets its result (stopReason). One load test at a
 * time, and not while a Lighthouse measurement runs (the two would skew each other). A trial run
 * (tryLoadPlan: one user, one iteration, every request and response shown) checks a scenario first. */

import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { credentialsFor, sanitizeAuthList, sanitizeStorageState, normalizeUrl, CodedError } from './session.js';
import { describeError } from './probe.js';
import { isUnsafeLink } from './links.js';
import { createStore, keepMs } from './store.js';
import { createLog, decodeLines, encodeLines, findLines } from './load-log.js';
import {
  fill,
  refsOf,
  hasRefs,
  parseJsonPath,
  jsonPathValues,
  parseJsonCheck,
  valueText,
  parseStatusList,
  statusIn,
  parseCsv,
  newJar,
  storeCookies,
  cookieHeader,
  cookieValue,
  maskText,
  maskHeaders,
  maskResponseHeaders,
  shownValue,
  isVarName,
  isSecretName,
  runRegex,
  STEP_LIMITS,
  EXTRACT_FROM,
  ASSERT_TYPES,
  FUNCTIONS,
  MASK,
} from './scenario.js';

export const LOAD_LIMITS = Object.freeze({
  users: 200, // simulated users at the same time
  durationSec: 300, // length of one test
  rampSec: 120, // the longest ramp-up
  loops: 1000, // per user; durationSec still ends the test
  requests: 100, // URLs in a list
  steps: 20, // steps in a scenario
  writes: 10, // of which POST, PUT, PATCH or DELETE
  onceTries: 3, // times a user tries the steps done once (log in) before it stops: no locked accounts
  csvRows: 10_000, // rows of test data
  csvKb: 1024,
  stopErrorRate: 0.5, // stop when more than half of the requests of the last 5 s failed
  stopP95Ms: 10_000, // or, without loops, when p95 of the last 5 s is over 10 s
  timeoutMs: 60_000, // one request
  passP95Ms: 1000, // a test passes when p95 over the whole test is at most this, unless the tester sets another limit
  passErrorPct: 1, // and at most this share of the requests failed
});
export const LOAD_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const LIST_METHODS = ['GET', 'POST'];
const WINDOW_SEC = 5;
const MAX_BODY = 64 * 1024;
export const PLAN_BODY = 500; // characters of a request body shown with a result
const CAPTURE_MAX = 2 * 1024 * 1024; // response bytes kept for extractors, assertions and to look at
const DECODED_MAX = 8 * 1024 * 1024;
const REGEX_MAX = 1024 * 1024; // characters a regular expression reads
const SAMPLE_TEXT = 100_000; // characters of a response to look at
const SAMPLE_BODY = 10_000; // and of what was sent
const RESPONSES = 'responses.bin'; // of every request there was room for, next to the result (load-log.js)
const TRY_TIMEOUT_MS = 15_000;
const TRY_TOTAL_MS = 60_000;
const TRY_MAX = 3; // trial runs at the same time
const USER_AGENT = 'Mozilla/5.0 (compatible; WEBARQ-QA-LoadTest/1.0)';
const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
const API_ACCEPT = 'application/json, text/plain, */*';
const BLOCKED_HEADER = /^(host|content-length|connection|transfer-encoding|keep-alive|upgrade|te|trailer)$/i;
const REDIRECT = new Set([301, 302, 303, 307, 308]);
const TEXT_TYPE = /^(text\/|application\/(json|[\w.+-]*\+json|xml|[\w.+-]*\+xml|javascript|ecmascript|x-www-form-urlencoded)|image\/svg)/i;
const DEFAULT_APDEX = Object.freeze({ t: 500, f: 1500 }); // JMeter's defaults
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const inflate = promisify(zlib.inflate);
const inflateRaw = promisify(zlib.inflateRaw);
const brotli = promisify(zlib.brotliDecompress);

// Running tests in memory, finished ones on disk (server/store.js). Not saved: the staging password,
// cookies, CSV test data, the values of secret request headers, and passwords and tokens in bodies.
const store = createStore('loadtest', {
  entry: (j) => {
    const total = mergeStats(j.endpoints);
    const v = verdictOf(statsView(total, seconds(j)), j);
    return {
      id: j.id,
      status: j.status,
      stop: j.stop?.code || null,
      createdAt: j.createdAt,
      origin: j.plan.origin,
      mode: j.plan.mode,
      users: j.plan.users,
      durationSec: j.plan.durationSec,
      loops: j.plan.loops || null,
      requests: j.plan.steps.length,
      saved: j.saved || null,
      p95: percentile(total, 0.95),
      errorRate: total.count ? total.errors / total.count : 0,
      verdict: v ? (v.pass ? 'pass' : 'fail') : null,
      failed: v ? v.checks.filter((c) => !c.pass).map((c) => c.id) : [], // criteria not met
    };
  },
  toDisk: (j) => ({
    id: j.id,
    status: j.status,
    stop: j.stop,
    createdAt: j.createdAt,
    startedAt: j.startedAt,
    finishedAt: j.finishedAt,
    durationMs: j.durationMs,
    plan: planView(j.plan),
    saved: j.saved,
    form: j.form,
    timeline: j.timeline.map((w) => ({ t: w.t, users: w.users, stats: encodeStats(w.stats) })),
    endpoints: j.endpoints.map(encodeStats),
    iterations: j.iterations ? encodeStats(j.iterations) : null,
    log: encodeLines(j.log.lines),
    gaveUp: j.gaveUp,
    loopsDone: j.loopsDone,
    timeUp: j.timeUp,
  }),
  fromDisk: (data, dir) => {
    const plan = data.plan;
    // Results saved before scenarios had a list of requests instead of steps.
    const steps = plan.steps || (plan.requests || []).map((r) => ({ name: '', once: false, follow: false, extract: [], assert: [], ...r }));
    return {
      ...data,
      plan: { mode: 'list', onError: 'continue', criteria: {}, apdex: DEFAULT_APDEX, data: null, ...plan, steps, auth: [], cookies: [] },
      timeline: data.timeline.map((w) => ({ ...w, stats: decodeStats(w.stats) })),
      endpoints: data.endpoints.map(decodeStats),
      iterations: data.iterations ? decodeStats(data.iterations) : null,
      // Results saved before every request was listed hold a few of them, in full.
      log: data.log ? { lines: decodeLines(data.log) } : { lines: (data.samples || []).map((s) => ({ ...s, full: s })), few: true },
      responses: path.join(dir, RESPONSES),
      gaveUp: data.gaveUp || [],
      active: 0,
      inFlight: 0,
      cancelled: false,
    };
  },
});

const httpError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });

/* ---------------- Histogram (pure) ----------------
 * Response times in buckets 2 % apart, from 1 ms to over a minute: percentiles within 2 %, in a
 * fixed 560 counters however many requests are made. */

const GROWTH = 1.02;
const BUCKETS = Math.ceil(Math.log(120_000) / Math.log(GROWTH)) + 1;
const bucketOf = (ms) => (ms <= 1 ? 0 : Math.min(BUCKETS - 1, Math.ceil(Math.log(ms) / Math.log(GROWTH))));

export function newStats() {
  return { count: 0, errors: 0, sumMs: 0, sumSq: 0, minMs: null, maxMs: 0, bytes: 0, sent: 0, apdexS: 0, apdexT: 0, from: null, to: null, codes: {}, fails: {}, hist: new Uint32Array(BUCKETS) };
}

/** Count one response (or failure) in `s`. `fail` is why the request failed (a status code, a
 * network error, "assert:1", "extract:0"), null when it did not; left out, a network error or a
 * status from 400 up is a failure. With `apdex` ({ t, f } in ms) the APDEX counters are kept too, with
 * `at` (ms since the start of the test, when it ended) the time from the first request to the last. */
export function record(s, { ms, status, error, bytes = 0, sent = 0, fail }, apdex, at = null) {
  s.count++;
  if (at !== null) {
    s.from = Math.min(s.from ?? Infinity, Math.max(0, at - ms));
    s.to = Math.max(s.to ?? 0, at);
  }
  const code = error || String(status);
  s.codes[code] = (s.codes[code] || 0) + 1;
  const failed = fail === undefined ? error || (status >= 400 ? String(status) : null) : fail;
  if (failed) {
    s.errors++;
    s.fails[failed] = (s.fails[failed] || 0) + 1;
  }
  s.sent += sent;
  if (error) return;
  s.sumMs += ms;
  s.sumSq += ms * ms;
  s.minMs = s.minMs === null ? ms : Math.min(s.minMs, ms);
  s.maxMs = Math.max(s.maxMs, ms);
  s.bytes += bytes;
  s.hist[bucketOf(ms)]++;
  if (apdex && !failed) {
    if (ms <= apdex.t) s.apdexS++;
    else if (ms <= apdex.f) s.apdexT++;
  }
}

/** For saving: the histogram as [bucket, count] pairs of its non-empty buckets. */
export function encodeStats(s) {
  const hist = [];
  for (let i = 0; i < BUCKETS; i++) if (s.hist[i]) hist.push([i, s.hist[i]]);
  return { ...s, codes: { ...s.codes }, fails: { ...s.fails }, hist };
}

export function decodeStats(saved) {
  const hist = new Uint32Array(BUCKETS);
  for (const [i, v] of saved.hist || []) if (i >= 0 && i < BUCKETS) hist[i] = v;
  return { ...newStats(), ...saved, codes: { ...saved.codes }, fails: { ...saved.fails }, hist };
}

export function mergeStats(list) {
  const out = newStats();
  for (const s of list) {
    out.count += s.count;
    out.errors += s.errors;
    out.sumMs += s.sumMs;
    out.sumSq += s.sumSq;
    if (s.minMs !== null) out.minMs = out.minMs === null ? s.minMs : Math.min(out.minMs, s.minMs);
    out.maxMs = Math.max(out.maxMs, s.maxMs);
    out.bytes += s.bytes;
    out.sent += s.sent;
    out.apdexS += s.apdexS;
    out.apdexT += s.apdexT;
    if (s.from !== null) {
      out.from = Math.min(out.from ?? Infinity, s.from);
      out.to = Math.max(out.to ?? 0, s.to);
    }
    for (const [k, v] of Object.entries(s.codes)) out.codes[k] = (out.codes[k] || 0) + v;
    for (const [k, v] of Object.entries(s.fails)) out.fails[k] = (out.fails[k] || 0) + v;
    for (let i = 0; i < BUCKETS; i++) out.hist[i] += s.hist[i];
  }
  return out;
}

/** The response time (ms) that `p` (0..1) of the answered requests stayed under; null with no answer.
 * Which of a few answers that is, is rounded as JMeter does it (its share is a float: 0.9 is just under
 * 0.9, so the 90 % line of 5 answers is the 4th), so both tools show the same line for the same answers. */
export function percentile(s, p) {
  let total = 0;
  for (const v of s.hist) total += v;
  if (!total) return null;
  const target = Math.max(1, Math.round(Math.fround(p) * total));
  let seen = 0;
  for (let i = 0; i < BUCKETS; i++) {
    seen += s.hist[i];
    if (seen >= target) return Math.round(Math.min(GROWTH ** i, s.maxMs || Infinity));
  }
  return Math.round(s.maxMs);
}

/** What a tester reads: counts, error rate, response times, APDEX and throughput of a set of requests.
 * Throughput is, as in JMeter, over the time from its first request to its last answer; over `whole`
 * seconds (the test so far) where that was not kept. */
export function statsView(s, whole) {
  const seconds = s.to > s.from ? (s.to - s.from) / 1000 : whole;
  const answered = s.count - Object.entries(s.codes).filter(([k]) => !/^\d+$/.test(k)).reduce((a, [, v]) => a + v, 0);
  const mean = answered ? s.sumMs / answered : null;
  return {
    requests: s.count,
    errors: s.errors,
    errorRate: s.count ? s.errors / s.count : 0,
    rps: seconds > 0 ? s.count / seconds : null,
    meanMs: mean === null ? null : Math.round(mean),
    minMs: answered && s.minMs !== null ? Math.round(s.minMs) : null,
    p50: percentile(s, 0.5),
    p90: percentile(s, 0.9),
    p95: percentile(s, 0.95),
    p99: percentile(s, 0.99),
    maxMs: answered ? Math.round(s.maxMs) : null,
    stdMs: answered ? Math.round(Math.sqrt(Math.max(0, s.sumSq / answered - mean * mean))) : null,
    apdex: s.count ? Math.round((1000 * (s.apdexS + s.apdexT / 2)) / s.count) / 1000 : null,
    bytes: s.bytes,
    sent: s.sent,
    kbps: seconds > 0 ? s.bytes / 1024 / seconds : null,
    sentKbps: seconds > 0 ? s.sent / 1024 / seconds : null,
    codes: s.codes,
    fails: s.fails,
  };
}

/** Why the test should stop now, given the last few seconds of the timeline; null to go on.
 * With loops a slow site is no reason: the number of requests is fixed, every user waits for its answer
 * before the next one (so a slow site gets less load, not more), and the tester wants the time of every
 * page, the slow ones first of all. */
export function stopReason(window, { limits = LOAD_LIMITS, elapsedSec, inFlight, loops = null } = {}) {
  if (window.length < WINDOW_SEC) return null;
  const s = mergeStats(window.map((w) => w.stats));
  if (s.count >= 20 && s.errors / s.count > limits.stopErrorRate) return { code: 'error_rate', params: { rate: Math.round((100 * s.errors) / s.count) } };
  if (loops) return null;
  const p95 = percentile(s, 0.95);
  if (p95 !== null && p95 > limits.stopP95Ms) return { code: 'slow', params: { p95 } };
  if (!s.count && inFlight > 0 && elapsedSec >= 15) return { code: 'stalled', params: { s: WINDOW_SEC } };
  return null;
}

/** Pass or fail against the criteria saved with the test (p95 and error %; older tests can also have
 * an APDEX, or none at all: null). A test that stopped by itself fails. */
export function verdictOf(total, { status, plan }) {
  const c = plan.criteria || {};
  const checks = [];
  if (c.p95Ms != null) checks.push({ id: 'p95', limit: c.p95Ms, value: total.p95, pass: total.p95 !== null && total.p95 <= c.p95Ms });
  if (c.errorPct != null) {
    const v = total.requests ? Math.round(10_000 * total.errorRate) / 100 : null;
    checks.push({ id: 'errors', limit: c.errorPct, value: v, pass: v !== null && v <= c.errorPct });
  }
  if (c.apdex != null) checks.push({ id: 'apdex', limit: c.apdex, value: total.apdex, pass: total.apdex !== null && total.apdex >= c.apdex });
  if (!checks.length) return null;
  if (status === 'stopped' || status === 'error') checks.push({ id: 'stopped', pass: false });
  return { pass: checks.every((x) => x.pass), final: status !== 'running', complete: status === 'done', checks };
}

/* ---------------- Plan (validation) ---------------- */

const int = (v, def) => (v !== '' && v !== null && Number.isFinite(Number(v)) ? Math.round(Number(v)) : def);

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

/** The Content-Type a body most likely has: JSON, a form (a=1&b=2), or plain text. */
export function contentTypeFor(body) {
  if (/^\s*[[{]/.test(body)) return 'application/json';
  if (/^[\w.%[\]-]+=[^&]*(?:&[\w.%[\]-]+=[^&]*)*$/.test(body.trim())) return 'application/x-www-form-urlencoded';
  return 'text/plain';
}

function makeStep({ name = '', method, url, headers = {}, body = '', once = false, follow = false, extract = [], assert = [] }) {
  return {
    name,
    method,
    url,
    headers,
    body,
    once,
    follow,
    extract,
    assert,
    dynamic: { url: hasRefs(url), body: hasRefs(body), headers: Object.values(headers).some(hasRefs) },
    statusAssert: assert.some((a) => a.type === 'status'),
    needsBody: extract.some((x) => x.from === 'json' || x.from === 'regex') || assert.some((a) => a.type === 'text' || a.type === 'not_text' || a.type === 'json'),
  };
}

/** A list of URLs: GET pages and POST API calls, each sent in turn. */
function listPlan(body) {
  const list = Array.isArray(body.requests) ? body.requests : [];
  const steps = [];
  for (const raw of list) {
    const method = String(raw?.method || 'GET').toUpperCase();
    if (!LIST_METHODS.includes(method)) throw httpError(400, 'load_bad_method', { method }, `${method} is not supported in a list: use GET or POST, or a scenario.`);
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
    if (reqBody && !headers['content-type']) headers['content-type'] = contentTypeFor(reqBody);
    // A list has no variables: ${...} in it is sent as it is.
    steps.push({ ...makeStep({ method, url, headers, body: reqBody }), dynamic: { url: false, body: false, headers: false } });
  }
  if (!steps.length) throw httpError(400, 'load_no_requests', {}, 'Enter at least one URL.');
  if (steps.length > LOAD_LIMITS.requests) throw httpError(400, 'load_too_many_requests', { max: LOAD_LIMITS.requests, n: steps.length }, `At most ${LOAD_LIMITS.requests} URLs in one test.`);
  const origin = new URL(steps[0].url).origin;
  const other = steps.find((r) => new URL(r.url).origin !== origin);
  if (other) throw httpError(400, 'load_mixed_hosts', { origin, url: other.url }, `All URLs must be on ${origin}: one test puts load on one site.`);
  return { mode: 'list', origin, steps, onError: 'continue', data: null };
}

function dataFrom(raw) {
  const text = String(raw?.text ?? '');
  if (!text.trim()) return null;
  if (text.length > LOAD_LIMITS.csvKb * 1024) throw httpError(400, 'load_csv_too_big', { kb: LOAD_LIMITS.csvKb }, `Test data can be at most ${LOAD_LIMITS.csvKb} KB.`);
  const parsed = parseCsv(text, { maxRows: LOAD_LIMITS.csvRows });
  if (parsed.error) throw httpError(400, parsed.error.code, parsed.error.params, `The CSV file cannot be used (${parsed.error.code}).`);
  return { name: String(raw?.name || 'data.csv').slice(0, 100), mode: raw?.mode === 'iteration' ? 'iteration' : 'user', columns: parsed.columns, rows: parsed.rows, rowCount: parsed.rows.length };
}

/** One step of a scenario; `defined` are the variable names the scenario defines (CSV columns and
 * extractors). Errors name the step, so a tester knows where to look. */
function scenarioStep(raw, i, origin, defined) {
  const step = i + 1;
  const bad = (code, params, message) => httpError(400, code, { step, ...params }, `Step ${step}: ${message}`);
  const method = String(raw?.method || 'GET').toUpperCase();
  if (!LOAD_METHODS.includes(method)) throw bad('load_bad_method', { method }, `${method} is not supported.`);
  const url = String(raw?.url || '').trim();
  if (!url) throw bad('load_step_no_url', {}, 'enter a URL or a path such as /login.');
  const resolve = (u) => new URL(u.startsWith('/') ? origin + u : u);
  let a;
  let b;
  try {
    if (url.length > 2000 || !(url.startsWith('/') || /^https?:\/\//i.test(url))) throw new Error('bad');
    a = resolve(url.replace(/\$\{[^}]*\}/g, 'a'));
    b = resolve(url.replace(/\$\{[^}]*\}/g, 'zz.example'));
  } catch {
    throw bad('load_bad_url', { url: url.slice(0, 200) }, `not a valid URL or path: ${url.slice(0, 200)}`);
  }
  // A variable may change the path or the query, never the site.
  if (a.origin !== origin || b.origin !== origin) throw bad('load_mixed_hosts', { origin, url: url.slice(0, 200) }, `all steps must be on ${origin}.`);
  if (method === 'GET' && isUnsafeLink(a.href)) throw bad('load_unsafe_url', { url: url.slice(0, 200) }, `${url} looks like a logout, delete or cart link: it is not sent.`);
  const reqBody = method === 'GET' ? '' : String(raw?.body ?? '');
  if (reqBody.length > MAX_BODY) throw bad('load_body_too_big', { kb: MAX_BODY / 1024 }, `a request body can be at most ${MAX_BODY / 1024} KB.`);
  const headers = cleanHeaders(raw?.headers);
  if (reqBody && !headers['content-type']) headers['content-type'] = contentTypeFor(reqBody);

  const rawExtract = (Array.isArray(raw?.extract) ? raw.extract : []).filter((x) => x && (String(x.name ?? '').trim() || String(x.expr ?? '').trim()));
  if (rawExtract.length > STEP_LIMITS.extract) throw bad('load_too_many_extract', { max: STEP_LIMITS.extract }, `at most ${STEP_LIMITS.extract} values to take.`);
  const extract = rawExtract.map((x) => {
    const name = String(x.name ?? '').trim();
    if (!isVarName(name)) throw bad('load_bad_var_name', { name: name.slice(0, 40) }, `"${name.slice(0, 40)}" cannot be a variable name: letters, digits and _ only, starting with a letter.`);
    const from = String(x.from || '');
    if (!EXTRACT_FROM.includes(from)) throw bad('load_bad_extract', { name }, `${name}: take it from JSON, a regular expression, a header or a cookie.`);
    const expr = String(x.expr ?? '').trim();
    if (!expr || expr.length > STEP_LIMITS.pattern) throw bad('load_bad_extract', { name }, `${name}: enter what to take.`);
    const out = { name, from, expr, pick: x.pick === 'random' ? 'random' : 'first', fallback: String(x.fallback ?? '').slice(0, STEP_LIMITS.value) };
    if (from === 'json' && !(out.steps = parseJsonPath(expr))) throw bad('load_bad_json_path', { path: expr.slice(0, 100) }, `${expr} is not a JSON path such as $.data.token.`);
    if (from === 'regex') {
      try {
        new RegExp(expr);
      } catch {
        throw bad('load_bad_regex', { pattern: expr.slice(0, 100) }, `${expr} is not a valid regular expression.`);
      }
    }
    if ((from === 'header' || from === 'cookie') && !/^[\w.!#$%&'*+^`|~-]+$/.test(expr)) throw bad('load_bad_extract', { name }, `${name}: enter the name of a ${from}.`);
    return out;
  });

  const rawAssert = (Array.isArray(raw?.assert) ? raw.assert : []).filter((x) => x && String(x.value ?? '').trim());
  if (rawAssert.length > STEP_LIMITS.asserts) throw bad('load_too_many_asserts', { max: STEP_LIMITS.asserts }, `at most ${STEP_LIMITS.asserts} checks.`);
  const assert = rawAssert.map((x) => {
    const type = String(x.type || '');
    const value = String(x.value ?? '').trim().slice(0, STEP_LIMITS.value);
    if (!ASSERT_TYPES.includes(type)) throw bad('load_bad_assert', { value: value.slice(0, 100) }, `unknown check ${type}.`);
    const out = { type, value };
    if (type === 'status' && !(out.ranges = parseStatusList(value))) throw bad('load_bad_status', { value: value.slice(0, 100) }, `"${value}" is not a list of status codes such as 200, 302 or 2xx.`);
    if (type === 'json' && !(out.check = parseJsonCheck(value))) throw bad('load_bad_json_path', { path: value.slice(0, 100) }, `${value} is not a JSON check such as $.status = ok.`);
    if (type === 'max_ms') {
      out.ms = int(value, NaN);
      if (!(out.ms >= 1 && out.ms <= 120_000)) throw bad('load_bad_assert', { value: value.slice(0, 100) }, `"${value}" is not a time in milliseconds.`);
    }
    return out;
  });

  // Every ${name} must be a CSV column or a value taken by a step; every ${__fn()} one this tool knows.
  const texts = [url, reqBody, ...Object.values(headers), ...assert.map((x) => (x.type === 'json' ? (x.check.expected ?? '') : x.value)), ...extract.map((x) => x.fallback)];
  for (const text of texts) {
    const refs = refsOf(text);
    const fn = refs.functions.find((f) => !FUNCTIONS.includes(f));
    if (fn) throw bad('load_unknown_function', { name: fn }, `\${${fn}} is not a function this tool knows.`);
    const v = refs.vars.find((n) => !defined.has(n));
    if (v) throw bad('load_unknown_var', { name: v }, `\${${v}} is not defined: add a CSV column or take a value with that name in an earlier step.`);
  }
  const name = String(raw?.name ?? '').trim().slice(0, STEP_LIMITS.name);
  return makeStep({ name, method, url, headers, body: reqBody, once: raw?.once === true, follow: raw?.follow === true, extract, assert });
}

/** A scenario: steps in order, each user again and again, with variables, checks and test data. */
function scenarioPlan(body) {
  const raws = body.steps;
  if (!raws.length) throw httpError(400, 'load_no_steps', {}, 'Add at least one step.');
  if (raws.length > LOAD_LIMITS.steps) throw httpError(400, 'load_too_many_steps', { max: LOAD_LIMITS.steps }, `At most ${LOAD_LIMITS.steps} steps in a scenario.`);
  let origin = null;
  const site = String(body.origin ?? '').trim() || raws.map((r) => String(r?.url ?? '').trim()).find((u) => /^https?:\/\//i.test(u)) || '';
  try {
    if (site) origin = new URL(normalizeUrl(site.replace(/\$\{[^}]*\}/g, 'x'))).origin;
  } catch {
    throw httpError(400, 'load_bad_url', { url: site.slice(0, 200) }, `Not a valid URL: ${site.slice(0, 200)}`);
  }
  if (!origin) throw httpError(400, 'load_no_origin', {}, 'Enter the site, such as https://staging.example.com.');
  const data = body.data ? dataFrom(body.data) : null;
  const defined = new Set(data?.columns || []);
  for (const raw of raws) for (const x of Array.isArray(raw?.extract) ? raw.extract : []) if (isVarName(String(x?.name ?? '').trim())) defined.add(String(x.name).trim());
  const steps = raws.map((raw, i) => scenarioStep(raw, i, origin, defined));
  return { mode: 'scenario', origin, steps, onError: body.onError === 'continue' ? 'continue' : 'next', data };
}

/** The pass criteria the tester set, or the usual ones. Above the limits at which a test stops by
 * itself (p95, error rate) a criterion would mean nothing. */
function criteriaFrom(raw) {
  const num = (key, usual, lo, hi) => {
    const v = raw?.[key];
    if (v === null || v === undefined || v === '') return usual;
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw httpError(400, 'load_bad_criteria', { p95: LOAD_LIMITS.stopP95Ms / 1000, errors: 100 * LOAD_LIMITS.stopErrorRate }, `The pass criterion ${key} must be between ${lo} and ${hi}.`);
    return n;
  };
  return { p95Ms: num('p95Ms', LOAD_LIMITS.passP95Ms, 100, LOAD_LIMITS.stopP95Ms), errorPct: num('errorPct', LOAD_LIMITS.passErrorPct, 0, 100 * LOAD_LIMITS.stopErrorRate) };
}

/** The body of a POST /api/loadtest as a plan to run, or a CodedError a tester can act on. A trial
 * run (`trial`) needs no consent, and users and duration do not matter. */
export function planFrom(body = {}, { trial = false } = {}) {
  if (!trial && body.consent !== true) throw httpError(400, 'load_no_consent', {}, 'Confirm that you may put load on this server.');
  const plan = Array.isArray(body.steps) ? scenarioPlan(body) : listPlan(body);
  const writes = plan.steps.filter((s) => s.method !== 'GET').length;
  if (writes > LOAD_LIMITS.writes) throw httpError(400, 'load_too_many_writes', { max: LOAD_LIMITS.writes }, `At most ${LOAD_LIMITS.writes} POST, PUT, PATCH or DELETE requests in one test.`);

  const users = trial ? 1 : int(body.users, 10);
  if (users < 1 || users > LOAD_LIMITS.users) throw httpError(400, 'load_too_many_users', { max: LOAD_LIMITS.users }, `Between 1 and ${LOAD_LIMITS.users} users.`);
  const loops = trial || body.loops == null || body.loops === '' ? null : int(body.loops, 0);
  if (loops !== null && (loops < 1 || loops > LOAD_LIMITS.loops)) throw httpError(400, 'load_bad_loops', { max: LOAD_LIMITS.loops }, `Between 1 and ${LOAD_LIMITS.loops} loops.`);
  // With loops the test ends when every user has done them; the longest test stays the limit.
  const durationSec = trial ? 10 : loops ? LOAD_LIMITS.durationSec : int(body.durationSec, 60);
  if (durationSec < 10 || durationSec > LOAD_LIMITS.durationSec) throw httpError(400, 'load_bad_duration', { max: LOAD_LIMITS.durationSec }, `Between 10 and ${LOAD_LIMITS.durationSec} seconds.`);
  const rampSec = Math.max(0, Math.min(int(body.rampSec, 0), LOAD_LIMITS.rampSec, Math.floor(durationSec / 2)));
  const thinkMs = Math.max(0, Math.min(int(body.thinkMs, 1000), 10_000));
  return {
    ...plan,
    users,
    loops,
    durationSec,
    rampSec,
    thinkMs,
    criteria: criteriaFrom(body.criteria),
    apdex: DEFAULT_APDEX,
    auth: sanitizeAuthList(body.auth),
    cookies: sanitizeStorageState(body.storageState)?.cookies || [],
    locale: body.locale === 'id' ? 'id' : 'en',
  };
}

/** What is shown of a plan and saved: no logins, cookies or CSV values; secrets in headers and
 * bodies masked. */
function planView(plan) {
  return {
    mode: plan.mode,
    origin: plan.origin,
    users: plan.users,
    loops: plan.loops || null,
    durationSec: plan.durationSec,
    rampSec: plan.rampSec,
    thinkMs: plan.thinkMs,
    onError: plan.onError,
    criteria: plan.criteria,
    apdex: plan.apdex,
    locale: plan.locale,
    data: plan.data ? { name: plan.data.name, mode: plan.data.mode, columns: plan.data.columns, rowCount: plan.data.rowCount } : null,
    steps: plan.steps.map((s) => ({
      name: s.name,
      method: s.method,
      url: s.url,
      once: !!s.once,
      follow: !!s.follow,
      headers: maskHeaders(s.headers),
      body: maskText(String(s.body || '').slice(0, PLAN_BODY)),
      extract: (s.extract || []).map((x) => ({ name: x.name, from: x.from, expr: x.expr, pick: x.pick, fallback: x.fallback && isSecretName(x.name) ? MASK : x.fallback })),
      assert: (s.assert || []).map((x) => ({ type: x.type, value: x.value })),
    })),
  };
}

/* ---------------- Jobs ---------------- */

export const loadTestRunning = () => store.running().some((j) => j.status === 'running');

/** Start a load test. `busy()` says whether something else that must not overlap is running; `saved` is the
 * saved test it comes from and `form` the form as it was filled in, to open it again (load-plans.js). */
export function createLoadTest(body = {}, { busy, saved = null, form = null } = {}) {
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
    saved, // { id, project, name }
    form,
    timeline: [], // one entry a second: { t, users, stats }
    endpoints: plan.steps.map(() => newStats()),
    iterations: plan.mode === 'scenario' ? newStats() : null,
    log: createLog(plan.steps.length), // every request, to look at (load-log.js)
    dataCursor: 0,
    gaveUp: [], // numbers of the users that stopped: their steps "once" (log in) kept failing
    loopsDone: 0, // by all users together
    timeUp: false, // the longest test ended before every user had done its loops
    active: 0,
    inFlight: 0,
    cancelled: false,
  };
  store.start(job);
  run(job)
    .catch((err) => {
      console.error('[loadtest]', err);
      job.status = 'error';
      job.stop = { code: 'internal', params: {} };
      job.finishedAt = Date.now();
    })
    .then(() => saveResponses(job).catch((err) => console.error(`[loadtest] responses of ${job.id}:`, err.message)))
    .then(() => store.finish(job));
  return loadSummary(job);
}

export async function getLoadTest(id) {
  const j = await store.find(id);
  if (!j) throw httpError(404, 'load_gone', {}, 'This load test is no longer on the server: it was deleted or is past its keeping time.');
  return j;
}

export async function cancelLoadTest(id) {
  const j = await getLoadTest(id);
  if (j.status === 'running') j.cancelled = true;
  return loadSummary(j);
}

/** Delete a load test for good (a running one stops). */
export async function removeLoadTest(id) {
  const j = store.live.get(String(id));
  if (j) j.cancelled = true;
  await store.discard(id);
}

const hasResponse = (j) => (x, n) => !!(x.full || x.at || j.log.kept?.has(n));

/** The requests of a load test, a page at a time (see findLines). */
export const loadRequests = (j, query) => findLines(j.log.lines, query, hasResponse(j));

/** One request with what was sent, the response and the values taken from it. */
export async function loadSample(j, n) {
  const x = j.log.lines[Number(n)];
  if (!x || !hasResponse(j)(x, Number(n))) throw httpError(404, 'load_sample_gone', {}, 'The response of this request is not kept.');
  if (x.full) return x.full;
  if (j.log.kept) return sampleOf(j.plan, x, x.step, { ...j.log.kept.get(Number(n)) }, x.t);
  const [from, length] = x.at;
  const file = await fs.open(j.responses);
  try {
    const { buffer } = await file.read(Buffer.alloc(length), 0, length, from);
    return JSON.parse((await gunzip(buffer)).toString('utf8'));
  } finally {
    await file.close();
  }
}

/** The test is over: write the responses to disk, secrets masked, one after the other in one file. */
async function saveResponses(job) {
  const { lines, kept } = job.log;
  if (job.removed || !kept.size) return;
  const dir = store.dir(job.id);
  await fs.mkdir(dir, { recursive: true });
  const file = await fs.open(path.join(dir, RESPONSES), 'w');
  const places = [];
  try {
    let from = 0;
    for (const [n, r] of kept) {
      if (job.removed) return;
      const data = await gzip(JSON.stringify(await sampleOf(job.plan, lines[n], lines[n].step, { ...r }, lines[n].t)));
      await file.write(data);
      places.push([n, [from, data.length]]);
      from += data.length;
    }
  } finally {
    await file.close();
  }
  for (const [n, at] of places) lines[n].at = at;
}

/* ---------------- Run ---------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());
const newAgents = (n) => ({
  'http:': new http.Agent({ keepAlive: true, maxSockets: n }),
  'https:': new https.Agent({ keepAlive: true, maxSockets: n, rejectUnauthorized: false }),
});

/** A simulated user: its own cookies (from the shared login, then the site's) and variables. */
const newUser = (plan, i) => ({ num: i + 1, jar: newJar(plan.cookies), vars: {}, iteration: 0, setupDone: false });

/** Start the next iteration of a user: its row of test data ("user": the same row for good, such as
 * a test account; "iteration": the next row of the file each time, such as a search word). */
function nextIteration(plan, vu, cursor) {
  vu.iteration++;
  const d = plan.data;
  if (!d || (d.mode === 'user' && vu.iteration > 1)) return;
  const row = d.mode === 'user' ? d.rows[(vu.num - 1) % d.rows.length] : d.rows[cursor.dataCursor++ % d.rows.length];
  d.columns.forEach((c, i) => (vu.vars[c] = row[i] ?? ''));
}

function headersFor(plan, step, vu, url, ctx, method) {
  const cookie = cookieHeader(vu.jar, url);
  const cred = credentialsFor(plan.auth, url.href);
  const out = {
    'user-agent': USER_AGENT,
    accept: method === 'GET' ? HTML_ACCEPT : API_ACCEPT,
    'accept-language': plan.locale === 'id' ? 'id,en;q=0.5' : 'en;q=0.9',
    'accept-encoding': 'gzip, deflate, br',
    ...(cookie && { cookie }),
    ...(cred && { authorization: `Basic ${Buffer.from(`${cred.username}:${cred.password}`).toString('base64')}` }),
  };
  for (const [name, v] of Object.entries(step.headers)) {
    if (name === 'content-type' && method === 'GET' && step.method !== 'GET') continue; // after a redirect to GET
    out[name] = step.dynamic.headers && hasRefs(v) ? fill(v, vu.vars, ctx).replace(/[\r\n]/g, ' ') : v;
  }
  return out;
}

/** One request; the time is until the whole (still compressed) body has arrived. The body is kept
 * only when `capture(status)` says so. Never throws. */
function send({ method, url, headers, body }, agents, { timeoutMs, capture }) {
  return new Promise((resolve) => {
    const started = performance.now();
    const buf = body ? Buffer.from(body) : null;
    let sent = method.length + url.pathname.length + url.search.length + 12 + (buf ? buf.length + 20 : 0);
    for (const [k, v] of Object.entries(headers)) sent += k.length + String(v).length + 4;
    let settled = false;
    const done = (r) => {
      if (settled) return;
      settled = true;
      resolve({ sent, ...r, ms: performance.now() - started });
    };
    let req;
    try {
      req = (url.protocol === 'https:' ? https : http).request(url, { method, headers: buf ? { ...headers, 'content-length': buf.length } : headers, agent: agents[url.protocol], rejectUnauthorized: false }, (res) => {
        const keep = capture(res.statusCode);
        const chunks = [];
        let kept = 0;
        let truncated = false;
        let bytes = 12 + res.rawHeaders.reduce((a, s) => a + s.length + 2, 0);
        res.on('data', (chunk) => {
          bytes += chunk.length;
          if (!keep) return;
          if (kept < CAPTURE_MAX) {
            chunks.push(chunk);
            kept += chunk.length;
          } else truncated = true;
        });
        res.on('end', () => done({ status: res.statusCode, bytes, headers: res.headers, raw: keep ? Buffer.concat(chunks) : null, truncated }));
        res.on('error', (err) => done({ error: describeError(err) }));
      });
    } catch {
      return done({ error: 'bad_request', sent: 0 });
    }
    req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (err) => done({ error: describeError(err) }));
    req.end(buf || undefined);
  });
}

/** The kept body as text ({ text, binary?, undecodable? }), decompressed once; null when not kept. */
function bodyOf(r) {
  if (!r.raw) return Promise.resolve(null);
  r.decoded ??= (async () => {
    const type = String(r.headers?.['content-type'] || '');
    if (type && !TEXT_TYPE.test(type)) return { text: '', binary: true };
    const enc = String(r.headers?.['content-encoding'] || '').trim().toLowerCase();
    const opts = { maxOutputLength: DECODED_MAX, finishFlush: zlib.constants.Z_SYNC_FLUSH };
    try {
      let buf = r.raw;
      if (buf.length && (enc === 'gzip' || enc === 'x-gzip')) buf = await gunzip(buf, opts);
      else if (buf.length && enc === 'deflate') buf = await inflate(buf, opts).catch(() => inflateRaw(buf, opts));
      else if (buf.length && enc === 'br') buf = await brotli(buf, { maxOutputLength: DECODED_MAX, finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH });
      return { text: buf.toString('utf8') };
    } catch {
      return { text: '', undecodable: true };
    }
  })();
  return r.decoded;
}

const notSent = (error, url, method) => ({ error, fail: error, ms: 0, sent: 0, bytes: 0, url, notSent: true, hops: [], request: { method, url, headers: {}, body: '' } });

/** Send step `k` for user `vu`: fill in its variables, follow redirects if the step asks, keep the
 * cookies, take values and run the checks. The result says why it failed (`fail`), if it did. */
async function runStep(plan, vu, k, { agents, want = () => false, timeoutMs = LOAD_LIMITS.timeoutMs, trial = false }) {
  const step = plan.steps[k];
  const ctx = { user: vu.num, iteration: vu.iteration };
  const target = step.dynamic.url ? fill(step.url, vu.vars, ctx) : step.url;
  let url;
  try {
    url = new URL(target.startsWith('/') ? plan.origin + target : target);
  } catch {
    return notSent('bad_url', target, step.method);
  }
  if (url.origin !== plan.origin) return notSent('other_host', url.href, step.method);
  if (step.dynamic.url && step.method === 'GET' && isUnsafeLink(url.href)) return notSent('unsafe_url', url.href, step.method);
  let method = step.method;
  let body = step.dynamic.body ? fill(step.body, vu.vars, ctx) : step.body;
  const capture = (status) => trial || step.needsBody || step.assert.length > 0 || want(status);
  let headers = headersFor(plan, step, vu, url, ctx, method);
  const request = { method, url: url.href, headers, body };
  let res = await send({ method, url, headers, body }, agents, { timeoutMs, capture });
  let ms = res.ms;
  let bytes = res.bytes || 0;
  let sent = res.sent || 0;
  const hops = [];
  if (!res.error) storeCookies(vu.jar, res.headers['set-cookie'], url);
  while (step.follow && !res.error && REDIRECT.has(res.status) && res.headers.location && hops.length < 5) {
    let next;
    try {
      next = new URL(res.headers.location, url);
    } catch {
      break;
    }
    if (next.origin !== plan.origin) break; // never leaves the site
    hops.push({ status: res.status, url: url.href });
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method !== 'GET')) {
      method = 'GET'; // what browsers do
      body = '';
    }
    url = next;
    headers = headersFor(plan, step, vu, url, ctx, method);
    res = await send({ method, url, headers, body }, agents, { timeoutMs, capture });
    ms += res.ms;
    bytes += res.bytes || 0;
    sent += res.sent || 0;
    if (!res.error) storeCookies(vu.jar, res.headers['set-cookie'], url);
  }
  const r = { ...res, ms, bytes, sent, url: url.href, hops, request };
  if (res.error) return { ...r, fail: res.error };
  await evaluate(step, r, vu, url, ctx);
  return r;
}

const NO_JSON = Symbol('not JSON');

/** Take the step's values from the response (extractors), then run its checks (assertions).
 * Sets `r.fail` (null, a status code, "assert:i" or "extract:i") and `r.failDetail`. */
async function evaluate(step, r, vu, url, ctx) {
  const text = step.needsBody ? ((await bodyOf(r))?.text ?? '') : '';
  let json;
  const data = () => {
    if (json === undefined) {
      try {
        json = JSON.parse(text);
      } catch {
        json = NO_JSON;
      }
    }
    return json;
  };
  r.extracted = {};
  let extractFail = null;
  for (const [i, x] of step.extract.entries()) {
    let values = [];
    let timeout = false;
    if (x.from === 'json') values = data() === NO_JSON ? [] : jsonPathValues(json, x.steps);
    else if (x.from === 'regex') {
      const m = await runRegex({ source: x.expr, text: text.length > REGEX_MAX ? text.slice(0, REGEX_MAX) : text, all: x.pick === 'random' });
      values = m.matches;
      timeout = !!m.timeout;
    } else if (x.from === 'header') {
      const h = r.headers[x.expr.toLowerCase()];
      if (h !== undefined) values = [].concat(h);
    } else {
      const c = cookieValue(vu.jar, x.expr, url);
      if (c !== undefined) values = [c];
    }
    let v = values.length ? valueText(values[x.pick === 'random' ? Math.floor(Math.random() * values.length) : 0]) : undefined;
    if (v === undefined && x.fallback !== '') v = fill(x.fallback, vu.vars, ctx);
    if (v === undefined) {
      extractFail ??= { i, detail: { timeout, notJson: x.from === 'json' && json === NO_JSON } };
      continue;
    }
    vu.vars[x.name] = v.length > 10_000 ? v.slice(0, 10_000) : v;
    r.extracted[x.name] = vu.vars[x.name];
  }
  let assertFail = null;
  for (const [i, a] of step.assert.entries()) {
    let ok;
    let actual = null;
    if (a.type === 'status') {
      ok = statusIn(a.ranges, r.status);
      actual = r.status;
    } else if (a.type === 'text' || a.type === 'not_text') ok = text.includes(fill(a.value, vu.vars, ctx)) === (a.type === 'text');
    else if (a.type === 'json') {
      const values = data() === NO_JSON ? [] : jsonPathValues(json, a.check.steps);
      if (a.check.expected === undefined) ok = values.some((v) => v !== null);
      else {
        const want = fill(a.check.expected, vu.vars, ctx);
        ok = values.some((v) => valueText(v) === want);
      }
      actual = values.length ? valueText(values[0]).slice(0, 200) : null;
    } else {
      ok = r.ms <= a.ms;
      actual = Math.round(r.ms);
    }
    if (!ok) {
      assertFail = { i, detail: { actual, notJson: a.type === 'json' && json === NO_JSON } };
      break;
    }
  }
  const statusFail = !step.statusAssert && r.status >= 400 ? String(r.status) : null;
  r.fail = statusFail ?? (assertFail ? `assert:${assertFail.i}` : extractFail ? `extract:${extractFail.i}` : null);
  r.failDetail = statusFail ? null : (assertFail?.detail ?? extractFail?.detail ?? null);
}

const clipMask = (s, n) => maskText(String(s ?? '').slice(0, n + 200)).slice(0, n);

/** A request to look at: what was sent, what came back, values taken; secrets masked. `who`: the user and its loop. */
async function sampleOf(plan, who, k, r, t) {
  const decoded = await bodyOf(r);
  const req = r.request || {};
  return {
    t: Math.round(t * 10) / 10,
    user: who.user,
    iteration: who.iteration,
    step: k,
    ok: !r.fail,
    fail: r.fail || null,
    detail: r.failDetail || null,
    method: req.method,
    url: maskText(req.url || r.url || ''),
    finalUrl: r.hops?.length ? maskText(r.url) : null,
    hops: (r.hops || []).map((h) => ({ status: h.status, url: maskText(h.url) })),
    status: r.status ?? null,
    error: r.error || null,
    ms: r.notSent ? null : Math.round(r.ms),
    bytes: r.bytes || 0,
    request: { headers: maskHeaders(req.headers || {}), body: clipMask(req.body, SAMPLE_BODY) },
    response: r.headers
      ? {
          headers: maskResponseHeaders(r.headers),
          body: decoded ? clipMask(decoded.text, SAMPLE_TEXT) : null,
          binary: !!decoded?.binary,
          undecodable: !!decoded?.undecodable,
          truncated: !!r.truncated || (decoded?.text.length ?? 0) > SAMPLE_TEXT,
        }
      : null,
    vars: Object.fromEntries(Object.entries(r.extracted || {}).map(([name, v]) => [name, shownValue(name, v)])),
  };
}

async function run(job) {
  const { plan } = job;
  const agents = newAgents(plan.users);
  const startedAt = performance.now();
  const endAt = startedAt + plan.durationSec * 1000;
  const onceCount = plan.steps.filter((s) => s.once).length;
  let second = newStats();
  let peak = 0; // most users at work in this second: with few loops they come and go within one
  let stopping = false;
  let stopped;
  const whenStopped = new Promise((r) => (stopped = r));
  const nap = (ms) => Promise.race([sleep(ms), whenStopped]); // a wait that the end of the test cuts short
  const think = () => (plan.thinkMs ? nap(plan.thinkMs * (0.5 + Math.random())) : null); // ± 50 %, so users do not move in step
  const live = () => !stopping && performance.now() < endAt;
  const loops = plan.loops || Infinity;
  const last = plan.steps.length - 1;

  /** One request of a user, counted; null when the end of the test cut it off (not a real answer). */
  const request = async (vu, k) => {
    job.inFlight++;
    const r = await runStep(plan, vu, k, { agents, want: (status) => job.log.wants(k, status) });
    job.inFlight--;
    if (stopping) return null;
    record(second, r);
    record(job.endpoints[k], r, plan.apdex, performance.now() - startedAt);
    job.log.add({ t: Math.round((performance.now() - startedAt) / 100) / 10, user: vu.num, iteration: vu.iteration, step: k, fail: r.fail || null, status: r.status ?? null, ms: r.notSent ? null : Math.round(r.ms), bytes: r.bytes || 0 }, r);
    return r;
  };

  const user = async (i) => {
    await nap(plan.users > 1 ? (i * plan.rampSec * 1000) / plan.users : 0);
    if (stopping) return;
    peak = Math.max(peak, ++job.active);
    const vu = newUser(plan, i);
    if (plan.mode === 'list') {
      // Users start on different URLs, so every URL gets load at once. A loop is the whole list.
      for (let n = 0; n < loops * plan.steps.length && live(); n++) {
        if (n) await think();
        if (!live()) break;
        nextIteration(plan, vu, job);
        if (!(await request(vu, (i + n) % plan.steps.length))) break;
        if (n % plan.steps.length === last) job.loopsDone++;
      }
    } else {
      // An iteration: every step in order (steps "once" only until they all passed), as in JMeter.
      // A user whose steps "once" fail again and again stops: a wrong password sent for minutes
      // would lock the test account or get this server's address blocked.
      let tries = 0;
      while (live() && vu.iteration < loops) {
        nextIteration(plan, vu, job);
        let ms = 0;
        let failed = false;
        let onceOk = 0;
        let cut = false;
        for (let k = 0; k < plan.steps.length; k++) {
          const step = plan.steps[k];
          if (step.once && vu.setupDone) continue;
          const r = live() ? await request(vu, k) : null;
          if (!r) {
            cut = true;
            break;
          }
          ms += r.ms;
          if (r.fail) failed = true;
          else if (step.once) onceOk++;
          const over = k === last || (r.fail && plan.onError === 'next');
          if (!over || vu.iteration < loops) await think(); // no pause after the very last request
          if (over) break;
        }
        if (cut || stopping) break;
        if (onceOk === onceCount) vu.setupDone = true;
        record(job.iterations, { ms, status: 200, fail: failed ? 'fail' : null });
        job.loopsDone++;
        if (!vu.setupDone && ++tries >= LOAD_LIMITS.onceTries) {
          job.gaveUp.push(vu.num);
          break;
        }
      }
    }
    job.active--;
  };

  const tick = setInterval(() => {
    const t = job.timeline.length + 1;
    job.timeline.push({ t, users: peak, stats: second });
    second = newStats();
    peak = job.active;
    const reason = job.cancelled
      ? { code: 'cancelled', params: {} }
      : job.gaveUp.length === plan.users
        ? { code: 'gave_up', params: { n: plan.users, tries: LOAD_LIMITS.onceTries } } // no user left
        : stopReason(job.timeline.slice(-WINDOW_SEC), { elapsedSec: t, inFlight: job.inFlight, loops: plan.loops });
    if (reason || performance.now() >= endAt) {
      stopping = true;
      if (reason) job.stop = reason;
      else if (plan.loops) job.timeUp = true;
      stopped();
    }
  }, 1000);

  const users = Array.from({ length: plan.users }, (_, i) => user(i));
  if (plan.loops) {
    Promise.all(users).then(() => {
      if (stopping) return;
      stopping = true;
      if (second.count) job.timeline.push({ t: job.timeline.length + 1, users: peak, stats: second }); // the last, unfinished second
      if (job.gaveUp.length === plan.users) job.stop = { code: 'gave_up', params: { n: plan.users, tries: LOAD_LIMITS.onceTries } };
      stopped();
    }, stopped);
  }
  // Requests still open when the test ends are not waited for: closing the sockets ends them.
  await whenStopped;
  clearInterval(tick);
  for (const a of Object.values(agents)) a.destroy();
  await Promise.all(users);
  job.durationMs = Math.min(performance.now(), endAt) - startedAt;
  job.status = job.stop?.code === 'cancelled' ? 'cancelled' : job.stop ? 'stopped' : 'done';
  job.finishedAt = Date.now();
}

/* ---------------- Trial run ---------------- */

let trying = 0;

/** One user, one iteration, every request and response kept: to check a scenario (its values taken,
 * its checks, the test data) before putting load on the site. No consent needed: it is a handful of
 * requests, as a tester clicking through the site would send. */
export async function tryLoadPlan(body = {}) {
  const plan = planFrom(body, { trial: true });
  if (trying >= TRY_MAX) throw httpError(429, 'load_try_busy', {}, 'Other trial runs are going: try again in a few seconds.');
  trying++;
  const agents = newAgents(1);
  try {
    const vu = newUser(plan, 0);
    nextIteration(plan, vu, { dataCursor: 0 });
    const started = Date.now();
    const samples = [];
    let skip = null;
    for (let k = 0; k < plan.steps.length; k++) {
      if (!skip && Date.now() - started > TRY_TOTAL_MS) skip = 'time';
      if (skip) {
        samples.push({ step: k, skipped: skip });
        continue;
      }
      const r = await runStep(plan, vu, k, { agents, timeoutMs: TRY_TIMEOUT_MS, trial: true });
      samples.push({ ...(await sampleOf(plan, { user: vu.num, iteration: vu.iteration }, k, r, (Date.now() - started) / 1000)), n: samples.length });
      if (r.fail && plan.mode === 'scenario' && plan.onError === 'next') skip = 'failed';
    }
    return {
      origin: plan.origin,
      mode: plan.mode,
      config: planView(plan),
      samples,
      vars: Object.fromEntries(Object.entries(vu.vars).map(([name, v]) => [name, shownValue(name, v)])),
    };
  } finally {
    trying--;
    for (const a of Object.values(agents)) a.destroy();
  }
}

/* ---------------- Views ---------------- */

function seconds(j) {
  return (j.status === 'running' ? j.timeline.length : (j.durationMs ?? j.timeline.length * 1000) / 1000) || 0;
}

const labelOf = (s) => s.name || `${s.method} ${String(s.url).replace(/^https?:\/\/[^/]+/i, '') || '/'}`;

/** Signs that a firewall or CDN, not the site, answered: many 403 / 429 / 503. */
function hints(total) {
  const out = [];
  const n = (c) => total.codes[c] || 0;
  if (n('403') + n('429') > total.count * 0.05) out.push('blocked');
  if (n('503') > total.count * 0.05) out.push('unavailable');
  return out;
}

/** Errors by type and step, most frequent first (JMeter's "Errors" and "Top errors by sampler"). */
function errorRows(j, total) {
  const rows = [];
  j.endpoints.forEach((s, step) => {
    for (const [key, count] of Object.entries(s.fails)) rows.push({ step, key, count });
  });
  rows.sort((a, b) => b.count - a.count);
  return rows.slice(0, 50).map((r) => ({ ...r, ofErrors: total.errors ? r.count / total.errors : 0, ofAll: total.count ? r.count / total.count : 0 }));
}

export function loadSummary(j) {
  const total = mergeStats(j.endpoints);
  const secs = seconds(j);
  const tot = statsView(total, secs);
  const steps = j.plan.steps;
  return {
    id: j.id,
    status: j.status,
    stop: j.stop,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    expiresAt: j.finishedAt ? j.finishedAt + keepMs() : null,
    elapsedSec: j.status === 'running' ? Math.round((Date.now() - j.startedAt) / 1000) : Math.round(secs),
    origin: j.plan.origin,
    mode: j.plan.mode,
    saved: j.saved || null,
    config: planView(j.plan),
    active: j.active,
    loops: j.plan.loops ? { done: j.loopsDone || 0, total: j.plan.loops * j.plan.users, timeUp: !!j.timeUp } : null,
    limits: LOAD_LIMITS,
    total: tot,
    verdict: verdictOf(tot, j),
    hints: hints(total),
    gaveUp: { users: [...j.gaveUp].sort((a, b) => a - b), tries: LOAD_LIMITS.onceTries },
    endpoints: j.endpoints.map((s, i) => ({ i, name: labelOf(steps[i]), method: steps[i].method, url: steps[i].url, once: !!steps[i].once, ...statsView(s, secs) })),
    // An iteration is a run of the scenario, not a request: no bytes, status codes or APDEX of its own.
    iterations: j.iterations ? { ...statsView(j.iterations, secs), apdex: null, kbps: null, sentKbps: null, codes: {}, fails: {} } : null,
    errors: errorRows(j, total),
    // The requests themselves are asked for a page at a time (loadRequests).
    log: { lines: j.log.lines.length, responses: j.log.lines.reduce((n, x, i) => n + hasResponse(j)(x, i), 0), few: !!j.log.few },
    timeline: j.timeline.map((w) => ({ t: w.t, users: w.users, requests: w.stats.count, errors: w.stats.errors, p50: percentile(w.stats, 0.5), p95: percentile(w.stats, 0.95) })),
  };
}

/** Running and saved load tests, newest first. */
export function listLoadTests() {
  return store.lines();
}

/* ---------------- CSV ---------------- */

const csv = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
const csvText = (rows) => rows.map((r) => r.map(csv).join(',')).join('\r\n') + '\r\n';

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
  return csvText(rows);
}

/** Per step, a scenario iteration and the total, with the columns of JMeter's Aggregate Report
 * (then standard deviation, APDEX, method, URL and status codes). */
export function aggregateCsv(j) {
  const s = loadSummary(j);
  const rows = [['Label', '# Samples', 'Average', 'Median', '90% Line', '95% Line', '99% Line', 'Min', 'Maximum', 'Error %', 'Throughput', 'Received KB/sec', 'Sent KB/sec', 'Std. Dev.', 'Apdex', 'Method', 'URL', 'Status codes']];
  const fixed = (v, d) => (typeof v === 'number' ? v.toFixed(d) : '');
  const row = (label, v, method = '', url = '') => [label, v.requests, v.meanMs ?? '', v.p50 ?? '', v.p90 ?? '', v.p95 ?? '', v.p99 ?? '', v.minMs ?? '', v.maxMs ?? '', `${(100 * v.errorRate).toFixed(2)}%`, fixed(v.rps, 2), fixed(v.kbps, 2), fixed(v.sentKbps, 2), v.stdMs ?? '', fixed(v.apdex, 3), method, url, Object.entries(v.codes).map(([k, n]) => `${k}:${n}`).join(' ')];
  for (const e of s.endpoints) rows.push(row(e.name, e, e.method, e.url));
  if (s.iterations) rows.push(row('Scenario iteration', s.iterations));
  rows.push(row('TOTAL', s.total));
  return csvText(rows);
}

const NETWORK_EN = { timeout: 'Timeout', reset: 'Connection reset', refused: 'Connection refused', dns: 'Host not found', unreachable: 'Host unreachable', tls: 'TLS / certificate error', bad_response: 'Bad response', network: 'Network error', bad_url: 'Not a valid URL after filling in variables', other_host: 'URL left the site after filling in variables', unsafe_url: 'Logout / delete / cart link: not sent', bad_request: 'Request could not be sent' };
const ASSERT_EN = { status: 'status is', text: 'response contains', not_text: 'response does not contain', json: 'JSON', max_ms: 'time at most (ms)' };

/** An error type in words (English, as the other CSV files). */
function failText(step, key) {
  if (/^\d+$/.test(key)) return `HTTP ${key}`;
  let m;
  if ((m = /^assert:(\d+)$/.exec(key))) {
    const a = step.assert[+m[1]];
    return a ? `Check failed: ${ASSERT_EN[a.type]} ${a.value}` : key;
  }
  if ((m = /^extract:(\d+)$/.exec(key))) {
    const x = step.extract[+m[1]];
    return x ? `Nothing found for \${${x.name}} (${x.from} ${x.expr})` : key;
  }
  return NETWORK_EN[key] || key;
}

/** Every request that is listed, in the order they were answered. */
export function requestsCsv(j) {
  const rows = [['#', 'Second', 'User', 'Loop', 'Step', 'Method', 'URL', 'Status', 'Result', 'Error', 'Time ms', 'Bytes']];
  j.log.lines.forEach((x, n) => {
    const step = j.plan.steps[x.step];
    rows.push([n + 1, x.t, x.user, x.iteration, labelOf(step), step.method, step.url, x.status ?? '', x.fail ? 'failed' : 'ok', x.fail ? failText(step, x.fail) : '', x.ms ?? '', x.bytes || 0]);
  });
  return csvText(rows);
}

/** Errors by type and step: count, share of all errors, share of all requests. */
export function errorsCsv(j) {
  const s = loadSummary(j);
  const rows = [['Type of error', 'Step', 'Number of errors', '% in errors', '% in all samples']];
  for (const e of s.errors) rows.push([failText(j.plan.steps[e.step], e.key), s.endpoints[e.step].name, e.count, `${(100 * e.ofErrors).toFixed(2)}%`, `${(100 * e.ofAll).toFixed(2)}%`]);
  return csvText(rows);
}
