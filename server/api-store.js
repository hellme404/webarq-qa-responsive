/* API Testing module: collections and environments, one JSON file each in DATA_DIR/api/. They belong
 * to everyone who uses this server and stay until somebody deletes them (the 30 days of server/store.js
 * are for results only).
 *
 * A collection is a tree of folders and requests. Every change is one small operation on that tree, so
 * two testers can work in the same collection; only a request that somebody else saved in the meantime
 * is refused (api_conflict) instead of overwritten. Values of variables marked as secret are never
 * written: the browser of the tester keeps them. */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CodedError } from './session.js';
import { historySettings } from './store.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const API_LIMITS = Object.freeze({ items: 5000, depth: 12, collectionBytes: 30 * 1024 * 1024, rows: 500, text: 2 * 1024 * 1024, example: 512 * 1024 });
const METHOD = /^[A-Z][A-Z0-9_-]{0,19}$/;
const BODY_MODES = ['none', 'form', 'urlencoded', 'raw', 'file', 'graphql'];
const AUTH_TYPES = ['inherit', 'none', 'bearer', 'basic', 'apikey'];

const fail = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });
const gone = () => fail(404, 'api_gone', {}, 'This is no longer on the server: somebody deleted it.');

/* ---------------- Cleaning: only known fields, of the right kind, are kept ---------------- */

const str = (v, max = 10_000) => (v === null || v === undefined ? '' : String(v)).slice(0, max);
const title = (v, fallback) => str(v, 200).replace(/\s+/g, ' ').trim() || fallback;
const list = (v, max = API_LIMITS.rows) => (Array.isArray(v) ? v.slice(0, max) : []).filter((x) => x && typeof x === 'object');

function row(r) {
  const out = { on: r.on !== false, key: str(r.key, 1000), value: str(r.value, 200_000), desc: str(r.desc, 2000) };
  if (r.bare) out.bare = true;
  if (r.type === 'file') {
    out.type = 'file'; // the file itself stays with the tester: only its name is known here
    out.value = '';
    out.file = str(r.file, 300);
  }
  return out;
}

export function cleanVars(raw) {
  const seen = new Set();
  const out = [];
  for (const v of list(raw, 1000)) {
    const key = str(v.key, 200).trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ on: v.on !== false, key, value: v.secret ? '' : str(v.value, 200_000), secret: !!v.secret });
  }
  return out;
}

export function cleanAuth(raw, fallback = 'inherit') {
  const type = AUTH_TYPES.includes(raw?.type) ? raw.type : fallback;
  if (type === 'bearer') return { type, token: str(raw.token) };
  if (type === 'basic') return { type, username: str(raw.username), password: str(raw.password) };
  if (type === 'apikey') return { type, key: str(raw.key, 1000), value: str(raw.value), in: raw.in === 'query' ? 'query' : 'header' };
  return { type };
}

const cleanScripts = (s) => ({ pre: str(s?.pre, 200_000), test: str(s?.test, 200_000) });

function cleanBody(b) {
  return {
    mode: BODY_MODES.includes(b?.mode) ? b.mode : 'none',
    raw: str(b?.raw, API_LIMITS.text),
    lang: ['json', 'text', 'xml', 'html', 'javascript'].includes(b?.lang) ? b.lang : 'json',
    urlencoded: list(b?.urlencoded).map(row),
    form: list(b?.form).map(row),
    file: str(b?.file, 300),
    graphql: { query: str(b?.graphql?.query, API_LIMITS.text), variables: str(b?.graphql?.variables, API_LIMITS.text) },
  };
}

function cleanSettings(s) {
  const out = {};
  if (s?.follow === false) out.follow = false;
  if (s?.verifyTls === true) out.verifyTls = true;
  const ms = Math.round(Number(s?.timeoutMs));
  if (ms >= 100) out.timeoutMs = Math.min(ms, 300_000);
  return out;
}

function cleanExample(x) {
  return {
    id: crypto.randomUUID(),
    name: title(x.name, 'Example'),
    status: Math.min(Math.max(Math.round(Number(x.status)) || 0, 0), 999),
    statusText: str(x.statusText, 100),
    headers: (Array.isArray(x.headers) ? x.headers.slice(0, 200) : []).filter(Array.isArray).map(([k, v]) => [str(k, 300), str(v, 10_000)]),
    body: str(x.body, API_LIMITS.example),
    ms: Number(x.ms) > 0 ? Math.round(Number(x.ms)) : null,
  };
}

/** A folder or request as it is stored, with fresh ids when `fresh` (everything that is added). */
export function cleanItem(raw, { fresh = true, depth = 1, count = { n: 0 } } = {}) {
  if (!raw || typeof raw !== 'object') throw fail(400, 'api_bad_item', {}, 'Not a folder or a request.');
  if (depth > API_LIMITS.depth) throw fail(400, 'api_too_deep', { max: API_LIMITS.depth }, `Folders can be ${API_LIMITS.depth} levels deep.`);
  if (++count.n > API_LIMITS.items) throw fail(400, 'api_too_many', { max: API_LIMITS.items }, `A collection can hold ${API_LIMITS.items} requests and folders.`);
  const base = { id: fresh || !UUID.test(raw.id) ? crypto.randomUUID() : raw.id, rev: 1 };
  if (raw.type === 'folder') {
    return {
      ...base,
      type: 'folder',
      name: title(raw.name, 'New folder'),
      docs: str(raw.docs, 200_000),
      auth: cleanAuth(raw.auth),
      scripts: cleanScripts(raw.scripts),
      items: (Array.isArray(raw.items) ? raw.items : []).map((x) => cleanItem(x, { fresh, depth: depth + 1, count })),
    };
  }
  const method = str(raw.method, 20).toUpperCase();
  return {
    ...base,
    type: 'request',
    name: title(raw.name, 'New request'),
    docs: str(raw.docs, 200_000),
    method: METHOD.test(method) ? method : 'GET',
    url: str(raw.url, 20_000).trim(),
    params: list(raw.params).map(row),
    pathVars: list(raw.pathVars).map(row),
    headers: list(raw.headers).map(row),
    auth: cleanAuth(raw.auth),
    body: cleanBody(raw.body),
    scripts: cleanScripts(raw.scripts),
    settings: cleanSettings(raw.settings),
    examples: list(raw.examples, 100).map(cleanExample),
  };
}

/* ---------------- Files ---------------- */

const folder = (kind) => path.join(historySettings().root, 'api', kind);
const cache = { collections: null, environments: null };

/** All collections or environments, read from disk once. */
async function all(kind) {
  cache[kind] ??= (async () => {
    const map = new Map();
    for (const f of await fs.readdir(folder(kind)).catch(() => [])) {
      if (!f.endsWith('.json') || !(UUID.test(f.slice(0, -5)) || f === 'globals.json')) continue;
      try {
        const x = JSON.parse(await fs.readFile(path.join(folder(kind), f), 'utf8'));
        if (x?.id === f.slice(0, -5)) map.set(x.id, x);
      } catch (err) {
        console.error(`[api] ${kind}/${f}:`, err.message); // left on disk, to be repaired by hand
      }
    }
    return map;
  })();
  return cache[kind];
}

// One write at a time, in order: two changes right after each other never mix.
let queue = Promise.resolve();
const inTurn = (fn) => {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
};

async function write(kind, x) {
  const json = JSON.stringify(x);
  if (json.length > API_LIMITS.collectionBytes) throw fail(413, 'api_too_big', { max: API_LIMITS.collectionBytes / 1024 ** 2 }, 'This collection is too big.');
  await fs.mkdir(folder(kind), { recursive: true });
  const file = path.join(folder(kind), `${x.id}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, json);
  await fs.rename(tmp, file);
  (await all(kind)).set(x.id, x);
  return x;
}

/** Change a copy, save it, and only then let others see it. */
function change(kind, id, fn) {
  return inTurn(async () => {
    const now = (await all(kind)).get(String(id));
    if (!now) throw gone();
    const next = structuredClone(now);
    const extra = fn(next);
    next.rev++;
    next.updatedAt = Date.now();
    await write(kind, next);
    return { [kind.slice(0, -1)]: next, ...extra };
  });
}

/* ---------------- Collections ---------------- */

export async function workspace() {
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const envs = [...(await all('environments')).values()];
  return {
    collections: [...(await all('collections')).values()].sort(byName).map(({ id, name, rev }) => ({ id, name, rev })),
    environments: envs.filter((e) => e.id !== 'globals').sort(byName),
    globals: envs.find((e) => e.id === 'globals') || { id: 'globals', name: 'Globals', rev: 0, vars: [] },
  };
}

export async function getCollection(id) {
  const c = (await all('collections')).get(String(id));
  if (!c) throw gone();
  return c;
}

export function createCollection(raw = {}) {
  return inTurn(async () => {
    const now = Date.now();
    const count = { n: 0 };
    const c = {
      id: crypto.randomUUID(),
      rev: 1,
      name: title(raw?.name, 'New collection'),
      docs: str(raw?.docs, 200_000),
      auth: cleanAuth(raw?.auth, 'none'),
      scripts: cleanScripts(raw?.scripts),
      vars: cleanVars(raw?.vars),
      items: (Array.isArray(raw?.items) ? raw.items : []).map((x) => cleanItem(x, { count })),
      createdAt: now,
      updatedAt: now,
    };
    return { collection: await write('collections', c) };
  });
}

export const updateCollection = (id, raw = {}) =>
  change('collections', id, (c) => {
    if (raw.name !== undefined) c.name = title(raw.name, c.name);
    if (raw.docs !== undefined) c.docs = str(raw.docs, 200_000);
    if (raw.auth !== undefined) c.auth = cleanAuth(raw.auth, 'none');
    if (raw.scripts !== undefined) c.scripts = cleanScripts(raw.scripts);
    if (raw.vars !== undefined) c.vars = cleanVars(raw.vars);
  });

function remove(kind, id) {
  return inTurn(async () => {
    const map = await all(kind);
    if (!map.has(String(id))) return;
    await fs.rm(path.join(folder(kind), `${id}.json`), { force: true });
    map.delete(String(id));
  });
}
export const removeCollection = (id) => remove('collections', id);

/** Where an item is: { item, siblings, index, path } (path: the folders above it), or null. */
export function locate(items, id, above = []) {
  for (let i = 0; i < items.length; i++) {
    if (items[i].id === id) return { item: items[i], siblings: items, index: i, path: above };
    if (items[i].items) {
      const found = locate(items[i].items, id, [...above, items[i]]);
      if (found) return found;
    }
  }
  return null;
}

const countOf = (items) => items.reduce((n, x) => n + 1 + (x.items ? countOf(x.items) : 0), 0);
const heightOf = (x) => 1 + Math.max(0, ...(x.items || []).map(heightOf));

/** The list to put something in: the collection itself, or a folder in it. */
function target(c, parent) {
  if (!parent) return { items: c.items, depth: 0 };
  const at = locate(c.items, parent);
  if (at?.item.type !== 'folder') throw gone();
  return { items: at.item.items, depth: at.path.length + 1 };
}

const place = (items, index, item) => items.splice(Number.isInteger(index) ? Math.min(Math.max(index, 0), items.length) : items.length, 0, item);

function checkRoom(c, depth, item) {
  if (depth + heightOf(item) > API_LIMITS.depth) throw fail(400, 'api_too_deep', { max: API_LIMITS.depth }, `Folders can be ${API_LIMITS.depth} levels deep.`);
  if (countOf(c.items) + countOf([item]) > API_LIMITS.items) throw fail(400, 'api_too_many', { max: API_LIMITS.items }, `A collection can hold ${API_LIMITS.items} requests and folders.`);
}

export const addItem = (id, { parent = null, index, item } = {}) =>
  change('collections', id, (c) => {
    const to = target(c, parent);
    const clean = cleanItem(item);
    checkRoom(c, to.depth, clean);
    place(to.items, index, clean);
    return { itemId: clean.id };
  });

/** Save (a part of) an item. `base` is the version the tester started from. */
export const updateItem = (id, itemId, { item = {}, base, force } = {}) =>
  change('collections', id, (c) => {
    const at = locate(c.items, itemId);
    if (!at) throw gone();
    if (!force && Number.isInteger(base) && base !== at.item.rev) throw fail(409, 'api_conflict', { name: at.item.name }, 'Somebody else saved this in the meantime.');
    const { items, ...rest } = at.item;
    const next = cleanItem({ ...rest, ...item, type: at.item.type, items: [] }, { fresh: false });
    if (at.item.type === 'folder') next.items = items;
    next.id = at.item.id;
    next.rev = at.item.rev + 1;
    at.siblings[at.index] = next;
    return { itemId };
  });

export const removeItem = (id, itemId) =>
  change('collections', id, (c) => {
    const at = locate(c.items, itemId);
    if (at) at.siblings.splice(at.index, 1);
  });

/** Move an item to `index` of a folder (or of the collection), possibly in another collection. */
export async function moveItem(id, itemId, { parent = null, index, to = id } = {}) {
  if (to !== id) {
    const from = locate((await getCollection(id)).items, itemId);
    if (!from) throw gone();
    const added = await addItem(to, { parent, index, item: from.item });
    const { collection } = await removeItem(id, itemId);
    return { collection, target: added.collection, itemId: added.itemId };
  }
  return change('collections', id, (c) => {
    const at = locate(c.items, itemId);
    if (!at) throw gone();
    if (parent === itemId || (parent && locate(at.item.items || [], parent))) throw fail(400, 'api_into_itself', {}, 'A folder cannot be moved into itself.');
    const goal = target(c, parent);
    if (goal.depth + heightOf(at.item) > API_LIMITS.depth) throw fail(400, 'api_too_deep', { max: API_LIMITS.depth }, `Folders can be ${API_LIMITS.depth} levels deep.`);
    at.siblings.splice(at.index, 1);
    // The index counts the list as the tester sees it, with the item still in its old place.
    place(goal.items, goal.items === at.siblings && Number.isInteger(index) && index > at.index ? index - 1 : index, at.item);
    return { itemId };
  });
}

/* ---------------- Environments (and the globals, an environment that always exists) ---------------- */

export function createEnvironment(raw = {}) {
  return inTurn(async () => {
    const e = { id: crypto.randomUUID(), rev: 1, name: title(raw?.name, 'New environment'), vars: cleanVars(raw?.vars), updatedAt: Date.now() };
    return { environment: await write('environments', e) };
  });
}

export async function updateEnvironment(id, { name, vars, base, force } = {}) {
  if (id === 'globals' && !(await all('environments')).has('globals')) await inTurn(() => write('environments', { id: 'globals', rev: 0, name: 'Globals', vars: [], updatedAt: Date.now() }));
  return change('environments', id, (e) => {
    if (!force && Number.isInteger(base) && base !== e.rev) throw fail(409, 'api_conflict', { name: e.name }, 'Somebody else saved this in the meantime.');
    if (name !== undefined && id !== 'globals') e.name = title(name, e.name);
    if (vars !== undefined) e.vars = cleanVars(vars);
  });
}

export const removeEnvironment = (id) => remove('environments', id);
