/* Performa module, Load test tab: many simulated users send HTTP requests (pages and API calls) to one
 * site for a few minutes; the server measures requests per second, response times and errors, second
 * by second and per URL (server/loadtest.js). Drawn inside the Performa module (public/perf.js). */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, serverFetch } from './dom.js';
import { loadAuth, startExtras } from './logins.js';

addStrings({
  en: {
    'lt.lead': 'Many users at the same time on one site, for a few minutes: requests per second, response times and errors, second by second and per URL. Plain HTTP requests from the QA server: a page is one request, its images and scripts are not fetched.',
    'lt.pages': 'Pages (GET)',
    'lt.apis': 'API requests (POST)',
    'lt.apiAdd': '+ API request',
    'lt.apiRemove': 'Remove',
    'lt.apiUrlPh': 'https://staging.example.com/api/search',
    'lt.apiBodyPh': 'Body, e.g. {"q": "test"}',
    'lt.apiHeadersPh': 'Headers, one per line, e.g. X-Api-Key: abc',
    'lt.apiWarn': 'POST requests are sent for real, by every user, again and again: an order, contact form or sign-up creates real data and emails. Use an endpoint that changes nothing (search, a calculation), or a test environment.',
    'lt.users': 'Users',
    'lt.usersTitle': 'Simulated users at the same time. Each sends a request, waits for the answer, pauses and sends the next one.',
    'lt.duration': 'Duration',
    'lt.ramp': 'Ramp-up',
    'lt.rampTitle': 'Users join one by one over this time instead of all at once, so the point where the server slows down is visible.',
    'lt.rampNone': 'all at once',
    'lt.think': 'Pause',
    'lt.thinkTitle': 'How long a user waits between two requests (± 50 %), like a visitor reading a page. Without a pause each user sends requests as fast as the server answers.',
    'lt.thinkNone': 'no pause',
    'lt.sec': ({ n }) => `${n} s`,
    'lt.min': ({ n }) => `${n} min`,
    'lt.limits': ({ users, min, rate, p95 }) => `Fixed limits: at most ${users} users for ${min} minutes. The test stops by itself when more than ${rate} % of the requests fail or p95 is over ${p95} s. One load test at a time, never while a Lighthouse measurement runs.`,
    'lt.consent': 'I may put load on this server (a staging server, or a client server with permission). A load test can slow the site down for everyone using it.',
    'lt.start': 'Start load test',
    'lt.starting': 'Starting…',
    'lt.estimate': ({ urls, posts }) => `${urls} URL${urls === 1 ? '' : 's'}${posts ? `, of which ${posts} POST` : ''}`,
    'lt.running': ({ s, total, users }) => `Running… ${s} / ${total} s · ${users} users`,
    'lt.done': 'Done',
    'lt.cancelled': 'Stopped by the tester',
    'lt.stop.error_rate': ({ rate }) => `Stopped by itself: ${rate} % of the requests failed`,
    'lt.stop.slow': ({ p95 }) => `Stopped by itself: p95 reached ${(p95 / 1000).toFixed(1)} s`,
    'lt.stop.stalled': ({ s }) => `Stopped by itself: no answer for ${s} s`,
    'lt.stop.internal': 'The test failed on the QA server',
    'lt.meta': ({ origin, users, duration, time }) => `${origin} · ${users} users · ${duration} · ${time}`,
    'lt.new': 'New load test',
    'lt.hint.blocked': 'Many 403 / 429 answers: a firewall or CDN (Cloudflare, Akamai) probably blocked the load, not the site itself. Ask for the QA server\'s IP or the user agent "WEBARQ-QA-LoadTest" to be allowed, or test the origin server directly.',
    'lt.hint.unavailable': 'Many 503 answers: the server (or its load balancer) refused work because it was overloaded.',
    'lt.stat.requests': 'requests',
    'lt.stat.rps': 'requests / second (average)',
    'lt.stat.p50': 'median response time (p50)',
    'lt.stat.p95': '95 % answered within (p95)',
    'lt.stat.p99': '99 % answered within (p99)',
    'lt.stat.errors': 'errors',
    'lt.chart.rps': 'Requests per second',
    'lt.chart.p95': 'Response time p95',
    'lt.chart.ok': 'Answered',
    'lt.chart.err': 'Errors',
    'lt.chart.empty': 'The first second is being measured…',
    'lt.tip': ({ t: s, users, requests, errors, p50, p95 }) => `Second ${s} · ${users} users\n${requests} requests · ${errors} errors\np50 ${p50} · p95 ${p95}`,
    'lt.col.url': 'URL',
    'lt.col.requests': 'Requests',
    'lt.col.errors': 'Errors',
    'lt.col.codes': 'Answers',
    'lt.total': 'Total',
    'lt.history': 'Earlier load tests (kept for an hour)',
    'lt.noHistory': 'No earlier load tests on the server.',
    'lt.histItem': ({ users, s, p95, err }) => `${users} users · ${s} · p95 ${p95} · ${err} errors`,
    'lt.gone': 'This load test no longer exists (results are kept for an hour).',
    'lt.done.toast': 'Load test finished.',
    'lt.err.timeout': 'timeout',
    'err.load_no_consent': 'Confirm that you may put load on this server.',
    'err.load_bad_method': ({ method }) => `${method} is not supported: use GET or POST.`,
    'err.load_bad_url': ({ url }) => `Not a valid URL: ${url}`,
    'err.load_unsafe_url': ({ url }) => `${url} looks like a logout, delete or cart link: it is not sent.`,
    'err.load_body_too_big': ({ kb }) => `A request body can be at most ${kb} KB.`,
    'err.load_no_requests': 'Enter at least one URL.',
    'err.load_too_many_requests': ({ max }) => `At most ${max} URLs in one load test.`,
    'err.load_too_many_posts': ({ max }) => `At most ${max} POST requests in one load test.`,
    'err.load_mixed_hosts': ({ origin }) => `All URLs must be on ${origin}: one load test puts load on one site.`,
    'err.load_too_many_users': ({ max }) => `Between 1 and ${max} users.`,
    'err.load_bad_duration': ({ max }) => `Between 10 and ${max} seconds.`,
    'err.load_busy': 'A load test is already running (maybe from another tester). Wait for it to finish.',
    'err.load_perf_running': 'A Lighthouse measurement is running: the two would skew each other. Wait for it to finish.',
    'err.load_gone': 'This load test no longer exists (results are kept for an hour).',
  },
  id: {
    'lt.lead': 'Banyak pengguna sekaligus di satu situs selama beberapa menit: request per detik, waktu respons, dan error, per detik dan per URL. Berupa request HTTP biasa dari server QA: satu halaman adalah satu request, gambar dan script-nya tidak diambil.',
    'lt.pages': 'Halaman (GET)',
    'lt.apis': 'Request API (POST)',
    'lt.apiAdd': '+ Request API',
    'lt.apiRemove': 'Hapus',
    'lt.apiUrlPh': 'https://staging.example.com/api/search',
    'lt.apiBodyPh': 'Body, misalnya {"q": "test"}',
    'lt.apiHeadersPh': 'Header, satu per baris, misalnya X-Api-Key: abc',
    'lt.apiWarn': 'Request POST benar-benar dikirim, oleh setiap pengguna, berulang-ulang: pesanan, form kontak, atau pendaftaran akan membuat data dan email sungguhan. Pakai endpoint yang tidak mengubah apa pun (pencarian, perhitungan), atau lingkungan uji.',
    'lt.users': 'Pengguna',
    'lt.usersTitle': 'Jumlah pengguna simulasi sekaligus. Masing-masing mengirim request, menunggu jawabannya, jeda, lalu mengirim request berikutnya.',
    'lt.duration': 'Durasi',
    'lt.ramp': 'Ramp-up',
    'lt.rampTitle': 'Pengguna masuk satu per satu selama waktu ini, tidak sekaligus, jadi titik saat server mulai melambat terlihat.',
    'lt.rampNone': 'sekaligus',
    'lt.think': 'Jeda',
    'lt.thinkTitle': 'Berapa lama pengguna menunggu di antara dua request (± 50 %), seperti pengunjung yang membaca halaman. Tanpa jeda, setiap pengguna mengirim request secepat server menjawab.',
    'lt.thinkNone': 'tanpa jeda',
    'lt.sec': ({ n }) => `${n} dtk`,
    'lt.min': ({ n }) => `${n} mnt`,
    'lt.limits': ({ users, min, rate, p95 }) => `Batas tetap: paling banyak ${users} pengguna selama ${min} menit. Tes berhenti sendiri bila lebih dari ${rate} % request gagal atau p95 lebih dari ${p95} detik. Satu load test dalam satu waktu, dan tidak saat pengukuran Lighthouse berjalan.`,
    'lt.consent': 'Saya berwenang memberi beban pada server ini (server staging, atau server klien dengan izin). Load test bisa membuat situs lambat bagi semua penggunanya.',
    'lt.start': 'Mulai load test',
    'lt.starting': 'Memulai…',
    'lt.estimate': ({ urls, posts }) => `${urls} URL${posts ? `, ${posts} di antaranya POST` : ''}`,
    'lt.running': ({ s, total, users }) => `Berjalan… ${s} / ${total} dtk · ${users} pengguna`,
    'lt.done': 'Selesai',
    'lt.cancelled': 'Dihentikan tester',
    'lt.stop.error_rate': ({ rate }) => `Berhenti sendiri: ${rate} % request gagal`,
    'lt.stop.slow': ({ p95 }) => `Berhenti sendiri: p95 mencapai ${(p95 / 1000).toFixed(1).replace('.', ',')} detik`,
    'lt.stop.stalled': ({ s }) => `Berhenti sendiri: tidak ada jawaban selama ${s} detik`,
    'lt.stop.internal': 'Tes gagal di server QA',
    'lt.meta': ({ origin, users, duration, time }) => `${origin} · ${users} pengguna · ${duration} · ${time}`,
    'lt.new': 'Load test baru',
    'lt.hint.blocked': 'Banyak jawaban 403 / 429: kemungkinan firewall atau CDN (Cloudflare, Akamai) yang memblokir beban, bukan situsnya. Minta agar IP server QA atau user agent "WEBARQ-QA-LoadTest" diizinkan, atau uji server origin langsung.',
    'lt.hint.unavailable': 'Banyak jawaban 503: server (atau load balancer-nya) menolak pekerjaan karena kelebihan beban.',
    'lt.stat.requests': 'request',
    'lt.stat.rps': 'request / detik (rata-rata)',
    'lt.stat.p50': 'waktu respons tengah (p50)',
    'lt.stat.p95': '95 % dijawab dalam (p95)',
    'lt.stat.p99': '99 % dijawab dalam (p99)',
    'lt.stat.errors': 'error',
    'lt.chart.rps': 'Request per detik',
    'lt.chart.p95': 'Waktu respons p95',
    'lt.chart.ok': 'Dijawab',
    'lt.chart.err': 'Error',
    'lt.chart.empty': 'Detik pertama sedang diukur…',
    'lt.tip': ({ t: s, users, requests, errors, p50, p95 }) => `Detik ${s} · ${users} pengguna\n${requests} request · ${errors} error\np50 ${p50} · p95 ${p95}`,
    'lt.col.url': 'URL',
    'lt.col.requests': 'Request',
    'lt.col.errors': 'Error',
    'lt.col.codes': 'Jawaban',
    'lt.total': 'Total',
    'lt.history': 'Load test sebelumnya (disimpan satu jam)',
    'lt.noHistory': 'Belum ada load test di server.',
    'lt.histItem': ({ users, s, p95, err }) => `${users} pengguna · ${s} · p95 ${p95} · ${err} error`,
    'lt.gone': 'Load test ini sudah tidak ada (hasil disimpan satu jam).',
    'lt.done.toast': 'Load test selesai.',
    'lt.err.timeout': 'timeout',
    'err.load_no_consent': 'Centang dulu bahwa Anda berwenang memberi beban pada server ini.',
    'err.load_bad_method': ({ method }) => `${method} tidak didukung: pakai GET atau POST.`,
    'err.load_bad_url': ({ url }) => `Bukan URL yang valid: ${url}`,
    'err.load_unsafe_url': ({ url }) => `${url} terlihat seperti link logout, hapus, atau keranjang: tidak dikirim.`,
    'err.load_body_too_big': ({ kb }) => `Body request paling besar ${kb} KB.`,
    'err.load_no_requests': 'Isi paling sedikit satu URL.',
    'err.load_too_many_requests': ({ max }) => `Paling banyak ${max} URL dalam satu load test.`,
    'err.load_too_many_posts': ({ max }) => `Paling banyak ${max} request POST dalam satu load test.`,
    'err.load_mixed_hosts': ({ origin }) => `Semua URL harus di ${origin}: satu load test membebani satu situs.`,
    'err.load_too_many_users': ({ max }) => `Antara 1 dan ${max} pengguna.`,
    'err.load_bad_duration': ({ max }) => `Antara 10 dan ${max} detik.`,
    'err.load_busy': 'Sudah ada load test yang berjalan (mungkin dari tester lain). Tunggu sampai selesai.',
    'err.load_perf_running': 'Pengukuran Lighthouse sedang berjalan: keduanya akan saling mengganggu. Tunggu sampai selesai.',
    'err.load_gone': 'Load test ini sudah tidak ada (hasil disimpan satu jam).',
  },
});

const SESSION_KEY = 'wqa:load';
const FORM_KEY = 'wqa:load:form';
const USERS = [10, 25, 50, 100, 150, 200];
const DURATIONS = [30, 60, 120, 180, 300];
const RAMPS = [0, 10, 30, 60, 120];
const THINKS = [0, 500, 1000, 3000];

let ctx = { root: null, active: () => false, badge: () => {}, header: () => null, segmented: null };
let current = null;
let history = [];
let limits = null;
let pollTimer = null;
let view = null;
let consent = false; // never remembered: asked again for every test
const form = loadForm();

function loadForm() {
  const base = { mode: 'single', url: '', urls: '', sitemap: '', apis: [], users: 25, durationSec: 60, rampSec: 10, thinkMs: 1000 };
  try {
    const saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}');
    return { ...base, ...saved, apis: Array.isArray(saved.apis) ? saved.apis : [] };
  } catch {
    return base;
  }
}
const saveForm = () => localStorage.setItem(FORM_KEY, JSON.stringify(form));

const errText = (body, fallback) => {
  if (!body?.code) return body?.error || fallback;
  const s = t(`err.${body.code}`, body.params || {});
  return s === `err.${body.code}` ? body.error : s;
};

async function api(path, opts = {}) {
  const res = await serverFetch(`/api${path}`, {
    ...opts,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(errText(body, res.statusText)), { status: res.status, body });
  return body;
}

const lang = () => document.documentElement.lang || undefined;
const timeLabel = (ms) => new Date(ms).toLocaleString(lang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const parseUrls = (text) =>
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
const ms = (v) => (typeof v !== 'number' ? '–' : v >= 1000 ? `${(v / 1000).toLocaleString(lang(), { maximumFractionDigits: 2 })} s` : `${Math.round(v)} ms`);
const int = (v) => (typeof v === 'number' ? Math.round(v).toLocaleString(lang()) : '–');
const pct = (v) => `${(100 * v).toLocaleString(lang(), { maximumFractionDigits: v < 0.01 && v > 0 ? 2 : 1 })} %`;
const durationText = (s) => (s % 60 === 0 ? t('lt.min', { n: s / 60 }) : t('lt.sec', { n: s }));
const pathOf = (url) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
};

/** "Name: value" lines → { name: value }. */
function parseHeaders(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/* ---------------- Life cycle (called by perf.js) ---------------- */

export function initLoad(c) {
  ctx = { ...ctx, ...c };
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) load(id, { quiet: true });
  else refreshHistory();
}

export function renderLoad() {
  view = null;
  draw();
  refreshHistory();
}

async function load(id, { quiet = false } = {}) {
  try {
    current = await api(`/loadtest/${id}`);
    sessionStorage.setItem(SESSION_KEY, id);
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(SESSION_KEY);
      if (current?.id === id) current = null;
      if (!quiet) toast(t('lt.gone'));
    } else if (!quiet) toast(err.message);
  }
  updateBadge();
  if (ctx.active()) draw();
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (current?.status !== 'running') return;
  pollTimer = setTimeout(() => {
    const id = current?.id;
    if (!id) return;
    api(`/loadtest/${id}`)
      .then((next) => {
        const finished = current?.id === id && current.status === 'running' && next.status !== 'running';
        current = next;
        if (finished) {
          refreshHistory();
          if (!ctx.active()) toast(t('lt.done.toast'), 'info');
        }
      })
      .catch((err) => {
        if (err.status === 404) {
          sessionStorage.removeItem(SESSION_KEY);
          current = null;
        }
      })
      .finally(() => {
        updateBadge();
        if (ctx.active()) draw();
        schedulePoll();
      });
  }, ctx.active() ? 1000 : 5000);
}

function updateBadge() {
  ctx.badge(current?.status === 'running' ? `${current.elapsedSec}s` : null);
}

function refreshHistory() {
  api('/loadtests')
    .then((res) => {
      history = res.tests;
      limits = res.limits;
      if (ctx.active() && !current) draw();
      else if (view?.history) fillHistory(view.history);
    })
    .catch(() => {});
}

/* ---------------- Drawing ---------------- */

function draw() {
  if (!ctx.root || !ctx.active()) return;
  if (current) drawResults();
  else drawSetup();
}

function drawSetup() {
  view = null;
  const redraw = () => (saveForm(), drawSetup());
  const start = el('button', { type: 'button', className: 'btn primary', textContent: t('lt.start') });
  const estimate = el('span', { className: 'sc-note' });

  /* Pages: one URL, a list, or a sitemap read into the list */
  const modes = ctx.segmented(
    ['single', 'list', 'sitemap'].map((m) => [m, t(`sc.mode.${m}`)]),
    form.mode,
    (m) => ((form.mode = m), redraw()),
  );
  let pageField;
  if (form.mode === 'single') {
    const input = el('input', { type: 'text', className: 'sc-input', value: form.url, placeholder: t('sc.urlPh'), spellcheck: false });
    input.addEventListener('input', () => ((form.url = input.value), saveForm(), update()));
    pageField = el('div', { className: 'sc-row' }, [input]);
  } else if (form.mode === 'sitemap') {
    const sm = el('input', { type: 'text', className: 'sc-input', value: form.sitemap, placeholder: t('sc.sitemapPh'), spellcheck: false });
    const read = el('button', { type: 'button', className: 'btn', textContent: t('sc.readSitemap') });
    sm.addEventListener('input', () => ((form.sitemap = sm.value), saveForm()));
    sm.addEventListener('keydown', (e) => e.key === 'Enter' && read.click());
    read.addEventListener('click', async () => {
      if (!sm.value.trim()) return sm.focus();
      read.disabled = true;
      read.textContent = t('sc.reading');
      try {
        const res = await api('/sitemap', { method: 'POST', body: { url: sm.value.trim(), auth: loadAuth() } });
        if (!res.urls.length) return toast(t('sc.sitemapEmpty'));
        form.urls = res.urls.slice(0, (limits?.requests || 100) - form.apis.length).join('\n');
        form.mode = 'list';
        toast(t('sc.sitemapLoaded', { n: res.urls.length }), 'info');
        redraw();
      } catch (err) {
        toast(err.message);
      } finally {
        read.disabled = false;
        read.textContent = t('sc.readSitemap');
      }
    });
    pageField = el('div', { className: 'sc-row' }, [sm, read]);
  } else {
    pageField = el('textarea', { value: form.urls, placeholder: t('sc.listPh'), spellcheck: false, rows: 6 });
    pageField.addEventListener('input', () => ((form.urls = pageField.value), saveForm(), update()));
  }

  /* API requests (POST) */
  const apiRows = form.apis.map((a, i) => {
    const url = el('input', { type: 'text', className: 'sc-input', value: a.url || '', placeholder: t('lt.apiUrlPh'), spellcheck: false });
    url.addEventListener('input', () => ((a.url = url.value), saveForm(), update()));
    const body = el('textarea', { className: 'lt-api-body', value: a.body || '', placeholder: t('lt.apiBodyPh'), spellcheck: false, rows: 3 });
    body.addEventListener('input', () => ((a.body = body.value), saveForm()));
    const headers = el('textarea', { className: 'lt-api-body', value: a.headers || '', placeholder: t('lt.apiHeadersPh'), spellcheck: false, rows: 3 });
    headers.addEventListener('input', () => ((a.headers = headers.value), saveForm()));
    const remove = el('button', { type: 'button', className: 'btn small ghost', textContent: t('lt.apiRemove'), onclick: () => (form.apis.splice(i, 1), redraw()) });
    return el('div', { className: 'lt-api' }, [el('div', { className: 'sc-row' }, [el('span', { className: 'lt-method', textContent: 'POST' }), url, remove]), el('div', { className: 'lt-api-fields' }, [body, headers])]);
  });
  const addApi = el('button', { type: 'button', className: 'btn small', textContent: t('lt.apiAdd'), disabled: form.apis.length >= (limits?.posts || 10), onclick: () => (form.apis.push({ url: '', body: '', headers: '' }), redraw()) });

  /* Load */
  const select = (key, values, label, title, value, onPick) => {
    const sel = el('select', { title }, values.map((v) => el('option', { value: v, textContent: label(v), selected: v === value })));
    sel.addEventListener('change', () => (onPick(Number(sel.value)), saveForm(), update()));
    return el('label', { title }, [el('span', { textContent: t(key) }), sel]);
  };
  const maxUsers = limits?.users || 200;
  const maxSec = limits?.durationSec || 300;
  const options = el('div', { className: 'sc-row pf-options' }, [
    select('lt.users', USERS.filter((n) => n <= maxUsers), String, t('lt.usersTitle'), form.users, (v) => (form.users = v)),
    select('lt.duration', DURATIONS.filter((n) => n <= maxSec), durationText, '', form.durationSec, (v) => (form.durationSec = v)),
    select('lt.ramp', RAMPS, (v) => (v ? durationText(v) : t('lt.rampNone')), t('lt.rampTitle'), form.rampSec, (v) => (form.rampSec = v)),
    select('lt.think', THINKS, (v) => (v ? t('lt.sec', { n: (v / 1000).toLocaleString(lang()) }) : t('lt.thinkNone')), t('lt.thinkTitle'), form.thinkMs, (v) => (form.thinkMs = v)),
  ]);
  const limitsNote = el('p', { className: 'sc-note pf-limits-line', textContent: limits ? t('lt.limits', { users: limits.users, min: limits.durationSec / 60, rate: Math.round(limits.stopErrorRate * 100), p95: limits.stopP95Ms / 1000 }) : '' });

  const box = el('input', { type: 'checkbox', checked: consent });
  box.addEventListener('change', () => ((consent = box.checked), update()));
  const consentRow = el('label', { className: 'toggle lt-consent' }, [box, el('span', { textContent: t('lt.consent') })]);

  const requests = () => [
    ...(form.mode === 'single' ? [form.url.trim()].filter(Boolean) : form.mode === 'list' ? parseUrls(form.urls) : []).map((url) => ({ method: 'GET', url })),
    ...form.apis.filter((a) => a.url?.trim()).map((a) => ({ method: 'POST', url: a.url.trim(), body: a.body || '', headers: parseHeaders(a.headers) })),
  ];

  start.addEventListener('click', async () => {
    start.disabled = true;
    start.textContent = t('lt.starting');
    try {
      const extras = startExtras();
      // The rule of the ramp (at most half the test) is the server's: sent as chosen.
      current = await api('/loadtest', {
        method: 'POST',
        body: { requests: requests(), users: form.users, durationSec: form.durationSec, rampSec: form.rampSec, thinkMs: form.thinkMs, consent, auth: extras.auth, storageState: extras.storageState, locale: getLang() },
      });
      consent = false;
      sessionStorage.setItem(SESSION_KEY, current.id);
      updateBadge();
      draw();
      schedulePoll();
    } catch (err) {
      toast(err.message);
      start.disabled = false;
      start.textContent = t('lt.start');
    }
  });

  function update() {
    const list = requests();
    const posts = list.filter((r) => r.method === 'POST').length;
    estimate.textContent = list.length ? t('lt.estimate', { urls: list.length, posts }) : '';
    start.disabled = !list.length || !consent;
  }

  const historyBox = el('div', { className: 'sc-history' });
  fillHistory(historyBox);
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      ctx.header(t('lt.lead')),
      el('section', { className: 'sc-card sc-form' }, [
        el('h3', { textContent: t('lt.pages') }),
        modes,
        pageField,
        el('h3', { className: 'lt-sub', textContent: t('lt.apis') }),
        ...apiRows,
        form.apis.length ? el('p', { className: 'sc-note over', textContent: t('lt.apiWarn') }) : null,
        el('div', {}, addApi),
        options,
        limitsNote,
        consentRow,
        el('div', { className: 'sc-foot' }, [el('div', { className: 'pf-foot-notes' }, [estimate, el('p', { className: 'sc-note', textContent: t('sc.loginsNote') })]), start]),
      ]),
      el('section', { className: 'sc-card' }, [el('h3', { textContent: t('lt.history') }), historyBox]),
    ]),
  );
  update();
}

function fillHistory(box) {
  if (!history.length) return box.replaceChildren(el('p', { className: 'sc-empty', textContent: t('lt.noHistory') }));
  box.replaceChildren(
    ...history.map((h) =>
      el(
        'button',
        { type: 'button', className: h.id === current?.id ? 'on' : '', onclick: () => ((view = null), load(h.id)) },
        [
          el('strong', { textContent: h.origin }),
          el('small', { textContent: timeLabel(h.createdAt) }),
          el('small', { textContent: t('lt.histItem', { users: h.users, s: durationText(h.durationSec), p95: ms(h.p95), err: pct(h.errorRate) }) }),
          el('small', { textContent: h.status === 'running' ? '…' : h.status === 'done' ? '' : h.status === 'cancelled' ? t('lt.cancelled') : '!' }),
        ],
      ),
    ),
  );
}

/* ---------- Results ---------- */

function statusText(s) {
  if (s.status === 'running') return t('lt.running', { s: Math.min(s.elapsedSec, s.config.durationSec), total: s.config.durationSec, users: s.active });
  if (s.status === 'done') return t('lt.done');
  if (s.status === 'cancelled') return t('lt.cancelled');
  return t(`lt.stop.${s.stop?.code || 'internal'}`, s.stop?.params || {});
}

function buildResults(s) {
  const bar = el('span', { className: 'batch-bar-fill' });
  const status = el('strong');
  const meta = el('span', { className: 'sc-meta' });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/loadtest/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el('button', {
    type: 'button',
    className: 'btn small primary',
    textContent: t('lt.new'),
    onclick: () => {
      current = null;
      sessionStorage.removeItem(SESSION_KEY);
      updateBadge();
      draw();
      refreshHistory();
    },
  });
  const exportLink = (name) => el('a', { className: 'btn small ghost sc-export', href: `/api/loadtest/${s.id}/${name}.csv`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name: `${name}.csv` }), download: '' });
  const hints = el('div', { className: 'lt-hints' });
  const cards = el('div', { className: 'sc-cards' });
  const charts = el('div', { className: 'lt-charts' });
  const table = el('div', { className: 'pf-table-wrap' });
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), bar, status, meta, cancel, again, hints, cards, charts, table, history: historyBox, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      ctx.header(t('lt.lead')),
      el('section', { className: 'sc-card sc-progress' }, [el('div', { className: 'sc-progress-top' }, [status, meta, el('div', { className: 'sc-actions' }, [cancel, again])]), el('div', { className: 'batch-bar' }, bar), hints]),
      cards,
      el('section', { className: 'sc-card' }, [el('div', { className: 'sc-filter lt-chart-head' }, [exportLink('timeline')]), charts]),
      el('section', { className: 'sc-card' }, [el('div', { className: 'sc-filter lt-chart-head' }, [exportLink('endpoints')]), table]),
      el('section', { className: 'sc-card' }, [el('h3', { textContent: t('lt.history') }), historyBox]),
    ]),
  );
  fillHistory(historyBox);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.bar)) buildResults(s);
  const v = view;
  const running = s.status === 'running';
  v.status.textContent = statusText(s);
  v.status.className = s.status === 'stopped' || s.status === 'error' ? 'lt-stopped' : '';
  v.meta.textContent = t('lt.meta', { origin: s.origin, users: s.config.users, duration: durationText(s.config.durationSec), time: timeLabel(s.createdAt) });
  v.bar.style.width = `${Math.min(100, (100 * s.elapsedSec) / s.config.durationSec)}%`;
  v.cancel.hidden = !running;
  v.again.hidden = running;
  v.hints.replaceChildren(...s.hints.map((h) => el('p', { className: 'sc-note over', textContent: t(`lt.hint.${h}`) })));

  const tot = s.total;
  const errClass = !tot.requests ? '' : tot.errorRate > 0.05 ? 'fail' : tot.errorRate > 0 ? 'warn' : 'pass';
  const stat = (value, key, cls = '') => el('div', { className: `sc-stat ${cls}` }, [el('strong', { textContent: value }), el('small', { textContent: t(key) })]);
  v.cards.replaceChildren(
    stat(int(tot.requests), 'lt.stat.requests'),
    stat(tot.rps === null ? '–' : tot.rps.toLocaleString(lang(), { maximumFractionDigits: 1 }), 'lt.stat.rps'),
    stat(ms(tot.p50), 'lt.stat.p50'),
    stat(ms(tot.p95), 'lt.stat.p95'),
    stat(ms(tot.p99), 'lt.stat.p99'),
    stat(pct(tot.errorRate), 'lt.stat.errors', errClass),
  );

  const sig = `${s.timeline.length}|${s.status}|${getLang()}|${document.documentElement.dataset.theme}`;
  if (v.sig.charts !== sig) {
    v.sig.charts = sig;
    v.charts.replaceChildren(...charts(s));
  }
  v.table.replaceChildren(endpointTable(s));
}

/* ---------- Charts: two, one axis each (requests per second; p95 in ms) ---------- */

const W = 640;
const H = 180;
const PAD = { l: 48, r: 14, t: 10, b: 24 };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A round top for the y axis: 1, 2, 2.5 or 5 × a power of ten. */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

function charts(s) {
  const tl = s.timeline;
  if (!tl.length) return [el('p', { className: 'sc-empty', textContent: t('lt.chart.empty') })];
  return [
    lineChart(s, { title: t('lt.chart.rps'), series: [{ key: 'requests', label: t('lt.chart.ok'), cls: 'lt-s-main' }, { key: 'errors', label: t('lt.chart.err'), cls: 'lt-s-err' }], fmt: (v) => v.toLocaleString(lang(), { maximumFractionDigits: 1 }) }),
    lineChart(s, { title: t('lt.chart.p95'), series: [{ key: 'p95', label: 'p95', cls: 'lt-s-main' }], fmt: ms }),
  ];
}

function lineChart(s, { title, series, fmt }) {
  const tl = s.timeline;
  const total = Math.max(s.config.durationSec, tl.length);
  const max = niceMax(Math.max(...series.flatMap((sr) => tl.map((p) => p[sr.key] ?? 0))));
  const x = (sec) => PAD.l + ((sec - 1) / Math.max(1, total - 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const grid = [0, 0.5, 1].map((f) => `<line class="lt-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(max * f)}" y2="${y(max * f)}"/><text class="lt-axis" x="${PAD.l - 6}" y="${y(max * f) + 4}" text-anchor="end">${esc(fmt(max * f))}</text>`).join('');
  const ticks = [1, Math.round(total / 2), total].map((sec) => `<text class="lt-axis" x="${x(sec)}" y="${H - 6}" text-anchor="middle">${esc(durationText(sec))}</text>`).join('');
  const lines = series
    .map((sr) => {
      const pts = tl.filter((p) => typeof p[sr.key] === 'number').map((p) => `${x(p.t).toFixed(1)},${y(p[sr.key]).toFixed(1)}`);
      return pts.length ? `<polyline class="lt-line ${sr.cls}" points="${pts.join(' ')}"/>` : '';
    })
    .join('');
  const legend = series.length > 1 ? el('div', { className: 'lt-legend' }, series.map((sr) => el('span', { className: sr.cls }, [el('i'), sr.label]))) : null;
  const wrap = el('figure', { className: 'lt-chart' }, [el('figcaption', { textContent: title }), legend].filter(Boolean));
  const plot = el('div', { className: 'lt-plot' });
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">${grid}${ticks}${lines}<line class="lt-cross" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/></svg>`;
  const tip = el('div', { className: 'lt-tip', hidden: true });
  plot.append(tip);
  const cross = plot.querySelector('.lt-cross');
  // Hover: the nearest second, a crosshair and every number of that second.
  plot.addEventListener('pointermove', (e) => {
    const box = plot.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const sec = Math.round(1 + ((sx - PAD.l) / (W - PAD.l - PAD.r)) * Math.max(1, total - 1));
    const p = tl[Math.max(0, Math.min(tl.length - 1, sec - 1))];
    if (!p) return;
    cross.setAttribute('x1', x(p.t));
    cross.setAttribute('x2', x(p.t));
    cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.textContent = t('lt.tip', { t: p.t, users: p.users, requests: int(p.requests), errors: int(p.errors), p50: ms(p.p50), p95: ms(p.p95) });
    const left = (x(p.t) / W) * box.width;
    tip.style.left = `${Math.min(Math.max(left + 12, 0), box.width - tip.offsetWidth - 4)}px`;
  });
  plot.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
  wrap.append(plot);
  return wrap;
}

/* ---------- Per URL ---------- */

function codesText(codes) {
  return Object.entries(codes)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${/^\d+$/.test(k) ? k : t(`lt.err.${k}`) === `lt.err.${k}` ? k : t(`lt.err.${k}`)} × ${int(n)}`)
    .join(' · ');
}

function endpointTable(s) {
  const cols = ['lt.col.url', 'lt.col.requests', 'lt.col.errors', 'p50', 'p95', 'p99', 'max', 'lt.col.codes'];
  const head = el('tr', {}, cols.map((c, i) => el('th', { className: i && i < 7 ? 'num' : '', textContent: c.startsWith('lt.') ? t(c) : c })));
  const row = (label, sub, e, cls = '') =>
    el('tr', { className: cls }, [
      el('td', { className: 'sc-url' }, [label, sub ? el('small', { textContent: sub }) : null]),
      el('td', { className: 'num', textContent: int(e.requests) }),
      el('td', { className: `num${e.errors ? ' lt-err' : ''}`, textContent: e.requests ? `${int(e.errors)} (${pct(e.errorRate)})` : '–' }),
      el('td', { className: 'num', textContent: ms(e.p50) }),
      el('td', { className: 'num', textContent: ms(e.p95) }),
      el('td', { className: 'num', textContent: ms(e.p99) }),
      el('td', { className: 'num', textContent: ms(e.maxMs) }),
      el('td', { className: 'lt-codes', textContent: codesText(e.codes) }),
    ]);
  const body = s.endpoints.map((e) => row(el('span', {}, [el('span', { className: 'lt-method', textContent: e.method }), ` ${pathOf(e.url)}`]), e.url, e));
  if (s.endpoints.length > 1) body.push(row(el('strong', { textContent: t('lt.total') }), '', s.total, 'lt-total'));
  return el('table', { className: 'sc-table lt-table' }, [el('thead', {}, head), el('tbody', {}, body)]);
}
