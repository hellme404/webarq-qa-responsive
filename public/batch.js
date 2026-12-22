/* Batch screenshots: URLs (typed or read from sitemap.xml) × devices, captured on the server in
 * the background. Results show as a matrix (one row per URL, one column per device) and download
 * as one ZIP with an index.html gallery and a summary.csv. */

import { t, addStrings } from './i18n.js';
import { $, el, toast, openModal, serverFetch, historyList, hostOf } from './dom.js';
import { loadAuth, startExtras, originOf } from './logins.js';
import { loadDefaults, conditionsLabel } from './conditions.js';

export const BATCH_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';

const MAX_URLS = 200;
const MAX_ITEMS = 600;
const SESSION_KEY = 'wqa:batch';
const COMMON = ['desktop-1440', 'ipad-pro-11', 'iphone-16', 'galaxy-a55'];
const ENGINES = ['chromium', 'webkit', 'firefox'];
const ENGINE_LABEL = { chromium: 'Chromium', webkit: 'WebKit', firefox: 'Firefox' };
const WAITS = [0, 1000, 2000, 5000];

addStrings({
  en: {
    'batch.button': 'Batch',
    'batch.buttonTitle': 'Screenshots of many pages on many devices at once',
    'batch.title': 'Batch screenshots',
    'batch.pages': 'Pages',
    'batch.sitemapPh': 'Site or sitemap.xml address',
    'batch.loadSitemap': 'Read sitemap',
    'batch.loading': 'Reading…',
    'batch.urlsPh': 'One URL per line\nhttps://example.com/\nhttps://example.com/about\n# lines starting with # are skipped',
    'batch.urlCount': ({ n }) => `${n} URL${n === 1 ? '' : 's'}`,
    'batch.tooManyUrls': 'At most {max} URLs per batch.',
    'batch.sitemapLoaded': ({ n, s }) => `${n} URL${n === 1 ? '' : 's'} read from ${s} sitemap${s === 1 ? '' : 's'}.`,
    'batch.sitemapEmpty': 'The sitemap has no URLs.',
    'batch.sitemapCut': 'Only the first {max} URLs were kept; remove the ones you do not need.',
    'batch.devices': 'Devices',
    'batch.useOpen': 'Open devices',
    'batch.useCommon': 'Common set',
    'batch.clear': 'Clear',
    'batch.landscape': 'Landscape',
    'batch.options': 'Options',
    'batch.fullPage': 'Full page',
    'batch.autoScroll': 'Scroll first (loads lazy images and animations)',
    'batch.wait': 'Extra wait',
    'batch.conditions': 'Visitor: {label}',
    'batch.conditionsTitle': 'Default visitor conditions. Change them on a device (sliders icon), then “Apply to all devices”. Network and CPU throttling are not used for batches.',
    'batch.waitNone': 'none',
    'batch.total': ({ u, d, n }) => `${u} URL${u === 1 ? '' : 's'} × ${d} device${d === 1 ? '' : 's'} = ${n} screenshot${n === 1 ? '' : 's'}`,
    'batch.tooMany': 'Too many screenshots (max {max}). Pick fewer pages or devices.',
    'batch.start': 'Start',
    'batch.starting': 'Starting…',
    'batch.running': 'Capturing… {done} / {total}',
    'batch.done': 'Done: {ok} of {total} captured',
    'batch.cancelled': 'Cancelled: {ok} of {total} captured',
    'batch.failedN': '{n} failed',
    'batch.cancel': 'Cancel',
    'batch.zip': 'Download ZIP',
    'batch.zipPartial': 'Download ZIP (so far)',
    'batch.new': 'New batch',
    'batch.keep': 'Results are saved on the server and stay under Earlier batches. The batch keeps running if you close this window.',
    'batch.history': 'Earlier batches',
    'batch.noHistory': 'No earlier batches on the server.',
    'batch.histItem': ({ urls, devices, ok }) => `${urls} URL × ${devices} device${devices === 1 ? '' : 's'} · ${ok} screenshot${ok === 1 ? '' : 's'}`,
    'batch.histCompare': 'compared',
    'batch.histCancelled': 'cancelled',
    'batch.gone': 'That batch is no longer on the server.',
    'batch.url': 'URL',
    'batch.open': 'Open full size',
    'batch.http': 'HTTP {n}',
    'batch.errors': ({ n }) => `${n} console error${n === 1 ? '' : 's'}`,
    'batch.failedReq': ({ n }) => `${n} failed request${n === 1 ? '' : 's'}`,
    'batch.timeout': 'did not finish loading',
    'batch.pending': 'waiting',
    'batch.progressTitle': 'Batch screenshots: {done} / {total}',
    'batch.finishedToast': 'Batch screenshots finished: {ok} of {total}.',
    'err.batch_busy': '{max} batches are already running. Wait for one to finish.',
    'err.batch_no_urls': 'Enter at least one valid URL.',
    'err.batch_too_many_urls': 'At most {max} URLs per batch.',
    'err.batch_no_devices': 'Pick at least one device.',
    'err.batch_too_many_items': '{n} screenshots is too many (max {max}).',
    'err.batch_gone': 'This batch is no longer on the server: it was deleted or is past its keeping time.',
    'err.sitemap_not_found': 'No sitemap found. {detail}',
    'err.sitemap_auth': '{origin} asks for a password. Save it under Logins first, then try again.',
    'cmp.label': 'Compare',
    'cmp.off': 'Off',
    'cmp.origin': 'With another site (A vs B)',
    'cmp.batch': 'With an earlier batch (before / after)',
    'cmp.originPh': 'Site B, e.g. https://www.example.com',
    'cmp.originTitle': 'The same paths are captured on this site too and compared pixel by pixel (e.g. staging vs production).',
    'cmp.noBatches': 'no earlier batch on the server yet',
    'cmp.batchOption': '{host} · {time} · {urls} URL × {devices}',
    'cmp.batchTitle': 'Same URL and same device as in that batch are compared. Run the “before” batch first; it stays saved on the server.',
    'cmp.totalNote': '(A and B)',
    'cmp.with': 'Compared with {target}',
    'cmp.withBatch': 'the batch of {time}',
    'cmp.waiting': 'comparing…',
    'cmp.missing': 'not in the earlier batch',
    'cmp.none': 'no comparison',
    'cmp.failed': 'comparison failed',
    'cmp.same': 'no change',
    'cmp.diff': 'Δ {pct}%',
    'cmp.diffTitle': '{pct}% of the pixels differ{size}. Click to compare.',
    'cmp.sizeNote': ' · size {a} vs {b}',
    'cmp.viewer': 'Compare · {device}',
    'cmp.sideBySide': 'Side by side',
    'cmp.slider': 'Slider',
    'cmp.diffView': 'Differences',
    'cmp.changes': 'Changes at',
    'cmp.noChanges': 'No visible changes.',
    'cmp.truncated': 'Only the top part of this very long page was compared.',
    'cmp.legend': 'Red = different pixels; pink = area that exists on one side only (different page height).',
    'cmp.download': 'Download',
    'cmp.before': 'Before',
    'cmp.after': 'After',
    'err.compare_bad_origin': 'Enter the address of the site to compare with (B).',
    'err.compare_same_origin': 'Site B ({origin}) is the same as the pages being captured.',
    'err.compare_no_baseline': 'The earlier batch is no longer on the server.',
  },
  id: {
    'batch.button': 'Batch',
    'batch.buttonTitle': 'Screenshot banyak halaman di banyak perangkat sekaligus',
    'batch.title': 'Screenshot batch',
    'batch.pages': 'Halaman',
    'batch.sitemapPh': 'Alamat situs atau sitemap.xml',
    'batch.loadSitemap': 'Baca sitemap',
    'batch.loading': 'Membaca…',
    'batch.urlsPh': 'Satu URL per baris\nhttps://contoh.com/\nhttps://contoh.com/tentang\n# baris yang diawali # dilewati',
    'batch.urlCount': ({ n }) => `${n} URL`,
    'batch.tooManyUrls': 'Maksimal {max} URL per batch.',
    'batch.sitemapLoaded': ({ n, s }) => `${n} URL dibaca dari ${s} sitemap.`,
    'batch.sitemapEmpty': 'Sitemap tidak berisi URL.',
    'batch.sitemapCut': 'Hanya {max} URL pertama yang diambil; hapus yang tidak perlu.',
    'batch.devices': 'Perangkat',
    'batch.useOpen': 'Perangkat yang terbuka',
    'batch.useCommon': 'Set umum',
    'batch.clear': 'Kosongkan',
    'batch.landscape': 'Landscape',
    'batch.options': 'Opsi',
    'batch.fullPage': 'Satu halaman penuh',
    'batch.autoScroll': 'Scroll dulu (memuat gambar lazy dan animasi)',
    'batch.wait': 'Tunggu tambahan',
    'batch.conditions': 'Pengunjung: {label}',
    'batch.conditionsTitle': 'Kondisi pengunjung default. Ubah di salah satu perangkat (ikon slider), lalu “Terapkan ke semua perangkat”. Pembatasan jaringan dan CPU tidak dipakai untuk batch.',
    'batch.waitNone': 'tidak',
    'batch.total': ({ u, d, n }) => `${u} URL × ${d} perangkat = ${n} screenshot`,
    'batch.tooMany': 'Terlalu banyak screenshot (maks {max}). Kurangi halaman atau perangkat.',
    'batch.start': 'Mulai',
    'batch.starting': 'Memulai…',
    'batch.running': 'Mengambil… {done} / {total}',
    'batch.done': 'Selesai: {ok} dari {total} berhasil',
    'batch.cancelled': 'Dibatalkan: {ok} dari {total} berhasil',
    'batch.failedN': '{n} gagal',
    'batch.cancel': 'Batalkan',
    'batch.zip': 'Unduh ZIP',
    'batch.zipPartial': 'Unduh ZIP (sejauh ini)',
    'batch.new': 'Batch baru',
    'batch.keep': 'Hasil disimpan di server dan tetap ada di Batch sebelumnya. Batch tetap berjalan walau jendela ini ditutup.',
    'batch.history': 'Batch sebelumnya',
    'batch.noHistory': 'Belum ada batch sebelumnya di server.',
    'batch.histItem': ({ urls, devices, ok }) => `${urls} URL × ${devices} perangkat · ${ok} screenshot`,
    'batch.histCompare': 'dibandingkan',
    'batch.histCancelled': 'dibatalkan',
    'batch.gone': 'Batch itu sudah tidak ada di server.',
    'batch.url': 'URL',
    'batch.open': 'Buka ukuran penuh',
    'batch.http': 'HTTP {n}',
    'batch.errors': ({ n }) => `${n} error console`,
    'batch.failedReq': ({ n }) => `${n} request gagal`,
    'batch.timeout': 'tidak selesai dimuat',
    'batch.pending': 'menunggu',
    'batch.progressTitle': 'Screenshot batch: {done} / {total}',
    'batch.finishedToast': 'Screenshot batch selesai: {ok} dari {total}.',
    'err.batch_busy': 'Sudah ada {max} batch berjalan. Tunggu salah satu selesai.',
    'err.batch_no_urls': 'Masukkan minimal satu URL yang valid.',
    'err.batch_too_many_urls': 'Maksimal {max} URL per batch.',
    'err.batch_no_devices': 'Pilih minimal satu perangkat.',
    'err.batch_too_many_items': '{n} screenshot terlalu banyak (maks {max}).',
    'err.batch_gone': 'Batch ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'err.sitemap_not_found': 'Sitemap tidak ditemukan. {detail}',
    'err.sitemap_auth': '{origin} meminta password. Simpan dulu di menu Login, lalu coba lagi.',
    'cmp.label': 'Bandingkan',
    'cmp.off': 'Tidak',
    'cmp.origin': 'Dengan situs lain (A vs B)',
    'cmp.batch': 'Dengan batch sebelumnya (sebelum / sesudah)',
    'cmp.originPh': 'Situs B, mis. https://www.contoh.com',
    'cmp.originTitle': 'Path yang sama juga diambil di situs ini lalu dibandingkan per piksel (mis. staging vs production).',
    'cmp.noBatches': 'belum ada batch sebelumnya di server',
    'cmp.batchOption': '{host} · {time} · {urls} URL × {devices}',
    'cmp.batchTitle': 'URL dan perangkat yang sama dengan batch itu yang dibandingkan. Jalankan batch “sebelum” lebih dulu; hasilnya tetap tersimpan di server.',
    'cmp.totalNote': '(A dan B)',
    'cmp.with': 'Dibandingkan dengan {target}',
    'cmp.withBatch': 'batch {time}',
    'cmp.waiting': 'membandingkan…',
    'cmp.missing': 'tidak ada di batch sebelumnya',
    'cmp.none': 'tanpa perbandingan',
    'cmp.failed': 'perbandingan gagal',
    'cmp.same': 'tidak berubah',
    'cmp.diff': 'Δ {pct}%',
    'cmp.diffTitle': '{pct}% piksel berbeda{size}. Klik untuk membandingkan.',
    'cmp.sizeNote': ' · ukuran {a} vs {b}',
    'cmp.viewer': 'Bandingkan · {device}',
    'cmp.sideBySide': 'Berdampingan',
    'cmp.slider': 'Slider',
    'cmp.diffView': 'Perbedaan',
    'cmp.changes': 'Perubahan di',
    'cmp.noChanges': 'Tidak ada perubahan yang terlihat.',
    'cmp.truncated': 'Hanya bagian atas halaman yang sangat panjang ini yang dibandingkan.',
    'cmp.legend': 'Merah = piksel berbeda; pink = area yang hanya ada di satu sisi (tinggi halaman berbeda).',
    'cmp.download': 'Unduh',
    'cmp.before': 'Sebelum',
    'cmp.after': 'Sesudah',
    'err.compare_bad_origin': 'Masukkan alamat situs pembanding (B).',
    'err.compare_same_origin': 'Situs B ({origin}) sama dengan halaman yang diambil.',
    'err.compare_no_baseline': 'Batch sebelumnya sudah tidak ada di server.',
  },
});

let ctx = { devices: () => [], panes: () => [], active: () => null, url: () => '', button: null };
let modal = null;
let current = null; // latest summary from the server
let pollTimer = null;
// The setup form survives closing the window and switching language.
const form = { urls: '', sitemap: '', selected: null, fullPage: true, autoScroll: true, waitMs: 0, compare: 'off', compareOrigin: '', compareBatch: '' };
let earlier = []; // finished batches on the server: to open again, or the "before" of a before / after
let historyInfo = null; // how long the server keeps results
let historyBox = null; // the "Earlier batches" list of the open setup view

export function initBatch(context) {
  ctx = { ...ctx, ...context };
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) refresh(id).catch(() => sessionStorage.removeItem(SESSION_KEY));
}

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

/* ---------------- Progress (also while the window is closed) ---------------- */

async function refresh(id = current?.id) {
  if (!id) return;
  try {
    const next = await api(`/batch/${id}`);
    const finished = current?.id === id && current.status === 'running' && next.status !== 'running';
    current = next;
    if (finished && next.status === 'done') toast(t('batch.finishedToast', { ok: next.ok, total: next.total }), 'info');
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(SESSION_KEY);
      if (current?.id === id) current = null;
    }
    throw err;
  } finally {
    renderButton();
    if (modal) render();
    schedulePoll();
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (current?.status === 'running') pollTimer = setTimeout(() => refresh().catch(() => {}), modal ? 1000 : 2500);
}

function renderButton() {
  const btn = ctx.button;
  if (!btn) return;
  let badge = $('.btn-badge', btn);
  const running = current?.status === 'running';
  if (running && !badge) btn.append((badge = el('span', { className: 'btn-badge' })));
  if (badge) {
    badge.hidden = !running;
    if (running) badge.textContent = `${current.done}/${current.total}`;
  }
  btn.title = running ? t('batch.progressTitle', { done: current.done, total: current.total }) : t('batch.buttonTitle');
}

/* ---------------- Dialog ---------------- */

export function openBatchModal() {
  if (modal) return;
  modal = openModal({
    title: t('batch.title'),
    className: 'batch-modal',
    onClose: () => {
      modal = null;
      schedulePoll();
    },
  });
  if (!form.selected) form.selected = selectionFromPanes();
  if (!form.urls) form.urls = [ctx.active()?.currentUrl, ctx.url()].find((u) => u && u !== 'about:blank') || '';
  if (!form.sitemap) form.sitemap = originOf(form.urls.split('\n')[0]) || '';
  render();
  if (current?.status === 'running') schedulePoll();
}

/** From the landing page: the dialog with one saved (or running) batch. */
export async function openBatch(id) {
  try {
    current = await api(`/batch/${id}`);
    sessionStorage.setItem(SESSION_KEY, id);
  } catch (err) {
    toast(err.message);
  }
  openBatchModal();
  renderButton();
}

/** Re-render after a language switch (the open dialog keeps its state). */
export function renderBatchTexts() {
  renderButton();
  if (modal) render();
}

function render() {
  modal.title.textContent = t('batch.title');
  if (current && (current.status === 'running' || modal.view !== 'setup')) renderResults();
  else renderSetup();
  modal.dialog.classList.toggle('results', modal.view === 'results');
}

/* ---------- Setup ---------- */

const rowKey = (deviceId) => deviceId;

function selectionFromPanes() {
  const sel = new Map();
  for (const p of ctx.panes()) {
    if (p.deviceId === 'custom') continue;
    sel.set(rowKey(p.deviceId), { engine: p.engine || null, landscape: Boolean(p.landscape), desktopSite: p.desktopSite !== false });
  }
  if (!sel.size) for (const id of COMMON) sel.set(id, { engine: null, landscape: false, desktopSite: true });
  return sel;
}

function parseUrls(text) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
}

function renderSetup() {
  modal.view = 'setup';
  const devices = ctx.devices();

  /* Pages */
  const sitemapInput = el('input', { type: 'text', value: form.sitemap, placeholder: t('batch.sitemapPh'), spellcheck: false });
  sitemapInput.addEventListener('input', () => (form.sitemap = sitemapInput.value));
  const sitemapBtn = el('button', { type: 'button', className: 'btn small', textContent: t('batch.loadSitemap') });
  const urls = el('textarea', { value: form.urls, placeholder: t('batch.urlsPh'), spellcheck: false, rows: 10 });
  const urlCount = el('span', { className: 'batch-count' });
  urls.addEventListener('input', () => {
    form.urls = urls.value;
    updateTotal();
  });
  sitemapBtn.addEventListener('click', async () => {
    if (!sitemapInput.value.trim()) return sitemapInput.focus();
    sitemapBtn.disabled = true;
    sitemapBtn.textContent = t('batch.loading');
    try {
      const res = await api('/sitemap', { method: 'POST', body: { url: sitemapInput.value.trim(), auth: loadAuth() } });
      if (!res.urls.length) return toast(t('batch.sitemapEmpty'));
      const kept = res.urls.slice(0, MAX_URLS);
      urls.value = form.urls = kept.join('\n');
      updateTotal();
      toast(t('batch.sitemapLoaded', { n: res.urls.length, s: res.sitemaps }), 'info');
      if (res.urls.length > MAX_URLS) toast(t('batch.sitemapCut', { max: MAX_URLS }));
    } catch (err) {
      toast(err.message);
    } finally {
      sitemapBtn.disabled = false;
      sitemapBtn.textContent = t('batch.loadSitemap');
    }
  });
  sitemapInput.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), sitemapBtn.click()));

  const pages = el('section', { className: 'batch-col' }, [
    el('h4', { textContent: t('batch.pages') }),
    el('div', { className: 'batch-sitemap' }, [sitemapInput, sitemapBtn]),
    urls,
    urlCount,
  ]);

  /* Devices */
  const list = el('div', { className: 'batch-devices' });
  const renderList = () => {
    const groups = ['desktop', 'tablet', 'mobile'].map((cat) => {
      const rows = devices
        .filter((d) => d.category === cat)
        .map((d) => {
          const sel = form.selected.get(rowKey(d.id));
          const check = el('input', { type: 'checkbox', checked: Boolean(sel) });
          const engine = el(
            'select',
            { className: 'batch-engine', disabled: !sel },
            ENGINES.map((e) => el('option', { value: e, textContent: ENGINE_LABEL[e], selected: (sel?.engine || d.defaultEngine) === e })),
          );
          const rotate = el('label', { className: 'batch-landscape', title: t('batch.landscape') }, [
            el('input', { type: 'checkbox', checked: Boolean(sel?.landscape), disabled: !sel }),
            el('span', { textContent: t('batch.landscape') }),
          ]);
          const update = () => {
            if (check.checked) form.selected.set(rowKey(d.id), { engine: engine.value === d.defaultEngine ? null : engine.value, landscape: $('input', rotate).checked, desktopSite: sel?.desktopSite ?? true });
            else form.selected.delete(rowKey(d.id));
            engine.disabled = $('input', rotate).disabled = !check.checked;
            updateTotal();
          };
          check.addEventListener('change', update);
          engine.addEventListener('change', update);
          $('input', rotate).addEventListener('change', update);
          return el('div', { className: `batch-device${sel ? ' on' : ''}` }, [
            el('label', { className: 'batch-dev-name' }, [check, el('span', { textContent: d.name }), el('small', { textContent: `${d.viewport.width}×${d.viewport.height}` })]),
            engine,
            cat === 'desktop' ? el('span') : rotate,
          ]);
        });
      return rows.length ? el('div', { className: 'batch-group' }, [el('h5', { textContent: { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' }[cat] }), ...rows]) : null;
    });
    list.replaceChildren(...groups.filter(Boolean));
  };
  const quick = (key, fn) => {
    const b = el('button', { type: 'button', className: 'btn small', textContent: t(key) });
    b.addEventListener('click', () => {
      fn();
      renderList();
      updateTotal();
    });
    return b;
  };
  const devicesCol = el('section', { className: 'batch-col' }, [
    el('div', { className: 'batch-col-head' }, [
      el('h4', { textContent: t('batch.devices') }),
      el('div', { className: 'batch-quick' }, [
        quick('batch.useOpen', () => (form.selected = selectionFromPanes())),
        quick('batch.useCommon', () => (form.selected = new Map(COMMON.map((id) => [id, { engine: null, landscape: false, desktopSite: true }])))),
        quick('batch.clear', () => form.selected.clear()),
      ]),
    ]),
    list,
  ]);
  renderList();

  /* Options + start */
  const opt = (key, prop) => {
    const box = el('input', { type: 'checkbox', checked: form[prop] });
    box.addEventListener('change', () => (form[prop] = box.checked));
    return el('label', { className: 'toggle' }, [box, el('span', { textContent: t(key) })]);
  };
  const wait = el(
    'select',
    {},
    WAITS.map((ms) => el('option', { value: ms, textContent: ms ? `${ms / 1000} s` : t('batch.waitNone'), selected: form.waitMs === ms })),
  );
  wait.addEventListener('change', () => (form.waitMs = Number(wait.value)));
  const total = el('span', { className: 'batch-total' });
  const start = el('button', { type: 'button', className: 'btn primary', textContent: t('batch.start') });
  start.addEventListener('click', async () => {
    start.disabled = true;
    start.textContent = t('batch.starting');
    try {
      const extras = startExtras();
      current = await api('/batch', {
        method: 'POST',
        body: {
          urls: parseUrls(form.urls),
          devices: [...form.selected].map(([deviceId, s]) => ({ deviceId, engine: s.engine, landscape: s.landscape, desktopSite: s.desktopSite })),
          fullPage: form.fullPage,
          autoScroll: form.autoScroll,
          waitMs: form.waitMs,
          auth: extras.auth,
          storageState: extras.storageState,
          conditions: { ...batchConditions(), network: 'none', cpu: 1 },
          compare:
            form.compare === 'origin' ? { mode: 'origin', origin: form.compareOrigin.trim() } : form.compare === 'batch' ? { mode: 'batch', id: form.compareBatch } : undefined,
        },
      });
      sessionStorage.setItem(SESSION_KEY, current.id);
      modal.view = 'results';
      render();
      renderButton();
      schedulePoll();
    } catch (err) {
      toast(err.message);
      start.disabled = false;
      start.textContent = t('batch.start');
    }
  });

  function updateTotal() {
    const u = parseUrls(form.urls).length;
    const d = form.selected.size;
    urlCount.textContent = t('batch.urlCount', { n: u });
    urlCount.classList.toggle('over', u > MAX_URLS);
    const twice = form.compare === 'origin';
    const n = u * d * (twice ? 2 : 1);
    total.textContent =
      n > MAX_ITEMS ? t('batch.tooMany', { max: MAX_ITEMS }) : u > MAX_URLS ? t('batch.tooManyUrls', { max: MAX_URLS }) : `${t('batch.total', { u, d, n })}${twice ? ` ${t('cmp.totalNote')}` : ''}`;
    total.classList.toggle('over', n > MAX_ITEMS || u > MAX_URLS);
    const compareReady = form.compare === 'off' || (form.compare === 'origin' ? Boolean(form.compareOrigin.trim()) : Boolean(form.compareBatch));
    start.disabled = !n || n > MAX_ITEMS || u > MAX_URLS || !compareReady;
    for (const row of list.querySelectorAll('.batch-device')) row.classList.toggle('on', $('input', row).checked);
  }

  const options = el('div', { className: 'batch-options' }, [
    opt('batch.fullPage', 'fullPage'),
    opt('batch.autoScroll', 'autoScroll'),
    el('label', { className: 'toggle' }, [el('span', { textContent: t('batch.wait') }), wait]),
    el('span', {
      className: 'batch-cond',
      textContent: t('batch.conditions', { label: conditionsLabel({ ...batchConditions(), network: 'none', cpu: 1 }, { full: true }) }),
      title: t('batch.conditionsTitle'),
    }),
  ]);
  historyBox = el('div', { className: 'sc-history' });
  fillHistory();
  const compareRow = compareSetup(() => updateTotal());
  const foot = el('div', { className: 'batch-foot' }, [total, start]);
  const prev = current && current.status !== 'running' ? backToResults() : null;
  modal.body.replaceChildren(
    el('div', { className: 'batch-setup' }, [pages, devicesCol]),
    options,
    compareRow,
    foot,
    ...(prev ? [prev] : []),
    el('section', { className: 'batch-history' }, [el('h4', { textContent: t('batch.history') }), historyBox]),
  );
  updateTotal();
}

const timeLabel = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Earlier batches: open the gallery again, or delete it. */
function fillHistory() {
  if (!historyBox) return;
  historyList(historyBox, {
    items: earlier,
    activeId: current?.id,
    info: historyInfo,
    empty: t('batch.noHistory'),
    limit: 5,
    render: (b) => [
      el('strong', { textContent: b.start || b.label }),
      el('small', { textContent: timeLabel(b.createdAt) }),
      el('small', { textContent: [t('batch.histItem', b), b.compare ? t('batch.histCompare') : ''].filter(Boolean).join(' · ') }),
      el('small', { textContent: b.status === 'cancelled' ? t('batch.histCancelled') : '' }),
    ],
    onOpen: async (b) => {
      try {
        current = await api(`/batch/${b.id}`);
        sessionStorage.setItem(SESSION_KEY, current.id);
        modal.view = 'results';
        render();
        renderButton();
      } catch (err) {
        toast(err.message);
        loadEarlier();
      }
    },
    describe: (b) => `${hostOf(b.start, b.label)} · ${timeLabel(b.createdAt)}`,
    onDelete: async (b) => {
      await api(`/batch/${b.id}?purge=1`, { method: 'DELETE' });
      if (current?.id === b.id) {
        current = null;
        sessionStorage.removeItem(SESSION_KEY);
        renderButton();
      }
      if (form.compareBatch === b.id) form.compareBatch = '';
      earlier = earlier.filter((x) => x.id !== b.id);
      if (modal) render();
      loadEarlier();
    },
  });
}

/** "Compare: off / with another site / with an earlier batch". */
function compareSetup(changed) {
  const mode = el(
    'select',
    { className: 'cmp-mode' },
    ['off', 'origin', 'batch'].map((m) => el('option', { value: m, textContent: t(`cmp.${m}`), selected: form.compare === m })),
  );
  const origin = el('input', { type: 'text', value: form.compareOrigin, placeholder: t('cmp.originPh'), spellcheck: false, title: t('cmp.originTitle') });
  const batchSel = el('select', { title: t('cmp.batchTitle') });
  const fillBatches = () => {
    const opts = earlier.map((b) =>
      el('option', { value: b.id, selected: form.compareBatch === b.id, textContent: t('cmp.batchOption', { host: hostOf(b.start, b.label), time: timeLabel(b.createdAt), urls: b.urls, devices: b.devices }) }),
    );
    batchSel.replaceChildren(...(opts.length ? opts : [el('option', { value: '', textContent: t('cmp.noBatches') })]));
    batchSel.disabled = !opts.length;
    if (!earlier.some((b) => b.id === form.compareBatch)) form.compareBatch = earlier[0]?.id || '';
    changed();
  };
  const show = () => {
    origin.hidden = form.compare !== 'origin';
    batchSel.hidden = form.compare !== 'batch';
  };
  mode.addEventListener('change', () => {
    form.compare = mode.value;
    show();
    if (form.compare === 'origin') origin.focus();
    changed();
  });
  origin.addEventListener('input', () => {
    form.compareOrigin = origin.value;
    changed();
  });
  batchSel.addEventListener('change', () => {
    form.compareBatch = batchSel.value;
    changed();
  });
  show();
  fillBatches();
  loadEarlier(fillBatches);
  return el('div', { className: 'batch-compare' }, [el('span', { className: 'cmp-label', textContent: t('cmp.label') }), mode, origin, batchSel]);
}

/** The finished batches on the server, for the compare list and Earlier batches. */
function loadEarlier(then) {
  api('/batches')
    .then((res) => {
      earlier = res.batches;
      historyInfo = res.history || null;
      then?.();
      fillHistory();
    })
    .catch(() => {});
}

const batchConditions = () => {
  const { colorScheme, reducedMotion, locale, timezone } = loadDefaults();
  return { colorScheme, reducedMotion, locale, timezone };
};

function backToResults() {
  const b = el('button', { type: 'button', className: 'btn small ghost batch-back', textContent: `← ${t(current.status === 'done' ? 'batch.done' : 'batch.cancelled', current)}` });
  b.addEventListener('click', () => {
    modal.view = 'results';
    render();
  });
  return b;
}

/* ---------- Results ---------- */

function statusText(s) {
  if (s.status === 'running') return t('batch.running', s);
  return t(s.status === 'done' ? 'batch.done' : 'batch.cancelled', s);
}

function renderResults() {
  const s = current;
  // Built once per batch, then only changed cells are updated: thumbnails don't flicker.
  if (modal.view !== 'results' || modal.builtFor !== s.id || modal.builtLang !== t('batch.title')) buildResults(s);
  const r = modal.results;
  r.bar.style.width = `${s.total ? (s.done / s.total) * 100 : 0}%`;
  r.bar.parentElement.classList.toggle('done', s.status !== 'running');
  r.status.textContent = statusText(s);
  r.failed.textContent = s.failed ? t('batch.failedN', { n: s.failed }) : '';
  r.cancel.hidden = s.status !== 'running';
  r.zip.hidden = !s.ok;
  r.zip.textContent = s.status === 'running' ? t('batch.zipPartial') : t('batch.zip');
  r.again.hidden = s.status === 'running';
  if (r.compare) r.compare.textContent = compareTarget(s);
  for (const d of s.devices) {
    const th = r.heads[d.k];
    if (th && d.engineVersion) $('.bd-engine', th).textContent = `${ENGINE_LABEL[d.engine]} ${d.engine === 'webkit' ? d.engineVersion : d.engineVersion.split('.')[0]}`;
  }
  for (const it of s.items) {
    const cell = r.cells[it.i];
    const sig = `${it.status}|${it.http}|${it.errors}|${it.failed}|${it.cmp}`;
    if (cell.dataset.sig === sig) continue;
    cell.dataset.sig = sig;
    fillCell(cell, s, it);
  }
}

function buildResults(s) {
  modal.view = 'results';
  modal.builtFor = s.id;
  modal.builtLang = t('batch.title');
  const bar = el('span', { className: 'batch-bar-fill' });
  const status = el('strong', { className: 'batch-status' });
  const failed = el('span', { className: 'batch-failed' });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('batch.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/batch/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    render();
  });
  const zip = el('a', { className: 'btn small primary', href: `/api/batch/${s.id}/zip`, download: '' });
  const again = el('button', { type: 'button', className: 'btn small', textContent: t('batch.new') });
  again.addEventListener('click', () => {
    modal.view = 'setup';
    modal.builtFor = null;
    render();
  });

  const heads = s.devices.map((d) =>
    el('th', { className: 'batch-dev' }, [
      el('span', { className: 'bd-name', textContent: d.name }),
      el('small', { className: 'bd-meta', textContent: `${d.viewport.width}×${d.viewport.height}${d.landscape ? ` · ${t('batch.landscape')}` : ''}` }),
      el('small', { className: 'bd-engine', textContent: ENGINE_LABEL[d.engine] }),
    ]),
  );
  const cells = [];
  const rows = s.urls.map((url, u) => {
    const tds = s.devices.map((d) => {
      const it = s.items.find((x) => x.u === u && x.k === d.k);
      const td = el('td', { className: 'batch-cell' });
      cells[it.i] = td;
      return td;
    });
    return el('tr', {}, [el('th', { className: 'batch-url' }, [el('a', { href: url, target: '_blank', rel: 'noopener', textContent: url.replace(/^https?:\/\//, '') })]), ...tds]);
  });
  const table = el('table', { className: 'batch-table' }, [el('thead', {}, el('tr', {}, [el('th', { textContent: t('batch.url') }), ...heads])), el('tbody', {}, rows)]);

  const compare = s.compare ? el('span', { className: 'batch-compare-note' }) : null;
  modal.results = { bar, status, failed, cancel, zip, again, heads, cells, compare };
  modal.body.replaceChildren(
    el('div', { className: 'batch-progress' }, [
      el('div', { className: 'batch-progress-text' }, [status, failed, compare]),
      el('div', { className: 'batch-actions' }, [cancel, zip, again]),
      el('div', { className: 'batch-bar' }, bar),
    ]),
    el('div', { className: 'batch-matrix' }, table),
    el('p', { className: 'modal-note', textContent: t('batch.keep') }),
  );
}

function compareTarget(s) {
  if (!s.compare) return '';
  return t('cmp.with', { target: s.compare.mode === 'origin' ? s.compare.origin.replace(/^https?:\/\//, '') : t('cmp.withBatch', { time: timeLabel(s.compare.baseline.createdAt) }) });
}

const pctText = (ratio) => (ratio > 0 && ratio < 0.0001 ? '<0.01' : (Math.round(ratio * 10000) / 100).toString());

/** The Δ badge under a thumbnail: how much changed, or where the comparison stands. */
function compareBadge(s, it) {
  if (!s.compare || !it.cmp) return null;
  if (it.cmp === 'ok') {
    const r = it.diff.ratio;
    const level = r < 0.0005 && it.diff.sameSize ? 'same' : r < 0.02 ? 'low' : 'high';
    const size = it.diff.sameSize ? '' : t('cmp.sizeNote', { a: it.diff.sizeA.join('×'), b: it.diff.sizeB.join('×') });
    return el('small', {
      className: `cmp-badge ${level}`,
      textContent: level === 'same' ? t('cmp.same') : `${t('cmp.diff', { pct: pctText(r) })}${it.diff.sameSize ? '' : ' ↕'}`,
      title: t('cmp.diffTitle', { pct: pctText(r), size }),
    });
  }
  const text = { pending: 'cmp.waiting', running: 'cmp.waiting', missing: 'cmp.missing', none: 'cmp.none', cancelled: 'cmp.none', error: 'cmp.failed' }[it.cmp];
  return el('small', { className: `cmp-badge ${it.cmp === 'error' ? 'high' : 'muted'}`, textContent: t(text), title: it.cmpError || '' });
}

function fillCell(cell, s, it) {
  cell.className = `batch-cell ${it.status}`;
  if (it.status === 'ok') {
    const full = `/api/batch/${s.id}/shot/${it.i}`;
    const flags = [
      it.http >= 400 ? t('batch.http', { n: it.http }) : '',
      it.errors ? t('batch.errors', { n: it.errors }) : '',
      it.failed ? t('batch.failedReq', { n: it.failed }) : '',
      it.warning === 'load_timeout' ? t('batch.timeout') : '',
    ].filter(Boolean);
    const link = el('a', { href: full, target: '_blank', rel: 'noopener', title: `${t('batch.open')} · ${it.width}×${it.height}px` }, [
      el('img', { src: `${full}?thumb=1`, loading: 'lazy', alt: it.title || it.url }),
    ]);
    // With a comparison, a click opens the compare viewer instead of the bare image.
    if (it.ref) {
      link.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        openCompare(s, it);
      });
    }
    cell.replaceChildren(...[link, compareBadge(s, it), ...flags.map((f) => el('small', { className: 'batch-flag', textContent: f }))].filter(Boolean));
  } else if (it.status === 'error') {
    cell.replaceChildren(el('small', { className: 'batch-error', textContent: it.error || 'error' }));
  } else if (it.status === 'running') {
    cell.replaceChildren(el('div', { className: 'spinner' }));
  } else {
    cell.replaceChildren(el('small', { className: 'batch-wait', textContent: it.status === 'cancelled' ? '—' : t('batch.pending') }));
  }
}

/* ---------- Compare viewer ---------- */

/** A and B (or before / after) of one page on one device: side by side, slider, differences. */
function openCompare(s, it) {
  const d = s.devices[it.k];
  const base = `/api/batch/${s.id}/shot/${it.i}`;
  const src = { a: base, b: `${base}?v=b`, diff: `${base}?v=diff` };
  const isOrigin = s.compare.mode === 'origin';
  const nameA = isOrigin ? hostLabel(it.url) : t('cmp.after');
  const nameB = isOrigin ? hostLabel(it.refUrl) : t('cmp.before');
  const hasDiff = it.cmp === 'ok';
  const views = [['side', t('cmp.sideBySide')], ['slider', t('cmp.slider')], ...(hasDiff ? [['diff', t('cmp.diffView')]] : []), ['a', nameA], ['b', nameB]];
  let view = 'side';
  const m = openModal({ title: t('cmp.viewer', { device: d.name }), className: 'cmp-modal' });
  const stage = el('div', { className: 'cmp-stage' });
  const seg = el('div', { className: 'seg cmp-views' });
  const img = (key, cls = '') => el('img', { src: src[key], alt: key, className: cls, draggable: false });

  const render = () => {
    seg.replaceChildren(
      ...views.map(([key, label]) => {
        const b = el('button', { type: 'button', textContent: label, className: key === view ? 'on' : '' });
        b.addEventListener('click', () => {
          view = key;
          render();
        });
        return b;
      }),
    );
    const top = stage.scrollTop;
    if (view === 'side') {
      stage.replaceChildren(
        el('div', { className: 'cmp-side' }, [
          el('figure', {}, [el('figcaption', { textContent: nameA }), img('a')]),
          el('figure', {}, [el('figcaption', { textContent: nameB }), img('b')]),
        ]),
      );
    } else if (view === 'slider') {
      const over = img('a', 'cmp-over');
      const range = el('input', { type: 'range', min: 0, max: 100, value: 50, className: 'cmp-range', ariaLabel: t('cmp.slider') });
      const line = el('span', { className: 'cmp-line' });
      const set = () => {
        over.style.clipPath = `inset(0 ${100 - range.value}% 0 0)`;
        line.style.left = `${range.value}%`;
      };
      range.addEventListener('input', set);
      set();
      stage.replaceChildren(
        el('div', { className: 'cmp-slider' }, [img('b'), over, line, el('span', { className: 'cmp-tag left', textContent: nameA }), el('span', { className: 'cmp-tag right', textContent: nameB })]),
        range,
      );
    } else {
      stage.replaceChildren(el('div', { className: 'cmp-single' }, [img(view)]));
    }
    stage.scrollTop = top;
  };

  // Jump to a changed area: the image is scaled to the stage width, so scale the row too.
  const jump = (y) => {
    const shown = stage.querySelector('img');
    if (!shown) return;
    const k = shown.clientWidth / (it.diff.sizeA[0] || shown.naturalWidth || 1);
    stage.scrollTo({ top: Math.max(0, y * k - 40), behavior: 'smooth' });
  };
  const info = [];
  if (hasDiff) {
    const bands = it.diff.bands || [];
    info.push(
      el('div', { className: 'cmp-bands' }, [
        el('strong', { textContent: bands.length ? t('cmp.changes') : t('cmp.noChanges') }),
        ...bands.map(([y0, y1]) => {
          const b = el('button', { type: 'button', className: 'btn small ghost', textContent: `y ${y0}–${y1}` });
          b.addEventListener('click', () => jump(y0));
          return b;
        }),
      ]),
      el('p', { className: 'modal-note', textContent: `${t('cmp.diffTitle', { pct: pctText(it.diff.ratio), size: it.diff.sameSize ? '' : t('cmp.sizeNote', { a: it.diff.sizeA.join('×'), b: it.diff.sizeB.join('×') }) }).replace(/ Click.*$| Klik.*$/, '')} ${t('cmp.legend')}${it.diff.truncated ? ` ${t('cmp.truncated')}` : ''}` }),
    );
  }
  const downloads = el('div', { className: 'cmp-downloads' }, [
    el('span', { textContent: t('cmp.download') }),
    el('a', { href: `${src.a}?download=1`, textContent: nameA }),
    el('a', { href: `${src.b}&download=1`, textContent: nameB }),
    hasDiff ? el('a', { href: `${src.diff}&download=1`, textContent: t('cmp.diffView') }) : null,
  ]);
  m.body.replaceChildren(el('div', { className: 'cmp-head' }, [seg, downloads]), ...info, stage);
  render();
}

function hostLabel(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
