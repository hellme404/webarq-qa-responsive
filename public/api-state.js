/* API Testing module: the workspace of this browser and what it shares with the server.
 *
 * On the server, for every tester: collections, environments, globals (server/api-store.js).
 * Only in this browser: the current value of a variable (what a script set, and every secret), cookies,
 * the open tabs with their unsaved changes, and the history of sent requests. */

import { t } from './i18n.js';
import { serverFetch } from './dom.js';
import { lookup } from './api-model.js';

const KEY = 'wqa:api:';
const HISTORY_MAX = 100;

const read = (name, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(KEY + name)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (name, value) => {
  try {
    localStorage.setItem(KEY + name, JSON.stringify(value));
    return true;
  } catch {
    return false; // full, or a private window
  }
};

export const state = {
  loaded: false,
  error: null,
  collections: new Map(), // id → collection with its whole tree
  environments: [],
  globals: { id: 'globals', name: 'Globals', rev: 0, vars: [] },
  envId: read('env', ''),
  current: read('current', {}), // scope id → { name: value }
  jar: read('cookies', []),
  history: read('history', []),
  open: new Set(read('open', [])), // folders and collections shown open
  layout: read('layout', { side: 290, response: 45 }),
};

export const saveEnvChoice = () => write('env', state.envId);
export const saveOpen = () => write('open', [...state.open]);
export const saveLayout = () => write('layout', state.layout);
export const saveJar = () => write('cookies', state.jar);
const saveCurrent = () => write('current', state.current);
export const readTabs = () => read('tabs', null);
export const saveTabs = (tabs) => write('tabs', tabs);

/* ---------------- Server ---------------- */

export async function call(path, { method = 'GET', body, signal } = {}) {
  const res = await serverFetch(`/api/apitest${path}`, { method, signal, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  // The page is newer than the server: files are read again on every visit, the server only when it starts.
  if (res.status === 404 && !data.code) throw Object.assign(new Error(t('err.api_old_server')), { code: 'api_old_server', status: 404 });
  const key = `err.${data.code}`;
  const text = data.code && t(key, data.params) !== key ? t(key, data.params) : data.error || `HTTP ${res.status}`;
  throw Object.assign(new Error(text), { code: data.code, status: res.status });
}

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
export const changed = () => listeners.forEach((fn) => fn());

let loading = null;
/** Read what is new on the server. Resolves true when something changed. */
export function refresh() {
  loading ??= (async () => {
    try {
      const w = await call('');
      let news = !state.loaded || !!state.error;
      const gone = [...state.collections.keys()].filter((id) => !w.collections.some((c) => c.id === id));
      const stale = w.collections.filter((c) => state.collections.get(c.id)?.rev !== c.rev);
      const fresh = await Promise.all(stale.map((c) => call(`/collections/${c.id}`).catch(() => null)));
      for (const id of gone) state.collections.delete(id);
      for (const c of fresh) if (c && !(state.collections.get(c.id)?.rev > c.rev)) state.collections.set(c.id, c);
      const envs = JSON.stringify([w.environments, w.globals]);
      if (envs !== JSON.stringify([state.environments, state.globals])) news = true;
      state.environments = w.environments;
      state.globals = w.globals;
      if (state.envId && !w.environments.some((e) => e.id === state.envId)) state.envId = '';
      state.loaded = true;
      state.error = null;
      if (news || gone.length || stale.length) {
        changed();
        return true;
      }
      return false;
    } catch (err) {
      const first = state.error !== err.message;
      state.error = err.message;
      if (first) changed();
      return false;
    } finally {
      loading = null;
    }
  })();
  return loading;
}

/** Send a change; the answer holds the collection as it is now. */
export async function changeCollection(path, options) {
  const r = await call(`/collections${path}`, options);
  for (const c of [r.collection, r.target]) if (c) state.collections.set(c.id, c);
  changed();
  return r;
}

export async function deleteCollection(id) {
  await call(`/collections/${id}`, { method: 'DELETE' });
  state.collections.delete(id);
  delete state.current[id];
  saveCurrent();
  changed();
}

export async function saveEnvironment(id, body) {
  const { environment } = id ? await call(`/environments/${id}`, { method: 'PUT', body }) : await call('/environments', { method: 'POST', body });
  if (environment.id === 'globals') state.globals = environment;
  else state.environments = [...state.environments.filter((e) => e.id !== environment.id), environment].sort((a, b) => a.name.localeCompare(b.name));
  changed();
  return environment;
}

export async function deleteEnvironment(id) {
  await call(`/environments/${id}`, { method: 'DELETE' });
  state.environments = state.environments.filter((e) => e.id !== id);
  if (state.envId === id) (state.envId = ''), saveEnvChoice();
  delete state.current[id];
  saveCurrent();
  changed();
}

export const sortedCollections = () => [...state.collections.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

/* ---------------- Variables ---------------- */

export const environment = () => state.environments.find((e) => e.id === state.envId) || null;

/** The values a scope (an environment, the globals, a collection) has now: { name: value }. */
export function valuesOf(scope) {
  if (!scope) return {};
  const mine = state.current[scope.id] || {};
  const out = {};
  const off = new Set();
  for (const v of scope.vars) {
    if (!v.on) off.add(v.key);
    else if (Object.hasOwn(mine, v.key)) out[v.key] = mine[v.key];
    else if (!v.secret || v.value) out[v.key] = v.value;
  }
  for (const [k, v] of Object.entries(mine)) if (!off.has(k) && !Object.hasOwn(out, k)) out[k] = v;
  return out;
}

/** Set (or with null forget) the current value of a variable, in this browser only. */
export function setCurrent(scopeId, key, value) {
  const box = (state.current[scopeId] ??= {});
  if (value === null) delete box[key];
  else box[key] = value;
  if (!Object.keys(box).length) delete state.current[scopeId];
  saveCurrent();
}
export const currentOf = (scopeId) => state.current[scopeId] || {};

/** Names that are marked secret in one of the scopes in use: shown as dots. */
export const isSecret = (key, collection) => [environment(), collection, state.globals].some((s) => s?.vars.some((v) => v.key === key && v.secret));

/** The scopes of a request, nearest first. */
export const scopesFor = (collection, local = {}) => [
  { name: 'local', vars: local },
  { name: 'environment', vars: valuesOf(environment()) },
  { name: 'collection', vars: valuesOf(collection) },
  { name: 'globals', vars: valuesOf(state.globals) },
];
export const getterFor = (collection, local) => lookup(scopesFor(collection, local));

/** What a script changed. Returns the names it could not keep (no environment chosen). */
export function applyChanges(changes, collection, local) {
  const lost = [];
  for (const c of changes) {
    if (c.scope === 'local') {
      if (c.value === null) delete local[c.key];
      else local[c.key] = c.value;
      continue;
    }
    const id = c.scope === 'environment' ? state.envId : c.scope === 'collection' ? collection?.id : 'globals';
    if (!id) {
      if (c.value !== null) (local[c.key] = c.value), lost.push(c.key);
      continue;
    }
    setCurrent(id, c.key, c.value);
  }
  return lost;
}

/* ---------------- History ---------------- */

export function remember(entry) {
  if (JSON.stringify(entry).length > 100_000) entry = { ...entry, request: { ...entry.request, body: { ...entry.request.body, raw: '', mode: 'none' } } };
  state.history = [entry, ...state.history].slice(0, HISTORY_MAX);
  while (!write('history', state.history) && state.history.length) state.history = state.history.slice(0, Math.floor(state.history.length / 2));
}
export function forgetHistory(at) {
  state.history = at ? state.history.filter((h) => h.at !== at) : [];
  write('history', state.history);
}
