import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { DEVICES } from './devices.js';
import { Session, closeAllBrowsers, engineOfError } from './session.js';
import { getReport } from './lighthouse.js';
import { createBatch, getBatch, summary, cancelBatch, removeBatch, shotPath, itemFileName, streamZip, readSitemap, listBatches } from './batch.js';
import { createLoadTest, getLoadTest, cancelLoadTest, removeLoadTest, listLoadTests, loadSummary, loadTestRunning, timelineCsv, endpointsCsv, loadFileStem, LOAD_LIMITS } from './loadtest.js';
import { CodedError } from './session.js';
import { createPerfCheck, getPerfCheck, summary as perfSummary, cancelPerfCheck, removePerfCheck, listPerfChecks, itemDetail, reportPath, reportFileName, lighthouseCsv, streamPerfZip, fileStem as perfStem, LIMITS as PERF_LIMITS } from './perf.js';
import { createSiteCheck, getSiteCheck, summary as siteSummary, cancelSiteCheck, removeSiteCheck, listSiteChecks, pageDetail, linksCsv, securityCsv, pagesCsv, fileStem } from './sitecheck.js';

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
app.get('/api/health', (_req, res) => res.json({ ok: true, sessions: sessions.size, maxSessions: MAX_SESSIONS }));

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
app.use('/api', express.json({ limit: '4mb' }));
app.post('/api/batch', api((req) => createBatch(req.body)));
app.get('/api/batches', api(() => ({ batches: listBatches() })));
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
app.get('/api/batch/:id', api((req) => summary(getBatch(req.params.id))));
app.delete('/api/batch/:id', api((req) => (req.query.purge ? (removeBatch(req.params.id), { ok: true }) : cancelBatch(req.params.id))));
app.get(
  '/api/batch/:id/shot/:i',
  api((req, res) => {
    const b = getBatch(req.params.id);
    const thumb = req.query.thumb === '1';
    const variant = ['b', 'diff'].includes(req.query.v) ? req.query.v : '';
    const file = shotPath(b, req.params.i, thumb, variant);
    if (req.query.download === '1') res.attachment(`${variant ? `${variant}_` : ''}${itemFileName(b, b.items[Number(req.params.i)]).replace('/', '_')}`);
    res.set('Cache-Control', 'private, max-age=3600');
    return new Promise((resolve, reject) => res.sendFile(file, (err) => (err ? reject(err) : resolve())));
  }),
);
app.get('/api/batch/:id/zip', api((req, res) => streamZip(getBatch(req.params.id), res)));

/* Security & Link module (see sitecheck.js) */
app.post('/api/sitecheck', api((req) => createSiteCheck(req.body)));
app.get('/api/sitechecks', api(() => ({ checks: listSiteChecks() })));
app.get('/api/sitecheck/:id', api((req) => siteSummary(getSiteCheck(req.params.id))));
app.delete('/api/sitecheck/:id', api((req) => (req.query.purge ? (removeSiteCheck(req.params.id), { ok: true }) : cancelSiteCheck(req.params.id))));
app.get('/api/sitecheck/:id/page/:u', api((req) => pageDetail(getSiteCheck(req.params.id), req.params.u)));
for (const [name, make] of [['links', linksCsv], ['security', securityCsv], ['pages', pagesCsv]]) {
  app.get(
    `/api/sitecheck/:id/${name}.csv`,
    api((req, res) => {
      const j = getSiteCheck(req.params.id);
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
app.get('/api/perfs', api(() => ({ checks: listPerfChecks(), limits: PERF_LIMITS })));
app.get('/api/perf/:id', api((req) => perfSummary(getPerfCheck(req.params.id))));
app.delete('/api/perf/:id', api((req) => (req.query.purge ? (removePerfCheck(req.params.id), { ok: true }) : cancelPerfCheck(req.params.id))));
app.get('/api/perf/:id/item/:i', api((req) => itemDetail(getPerfCheck(req.params.id), req.params.i)));
app.get(
  '/api/perf/:id/report/:i',
  api((req, res) => {
    const j = getPerfCheck(req.params.id);
    const file = reportPath(j, req.params.i);
    sandboxReport(res);
    if (req.query.download) res.attachment(reportFileName(j, req.params.i));
    res.type('html');
    return new Promise((resolve, reject) => res.sendFile(file, (err) => (err ? reject(err) : resolve())));
  }),
);
app.get(
  '/api/perf/:id/lighthouse.csv',
  api((req, res) => {
    const j = getPerfCheck(req.params.id);
    res.attachment(`${perfStem(j)}.csv`);
    res.type('text/csv; charset=utf-8').send(`﻿${lighthouseCsv(j)}`);
  }),
);
app.get('/api/perf/:id/zip', api((req, res) => streamPerfZip(getPerfCheck(req.params.id), res)));
/* Performa module, Load test (see loadtest.js) */
app.post('/api/loadtest', api((req) => createLoadTest(req.body, { busy: () => listPerfChecks().some((c) => c.status === 'running') })));
app.get('/api/loadtests', api(() => ({ tests: listLoadTests(), limits: LOAD_LIMITS })));
app.get('/api/loadtest/:id', api((req) => loadSummary(getLoadTest(req.params.id))));
app.delete('/api/loadtest/:id', api((req) => (req.query.purge ? (removeLoadTest(req.params.id), { ok: true }) : cancelLoadTest(req.params.id))));
for (const [name, make] of [
  ['timeline', timelineCsv],
  ['endpoints', endpointsCsv],
]) {
  app.get(
    `/api/loadtest/:id/${name}.csv`,
    api((req, res) => {
      const j = getLoadTest(req.params.id);
      res.attachment(`${loadFileStem(j)}_${name}.csv`);
      res.type('text/csv; charset=utf-8').send(`﻿${make(j)}`);
    }),
  );
}
app.post('/api/sitemap', api((req) => readSitemap(req.body || {})));
app.use(express.static(path.join(root, '..', 'public')));
// Brand font served locally so the tool also works on an offline office network.
app.use('/fonts/plus-jakarta-sans', express.static(path.join(root, '..', 'node_modules', '@fontsource-variable', 'plus-jakarta-sans')));

/* ---------------- WebSocket: one socket = one live device ---------------- */

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname !== '/ws' || !authorized(req.headers.authorization)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
});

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

server.listen(PORT, HOST, () => {
  console.log(`WEBARQ QA Responsive Live → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (HOST === '0.0.0.0' && !QA_AUTH) console.warn('Warning: exposed on the network without QA_AUTH.');
});

async function shutdown() {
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
