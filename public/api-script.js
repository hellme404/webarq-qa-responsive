/* API Testing module: runs the pre-request and test scripts of a request, written for Postman's `pm`.
 *
 * A collection is shared (or comes from somebody else's Postman), so its scripts are not trusted: they
 * run in a worker inside a sandboxed frame with an origin of its own. They cannot reach this page, its
 * saved logins or the network; only pm.sendRequest goes out, through the server like any other request.
 * A script that never ends is stopped. */

/** The world a script sees. Runs in the worker, as text: it may use nothing from outside itself. */
export function scriptWorld(scope) {
  const post = (m) => scope.postMessage(m);
  let pending = 0;
  let mainDone = false;
  const waiting = new Map();
  let seq = 0;
  const show = (v) => {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (typeof v === 'function') return '[function]';
    try {
      return JSON.stringify(v) ?? String(v);
    } catch {
      return String(v);
    }
  };
  const short = (v) => (show(v).length > 200 ? `${show(v).slice(0, 200)}…` : show(v));

  /* ---- pm.expect: the part of Chai that Postman scripts use ---- */
  class AssertionError extends Error {
    constructor(m) {
      super(m);
      this.name = 'AssertionError';
    }
  }
  const same = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
  };
  const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : v instanceof RegExp ? 'regexp' : v instanceof Date ? 'date' : typeof v);
  function expect(value, message) {
    const f = { not: false, deep: false, any: false, nested: false, len: false };
    const check = (ok, text, negative) => {
      if (!!ok === f.not) throw new AssertionError((message ? `${message}: ` : '') + (f.not ? negative || text.replace(' to ', ' not to ') : text));
      return chain;
    };
    const eq = (x) => (f.deep ? same(value, x) : value === x);
    const size = () => (value?.length ?? value?.size ?? (value && typeof value === 'object' ? Object.keys(value).length : undefined));
    const number = (test, text) => (n) => {
      const v = f.len ? size() : value;
      return check(typeof v === 'number' && test(v, n), `expected ${short(v)} to be ${text} ${n}`);
    };
    const include = (x) => {
      const has = typeof value === 'string' ? value.includes(String(x)) : Array.isArray(value) ? value.some((v) => (f.deep ? same(v, x) : v === x)) : value && typeof value === 'object' && x && typeof x === 'object' ? Object.keys(x).every((k) => (f.deep ? same(value[k], x[k]) : value[k] === x[k])) : false;
      return check(has, `expected ${short(value)} to include ${short(x)}`);
    };
    const property = (name, ...want) => {
      let at = value;
      let has = true;
      const path = f.nested ? String(name).replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean) : [name];
      for (const k of path) {
        has = has && at !== null && at !== undefined && k in Object(at);
        at = has ? at[k] : undefined;
      }
      const ok = has && (!want.length || (f.deep ? same(at, want[0]) : at === want[0]));
      check(ok, `expected ${short(value)} to have property '${name}'${want.length ? ` of ${short(want[0])}${has ? `, but got ${short(at)}` : ''}` : ''}`);
      return has && !f.not ? expect(at, message) : chain;
    };
    const keys = (...names) => {
      const want = names.flat().map(String);
      const mine = Object.keys(value || {});
      const ok = f.any ? want.some((k) => mine.includes(k)) : want.every((k) => mine.includes(k)) && (f.contains || mine.length === want.length);
      return check(ok, `expected ${short(value)} to have ${f.any ? 'any' : 'all'} keys ${want.join(', ')}`);
    };
    const type = (name) => check(kind(value) === String(name).toLowerCase(), `expected ${short(value)} to be ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`);
    const methods = {
      equal: (x) => check(eq(x), `expected ${short(value)} to equal ${short(x)}`),
      eql: (x) => check(same(value, x), `expected ${short(value)} to deeply equal ${short(x)}`),
      above: number((a, b) => a > b, 'above'),
      least: number((a, b) => a >= b, 'at least'),
      below: number((a, b) => a < b, 'below'),
      most: number((a, b) => a <= b, 'at most'),
      within: (lo, hi) => check((f.len ? size() : value) >= lo && (f.len ? size() : value) <= hi, `expected ${short(f.len ? size() : value)} to be within ${lo}..${hi}`),
      closeTo: (n, d) => check(Math.abs(value - n) <= d, `expected ${short(value)} to be close to ${n} +/- ${d}`),
      match: (re) => check(re.test(String(value)), `expected ${short(value)} to match ${re}`),
      string: (x) => check(typeof value === 'string' && value.includes(x), `expected ${short(value)} to contain ${short(x)}`),
      oneOf: (list) => check(list.some((x) => (f.deep ? same(x, value) : x === value)), `expected ${short(value)} to be one of ${short(list)}`),
      members: (list) => check(Array.isArray(value) && list.every((x) => value.some((v) => same(v, x))) && (f.contains || value.length === list.length), `expected ${short(value)} to have the members ${short(list)}`),
      satisfy: (fn) => check(!!fn(value), `expected ${short(value)} to satisfy the given function`),
      instanceof: (c) => check(value instanceof c, `expected ${short(value)} to be an instance of ${c.name}`),
      throw: () => {
        let threw = false;
        try {
          value();
        } catch {
          threw = true;
        }
        return check(threw, 'expected the function to throw');
      },
      property,
      keys,
    };
    Object.assign(methods, { equals: methods.equal, eq: methods.equal, eqls: methods.eql, gt: methods.above, greaterThan: methods.above, gte: methods.least, lt: methods.below, lessThan: methods.below, lte: methods.most, approximately: methods.closeTo, ownProperty: property, key: keys, instanceOf: methods.instanceof, throws: methods.throw });
    const states = {
      ok: () => check(!!value, `expected ${short(value)} to be truthy`, `expected ${short(value)} to be falsy`),
      true: () => check(value === true, `expected ${short(value)} to be true`),
      false: () => check(value === false, `expected ${short(value)} to be false`),
      null: () => check(value === null, `expected ${short(value)} to be null`),
      undefined: () => check(value === undefined, `expected ${short(value)} to be undefined`),
      NaN: () => check(Number.isNaN(value), `expected ${short(value)} to be NaN`),
      exist: () => check(value !== null && value !== undefined, `expected ${short(value)} to exist`),
      empty: () => check(size() === 0, `expected ${short(value)} to be empty`),
    };
    // a('string') and include('x') are called, but also read as plain words: expect(x).to.be.a.string…
    const callable = {
      a: type,
      an: type,
      include,
      includes: include,
      contain: include,
      contains: include,
      length: (n) => check(size() === n, `expected ${short(value)} to have length ${n}, but got ${size()}`),
    };
    callable.lengthOf = callable.length;
    const words = new Set(['to', 'be', 'been', 'is', 'that', 'which', 'and', 'has', 'have', 'with', 'at', 'of', 'same', 'but', 'does', 'still', 'also', 'own', 'all', 'itself']);
    const chain = new Proxy(function () {}, {
      get(_, name) {
        if (name === 'then') return undefined; // not a promise
        if (words.has(name)) return chain;
        if (name === 'not' || name === 'deep' || name === 'any' || name === 'nested') {
          if (name === 'not') f.not = !f.not;
          else f[name] = true;
          return chain;
        }
        if (Object.hasOwn(states, name)) return states[name]();
        if (Object.hasOwn(methods, name)) return methods[name];
        if (Object.hasOwn(callable, name)) {
          return new Proxy(callable[name], {
            get(fn, next) {
              if (next in Function.prototype && !['length'].includes(next)) return fn[next];
              if (/^length/.test(name)) f.len = true;
              else if (/^(in|con)/.test(name)) f.contains = true;
              return chain[next];
            },
          });
        }
        if (typeof name === 'symbol') return undefined;
        throw new Error(`pm.expect: ".${name}" is not supported here`);
      },
    });
    return chain;
  }
  expect.fail = (m) => {
    throw new AssertionError(m || 'expect.fail()');
  };

  /* ---- Variables ---- */
  const changes = [];
  const fill = (text, get) => {
    let s = String(text ?? '');
    for (let i = 0; i < 8 && s.includes('{{'); i++) {
      const next = s.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (all, k) => get(k) ?? all);
      if (next === s) break;
      s = next;
    }
    return s;
  };
  const asText = (v) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  let vars; // { local, environment, collection, globals }
  const store = (name) => {
    const box = vars[name];
    const api = {
      get: (k) => (Object.hasOwn(box, k) ? box[k] : undefined),
      has: (k) => Object.hasOwn(box, k),
      set: (k, v) => {
        box[k] = asText(v);
        changes.push({ scope: name, key: String(k), value: box[k] });
      },
      unset: (k) => {
        delete box[k];
        changes.push({ scope: name, key: String(k), value: null });
      },
      clear: () => Object.keys(box).forEach(api.unset),
      toObject: () => ({ ...box }),
      replaceIn: (text) => fill(text, (k) => box[k]),
    };
    return api;
  };
  const anyVar = (k) => [vars.local, vars.environment, vars.collection, vars.globals].find((b) => Object.hasOwn(b, k))?.[k];

  /* ---- Headers, request, response ---- */
  const headerList = (pairs) => ({
    get: (name) => pairs.find(([k]) => k.toLowerCase() === String(name).toLowerCase())?.[1],
    has: (name) => pairs.some(([k]) => k.toLowerCase() === String(name).toLowerCase()),
    add: (h) => void pairs.push([String(h.key ?? h.name), asText(h.value)]),
    upsert(h) {
      const at = pairs.find(([k]) => k.toLowerCase() === String(h.key).toLowerCase());
      if (at) at[1] = asText(h.value);
      else this.add(h);
    },
    remove: (name) => {
      for (let i = pairs.length - 1; i >= 0; i--) if (pairs[i][0].toLowerCase() === String(name).toLowerCase()) pairs.splice(i, 1);
    },
    each: (fn) => pairs.forEach(([key, value]) => fn({ key, value })),
    all: () => pairs.map(([key, value]) => ({ key, value })),
    toObject: () => Object.fromEntries(pairs),
  });
  function responseOf(r) {
    const headers = headerList(r.headers || []);
    const res = {
      code: r.status,
      status: r.statusText || '',
      reason: () => r.statusText || '',
      headers,
      responseTime: r.ms,
      responseSize: r.size,
      text: () => r.text ?? '',
      json: () => {
        try {
          return JSON.parse(r.text ?? '');
        } catch {
          throw new Error(`The response is not JSON${r.text ? `: ${short(r.text.slice(0, 80))}` : ' (it is empty)'}`);
        }
      },
    };
    const ranges = { ok: [200, 299], success: [200, 299], info: [100, 199], redirection: [300, 399], clientError: [400, 499], serverError: [500, 599], error: [400, 599] };
    const codes = { accepted: 202, badRequest: 400, unauthorized: 401, forbidden: 403, notFound: 404, rateLimited: 429 };
    const should = (not) => {
      const check = (ok, text) => {
        if (!!ok === not) throw new AssertionError(not ? text.replace(' to ', ' not to ') : text);
      };
      const be = {};
      for (const [k, [lo, hi]] of Object.entries(ranges)) Object.defineProperty(be, k, { get: () => check(r.status >= lo && r.status <= hi, `expected the status to be ${k} (${lo}–${hi}), but got ${r.status}`) });
      for (const [k, c] of Object.entries(codes)) Object.defineProperty(be, k, { get: () => check(r.status === c, `expected the status to be ${c}, but got ${r.status}`) });
      Object.defineProperty(be, 'json', {
        get: () => {
          let ok = true;
          try {
            JSON.parse(r.text);
          } catch {
            ok = false;
          }
          check(ok, 'expected the body to be JSON');
        },
      });
      Object.defineProperty(be, 'withBody', { get: () => check(!!r.text, 'expected the response to have a body') });
      const have = {
        status: (s) => check(typeof s === 'number' ? r.status === s : r.statusText === s, `expected the status to be ${s}, but got ${typeof s === 'number' ? r.status : r.statusText}`),
        header: (k, v) => check(headers.has(k) && (v === undefined || headers.get(k) === v), `expected the response to have header '${k}'${v === undefined ? '' : ` of '${v}'${headers.has(k) ? `, but got '${headers.get(k)}'` : ''}`}`),
        body: (b) => check(b === undefined ? !!r.text : b instanceof RegExp ? b.test(r.text) : r.text === b, 'expected the response to have that body'),
        jsonBody: (path, v) => {
          let at = res.json();
          let has = true;
          for (const k of path === undefined ? [] : String(path).replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean)) {
            has = has && at !== null && at !== undefined && k in Object(at);
            at = has ? at[k] : undefined;
          }
          check(has && (v === undefined || same(at, v)), `expected the JSON body to have '${path}'${v === undefined ? '' : ` of ${short(v)}`}`);
        },
      };
      return { be, have };
    };
    res.to = should(false);
    res.to.not = should(true);
    res.to.not.to = res.to.not;
    return res;
  }

  /* ---- Run ---- */
  const tests = [];
  const legacy = {};
  let skipped = false;
  let next; // setNextRequest
  const finish = () => {
    if (!mainDone || pending) return;
    for (const [name, ok] of Object.entries(legacy)) tests.push({ name, pass: !!ok, error: ok ? null : 'false' });
    post({ t: 'done', tests, changes, request, skipped, next });
  };
  const hold = (promise) => {
    pending++;
    promise.finally(() => {
      pending--;
      setTimeout(finish, 0);
    });
  };
  function test(name, fn) {
    const entry = { name: String(name), pass: true, error: null };
    tests.push(entry);
    const failed = (err) => Object.assign(entry, { pass: false, error: err?.message || String(err) });
    try {
      if (fn.length) {
        // test('…', (done) => …)
        hold(new Promise((resolve) => fn((err) => (err && failed(err), resolve()))));
      } else {
        const r = fn();
        if (r?.then) hold(r.then(() => {}, failed));
      }
    } catch (err) {
      failed(err);
    }
    return pm;
  }
  test.skip = (name) => void tests.push({ name: String(name), pass: true, skipped: true, error: null });
  let request;
  let pm;

  scope.onmessage = async ({ data }) => {
    if (data.t === 'reply') {
      waiting.get(data.id)?.(data.answer);
      waiting.delete(data.id);
      return;
    }
    const { code, context } = data;
    vars = context.vars;
    request = context.request;
    const log = (level) => (...args) => post({ t: 'log', level, text: args.map(show).join(' ') });
    const console = { log: log('log'), info: log('info'), warn: log('warn'), error: log('error'), debug: log('log'), table: log('log'), clear: () => {} };
    const response = context.response ? responseOf(context.response) : undefined;
    const cookies = Object.fromEntries((context.cookies || []).map((c) => [c.name, c.value]));
    pm = {
      info: context.info,
      test,
      expect,
      environment: Object.assign(store('environment'), { name: context.environmentName }),
      globals: store('globals'),
      collectionVariables: store('collection'),
      variables: { get: anyVar, has: (k) => anyVar(k) !== undefined, set: store('local').set, unset: store('local').unset, toObject: () => ({ ...vars.globals, ...vars.collection, ...vars.environment, ...vars.local }), replaceIn: (text) => fill(text, anyVar) },
      iterationData: { get: () => undefined, has: () => false, toObject: () => ({}) },
      cookies: { get: (k) => cookies[k], has: (k) => Object.hasOwn(cookies, k), toObject: () => ({ ...cookies }) },
      request: {
        get method() { return request.method; },
        set method(m) { request.method = String(m); },
        get url() { return Object.assign(new String(request.url), { getHost: () => /^[a-z]+:\/\/([^/:?#]+)/i.exec(request.url)?.[1] || '', getPath: () => /^[a-z]+:\/\/[^/?#]+([^?#]*)/i.exec(request.url)?.[1] || '/' }); },
        set url(u) { request.url = String(u); },
        headers: headerList(request.headers),
        addHeader(h) { this.headers.add(h); },
        removeHeader(n) { this.headers.remove(n); },
        body: { mode: request.bodyMode, get raw() { return request.body; }, set raw(b) { request.body = asText(b); request.bodyChanged = true; }, update(b) { this.raw = typeof b === 'string' ? b : b?.raw; }, toString: () => request.body ?? '' },
      },
      response,
      sendRequest(req, callback) {
        const r = typeof req === 'string' ? { url: req } : req;
        const head = Array.isArray(r.header) ? r.header.map((h) => [h.key, asText(h.value)]) : Object.entries(r.header || r.headers || {}).map(([k, v]) => [k, asText(v)]);
        const b = r.body;
        let body = null;
        if (typeof b === 'string') body = b;
        else if (b?.mode === 'raw') body = asText(b.raw);
        else if (b?.mode === 'urlencoded') {
          body = new URLSearchParams((Array.isArray(b.urlencoded) ? b.urlencoded : []).map((x) => [x.key, asText(x.value)])).toString();
          if (!head.some(([k]) => /^content-type$/i.test(k))) head.push(['Content-Type', 'application/x-www-form-urlencoded']);
        } else if (b?.mode) throw new Error(`pm.sendRequest: a "${b.mode}" body is not supported here`);
        const id = ++seq;
        const answer = new Promise((resolve, reject) => {
          waiting.set(id, (a) => (a.error ? reject(new Error(a.error)) : resolve(responseOf(a))));
        });
        post({ t: 'send', id, request: { method: String(r.method || 'GET').toUpperCase(), url: fill(String(r.url), anyVar), headers: head.map(([k, v]) => [k, fill(v, anyVar)]), body: body === null ? null : fill(body, anyVar) } });
        if (typeof callback !== 'function') {
          hold(answer.then(() => {}, () => {}));
          return answer;
        }
        hold(answer.then((res) => callback(null, res), (err) => callback(err, null)).catch((err) => failMain(err)));
      },
      execution: { skipRequest: () => { skipped = true; throw STOP; }, setNextRequest: (n) => { next = n === null ? null : String(n); } },
    };
    const STOP = {};
    const failMain = (err) => err !== STOP && post({ t: 'error', message: err?.name && err.name !== 'Error' ? `${err.name}: ${err.message}` : err?.message || String(err) });
    // Older scripts, from before pm.
    const postman = { setEnvironmentVariable: (k, v) => pm.environment.set(k, v), getEnvironmentVariable: (k) => pm.environment.get(k), clearEnvironmentVariable: (k) => pm.environment.unset(k), setGlobalVariable: (k, v) => pm.globals.set(k, v), getGlobalVariable: (k) => pm.globals.get(k), clearGlobalVariable: (k) => pm.globals.unset(k), setNextRequest: pm.execution.setNextRequest };
    const require = (name) => {
      throw new Error(`require('${name}') is not supported here`);
    };
    const old = { tests: legacy, responseBody: context.response?.text, responseCode: context.response ? { code: context.response.status, name: context.response.statusText } : undefined, responseTime: context.response?.ms, environment: vars.environment, globals: vars.globals };
    try {
      const AsyncFunction = (async () => {}).constructor;
      // In a block of its own, so a script may call its own variables "tests" or "responseTime".
      await new AsyncFunction('pm', 'postman', 'console', 'require', ...Object.keys(old), `{\n${code}\n}`)(pm, postman, console, require, ...Object.values(old));
    } catch (err) {
      failMain(err);
    }
    mainDone = true;
    // Timers of the script (setTimeout) still get a moment, as in Postman, only while something is pending.
    finish();
  };
}

/* ---------------- The frame and the worker around it ---------------- */

const FRAME = () => `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>
const source = ${JSON.stringify(`(${scriptWorld})(self)`).replace(/</g, '\\u003c')};
const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
const workers = new Map();
onmessage = ({ data: m, source: from }) => {
  if (from !== parent) return;
  if (m.t === 'run') {
    const w = new Worker(url);
    workers.set(m.run, w);
    w.onmessage = (e) => parent.postMessage({ run: m.run, m: e.data }, '*');
    w.onerror = (e) => { e.preventDefault(); parent.postMessage({ run: m.run, m: { t: 'crash', message: e.message || 'The script could not be started.' } }, '*'); };
    w.postMessage({ code: m.code, context: m.context });
  } else if (m.t === 'reply') workers.get(m.run)?.postMessage(m);
  else if (m.t === 'stop') { workers.get(m.run)?.terminate(); workers.delete(m.run); }
};
parent.postMessage({ ready: true }, '*');
</script>`;

let frame = null;
let runs = 0;

/** Start the frame before the first script needs it: a slow computer takes a second or two for it. */
export const warmScripts = () => void openFrame();
const active = new Map();

function openFrame() {
  frame ??= new Promise((resolve) => {
    const node = document.createElement('iframe');
    node.setAttribute('sandbox', 'allow-scripts');
    node.hidden = true;
    node.title = 'Scripts';
    node.srcdoc = FRAME();
    addEventListener('message', (e) => {
      if (e.source !== node.contentWindow) return;
      if (e.data?.ready) resolve(node.contentWindow);
      else active.get(e.data?.run)?.(e.data.m);
    });
    document.body.append(node);
  });
  return frame;
}

const SCRIPT_MS = 10_000;

/**
 * Run one script. Never throws: an error of the script is in the result.
 * @param {string} code
 * @param {object} context  { info, vars: {local, environment, collection, globals}, environmentName, request, response, cookies }
 * @param {{ send: (request: object) => Promise<object>, signal?: AbortSignal }} o  how pm.sendRequest goes out
 * @returns {Promise<{ tests: object[], logs: object[], changes: object[], request: object, skipped: boolean, next?: string | null, error: string | null, timeout?: boolean }>}
 */
export async function runScript(code, context, { send, signal } = {}) {
  const logs = [];
  const result = { tests: [], logs, changes: [], request: context.request, skipped: false, error: null };
  if (!code?.trim()) return result;
  const win = await openFrame();
  const run = ++runs;
  return new Promise((resolve) => {
    let timer;
    let sending = 0;
    const end = (more) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      active.delete(run);
      win.postMessage({ t: 'stop', run }, '*');
      resolve({ ...result, ...more });
    };
    const cancel = () => end({ error: 'cancelled' });
    // Time the script spends waiting for pm.sendRequest does not count: the request has its own limit.
    const arm = () => {
      clearTimeout(timer);
      if (!sending) timer = setTimeout(() => end({ timeout: true, error: 'timeout' }), SCRIPT_MS);
    };
    signal?.addEventListener('abort', cancel);
    active.set(run, async (m) => {
      if (m.t === 'log') logs.length < 500 && logs.push({ level: m.level, text: String(m.text).slice(0, 5000) });
      else if (m.t === 'error') result.error = m.message;
      else if (m.t === 'crash') end({ error: m.message });
      else if (m.t === 'done') end({ tests: m.tests, changes: m.changes, request: m.request, skipped: m.skipped, next: m.next });
      else if (m.t === 'send') {
        sending++;
        arm();
        const answer = await send(m.request).catch((err) => ({ error: err.message }));
        sending--;
        if (!active.has(run)) return;
        arm();
        win.postMessage({ t: 'reply', run, id: m.id, answer }, '*');
      }
    });
    arm();
    win.postMessage({ t: 'run', run, code, context }, '*');
  });
}
