/* Performa module: Lighthouse for one page, a list of pages or a sitemap, as a phone and / or a
 * desktop, held against fixed limits (set on the server) and, optionally, against an earlier measurement
 * of the same pages (before / after a deploy). Measured on the server (server/perf.js), one run at
 * a time behind the testers' own Lighthouse runs. The run goes on when the tester switches module
 * or closes the tab; the last one is picked up again from sessionStorage. */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, openModal, serverFetch, historyList, hostOf } from './dom.js';
import { icon, iconText } from './icons.js';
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
    'pf.meta': ({ pages, profiles, repeat, time }) => `${pages} page${pages === 1 ? '' : 's'} · ${profiles}${repeat > 1 ? ' · median of 3' : ''} · ${time}`,
    'pf.comparedWith': ({ time }) => `Compared with the measurement of ${time}`,
    'pf.zip': 'ZIP (CSV + reports)',
    'pf.new': 'New measurement',
    'pf.stat.pages': 'measured',
    'pf.stat.over': 'below the limits',
    'pf.stat.regress': 'fell 10+ points',
    'pf.stat.avg': ({ profile }) => `average performance, ${profile}`,
    'pf.stat.errors': 'could not be measured',
    'pf.limits': 'Limits',
    'pf.onlyProblems': 'Only below limits or fallen',
    'pf.col.page': 'Page',
    'pf.col.profile': 'As',
    'pf.short.performance': 'Perf.',
    'pf.short.accessibility': 'A11y',
    'pf.short.best-practices': 'BP',
    'pf.short.seo': 'SEO',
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
    'pf.meta': ({ pages, profiles, repeat, time }) => `${pages} halaman · ${profiles}${repeat > 1 ? ' · median 3×' : ''} · ${time}`,
    'pf.comparedWith': ({ time }) => `Dibandingkan dengan pengukuran ${time}`,
    'pf.zip': 'ZIP (CSV + laporan)',
    'pf.new': 'Pengukuran baru',
    'pf.stat.pages': 'diukur',
    'pf.stat.over': 'di bawah batas',
    'pf.stat.regress': 'turun 10+ poin',
    'pf.stat.avg': ({ profile }) => `rata-rata performa, ${profile}`,
    'pf.stat.errors': 'gagal diukur',
    'pf.limits': 'Batas',
    'pf.onlyProblems': 'Hanya yang di bawah batas atau turun',
    'pf.col.page': 'Halaman',
    'pf.col.profile': 'Sebagai',
    'pf.short.performance': 'Perf.',
    'pf.short.accessibility': 'Aks.',
    'pf.short.best-practices': 'PT',
    'pf.short.seo': 'SEO',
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
const limitsText = (l) =>
  `${t('pf.limits')}: ${Object.entries(l)
    .map(([k, v]) => `${whatText(k)} ${CATS.includes(k) ? '≥' : '≤'} ${limitText(k, v)}`)
    .join(' · ')}`;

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
    fields.push(el('div', { className: 'sc-row' }, [el('div', { className: 'sc-url' }, [icon('globe'), input])]));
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
    fields.push(el('div', { className: 'sc-row' }, [el('div', { className: 'sc-url' }, [icon('sitemap'), sm]), read]));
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
  const compareField = field(t('pf.compare'), el('div', { className: 'sc-url' }, [icon('compare'), compare]), t('pf.compareTitle'));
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
  const bar = el('span', { className: 'batch-bar-fill' });
  const status = el('strong');
  const meta = el('span', { className: 'sc-meta' });
  const now = el('p', { className: 'sc-skip pf-now' });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/perf/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el('button', { type: 'button', className: 'btn small primary', textContent: t('pf.new') });
  again.addEventListener('click', () => {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
    updateBadge();
    draw();
    refreshHistory();
  });
  const csv = el('a', { className: 'btn small ghost sc-export', href: `/api/perf/${s.id}/lighthouse.csv`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name: 'lighthouse.csv' }), download: '' });
  const zip = el('a', { className: 'btn small ghost', href: `/api/perf/${s.id}/zip`, textContent: t('pf.zip'), download: '' });
  const cards = el('div', { className: 'sc-cards' });
  const limits = el('p', { className: 'sc-note pf-limits-line' });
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
  const body = el('div', { className: 'pf-table-wrap' });
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), bar, status, meta, now, cancel, again, csv, zip, cards, limits, body, history: historyBox, sig: '' };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-progress' }, [
        el('div', { className: 'sc-progress-top' }, [status, meta, el('div', { className: 'sc-actions' }, [cancel, again])]),
        el('div', { className: 'batch-bar' }, bar),
        now,
      ]),
      cards,
      el('section', { className: 'sc-card' }, [
        limits,
        el('div', { className: 'sc-filter' }, [filter, el('label', { className: 'toggle' }, [only, el('span', { textContent: t('pf.onlyProblems') })]), csv, zip]),
        body,
      ]),
      el('section', { className: 'sc-card' }, [el('h3', { className: 'has-ico' }, iconText('history', t('pf.history'))), historyBox]),
    ]),
  );
  fillHistory(historyBox);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.bar)) buildResults(s);
  const v = view;
  v.bar.style.width = `${s.total ? (s.done / s.total) * 100 : 0}%`;
  v.bar.parentElement.classList.toggle('done', s.status !== 'running');
  v.status.textContent = statusText(s);
  const profiles = s.profiles.map((p) => t(`pf.profile.${p}`)).join(' + ');
  v.meta.textContent = [t('pf.meta', { pages: s.pages, profiles, repeat: s.repeat, time: timeLabel(s.createdAt) }), s.compare ? t('pf.comparedWith', { time: timeLabel(s.compare.createdAt) }) : ''].filter(Boolean).join(' · ');
  v.now.textContent = nowText(s);
  v.now.hidden = s.status !== 'running';
  v.cancel.hidden = s.status !== 'running';
  v.again.hidden = s.status === 'running';
  v.zip.hidden = !s.items.some((it) => it.scores);
  v.limits.textContent = limitsText(s.limits);
  fillCards(v.cards, s);
  const sig = JSON.stringify([ui, s.status, s.done, s.current?.i, getLang()]);
  if (v.sig !== sig) {
    v.sig = sig;
    v.body.replaceChildren(table(s));
  }
}

function fillCards(box, s) {
  const stat = (level, n, label) => el('div', { className: `sc-stat ${level}` }, [el('strong', { textContent: String(n) }), el('small', { textContent: label })]);
  const measured = s.items.filter((it) => it.scores);
  const over = s.items.filter((it) => it.over?.length).length;
  const errors = s.items.filter((it) => it.status === 'error').length;
  const items = [stat('', `${s.done} / ${s.total}`, t('pf.stat.pages')), stat(over ? 'fail' : measured.length ? 'pass' : '', over, t('pf.stat.over'))];
  if (s.compare) {
    const regress = s.items.filter((it) => it.regress?.length).length;
    items.push(stat(regress ? 'fail' : measured.length ? 'pass' : '', regress, t('pf.stat.regress')));
  }
  for (const p of s.profiles) {
    const avg = s.averages[p]?.performance;
    items.push(stat({ good: 'pass', avg: 'warn', bad: 'fail', na: '' }[scoreClass(avg)], avg ?? '–', t('pf.stat.avg', { profile: t(`pf.profile.${p}`) })));
  }
  if (errors) items.push(stat('fail', errors, t('pf.stat.errors')));
  const sig = items.map((i) => i.className + i.textContent).join('|');
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...items);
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
    ...[...CATS, ...METRIC_KEYS].map((k) => el('th', { className: 'num', textContent: t(`pf.short.${k}`), title: whatText(k) })),
  ]);
  const body = rows.map((it) => {
    const overIds = new Set((it.over || []).map((o) => o.id));
    const regressIds = new Set((it.regress || []).map((o) => o.id));
    const first = it.i === 0 || s.items[it.i - 1]?.u !== it.u;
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
        ]
      : [el('td', { className: `pf-state ${it.status}`, colSpan: CATS.length + METRIC_KEYS.length, textContent: it.status === 'error' ? `${t('pf.item.error')}: ${it.error || ''}` : t(`pf.item.${it.status}`) })];
    const tr = el('tr', { className: first ? 'pf-first' : '' }, [
      el('td', { className: 'sc-url' }, first || ui.problems || q ? [el('span', { textContent: pathOf(it.url) || it.url }), el('small', { textContent: it.url })] : []),
      el('td', { className: 'pf-profile', textContent: t(`pf.profile.${it.profile}`) }),
      ...cells,
    ]);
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
