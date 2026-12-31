/* Load tests saved to be run again: the form of the Load test tab (every URL with its method, headers,
 * body, values and checks, the users and loops, the limits to pass), under a name in a project, such as
 * a client or a site. One JSON file each in DATA_DIR/load-plans/. As with API collections they belong to
 * everyone who uses this server and stay until somebody deletes them; the 30 days of server/store.js
 * are for results only.
 *
 * Not written: passwords, tokens and the like (the browser of the tester keeps them, see
 * public/load-projects.js) and the CSV test data. A ${variable} is a reference, not a secret: it stays. */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CodedError } from './session.js';
import { historySettings } from './store.js';
import { LOAD_METHODS, PLAN_BODY } from './loadtest.js';
import { ASSERT_TYPES, EXTRACT_FROM, MASK, STEP_LIMITS, isSecretName, maskHeaders, maskText, onlyRefs } from './scenario.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PLAN_LIMITS = Object.freeze({ plans: 1000, steps: 100, params: 100, body: 256 * 1024, text: 20_000, bytes: 3 * 1024 * 1024, runs: 200 });
const NUMBERS = ['users', 'rampSec', 'loops', 'durationSec', 'pauseSec', 'passSec', 'passErrorPct'];

const fail = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });
const gone = () => fail(404, 'load_plan_gone', {}, 'This saved test is no longer on the server: somebody deleted it.');

/* ---------------- Cleaning: only known fields, of the right kind, without secrets ---------------- */

const str = (v, max = PLAN_LIMITS.text) => (v === null || v === undefined ? '' : String(v)).slice(0, max);
const title = (v) => str(v, 100).replace(/\s+/g, ' ').trim();
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []).filter((x) => x && typeof x === 'object');
const secret = (name, v) => (v && isSecretName(name) && !onlyRefs(v) ? MASK : v);

/** "Name: value" lines, the values of secret headers as •••. */
const headerLines = (text) =>
  str(text, PLAN_LIMITS.body)
    .split(/\r?\n/)
    .map((line) => {
      const i = line.indexOf(':');
      const value = line.slice(i + 1).trim();
      if (i < 1 || !value) return line;
      const name = line.slice(0, i).trim();
      return maskHeaders({ [name]: value })[name] === value ? line : `${line.slice(0, i)}: ${MASK}`;
    })
    .join('\n');

const cleanStep = (s) => ({
  name: str(s.name, STEP_LIMITS.name),
  method: LOAD_METHODS.includes(s.method) ? s.method : 'GET',
  url: maskText(str(s.url)),
  once: s.once === true,
  follow: s.follow === true,
  params: list(s.params, PLAN_LIMITS.params).map((p) => ({ name: str(p.name, 1000), value: secret(p.name, str(p.value)) })),
  headers: headerLines(s.headers),
  body: maskText(str(s.body, PLAN_LIMITS.body)),
  extract: list(s.extract, STEP_LIMITS.extract).map((x) => ({
    name: str(x.name, 40),
    from: EXTRACT_FROM.includes(x.from) ? x.from : EXTRACT_FROM[0],
    expr: str(x.expr, STEP_LIMITS.pattern),
    pick: x.pick === 'random' ? 'random' : 'first',
    fallback: secret(x.name, str(x.fallback, STEP_LIMITS.value)),
  })),
  assert: list(s.assert, STEP_LIMITS.asserts).map((x) => ({ type: ASSERT_TYPES.includes(x.type) ? x.type : ASSERT_TYPES[0], value: str(x.value, STEP_LIMITS.value) })),
});

/** The form as it is saved. What is not filled in yet may stay so: the test is only checked when it starts. */
export function cleanForm(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const out = { v: 2, kind: f.kind === 'list' ? 'list' : 'requests', infinite: f.infinite === true };
  for (const key of NUMBERS) if (String(f[key] ?? '').trim() !== '' && Number.isFinite(Number(f[key]))) out[key] = Number(f[key]);
  out.urls = str(f.urls, 200_000).split(/\r?\n/).map(maskText).join('\n');
  out.sitemap = maskText(str(f.sitemap, 2000));
  const sc = f.scenario && typeof f.scenario === 'object' ? f.scenario : {};
  out.scenario = {
    onError: sc.onError === 'next' ? 'next' : 'continue',
    dataMode: sc.dataMode === 'iteration' ? 'iteration' : 'user',
    dataName: str(sc.dataName, 100),
    steps: list(sc.steps, PLAN_LIMITS.steps).map(cleanStep),
  };
  if (!urlsOf(out).length) throw fail(400, 'load_plan_empty', {}, 'Fill in at least one URL first.');
  return out;
}

const urlsOf = (form) => (form.kind === 'list' ? form.urls.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#')) : form.scenario.steps.map((s) => s.url.trim()).filter(Boolean));

/* ---------------- The form of a result ---------------- */

/** The form a run was started with, to be kept with its result; null when it cannot be. */
export function formToKeep(raw) {
  try {
    const form = raw ? cleanForm(raw) : null;
    return form && JSON.stringify(form).length <= PLAN_LIMITS.bytes ? form : null;
  } catch {
    return null; // never a reason not to run the test
  }
}

/** The form of a result: { form, cut }. Results from before the form was kept only have what was sent,
 * with long bodies cut off: `cut` has the numbers of those requests. */
export function formOfRun(j) {
  if (j.form) return { form: j.form, cut: [] };
  const { plan } = j;
  const list = plan.mode === 'list' && plan.steps.every((s) => s.method === 'GET');
  const lines = (headers) => Object.entries(headers || {}).map(([k, v]) => `${k}: ${v}`).join('\n');
  const form = cleanForm({
    kind: list ? 'list' : 'requests',
    users: plan.users,
    rampSec: plan.rampSec,
    infinite: !plan.loops,
    ...(plan.loops ? { loops: plan.loops } : { durationSec: plan.durationSec }),
    pauseSec: plan.thinkMs / 1000,
    passSec: plan.criteria?.p95Ms / 1000,
    passErrorPct: plan.criteria?.errorPct,
    urls: list ? plan.steps.map((s) => s.url).join('\n') : '',
    scenario: { onError: plan.onError, dataMode: plan.data?.mode, dataName: plan.data?.name, steps: list ? [] : plan.steps.map((s) => ({ ...s, headers: lines(s.headers) })) },
  });
  return { form, cut: list ? [] : plan.steps.flatMap((s, i) => (String(s.body || '').length >= PLAN_BODY ? [i + 1] : [])) };
}

/* ---------------- Files ---------------- */

const folder = () => path.join(historySettings().root, 'load-plans');
const fileOf = (id) => path.join(folder(), `${id}.json`);
let cache = null;

/** All saved tests, read from disk once. */
function all() {
  cache ??= (async () => {
    const map = new Map();
    for (const f of await fs.readdir(folder()).catch(() => [])) {
      if (!f.endsWith('.json') || !UUID.test(f.slice(0, -5))) continue;
      try {
        const p = JSON.parse(await fs.readFile(path.join(folder(), f), 'utf8'));
        if (p?.id === f.slice(0, -5) && p.form) map.set(p.id, p);
      } catch (err) {
        console.error(`[load-plans] ${f}:`, err.message); // left on disk, to be repaired by hand
      }
    }
    return map;
  })();
  return cache;
}

// One write at a time, in order: two changes right after each other never mix.
let queue = Promise.resolve();
const inTurn = (fn) => {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
};

async function write(p) {
  const json = JSON.stringify(p, null, 1);
  if (json.length > PLAN_LIMITS.bytes) throw fail(413, 'load_plan_too_big', { max: PLAN_LIMITS.bytes / 1024 ** 2 }, 'This test is too big to save.');
  await fs.mkdir(folder(), { recursive: true });
  const tmp = `${fileOf(p.id)}.${process.pid}.tmp`;
  await fs.writeFile(tmp, json);
  await fs.rename(tmp, fileOf(p.id));
  (await all()).set(p.id, p);
  return p;
}

/* ---------------- Saved tests ---------------- */

/** By project, then by name, without the requests themselves. */
export async function listPlans() {
  const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return [...(await all()).values()]
    .sort((a, b) => compare(a.project, b.project) || compare(a.name, b.name))
    .map(({ id, project, name, rev, form, runs, updatedAt }) => ({
      id,
      project,
      name,
      rev,
      runs,
      updatedAt,
      first: urlsOf(form)[0],
      requests: urlsOf(form).length,
      users: form.users ?? null,
      loops: form.infinite ? null : (form.loops ?? null),
      durationSec: form.durationSec ?? null,
    }));
}

export async function getPlan(id) {
  const p = (await all()).get(String(id));
  if (!p) throw gone();
  return p;
}

/** What a run remembers of the saved test it came from; null when there is none (any more). */
export async function planLabel(id) {
  const p = id ? (await all()).get(String(id)) : null;
  return p ? { id: p.id, project: p.project, name: p.name } : null;
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
function labelled(map, { project, name }, own = null) {
  const label = { project: title(project), name: title(name) };
  if (!label.project || !label.name) throw fail(400, 'load_plan_no_name', {}, 'Fill in the project and a name.');
  // "client a" joins the project "Client A" instead of starting a second one.
  label.project = [...map.values()].find((p) => p.id !== own && same(p.project, label.project))?.project || label.project;
  for (const p of map.values()) if (p.id !== own && same(p.project, label.project) && same(p.name, label.name)) throw fail(409, 'load_plan_exists', label, `${label.project} already has a test with this name.`);
  return label;
}

/** `run`: the result this was saved from; it is listed with the project from then on. */
const withRun = (runs, run) => (UUID.test(String(run)) && !runs.includes(run) ? [...runs, run].slice(-PLAN_LIMITS.runs) : runs);

export function createPlan({ project, name, form, run } = {}) {
  return inTurn(async () => {
    const map = await all();
    if (map.size >= PLAN_LIMITS.plans) throw fail(400, 'load_plan_too_many', { max: PLAN_LIMITS.plans }, `At most ${PLAN_LIMITS.plans} saved tests.`);
    const label = labelled(map, { project, name });
    const now = Date.now();
    return write({ id: crypto.randomUUID(), rev: 1, ...label, form: cleanForm(form), runs: withRun([], run), createdAt: now, updatedAt: now });
  });
}

/** Change its name, project or form. `base` is the version the tester started from. */
export function updatePlan(id, { project, name, form, run, base, force } = {}) {
  return inTurn(async () => {
    const map = await all();
    const now = map.get(String(id));
    if (!now) throw gone();
    if (form && !force && base !== now.rev) throw fail(409, 'load_plan_conflict', { name: now.name }, 'Somebody else saved this test in the meantime.');
    const label = labelled(map, { project: project ?? now.project, name: name ?? now.name }, now.id);
    return write({ ...now, ...label, ...(form && { form: cleanForm(form), rev: now.rev + 1 }), runs: withRun(now.runs, run), updatedAt: Date.now() });
  });
}

export function removePlan(id) {
  return inTurn(async () => {
    const map = await all();
    if (!map.has(String(id))) return;
    await fs.rm(fileOf(id), { force: true });
    map.delete(String(id));
  });
}
