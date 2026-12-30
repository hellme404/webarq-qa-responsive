/* Landing page: start a check, what needs attention, the state of every module, the health of every site,
 * and what ran last. The server puts the summary together (server/overview.js); every line opens its result. */

import { $, el, keepFresh, serverFetch, toast } from './dom.js';
import { addStrings, getLocale, t } from './i18n.js';
import { icon, iconText } from './icons.js';

const s = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

addStrings({
  en: {
    'mod.home': 'Home',
    'home.title': 'QA Dashboard Tools',
    'home.lead': 'Test websites, mobile apps and APIs from one place: live devices, site audits, performance, web tests, APK tests and API requests. This page sums up the newest results of every tester on this server.',
    'home.start': 'Start a check',
    'home.url': 'Address of the site',
    'home.start.live': 'Open on devices',
    'home.start.audit': 'Site Audit',
    'home.start.lighthouse': 'Lighthouse',
    'home.start.note': 'Site Audit and Lighthouse open their form with this address filled in. Nothing runs until you start it there.',
    'home.badUrl': 'Enter the address of a website, such as staging.example.com.',
    'home.attention': 'Needs attention',
    'home.attention.none': 'Nothing needs attention: the newest results have no serious problems.',
    'home.modules': 'Modules',
    'home.sites': 'Health per site',
    'home.sites.lead': 'The newest result of each check. Click a result to open it, or a check that is not done yet to start it.',
    'home.sites.none': 'No site has been checked yet. Enter an address above to start.',
    'home.recent': 'Latest activity',
    'home.recent.none': 'Nothing has run yet.',
    'home.kept': 'Results are kept for {days} days. A site without newer results then disappears from this page.',
    'home.more': 'Show all ({n})',
    'home.less': 'Show fewer',
    'home.loading': 'Loading the overview…',
    'home.old_server': 'The server still runs an older version without this overview. Stop it (Ctrl+C in its window) and start it again with npm start. The modules below work as before.',
    'home.failed': 'The overview could not be loaded: {msg}',
    'home.site': 'Site',
    'home.col.security': 'Security',
    'home.col.links': 'Links',
    'home.col.seo': 'SEO',
    'home.col.a11y': 'Accessibility',
    'home.col.lighthouse': 'Lighthouse',
    'home.col.load': 'Load test',
    'home.untested': 'Not tested',
    'home.untested.title': 'Not tested yet: start {check} for {site}',
    'home.cell.links': '{n} broken',
    'home.cell.title': '{check}: {state}. {pages}{when}. Click to open the result.',
    'home.pages': ({ n }) => s(n, 'page'),
    'home.level.ok': 'Good',
    'home.level.warn': 'Check',
    'home.level.fail': 'Problem',
    'home.level.info': 'Done',
    'home.level.cancelled': 'Cancelled',
    'home.running': 'Running',
    'home.kind.sitecheck': 'Site Audit',
    'home.kind.perf': 'Lighthouse',
    'home.kind.loadtest': 'Load test',
    'home.kind.batch': 'Screenshots',
    'home.kind.apptest': 'APK test',
    'home.kind.run': 'Recorded app test',
    'home.kind.webtest': 'Web test',
    'home.why.unreachable': 'the site could not be opened',
    'home.why.security': 'security score {score}',
    'home.why.links': ({ n }) => s(n, 'broken link'),
    'home.why.seo': 'SEO score {score}',
    'home.why.a11y': 'accessibility score {score}',
    'home.why.slow': 'performance score {score}',
    'home.why.over': '{n} of {total} measurements outside the limits',
    'home.why.drop': ({ n }) => `${s(n, 'page')} worse than the time before`,
    'home.why.load.p95': 'p95 {p95}, over the limit',
    'home.why.load.errors': 'too many failed requests',
    'home.why.load.apdex': 'APDEX below the limit',
    'home.why.load.stopped': 'stopped before the end',
    'home.why.apptest': 'passed on {passed} of {total} phones',
    'home.why.run': '{passed} of {total} steps passed',
    'home.why.webtest': 'passed on {passed} of {total} devices',
    'home.mod.live': 'One page on many devices at once',
    'home.mod.sitecheck': 'Security, links, SEO and accessibility',
    'home.mod.perf': 'Lighthouse scores and load tests',
    'home.mod.mobile': 'Test an APK on virtual or real phones',
    'home.mod.webtest': 'Record a flow, play it back on many devices',
    'home.mod.api': 'Requests, collections and tests',
    'home.mod.unused': 'Not used yet',
    'home.mod.devices': ({ n }) => (n ? `${s(n, 'device')} open` : 'No device open'),
    'home.mod.sitesBad': ({ n, bad }) => `${bad} of ${s(n, 'site')} with problems`,
    'home.mod.sitesOk': ({ n }) => `${s(n, 'site')}, no problems`,
    'home.mod.appsBad': ({ n, bad }) => `${bad} of ${s(n, 'app test')} to look at`,
    'home.mod.appsOk': ({ n }) => `${s(n, 'app test')} passed`,
    'home.mod.flowsBad': ({ n, bad }) => `${bad} of ${s(n, 'web test')} failed`,
    'home.mod.flowsOk': ({ n }) => `${s(n, 'web test')} passed`,
    'home.mod.apis': ({ n, requests }) => `${s(n, 'collection')}, ${s(requests, 'request')}`,
  },
  id: {
    'mod.home': 'Beranda',
    'home.title': 'QA Dashboard Tools',
    'home.lead': 'Uji website, aplikasi mobile, dan API dari satu tempat: perangkat live, audit situs, performa, tes web, uji APK, dan request API. Halaman ini merangkum hasil terbaru dari semua tester di server ini.',
    'home.start': 'Mulai cepat',
    'home.url': 'Alamat situs',
    'home.start.live': 'Buka di perangkat',
    'home.start.audit': 'Audit Situs',
    'home.start.lighthouse': 'Lighthouse',
    'home.start.note': 'Audit Situs dan Lighthouse membuka formnya dengan alamat ini. Belum ada yang berjalan sampai Anda memulainya di sana.',
    'home.badUrl': 'Isi alamat situs, misalnya staging.example.com.',
    'home.attention': 'Perlu ditindak',
    'home.attention.none': 'Tidak ada yang perlu ditindak: hasil terbaru tidak punya masalah serius.',
    'home.modules': 'Modul',
    'home.sites': 'Kesehatan per situs',
    'home.sites.lead': 'Hasil terbaru tiap pengecekan. Klik hasil untuk membukanya, atau klik yang belum diuji untuk memulainya.',
    'home.sites.none': 'Belum ada situs yang dicek. Isi alamat di atas untuk mulai.',
    'home.recent': 'Aktivitas terakhir',
    'home.recent.none': 'Belum ada yang dijalankan.',
    'home.kept': 'Hasil disimpan {days} hari. Setelah itu, situs yang tidak diuji lagi hilang dari halaman ini.',
    'home.more': 'Tampilkan semua ({n})',
    'home.less': 'Tampilkan lebih sedikit',
    'home.loading': 'Memuat ringkasan…',
    'home.old_server': 'Server masih menjalankan versi lama yang belum punya ringkasan ini. Hentikan (Ctrl+C di jendelanya), lalu jalankan lagi dengan npm start. Modul di bawah tetap bisa dipakai.',
    'home.failed': 'Ringkasan tidak bisa dimuat: {msg}',
    'home.site': 'Situs',
    'home.col.security': 'Keamanan',
    'home.col.links': 'Link',
    'home.col.seo': 'SEO',
    'home.col.a11y': 'Aksesibilitas',
    'home.col.lighthouse': 'Lighthouse',
    'home.col.load': 'Load test',
    'home.untested': 'Belum diuji',
    'home.untested.title': 'Belum diuji: mulai {check} untuk {site}',
    'home.cell.links': '{n} rusak',
    'home.cell.title': '{check}: {state}. {pages}{when}. Klik untuk membuka hasilnya.',
    'home.pages': '{n} halaman',
    'home.level.ok': 'Baik',
    'home.level.warn': 'Perlu dicek',
    'home.level.fail': 'Bermasalah',
    'home.level.info': 'Selesai',
    'home.level.cancelled': 'Dibatalkan',
    'home.running': 'Berjalan',
    'home.kind.sitecheck': 'Audit Situs',
    'home.kind.perf': 'Lighthouse',
    'home.kind.loadtest': 'Load test',
    'home.kind.batch': 'Screenshot',
    'home.kind.apptest': 'Uji APK',
    'home.kind.run': 'Tes aplikasi terekam',
    'home.kind.webtest': 'Tes web',
    'home.why.unreachable': 'situs tidak bisa dibuka',
    'home.why.security': 'skor keamanan {score}',
    'home.why.links': '{n} link rusak',
    'home.why.seo': 'skor SEO {score}',
    'home.why.a11y': 'skor aksesibilitas {score}',
    'home.why.slow': 'skor performa {score}',
    'home.why.over': '{n} dari {total} pengukuran melewati batas',
    'home.why.drop': '{n} halaman turun dari sebelumnya',
    'home.why.load.p95': 'p95 {p95}, melewati batas',
    'home.why.load.errors': 'terlalu banyak request gagal',
    'home.why.load.apdex': 'APDEX di bawah batas',
    'home.why.load.stopped': 'berhenti sebelum selesai',
    'home.why.apptest': 'lulus di {passed} dari {total} HP',
    'home.why.run': '{passed} dari {total} langkah lulus',
    'home.why.webtest': 'lulus di {passed} dari {total} perangkat',
    'home.mod.live': 'Satu halaman di banyak perangkat sekaligus',
    'home.mod.sitecheck': 'Keamanan, link, SEO, dan aksesibilitas',
    'home.mod.perf': 'Skor Lighthouse dan load test',
    'home.mod.mobile': 'Uji APK di HP virtual atau HP asli',
    'home.mod.webtest': 'Rekam satu alur, putar ulang di banyak perangkat',
    'home.mod.api': 'Request, collection, dan tes',
    'home.mod.unused': 'Belum dipakai',
    'home.mod.devices': ({ n }) => (n ? `${n} perangkat terbuka` : 'Tidak ada perangkat terbuka'),
    'home.mod.sitesBad': '{bad} dari {n} situs bermasalah',
    'home.mod.sitesOk': '{n} situs, tanpa masalah',
    'home.mod.appsBad': '{bad} dari {n} uji aplikasi perlu dilihat',
    'home.mod.appsOk': '{n} uji aplikasi lulus',
    'home.mod.flowsBad': '{bad} dari {n} tes web gagal',
    'home.mod.flowsOk': '{n} tes web lulus',
    'home.mod.apis': '{n} collection, {requests} request',
  },
});

export const HOME_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/></svg>';

const COLUMNS = ['security', 'links', 'seo', 'a11y', 'lighthouse', 'load'];
const START = { security: 'audit', links: 'audit', seo: 'audit', a11y: 'audit', lighthouse: 'lighthouse', load: 'load' };
const KIND_ICON = { sitecheck: 'audit', perf: 'gauge', loadtest: 'load', batch: 'both', apptest: 'mobile', run: 'mobile', webtest: 'webtest' };
const LEVEL_ICON = { ok: 'check', warn: 'alert', fail: 'cross', info: 'check', cancelled: 'cross' };
const SHOWN = { attention: 5, sites: 8 };

/** root, visible, modules (id, key, icon), start: { live, audit, lighthouse, load }(url), open: { kind: (id) => … } */
let ctx = { root: null, visible: () => false, modules: [], start: {}, open: {} };
let data = null;
let problem = null; // why there is no summary: { old: true } or { msg }
let drawn = ''; // what is on the page, to leave it alone when nothing changed
let timer = null;
let draft = '';
const all = { attention: false, sites: false };

/* ---------------- Module life ---------------- */

export function initHome(c) {
  ctx = { ...ctx, ...c };
  keepFresh(refresh, ctx.visible);
}

/** The page was opened (or the language changed): draw it. */
export function renderHome() {
  if (!ctx.root) return;
  drawn = '';
  drawFrame();
  drawBody();
  refresh();
}

async function refresh() {
  clearTimeout(timer);
  try {
    const res = await serverFetch('/api/overview');
    const body = await res.json().catch(() => ({}));
    if (res.ok) [data, problem] = [body, null];
    // public/ is read from disk, the server is not: after an update the page can be newer than the server.
    else problem = res.status === 404 ? { old: true } : { msg: body.error || res.statusText };
  } catch (err) {
    problem = { msg: err.message };
  }
  if (!ctx.visible()) return;
  drawBody();
  if (data?.running.length) timer = setTimeout(() => ctx.visible() && !document.hidden && refresh(), 3000);
}

/* ---------------- Values in words ---------------- */

const when = (ms) => new Date(ms).toLocaleString(getLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const time = (ms) => (typeof ms !== 'number' ? '–' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 1 })} ${getLocale() === 'id-ID' ? 'dtk' : 's'}`);
const whyText = (why) => why.map((w) => t(`home.why.${w.code}`, { ...w, p95: time(w.p95) })).join(', ');
const cellText = (area, c) => (area === 'links' ? t('home.cell.links', c) : area === 'load' ? `p95 ${time(c.p95)}` : String(c.score));

/** What was typed as an address, or null: "staging.example.com" is https, a local server is http. */
export function addressOf(text) {
  const raw = text.trim();
  if (!raw || /\s/.test(raw)) return null;
  const local = /^(localhost|127\.|\[::1\]|10\.|192\.168\.)/i.test(raw);
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `${local ? 'http' : 'https'}://${raw}`);
    return /^https?:$/.test(url.protocol) && (url.hostname.includes('.') || url.hostname === 'localhost' || url.hostname.startsWith('[')) ? url.href : null;
  } catch {
    return null;
  }
}

/* ---------------- Drawing ---------------- */

const card = (cls, title, children, extra) => el('section', { className: `sc-card hm-${cls}` }, [el('div', { className: 'hm-card-head' }, [el('h3', { textContent: title }), extra]), ...children]);
const empty = (text) => el('p', { className: 'sc-empty', textContent: text });
const chip = (level, text) => el('span', { className: `hm-chip ${level}` }, [icon(LEVEL_ICON[level]), el('span', { textContent: text })]);

/** The heading and the address field: drawn once, so that typing is never interrupted. */
function drawFrame() {
  const input = el('input', { id: 'home-url', className: 'sc-input', type: 'text', placeholder: 'https://staging.example.com', value: draft, autocomplete: 'off', spellcheck: false, oninput: () => ((draft = input.value), (error.hidden = true)) });
  input.setAttribute('list', 'home-sites');
  input.setAttribute('aria-label', t('home.url'));
  input.setAttribute('aria-describedby', 'home-url-error');
  const error = el('p', { id: 'home-url-error', className: 'hm-error', role: 'alert', hidden: true });
  const go = (what) => {
    const url = addressOf(input.value);
    if (url) return ctx.start[what](url);
    error.textContent = t('home.badUrl');
    error.hidden = false;
    input.focus();
  };
  const form = el('form', { className: 'hm-start', onsubmit: (e) => (e.preventDefault(), go('live')) }, [
    input,
    el('datalist', { id: 'home-sites' }),
    el('button', { type: 'submit', className: 'btn primary has-ico' }, iconText('both', t('home.start.live'))),
    el('button', { type: 'button', className: 'btn has-ico', onclick: () => go('audit') }, iconText('audit', t('home.start.audit'))),
    el('button', { type: 'button', className: 'btn has-ico', onclick: () => go('lighthouse') }, iconText('gauge', t('home.start.lighthouse'))),
  ]);
  ctx.root.replaceChildren(
    el('div', { className: 'sc hm' }, [
      el('div', { className: 'sc-head has-ico' }, [icon('tools'), el('div', {}, [el('h2', { textContent: t('home.title') }), el('p', { textContent: t('home.lead') })])]),
      card('quick', t('home.start'), [form, error, el('p', { className: 'sc-note', textContent: t('home.start.note') })]),
      el('div', { className: 'hm-body' }),
    ]),
  );
}

function drawBody() {
  const box = $('.hm-body', ctx.root);
  if (!box) return;
  const now = JSON.stringify([data, problem, all]);
  if (now === drawn) return;
  drawn = now;
  // The button that has the focus is drawn again: give it back, so the keyboard keeps its place.
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  $('#home-sites', ctx.root).replaceChildren(...(data?.sites || []).map((x) => el('option', { value: x.url })));
  box.replaceChildren(
    ...[
      problem && el('p', { className: 'hm-problem', role: 'status', textContent: problem.old ? t('home.old_server') : t('home.failed', { msg: problem.msg }) }),
      !data && !problem && empty(t('home.loading')),
      data && attentionCard(),
      modulesPart(),
      data && sitesCard(),
      data && recentCard(),
    ].filter(Boolean),
  );
  if (focused) box.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
}

const open = (x) => ctx.open[x.kind](x.id);

function row(part, x, children) {
  const b = el('button', { type: 'button', className: 'hm-row', onclick: () => open(x) }, children);
  b.dataset.key = `${part}/${x.kind}/${x.id}`;
  return el('li', {}, [b]);
}

function moreButton(part, n) {
  if (n <= SHOWN[part]) return null;
  const b = el('button', { type: 'button', className: 'btn small ghost hm-more', textContent: all[part] ? t('home.less') : t('home.more', { n }), onclick: () => ((all[part] = !all[part]), drawBody()) });
  b.dataset.key = `more/${part}`;
  return b;
}
const shown = (part, list) => (all[part] ? list : list.slice(0, SHOWN[part]));

function attentionCard() {
  const list = data.attention;
  const tested = data.sites.length || data.modules.mobile.n || data.modules.webtest?.n;
  return card(
    'attention',
    t('home.attention'),
    list.length
      ? [
          el('ul', { className: 'hm-list' }, shown('attention', list).map((x) =>
            row('attention', x, [
              chip(x.level, t(`home.level.${x.level}`)),
              el('span', { className: 'hm-what' }, [el('strong', { textContent: x.name }), el('span', { textContent: `${t(`home.kind.${x.kind}`)}: ${whyText(x.why)}` })]),
              el('time', { textContent: when(x.at) }),
              icon('next'),
            ]),
          )),
          moreButton('attention', list.length),
        ].filter(Boolean)
      : [tested ? el('p', { className: 'hm-fine' }, [icon('check'), el('span', { textContent: t('home.attention.none') })]) : empty(t('home.sites.none'))],
    list.length ? el('span', { className: 'hm-count', textContent: String(list.length) }) : null,
  );
}

/** The state of a module in a few words: [level, text]. */
function moduleState(id) {
  const m = data?.modules[id];
  if (id === 'live') return data && ['info', t('home.mod.devices', { n: data.devices })];
  if (!m) return null;
  if (id === 'api') return ['info', m.collections ? t('home.mod.apis', { n: m.collections, requests: m.requests }) : t('home.mod.unused')];
  if (!m.n) return ['info', t('home.mod.unused')];
  const of = { mobile: 'apps', webtest: 'flows' }[id] || 'sites';
  return m.bad ? ['fail', t(`home.mod.${of}Bad`, m)] : ['ok', t(`home.mod.${of}Ok`, m)];
}

function modulesPart() {
  return el('nav', { className: 'hm-modules', ariaLabel: t('home.modules') }, ctx.modules.map((m) => {
    const state = moduleState(m.id);
    const a = el('a', { className: 'sc-card hm-module', href: `#/${m.id}` }, [
      el('span', { className: 'ico', innerHTML: m.icon }),
      el('strong', { textContent: t(m.key) }),
      el('span', { className: 'hm-module-lead', textContent: t(`home.mod.${m.id}`) }),
      state && (state[0] === 'info' ? el('span', { className: 'hm-chip info', textContent: state[1] }) : chip(...state)),
    ]);
    a.dataset.key = `module/${m.id}`;
    return a;
  }));
}

function siteCell(site, area) {
  const c = site.cells[area];
  const check = t(`home.col.${area}`);
  const b = el('button', { type: 'button' });
  b.dataset.key = `site/${site.site}/${area}`;
  if (!c) {
    Object.assign(b, { className: 'hm-chip none', textContent: t('home.untested'), title: t('home.untested.title', { check, site: site.site }), onclick: () => ctx.start[START[area]](site.url) });
  } else {
    b.className = `hm-chip ${c.level}`;
    b.append(icon(LEVEL_ICON[c.level]), el('span', { textContent: cellText(area, c) }));
    b.title = t('home.cell.title', { check, state: t(`home.level.${c.level}`), pages: c.pages ? `${t('home.pages', { n: c.pages })}, ` : '', when: when(c.at) });
    b.onclick = () => open(c);
  }
  return el('td', {}, [b]);
}

function sitesCard() {
  const list = data.sites;
  if (!list.length) return card('sites', t('home.sites'), [empty(t('home.sites.none'))]);
  const head = el('tr', {}, ['home.site', ...COLUMNS.map((c) => `home.col.${c}`)].map((key) => el('th', { scope: 'col', textContent: t(key) })));
  const rows = shown('sites', list).map((x) => el('tr', {}, [el('th', { scope: 'row', textContent: x.site, title: x.site }), ...COLUMNS.map((c) => siteCell(x, c))]));
  const scroller = el('div', { className: 'hm-table' }, [el('table', {}, [el('thead', {}, [head]), el('tbody', {}, rows)])]);
  return card('sites', t('home.sites'), [el('p', { className: 'sc-note', textContent: t('home.sites.lead') }), scroller, moreButton('sites', list.length), el('p', { className: 'sc-note', textContent: t('home.kept', { days: data.history.days }) })].filter(Boolean));
}

function recentCard() {
  const what = (x) => el('span', { className: 'hm-what' }, [el('strong', { textContent: x.name }), el('span', { textContent: `${t(`home.kind.${x.kind}`)} · ${when(x.at)}` })]);
  const running = data.running.map((x) => {
    const p = x.progress;
    const bar = p?.total ? el('progress', { max: p.total, value: p.done, ariaLabel: t('home.running') }) : null;
    return row('running', x, [icon(KIND_ICON[x.kind]), el('span', { className: 'hm-what' }, [...what(x).childNodes, bar].filter(Boolean)), el('span', { className: 'hm-chip run' }, [el('span', { textContent: p?.total ? (p.unit ? `${p.done}/${p.total} ${p.unit}` : `${p.done}/${p.total}`) : t('home.running') })])]);
  });
  const done = data.recent.map((x) => row('recent', x, [icon(KIND_ICON[x.kind]), what(x), chip(x.level, t(`home.level.${x.level}`))]));
  return card('recent', t('home.recent'), [running.length || done.length ? el('ul', { className: 'hm-list' }, [...running, ...done]) : empty(t('home.recent.none'))]);
}
