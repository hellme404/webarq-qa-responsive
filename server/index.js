import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { DEVICES } from './devices.js';
import { Session, closeAllBrowsers, engineOfError } from './session.js';
import { getReport } from './lighthouse.js';
import { createBatch, getBatch, summary, cancelBatch, removeBatch, shotPath, itemFileName, streamZip, readSitemap, listBatches } from './batch.js';
import { createLoadTest, getLoadTest, cancelLoadTest, removeLoadTest, listLoadTests, loadSummary, loadRequests, loadSample, loadTestRunning, tryLoadPlan, timelineCsv, aggregateCsv, errorsCsv, requestsCsv, loadFileStem, LOAD_LIMITS } from './loadtest.js';
import { CodedError } from './session.js';
import { createPerfCheck, getPerfCheck, summary as perfSummary, cancelPerfCheck, removePerfCheck, listPerfChecks, perfRunning, itemDetail, reportPath, reportFileName, lighthouseCsv, streamPerfZip, fileStem as perfStem } from './perf.js';
import { createSiteCheck, getSiteCheck, summary as siteSummary, cancelSiteCheck, removeSiteCheck, listSiteChecks, pageDetail, linksCsv, securityCsv, seoCsv, a11yCsv, pagesCsv, fileStem } from './sitecheck.js';
import * as mobile from './mobile.js';
import { streamReport } from './mobile-report.js';
import * as sdk from './android-sdk.js';
import * as virtual from './virtual.js';
import * as apptest from './apptest.js';
import { addApk, removeApk } from './apk.js';
import * as webtest from './webtest.js';
import * as loadPlans from './load-plans.js';
import { openStores, historyInfo } from './store.js';
import * as apiStore from './api-store.js';
import { sendRequest } from './api-send.js';
import { overview } from './overview.js';

const PORT = Number(process.env.PORT || 5177);
const HOST = process.env.HOST || '127.0.0.1';
const MAX_SESSIONS = Number(process.env.MAX_SESSIONS || 12);
const QA_AUTH = process.env.QA_AUTH || ''; // "user:password" enables HTTP Basic auth

const root = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 << 20 });
const sessions = new Set();

/* ---------------- Optional Basic auth (for LAN sharing) ---------------- */

function authorized(header) {
  if (!QA_AUTH) return true;
  const [scheme, value] = String(header || '').split(' ');
  if (scheme !== 'Basic' || !value) return false;
  const given = Buffer.from(Buffer.from(value, 'base64').toString());
  const expected = Buffer.from(QA_AUTH);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

app.use((req, res, next) => {
  if (authorized(req.headers.authorization)) return next();
  res.set('WWW-Authenticate', 'Basic realm="WEBARQ QA"').status(401).send('Authentication required');
});

/* ---------------- HTTP ---------------- */

app.get('/api/devices', (_req, res) => res.json({ devices: DEVICES, maxSessions: MAX_SESSIONS }));
app.get('/api/health', (_req, res) => res.json({ ok: true, sessions: sessions.size, maxSessions: MAX_SESSIONS, history: historyInfo() }));

/* Batch screenshots (see batch.js) */
const api = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (err) {
    if (res.headersSent) return res.destroy();
    res.status(err.status || 500).json({ error: err.message, code: err.code, params: err.params });
  }
};
app.use('/api/apitest', express.json({ limit: '80mb' })); // files to upload travel in the request
app.use(['/api/loadtest', '/api/loadplans'], express.json({ limit: '12mb' })); // the requests, and the form they come from
app.use('/api', express.json({ limit: '4mb' }));
/* Landing page (see overview.js) */
app.get('/api/overview', api(async () => ({ ...(await overview()), devices: sessions.size, history: historyInfo() })));
app.post('/api/batch', api((req) => createBatch(req.body)));
app.get('/api/batches', api(() => ({ batches: listBatches(), history: historyInfo() })));
// The full Lighthouse report. Its scripts run sandboxed (opaque origin), away from this app's
// storage, where the testers' saved logins are.
const sandboxReport = (res) => {
  res.set('Content-Security-Policy', 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals');
  res.set('X-Content-Type-Options', 'nosniff');
};
app.get('/api/lighthouse/:id', (req, res) => {
  const r = getReport(req.params.id);
  if (!r) return res.status(404).type('text/plain').send('This Lighthouse report has expired. Run Lighthouse again.');
  sandboxReport(res);
  if (req.query.download) res.attachment(r.name);
  res.type('html').send(r.html);
});
app.get('/api/batch/:id', api(async (req) => summary(await getBatch(req.params.id))));
// Without ?purge: stop a running batch. With ?purge=1: delete it for good.
const purge = (remove) => async (id) => (await remove(id), { ok: true });
app.delete('/api/batch/:id', api((req) => (req.query.purge ? purge(removeBatch)(req.params.id) : cancelBatch(req.params.id))));
app.get(
  '/api/batch/:id/shot/:i',
  api(async (req, res) => {
    const b = await getBatch(req.params.id);
    const thumb = req.query.thumb === '1';
    const variant = ['b', 'diff'].includes(req.query.v) ? req.query.v : '';
    const file = shotPath(b, req.params.i, thumb, variant);
    if (req.query.download === '1') res.attachment(`${variant ? `${variant}_` : ''}${itemFileName(b, b.items[Number(req.params.i)]).replace('/', '_')}`);
    res.set('Cache-Control', 'private, max-age=3600');
    return new Promise((resolve, reject) => res.sendFile(file, (err) => (err ? reject(err) : resolve())));
  }),
);
app.get('/api/batch/:id/zip', api(async (req, res) => streamZip(await getBatch(req.params.id), res)));

/* Site Audit module (see sitecheck.js) */
app.post('/api/sitecheck', api((req) => createSiteCheck(req.body)));
app.get('/api/sitechecks', api(() => ({ checks: listSiteChecks(), history: historyInfo() })));
app.get('/api/sitecheck/:id', api(async (req) => siteSummary(await getSiteCheck(req.params.id))));
app.delete('/api/sitecheck/:id', api((req) => (req.query.purge ? purge(removeSiteCheck)(req.params.id) : cancelSiteCheck(req.params.id))));
app.get('/api/sitecheck/:id/page/:u', api(async (req) => pageDetail(await getSiteCheck(req.params.id), req.params.u)));
for (const [name, make] of [['links', linksCsv], ['security', securityCsv], ['seo', seoCsv], ['a11y', a11yCsv], ['pages', pagesCsv]]) {
  app.get(
    `/api/sitecheck/:id/${name}.csv`,
    api(async (req, res) => {
      const j = await getSiteCheck(req.params.id);
      res.attachment(`${fileStem(j, name)}.csv`);
      res.type('text/csv; charset=utf-8').send(`\uFEFF${make(j)}`);
    }),
  );
}
/* Performa module (see perf.js) */
app.post(
  '/api/perf',
  api((req) => {
    // A load test running at the same time would skew the Lighthouse scores (and the other way round).
    if (loadTestRunning()) throw Object.assign(new CodedError('perf_load_running', {}, 'A load test is running: Lighthouse scores would be skewed. Wait for it to finish.'), { status: 409 });
    return createPerfCheck(req.body);
  }),
);
app.get('/api/perfs', api(() => ({ checks: listPerfChecks(), history: historyInfo() })));
app.get('/api/perf/:id', api(async (req) => perfSummary(await getPerfCheck(req.params.id))));
app.delete('/api/perf/:id', api((req) => (req.query.purge ? purge(removePerfCheck)(req.params.id) : cancelPerfCheck(req.params.id))));
app.get('/api/perf/:id/item/:i', api(async (req) => itemDetail(await getPerfCheck(req.params.id), req.params.i)));
app.get(
  '/api/perf/:id/report/:i',
  api(async (req, res) => {
    const j = await getPerfCheck(req.params.id);
    const file = reportPath(j, req.params.i);
    sandboxReport(res);
    if (req.query.download) res.attachment(reportFileName(j, req.params.i));
    res.type('html');
    return new Promise((resolve, reject) => res.sendFile(file, (err) => (err ? reject(err) : resolve())));
  }),
);
app.get(
  '/api/perf/:id/lighthouse.csv',
  api(async (req, res) => {
    const j = await getPerfCheck(req.params.id);
    res.attachment(`${perfStem(j)}.csv`);
    res.type('text/csv; charset=utf-8').send(`﻿${lighthouseCsv(j)}`);
  }),
);
app.get('/api/perf/:id/zip', api(async (req, res) => streamPerfZip(await getPerfCheck(req.params.id), res)));
/* Performa module, Load test (see loadtest.js) */
app.post('/api/loadtest', api(async (req) => createLoadTest(req.body, { busy: perfRunning, saved: await loadPlans.planLabel(req.body?.saved), form: loadPlans.formToKeep(req.body?.form) })));
app.get('/api/loadplans', api(async () => ({ plans: await loadPlans.listPlans() })));
app.post('/api/loadplans', api((req) => loadPlans.createPlan(req.body)));
app.get('/api/loadplans/:id', api((req) => loadPlans.getPlan(req.params.id)));
app.put('/api/loadplans/:id', api((req) => loadPlans.updatePlan(req.params.id, req.body)));
app.delete('/api/loadplans/:id', api((req) => purge(loadPlans.removePlan)(req.params.id)));
app.post('/api/loadtest/try', api((req) => tryLoadPlan(req.body)));
app.get('/api/loadtests', api(() => ({ tests: listLoadTests(), limits: LOAD_LIMITS, history: historyInfo() })));
app.get('/api/loadtest/:id', api(async (req) => loadSummary(await getLoadTest(req.params.id))));
app.get('/api/loadtest/:id/form', api(async (req) => loadPlans.formOfRun(await getLoadTest(req.params.id))));
app.get('/api/loadtest/:id/requests', api(async (req) => loadRequests(await getLoadTest(req.params.id), req.query)));
app.get('/api/loadtest/:id/sample/:n', api(async (req) => loadSample(await getLoadTest(req.params.id), req.params.n)));
app.delete('/api/loadtest/:id', api((req) => (req.query.purge ? purge(removeLoadTest)(req.params.id) : cancelLoadTest(req.params.id))));
for (const [name, make] of [
  ['timeline', timelineCsv],
  ['aggregate', aggregateCsv],
  ['errors', errorsCsv],
  ['requests', requestsCsv],
]) {
  app.get(
    `/api/loadtest/:id/${name}.csv`,
    api(async (req, res) => {
      const j = await getLoadTest(req.params.id);
      res.attachment(`${loadFileStem(j)}_${name}.csv`);
      res.type('text/csv; charset=utf-8').send(`﻿${make(j)}`);
    }),
  );
}
/* Pictures and files of the modules below. */
const sendFile = (res, file) => {
  res.set('Cache-Control', 'private, no-store');
  return new Promise((resolve, reject) => res.sendFile(file, (err) => (err ? reject(err) : resolve())));
};

/* Web Tests module (see webtest.js) */
app.get('/api/webtest', api(async () => ({ tests: await webtest.listTests(), runs: webtest.listRuns(), history: historyInfo() })));
app.post('/api/webtest/tests', api((req) => webtest.saveTest(req.body)));
app.get('/api/webtest/tests/:id', api((req) => webtest.getTest(req.params.id)));
app.delete('/api/webtest/tests/:id', api((req) => purge(webtest.removeTest)(req.params.id)));
app.post('/api/webtest/runs', api((req) => webtest.startRun(req.body)));
app.get('/api/webtest/runs/:id', api((req) => webtest.getRun(req.params.id)));
app.delete('/api/webtest/runs/:id', api((req) => (req.query.purge ? purge(webtest.removeRun)(req.params.id) : webtest.cancelRun(req.params.id))));
app.post('/api/webtest/runs/:id/hand/:k', api((req) => webtest.answerHand(req.params.id, req.params.k, req.body)));
app.get('/api/webtest/runs/:id/film/:k', api(async (req, res) => sendFile(res.type('application/octet-stream'), await webtest.runFilm(req.params.id, req.params.k))));
app.get('/api/webtest/runs/:id/shot/:k/:i', api(async (req, res) => sendFile(res, await webtest.runShot(req.params.id, req.params.k, req.params.i))));

/* Mobile App module (see mobile.js). The device itself is driven over /ws/mobile below. */
app.get('/api/mobile', api(() => mobile.listDevices()));
app.post('/api/mobile/connect', api((req) => mobile.connectDevice(req.body)));
app.post('/api/mobile/pair', api((req) => mobile.pairDevice(req.body)));
app.post('/api/mobile/emulator', api((req) => mobile.startEmulator(req.body)));
app.get('/api/mobile/tests', api(async () => ({ tests: await mobile.listTests() })));
app.post('/api/mobile/tests', api((req) => mobile.saveTest(req.body)));
app.get('/api/mobile/tests/:id', api((req) => mobile.getTest(req.params.id)));
app.delete('/api/mobile/tests/:id', api((req) => purge(mobile.removeTest)(req.params.id)));
app.get('/api/mobile/runs', api(() => ({ runs: mobile.listRuns(), history: historyInfo() })));
app.get('/api/mobile/runs/:id', api((req) => mobile.getRun(req.params.id)));
app.get('/api/mobile/runs/:id/shot/:i', api(async (req, res) => sendFile(res, await mobile.runShot(req.params.id, req.params.i))));
app.delete('/api/mobile/runs/:id', api((req) => purge(mobile.removeRun)(req.params.id)));
// Test an APK on virtual phones (see apptest.js, virtual.js and android-sdk.js).
app.get('/api/mobile/lab', api(() => apptest.labState()));
app.post('/api/mobile/sdk', api((req) => sdk.installPackages(req.body)));
app.delete('/api/mobile/sdk', api((req) => sdk.cancelInstall({ id: req.query.id })));
app.get('/api/mobile/sdk/licence/:id', api((req) => sdk.licenceText(req.params.id)));
app.delete(
  '/api/mobile/sdk/android/:api',
  api(async (req) => {
    await virtual.dropPhones(req.params.api);
    return sdk.removeImage(req.params.api);
  }),
);
app.post(
  '/api/mobile/virtual',
  api(async (req) => {
    if (apptest.appTestRunning()) throw Object.assign(new CodedError('mb_apptest_busy', {}, 'A test is running already: wait for it or stop it.'), { status: 409 });
    const { model, api: version, apk, fast, again } = req.body || {};
    const app = apk ? await apptest.appFor(apk, version) : null;
    // How the screen is drawn is fixed when a phone starts: for the other way, or when it was lost, it has to start again.
    const on = virtual.virtualPhones().find((p) => p.model === model && p.api === String(version) && p.state !== 'stopping');
    const other = !virtual.FIXED_GPU && typeof fast === 'boolean' && on?.fast !== fast;
    if (on && (again === true || on.broken || other)) await mobile.stopVirtual(on.name);
    const p = await virtual.startPhone({ model, api: version, app, fast });
    return { name: p.name, serial: p.serial };
  }),
);
app.delete('/api/mobile/virtual/:name', api((req) => mobile.stopVirtual(req.params.name, { take: req.query.take === '1' && fromHere(req) })));
app.post(
  '/api/mobile/apks',
  api((req) => {
    if (!sameOrigin(req)) throw Object.assign(new Error('Another website may not upload here.'), { status: 403 });
    return addApk(req, req.query.name);
  }),
);
app.delete('/api/mobile/apks/:id', api((req) => purge(removeApk)(req.params.id)));
app.post('/api/mobile/apptest', api((req) => apptest.startAppTest(req.body, { openAuto: mobile.openAuto, getTest: mobile.getTest })));
app.get('/api/mobile/apptests', api(() => ({ tests: apptest.listAppTests(), history: historyInfo() })));
app.get('/api/mobile/apptest/:id', api((req) => apptest.getAppTest(req.params.id)));
app.delete('/api/mobile/apptest/:id', api((req) => (req.query.purge ? purge(apptest.removeAppTest)(req.params.id) : apptest.cancelAppTest(req.params.id))));
app.get('/api/mobile/apptest/:id/shot/:name', api(async (req, res) => sendFile(res, await apptest.appTestShot(req.params.id, req.params.name))));
app.get(
  '/api/mobile/apptest/:id/results.csv',
  api(async (req, res) => {
    const { name, csv } = await apptest.appTestCsv(req.params.id);
    res.attachment(`app-test_${name}.csv`);
    res.type('text/csv; charset=utf-8').send(`\uFEFF${csv}`);
  }),
);
// The APK is the body itself (it can be hundreds of MB), streamed to disk.
app.post('/api/mobile/session/:id/apk', api((req) => mobile.getSession(req.params.id).install(req, req.query.name)));
app.get('/api/mobile/session/:id/:kind/:n', (req, res, next) => {
  if (!['shot', 'video'].includes(req.params.kind)) return next();
  return api((_req, r) => sendFile(r, mobile.sessionFile(mobile.getSession(req.params.id), req.params.kind, req.params.n)))(req, res);
});
app.post('/api/mobile/session/:id/report', api((req, res) => streamReport(mobile.getSession(req.params.id), res, req.body)));
app.get(
  '/api/mobile/session/:id/performance.csv',
  api((req, res) => {
    const s = mobile.getSession(req.params.id);
    res.attachment(`app-performance_${s.perf.pkg || 'android'}.csv`);
    res.type('text/csv; charset=utf-8').send(`\uFEFF${s.perfCsv()}`);
  }),
);
/* API Testing module (see api-store.js and api-send.js) */
app.get('/api/apitest', api(() => apiStore.workspace()));
app.post('/api/apitest/collections', api((req) => apiStore.createCollection(req.body)));
app.get('/api/apitest/collections/:id', api((req) => apiStore.getCollection(req.params.id)));
app.patch('/api/apitest/collections/:id', api((req) => apiStore.updateCollection(req.params.id, req.body)));
app.delete('/api/apitest/collections/:id', api((req) => purge(apiStore.removeCollection)(req.params.id)));
app.post('/api/apitest/collections/:id/items', api((req) => apiStore.addItem(req.params.id, req.body)));
app.put('/api/apitest/collections/:id/items/:item', api((req) => apiStore.updateItem(req.params.id, req.params.item, req.body)));
app.delete('/api/apitest/collections/:id/items/:item', api((req) => apiStore.removeItem(req.params.id, req.params.item)));
app.post('/api/apitest/collections/:id/items/:item/move', api((req) => apiStore.moveItem(req.params.id, req.params.item, req.body)));
app.post('/api/apitest/environments', api((req) => apiStore.createEnvironment(req.body)));
app.put('/api/apitest/environments/:id', api((req) => apiStore.updateEnvironment(req.params.id, req.body)));
app.delete('/api/apitest/environments/:id', api((req) => purge(apiStore.removeEnvironment)(req.params.id)));
app.post(
  '/api/apitest/send',
  api((req, res) => {
    // The tester pressed Cancel, or closed the page: stop waiting for the answer.
    const stop = new AbortController();
    res.on('close', () => !res.writableFinished && stop.abort());
    return sendRequest(req.body, stop.signal);
  }),
);
app.post('/api/sitemap', api((req) => readSitemap(req.body || {})));
app.use(express.static(path.join(root, '..', 'public')));
// Brand font served locally so the tool also works on an offline office network.
app.use('/fonts/plus-jakarta-sans', express.static(path.join(root, '..', 'node_modules', '@fontsource-variable', 'plus-jakarta-sans')));

/* ---------------- WebSocket: one socket = one live device ---------------- */

server.on('upgrade', (req, socket, head) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  if (pathname === '/ws/mobile' && authorized(req.headers.authorization) && sameOrigin(req)) {
    wss.handleUpgrade(req, socket, head, (ws) => mobileSocket(ws, searchParams.get('serial') || '', /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress || ''), { here: fromHere(req), take: searchParams.get('take') === '1' }));
    return;
  }
  if (pathname === '/ws/webtest' && authorized(req.headers.authorization) && sameOrigin(req)) {
    wss.handleUpgrade(req, socket, head, (ws) => handSocket(ws, searchParams.get('run'), searchParams.get('device')));
    return;
  }
  if (pathname !== '/ws' || !authorized(req.headers.authorization)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
});

/** A browser lets any website open a WebSocket to this computer; only this tool's own page may drive a phone. */
function sameOrigin(req) {
  if (!req.headers.origin) return true; // not a browser
  try {
    return new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] || req.headers.host);
  } catch {
    return false;
  }
}

/** A page on this computer itself, not one that comes in through a proxy. */
function fromHere(req) {
  return /^(::1|(::ffff:)?127\.)/.test(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'];
}

/** One socket = one phone or emulator in use (see mobile.js). Commands: { id, cmd, args } → { t: 'reply', id, … }. */
async function mobileSocket(ws, serial, local, { here, take }) {
  const json = (obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));
  const problem = (err) => ({ error: String(err?.message || err).split('\n')[0], code: err?.code, params: err?.params });
  const client = {
    json,
    local, // a page on this computer: size of the pictures does not matter
    here,
    frame: (buf) => new Promise((resolve) => (ws.readyState === ws.OPEN ? ws.send(buf, { binary: true }, () => resolve()) : resolve())),
  };
  let session = null;
  ws.on('close', () => session?.detach(client));
  ws.on('error', () => {});
  ws.on('message', async (data, isBinary) => {
    if (isBinary || !session) return;
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    try {
      json({ t: 'reply', id: msg?.id, result: await mobile.runCommand(session, msg?.cmd, msg?.args) });
    } catch (err) {
      json({ t: 'reply', id: msg?.id, ...problem(err) });
    }
  });
  try {
    session = await mobile.openSession(serial, client, { take });
    if (ws.readyState !== ws.OPEN) session.detach(client); // the page was closed while the device was opening
  } catch (err) {
    json({ t: 'closed', ...problem(err) });
    ws.close();
  }
}

/** The screen of a web test that waits for a step by hand (see webtest.js). Same messages as a live device. */
function handSocket(ws, run, device) {
  const client = {
    sendJson: (obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj)),
    sendFrame: (buf) => new Promise((resolve) => (ws.readyState === ws.OPEN ? ws.send(buf, { binary: true }, () => resolve()) : resolve())),
    end: () => ws.close(),
  };
  ws.on('error', () => {});
  let hand;
  try {
    hand = webtest.handOf(run, device);
  } catch {
    return ws.close();
  }
  ws.on('close', () => hand.leave(client));
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    try {
      hand.input(client, JSON.parse(data.toString())).catch(() => {}); // a page that is just changing
    } catch {
      /* not a message of ours */
    }
  });
  return hand.show(client);
}

wss.on('connection', (ws) => {
  if (sessions.size >= MAX_SESSIONS) {
    ws.send(JSON.stringify({ t: 'error', fatal: true, code: 'session_limit', params: { max: MAX_SESSIONS }, message: `Limit of ${MAX_SESSIONS} active sessions reached. Close another device first.` }));
    ws.close();
    return;
  }

  const session = new Session({
    sendJson: (obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj)),
    sendFrame: (buf) =>
      new Promise((resolve) => {
        if (ws.readyState !== ws.OPEN) return resolve();
        ws.send(buf, { binary: true }, () => resolve());
      }),
    onIdle: () => {
      ws.send(JSON.stringify({ t: 'error', fatal: true, code: 'idle', message: 'Session closed due to inactivity.' }));
      ws.close();
    },
  });
  sessions.add(session);

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    session.handle(msg).catch((err) => {
      const message = String(err?.message || err).split('\n')[0];
      console.error('[session]', msg.t, message);
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: 'error', message, code: err?.code, params: err?.params }));
    });
  });

  ws.on('close', () => {
    sessions.delete(session);
    session.dispose();
  });
});

// Started twice: stop here. Reading the saved results removes the folders of unfinished runs, and for a
// second server those are the ones the first is working on.
await new Promise((resolve) => {
  const probe = net.createServer();
  probe.once('error', (err) => {
    if (err.code !== 'EADDRINUSE') console.error(err.message);
    else console.error(`Port ${PORT} is in use: the dashboard is probably running already. Open http://localhost:${PORT}, or stop that one first (or set another PORT).`);
    process.exit(1);
  });
  probe.listen(PORT, HOST, () => probe.close(resolve));
});

// Saved results (server/store.js): read before the first request can ask for one.
const history = await openStores();
console.log(`Saved results: ${history.root} (kept ${Math.round((history.keepMs / 86_400_000) * 100) / 100} days, at most ${Math.round((history.maxBytes / 1024 ** 3) * 10) / 10} GB)`);

server.listen(PORT, HOST, () => {
  console.log(`WEBARQ QA Responsive Live → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (HOST === '0.0.0.0' && !QA_AUTH) console.warn('Warning: exposed on the network without QA_AUTH.');
});

async function shutdown() {
  await mobile.closeMobile(); // phones are left as they were found
  for (const s of sessions) await s.dispose();
  await closeAllBrowsers();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

/**
 * Playwright sometimes throws from inside its own event handlers, e.g. WebKit's
 * "Assertion error" in WKPage._onTargetCreated when a page re-navigates itself while a
 * cross-process navigation is still pending. Uncaught, that kills the server and every device
 * of every tester. Instead, reopen only the devices of that engine that were navigating.
 */
function onPlaywrightFailure(kind, err) {
  const engine = engineOfError(err);
  console.error(`[${kind}]`, engine ? `(playwright/${engine})` : '', err?.stack || err);
  if (!engine) return false;
  const pool = [...sessions].filter((s) => engine === 'unknown' || s.engine === engine);
  const recent = pool.filter((s) => Date.now() - (s.lastNavAt || 0) < 15_000);
  for (const s of recent.length ? recent : pool) s.recover();
  return true;
}

process.on('uncaughtException', (err) => {
  // Anything not from Playwright is a real bug in this server: keep the default crash.
  if (!onPlaywrightFailure('uncaughtException', err)) process.exit(1);
});
process.on('unhandledRejection', (err) => {
  onPlaywrightFailure('unhandledRejection', err);
});
