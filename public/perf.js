/* Performa module: Lighthouse for one page, a list of pages or a sitemap, as a phone and / or a
 * desktop, held against fixed limits (set on the server) and, optionally, against an earlier measurement
 * of the same pages (before / after a deploy). Measured on the server (server/perf.js), one run at
 * a time behind the testers' own Lighthouse runs. The run goes on when the tester switches module
 * or closes the tab; the last one is picked up again from sessionStorage. */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, openModal, serverFetch, historyList, hostOf } from './dom.js';
import { icon, iconText } from './icons.js';
import { resultHero, barTrack } from './result-parts.js';
import { loadAuth, startExtras, originOf, usesLogins } from './logins.js';
import { lighthouseResult } from './audit.js';
import { initLoad, renderLoad } from './loadtest.js';

export const PERF_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/><circle cx="12" cy="18" r="1.2"/></svg>';

const SESSION_KEY = 'wqa:perf';
const FORM_KEY = 'wqa:perf:form';
const MAX_RUNS = 100;
const SECONDS_PER_RUN = 25;
const CATS = ['performance', 'accessibility', 'best-practices', 'seo'];
const METRIC_KEYS = ['lcp', 'cls', 'tbt'];

addStrings({
  en: {
    'mod.perf': 'Performance',
    'pf.title': 'Performance',
    'pf.lead': 'Scores for performance, accessibility, best practices and SEO, measured with Lighthouse\'s standard screens and network, as PageSpeed Insights does.',
    'pf.profile': 'Measure as',
    'pf.profile.mobile': 'Mobile',
    'pf.profile.desktop': 'Desktop',
    'pf.profile.both': 'Both',
    'pf.repeat': 'Runs per page',
    'pf.repeat1': 'Once',
    'pf.repeat3': '3× (steadier)',
    'pf.repeatTitle': 'The performance score moves by a few points between runs. With 3 runs the median is kept: a steadier number that takes 3 times as long.',
    'pf.compare': 'Compare with',
    'pf.compareNone': 'Nothing',
    'pf.compareItem': ({ time, n }) => `${time} (${n} page${n === 1 ? '' : 's'})`,
    'pf.compareTitle': 'An earlier measurement of the same pages, for example before a deploy. A score that falls by 10 points or more is flagged.',
    'pf.estimate': ({ n, min }) => `${n} Lighthouse run${n === 1 ? '' : 's'} · about ${min} min`,
    'pf.tooMany': ({ n, max }) => `${n} runs: at most ${max} per measurement. Fewer pages, one profile or one run per page.`,
    'pf.start': 'Start measuring',
    'pf.starting': 'Starting…',
    'pf.history': 'Earlier measurements',
    'pf.noHistory': 'No earlier measurements on the server.',
    'pf.running': ({ done, total }) => `Measuring: ${done} of ${total} done`,
    'pf.done': ({ n }) => `Done: ${n} measured`,
    'pf.cancelled': ({ n }) => `Cancelled after ${n}`,
    'pf.now': ({ path, profile, run, runs, s }) => `Now: ${path} (${profile})${runs > 1 ? ` · run ${run} of ${runs}` : ''} · ${s} s`,
    'pf.queued': ({ n }) => `Waiting for Lighthouse: a tester's own run goes first (number ${n} in line)`,
    'pf.comparedWith': ({ time }) => `Compared with the measurement of ${time}`,
    'pf.zip': 'ZIP (CSV + reports)',
    'pf.new': 'New measurement',
    'pf.stat.over': 'below the limits',
    'pf.stat.regress': 'fell 10+ points',
    'pf.res.median': 'median of 3 runs',
    'pf.res.none': 'No page could be measured',
    'pf.res.over': ({ n, total }) => `${n} of ${total} measurement${total === 1 ? '' : 's'} miss${n === 1 ? 'es' : ''} a limit`,
    'pf.res.pass': ({ n }) => (n === 1 ? 'The measurement meets all the limits' : `All ${n} measurements meet the limits`),
    'pf.res.fell': ({ n }) => `${n} measurement${n === 1 ? '' : 's'} fell by 10 points or more`,
    'pf.res.errors': ({ n }) => `${n} could not be measured`,
    'pf.res.improve': 'What to improve',
    'pf.res.open': 'See the details and what to fix first',
    'pf.res.places': ({ n, worst }) => `in ${n} measurements, worst: ${worst}`,
    'pf.res.average': ({ n }) => `average of ${n} pages`,
    'pf.res.waiting': 'not measured yet',
    'pf.res.table': 'Per page',
    'pf.res.tableLead': 'Click a row for the details, what to fix first and the full Lighthouse report. A red box misses its limit.',
    'pf.name.performance': 'Performance score',
    'pf.name.accessibility': 'Accessibility score',
    'pf.name.best-practices': 'Best practices score',
    'pf.name.seo': 'SEO score',
    'pf.name.lcp': 'Main content visible (LCP)',
    'pf.name.cls': 'Layout shift (CLS)',
    'pf.name.tbt': 'Page blocked (TBT)',
    'pf.about.performance': 'How fast the page loads and reacts, all together. Start with the points Lighthouse lists first.',
    'pf.about.accessibility': 'How well people with a disability can use the page. Usually contrast, names of buttons and links, and labels in forms.',
    'pf.about.best-practices': 'Errors in the console, old or unsafe techniques, and pictures with a wrong size.',
    'pf.about.seo': 'What a search engine needs to read the page. The Site Audit says per point what to add.',
    'pf.about.lcp': 'How long until the biggest picture or text is visible. Make the picture at the top smaller, load it first, and check how fast the server answers.',
    'pf.about.cls': 'How much the page jumps while it loads. Give pictures, banners and embeds a fixed width and height.',
    'pf.about.tbt': 'How long scripts keep the page from reacting to a tap or click. Remove or delay scripts that are not needed at once, such as trackers and chat.',
    'pf.limits': 'Limits',
    'pf.onlyProblems': 'Only below limits or fallen',
    'pf.col.page': 'Page',
    'pf.col.profile': 'As',
    'pf.short.lcp': 'LCP',
    'pf.short.cls': 'CLS',
    'pf.short.tbt': 'TBT',
    'pf.item.pending': 'waiting',
    'pf.item.running': 'measuring…',
    'pf.item.cancelled': 'cancelled',
    'pf.item.error': 'not measured',
    'pf.detail': 'Lighthouse',
    'pf.device': ({ device, w, h }) => `${device} · ${w}×${h}`,
    'pf.runs': ({ list }) => `Performance of the 3 runs: ${list} (the median is shown)`,
    'pf.overTitle': 'Below the limits',
    'pf.overRow': ({ what, value, limit }) => `${what}: ${value} (limit ${limit})`,
    'pf.regressTitle': 'Fell since the earlier measurement',
    'pf.regressRow': ({ what, before, after }) => `${what}: ${before} → ${after}`,
    'pf.withinLimits': 'Within all limits.',
    'pf.openReport': 'Open the full report',
    'pf.downloadReport': 'Download report',
    'pf.done.toast': ({ n }) => `Performance: ${n} measured.`,
    'pf.gone': 'This measurement is no longer on the server: it was deleted or is past its keeping time.',
    'pf.measureHere': 'Measure in the Performance module',
    'pf.measureHereTitle': 'This page (or many pages) as a phone and a desktop, with limits and a before / after comparison',
    'pf.tool.load': 'Load test',
    'err.perf_load_running': 'A load test is running: Lighthouse scores would be skewed. Wait for it to finish.',
    'err.perf_busy': ({ max }) => `${max} measurements are already running. Wait for one to finish.`,
    'err.perf_no_urls': 'Enter at least one valid URL.',
    'err.perf_no_profile': 'Pick mobile, desktop or both.',
    'err.perf_too_many_runs': ({ n, max }) => `${n} Lighthouse runs: at most ${max} per measurement.`,
    'err.perf_compare_gone': 'The earlier measurement is no longer on the server: it was deleted or is past its keeping time.',
    'err.perf_gone': 'This measurement is no longer on the server: it was deleted or is past its keeping time.',
  },
  id: {
    'mod.perf': 'Performa',
    'pf.title': 'Performa',
    'pf.lead': 'Skor performa, aksesibilitas, praktik terbaik, dan SEO, diukur dengan layar dan jaringan standar Lighthouse, sama seperti PageSpeed Insights.',
    'pf.profile': 'Ukur sebagai',
    'pf.profile.mobile': 'Mobile',
    'pf.profile.desktop': 'Desktop',
    'pf.profile.both': 'Keduanya',
    'pf.repeat': 'Run per halaman',
    'pf.repeat1': 'Sekali',
    'pf.repeat3': '3× (lebih stabil)',
    'pf.repeatTitle': 'Skor performa bisa naik-turun beberapa poin antar-run. Dengan 3 run, yang dipakai adalah median: angkanya lebih stabil, tapi waktunya 3× lipat.',
    'pf.compare': 'Bandingkan dengan',
    'pf.compareNone': 'Tidak',
    'pf.compareItem': ({ time, n }) => `${time} (${n} halaman)`,
    'pf.compareTitle': 'Pengukuran sebelumnya untuk halaman yang sama, misalnya sebelum deploy. Skor yang turun 10 poin atau lebih ditandai.',
    'pf.estimate': ({ n, min }) => `${n} run Lighthouse · sekitar ${min} menit`,
    'pf.tooMany': ({ n, max }) => `${n} run: maksimal ${max} per pengukuran. Kurangi halaman, pilih satu profil, atau satu run per halaman.`,
    'pf.start': 'Mulai ukur',
    'pf.starting': 'Memulai…',
    'pf.history': 'Pengukuran sebelumnya',
    'pf.noHistory': 'Belum ada pengukuran sebelumnya di server.',
    'pf.running': ({ done, total }) => `Mengukur: ${done} dari ${total} selesai`,
    'pf.done': ({ n }) => `Selesai: ${n} diukur`,
    'pf.cancelled': ({ n }) => `Dibatalkan setelah ${n}`,
    'pf.now': ({ path, profile, run, runs, s }) => `Sekarang: ${path} (${profile})${runs > 1 ? ` · run ${run} dari ${runs}` : ''} · ${s} dtk`,
    'pf.queued': ({ n }) => `Menunggu Lighthouse: run tester dari panel Audit didahulukan (antrean ke-${n})`,
    'pf.comparedWith': ({ time }) => `Dibandingkan dengan pengukuran ${time}`,
    'pf.zip': 'ZIP (CSV + laporan)',
    'pf.new': 'Pengukuran baru',
    'pf.stat.over': 'di bawah batas',
    'pf.stat.regress': 'turun 10+ poin',
    'pf.res.median': 'median dari 3 run',
    'pf.res.none': 'Tidak ada halaman yang bisa diukur',
    'pf.res.over': ({ n, total }) => `${n} dari ${total} pengukuran belum memenuhi batas`,
    'pf.res.pass': ({ n }) => (n === 1 ? 'Pengukuran ini memenuhi semua batas' : `Semua ${n} pengukuran memenuhi batas`),
    'pf.res.fell': ({ n }) => `${n} pengukuran turun 10 poin atau lebih`,
    'pf.res.errors': ({ n }) => `${n} gagal diukur`,
    'pf.res.improve': 'Yang perlu diperbaiki',
    'pf.res.open': 'Lihat detail dan apa yang diperbaiki dulu',
    'pf.res.places': ({ n, worst }) => `di ${n} pengukuran, terburuk: ${worst}`,
    'pf.res.average': ({ n }) => `rata-rata ${n} halaman`,
    'pf.res.waiting': 'belum diukur',
    'pf.res.table': 'Per halaman',
    'pf.res.tableLead': 'Klik satu baris untuk detail, apa yang diperbaiki dulu, dan laporan Lighthouse lengkap. Kotak merah berarti belum memenuhi batas.',
    'pf.name.performance': 'Skor performa',
    'pf.name.accessibility': 'Skor aksesibilitas',
    'pf.name.best-practices': 'Skor praktik terbaik',
    'pf.name.seo': 'Skor SEO',
    'pf.name.lcp': 'Konten utama tampil (LCP)',
    'pf.name.cls': 'Pergeseran tampilan (CLS)',
    'pf.name.tbt': 'Halaman tertahan (TBT)',
    'pf.about.performance': 'Seberapa cepat halaman tampil dan merespons secara keseluruhan. Mulai dari poin teratas di daftar Lighthouse.',
    'pf.about.accessibility': 'Seberapa mudah halaman dipakai penyandang disabilitas. Biasanya soal kontras warna, nama tombol dan link, serta label di form.',
    'pf.about.best-practices': 'Error di console, teknik lama atau tidak aman, dan gambar yang ukurannya salah.',
    'pf.about.seo': 'Hal yang dibutuhkan mesin pencari untuk membaca halaman. Audit Situs menjelaskan per poin apa yang perlu ditambah.',
    'pf.about.lcp': 'Waktu sampai gambar atau teks terbesar terlihat. Perkecil gambar di bagian atas, muat lebih dulu, dan cek seberapa cepat server menjawab.',
    'pf.about.cls': 'Seberapa banyak tampilan bergeser saat dimuat. Beri lebar dan tinggi tetap pada gambar, banner, dan embed.',
    'pf.about.tbt': 'Lama script menahan halaman sehingga belum merespons sentuhan atau klik. Hapus atau tunda script yang tidak langsung dibutuhkan, seperti tracker dan chat.',
    'pf.limits': 'Batas',
    'pf.onlyProblems': 'Hanya yang di bawah batas atau turun',
    'pf.col.page': 'Halaman',
    'pf.col.profile': 'Sebagai',
    'pf.short.lcp': 'LCP',
    'pf.short.cls': 'CLS',
    'pf.short.tbt': 'TBT',
    'pf.item.pending': 'menunggu',
    'pf.item.running': 'sedang diukur…',
    'pf.item.cancelled': 'dibatalkan',
    'pf.item.error': 'gagal diukur',
    'pf.detail': 'Lighthouse',
    'pf.device': ({ device, w, h }) => `${device} · ${w}×${h}`,
    'pf.runs': ({ list }) => `Performa dari 3 run: ${list} (yang tampil adalah median)`,
    'pf.overTitle': 'Di bawah batas',
    'pf.overRow': ({ what, value, limit }) => `${what}: ${value} (batas ${limit})`,
    'pf.regressTitle': 'Turun sejak pengukuran sebelumnya',
    'pf.regressRow': ({ what, before, after }) => `${what}: ${before} → ${after}`,
    'pf.withinLimits': 'Memenuhi semua batas.',
    'pf.openReport': 'Buka laporan lengkap',
    'pf.downloadReport': 'Unduh laporan',
    'pf.done.toast': ({ n }) => `Performa: ${n} selesai diukur.`,
    'pf.gone': 'Pengukuran ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'pf.measureHere': 'Ukur di modul Performa',
    'pf.measureHereTitle': 'Halaman ini (atau banyak halaman) sebagai ponsel dan desktop, dengan batas skor dan perbandingan sebelum/sesudah',
    'pf.tool.load': 'Load test',
    'err.perf_load_running': 'Load test sedang berjalan: skor Lighthouse akan terganggu. Tunggu sampai selesai.',
    'err.perf_busy': ({ max }) => `Sudah ada ${max} pengukuran berjalan. Tunggu salah satunya selesai.`,
    'err.perf_no_urls': 'Masukkan minimal satu URL yang valid.',
    'err.perf_no_profile': 'Pilih mobile, desktop, atau keduanya.',
    'err.perf_too_many_runs': ({ n, max }) => `${n} run Lighthouse: maksimal ${max} per pengukuran.`,
    'err.perf_compare_gone': 'Pengukuran pembanding sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'err.perf_gone': 'Pengukuran ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
  },
});

let ctx = { root: null, visible: () => false, badge: () => {}, show: () => {} };
let current = null; // latest summary from the server
let history = [];
let historyInfo = null; // how long the server keeps results
let pollTimer = null;
let ticker = null;
let view = null; // the results skeleton, built once per measurement
const ui = { filter: '', problems: false };
const TOOL_KEY = 'wqa:perf:tool';
let tool = localStorage.getItem(TOOL_KEY) === 'load' ? 'load' : 'lighthouse'; // the tab: Lighthouse or Load test
const badges = { lighthouse: null, load: null };
const pushBadge = () => ctx.badge(badges.lighthouse || badges.load);
const form = loadForm();

function loadForm() {
  const base = { mode: 'single', url: '', urls: '', sitemap: '', profile: 'both', repeat: 1, compareWith: '' };
  try {
    const saved = JSON.parse(localStorage.getItem(FORM_KEY) || '{}');
    delete saved.devices; // forms saved before 16 Dec 2026
    return { ...base, ...saved, compareWith: '' };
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

const pathOf = (url) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
};
const timeLabel = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const parseUrls = (text) =>
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
const profilesOf = (p) => (p === 'both' ? ['mobile', 'desktop'] : [p]);
const scoreClass = (s) => (typeof s !== 'number' ? 'na' : s >= 90 ? 'good' : s >= 50 ? 'avg' : 'bad');
const num = (v, digits) => (typeof v === 'number' ? v.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '–');
/** A metric in the unit testers know: LCP in seconds, TBT in ms, CLS as is. */
function metricText(k, v) {
  if (typeof v !== 'number') return '–';
  if (k === 'cls') return v.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 3 });
  if (k === 'tbt') return `${num(Math.round(v), 0)} ms`;
  return `${num(v / 1000, 1)} ${getLang() === 'id' ? 'dtk' : 's'}`;
}
const whatText = (id) => (CATS.includes(id) ? t(`lh.cat.${id}`) : t(`pf.short.${id}`));
const limitText = (id, v) => (CATS.includes(id) ? String(v) : metricText(id, v));
/* ---------------- Module life ---------------- */

/** Same shape as initSiteCheck, without the devices: root, visible, badge, show. */
export function initPerf(c) {
  ctx = { ...ctx, ...c };
  initLoad({
    root: ctx.root,
    active: () => ctx.visible() && tool === 'load',
    badge: (v) => ((badges.load = v), pushBadge()),
    header,
    segmented,
  });
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) load(id, { quiet: true });
}

/** The module was opened (or the language changed): draw it. */
export function renderPerf() {
  if (!ctx.root) return;
  view = null;
  if (tool === 'load') {
    syncTicker();
    return renderLoad();
  }
  draw();
  refreshHistory();
}

/** From the audit panel: measure the page a device shows. */
export function openPerfWith({ url }) {
  setTool('lighthouse');
  form.mode = 'single';
  form.url = url;
  saveForm();
  if (current && current.status !== 'running') {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
  }
  ctx.show();
}

async function load(id, { quiet = false } = {}) {
  try {
    current = await api(`/perf/${id}`);
    sessionStorage.setItem(SESSION_KEY, id);
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(SESSION_KEY);
      if (current?.id === id) current = null;
      if (!quiet) toast(t('pf.gone'));
    } else if (!quiet) toast(err.message);
  }
  updateBadge();
  if (ctx.visible()) draw();
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (current?.status !== 'running') return;
  pollTimer = setTimeout(() => {
    const id = current?.id;
    if (!id) return;
    api(`/perf/${id}`)
      .then((next) => {
        const finished = current?.id === id && current.status === 'running' && next.status !== 'running';
        current = next;
        if (finished) {
          refreshHistory();
          if (next.status === 'done' && !ctx.visible()) toast(t('pf.done.toast', { n: next.done }), 'info');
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
        if (ctx.visible()) draw();
        schedulePoll();
      });
  }, ctx.visible() ? 2000 : 5000);
}

function updateBadge() {
  badges.lighthouse = current?.status === 'running' ? `${current.done}/${current.total}` : null;
  pushBadge();
}

function setTool(next) {
  if (tool === next) return;
  tool = next;
  localStorage.setItem(TOOL_KEY, tool);
  view = null;
}

function refreshHistory() {
  api('/perfs')
    .then((res) => {
      history = res.checks;
      historyInfo = res.history || null;
      if (ctx.visible() && !current) draw();
      else if (view?.history) fillHistory(view.history);
    })
    .catch(() => {});
}

/* ---------------- Drawing ---------------- */

function draw() {
  if (!ctx.root || tool !== 'lighthouse') return; // the Load test tab draws itself (loadtest.js)
  if (current) drawResults();
  else drawSetup();
  syncTicker();
}

function header(lead = t('pf.lead')) {
  const tools = segmented(
    [
      ['lighthouse', 'Lighthouse', 'gauge'],
      ['load', t('pf.tool.load'), 'load'],
    ],
    tool,
    (k) => (setTool(k), renderPerf()),
  );
  tools.classList.add('pf-tools');
  return el('div', { className: 'sc-head has-ico' }, [
    icon('gauge'),
    el('div', {}, [el('div', { className: 'pf-title' }, [el('h2', { textContent: t('pf.title') }), tools]), el('p', { textContent: lead })]),
  ]);
}

/** One choice out of a few, as buttons. options: [key, label, icon name (optional)] */
const segmented = (options, value, onPick) =>
  el(
    'div',
    { className: 'sc-modes', role: 'group' },
    options.map(([key, label, ico]) => el('button', { type: 'button', ariaPressed: String(value === key), onclick: () => onPick(key) }, ico ? iconText(ico, label) : label)),
  );

/* ---------- Setup ---------- */

function drawSetup() {
  view = null;
  const redraw = () => (saveForm(), drawSetup());
  const modes = segmented(
    ['single', 'list', 'sitemap'].map((m) => [m, t(`sc.mode.${m}`), m]),
    form.mode,
    (m) => ((form.mode = m), redraw()),
  );
  const start = el('button', { type: 'button', className: 'btn primary has-ico' }, iconText('play', t('pf.start')));
  const estimate = el('span', { className: 'sc-note' });
  const fields = [];

  if (form.mode === 'single') {
    const input = el('input', { type: 'text', className: 'sc-input', value: form.url, placeholder: t('sc.urlPh'), spellcheck: false });
    input.addEventListener('input', () => {
      form.url = input.value;
      saveForm();
      update();
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && !start.disabled && start.click());
    fields.push(el('div', { className: 'sc-row' }, [el('div', { className: 'sc-ico-field' }, [icon('globe'), input])]));
    if (!form.url) setTimeout(() => input.focus(), 0);
  } else if (form.mode === 'sitemap') {
    const sm = el('input', { type: 'text', className: 'sc-input', value: form.sitemap, placeholder: t('sc.sitemapPh'), spellcheck: false });
    const read = el('button', { type: 'button', className: 'btn', textContent: t('sc.readSitemap') });
    sm.addEventListener('input', () => {
      form.sitemap = sm.value;
      saveForm();
    });
    sm.addEventListener('keydown', (e) => e.key === 'Enter' && read.click());
    read.addEventListener('click', async () => {
      if (!sm.value.trim()) return sm.focus();
      read.disabled = true;
      read.textContent = t('sc.reading');
      try {
        const res = await api('/sitemap', { method: 'POST', body: { url: sm.value.trim(), auth: loadAuth() } });
        if (!res.urls.length) return toast(t('sc.sitemapEmpty'));
        form.urls = res.urls.slice(0, MAX_RUNS).join('\n');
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
    fields.push(el('div', { className: 'sc-row' }, [el('div', { className: 'sc-ico-field' }, [icon('sitemap'), sm]), read]));
    setTimeout(() => sm.focus(), 0);
  } else {
    const area = el('textarea', { value: form.urls, placeholder: t('sc.listPh'), spellcheck: false, rows: 7 });
    area.addEventListener('input', () => {
      form.urls = area.value;
      saveForm();
      update();
    });
    fields.push(area);
  }

  /* As what, how often, and (once this site has been measured before) compared with what. */
  const field = (label, control, title = '') => el('div', { className: 'pf-field', title }, [el('span', { textContent: label }), control]);
  const pick = (label, options, value, onPick) => {
    const group = segmented(options, value, onPick);
    group.ariaLabel = label;
    return group;
  };
  const profile = pick(
    t('pf.profile'),
    ['mobile', 'desktop', 'both'].map((p) => [p, t(`pf.profile.${p}`), p]),
    form.profile,
    (p) => ((form.profile = p), redraw()),
  );
  const repeat = pick(
    t('pf.repeat'),
    [
      [1, t('pf.repeat1'), 'once'],
      [3, t('pf.repeat3'), 'repeat'],
    ],
    form.repeat === 3 ? 3 : 1,
    (n) => ((form.repeat = n), redraw()),
  );
  const compare = el('select', { ariaLabel: t('pf.compare') });
  compare.addEventListener('change', () => (form.compareWith = compare.value));
  const compareField = field(t('pf.compare'), el('div', { className: 'sc-ico-field' }, [icon('compare'), compare]), t('pf.compareTitle'));
  /** The earlier measurements of the site typed above; nothing to choose from, no field. */
  function fillCompare() {
    const site = hostOf(originOf(urls()[0]) || '', '');
    const earlier = site ? history.filter((h) => h.status === 'done' && hostOf(h.start) === site).sort((a, b) => b.createdAt - a.createdAt) : [];
    if (!earlier.some((h) => h.id === form.compareWith)) form.compareWith = '';
    compare.replaceChildren(
      el('option', { value: '', textContent: t('pf.compareNone') }),
      ...earlier.map((h) => el('option', { value: h.id, textContent: t('pf.compareItem', { time: timeLabel(h.createdAt), n: h.pages }) })),
    );
    compare.value = form.compareWith;
    compareField.hidden = !earlier.length;
  }
  const options = el('div', { className: 'sc-row pf-options' }, [field(t('pf.profile'), profile), field(t('pf.repeat'), repeat, t('pf.repeatTitle')), compareField]);
  const loginsNote = el('p', { className: 'sc-note', textContent: t('sc.loginsNote') });

  const urls = () => (form.mode === 'single' ? [form.url.trim()].filter(Boolean) : form.mode === 'list' ? parseUrls(form.urls) : []);

  start.addEventListener('click', async () => {
    start.disabled = true;
    start.textContent = t('pf.starting');
    try {
      const extras = startExtras();
      current = await api('/perf', {
        method: 'POST',
        body: {
          urls: urls(),
          profiles: profilesOf(form.profile),
          repeat: form.repeat,
          compareWith: form.compareWith || undefined,
          auth: extras.auth,
          storageState: extras.storageState,
          locale: getLang(),
        },
      });
      sessionStorage.setItem(SESSION_KEY, current.id);
      ui.filter = '';
      ui.problems = false;
      updateBadge();
      draw();
      schedulePoll();
    } catch (err) {
      toast(err.message);
      start.disabled = false;
      start.replaceChildren(...iconText('play', t('pf.start')));
    }
  });

  function update() {
    const n = urls().length * profilesOf(form.profile).length * (form.repeat === 3 ? 3 : 1);
    const over = n > MAX_RUNS;
    estimate.textContent = !n ? '' : over ? t('pf.tooMany', { n, max: MAX_RUNS }) : t('pf.estimate', { n, min: Math.max(1, Math.round((n * SECONDS_PER_RUN) / 60)) });
    estimate.classList.toggle('over', over);
    start.disabled = !n || over;
    fillCompare();
    loginsNote.hidden = !usesLogins(urls());
  }

  const historyBox = el('div', { className: 'sc-history' });
  fillHistory(historyBox);
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-form' }, [
        modes,
        ...fields,
        options,
        el('div', { className: 'sc-foot' }, [el('div', { className: 'pf-foot-notes' }, [estimate, loginsNote]), start]),
      ]),
      el('section', { className: 'sc-card' }, [el('h3', { className: 'has-ico' }, iconText('history', t('pf.history'))), historyBox]),
    ]),
  );
  update();
}

function fillHistory(box) {
  historyList(box, {
    items: history,
    activeId: current?.id,
    info: historyInfo,
    empty: t('pf.noHistory'),
    render: (h) => [
      el('strong', { textContent: h.start }),
      el('small', { textContent: timeLabel(h.createdAt) }),
      el('small', {
        textContent: [
          t('sc.urlCount', { n: h.pages }),
          h.profiles.map((p) => t(`pf.profile.${p}`)).join(' + '),
          h.over ? `${h.over} ${t('pf.stat.over')}` : '',
          h.regress ? `${h.regress} ${t('pf.stat.regress')}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      }),
      el('small', { textContent: h.status === 'running' ? '…' : h.status === 'cancelled' ? t('pf.item.cancelled') : '' }),
    ],
    onOpen: (h) => {
      ui.filter = '';
      ui.problems = false;
      view = null;
      load(h.id);
    },
    describe: (h) => `${hostOf(h.start, h.start)} · ${timeLabel(h.createdAt)}`,
    onDelete: async (h) => {
      await api(`/perf/${h.id}?purge=1`, { method: 'DELETE' });
      if (form.compareWith === h.id) form.compareWith = '';
      if (current?.id === h.id) {
        current = null;
        sessionStorage.removeItem(SESSION_KEY);
        updateBadge();
        view = null;
        draw();
      }
      refreshHistory();
    },
  });
}

/* ---------- Results ---------- */

function statusText(s) {
  if (s.status === 'running') return t('pf.running', { done: s.done, total: s.total });
  return t(s.status === 'done' ? 'pf.done' : 'pf.cancelled', { n: s.done });
}

function nowText(s) {
  const c = s.current;
  if (!c || s.status !== 'running') return '';
  if (c.queue) return t('pf.queued', { n: c.queue });
  const it = s.items[c.i];
  return t('pf.now', { path: pathOf(it.url), profile: t(`pf.profile.${it.profile}`), run: c.run || 1, runs: s.repeat, s: c.startedAt ? Math.max(0, Math.round((Date.now() - c.startedAt) / 1000)) : 0 });
}

/** The seconds counter of the page being measured. */
function syncTicker() {
  const need = current?.status === 'running' && ctx.visible();
  if (need && !ticker) ticker = setInterval(() => view?.now && current && (view.now.textContent = nowText(current)), 1000);
  else if (!need && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

function buildResults(s) {
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/perf/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el('button', { type: 'button', className: 'btn primary has-ico' }, iconText('play', t('pf.new')));
  again.addEventListener('click', () => {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
    updateBadge();
    draw();
    refreshHistory();
  });
  const csv = el('a', { className: 'btn small ghost sc-export', href: `/api/perf/${s.id}/lighthouse.csv`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name: 'lighthouse.csv' }), download: '' });
  const zip = el('a', { className: 'btn small ghost', href: `/api/perf/${s.id}/zip`, textContent: t('pf.zip'), download: '' });

  /* The answer first: do the pages meet the limits, and what to improve */
  const hero = resultHero({
    chips: [
      ['globe', s.pages === 1 ? s.items[0].url : t('sc.urlCount', { n: s.pages })],
      [s.profiles.length > 1 ? 'both' : s.profiles[0], s.profiles.map((p) => t(`pf.profile.${p}`)).join(' + ')],
      ...(s.repeat > 1 ? [['repeat', t('pf.res.median')]] : []),
      ['history', timeLabel(s.createdAt)],
      ...(s.compare ? [['compare', t('pf.comparedWith', { time: timeLabel(s.compare.createdAt) })]] : []),
    ],
    actions: [cancel, again],
  });
  const issues = el('div', { className: 'pf-issues' });
  hero.box.append(issues);
  const profiles = el('div', { className: 'pf-profiles' });

  /* Filters: only useful with more than one page */
  const filter = el('input', { type: 'search', className: 'sc-input', placeholder: t('sc.filterPh'), value: ui.filter });
  filter.addEventListener('input', () => {
    ui.filter = filter.value;
    drawResults();
  });
  const only = el('input', { type: 'checkbox', checked: ui.problems });
  only.addEventListener('change', () => {
    ui.problems = only.checked;
    drawResults();
  });
  const filters = s.pages > 1 ? el('div', { className: 'sc-filter' }, [filter, el('label', { className: 'toggle' }, [only, el('span', { textContent: t('pf.onlyProblems') })])]) : null;
  const limits = el('p', { className: 'pf-limits' }, [el('span', { textContent: t('pf.limits') }), ...Object.entries(s.limits).map(([k, v]) => el('span', { className: 'pf-limit', textContent: `${whatText(k)} ${CATS.includes(k) ? '≥' : '≤'} ${limitText(k, v)}` }))]);

  const body = el('div', { className: 'pf-table-wrap' });
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), hero, now: hero.status, issues, profiles, cancel, again, zip, body, history: historyBox, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      hero.box,
      profiles,
      el('section', { className: 'sc-card rs-panel' }, [
        el('div', { className: 'rs-panel-head' }, [el('div', {}, [el('h3', { textContent: t('pf.res.table') }), el('p', { className: 'sc-note', textContent: t('pf.res.tableLead') })]), csv, zip]),
        filters,
        body,
        limits,
      ]),
      el('section', { className: 'sc-card' }, [el('h3', { className: 'has-ico' }, iconText('history', t('pf.history'))), historyBox]),
    ]),
  );
  fillHistory(historyBox);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.hero.box)) buildResults(s);
  const v = view;
  v.hero.set(outcome(s));
  v.cancel.hidden = s.status !== 'running';
  v.again.hidden = s.status === 'running';
  v.zip.hidden = !s.items.some((it) => it.scores);
  const state = [s.status, s.done, s.current?.i];
  const once = (key, sig, fill) => {
    const now = JSON.stringify(sig);
    if (v.sig[key] !== now) fill((v.sig[key] = now));
  };
  once('top', state, () => {
    v.issues.replaceChildren(...issueRows(s));
    v.profiles.replaceChildren(...s.profiles.map((p) => profileCard(s, p)));
  });
  once('table', [ui, state], () => v.body.replaceChildren(table(s)));
}

/** What the card on top says: do all the measurements meet the limits? */
function outcome(s) {
  if (s.status === 'running') return { level: 'none', ico: 'gauge', sofar: true, title: statusText(s), status: nowText(s), progress: s.total ? s.done / s.total : 0 };
  const count = (test) => s.items.filter(test).length;
  const measured = count((it) => it.scores);
  const over = count((it) => it.over?.length);
  const fell = count((it) => it.regress?.length);
  const errors = count((it) => it.status === 'error');
  if (!measured) return { level: errors ? 'fail' : 'none', ico: 'gauge', title: errors ? t('pf.res.none') : statusText(s) };
  const level = over ? 'fail' : fell || errors ? 'warn' : 'pass';
  return {
    level,
    ico: 'alert',
    word: level === 'warn' ? '' : t(over ? 'lt.verdict.fail' : 'lt.verdict.pass'),
    note: s.status === 'cancelled' && level !== 'warn' ? t('lt.verdict.partial') : '',
    title: over ? t('pf.res.over', { n: over, total: measured }) : fell ? t('pf.res.fell', { n: fell }) : t('pf.res.pass', { n: measured }),
    status: [over && fell ? t('pf.res.fell', { n: fell }) : '', errors ? t('pf.res.errors', { n: errors }) : '', s.status === 'cancelled' ? statusText(s) : ''].filter(Boolean).join(' · '),
  };
}

const placeText = (it) => `${pathOf(it.url)} · ${t(`pf.profile.${it.profile}`)}`;

/** Every limit that is missed somewhere: what it is, the worst value, and what to do about it. */
function issueRows(s) {
  const all = s.items.flatMap((it) => (it.over || []).map((o) => ({ ...o, it })));
  const rows = [...CATS, ...METRIC_KEYS].map((id) => ({ id, hits: all.filter((o) => o.id === id).sort((a, b) => (CATS.includes(id) ? a.value - b.value : b.value - a.value)) })).filter((r) => r.hits.length);
  if (!rows.length) return [];
  return [
    el('h4', { textContent: t('pf.res.improve') }),
    ...rows.map(({ id, hits }) => {
      const worst = hits[0];
      return el('button', { type: 'button', className: 'pf-issue', title: t('pf.res.open'), onclick: () => openItem(current, worst.it.i) }, [
        el('span', { className: 'pf-issue-value' }, [el('strong', { textContent: limitText(id, worst.value) }), el('small', { textContent: t('lt.meter.limit', { limit: limitText(id, worst.limit) }) })]),
        el('span', { className: 'pf-issue-text' }, [
          el('strong', { textContent: t(`pf.name.${id}`) }),
          el('span', { textContent: t(`pf.about.${id}`) }),
          el('small', { textContent: hits.length > 1 ? t('pf.res.places', { n: hits.length, worst: placeText(worst.it) }) : placeText(worst.it) }),
        ]),
        icon('next'),
      ]);
    }),
  ];
}

const RING = { good: 'good', avg: 'fair', bad: 'poor', na: 'none' };
const scoreRing = (score, big = false) => el('span', { className: `sa-ring ${RING[scoreClass(score)]}${big ? ' big' : ''}`, style: `--p:${score ?? 0}` }, [el('strong', { textContent: score ?? '–' })]);

/** The four scores and three metrics of the phone or the desktop; with more pages, their average. */
function profileCard(s, p) {
  const done = s.items.filter((it) => it.profile === p && it.scores);
  const mean = (k) => {
    const vals = done.map((it) => it.metrics[k]).filter((x) => typeof x === 'number');
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  };
  const score = (c) => s.averages[p]?.[c];
  const metric = (k) => {
    const value = mean(k);
    const limit = s.limits[k];
    const top = Math.max(limit / 0.6, (value ?? 0) * 1.02);
    return el('li', { className: value === null ? '' : value > limit ? 'fail' : 'pass', title: t(`pf.about.${k}`) }, [el('span', { textContent: t(`pf.name.${k}`) }), barTrack((value ?? 0) / top, limit / top), el('b', { textContent: metricText(k, value) })]);
  };
  return el('section', { className: 'sc-card pf-profile-card' }, [
    el('h3', {}, [...iconText(p, t(`pf.profile.${p}`)), el('small', { textContent: done.length > 1 ? t('pf.res.average', { n: done.length }) : done.length ? '' : t('pf.res.waiting') })]),
    el('div', { className: 'pf-rings' }, CATS.map((c, n) => el('div', { className: n ? '' : 'main' }, [scoreRing(score(c), !n), el('span', { textContent: t(`lh.cat.${c}`) })]))),
    el('ul', { className: 'pf-metrics' }, METRIC_KEYS.map(metric)),
  ]);
}

const isProblem = (it) => it.over?.length || it.regress?.length || it.status === 'error';

function delta(now, before, k) {
  if (typeof now !== 'number' || typeof before !== 'number') return null;
  const d = now - before;
  if (CATS.includes(k)) {
    if (!d) return null;
    return el('small', { className: `pf-delta ${d < 0 ? (d <= -10 ? 'down big' : 'down') : 'up'}`, textContent: `${d > 0 ? '+' : '−'}${Math.abs(d)}` });
  }
  // Metrics: lower is better. Small changes are noise.
  const noise = k === 'cls' ? 0.01 : k === 'tbt' ? 50 : 200;
  if (Math.abs(d) < noise) return null;
  return el('small', { className: `pf-delta ${d > 0 ? 'down' : 'up'}`, textContent: `${d > 0 ? '+' : '−'}${metricText(k, Math.abs(d))}` });
}

function table(s) {
  const q = ui.filter.trim().toLowerCase();
  const rows = s.items.filter((it) => (!q || it.url.toLowerCase().includes(q)) && (!ui.problems || isProblem(it)));
  if (!rows.length) return el('p', { className: 'sc-empty', textContent: t('sc.noMatch') });
  const head = el('tr', {}, [
    el('th', { textContent: t('pf.col.page') }),
    el('th', { textContent: t('pf.col.profile') }),
    ...CATS.map((c) => el('th', { className: 'num', textContent: t(`lh.cat.${c}`) })),
    ...METRIC_KEYS.map((k) => el('th', { className: 'num', textContent: t(`pf.short.${k}`), title: t(`pf.name.${k}`) })),
    el('th', { ariaLabel: t('pf.res.open') }),
  ]);
  const body = rows.map((it, n) => {
    const overIds = new Set((it.over || []).map((o) => o.id));
    const regressIds = new Set((it.regress || []).map((o) => o.id));
    const first = rows[n - 1]?.u !== it.u; // the phone and the desktop of one page share its cell
    const next = rows.findIndex((x, k) => k > n && x.u !== it.u);
    const cells = it.scores
      ? [
          ...CATS.map((c) =>
            el('td', { className: `num pf-score ${scoreClass(it.scores[c])}${overIds.has(c) ? ' over' : ''}${regressIds.has(c) ? ' fell' : ''}` }, [
              el('span', { textContent: it.scores[c] ?? '–' }),
              delta(it.scores[c], it.before?.scores?.[c], c),
            ].filter(Boolean)),
          ),
          ...METRIC_KEYS.map((k) =>
            el('td', { className: `num pf-metric${overIds.has(k) ? ' over' : ''}` }, [el('span', { textContent: metricText(k, it.metrics[k]) }), delta(it.metrics[k], it.before?.metrics?.[k], k)].filter(Boolean)),
          ),
          el('td', { className: 'pf-open' }, el('button', { type: 'button', className: 'icon-btn sm', title: t('pf.res.open'), ariaLabel: `${t('pf.res.open')}: ${placeText(it)}` }, icon('next'))),
        ]
      : [el('td', { className: `pf-state ${it.status}`, colSpan: CATS.length + METRIC_KEYS.length + 1, textContent: it.status === 'error' ? `${t('pf.item.error')}: ${it.error || ''}` : t(`pf.item.${it.status}`) })];
    const path = pathOf(it.url) || it.url;
    const tr = el('tr', { className: first ? 'pf-first' : '' }, [
      first && el('td', { className: 'sc-url', rowSpan: next < 0 ? rows.length - n : next - n }, [el('strong', { textContent: path === '/' ? hostOf(it.url, it.url) : path }), el('small', { textContent: it.url })]),
      el('td', { className: 'pf-profile' }, el('span', {}, iconText(it.profile, t(`pf.profile.${it.profile}`)))),
      ...cells,
    ]);
    // The button in the last cell does the same for the keyboard: its click ends up here too.
    if (it.scores) tr.addEventListener('click', () => openItem(s, it.i));
    else tr.classList.add('static');
    return tr;
  });
  return el('table', { className: 'sc-table pf-table' }, [el('thead', {}, head), el('tbody', {}, body)]);
}

/* ---------- Details ---------- */

async function openItem(s, i) {
  const it = s.items[i];
  const m = openModal({ title: `${t('pf.detail')} · ${pathOf(it.url)} · ${t(`pf.profile.${it.profile}`)}`, className: 'audit-modal bchk-modal' });
  m.body.replaceChildren(el('p', { className: 'modal-note', textContent: t('sc.loading') }));
  let d;
  try {
    d = await api(`/perf/${s.id}/item/${i}`);
  } catch (err) {
    m.body.replaceChildren(el('p', { className: 'audit-error', textContent: err.message }));
    return;
  }
  const href = `/api/perf/${s.id}/report/${i}`;
  const out = [
    el('div', { className: 'sc-detail-meta' }, [
      el('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer', textContent: d.url }),
      d.finalUrl && d.finalUrl !== d.url ? el('span', { textContent: t('sc.finalUrl', { url: d.finalUrl }) }) : null,
      el('span', { textContent: t('pf.device', { device: d.device.name, w: d.device.viewport.width, h: d.device.viewport.height }) }),
      d.runScores ? el('span', { textContent: t('pf.runs', { list: d.runScores.join(', ') }) }) : null,
    ]),
    el('div', { className: 'audit-tools lh-actions' }, [
      el('a', { className: 'btn small', href, target: '_blank', rel: 'noopener', textContent: t('pf.openReport') }),
      el('a', { className: 'btn small ghost', href: `${href}?download=1`, textContent: t('pf.downloadReport') }),
    ]),
  ];
  if (d.over?.length) {
    out.push(el('h4', { textContent: t('pf.overTitle') }), el('ul', { className: 'lh-list pf-over-list' }, d.over.map((o) => el('li', { className: 'bad' }, [el('span', { textContent: t('pf.overRow', { what: whatText(o.id), value: limitText(o.id, o.value), limit: limitText(o.id, o.limit) }) })]))));
  } else out.push(el('p', { className: 'audit-ok', textContent: t('pf.withinLimits') }));
  if (d.regress?.length) {
    out.push(el('h4', { textContent: t('pf.regressTitle') }), el('ul', { className: 'lh-list pf-over-list' }, d.regress.map((x) => el('li', { className: 'bad' }, [el('span', { textContent: t('pf.regressRow', { what: whatText(x.id), before: x.before, after: x.after }) })]))));
  }
  out.push(el('section', { className: 'audit-section lh' }, lighthouseResult({ currentUrl: null }, d.result)));
  m.body.replaceChildren(...out.filter(Boolean));
}
