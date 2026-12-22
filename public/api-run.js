/* API Testing module: one request from start to finish, as Postman does it: the pre-request scripts
 * (collection, folders, request), the request itself, then the test scripts in the same order. */

import { t } from './i18n.js';
import { USER_AGENT, authOf, buildRequest } from './api-model.js';
import { applyChanges, call, environment, getterFor, saveJar, state, valuesOf } from './api-state.js';
import { runScript } from './api-script.js';

/** The file a tester chose for a form row or a file body (kept in memory: a page cannot open it again later). */
export const chosenFiles = new WeakMap();

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, type: file.type, data: String(r.result).split(',')[1] || '' });
    r.onerror = () => reject(new Error(t('api.err.fileRead', { name: file.name })));
    r.readAsDataURL(file);
  });

async function send(spec, signal) {
  const answer = await call('/send', { method: 'POST', body: { ...spec, cookies: state.jar }, signal });
  if (answer.cookies) {
    state.jar = answer.cookies;
    saveJar();
    delete answer.cookies;
  }
  return answer;
}

const cookiesFor = (url) => {
  const host = /^https?:\/\/([^/:?#]+)/i.exec(url)?.[1]?.toLowerCase();
  return host ? state.jar.filter((c) => host === c.domain.replace(/^\./, '') || host.endsWith(`.${c.domain.replace(/^\./, '')}`)) : [];
};

/** What went wrong while sending, in words for the tester. */
export function problemText(a) {
  const key = `api.fail.${a.error}`;
  return t(key) === key ? t('api.fail.network') : t(key, { host: hostName(a.request?.url), ms: a.ms });
}
const hostName = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

/**
 * @param {object} request          as edited (api-model.js)
 * @param {object} o
 * @param {object} [o.collection]
 * @param {object[]} [o.above]      the folders the request is in, outermost first
 * @param {AbortSignal} [o.signal]
 * @param {number} [o.iteration]
 * @returns {Promise<{ answer?: object, problem?: { code: string, names?: string[], name?: string, text?: string }, tests: object[], logs: object[], skipped?: boolean, next?: string | null }>}
 */
export async function execute(request, { collection = null, above = [], signal, iteration = 1, iterations = 1 } = {}) {
  const local = {};
  // Values can change between two scripts: look them up again every time.
  const live = (key) => getterFor(collection, local)(key);
  const { auth } = authOf(request, collection ? [collection, ...above] : above);
  const tests = [];
  const logs = [];
  let next;
  const owners = [collection, ...above, request].filter(Boolean);

  const script = async (phase, context) => {
    for (const owner of owners) {
      const code = owner.scripts?.[phase];
      if (!code?.trim()) continue;
      const r = await runScript(
        code,
        {
          info: { eventName: phase === 'pre' ? 'prerequest' : 'test', requestName: request.name, requestId: request.id || '', iteration: iteration - 1, iterationCount: iterations },
          vars: { local: { ...local }, environment: valuesOf(environment()), collection: valuesOf(collection), globals: valuesOf(state.globals) },
          environmentName: environment()?.name,
          cookies: cookiesFor(context.request.url).map(({ name, value }) => ({ name, value })),
          ...context,
        },
        {
          signal,
          send: async (q) => {
            const headers = q.headers.some(([k]) => /^user-agent$/i.test(k)) ? q.headers : [['User-Agent', USER_AGENT], ...q.headers];
            const a = await send({ method: q.method, url: q.url, headers, body: q.body === null ? null : { mode: 'text', text: q.body } }, signal);
            return a.error ? { error: problemText(a) } : { status: a.status, statusText: a.statusText, headers: a.headers, text: a.text ?? '', ms: a.ms, size: a.size.body };
          },
        },
      );
      const from = owner === request ? '' : owner.name;
      logs.push(...r.logs.map((l) => ({ ...l, phase, from })));
      const lost = applyChanges(r.changes, collection, local);
      if (lost.length) logs.push({ level: 'warn', phase, from, text: t('api.log.noEnv', { names: lost.join(', ') }) });
      tests.push(...r.tests.map((x) => ({ ...x, phase, from })));
      if (r.next !== undefined) next = r.next;
      if (r.error === 'cancelled') return { cancelled: true };
      if (r.error) {
        const text = r.timeout ? t('api.err.scriptTime') : r.error;
        logs.push({ level: 'error', phase, from, text });
        // A broken test script must not look like a passed one.
        tests.push({ name: t(phase === 'pre' ? 'api.test.preError' : 'api.test.testError'), pass: false, error: text, phase, from, script: true });
      }
      context.request = r.request;
      if (r.skipped) return { skipped: true };
    }
    return {};
  };

  const out = (more) => ({ tests, logs, next, ...more });
  const cancelled = { code: 'cancelled' };

  // 1. Before the request: scripts may change variables and the request itself.
  let work = request;
  const plain = request.headers.filter((h) => h.on && h.key).map((h) => [h.key, h.value]);
  const context = { request: { method: request.method, url: request.url, headers: plain, body: request.body.mode === 'raw' ? request.body.raw : null, bodyMode: request.body.mode } };
  const before = JSON.stringify(context.request.headers);
  const pre = await script('pre', context);
  if (pre.cancelled) return out({ problem: cancelled });
  if (pre.skipped) return out({ skipped: true });
  const r = context.request;
  if (r.method !== request.method || r.url !== request.url || r.bodyChanged || JSON.stringify(r.headers) !== before) {
    work = { ...request, method: r.method, url: r.url, headers: JSON.stringify(r.headers) === before ? request.headers : r.headers.map(([key, value]) => ({ on: true, key, value, desc: '' })) };
    if (r.bodyChanged) work.body = { ...request.body, mode: 'raw', raw: r.body };
  }

  // 2. The request.
  if (!work.url.trim()) return out({ problem: { code: 'no_url' } });
  const { spec, files, missing, missingUrl } = buildRequest(work, { get: live, auth });
  if (missingUrl.length) return out({ problem: { code: 'missing', names: missingUrl } });
  if (missing.length) logs.push({ level: 'warn', phase: 'send', from: '', text: t('api.log.missing', { names: missing.map((n) => `{{${n}}}`).join(', ') }) });
  for (const f of files) {
    const row = f.at === 'file' ? work.body : work.body.form.filter((x) => x.on && (x.key || x.value || x.file))[f.at];
    const file = chosenFiles.get(row);
    if (!file) return out({ problem: { code: 'no_file', name: f.name || f.key } });
    const data = await readFile(file);
    if (f.at === 'file') {
      spec.body.file = data;
      if (data.type && !request.headers.some((h) => h.on && /^content-type$/i.test(h.key))) spec.headers = spec.headers.map(([k, v]) => (k === 'Content-Type' ? [k, data.type] : [k, v]));
    } else spec.body.parts[f.at].file = data;
  }
  let answer;
  try {
    answer = await send(spec, signal);
  } catch (err) {
    return out({ problem: err.name === 'AbortError' ? cancelled : { code: 'refused', text: err.message } });
  }
  if (answer.error) return out({ answer, problem: { code: 'send', text: problemText(answer), detail: answer.detail } });

  // 3. The tests.
  const post = await script('test', {
    request: { method: answer.request.method, url: answer.request.url, headers: answer.request.headers, body: spec.body.mode === 'text' ? spec.body.text : null, bodyMode: request.body.mode },
    response: { status: answer.status, statusText: answer.statusText, headers: answer.headers, text: answer.text ?? '', ms: answer.ms, size: answer.size.body },
  });
  return out({ answer: { ...answer, sentBody: spec.body.mode === 'text' ? spec.body.text : null }, ...(post.cancelled ? { problem: cancelled } : {}) });
}
