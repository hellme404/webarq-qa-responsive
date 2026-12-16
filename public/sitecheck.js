/* Site Audit module: security headers, broken links, SEO & content and accessibility of one page, a
 * list of pages, the pages of a sitemap, or a whole site (crawl), checked on the server
 * (server/sitecheck.js) without opening live devices. The run goes on when the tester switches
 * module or closes the tab; the last one is picked up again from sessionStorage. */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, openModal, serverFetch, historyList, hostOf } from './dom.js';
import { loadAuth, startExtras, originOf } from './logins.js';
import { securityChecks, securityHead, secValue, netError, linkRow, anchorRows } from './checks.js';
import { checkView, checkValue, violationView, IMPACT_ORDER } from './audit.js';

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
    'mod.sitecheck': 'Site Audit',
    'sc.title': 'Site Audit',
    'sc.lead': 'Security headers, broken links, SEO & content and accessibility of a page, a list of pages, a sitemap or a whole site, checked from the server. No live device needed; your saved logins are used.',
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
    'sc.checkSecurity': 'Security headers',
    'sc.checkLinks': 'Broken links',
    'sc.checkSeo': 'SEO & content',
    'sc.checkA11y': 'Accessibility (axe)',
    'sc.start': 'Start check',
    'sc.starting': 'Starting…',
    'sc.loginsNote': 'Uses the passwords under Logins and a login shared from a device.',
    'sc.history': 'Earlier checks',
    'sc.noHistory': 'No earlier checks on the server.',
    'sc.histPages': ({ n }) => `${n} page${n === 1 ? '' : 's'}`,
    'sc.histBroken': ({ n }) => `${n} broken`,
    'sc.histSeo': ({ n }) => `SEO: ${n} page${n === 1 ? '' : 's'} with problems`,
    'sc.histA11y': ({ n }) => `accessibility: ${n} page${n === 1 ? '' : 's'} with serious issues`,
    'sc.running': 'Checking… {done} / {total} pages',
    'sc.runningLinks': 'Checking links… {done} / {total}',
    'sc.done': ({ n }) => `Done: ${n} page${n === 1 ? '' : 's'} checked`,
    'sc.cancelled': ({ n }) => `Cancelled: ${n} page${n === 1 ? '' : 's'} checked`,
    'sc.meta': '{start} · {mode} · {time}',
    'sc.metaCrawl': 'crawl, at most {n} pages',
    'sc.metaList': 'list of pages',
    'sc.skipped': ({ n }) => `The crawl found ${n} more page${n === 1 ? '' : 's'} past the limit; they were not checked. Run again with a higher limit to include them.`,
    'sc.cancel': 'Cancel',
    'sc.new': 'New check',
    'sc.gone': 'That check is no longer on the server.',
    'sc.stat.pages': 'pages checked',
    'sc.stat.broken': 'broken links',
    'sc.stat.check': 'links to check',
    'sc.stat.staging': 'links to staging / local',
    'sc.stat.anchors': '#anchors with no target',
    'sc.stat.secFail': 'pages with security problems',
    'sc.stat.secWarn': 'pages with headers to check',
    'sc.stat.seoFail': 'pages with SEO problems',
    'sc.stat.dups': 'titles / descriptions on more than one page',
    'sc.stat.hidden': 'pages hidden from search engines',
    'sc.stat.a11ySevere': 'pages with serious accessibility issues',
    'sc.tab.links': 'Problem links',
    'sc.tab.security': 'Security headers',
    'sc.tab.seo': 'SEO & content',
    'sc.tab.a11y': 'Accessibility',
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
    'sc.exportCsv': 'Export CSV',
    'sc.exportTitle': ({ name }) => `Download ${name}: what this tab shows, for every page`,
    'sc.secSame': 'Headers are usually the same on every page: one fix in the server or CMS settings fixes them all.',
    'sc.seoNote': 'noindex and a robots.txt block are right on a staging site; make sure they are gone on the live site.',
    'sc.robots': 'robots.txt · {origin}',
    'sc.robotsOk': ({ rules, maps }) => `${rules} rule${rules === 1 ? '' : 's'} for search engines · ${maps} sitemap${maps === 1 ? '' : 's'} listed`,
    'sc.robotsAll': 'Blocks the whole site for search engines (Disallow: /). Right for staging, wrong on the live site.',
    'sc.robotsMissing': 'No robots.txt (HTTP {status}): search engines may crawl every page.',
    'sc.robotsServer': 'robots.txt answers HTTP {status}: Google then crawls nothing of the site.',
    'sc.robotsHttp': 'robots.txt answers HTTP {status}.',
    'sc.robotsError': 'Could not read robots.txt: {error}',
    'sc.robotsNoMaps': 'No sitemap listed in robots.txt.',
    'sc.robotsText': 'Show robots.txt',
    'sc.dupTitle': 'Same title on more than one page',
    'sc.dupDesc': 'Same meta description on more than one page',
    'sc.dupNone': 'Every page has its own title and meta description.',
    'sc.dupNote': 'Pages whose canonical points to another page are left out: they say they are a copy.',
    'sc.dupPages': ({ n }) => `${n} pages`,
    'sc.dupMore': 'Only the first {n} are listed here; seo.csv has every page.',
    'sc.seoChecks': 'Checks per page',
    'sc.seoNone': 'No SEO results yet.',
    'sc.a11yNone': 'No accessibility results yet.',
    'sc.a11yClean': 'No automated accessibility violations on any page.',
    'sc.a11yOn': ({ n, total, elements }) => `${n} of ${total} pages · ${elements} element${elements === 1 ? '' : 's'}`,
    'sc.a11yExample': 'Example from {url}',
    'chk.robotsTxt': 'Not blocked by robots.txt',
    'chk.canonicalOther': 'Canonical points to another page',
    'chk.stagingMeta': 'No staging address in canonical, hreflang or Open Graph',
    'sc.col.page': 'Page',
    'sc.col.http': 'HTTP',
    'sc.col.security': 'Security',
    'sc.col.links': 'Links',
    'sc.col.seo': 'SEO',
    'sc.col.a11y': 'Accessibility',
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
    'sc.secShort': ({ f, w }) => `${f} problem${f === 1 ? '' : 's'} · ${w} to check`,
    'sc.linksShort': '{f} broken · {w} to check',
    'sc.linksOk': 'OK',
    'sc.a11yShort': ({ n }) => `${n} rule${n === 1 ? '' : 's'}`,
    'sc.noindex': 'hidden',
    'sc.noindexTitle': 'noindex or blocked by robots.txt',
    'sc.wait': 'checking…',
    'sc.detail': 'Page details',
    'sc.foundOn': 'Found on {url}',
    'sc.finalUrl': 'Ends at {url}',
    'sc.titleLine': 'Title: {title}',
    'sc.loading': 'Loading…',
    'sc.pagesWith': 'Pages: {check}',
    'sc.firstPages': 'Only the first {n} are listed here; {file} has every page.',
    'sc.auditFailed': 'Could not audit the page: {error}',
    'err.sitecheck_busy': '{max} checks are already running. Wait for one to finish.',
    'err.sitecheck_no_urls': 'Enter at least one valid URL.',
    'err.sitecheck_too_many_urls': 'At most {max} pages per check.',
    'err.sitecheck_no_checks': 'Pick at least one check.',
    'err.sitecheck_gone': 'This check is no longer on the server: it was deleted or is past its keeping time.',
    'audit.toModule': 'Check the whole site',
    'audit.toModuleTitle': 'Open Site Audit and crawl this site',
  },
  id: {
    'mod.sitecheck': 'Audit Situs',
    'sc.title': 'Audit Situs',
    'sc.lead': 'Security header, broken link, SEO & konten, dan aksesibilitas dari satu halaman, daftar halaman, sitemap, atau seluruh situs, dicek dari server. Tidak perlu membuka perangkat live; login yang tersimpan ikut dipakai.',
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
    'sc.checkSecurity': 'Security header',
    'sc.checkLinks': 'Broken link',
    'sc.checkSeo': 'SEO & konten',
    'sc.checkA11y': 'Aksesibilitas (axe)',
    'sc.start': 'Mulai cek',
    'sc.starting': 'Memulai…',
    'sc.loginsNote': 'Memakai password di menu Login dan login yang dibagikan dari perangkat.',
    'sc.history': 'Pengecekan sebelumnya',
    'sc.noHistory': 'Belum ada pengecekan sebelumnya di server.',
    'sc.histPages': ({ n }) => `${n} halaman`,
    'sc.histBroken': ({ n }) => `${n} rusak`,
    'sc.histSeo': 'SEO: {n} halaman bermasalah',
    'sc.histA11y': 'aksesibilitas: {n} halaman bermasalah serius',
    'sc.running': 'Mengecek… {done} / {total} halaman',
    'sc.runningLinks': 'Mengecek link… {done} / {total}',
    'sc.done': 'Selesai: {n} halaman dicek',
    'sc.cancelled': 'Dibatalkan: {n} halaman dicek',
    'sc.meta': '{start} · {mode} · {time}',
    'sc.metaCrawl': 'crawl, maksimal {n} halaman',
    'sc.metaList': 'daftar halaman',
    'sc.skipped': ({ n }) => `Crawl menemukan ${n} halaman lagi di luar batas; halaman itu tidak dicek. Jalankan lagi dengan batas lebih besar untuk menyertakannya.`,
    'sc.cancel': 'Batalkan',
    'sc.new': 'Pengecekan baru',
    'sc.gone': 'Pengecekan itu sudah tidak ada di server.',
    'sc.stat.pages': 'halaman dicek',
    'sc.stat.broken': 'link rusak',
    'sc.stat.check': 'link perlu dicek',
    'sc.stat.staging': 'link ke staging / lokal',
    'sc.stat.anchors': '#anchor tanpa target',
    'sc.stat.secFail': 'halaman dengan masalah security',
    'sc.stat.secWarn': 'halaman dengan header perlu dicek',
    'sc.stat.seoFail': 'halaman dengan masalah SEO',
    'sc.stat.dups': 'judul / description dipakai lebih dari satu halaman',
    'sc.stat.hidden': 'halaman tersembunyi dari mesin pencari',
    'sc.stat.a11ySevere': 'halaman dengan masalah aksesibilitas serius',
    'sc.tab.links': 'Link bermasalah',
    'sc.tab.security': 'Security header',
    'sc.tab.seo': 'SEO & konten',
    'sc.tab.a11y': 'Aksesibilitas',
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
    'sc.exportCsv': 'Ekspor CSV',
    'sc.exportTitle': ({ name }) => `Unduh ${name}: isi tab ini untuk semua halaman`,
    'sc.secSame': 'Header biasanya sama di semua halaman: satu perbaikan di setelan server atau CMS memperbaiki semuanya.',
    'sc.seoNote': 'noindex dan blokir robots.txt memang benar di situs staging; pastikan sudah hilang di situs live.',
    'sc.robots': 'robots.txt · {origin}',
    'sc.robotsOk': '{rules} aturan untuk mesin pencari · {maps} sitemap tercantum',
    'sc.robotsAll': 'Memblokir seluruh situs dari mesin pencari (Disallow: /). Benar untuk staging, salah di situs live.',
    'sc.robotsMissing': 'Tidak ada robots.txt (HTTP {status}): mesin pencari boleh meng-crawl semua halaman.',
    'sc.robotsServer': 'robots.txt menjawab HTTP {status}: Google lalu tidak meng-crawl apa pun dari situs ini.',
    'sc.robotsHttp': 'robots.txt menjawab HTTP {status}.',
    'sc.robotsError': 'robots.txt tidak bisa dibaca: {error}',
    'sc.robotsNoMaps': 'Tidak ada sitemap yang dicantumkan di robots.txt.',
    'sc.robotsText': 'Tampilkan robots.txt',
    'sc.dupTitle': 'Judul yang sama di lebih dari satu halaman',
    'sc.dupDesc': 'Meta description yang sama di lebih dari satu halaman',
    'sc.dupNone': 'Setiap halaman punya judul dan meta description sendiri.',
    'sc.dupNote': 'Halaman yang canonical-nya menunjuk ke halaman lain tidak dihitung: halaman itu menyatakan dirinya salinan.',
    'sc.dupPages': '{n} halaman',
    'sc.dupMore': 'Hanya {n} pertama yang ditampilkan di sini; seo.csv berisi semua halaman.',
    'sc.seoChecks': 'Pengecekan per halaman',
    'sc.seoNone': 'Belum ada hasil SEO.',
    'sc.a11yNone': 'Belum ada hasil aksesibilitas.',
    'sc.a11yClean': 'Tidak ada pelanggaran aksesibilitas otomatis di halaman mana pun.',
    'sc.a11yOn': '{n} dari {total} halaman · {elements} elemen',
    'sc.a11yExample': 'Contoh dari {url}',
    'chk.robotsTxt': 'Tidak diblokir robots.txt',
    'chk.canonicalOther': 'Canonical menunjuk ke halaman lain',
    'chk.stagingMeta': 'Tidak ada alamat staging di canonical, hreflang, atau Open Graph',
    'sc.col.page': 'Halaman',
    'sc.col.http': 'HTTP',
    'sc.col.security': 'Security',
    'sc.col.links': 'Link',
    'sc.col.seo': 'SEO',
    'sc.col.a11y': 'Aksesibilitas',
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
    'sc.a11yShort': '{n} aturan',
    'sc.noindex': 'tersembunyi',
    'sc.noindexTitle': 'noindex atau diblokir robots.txt',
    'sc.wait': 'mengecek…',
    'sc.detail': 'Detail halaman',
    'sc.foundOn': 'Ditemukan di {url}',
    'sc.finalUrl': 'Berakhir di {url}',
    'sc.titleLine': 'Judul: {title}',
    'sc.loading': 'Memuat…',
    'sc.pagesWith': 'Halaman: {check}',
    'sc.firstPages': 'Hanya {n} pertama yang ditampilkan di sini; {file} berisi semua halaman.',
    'sc.auditFailed': 'Halaman tidak bisa diaudit: {error}',
    'err.sitecheck_busy': 'Sudah ada {max} pengecekan berjalan. Tunggu salah satu selesai.',
    'err.sitecheck_no_urls': 'Masukkan minimal satu URL yang valid.',
    'err.sitecheck_too_many_urls': 'Maksimal {max} halaman per pengecekan.',
    'err.sitecheck_no_checks': 'Pilih minimal satu pengecekan.',
    'err.sitecheck_gone': 'Pengecekan ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'audit.toModule': 'Cek seluruh situs',
    'audit.toModuleTitle': 'Buka Audit Situs dan crawl situs ini',
  },
});

let ctx = { root: null, devices: () => [], visible: () => false, badge: () => {}, show: () => {} };
let current = null; // latest summary from the server
let history = [];
let historyInfo = null; // how long the server keeps results
let pollTimer = null;
let view = null; // the results skeleton, built once per check
const ui = { tab: 'links', filter: '', page: '', level: '', limit: LIST_LIMIT };
const form = loadForm();

function loadForm() {
  const base = { mode: 'single', url: '', urls: '', sitemap: '', maxPages: 100, security: true, links: true, seo: true, a11y: true };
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
      historyInfo = res.history || null;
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

  /* Checks. Pages are opened as a desktop: security headers are the same for every visitor. */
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
    check('sc.checkSecurity', 'security'),
    check('sc.checkLinks', 'links'),
    check('sc.checkSeo', 'seo'),
    check('sc.checkA11y', 'a11y'),
  ]);

  start.addEventListener('click', async () => {
    start.disabled = true;
    start.textContent = t('sc.starting');
    try {
      const extras = startExtras();
      const body = {
        mode: form.mode === 'crawl' ? 'crawl' : 'list',
        checks: { security: form.security, links: form.links, seo: form.seo, a11y: form.a11y },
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
    let ok = form.security || form.links || form.seo || form.a11y;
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
  historyList(box, {
    items: history,
    activeId: current?.id,
    info: historyInfo,
    empty: t('sc.noHistory'),
    render: (h) => [
      el('strong', { textContent: h.start }),
      el('small', { textContent: timeLabel(h.createdAt) }),
      el('small', {
        textContent: [t(h.mode === 'crawl' ? 'sc.mode.crawl' : 'sc.metaList'), t('sc.histPages', { n: h.pages }), h.broken ? t('sc.histBroken', { n: h.broken }) : '', h.seoFail ? t('sc.histSeo', { n: h.seoFail }) : '', h.a11ySevere ? t('sc.histA11y', { n: h.a11ySevere }) : '']
          .filter(Boolean)
          .join(' · '),
      }),
      el('small', { textContent: h.status === 'running' ? '…' : h.status === 'cancelled' ? t('sc.page.cancelled') : '' }),
    ],
    onOpen: (h) => {
      ui.tab = 'links';
      ui.filter = ui.page = ui.level = '';
      ui.limit = LIST_LIMIT;
      view = null;
      load(h.id);
    },
    describe: (h) => `${hostOf(h.start, h.start)} · ${timeLabel(h.createdAt)}`,
    onDelete: async (h) => {
      await api(`/sitecheck/${h.id}?purge=1`, { method: 'DELETE' });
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
  const skip = el('p', { className: 'sc-skip' });
  const cards = el('div', { className: 'sc-cards' });
  const tabs = el('div', { className: 'sc-tabs', role: 'tablist' });
  const tools = el('div', { className: 'sc-filter' });
  const body = el('div');
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), bar, status, meta, cancel, again, skip, cards, tabs, tools, body, history: historyBox, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-progress' }, [
        el('div', { className: 'sc-progress-top' }, [status, meta, el('div', { className: 'sc-actions' }, [cancel, again])]),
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
    time: timeLabel(s.createdAt),
  });
  v.cancel.hidden = s.status !== 'running';
  v.again.hidden = s.status === 'running';
  v.skip.textContent = s.skipped ? t('sc.skipped', { n: s.skipped }) : '';
  v.skip.hidden = !s.skipped;
  fillCards(v.cards, s);
  fillTabs(v.tabs, s);
  const sig = JSON.stringify([ui, s.status, s.pagesDone, s.links.done, s.links.counts, s.security.pages, s.seo?.pages, s.a11y?.pages, s.seo?.robots?.length, s.pages.length]);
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
  if (s.checks.seo && s.seo) {
    const p = s.seo.pages;
    const dups = s.seo.duplicates.title.total + s.seo.duplicates.description.total;
    const any = p.fail + p.warn + p.pass > 0;
    items.push(
      stat(p.fail ? 'fail' : any ? 'pass' : '', p.fail, 'sc.stat.seoFail'),
      stat(dups ? 'warn' : any ? 'pass' : '', dups, 'sc.stat.dups'),
      stat(p.hidden ? 'warn' : any ? 'pass' : '', p.hidden, 'sc.stat.hidden'),
    );
  }
  if (s.checks.a11y && s.a11y) {
    const p = s.a11y.pages;
    items.push(stat(p.severe ? 'fail' : p.issues + p.clean ? 'pass' : '', p.severe, 'sc.stat.a11ySevere'));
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
    s.checks.seo && s.seo && ['seo', s.seo.checks.filter((c) => c.counts.fail || c.counts.warn).length + s.seo.duplicates.title.total + s.seo.duplicates.description.total],
    s.checks.a11y && s.a11y && ['a11y', s.a11y.rules.length],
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
  if (ui.tab === 'security' || ui.tab === 'seo' || ui.tab === 'a11y') {
    tools.dataset.tab = ui.tab;
    const note = ui.tab === 'security' ? t('sc.secSame') : ui.tab === 'seo' ? t('sc.seoNote') : t('audit.a11ySub', { v: s.a11y.axeVersion });
    tools.replaceChildren(el('p', { className: 'sc-note', textContent: note }), exportLink(s));
    return body.replaceChildren(ui.tab === 'security' ? securityTab(s) : ui.tab === 'seo' ? seoTab(s) : a11yTab(s));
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
    tools.replaceChildren(...parts, exportLink(s));
  }
  const pageSel = tools.querySelector('.sc-page-filter');
  if (pageSel && pageSel.options.length !== s.pages.length + 1) {
    pageSel.replaceChildren(el('option', { value: '', textContent: t('sc.allPages') }), ...s.pages.map((p) => el('option', { value: String(p.u), textContent: pathOf(p.url), selected: String(p.u) === ui.page })));
  }
  body.replaceChildren(ui.tab === 'links' ? linksTab(s) : pagesTab(s));
}

/** The CSV of the open tab (links.csv, security.csv, pages.csv): every row, not only what the filter shows. */
function exportLink(s) {
  const name = `${ui.tab}.csv`;
  return el('a', { className: 'btn small ghost sc-export', href: `/api/sitecheck/${s.id}/${name}`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name }), download: '' });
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

const SECURITY_VIEW = { label: (c) => t(`chk.sec.${c.id}`), value: (c) => secValue(c), example: (c, x) => (c.id === 'csp' ? t(`sec.note.${x}`) : x), file: 'security.csv' };
const SEO_VIEW = { label: (c) => t(`chk.${c.id}`), value: (c) => checkValue(c), example: (c, x) => x, file: 'seo.csv' };

function securityTab(s) {
  if (!s.security.checks.length) return el('p', { className: 'sc-empty', textContent: s.status === 'running' ? t('sc.wait') : t('sc.secNone') });
  return checkTable(s, s.security.checks, SECURITY_VIEW);
}

/** One row per check across the pages: worst level, an example, on how many pages, and which. */
function checkTable(s, rows, view) {
  const checks = [...rows].sort((a, b) => rank(a) - rank(b));
  const total = (c) => c.counts.fail + c.counts.warn + c.counts.info + c.counts.pass;
  return el(
    'div',
    { className: 'sc-sec-list' },
    checks.map((c) => {
      const level = c.counts.fail ? 'fail' : c.counts.warn ? 'warn' : c.counts.info ? 'info' : 'pass';
      const bad = c.counts.fail || c.counts.warn ? c.counts.fail + c.counts.warn : level === 'info' ? c.counts.info : c.counts.pass;
      const value = c.sample ? view.value(c.sample) : '';
      const examples = c.sample?.examples || [];
      const pages = c.counts.fail || c.counts.warn ? [...(c.pages.fail || []), ...(c.pages.warn || [])] : c.pages.info || [];
      return el('div', { className: `sc-sec-row ${level}` }, [
        el('span', { className: `lvl ${level}`, textContent: t(`level.${level}`) }),
        el('div', {}, [
          el('div', { className: 'audit-check-label', textContent: view.label(c) }),
          value ? el('div', { className: 'audit-check-value', textContent: value }) : null,
          examples.length ? el('ul', { className: 'audit-check-value' }, examples.slice(0, 6).map((x) => el('li', { textContent: view.example(c, x) }))) : null,
        ]),
        el('div', { className: 'sc-sec-pages' }, [
          el('div', { textContent: t('sc.secOn', { n: bad, total: total(c) }) }),
          pages.length ? el('button', { type: 'button', className: 'btn small ghost', textContent: t('sc.secPages'), onclick: () => openCheckPages(s, c, pages, view) }) : null,
        ]),
      ]);
    }),
  );
}

/** A page of the run as a link that opens its details. */
function pageLink(s, u, onBefore) {
  return el('a', {
    className: 'link-url',
    href: '#',
    textContent: s.pages[u]?.url || '',
    onclick: (e) => {
      e.preventDefault();
      onBefore?.();
      openPage(s, u);
    },
  });
}

function robotsView(r) {
  const n = (r.sitemaps || []).length;
  let text;
  if (r.error) text = t('sc.robotsError', { error: r.error });
  else if (r.status === 404 || r.status === 410) text = t('sc.robotsMissing', { status: r.status });
  else if (r.status >= 500) text = t('sc.robotsServer', { status: r.status });
  else if (r.status >= 400) text = t('sc.robotsHttp', { status: r.status });
  else if (r.blocksAll) text = t('sc.robotsAll');
  else text = t('sc.robotsOk', { rules: (r.text || '').split(/\r?\n/).filter((l) => /^\s*(dis)?allow\s*:/i.test(l)).length, maps: n });
  const parts = [el('div', { className: 'audit-check-label', textContent: t('sc.robots', { origin: r.origin.replace(/^https?:\/\//, '') }) }), el('div', { className: 'audit-check-value', textContent: text })];
  if (r.status && r.status < 400) {
    if (n) parts.push(el('ul', { className: 'audit-check-value' }, r.sitemaps.map((m) => el('li', { textContent: `Sitemap: ${m}` }))));
    else parts.push(el('div', { className: 'audit-check-value', textContent: t('sc.robotsNoMaps') }));
  }
  if (r.text) parts.push(el('details', { className: 'sc-robots-text' }, [el('summary', { textContent: t('sc.robotsText') }), el('pre', { textContent: r.text + (r.truncated ? '\n…' : '') })]));
  return el('div', { className: `sc-sec-row ${r.level}` }, [el('span', { className: `lvl ${r.level}`, textContent: t(`level.${r.level}`) }), el('div', {}, parts), el('div')]);
}

function dupSection(s, key, title) {
  const d = s.seo.duplicates[key];
  if (!d.total) return [];
  const rows = d.groups.map((g) =>
    el('li', { className: 'link-row warn' }, [
      el('span', { className: 'lvl warn', textContent: t('level.warn') }),
      el('div', { className: 'link-main' }, [
        el('div', { className: 'link-what' }, [el('strong', { textContent: g.value }), el('small', { textContent: t('sc.dupPages', { n: g.pageCount }) })]),
        ...g.pages.map((u) => pageLink(s, u)),
        g.pageCount > g.pages.length ? el('small', { className: 'muted', textContent: t('audit.more', { n: g.pageCount - g.pages.length }) }) : null,
      ]),
    ]),
  );
  return [el('h5', { className: 'links-sub', textContent: title }), el('ul', { className: 'link-list sc-dups' }, rows), d.total > d.groups.length ? el('p', { className: 'modal-note', textContent: t('sc.dupMore', { n: d.groups.length }) }) : null];
}

function seoTab(s) {
  const out = [];
  if (s.seo.robots.length) out.push(el('div', { className: 'sc-sec-list' }, s.seo.robots.map(robotsView)));
  const dups = [...dupSection(s, 'title', t('sc.dupTitle')), ...dupSection(s, 'description', t('sc.dupDesc'))];
  if (dups.length) out.push(...dups, el('p', { className: 'modal-note', textContent: t('sc.dupNote') }));
  else if (s.seo.checks.length && s.status !== 'running') out.push(el('p', { className: 'audit-ok', textContent: t('sc.dupNone') }));
  if (s.seo.checks.length) out.push(el('h5', { className: 'links-sub', textContent: t('sc.seoChecks') }), checkTable(s, s.seo.checks, SEO_VIEW));
  else out.push(el('p', { className: 'sc-empty', textContent: s.status === 'running' ? t('sc.wait') : t('sc.seoNone') }));
  return el('div', {}, out.filter(Boolean));
}

function a11yTab(s) {
  const { rules, pages } = s.a11y;
  const total = pages.issues + pages.clean;
  if (!rules.length) return el('p', { className: total && s.status !== 'running' ? 'audit-ok' : 'sc-empty', textContent: !total ? (s.status === 'running' ? t('sc.wait') : t('sc.a11yNone')) : s.status === 'running' ? t('sc.wait') : t('sc.a11yClean') });
  return el(
    'div',
    {},
    rules.map((r) => {
      const sample = r.sample;
      return el('details', { className: 'audit-v' }, [
        el('summary', {}, [
          el('span', { className: `impact ${r.impact}`, textContent: t(`impact.${r.impact}`) }),
          el('span', { className: 'audit-v-title', textContent: r.help }),
          el('small', { textContent: t('sc.a11yOn', { n: r.pageCount, total, elements: r.elements }) }),
        ]),
        el('p', {}, [`${r.description} `, el('a', { href: r.helpUrl, target: '_blank', rel: 'noopener', textContent: t('audit.learn') }), ` · ${r.id}${r.tags.length ? ` · ${r.tags.join(', ')}` : ''}`]),
        sample ? el('small', { className: 'muted', textContent: t('sc.a11yExample', { url: pathOf(s.pages[sample.u]?.url || '') }) }) : null,
        sample
          ? el(
              'ol',
              { className: 'audit-nodes' },
              sample.nodes.map((n) => el('li', {}, [el('div', { className: 'audit-node-head' }, [el('code', { textContent: n.target })]), el('pre', { textContent: n.html }), n.summary ? el('small', { textContent: n.summary }) : null])),
            )
          : null,
        el('button', {
          type: 'button',
          className: 'btn small ghost',
          textContent: t('sc.secPages'),
          onclick: () => openPageList(s, { title: t('sc.pagesWith', { check: r.help }), items: r.pages.map((u) => ({ u, level: r.impact === 'critical' || r.impact === 'serious' ? 'fail' : 'warn' })), more: r.pageCount > r.pages.length ? 'a11y.csv' : null }),
        }),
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

function seoChip(p) {
  const seo = p.seo;
  if (!seo) return null;
  if (seo.state !== 'done') return el('span', { className: `bchk-chip ${seo.state === 'error' ? 'fail' : 'muted'}`, textContent: seo.state === 'error' ? t('sc.page.error', { error: seo.error }) : '—' });
  const chip = el('span', { className: `bchk-chip ${seo.level}`, textContent: seo.fail || seo.warn ? t('sc.secShort', { f: seo.fail, w: seo.warn }) : t('sc.secOk') });
  return seo.hidden ? [chip, ' ', el('span', { className: 'bchk-chip warn', textContent: t('sc.noindex'), title: t('sc.noindexTitle') })] : chip;
}

function a11yChip(p) {
  const a = p.a11y;
  if (!a) return null;
  if (a.state !== 'done') return el('span', { className: `bchk-chip ${a.state === 'error' ? 'fail' : 'muted'}`, textContent: a.state === 'error' ? t('sc.page.error', { error: a.error }) : '—' });
  if (!a.rules) return el('span', { className: 'bchk-chip pass', textContent: t('sc.secOk') });
  return el('span', { className: `bchk-chip ${a.worst === 'critical' || a.worst === 'serious' ? 'fail' : 'warn'}`, textContent: t('sc.a11yShort', { n: a.rules }), title: t(`impact.${a.worst}`) });
}

function pagesTab(s) {
  const rows = s.pages.filter((p) => matches(`${p.url} ${p.title || ''}`));
  if (!rows.length) return el('p', { className: 'sc-empty', textContent: t('sc.noMatch') });
  const head = el('tr', {}, [
    el('th', { textContent: t('sc.col.page') }),
    el('th', { className: 'num', textContent: t('sc.col.http') }),
    s.checks.security ? el('th', { textContent: t('sc.col.security') }) : null,
    s.checks.links ? el('th', { textContent: t('sc.col.links') }) : null,
    s.checks.seo ? el('th', { textContent: t('sc.col.seo') }) : null,
    s.checks.a11y ? el('th', { textContent: t('sc.col.a11y') }) : null,
    s.mode === 'crawl' ? el('th', { className: 'num', textContent: t('sc.col.depth'), title: t('sc.depthTitle') }) : null,
  ].filter(Boolean));
  const body = rows.slice(0, ui.limit).map((p) => {
    const note = pageNote(p, s);
    const tr = el('tr', {}, [
      el('td', { className: 'sc-url' }, [el('span', { textContent: p.url }), p.title ? el('small', { textContent: p.title }) : null, note ? el('small', { textContent: note }) : null]),
      el('td', { className: `num sc-http${p.http >= 400 ? ' bad' : ''}`, textContent: p.http ?? '' }),
      s.checks.security ? el('td', {}, [secChip(p)].filter(Boolean)) : null,
      s.checks.links ? el('td', {}, [linksChip(p)].filter(Boolean)) : null,
      s.checks.seo ? el('td', {}, [seoChip(p)].flat().filter(Boolean)) : null,
      s.checks.a11y ? el('td', {}, [a11yChip(p)].filter(Boolean)) : null,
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
  if (d.seo) {
    out.push(el('h4', { textContent: t('sc.tab.seo') }));
    if (d.seo.state !== 'done') out.push(el('p', { className: 'audit-error', textContent: t('sc.auditFailed', { error: d.seo.error || d.seo.state }) }));
    else out.push(el('div', { className: 'audit-checks' }, [...d.seo.checks].sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level]).map(checkView)));
  }
  if (d.a11y) {
    out.push(el('h4', { textContent: t('sc.tab.a11y') }));
    if (d.a11y.state !== 'done') out.push(el('p', { className: 'audit-error', textContent: t('sc.auditFailed', { error: d.a11y.error || d.a11y.state }) }));
    else {
      const vs = [...d.a11y.violations].sort((x, y) => IMPACT_ORDER[x.impact] - IMPACT_ORDER[y.impact] || y.count - x.count);
      out.push(...(vs.length ? vs.map((v) => violationView(null, v)) : [el('p', { className: 'audit-ok', textContent: t('audit.noViolations') })]));
      if (d.a11y.incomplete) out.push(el('p', { className: 'modal-note', textContent: t('audit.incomplete', { n: d.a11y.incomplete }) }));
    }
  }
  m.body.replaceChildren(...out.filter(Boolean));
}

/** The pages where one check is a problem (or info); each opens its details. */
function openCheckPages(s, c, us, view) {
  const level = (u) => (c.pages.fail?.includes(u) ? 'fail' : c.pages.warn?.includes(u) ? 'warn' : 'info');
  const shown = c.counts.fail || c.counts.warn ? c.counts.fail + c.counts.warn : c.counts.info;
  openPageList(s, { title: t('sc.pagesWith', { check: view.label(c) }), items: us.map((u) => ({ u, level: level(u) })), more: shown > us.length ? view.file : null });
}

/** A list of pages of the run with a level each; each opens its details. */
function openPageList(s, { title, items, more: file }) {
  const m = openModal({ title, className: 'audit-modal bchk-modal' });
  m.body.replaceChildren(
    el(
      'ul',
      { className: 'link-list' },
      items.map(({ u, level }) =>
        el('li', { className: `link-row ${level}` }, [el('span', { className: `lvl ${level}`, textContent: t(`level.${level}`) }), el('div', { className: 'link-main' }, [pageLink(s, u, () => m.close())])]),
      ),
    ),
    ...(file ? [el('p', { className: 'modal-note', textContent: t('sc.firstPages', { n: items.length, file }) })] : []),
  );
}
