/* API Testing module: its pure parts (variables, addresses, Postman files, cURL, scripts), the server with
 * a local test API (collections, sending, restart), and the page itself in Chromium.
 * Run with `npm run test:api`. */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { authOf, blankRequest, buildRequest, fillVars, findItem, jsonProblem, lookup, paramsFromUrl, pathVarsFromUrl, prettyJson, urlFromParams, varsIn } from '../public/api-model.js';
import { envToPostman, parseCurl, readImport, toCode, toPostman } from '../public/api-convert.js';
import { scriptWorld } from '../public/api-script.js';

/* ---------- Pure parts ---------- */

const row = (key, value, over = {}) => ({ on: true, key, value, desc: '', ...over });

test('variables: the first scope that has it goes first, a variable may hold another, no endless loop', () => {
  const get = lookup([{ name: 'environment', vars: { host: 'https://a.test', base: '{{host}}/api' } }, { name: 'collection', vars: { host: 'x', page: '2' } }]);
  assert.equal(fillVars('{{base}}/p?n={{page}}&m={{unknown}}', get), 'https://a.test/api/p?n=2&m={{unknown}}');
  assert.deepEqual(varsIn('{{a}}/{{b}}/{{a}}'), ['a', 'b']);
  const loop = lookup([{ name: 'environment', vars: { a: '{{b}}', b: '{{a}}' } }]);
  assert.match(fillVars('{{a}}', loop), /\{\{[ab]\}\}/);
});

test('address and parameter table follow each other', () => {
  const rows = paramsFromUrl('{{base}}/x?a=1&b=two words&flag#top', [row('off', '9', { on: false }), row('a', '0', { desc: 'kept' })]);
  assert.deepEqual(rows.filter((r) => r.on).map((r) => [r.key, r.value]), [['a', '1'], ['b', 'two words'], ['flag', '']]);
  assert.ok(rows.some((r) => r.key === 'off' && !r.on), 'a row that is switched off stays');
  assert.equal(rows.find((r) => r.key === 'a').desc, 'kept');
  assert.equal(urlFromParams('{{base}}/x?old=1#top', [row('a', '{{v}}'), row('b', 'x&y')]), '{{base}}/x?a={{v}}&b=x%26y#top');
  assert.deepEqual(pathVarsFromUrl('http://localhost:3000/users/:id/:part').map((r) => r.key), ['id', 'part']);
});

test('build: authorization from the folder, own headers win, body per kind, missing variables', () => {
  const request = blankRequest({ method: 'POST', url: '{{base}}/users/:id', pathVars: [row('id', 'a b')], headers: [row('X-One', '{{v}}'), row('X-Off', '1', { on: false })], body: { ...blankRequest().body, mode: 'raw', raw: '{"a":"{{v}}"}' } });
  const { auth } = authOf(request, [{ auth: { type: 'basic', username: 'u', password: 'p' } }, { auth: { type: 'bearer', token: '{{token}}' } }, { auth: { type: 'inherit' } }]);
  assert.equal(auth.type, 'bearer', 'the nearest one above');
  const { spec, missing } = buildRequest(request, { get: lookup([{ name: 'e', vars: { base: 'http://h.test:81', v: '1' } }]), auth });
  assert.equal(spec.url, 'http://h.test:81/users/a%20b');
  assert.deepEqual(spec.body, { mode: 'text', text: '{"a":"1"}' });
  const head = Object.fromEntries(spec.headers);
  assert.equal(head['X-One'], '1');
  assert.equal(head['X-Off'], undefined);
  assert.equal(head['Content-Type'], 'application/json');
  assert.equal(head.Authorization, 'Bearer {{token}}');
  assert.deepEqual(missing, ['token']);
});

test('JSON is made tidy without changing it, variables and long numbers included', () => {
  assert.equal(prettyJson('{"id":12345678901234567890,"v":{{n}},"s":"a"}'), '{\n  "id": 12345678901234567890,\n  "v": {{n}},\n  "s": "a"\n}');
  assert.equal(prettyJson('{"a":[],"b":{},"c":[{"u":"http:\\/\\/x"},-1.50e3,null]}'), '{\n  "a": [],\n  "b": {},\n  "c": [\n    {\n      "u": "http://x"\n    },\n    -1.50e3,\n    null\n  ]\n}');
  assert.equal(prettyJson('{"a":}'), null);
  assert.equal(jsonProblem('{"a": {{n}}}'), null);
  assert.ok(jsonProblem('{\n"a": 1,\n}'));
});

const POSTMAN = {
  info: { name: 'Shop', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
  variable: [{ key: 'page', value: '4' }],
  item: [
    {
      name: '1. Login',
      item: [
        {
          name: 'Log in',
          event: [{ listen: 'test', script: { exec: ["pm.test('Status 200', () => pm.response.to.have.status(200));", "pm.environment.set('token', pm.response.json().token);"] } }],
          request: { auth: { type: 'noauth' }, method: 'POST', header: [{ key: 'Accept', value: 'application/json' }], body: { mode: 'raw', raw: '{"user":"{{user}}"}', options: { raw: { language: 'json' } } }, url: '{{base}}/login' },
          response: [{ name: 'Good', status: 'OK', code: 200, header: [{ key: 'Content-Type', value: 'application/json' }], body: '{"token":"t"}' }],
        },
        { name: 'Me', event: [{ listen: 'test', script: { exec: "pm.test('mine', () => pm.expect(pm.response.json().user).to.eql('qa'));" } }], request: { method: 'GET', url: { raw: '{{base}}/me?page={{page}}&x=1', query: [{ key: 'page', value: '{{page}}' }, { key: 'x', value: '1' }, { key: 'off', value: '2', disabled: true }] } } },
      ],
    },
    { name: 'Gone', request: { auth: { type: 'noauth' }, method: 'GET', url: '{{base}}/me' } },
    { name: 'Upload', request: { auth: { type: 'oauth2', oauth2: [{ key: 'accessToken', value: 'abc' }] }, method: 'POST', body: { mode: 'formdata', formdata: [{ key: 'f', type: 'file', src: '/x/a.png' }] }, url: '{{base}}/up' } },
  ],
};

test('Postman: read a collection, write it, read it again without a difference', () => {
  const { kind, data, notes } = readImport(JSON.stringify(POSTMAN));
  assert.equal(kind, 'collection');
  assert.deepEqual(notes.map((n) => n.code).sort(), ['file', 'oauth2']);
  const [login, me] = data.items[0].items;
  assert.equal(login.auth.type, 'none');
  assert.equal(login.body.raw, '{"user":"{{user}}"}');
  assert.equal(login.examples[0].status, 200);
  assert.equal(me.auth.type, 'inherit');
  assert.deepEqual(me.params.map((p) => [p.key, p.on]), [['page', true], ['x', true], ['off', false]]);
  assert.match(login.scripts.test, /Status 200/);
  const again = readImport(JSON.stringify(toPostman({ id: 'c', ...data }))).data;
  assert.deepEqual(again.items, data.items);
  assert.deepEqual(again.vars, data.vars);
  assert.throws(() => readImport('hello'), { code: 'import_not_json' });
  assert.throws(() => readImport('{"requests":[]}'), { code: 'import_v1' });
  assert.throws(() => readImport('{"a":1}'), { code: 'import_unknown' });
});

test('Postman: environments keep which variables are secret', () => {
  const env = readImport(JSON.stringify({ name: 'Staging', values: [{ key: 'base', value: 'x', enabled: true }, { key: 'token', value: 's', type: 'secret', enabled: false }] }));
  assert.equal(env.kind, 'environment');
  assert.deepEqual(env.data.vars.map((v) => [v.key, v.on, v.secret]), [['base', true, false], ['token', false, true]]);
  assert.equal(envToPostman({ id: 'e', ...env.data }).values[1].type, 'secret');
});

test('cURL: read a command from the browser, and write one that reads back the same', () => {
  const r = blankRequest(parseCurl(`curl 'https://a.test/api/login?x=1' \\\n  -H 'content-type: application/json' -H "X-A: it's" \\\n  --data-raw '{"a":"b\\nc"}' --compressed`));
  assert.equal(r.method, 'POST');
  assert.equal(r.url, 'https://a.test/api/login?x=1');
  assert.equal(r.body.mode, 'raw');
  assert.ok(r.headers.some((h) => h.key === 'X-A' && h.value === "it's"));
  const back = blankRequest(parseCurl(toCode('curl', r, { get: () => undefined, auth: { type: 'none' } })));
  assert.equal(back.url, r.url);
  assert.equal(back.body.raw, r.body.raw);
  assert.ok(back.headers.some((h) => h.key === 'X-A' && h.value === "it's"), 'the quote survives');
  assert.equal(parseCurl('curl -u me:pw https://a.test').auth.type, 'basic');
});

/** Run a script in the world a tester's script gets, without the browser around it. */
function inWorld(code, over = {}) {
  return new Promise((resolve) => {
    const out = { logs: [] };
    const scope = {
      postMessage(m) {
        if (m.t === 'log') out.logs.push(m.text);
        else if (m.t === 'error') out.error = m.message;
        else if (m.t === 'done') resolve({ ...out, ...m });
      },
    };
    const context = vm.createContext({ scope, URLSearchParams, setTimeout, clearTimeout, structuredClone, btoa, atob, console, crypto, TextEncoder, TextDecoder });
    vm.runInContext(`(${scriptWorld})(scope)`, context);
    const json = '{"ok":true,"list":[1,2,3],"user":{"name":"A"}}';
    scope.onmessage({ data: { code, context: { info: { name: 'r' }, vars: { local: {}, environment: { a: '1' }, collection: { a: '2', c: '3' }, globals: {} }, environmentName: 'E', cookies: [], request: { method: 'GET', url: 'http://x.test/', headers: [], body: null, bodyMode: 'none' }, response: { status: 201, statusText: 'Created', ms: 12, headers: [['Content-Type', 'application/json']], text: json, size: json.length }, ...over } } });
  });
}

test('scripts: pm.test, pm.expect, variables, and errors with a reason', async () => {
  const r = await inWorld(`
    const j = pm.response.json();
    pm.test('status', () => pm.response.to.have.status(201));
    pm.test('wrong', () => pm.expect(j.list).to.have.lengthOf(2));
    pm.test('chain', () => { pm.expect(j).to.have.property('ok', true); pm.expect(j.user).to.eql({ name: 'A' }); pm.expect(j.list).to.include(2); pm.expect(5).to.be.above(4).and.below(6); pm.expect('abc').to.not.include('x'); });
    pm.environment.set('token', 'abc');
    console.log(pm.variables.get('a'), pm.variables.get('c'));
  `);
  assert.equal(r.tests.map((x) => x.pass).join(), 'true,false,true', JSON.stringify(r.tests));
  assert.match(r.tests[1].error, /length|2/);
  assert.ok(r.changes.some((c) => JSON.stringify(c).includes('token')));
  assert.match(r.logs[0], /1.*3/, 'environment before collection');
  const bad = await inWorld('pm.test("a", () => {}); nothing.here();');
  assert.match(bad.error, /nothing is not defined/);
  assert.equal(bad.tests.length, 1, 'tests before the error are kept');
  assert.match((await inWorld("require('fs')")).error, /not supported/);
});

/* ---------- Server ---------- */

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5750 + Math.floor(Math.random() * 200);
const API = `http://127.0.0.1:${PORT}`;
let server;
let site;
let base;
let dataDir;
let slowClosed = 0;

async function startServer() {
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', QA_AUTH: '', DATA_DIR: dataDir }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${API}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}
async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const gone = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await gone;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wqa-api-'));
  site = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      const url = new URL(req.url, 'http://x');
      const body = Buffer.concat(chunks).toString('latin1');
      const json = (status, o, h = {}) => (res.writeHead(status, { 'content-type': 'application/json', ...h }), res.end(JSON.stringify(o)));
      if (url.pathname === '/login') return json(200, { token: 'tok-1' }, { 'set-cookie': ['sid=1; Path=/; HttpOnly', 'b=2; Path=/'] });
      if (url.pathname === '/me') return json(req.headers.authorization === 'Bearer tok-1' ? 200 : 401, { user: 'qa', page: url.searchParams.get('page') });
      if (url.pathname === '/gzip') return res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }), res.end(zlib.gzipSync('{"z":1}'));
      if (url.pathname === '/from') return res.writeHead(302, { location: '/echo?to=1' }), res.end();
      if (url.pathname === '/slow') return void res.on('close', () => slowClosed++);
      json(200, { method: req.method, url: req.url, headers: req.headers, raw: req.rawHeaders, body });
    });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${site.address().port}`;
  await startServer();
});

after(async () => {
  await stopServer();
  site?.closeAllConnections();
  site?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const api = async (method, p, body) => {
  const r = await fetch(`${API}/api/apitest${p}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const send = (spec) => api('POST', '/send', { method: 'GET', headers: [], body: { mode: 'none' }, ...spec });

test('send: what goes out is what was asked, and the answer comes back whole', async () => {
  const r = await send({ method: 'POST', url: `${base}/echo?a=1`, headers: [['X-Two', 'a'], ['X-Two', 'b'], ['Content-Type', 'text/plain']], body: { mode: 'text', text: 'hé' } });
  const got = JSON.parse(r.text);
  assert.equal(r.status, 200);
  assert.equal(got.method, 'POST');
  assert.equal(got.raw.filter((x) => x === 'X-Two').length, 2, 'the same header twice');
  assert.equal(got.headers['content-length'], '3');
  assert.ok(r.timing && r.size.body > 0);

  const form = JSON.parse((await send({ method: 'POST', url: `${base}/echo`, body: { mode: 'multipart', parts: [{ name: 'n', value: '1' }, { name: 'f', file: { name: 'a.txt', type: 'text/plain', data: Buffer.from('file text').toString('base64') } }] } })).text);
  assert.match(form.headers['content-type'], /^multipart\/form-data; boundary=/);
  assert.match(form.body, /filename="a\.txt"[\s\S]*file text/);

  assert.equal((await send({ url: `${base}/gzip` })).text, '{"z":1}');
  const followed = await send({ url: `${base}/from`, follow: true });
  assert.equal(followed.hops.length, 1);
  assert.equal(JSON.parse(followed.text).url, '/echo?to=1');
  assert.equal((await send({ url: `${base}/from`, follow: false })).status, 302);
});

test('send: a reason for every failure, no other protocols, cancel closes the connection', async () => {
  assert.equal((await send({ url: 'http://127.0.0.1:1/' })).error, 'refused');
  assert.equal((await send({ url: `${base}/slow`, timeoutMs: 1000 })).error, 'timeout');
  assert.equal((await send({ url: 'file:///etc/passwd' })).status, 400);
  assert.equal((await send({ url: '' })).code, 'api_no_url');
  assert.equal((await send({ url: base, headers: [['Bad Name', 'x']] })).code, 'api_bad_header_name');
  const before = slowClosed;
  const abort = new AbortController();
  const asked = fetch(`${API}/api/apitest/send`, { method: 'POST', signal: abort.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'GET', url: `${base}/slow`, headers: [], body: { mode: 'none' } }) }).catch(() => 'aborted');
  await new Promise((r) => setTimeout(r, 400));
  abort.abort();
  assert.equal(await asked, 'aborted');
  for (let i = 0; i < 30 && slowClosed === before; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(slowClosed > before, 'the server stopped waiting too');
});

test('collections: shared tree, moves, two testers at once, still there after a restart', async () => {
  const made = await api('POST', '/collections', readImport(JSON.stringify(POSTMAN)).data);
  const id = made.collection.id;
  const [folder, , upload] = made.collection.items;
  const [login, me] = folder.items;

  // The index counts the list as the tester sees it, the moved item included.
  let r = await api('POST', `/collections/${id}/items/${login.id}/move`, { parent: folder.id, index: 2 });
  assert.deepEqual(r.collection.items[0].items.map((x) => x.name), ['Me', 'Log in']);
  r = await api('POST', `/collections/${id}/items/${upload.id}/move`, { parent: folder.id, index: 0 });
  assert.deepEqual(r.collection.items[0].items.map((x) => x.name), ['Upload', 'Me', 'Log in']);
  assert.equal((await api('POST', `/collections/${id}/items/${folder.id}/move`, { parent: folder.id })).code, 'api_into_itself');

  const saved = await api('PUT', `/collections/${id}/items/${me.id}`, { item: { url: 'http://one.test' }, base: me.rev });
  assert.equal(saved.status, 200);
  const late = await api('PUT', `/collections/${id}/items/${me.id}`, { item: { url: 'http://two.test' }, base: me.rev });
  assert.equal(late.status, 409);
  assert.equal(late.code, 'api_conflict');
  assert.equal((await api('PUT', `/collections/${id}/items/${me.id}`, { item: { url: 'http://two.test' }, base: me.rev, force: true })).status, 200);

  const env = (await api('POST', '/environments', { name: 'Staging', vars: [{ on: true, key: 'base', value: 'http://b.test', secret: false }, { on: true, key: 'token', value: 'very-secret-value', secret: true }] })).environment;
  assert.equal(env.vars[1].value, '', 'a secret is not kept on the server');
  await stopServer();
  for (const f of fs.readdirSync(dataDir, { recursive: true })) {
    const full = path.join(dataDir, String(f));
    if (fs.statSync(full).isFile()) assert.ok(!fs.readFileSync(full, 'utf8').includes('very-secret-value'), String(f));
  }
  await startServer();
  const c = await api('GET', `/collections/${id}`);
  assert.equal(findItem(c.items, me.id).item.url, 'http://two.test');
  assert.equal((await api('GET', '')).environments[0].name, 'Staging');
  await api('DELETE', `/collections/${id}/items/${folder.id}`);
  assert.equal((await api('GET', `/collections/${id}`)).items.length, 1);
  await api('DELETE', `/collections/${id}`);
  assert.equal((await api('GET', `/collections/${id}`)).status, 404);
  await api('DELETE', `/environments/${env.id}`);
});

/* ---------- The page ---------- */

test('page: import, send, script fills the token for the next request, run, reload', { timeout: 120_000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ locale: 'en-US', viewport: { width: 1300, height: 850 } })).newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${API}/#/api`);
    await page.locator('.ap-start').nth(1).click();
    const env = { name: 'Local', values: [{ key: 'base', value: base, enabled: true }, { key: 'user', value: 'qa', enabled: true }, { key: 'token', value: '', type: 'secret', enabled: true }] };
    await page.locator('.ap-modal input[type=file]').setInputFiles([{ name: 'env.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(env)) }, { name: 'shop.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(POSTMAN)) }]);
    await page.locator('.ap-imported li.ok').nth(1).waitFor();
    await page.keyboard.press('Escape');

    const open = (name) => page.locator('.ap-node-name', { hasText: name }).first();
    await open('1. Login').click();
    await open('Log in').click();
    assert.equal(await page.locator('.ap-tab.on.preview').count(), 1, 'one click opens a preview tab');
    await page.locator('.ap-send').click();
    await page.locator('.ap-status', { hasText: '200' }).waitFor();
    await open('Me').click();
    await page.keyboard.press('Control+Enter');
    await page.locator('.ap-status', { hasText: '200' }).waitFor();
    assert.match(await page.locator('.ap-res-body').innerText(), /"page": "4"/, 'the collection variable is used');

    // A script reaches neither the page nor the network.
    await page.locator('.ap-subtabs button', { hasText: 'Scripts' }).click();
    await page.locator('.ap-script-grid textarea').fill(`for (const f of [() => document.cookie, () => localStorage.length, () => fetch('${API}/api/apitest')]) { let r = 'open'; try { await f(); } catch { r = 'closed'; } pm.test('closed', () => pm.expect(r).to.equal('closed')); }`);
    await page.locator('.ap-send').click();
    await page.locator('.ap-count', { hasText: '3/3' }).waitFor();
    assert.equal(await page.locator('.ap-tab.on.dirty').count(), 1);
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => !document.querySelector('.ap-tab.on.dirty'));

    await page.reload();
    await page.locator('.ap-tab.on', { hasText: 'Me' }).waitFor();
    assert.equal(await page.locator('.ap-tab').count(), 2, 'open tabs come back');
    await page.locator('.ap-node.top').click({ button: 'right' });
    await page.locator('.ap-menu button', { hasText: /^Run$/ }).click();
    await page.locator('.ap-runner button.primary, .ap-page button.primary').first().click();
    await page.locator('.ap-run-sum.bad').waitFor(); // the upload has no file chosen
    assert.equal(await page.locator('.ap-run-list > li').count(), 4);
    assert.equal(await page.locator('.ap-run-list > li.bad').count(), 2, 'the upload, and a 401 without tests');
    assert.deepEqual(errors, []);
    const { environments } = await api('GET', '');
    assert.equal(environments[0].vars.find((v) => v.key === 'token').value, '', 'the token stays in this browser');
  } finally {
    await browser.close();
  }
});
