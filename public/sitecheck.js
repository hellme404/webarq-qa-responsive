/* Security & Link module: security headers and broken links of one page, a list of pages, the
 * pages of a sitemap, or a whole site (crawl), checked on the server (server/sitecheck.js) without
 * opening live devices. The run goes on when the tester switches module or closes the tab; the
 * last one is picked up again from sessionStorage. */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, openModal } from './dom.js';
import { loadAuth, startExtras, originOf } from './logins.js';
import { securityChecks, securityHead, secValue, netError, linkRow, anchorRows, reasonText } from './checks.js';

export const SITECHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>';

const SESSION_KEY = 'wqa:sitecheck';
const FORM_KEY = 'wqa:sitecheck:form';
const MAX_PAGES = 500;
const CRAWL_CHOICES = [25, 50, 100, 250, 500];
const LIST_LIMIT = 200; // rows drawn at once; "show more" adds the next ones
const LEVEL_ORDER = { fail: 0, warn: 1, info: 2, pass: 3 };

addStrings({
  en: {
    'mod.sitecheck': 'Security & Link',
    'sc.title': 'Security & Link',
    'sc.lead': 'Security headers and broken links of a page, a list of pages, a sitemap or a whole site, checked from the server. No live device needed; your saved logins are used.',
    'sc.mode.single': 'One URL',
    'sc.mode.list': 'URL list',
    'sc.mode.sitemap': 'Sitemap',
    'sc.mode.crawl': 'Crawl the site',
    'sc.urlPh': 'https://example.com/page',
    'sc.listPh': 'One URL per line\nhttps://example.com/\nhttps://example.com/about\n# lines starting with # are skipped',
    'sc.sitemapPh': 'Site or sitemap.xml address',
    'sc.readSitemap': 'Read sitemap',
    'sc.reading': 'Reading…',
    'sc.sitemapLoaded': ({ n }) => `${n} URL${n === 1 ? '' : 's'} read from the sitemap; check the list, then start.`,
    'sc.sitemapEmpty': 'The sitemap has no URLs.',
    'sc.sitemapCut': 'Only the first {max} URLs were kept.',
    'sc.crawlPh': 'Start page, e.g. https://example.com/',
    'sc.crawlMax': 'At most',
    'sc.crawlPages': '{n} pages',
    'sc.crawlNote': 'Follows the links of the same site from the start page. Files (PDF, images) are checked as links, not opened; log-out, delete and cart links are never followed.',
    'sc.urlCount': ({ n }) => `${n} URL${n === 1 ? '' : 's'}`,
    'sc.tooMany': 'At most {max} pages per check.',
    'sc.device': 'Visit as',
    'sc.deviceTitle': 'Pages are opened with this device\'s screen and user agent (in Chromium), so sites that serve another page to phones are checked as phones see them.',
    'sc.checkSecurity': 'Security headers',
    'sc.checkLinks': 'Broken links',
    'sc.start': 'Start check',
    'sc.starting': 'Starting…',
    'sc.loginsNote': 'Uses the passwords under Logins and a login shared from a device.',
    'sc.history': 'Earlier checks (kept for an hour)',
    'sc.noHistory': 'No earlier checks on the server.',
    'sc.histPages': ({ n }) => `${n} page${n === 1 ? '' : 's'}`,
    'sc.histBroken': ({ n }) => `${n} broken`,
    'sc.running': 'Checking… {done} / {total} pages',
    'sc.runningLinks': 'Checking links… {done} / {total}',
    'sc.done': 'Done: {n} pages checked',
    'sc.cancelled': 'Cancelled: {n} pages checked',
    'sc.meta': '{start} · {mode} · as {device} · {time}',
    'sc.metaCrawl': 'crawl, at most {n} pages',
    'sc.metaList': 'list of pages',
    'sc.skipped': ({ n }) => `The crawl found ${n} more page${n === 1 ? '' : 's'} past the limit; they were not checked. Run again with a higher limit to include them.`,
    'sc.cancel': 'Cancel',
    'sc.new': 'New check',
    'sc.copyMd': 'Copy as Markdown',
    'sc.copied': 'Copied as Markdown.',
    'sc.gone': 'That check is no longer on the server.',
    'sc.stat.pages': 'pages checked',
    'sc.stat.broken': 'broken links',
    'sc.stat.check': 'links to check',
    'sc.stat.staging': 'links to staging / local',
    'sc.stat.anchors': '#anchors with no target',
    'sc.stat.secFail': 'pages with security problems',
    'sc.stat.secWarn': 'pages with headers to check',
    'sc.tab.links': 'Problem links',
    'sc.tab.security': 'Security headers',
    'sc.tab.pages': 'Pages',
    'sc.filterPh': 'Filter by URL or text',
    'sc.allPages': 'All pages',
    'sc.allLevels': 'Broken and to check',
    'sc.onlyFail': 'Broken only',
    'sc.onlyWarn': 'To check only',
    'sc.onPages': ({ n, list }) => `on ${n} page${n === 1 ? '' : 's'}: ${list}`,
    'sc.noProblems': 'No problem links found.',
    'sc.noMatch': 'Nothing matches the filter.',
    'sc.moreProblems': 'Only the first 500 problem links are listed here; links.csv has every link.',
    'sc.showMore': 'Show {n} more',
    'sc.secOn': '{n} of {total} pages',
    'sc.secPages': 'Pages',
    'sc.secNone': 'No security results yet.',
    'sc.secSame': 'Headers are usually the same on every page: one fix in the server or CMS settings fixes them all.',
    'sc.col.page': 'Page',
    'sc.col.http': 'HTTP',
    'sc.col.security': 'Security',
    'sc.col.links': 'Links',
    'sc.col.depth': 'Depth',
    'sc.depthTitle': 'Clicks from the start page',
    'sc.page.pending': 'waiting',
    'sc.page.running': 'opening…',
    'sc.page.error': 'could not open: {error}',
    'sc.page.cancelled': 'not checked',
    'sc.page.same': 'same page as {url}',
    'sc.page.broken': 'page is broken (HTTP {n})',
    'sc.page.timeout': 'did not finish loading',
    'sc.secOk': 'OK',
    'sc.secShort': '{f} problem · {w} to check',
    'sc.linksShort': '{f} broken · {w} to check',
    'sc.linksOk': 'OK',
    'sc.wait': 'checking…',
    'sc.detail': 'Page details',
    'sc.foundOn': 'Found on {url}',
    'sc.finalUrl': 'Ends at {url}',
    'sc.titleLine': 'Title: {title}',
    'sc.loading': 'Loading…',
    'sc.pagesWith': 'Pages: {check}',
    'sc.firstPages': 'Only the first {n} are listed here; security.csv has every page.',
    'sc.md.title': 'Security & Link check',
    'sc.md.summary': '{pages} pages · {broken} broken links · {warn} to check · {staging} to staging or local addresses',
    'sc.md.security': 'Security headers (all pages)',
    'sc.md.links': 'Problem links',
    'sc.md.anchors': '#anchors with no target',
    'err.sitecheck_busy': '{max} checks are already running. Wait for one to finish.',
    'err.sitecheck_no_urls': 'Enter at least one valid URL.',
    'err.sitecheck_too_many_urls': 'At most {max} pages per check.',
    'err.sitecheck_no_checks': 'Pick at least one check.',
    'err.sitecheck_gone': 'This check no longer exists (results are kept for an hour).',
    'audit.toModule': 'Check the whole site',
    'audit.toModuleTitle': 'Open the Security & Link module and crawl this site',
  },
  id: {
    'mod.sitecheck': 'Security & Link',
    'sc.title': 'Security & Link',
    'sc.lead': 'Security header dan broken link dari satu halaman, daftar halaman, sitemap, atau seluruh situs, dicek dari server. Tidak perlu membuka perangkat live; login yang tersimpan ikut dipakai.',
    'sc.mode.single': 'Satu URL',
    'sc.mode.list': 'Daftar URL',
    'sc.mode.sitemap': 'Sitemap',
    'sc.mode.crawl': 'Crawl situs',
    'sc.urlPh': 'https://contoh.com/halaman',
    'sc.listPh': 'Satu URL per baris\nhttps://contoh.com/\nhttps://contoh.com/tentang\n# baris yang diawali # dilewati',
    'sc.sitemapPh': 'Alamat situs atau sitemap.xml',
    'sc.readSitemap': 'Baca sitemap',
    'sc.reading': 'Membaca…',
    'sc.sitemapLoaded': ({ n }) => `${n} URL dibaca dari sitemap; periksa daftarnya, lalu mulai.`,
    'sc.sitemapEmpty': 'Sitemap tidak berisi URL.',
    'sc.sitemapCut': 'Hanya {max} URL pertama yang diambil.',
    'sc.crawlPh': 'Halaman awal, mis. https://contoh.com/',
    'sc.crawlMax': 'Maksimal',
    'sc.crawlPages': '{n} halaman',
    'sc.crawlNote': 'Mengikuti link di situs yang sama mulai dari halaman awal. File (PDF, gambar) dicek sebagai link, tidak dibuka; link logout, hapus, dan keranjang tidak pernah diikuti.',
    'sc.urlCount': ({ n }) => `${n} URL`,
    'sc.tooMany': 'Maksimal {max} halaman per pengecekan.',
    'sc.device': 'Kunjungi sebagai',
    'sc.deviceTitle': 'Halaman dibuka dengan layar dan user agent perangkat ini (di Chromium), jadi situs yang menyajikan halaman lain untuk ponsel dicek seperti yang dilihat ponsel.',
    'sc.checkSecurity': 'Security header',
    'sc.checkLinks': 'Broken link',
    'sc.start': 'Mulai cek',
    'sc.starting': 'Memulai…',
    'sc.loginsNote': 'Memakai password di menu Login dan login yang dibagikan dari perangkat.',
    'sc.history': 'Pengecekan sebelumnya (disimpan satu jam)',
    'sc.noHistory': 'Belum ada pengecekan sebelumnya di server.',
    'sc.histPages': ({ n }) => `${n} halaman`,
    'sc.histBroken': ({ n }) => `${n} rusak`,
    'sc.running': 'Mengecek… {done} / {total} halaman',
    'sc.runningLinks': 'Mengecek link… {done} / {total}',
    'sc.done': 'Selesai: {n} halaman dicek',
    'sc.cancelled': 'Dibatalkan: {n} halaman dicek',
    'sc.meta': '{start} · {mode} · sebagai {device} · {time}',
    'sc.metaCrawl': 'crawl, maksimal {n} halaman',
    'sc.metaList': 'daftar halaman',
    'sc.skipped': ({ n }) => `Crawl menemukan ${n} halaman lagi di luar batas; halaman itu tidak dicek. Jalankan lagi dengan batas lebih besar untuk menyertakannya.`,
    'sc.cancel': 'Batalkan',
    'sc.new': 'Pengecekan baru',
    'sc.copyMd': 'Salin sebagai Markdown',
    'sc.copied': 'Disalin sebagai Markdown.',
    'sc.gone': 'Pengecekan itu sudah tidak ada di server.',
    'sc.stat.pages': 'halaman dicek',
    'sc.stat.broken': 'link rusak',
    'sc.stat.check': 'link perlu dicek',
    'sc.stat.staging': 'link ke staging / lokal',
    'sc.stat.anchors': '#anchor tanpa target',
    'sc.stat.secFail': 'halaman dengan masalah security',
    'sc.stat.secWarn': 'halaman dengan header perlu dicek',
    'sc.tab.links': 'Link bermasalah',
    'sc.tab.security': 'Security header',
    'sc.tab.pages': 'Halaman',
    'sc.filterPh': 'Saring berdasarkan URL atau teks',
    'sc.allPages': 'Semua halaman',
    'sc.allLevels': 'Rusak dan perlu dicek',
    'sc.onlyFail': 'Hanya yang rusak',
    'sc.onlyWarn': 'Hanya yang perlu dicek',
    'sc.onPages': ({ n, list }) => `di ${n} halaman: ${list}`,
    'sc.noProblems': 'Tidak ada link bermasalah.',
    'sc.noMatch': 'Tidak ada yang cocok dengan saringan.',
    'sc.moreProblems': 'Hanya 500 link bermasalah pertama yang ditampilkan di sini; links.csv berisi semua link.',
    'sc.showMore': 'Tampilkan {n} lagi',
    'sc.secOn': '{n} dari {total} halaman',
    'sc.secPages': 'Halaman',
    'sc.secNone': 'Belum ada hasil security.',
    'sc.secSame': 'Header biasanya sama di semua halaman: satu perbaikan di setelan server atau CMS memperbaiki semuanya.',
    'sc.col.page': 'Halaman',
    'sc.col.http': 'HTTP',
    'sc.col.security': 'Security',
    'sc.col.links': 'Link',
    'sc.col.depth': 'Kedalaman',
    'sc.depthTitle': 'Jumlah klik dari halaman awal',
    'sc.page.pending': 'menunggu',
    'sc.page.running': 'membuka…',
    'sc.page.error': 'tidak bisa dibuka: {error}',
    'sc.page.cancelled': 'tidak dicek',
    'sc.page.same': 'halaman yang sama dengan {url}',
    'sc.page.broken': 'halaman rusak (HTTP {n})',
    'sc.page.timeout': 'tidak selesai dimuat',
    'sc.secOk': 'OK',
    'sc.secShort': '{f} masalah · {w} cek',
    'sc.linksShort': '{f} rusak · {w} cek',
    'sc.linksOk': 'OK',
    'sc.wait': 'mengecek…',
    'sc.detail': 'Detail halaman',
    'sc.foundOn': 'Ditemukan di {url}',
    'sc.finalUrl': 'Berakhir di {url}',
    'sc.titleLine': 'Judul: {title}',
    'sc.loading': 'Memuat…',
    'sc.pagesWith': 'Halaman: {check}',
    'sc.firstPages': 'Hanya {n} pertama yang ditampilkan di sini; security.csv berisi semua halaman.',
    'sc.md.title': 'Cek Security & Link',
    'sc.md.summary': '{pages} halaman · {broken} link rusak · {warn} perlu dicek · {staging} ke alamat staging atau lokal',
    'sc.md.security': 'Security header (semua halaman)',
    'sc.md.links': 'Link bermasalah',
    'sc.md.anchors': '#anchor tanpa target',
    'err.sitecheck_busy': 'Sudah ada {max} pengecekan berjalan. Tunggu salah satu selesai.',
    'err.sitecheck_no_urls': 'Masukkan minimal satu URL yang valid.',
    'err.sitecheck_too_many_urls': 'Maksimal {max} halaman per pengecekan.',
    'err.sitecheck_no_checks': 'Pilih minimal satu pengecekan.',
    'err.sitecheck_gone': 'Pengecekan ini sudah tidak ada (hasil disimpan satu jam).',
    'audit.toModule': 'Cek seluruh situs',
    'audit.toModuleTitle': 'Buka modul Security & Link dan crawl situs ini',
  },
});

let ctx = { root: null, devices: () => [], visible: () => false, badge: () => {}, show: () => {} };
let current = null; // latest summary from the server
let history = [];
let pollTimer = null;
let view = null; // the results skeleton, built once per check
const ui = { tab: 'links', filter: '', page: '', level: '', limit: LIST_LIMIT };
const form = loadForm();

function loadForm() {
  const base = { mode: 'single', url: '', urls: '', sitemap: '', maxPages: 100, deviceId: 'desktop-1440', security: true, links: true };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(FORM_KEY) || '{}') };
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
  const res = await fetch(`/api${path}`, {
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

/* ---------------- Module life ---------------- */

/**
 * @param {object} c
 * @param {HTMLElement} c.root     where the module draws itself
 * @param {() => object[]} c.devices
 * @param {() => boolean} c.visible  is the module open now (polls slower when not)
 * @param {(text: string|null) => void} c.badge  progress on the module tab
 * @param {() => void} c.show      open the module
 */
export function initSiteCheck(c) {
  ctx = { ...ctx, ...c };
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) load(id, { quiet: true });
}

/** The module was opened (or the language changed): draw it. */
export function renderSiteCheck() {
  if (!ctx.root) return;
  view = null;
  draw();
  refreshHistory();
}

/** From the audit panel: crawl the site of the page a device shows. */
export function openSiteCheckWith({ url }) {
  form.mode = 'crawl';
  form.url = originOf(url) ? `${originOf(url)}/` : url;
  saveForm();
  if (current && current.status !== 'running') {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
  }
  ctx.show();
}

async function load(id, { quiet = false } = {}) {
  try {
    current = await api(`/sitecheck/${id}`);
    sessionStorage.setItem(SESSION_KEY, id);
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(SESSION_KEY);
      if (current?.id === id) current = null;
      if (!quiet) toast(t('sc.gone'));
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
    api(`/sitecheck/${id}`)
      .then((next) => {
        const finished = current?.id === id && current.status === 'running' && next.status !== 'running';
        current = next;
        if (finished) {
          refreshHistory();
          if (next.status === 'done' && !ctx.visible()) toast(t('sc.done', { n: next.pagesDone }), 'info');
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
  }, ctx.visible() ? 1200 : 4000);
}

function updateBadge() {
  ctx.badge(current?.status === 'running' ? `${current.pagesDone}/${current.pages.length}` : null);
}

function refreshHistory() {
  api('/sitechecks')
    .then((res) => {
      history = res.checks;
      if (ctx.visible() && !current) draw();
      else if (view?.history) fillHistory(view.history);
    })
    .catch(() => {});
}

/* ---------------- Drawing ---------------- */

function draw() {
  if (!ctx.root) return;
  if (current) drawResults();
  else drawSetup();
}

function header() {
  return el('div', { className: 'sc-head' }, [el('h2', { textContent: t('sc.title') }), el('p', { textContent: t('sc.lead') })]);
}

/* ---------- Setup ---------- */

function drawSetup() {
  view = null;
  const modes = el(
    'div',
    { className: 'sc-modes', role: 'group' },
    ['single', 'list', 'sitemap', 'crawl'].map((m) =>
      el('button', {
        type: 'button',
        textContent: t(`sc.mode.${m}`),
        ariaPressed: String(form.mode === m),
        onclick: () => {
          form.mode = m;
          saveForm();
          drawSetup();
        },
      }),
    ),
  );
  const start = el('button', { type: 'button', className: 'btn primary', textContent: t('sc.start') });
  const count = el('span', { className: 'sc-note' });
  const fields = [];

  if (form.mode === 'single' || form.mode === 'crawl') {
    const input = el('input', { type: 'text', className: 'sc-input', value: form.url, placeholder: t(form.mode === 'crawl' ? 'sc.crawlPh' : 'sc.urlPh'), spellcheck: false });
    input.addEventListener('input', () => {
      form.url = input.value;
      saveForm();
      update();
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && !start.disabled && start.click());
    const row = [input];
    if (form.mode === 'crawl') {
      const max = el(
        'select',
        {},
        CRAWL_CHOICES.map((n) => el('option', { value: n, textContent: t('sc.crawlPages', { n }), selected: form.maxPages === n })),
      );
      max.addEventListener('change', () => {
        form.maxPages = Number(max.value);
        saveForm();
      });
      row.push(el('label', {}, [el('span', { textContent: t('sc.crawlMax') }), max]));
    }
    fields.push(el('div', { className: 'sc-row' }, row));
    if (form.mode === 'crawl') fields.push(el('p', { className: 'sc-note', textContent: t('sc.crawlNote') }));
    setTimeout(() => input.focus(), 0);
  } else {
    if (form.mode === 'sitemap') {
      const sm = el('input', { type: 'text', className: 'sc-input', value: form.sitemap || originOf(parseUrls(form.urls)[0] || '') || '', placeholder: t('sc.sitemapPh'), spellcheck: false });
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
          form.urls = res.urls.slice(0, MAX_PAGES).join('\n');
          form.mode = 'list';
          saveForm();
          toast(t('sc.sitemapLoaded', { n: res.urls.length }), 'info');
          if (res.urls.length > MAX_PAGES) toast(t('sc.sitemapCut', { max: MAX_PAGES }));
          drawSetup();
        } catch (err) {
          toast(err.message);
        } finally {
          read.disabled = false;
          read.textContent = t('sc.readSitemap');
        }
      });
      fields.push(el('div', { className: 'sc-row' }, [sm, read]));
      setTimeout(() => sm.focus(), 0);
    } else {
      const area = el('textarea', { value: form.urls, placeholder: t('sc.listPh'), spellcheck: false, rows: 8 });
      area.addEventListener('input', () => {
        form.urls = area.value;
        saveForm();
        update();
      });
      fields.push(area, count);
    }
  }

  /* Visit as + checks */
  const devices = ctx.devices();
  const device = el(
    'select',
    { title: t('sc.deviceTitle') },
    ['desktop', 'tablet', 'mobile'].map((cat) =>
      el(
        'optgroup',
        { label: { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' }[cat] },
        devices.filter((d) => d.category === cat).map((d) => el('option', { value: d.id, textContent: `${d.name} · ${d.viewport.width}×${d.viewport.height}`, selected: d.id === form.deviceId })),
      ),
    ),
  );
  device.addEventListener('change', () => {
    form.deviceId = device.value;
    saveForm();
  });
  const check = (key, prop) => {
    const box = el('input', { type: 'checkbox', checked: form[prop] });
    box.addEventListener('change', () => {
      form[prop] = box.checked;
      saveForm();
      update();
    });
    return el('label', { className: 'toggle' }, [box, el('span', { textContent: t(key) })]);
  };
  const options = el('div', { className: 'sc-row' }, [
    el('label', { title: t('sc.deviceTitle') }, [el('span', { textContent: t('sc.device') }), device]),
    check('sc.checkSecurity', 'security'),
    check('sc.checkLinks', 'links'),
  ]);

  start.addEventListener('click', async () => {
    start.disabled = true;
    start.textContent = t('sc.starting');
    try {
      const extras = startExtras();
      const body = {
        mode: form.mode === 'crawl' ? 'crawl' : 'list',
        deviceId: form.deviceId,
        checks: { security: form.security, links: form.links },
        auth: extras.auth,
        storageState: extras.storageState,
        locale: getLang(),
      };
      if (form.mode === 'crawl') Object.assign(body, { start: form.url.trim(), maxPages: form.maxPages });
      else body.urls = form.mode === 'single' ? [form.url.trim()] : parseUrls(form.urls);
      current = await api('/sitecheck', { method: 'POST', body });
      sessionStorage.setItem(SESSION_KEY, current.id);
      ui.tab = 'links';
      ui.filter = ui.page = ui.level = '';
      ui.limit = LIST_LIMIT;
      updateBadge();
      draw();
      schedulePoll();
    } catch (err) {
      toast(err.message);
      start.disabled = false;
      start.textContent = t('sc.start');
    }
  });

  function update() {
    let ok = form.security || form.links;
    if (form.mode === 'list') {
      const n = parseUrls(form.urls).length;
      count.textContent = n > MAX_PAGES ? t('sc.tooMany', { max: MAX_PAGES }) : t('sc.urlCount', { n });
      count.classList.toggle('over', n > MAX_PAGES);
      ok &&= n > 0 && n <= MAX_PAGES;
    } else if (form.mode === 'sitemap') ok = false;
    else ok &&= Boolean(form.url.trim());
    start.disabled = !ok;
  }

  const historyBox = el('div', { className: 'sc-history' });
  fillHistory(historyBox);
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-form' }, [modes, ...fields, options, el('div', { className: 'sc-foot' }, [el('p', { className: 'sc-note', textContent: t('sc.loginsNote') }), start])]),
      el('section', { className: 'sc-card' }, [el('h3', { textContent: t('sc.history') }), historyBox]),
    ]),
  );
  update();
}

function fillHistory(box) {
  if (!history.length) return box.replaceChildren(el('p', { className: 'sc-empty', textContent: t('sc.noHistory') }));
  box.replaceChildren(
    ...history.map((h) =>
      el(
        'button',
        {
          type: 'button',
          className: h.id === current?.id ? 'on' : '',
          onclick: () => {
            ui.tab = 'links';
            ui.filter = ui.page = ui.level = '';
            ui.limit = LIST_LIMIT;
            view = null;
            load(h.id);
          },
        },
        [
          el('strong', { textContent: h.start }),
          el('small', { textContent: timeLabel(h.createdAt) }),
          el('small', { textContent: [t(h.mode === 'crawl' ? 'sc.mode.crawl' : 'sc.metaList'), t('sc.histPages', { n: h.pages }), h.broken ? t('sc.histBroken', { n: h.broken }) : ''].filter(Boolean).join(' · ') }),
          el('small', { textContent: h.status === 'running' ? '…' : h.status === 'cancelled' ? t('sc.page.cancelled') : '' }),
        ],
      ),
    ),
  );
}

/* ---------- Results ---------- */

function statusText(s) {
  const total = s.pages.length;
  if (s.status === 'running' && s.pagesDone === total && s.links.todo > s.links.done) return t('sc.runningLinks', { done: s.links.done, total: s.links.todo });
  if (s.status === 'running') return t('sc.running', { done: s.pagesDone, total });
  return t(s.status === 'done' ? 'sc.done' : 'sc.cancelled', { n: s.pagesDone });
}

function buildResults(s) {
  const bar = el('span', { className: 'batch-bar-fill' });
  const status = el('strong');
  const meta = el('span', { className: 'sc-meta' });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/sitecheck/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el('button', { type: 'button', className: 'btn small primary', textContent: t('sc.new') });
  again.addEventListener('click', () => {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
    updateBadge();
    draw();
    refreshHistory();
  });
  const md = el('button', { type: 'button', className: 'btn small', textContent: t('sc.copyMd') });
  md.addEventListener('click', () =>
    navigator.clipboard.writeText(markdown(current)).then(
      () => toast(t('sc.copied'), 'info'),
      (err) => toast(err.message),
    ),
  );
  const csvs = ['pages', 'links', 'security'].map((n) => el('a', { className: 'btn small ghost', href: `/api/sitecheck/${s.id}/${n}.csv`, textContent: `${n}.csv` }));
  const skip = el('p', { className: 'sc-skip' });
  const cards = el('div', { className: 'sc-cards' });
  const tabs = el('div', { className: 'sc-tabs', role: 'tablist' });
  const tools = el('div', { className: 'sc-filter' });
  const body = el('div');
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), bar, status, meta, cancel, again, md, csvs, skip, cards, tabs, tools, body, history: historyBox, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-progress' }, [
        el('div', { className: 'sc-progress-top' }, [status, meta, el('div', { className: 'sc-actions' }, [cancel, md, ...csvs, again])]),
        el('div', { className: 'batch-bar' }, bar),
        skip,
      ]),
      cards,
      el('section', { className: 'sc-card' }, [tabs, tools, body]),
      el('section', { className: 'sc-card' }, [el('h3', { textContent: t('sc.history') }), historyBox]),
    ]),
  );
  fillHistory(historyBox);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.bar)) buildResults(s);
  const v = view;
  const work = s.pages.length + s.links.todo;
  v.bar.style.width = `${work ? ((s.pagesDone + s.links.done) / work) * 100 : 0}%`;
  v.bar.parentElement.classList.toggle('done', s.status !== 'running');
  v.status.textContent = statusText(s);
  v.meta.textContent = t('sc.meta', {
    start: s.start.replace(/^https?:\/\//, ''),
    mode: s.mode === 'crawl' ? t('sc.metaCrawl', { n: s.maxPages }) : t('sc.metaList'),
    device: s.device.name,
    time: timeLabel(s.createdAt),
  });
  v.cancel.hidden = s.status !== 'running';
  v.again.hidden = s.status === 'running';
  v.csvs[1].hidden = !s.checks.links;
  v.csvs[2].hidden = !s.checks.security;
  v.skip.textContent = s.skipped ? t('sc.skipped', { n: s.skipped }) : '';
  v.skip.hidden = !s.skipped;
  fillCards(v.cards, s);
  fillTabs(v.tabs, s);
  const sig = JSON.stringify([ui, s.status, s.pagesDone, s.links.done, s.links.counts, s.security.pages, s.pages.length]);
  if (v.sig.body !== sig) {
    v.sig.body = sig;
    fillTab(s);
  }
}

function fillCards(box, s) {
  const final = s.pages.filter((p) => p.status === 'done' && p.sameAs === undefined);
  const stat = (level, n, key) => el('div', { className: `sc-stat ${level}` }, [el('strong', { textContent: String(n) }), el('small', { textContent: t(key) })]);
  const items = [stat('', `${s.pagesDone} / ${s.pages.length}`, 'sc.stat.pages')];
  if (s.checks.links) {
    items.push(
      stat(s.links.counts.fail ? 'fail' : 'pass', s.links.counts.fail, 'sc.stat.broken'),
      stat(s.links.counts.warn ? 'warn' : 'pass', s.links.counts.warn, 'sc.stat.check'),
      stat(s.links.staging ? 'fail' : 'pass', s.links.staging, 'sc.stat.staging'),
      stat(s.links.anchors ? 'warn' : 'pass', s.links.anchors, 'sc.stat.anchors'),
    );
  }
  if (s.checks.security) {
    items.push(stat(s.security.pages.fail ? 'fail' : final.length ? 'pass' : '', s.security.pages.fail, 'sc.stat.secFail'), stat(s.security.pages.warn ? 'warn' : final.length ? 'pass' : '', s.security.pages.warn, 'sc.stat.secWarn'));
  }
  const sig = items.map((i) => i.className + i.textContent).join('|');
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(...items);
}

function fillTabs(box, s) {
  const tabs = [
    s.checks.links && ['links', s.links.counts.fail + s.links.counts.warn + s.links.anchors],
    s.checks.security && ['security', s.security.checks.filter((c) => c.counts.fail || c.counts.warn).length],
    ['pages', s.pages.length],
  ].filter(Boolean);
  if (!tabs.some(([k]) => k === ui.tab)) ui.tab = tabs[0][0];
  const sig = JSON.stringify([tabs, ui.tab, getLang()]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.replaceChildren(
    ...tabs.map(([key, n]) =>
      el('button', { type: 'button', role: 'tab', ariaSelected: String(ui.tab === key), onclick: () => switchTab(key) }, [el('span', { textContent: t(`sc.tab.${key}`) }), el('span', { className: 'count', textContent: String(n) })]),
    ),
  );
}

function switchTab(key) {
  ui.tab = key;
  ui.limit = LIST_LIMIT;
  drawResults();
}

/** The filter row and the content of the open tab. */
function fillTab(s) {
  const { tools, body } = view;
  if (ui.tab === 'security') {
    tools.replaceChildren(el('p', { className: 'sc-note', textContent: t('sc.secSame') }));
    return body.replaceChildren(securityTab(s));
  }
  // Text filter (kept while results come in) + page / level filter.
  if (!tools.querySelector('input') || tools.dataset.tab !== ui.tab) {
    tools.dataset.tab = ui.tab;
    const input = el('input', { type: 'search', value: ui.filter, placeholder: t('sc.filterPh') });
    input.addEventListener('input', () => {
      ui.filter = input.value;
      ui.limit = LIST_LIMIT;
      drawResults();
    });
    const parts = [input];
    if (ui.tab === 'links') {
      const level = el('select', {}, [
        el('option', { value: '', textContent: t('sc.allLevels') }),
        el('option', { value: 'fail', textContent: t('sc.onlyFail'), selected: ui.level === 'fail' }),
        el('option', { value: 'warn', textContent: t('sc.onlyWarn'), selected: ui.level === 'warn' }),
      ]);
      level.addEventListener('change', () => {
        ui.level = level.value;
        drawResults();
      });
      const page = el('select', { className: 'sc-page-filter' });
      page.addEventListener('change', () => {
        ui.page = page.value;
        drawResults();
      });
      parts.push(level, page);
    }
    tools.replaceChildren(...parts);
  }
  const pageSel = tools.querySelector('.sc-page-filter');
  if (pageSel && pageSel.options.length !== s.pages.length + 1) {
    pageSel.replaceChildren(el('option', { value: '', textContent: t('sc.allPages') }), ...s.pages.map((p) => el('option', { value: String(p.u), textContent: pathOf(p.url), selected: String(p.u) === ui.page })));
  }
  body.replaceChildren(ui.tab === 'links' ? linksTab(s) : pagesTab(s));
}

const matches = (text) => !ui.filter || text.toLowerCase().includes(ui.filter.trim().toLowerCase());

function more(total, shown) {
  if (total <= shown) return null;
  return el('button', {
    type: 'button',
    className: 'btn small sc-more',
    textContent: t('sc.showMore', { n: Math.min(LIST_LIMIT, total - shown) }),
    onclick: () => {
      ui.limit += LIST_LIMIT;
      view.sig.body = '';
      drawResults();
    },
  });
}

function linksTab(s) {
  const only = ui.page === '' ? null : Number(ui.page);
  const rows = s.links.problems.filter((l) => (only === null || l.pages.includes(only)) && (!ui.level || l.level === ui.level) && matches(`${l.url} ${l.text || ''} ${l.finalUrl || ''}`));
  const pagesOf = (l) =>
    el('small', {
      className: 'link-pages',
      textContent: t('sc.onPages', { n: l.pageCount, list: l.pages.slice(0, 6).map((u) => pathOf(s.pages[u]?.url || '')).join(', ') + (l.pageCount > 6 ? ', …' : '') }),
    });
  const anchors =
    ui.level === 'fail'
      ? []
      : s.pages
          .filter((p) => (only === null || p.u === only) && p.links?.anchors)
          .map((p) => p.u);
  const out = [];
  if (!s.links.problems.length && !anchors.length && s.status !== 'running') out.push(el('p', { className: 'audit-ok', textContent: t('sc.noProblems') }));
  else if (!rows.length && !anchors.length) out.push(el('p', { className: 'sc-empty', textContent: s.status === 'running' ? t('sc.wait') : t('sc.noMatch') }));
  if (rows.length) out.push(el('ul', { className: 'link-list' }, rows.slice(0, ui.limit).map((l) => linkRow(l, { pages: pagesOf }))), more(rows.length, ui.limit));
  if (anchors.length) {
    // Anchors live in the page details; list the pages that have them, each opens its details.
    out.push(
      el('h5', { className: 'links-sub', textContent: t('sc.stat.anchors') }),
      el(
        'ul',
        { className: 'link-list' },
        anchors.map((u) =>
          el('li', { className: 'link-row warn' }, [
            el('span', { className: 'lvl warn', textContent: t('level.warn') }),
            el('div', { className: 'link-main' }, [
              el('div', { className: 'link-what' }, [el('strong', { textContent: `${s.pages[u].links.anchors} × ${t('reason.missing_anchor')}` })]),
              el('a', { className: 'link-url', href: '#', textContent: s.pages[u].url, onclick: (e) => (e.preventDefault(), openPage(s, u)) }),
            ]),
          ]),
        ),
      ),
    );
  }
  if (s.links.counts.fail + s.links.counts.warn > s.links.problems.length) out.push(el('p', { className: 'modal-note', textContent: t('sc.moreProblems') }));
  return el('div', {}, out.filter(Boolean));
}

function securityTab(s) {
  const checks = [...s.security.checks].sort((a, b) => rank(a) - rank(b));
  if (!checks.length) return el('p', { className: 'sc-empty', textContent: s.status === 'running' ? t('sc.wait') : t('sc.secNone') });
  const total = (c) => c.counts.fail + c.counts.warn + c.counts.info + c.counts.pass;
  return el(
    'div',
    { className: 'sc-sec-list' },
    checks.map((c) => {
      const level = c.counts.fail ? 'fail' : c.counts.warn ? 'warn' : c.counts.info ? 'info' : 'pass';
      const bad = c.counts.fail || c.counts.warn ? c.counts.fail + c.counts.warn : level === 'info' ? c.counts.info : c.counts.pass;
      const value = c.sample ? secValue(c.sample) : '';
      const examples = c.sample?.examples || [];
      const pages = [...(c.pages.fail || []), ...(c.pages.warn || [])];
      return el('div', { className: `sc-sec-row ${level}` }, [
        el('span', { className: `lvl ${level}`, textContent: t(`level.${level}`) }),
        el('div', {}, [
          el('div', { className: 'audit-check-label', textContent: t(`chk.sec.${c.id}`) }),
          value ? el('div', { className: 'audit-check-value', textContent: value }) : null,
          examples.length ? el('ul', { className: 'audit-check-value' }, examples.slice(0, 6).map((x) => el('li', { textContent: c.id === 'csp' ? t(`sec.note.${x}`) : x }))) : null,
        ]),
        el('div', { className: 'sc-sec-pages' }, [
          el('div', { textContent: t('sc.secOn', { n: bad, total: total(c) }) }),
          pages.length ? el('button', { type: 'button', className: 'btn small ghost', textContent: t('sc.secPages'), onclick: () => openCheckPages(s, c, pages) }) : null,
        ]),
      ]);
    }),
  );
}

const rank = (c) => (c.counts.fail ? 0 : c.counts.warn ? 1 : c.counts.info ? 2 : 3);

function pageNote(p, s) {
  if (p.status === 'pending' || p.status === 'running' || p.status === 'cancelled') return t(`sc.page.${p.status}`);
  if (p.status === 'error') return t('sc.page.error', { error: p.error });
  if (p.sameAs !== undefined) return t('sc.page.same', { url: pathOf(s.pages[p.sameAs]?.url || '') });
  if (p.http >= 400) return t('sc.page.broken', { n: p.http });
  return p.warning === 'load_timeout' ? t('sc.page.timeout') : '';
}

function secChip(p) {
  const sec = p.security;
  if (!sec) return null;
  if (sec.state !== 'done') return el('span', { className: 'bchk-chip muted', textContent: sec.state === 'running' ? t('sc.wait') : '—' });
  if (sec.error) return el('span', { className: 'bchk-chip fail', textContent: netError(sec.error) });
  return el('span', { className: `bchk-chip ${sec.level}`, textContent: sec.fail || sec.warn ? t('sc.secShort', { f: sec.fail, w: sec.warn }) : t('sc.secOk') });
}

function linksChip(p) {
  const l = p.links;
  if (!l) return null;
  if (l.status === 'running') return el('span', { className: 'bchk-chip muted', textContent: `${l.done} / ${l.total}` });
  if (l.status !== 'done') return el('span', { className: 'bchk-chip muted', textContent: l.status === 'error' ? l.error : '—' });
  const f = l.counts.fail;
  const w = l.counts.warn + l.anchors;
  return el('span', { className: `bchk-chip ${f ? 'fail' : w ? 'warn' : 'pass'}`, textContent: f || w ? t('sc.linksShort', { f, w }) : t('sc.linksOk') });
}

function pagesTab(s) {
  const rows = s.pages.filter((p) => matches(`${p.url} ${p.title || ''}`));
  if (!rows.length) return el('p', { className: 'sc-empty', textContent: t('sc.noMatch') });
  const head = el('tr', {}, [
    el('th', { textContent: t('sc.col.page') }),
    el('th', { className: 'num', textContent: t('sc.col.http') }),
    s.checks.security ? el('th', { textContent: t('sc.col.security') }) : null,
    s.checks.links ? el('th', { textContent: t('sc.col.links') }) : null,
    s.mode === 'crawl' ? el('th', { className: 'num', textContent: t('sc.col.depth'), title: t('sc.depthTitle') }) : null,
  ].filter(Boolean));
  const body = rows.slice(0, ui.limit).map((p) => {
    const note = pageNote(p, s);
    const tr = el('tr', {}, [
      el('td', { className: 'sc-url' }, [el('span', { textContent: p.url }), p.title ? el('small', { textContent: p.title }) : null, note ? el('small', { textContent: note }) : null]),
      el('td', { className: `num sc-http${p.http >= 400 ? ' bad' : ''}`, textContent: p.http ?? '' }),
      s.checks.security ? el('td', {}, [secChip(p)].filter(Boolean)) : null,
      s.checks.links ? el('td', {}, [linksChip(p)].filter(Boolean)) : null,
      s.mode === 'crawl' ? el('td', { className: 'num', textContent: String(p.depth) }) : null,
    ].filter(Boolean));
    tr.addEventListener('click', () => openPage(s, p.u));
    return tr;
  });
  return el('div', {}, [el('table', { className: 'sc-table' }, [el('thead', {}, head), el('tbody', {}, body)]), more(rows.length, ui.limit)].filter(Boolean));
}

/* ---------- Details ---------- */

/** Everything about one page: how it loaded, its security checks, all its links. */
async function openPage(s, u) {
  const p = s.pages[u];
  const m = openModal({ title: `${t('sc.detail')} · ${pathOf(p.url)}`, className: 'audit-modal bchk-modal' });
  m.body.replaceChildren(el('p', { className: 'modal-note', textContent: t('sc.loading') }));
  let d;
  try {
    d = await api(`/sitecheck/${s.id}/page/${u}`);
  } catch (err) {
    m.body.replaceChildren(el('p', { className: 'audit-error', textContent: err.message }));
    return;
  }
  const out = [
    el('div', { className: 'sc-detail-meta' }, [
      el('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer', textContent: d.url }),
      d.title ? el('span', { textContent: t('sc.titleLine', { title: d.title }) }) : null,
      d.finalUrl && d.finalUrl !== d.url ? el('span', { textContent: t('sc.finalUrl', { url: d.finalUrl }) }) : null,
      d.fromUrl ? el('span', { textContent: t('sc.foundOn', { url: d.fromUrl }) }) : null,
      pageNote(d, s) ? el('span', { textContent: pageNote(d, s) }) : null,
    ]),
  ];
  if (d.security) {
    out.push(el('h4', { textContent: t('sc.tab.security') }));
    if (d.security.state !== 'done') out.push(el('p', { className: 'modal-note', textContent: d.security.state === 'running' ? t('sc.wait') : d.security.error || '—' }));
    else {
      out.push(securityHead(d.security));
      out.push(d.security.error ? el('p', { className: 'audit-error', textContent: t('sec.failed', { error: netError(d.security.error) }) }) : securityChecks(d.security.checks));
    }
  }
  if (d.links) {
    out.push(el('h4', { textContent: t('links.title') }));
    if (d.links.status !== 'done') out.push(el('p', { className: 'modal-note', textContent: d.links.status === 'running' ? t('links.running', d.links) : d.links.error || '—' }));
    else {
      const problems = d.links.links.filter((l) => l.level === 'fail' || l.level === 'warn' || l.level === 'info');
      const okRows = d.links.links.filter((l) => l.level === 'ok');
      out.push(el('p', { className: 'modal-note', textContent: t('links.summary', { total: d.links.total, fail: d.links.counts.fail, warn: d.links.counts.warn, info: d.links.counts.info }) }));
      if (problems.length) out.push(el('ul', { className: 'link-list' }, problems.map((l) => linkRow(l))));
      else out.push(el('p', { className: 'audit-ok', textContent: t('links.allGood') }));
      if (okRows.length) {
        const list = el('ul', { className: 'link-list', hidden: true }, okRows.map((l) => linkRow(l)));
        const toggle = el('button', { type: 'button', className: 'btn small ghost', textContent: t('links.showAll', { n: okRows.length }) });
        toggle.addEventListener('click', () => {
          list.hidden = !list.hidden;
          toggle.textContent = list.hidden ? t('links.showAll', { n: okRows.length }) : t('links.hideOk');
        });
        out.push(toggle, list);
      }
      if (d.links.anchors?.length) out.push(el('h5', { className: 'links-sub', textContent: t('links.anchors') }), el('ul', { className: 'link-list' }, anchorRows(d.links.anchors)));
      if (d.links.truncated) out.push(el('p', { className: 'modal-note', textContent: t('links.truncated', { max: 500 }) }));
    }
  }
  m.body.replaceChildren(...out.filter(Boolean));
}

/** The pages where one security check is a problem; each opens its details. */
function openCheckPages(s, c, us) {
  const m = openModal({ title: t('sc.pagesWith', { check: t(`chk.sec.${c.id}`) }), className: 'audit-modal bchk-modal' });
  m.body.replaceChildren(
    el(
      'ul',
      { className: 'link-list' },
      us.map((u) => {
        const level = c.pages.fail.includes(u) ? 'fail' : 'warn';
        return el('li', { className: `link-row ${level}` }, [
          el('span', { className: `lvl ${level}`, textContent: t(`level.${level}`) }),
          el('div', { className: 'link-main' }, [
            el('a', {
              className: 'link-url',
              href: '#',
              textContent: s.pages[u]?.url || '',
              onclick: (e) => {
                e.preventDefault();
                m.close();
                openPage(s, u);
              },
            }),
          ]),
        ]);
      }),
    ),
    ...(c.counts.fail + c.counts.warn > us.length ? [el('p', { className: 'modal-note', textContent: t('sc.firstPages', { n: us.length }) })] : []),
  );
}

/* ---------- Markdown (for a ticket) ---------- */

function markdown(s) {
  const lines = [`## ${t('sc.md.title')} · ${s.start}`, '', `- ${t('sc.meta', { start: s.start, mode: s.mode === 'crawl' ? t('sc.metaCrawl', { n: s.maxPages }) : t('sc.metaList'), device: s.device.name, time: timeLabel(s.createdAt) })}`];
  if (s.checks.links) lines.push(`- ${t('sc.md.summary', { pages: s.pagesDone, broken: s.links.counts.fail, warn: s.links.counts.warn, staging: s.links.staging })}`);
  if (s.checks.security && s.security.checks.length) {
    lines.push('', `### ${t('sc.md.security')}`, '');
    for (const c of [...s.security.checks].sort((a, b) => rank(a) - rank(b))) {
      if (!c.counts.fail && !c.counts.warn) continue;
      const level = c.counts.fail ? 'fail' : 'warn';
      const value = c.sample ? secValue(c.sample) : '';
      lines.push(`- **${t(`level.${level}`)}** · ${t(`chk.sec.${c.id}`)}${value ? `: ${value}` : ''} (${t('sc.secOn', { n: c.counts.fail + c.counts.warn, total: c.counts.fail + c.counts.warn + c.counts.info + c.counts.pass })})`);
      for (const x of (c.sample?.examples || []).slice(0, 6)) lines.push(`  - ${c.id === 'csp' ? t(`sec.note.${x}`) : x}`);
    }
  }
  if (s.checks.links && s.links.problems.length) {
    lines.push('', `### ${t('sc.md.links')}`, '');
    for (const l of s.links.problems) {
      const status = l.error ? netError(l.error) : l.chain ? l.chain.join(' → ') : l.status ? `HTTP ${l.status}` : '';
      lines.push(`- **${t(`level.${l.level}`)}** · ${reasonText(l.reasons)} · ${status} · ${l.url}`);
      lines.push(`  - ${t('sc.onPages', { n: l.pageCount, list: l.pages.slice(0, 5).map((u) => s.pages[u]?.url).join(', ') + (l.pageCount > 5 ? ', …' : '') })}`);
    }
  }
  const withAnchors = s.pages.filter((p) => p.links?.anchors);
  if (withAnchors.length) {
    lines.push('', `### ${t('sc.md.anchors')}`, '');
    for (const p of withAnchors) lines.push(`- ${p.url}: ${p.links.anchors}`);
  }
  return lines.join('\n');
}
