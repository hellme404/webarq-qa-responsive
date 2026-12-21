/* Accessibility (axe-core) + SEO / responsive audit of what a device has open. One device in
 * detail, or every open device side by side (sideways scrolling, for example, is a per-device
 * problem). "Show" scrolls the live device to the element and outlines it. */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, openModal } from './dom.js';
import { securityChecks, securityHead, securityMarkdown, netError, linkRow, anchorRows, linkSummaryText, linksMarkdown } from './checks.js';

addStrings({
  en: {
    'audit.paneButton': 'Audit: accessibility, SEO, security headers, links and Lighthouse on this device',
    'audit.title': 'Audit · {device}',
    'audit.running': 'Checking the page…',
    'audit.rerun': 'Run again',
    'audit.allDevices': 'All open devices',
    'audit.copy': 'Copy as Markdown',
    'audit.copied': 'Audit copied.',
    'audit.a11y': 'Accessibility',
    'audit.a11ySub': 'axe-core {v} · WCAG 2.2 A/AA + best practices · automated checks find about a third of the issues; check the rest by hand (keyboard, screen reader).',
    'audit.seo': 'SEO and responsive',
    'audit.noViolations': 'No automated accessibility violations found.',
    'audit.incomplete': '{n} more need a manual check (axe could not decide).',
    'audit.elements': ({ n }) => `${n} element${n === 1 ? '' : 's'}`,
    'audit.more': '+{n} more',
    'audit.show': 'Show on device',
    'audit.learn': 'How to fix',
    'audit.summary': '{v} accessibility issues · {f} SEO/responsive problems · {w} warnings',
    'audit.at': '{device} · {engine} · {w}×{h} · {time}',
    'audit.empty': 'Open a page on this device first.',
    'audit.failed': 'The audit failed: {error}',
    'audit.device': 'Device',
    'audit.overflowCol': 'Sideways scroll',
    'audit.a11yCol': 'Accessibility',
    'audit.seoCol': 'SEO',
    'audit.details': 'Details',
    'audit.none': 'none',
    'audit.waiting': 'waiting…',
    'audit.noPage': 'no page',
    'impact.critical': 'critical',
    'impact.serious': 'serious',
    'impact.moderate': 'moderate',
    'impact.minor': 'minor',
    'level.pass': 'OK',
    'level.warn': 'Check',
    'level.fail': 'Problem',
    'level.info': 'Info',
    'chk.overflow': 'No sideways scrolling',
    'chk.overflowFail': 'Page is {width}px wide on a {viewport}px screen',
    'chk.viewport': 'Viewport meta tag',
    'chk.viewportZoom': 'Viewport allows zooming',
    'chk.smallText': 'Text at least 12px',
    'chk.title': 'Page title (10–60 characters)',
    'chk.description': 'Meta description (50–160 characters)',
    'chk.h1': 'Exactly one H1',
    'chk.lang': 'Page language (html lang)',
    'chk.canonical': 'Canonical URL',
    'chk.robots': 'Indexable (no noindex)',
    'chk.og': 'Open Graph (sharing preview)',
    'chk.twitter': 'Twitter / X card',
    'chk.hreflang': 'Language alternates (hreflang)',
    'chk.imgAlt': 'Images have alt text',
    'chk.linkText': 'Links have text',
    'chk.structuredData': 'Structured data (JSON-LD)',
    'chk.favicon': 'Favicon',
    'chk.mixedContent': 'No http:// resources on https',
    'chk.missing': 'missing',
    'chk.chars': '{n} characters',
    'err.highlight_missing': 'That element is no longer on the page.',
    'lh.title': 'Lighthouse',
    'lh.sub': 'Measured in its own Chromium with this device\'s screen and user agent, using Lighthouse\'s standard {mode} throttling (the same as PageSpeed Insights), not this device\'s engine or network setting. Takes about 20–60 seconds.',
    'lh.mobile': 'mobile',
    'lh.desktop': 'desktop',
    'lh.run': 'Run Lighthouse',
    'lh.rerun': 'Run Lighthouse again',
    'lh.queued': 'Waiting for a free slot (number {n} in line)…',
    'lh.running': 'Lighthouse is running… {s} s',
    'lh.cancel': 'Cancel',
    'lh.failed': 'Lighthouse failed: {error}',
    'lh.open': 'Open the full report',
    'lh.download': 'Download report',
    'lh.otherUrl': 'Result for {url}, not the page open now.',
    'lh.cat.performance': 'Performance',
    'lh.cat.accessibility': 'Accessibility',
    'lh.cat.best-practices': 'Best practices',
    'lh.cat.seo': 'SEO',
    'lh.fixFirst': 'Fix first (performance)',
    'lh.issues': '{cat}: {n} to fix',
    'lh.allGood': 'Nothing important to fix.',
    'lh.meta': 'Lighthouse {v} · {screen} · {time} · {s} s',
    'lh.col': 'Lighthouse',
    'lh.runAll': 'Run Lighthouse on all devices',
    'lh.short': 'P {p} · A {a} · BP {b} · SEO {s}',
    'lh.notRun': 'not run',
    'err.no_page': 'Open a page on this device first.',
  },
  id: {
    'audit.paneButton': 'Audit: aksesibilitas, SEO, security header, link, dan Lighthouse di perangkat ini',
    'audit.title': 'Audit · {device}',
    'audit.running': 'Memeriksa halaman…',
    'audit.rerun': 'Jalankan ulang',
    'audit.allDevices': 'Semua perangkat terbuka',
    'audit.copy': 'Salin sebagai Markdown',
    'audit.copied': 'Audit disalin.',
    'audit.a11y': 'Aksesibilitas',
    'audit.a11ySub': 'axe-core {v} · WCAG 2.2 A/AA + best practice · pemeriksaan otomatis menemukan sekitar sepertiga masalah; sisanya cek manual (keyboard, screen reader).',
    'audit.seo': 'SEO dan responsif',
    'audit.noViolations': 'Tidak ada pelanggaran aksesibilitas yang terdeteksi otomatis.',
    'audit.incomplete': '{n} lainnya perlu dicek manual (axe tidak bisa memutuskan).',
    'audit.elements': ({ n }) => `${n} elemen`,
    'audit.more': '+{n} lagi',
    'audit.show': 'Tunjukkan di perangkat',
    'audit.learn': 'Cara memperbaiki',
    'audit.summary': '{v} masalah aksesibilitas · {f} masalah SEO/responsif · {w} perlu dicek',
    'audit.at': '{device} · {engine} · {w}×{h} · {time}',
    'audit.empty': 'Buka halaman di perangkat ini dulu.',
    'audit.failed': 'Audit gagal: {error}',
    'audit.device': 'Perangkat',
    'audit.overflowCol': 'Scroll ke samping',
    'audit.a11yCol': 'Aksesibilitas',
    'audit.seoCol': 'SEO',
    'audit.details': 'Detail',
    'audit.none': 'tidak ada',
    'audit.waiting': 'menunggu…',
    'audit.noPage': 'belum ada halaman',
    'impact.critical': 'kritis',
    'impact.serious': 'serius',
    'impact.moderate': 'sedang',
    'impact.minor': 'ringan',
    'level.pass': 'OK',
    'level.warn': 'Cek',
    'level.fail': 'Masalah',
    'level.info': 'Info',
    'chk.overflow': 'Tidak ada scroll ke samping',
    'chk.overflowFail': 'Halaman selebar {width}px di layar {viewport}px',
    'chk.viewport': 'Meta tag viewport',
    'chk.viewportZoom': 'Viewport mengizinkan zoom',
    'chk.smallText': 'Teks minimal 12px',
    'chk.title': 'Judul halaman (10–60 karakter)',
    'chk.description': 'Meta description (50–160 karakter)',
    'chk.h1': 'Tepat satu H1',
    'chk.lang': 'Bahasa halaman (html lang)',
    'chk.canonical': 'URL canonical',
    'chk.robots': 'Bisa diindeks (tanpa noindex)',
    'chk.og': 'Open Graph (pratinjau saat dibagikan)',
    'chk.twitter': 'Twitter / X card',
    'chk.hreflang': 'Alternatif bahasa (hreflang)',
    'chk.imgAlt': 'Gambar punya teks alt',
    'chk.linkText': 'Link punya teks',
    'chk.structuredData': 'Structured data (JSON-LD)',
    'chk.favicon': 'Favicon',
    'chk.mixedContent': 'Tidak ada resource http:// di https',
    'chk.missing': 'tidak ada',
    'chk.chars': '{n} karakter',
    'err.highlight_missing': 'Elemen itu sudah tidak ada di halaman.',
    'lh.title': 'Lighthouse',
    'lh.sub': 'Diukur di Chromium tersendiri dengan layar dan user agent perangkat ini, memakai throttling {mode} standar Lighthouse (sama seperti PageSpeed Insights), bukan engine atau setelan jaringan perangkat ini. Butuh sekitar 20–60 detik.',
    'lh.mobile': 'mobile',
    'lh.desktop': 'desktop',
    'lh.run': 'Jalankan Lighthouse',
    'lh.rerun': 'Jalankan Lighthouse lagi',
    'lh.queued': 'Menunggu giliran (antrean ke-{n})…',
    'lh.running': 'Lighthouse sedang berjalan… {s} dtk',
    'lh.cancel': 'Batal',
    'lh.failed': 'Lighthouse gagal: {error}',
    'lh.open': 'Buka laporan lengkap',
    'lh.download': 'Unduh laporan',
    'lh.otherUrl': 'Hasil untuk {url}, bukan halaman yang terbuka sekarang.',
    'lh.cat.performance': 'Performa',
    'lh.cat.accessibility': 'Aksesibilitas',
    'lh.cat.best-practices': 'Praktik terbaik',
    'lh.cat.seo': 'SEO',
    'lh.fixFirst': 'Perbaiki dulu (performa)',
    'lh.issues': '{cat}: {n} perlu diperbaiki',
    'lh.allGood': 'Tidak ada yang penting untuk diperbaiki.',
    'lh.meta': 'Lighthouse {v} · {screen} · {time} · {s} dtk',
    'lh.col': 'Lighthouse',
    'lh.runAll': 'Jalankan Lighthouse di semua perangkat',
    'lh.short': 'P {p} · A {a} · BP {b} · SEO {s}',
    'lh.notRun': 'belum dijalankan',
    'err.no_page': 'Buka halaman di perangkat ini dulu.',
  },
});

export const AUDIT_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/><rect x="9" y="2.5" width="6" height="3.5" rx="1"/><path d="M9 12.5l2 2 4-4M9 17.5h6"/></svg>';

export const IMPACT_ORDER = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const LEVEL_ORDER = { fail: 0, warn: 1, info: 2, pass: 3 };

let ctx = { panes: () => [], engineName: (e) => e };
let modal = null; // { mode: 'one' | 'all', paneId }
let ticker = null; // re-renders the elapsed seconds while a Lighthouse run is going

export function initAudit(context) {
  ctx = { ...ctx, ...context };
}

const hasPage = (p) => p.currentUrl && p.currentUrl !== 'about:blank';

function run(pane) {
  if (!hasPage(pane)) return;
  pane.audit = { loading: true, url: pane.currentUrl };
  pane.send({ t: 'audit' });
  pane.security = { loading: true, url: pane.currentUrl };
  pane.send({ t: 'security' });
}

/** Pane button: open this device's audit (re-run when the page changed since the last one). */
export function startAudit(pane) {
  if (!pane.audit || pane.audit.url !== pane.currentUrl || pane.audit.error) run(pane);
  open({ mode: 'one', paneId: pane.id });
}

export function onAuditMessage(pane, msg) {
  pane.audit = msg.error ? { error: msg.error, url: pane.currentUrl } : { result: msg, url: msg.url };
  if (modal) render();
}

/* ---------- Security headers and links (requested from the server; see checks.js) ---------- */

export function onSecurityMessage(pane, msg) {
  pane.security = msg.error && !msg.checks?.length ? { error: msg.error, url: msg.url } : { result: msg, url: msg.url };
  if (modal) render();
}

const linksBusy = (p) => p.links && (p.links.status === 'collecting' || p.links.status === 'running');

function runLinks(pane) {
  if (!hasPage(pane) || linksBusy(pane)) return;
  pane.links = { status: 'collecting', url: pane.currentUrl, result: pane.links?.result, showAll: false };
  pane.send({ t: 'links' });
}

export function onLinksMessage(pane, msg) {
  const prev = pane.links || {};
  const keep = prev.result;
  if (msg.status === 'running') {
    pane.links = { ...prev, status: 'running', done: msg.done, total: msg.total, url: msg.url };
    // Progress only: update the counter in place so open sections and the scroll position stay.
    const node = modal?.body.querySelector(`[data-links-pane="${pane.id}"] .lh-progress-text`);
    if (node && prev.status === 'running') return void (node.textContent = t('links.running', msg));
  } else if (msg.status === 'done') pane.links = { status: 'done', url: msg.url, result: msg.result, showAll: false };
  else if (msg.status === 'cancelled') pane.links = keep ? { status: 'done', url: keep.url, result: keep } : null;
  else pane.links = { status: 'error', error: msg.code ? t(`err.${msg.code}`) : msg.error, url: msg.url, result: keep };
  if (modal) render();
}

function securitySection(pane) {
  const s = pane.security;
  if (!s) return null;
  const parts = [el('h4', { textContent: t('sec.title') }), el('p', { className: 'modal-note', textContent: t('sec.sub') })];
  if (s.loading) parts.push(el('div', { className: 'lh-progress' }, [el('div', { className: 'spinner' }), el('span', { className: 'lh-progress-text', textContent: t('sec.loading') })]));
  else if (s.error) parts.push(el('p', { className: 'audit-error', textContent: t('sec.failed', { error: netError(s.error) }) }));
  else {
    const r = s.result;
    parts.push(securityHead(r));
    if (r.error) parts.push(el('p', { className: 'audit-error', textContent: t('sec.failed', { error: netError(r.error) }) }));
    else parts.push(securityChecks(r.checks));
  }
  return el('section', { className: 'audit-section sec' }, parts);
}

function linksSection(pane) {
  const L = pane.links;
  const parts = [el('h4', { textContent: t('links.title') }), el('p', { className: 'modal-note', textContent: t('links.sub') })];
  if (linksBusy(pane)) {
    parts.push(
      el('div', { className: 'lh-progress' }, [
        el('div', { className: 'spinner' }),
        el('span', { className: 'lh-progress-text', textContent: L.status === 'collecting' ? t('links.collecting') : t('links.running', L) }),
        el('button', { type: 'button', className: 'btn small ghost', textContent: t('lh.cancel'), onclick: () => pane.send({ t: 'links', cancel: true }) }),
      ]),
    );
  } else {
    parts.push(
      el('div', { className: 'audit-tools' }, [
        el('button', { type: 'button', className: 'btn small primary', textContent: L?.result ? t('links.rerun') : t('links.run'), disabled: !hasPage(pane), onclick: () => (runLinks(pane), render()) }),
        ctx.openSiteCheck
          ? el('button', {
              type: 'button',
              className: 'btn small',
              textContent: t('audit.toModule'),
              title: t('audit.toModuleTitle'),
              disabled: !hasPage(pane),
              onclick: () => {
                modal.close();
                ctx.openSiteCheck(pane.currentUrl);
              },
            })
          : null,
      ]),
    );
  }
  if (L?.status === 'error') parts.push(el('p', { className: 'audit-error', textContent: t('links.failed', { error: L.error }) }));
  const r = L?.result;
  if (r) {
    if (r.url && pane.currentUrl && r.url !== pane.currentUrl) parts.push(el('p', { className: 'modal-note', textContent: t('lh.otherUrl', { url: r.url }) }));
    parts.push(el('div', { className: 'audit-head' }, [el('strong', { textContent: linkSummaryText(r) }), r.staging ? el('small', { className: 'links-staging', textContent: t('links.staging', { n: r.staging }) }) : null]));
    if (r.truncated) parts.push(el('p', { className: 'modal-note', textContent: t('links.truncated', { max: r.total }) }));
    const problems = r.links.filter((l) => l.level === 'fail' || l.level === 'warn');
    const shown = L.showAll ? r.links : problems;
    if (!problems.length && !r.anchors.length) parts.push(el('p', { className: 'audit-ok', textContent: t('links.allGood') }));
    if (shown.length) parts.push(el('ul', { className: 'link-list' }, shown.map((l) => linkRow(l))));
    if (r.links.length > problems.length) {
      parts.push(
        el('button', {
          type: 'button',
          className: 'link-btn',
          textContent: L.showAll ? t('links.hideOk') : t('links.showAll', { n: r.links.length - problems.length }),
          onclick: () => ((L.showAll = !L.showAll), render()),
        }),
      );
    }
    if (r.anchors.length) parts.push(el('h5', { className: 'links-sub', textContent: t('links.anchors') }), el('ul', { className: 'link-list' }, anchorRows(r.anchors)));
  }
  const section = el('section', { className: 'audit-section links' }, parts);
  section.dataset.linksPane = pane.id;
  return section;
}

/* ---------- Lighthouse (runs on the server, queued; see server/lighthouse.js) ---------- */

const LH_CATS = ['performance', 'accessibility', 'best-practices', 'seo'];
const lhBusy = (p) => p.lighthouse && (p.lighthouse.status === 'queued' || p.lighthouse.status === 'running');

function runLighthouse(pane) {
  if (!hasPage(pane) || lhBusy(pane)) return;
  pane.lighthouse = { status: 'queued', position: 0, url: pane.currentUrl, result: pane.lighthouse?.result };
  pane.send({ t: 'lighthouse', locale: getLang() });
}

function cancelLighthouse(pane) {
  pane.send({ t: 'lighthouse', cancel: true });
}

export function onLighthouseMessage(pane, msg) {
  const prev = pane.lighthouse || {};
  const keep = prev.result; // the last result stays visible while a new run is queued or fails
  if (msg.status === 'queued') pane.lighthouse = { status: 'queued', position: msg.position, url: msg.url, result: keep };
  else if (msg.status === 'running') pane.lighthouse = { status: 'running', startedAt: Date.now(), url: msg.url, result: keep };
  else if (msg.status === 'done') pane.lighthouse = { status: 'done', url: msg.url, result: msg.result };
  else if (msg.status === 'cancelled') pane.lighthouse = keep ? { status: 'done', url: keep.url, result: keep } : null;
  else pane.lighthouse = { status: 'error', error: msg.code ? t(`err.${msg.code}`) : msg.error, url: msg.url, result: keep };
  if (modal) render();
}

const lhClass = (s) => (s === null || s === undefined ? 'na' : s >= 90 ? 'good' : s >= 50 ? 'avg' : 'bad');
const lhMetricClass = (s) => (typeof s !== 'number' ? 'na' : s >= 0.9 ? 'good' : s >= 0.5 ? 'avg' : 'bad');

function gauge(cat, score) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const fill = score === null || score === undefined ? 0 : (score / 100) * c;
  const svg = `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" class="lh-track"/><circle cx="32" cy="32" r="${r}" class="lh-arc" stroke-dasharray="${fill} ${c}" transform="rotate(-90 32 32)"/></svg>`;
  return el('div', { className: `lh-gauge ${lhClass(score)}` }, [
    el('div', { className: 'lh-ring', innerHTML: svg }, [el('span', { textContent: score ?? '?' })]),
    el('small', { textContent: t(`lh.cat.${cat}`) }),
  ]);
}

function lighthouseSection(pane) {
  const lh = pane.lighthouse;
  const mode = (pane.lighthouse?.result?.formFactor || (pane.category === 'desktop' ? 'desktop' : 'mobile')) === 'desktop' ? t('lh.desktop') : t('lh.mobile');
  const parts = [el('h4', { textContent: t('lh.title') }), el('p', { className: 'modal-note', textContent: t('lh.sub', { mode }) })];
  const actions = [];
  if (lhBusy(pane)) {
    const text = lh.status === 'queued' ? t('lh.queued', { n: lh.position || 1 }) : t('lh.running', { s: Math.round((Date.now() - lh.startedAt) / 1000) });
    parts.push(
      el('div', { className: 'lh-progress' }, [
        el('div', { className: 'spinner' }),
        el('span', { className: 'lh-progress-text', textContent: text }),
        el('button', { type: 'button', className: 'btn small ghost', textContent: t('lh.cancel'), onclick: () => cancelLighthouse(pane) }),
      ]),
    );
  } else {
    actions.push(el('button', { type: 'button', className: 'btn small primary', textContent: lh?.result ? t('lh.rerun') : t('lh.run'), disabled: !hasPage(pane), onclick: () => (runLighthouse(pane), render()) }));
  }
  if (lh?.status === 'error') parts.push(el('p', { className: 'audit-error', textContent: t('lh.failed', { error: lh.error }) }));
  const r = lh?.result;
  if (r) {
    const href = `/api/lighthouse/${encodeURIComponent(r.reportId)}`;
    actions.push(
      el('a', { className: 'btn small', href, target: '_blank', rel: 'noopener', textContent: t('lh.open') }),
      el('a', { className: 'btn small ghost', href: `${href}?download=1`, textContent: t('lh.download') }),
    );
  }
  if (ctx.openPerf) {
    actions.push(
      el('button', {
        type: 'button',
        className: 'btn small',
        textContent: t('pf.measureHere'),
        title: t('pf.measureHereTitle'),
        disabled: !hasPage(pane),
        onclick: () => {
          modal.close();
          ctx.openPerf(pane.currentUrl);
        },
      }),
    );
  }
  if (actions.length) parts.push(el('div', { className: 'audit-tools lh-actions' }, actions));
  if (r) parts.push(...lighthouseResult(pane, r));
  return el('section', { className: 'audit-section lh' }, parts);
}

/** Lighthouse writes milliseconds as "md" in Indonesian; the rest of this tool, and developers, write "ms". */
const msText = (s) => String(s ?? '').replace(/(\d)(\s*)md\b/g, '$1$2ms');

/** Scores, metrics and what to fix of one Lighthouse summary. Also used by the Performa module. */
export function lighthouseResult(pane, r) {
  const time = new Date(r.at).toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
  const screen = r.screen ? `${t(`lh.${r.formFactor === 'desktop' ? 'desktop' : 'mobile'}`)} ${r.screen.width}×${r.screen.height}` : r.formFactor;
  const out = [];
  if (r.url && pane.currentUrl && r.url !== pane.currentUrl) out.push(el('p', { className: 'modal-note', textContent: t('lh.otherUrl', { url: r.url }) }));
  out.push(el('div', { className: 'lh-gauges' }, LH_CATS.map((c) => gauge(c, r.scores[c]))));
  out.push(el('small', { className: 'lh-meta', textContent: t('lh.meta', { v: r.version, screen, time, s: Math.round((r.durationMs || 0) / 1000) }) }));
  if (r.runtimeError) out.push(el('p', { className: 'audit-error', textContent: r.runtimeError }));
  for (const w of r.warnings || []) out.push(el('p', { className: 'modal-note lh-warn', textContent: w }));
  out.push(
    el(
      'div',
      { className: 'lh-metrics' },
      r.metrics.map((m) => el('div', { className: `lh-metric ${lhMetricClass(m.score)}` }, [el('small', { textContent: m.title }), el('strong', { textContent: msText(m.value) || '–' })])),
    ),
  );
  const list = (items) => el('ul', { className: 'lh-list' }, items.map((i) => el('li', { className: lhMetricClass(i.score) }, [el('span', { textContent: i.title }), i.value ? el('small', { textContent: msText(i.value) }) : null])));
  if (r.performance.length) out.push(el('details', { className: 'audit-v', open: true }, [el('summary', {}, [el('span', { className: 'audit-v-title', textContent: t('lh.fixFirst') }), el('small', { textContent: String(r.performance.length) })]), list(r.performance)]));
  for (const cat of ['accessibility', 'best-practices', 'seo']) {
    const items = r.issues[cat] || [];
    if (!items.length) continue;
    out.push(el('details', { className: 'audit-v' }, [el('summary', {}, [el('span', { className: 'audit-v-title', textContent: t('lh.issues', { cat: t(`lh.cat.${cat}`), n: items.length }) })]), list(items)]));
  }
  if (!r.performance.length && LH_CATS.every((c) => !(r.issues[c] || []).length)) out.push(el('p', { className: 'audit-ok', textContent: t('lh.allGood') }));
  return out;
}

const lhShort = (r) => t('lh.short', { p: r.scores.performance ?? '?', a: r.scores.accessibility ?? '?', b: r.scores['best-practices'] ?? '?', s: r.scores.seo ?? '?' });

function syncTicker() {
  const need = modal && ctx.panes().some((p) => p.lighthouse?.status === 'running');
  if (need && !ticker) {
    ticker = setInterval(() => {
      if (!modal) return syncTicker();
      for (const p of ctx.panes()) {
        const node = modal.body.querySelector(`[data-lh-pane="${p.id}"] .lh-progress-text`);
        if (node && p.lighthouse?.status === 'running') node.textContent = t('lh.running', { s: Math.round((Date.now() - p.lighthouse.startedAt) / 1000) });
      }
    }, 1000);
  } else if (!need && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

/** Re-render after a language switch. */
export function renderAuditTexts() {
  if (modal) render();
}

function open(state) {
  if (!modal) {
    const m = openModal({ title: '', className: 'audit-modal', onClose: () => ((modal = null), syncTicker()) });
    modal = { ...m };
  }
  Object.assign(modal, state);
  render();
}

function render() {
  const panes = ctx.panes();
  if (modal.mode === 'all') renderAll(panes);
  else {
    const pane = panes.find((p) => p.id === modal.paneId);
    if (!pane) return modal.close();
    renderOne(pane, panes);
  }
  syncTicker();
}

/* ---------- One device ---------- */

function toolbar(pane, panes) {
  const rerun = el('button', { type: 'button', className: 'btn small', textContent: t('audit.rerun'), onclick: () => (run(pane), render()) });
  const all = el('button', {
    type: 'button',
    className: 'btn small',
    textContent: t('audit.allDevices'),
    disabled: panes.length < 2,
    onclick: () => {
      for (const p of panes) if (!p.audit || p.audit.url !== p.currentUrl || p.audit.error) run(p);
      open({ mode: 'all' });
    },
  });
  const copy = el('button', {
    type: 'button',
    className: 'btn small',
    textContent: t('audit.copy'),
    disabled: !pane.audit?.result,
    onclick: () => navigator.clipboard.writeText(markdown(pane)).then(() => toast(t('audit.copied'), 'info'), (err) => toast(String(err))),
  });
  return el('div', { className: 'audit-tools' }, [rerun, all, copy]);
}

function renderOne(pane, panes) {
  modal.title.textContent = t('audit.title', { device: pane.label });
  const a = pane.audit;
  const parts = [toolbar(pane, panes)];
  if (!hasPage(pane) && !a?.result) parts.push(el('p', { className: 'modal-lead', textContent: t('audit.empty') }));
  else if (a?.loading) parts.push(el('div', { className: 'audit-loading' }, [el('div', { className: 'spinner' }), el('span', { textContent: t('audit.running') })]));
  else if (a?.error) parts.push(el('p', { className: 'audit-error', textContent: t('audit.failed', { error: a.error }) }));
  else if (a?.result) parts.push(...resultView(pane, a.result));
  parts.push(securitySection(pane));
  if (hasPage(pane) || pane.links) parts.push(linksSection(pane));
  if (hasPage(pane) || pane.lighthouse) {
    const lh = lighthouseSection(pane);
    lh.dataset.lhPane = pane.id;
    parts.push(lh);
  }
  modal.body.replaceChildren(...parts.filter(Boolean));
}

function counts(r) {
  const v = r.axe.violations.length;
  const f = r.checks.filter((c) => c.level === 'fail').length;
  const w = r.checks.filter((c) => c.level === 'warn').length;
  return { v, f, w };
}

function resultView(pane, r) {
  const { v, f, w } = counts(r);
  const time = new Date(r.at).toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
  const head = el('div', { className: 'audit-head' }, [
    el('strong', { textContent: t('audit.summary', { v, f, w }) }),
    el('small', { textContent: `${t('audit.at', { device: pane.label, engine: ctx.engineName(pane.engine, pane.engineVersion), w: r.viewport.width, h: r.viewport.height, time })} · ${r.url}` }),
  ]);

  const violations = [...r.axe.violations].sort((x, y) => IMPACT_ORDER[x.impact] - IMPACT_ORDER[y.impact] || y.count - x.count);
  const a11y = el('section', { className: 'audit-section' }, [
    el('h4', { textContent: t('audit.a11y') }),
    el('p', { className: 'modal-note', textContent: t('audit.a11ySub', { v: r.axeVersion }) }),
    ...(violations.length ? violations.map((vi) => violationView(pane, vi)) : [el('p', { className: 'audit-ok', textContent: t('audit.noViolations') })]),
    r.axe.incomplete ? el('p', { className: 'modal-note', textContent: t('audit.incomplete', { n: r.axe.incomplete }) }) : null,
  ]);

  const checks = [...r.checks].sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level]);
  const seo = el('section', { className: 'audit-section' }, [
    el('h4', { textContent: t('audit.seo') }),
    el('div', { className: 'audit-checks' }, checks.map(checkView)),
  ]);
  return [head, a11y, seo];
}

/** One axe rule. Without a pane (Site Audit) there is no live device to show the element on. */
export function violationView(pane, v) {
  const nodes = v.nodes.map((n) =>
    el('li', {}, [
      el('div', { className: 'audit-node-head' }, [
        el('code', { textContent: n.target }),
        pane ? el('button', { type: 'button', className: 'link-btn', textContent: t('audit.show'), onclick: () => show(pane, n.target) }) : null,
      ]),
      el('pre', { textContent: n.html }),
      n.summary ? el('small', { textContent: n.summary }) : null,
    ]),
  );
  return el('details', { className: 'audit-v' }, [
    el('summary', {}, [
      el('span', { className: `impact ${v.impact}`, textContent: t(`impact.${v.impact}`) }),
      el('span', { className: 'audit-v-title', textContent: v.help }),
      el('small', { textContent: t('audit.elements', { n: v.count }) }),
    ]),
    el('p', {}, [`${v.description} `, el('a', { href: v.helpUrl, target: '_blank', rel: 'noopener', textContent: t('audit.learn') }), ` · ${v.id}${v.tags.length ? ` · ${v.tags.join(', ')}` : ''}`]),
    el('ol', { className: 'audit-nodes' }, nodes),
    v.count > v.nodes.length ? el('small', { className: 'muted', textContent: t('audit.more', { n: v.count - v.nodes.length }) }) : null,
  ]);
}

function checkLabel(c) {
  return t(`chk.${c.id}`);
}

export function checkValue(c) {
  const v = c.value;
  if (c.id === 'overflow') return c.level === 'fail' ? t('chk.overflowFail', v) : `${v.width}px`;
  if (c.id === 'title' || c.id === 'description') return v ? `${t('chk.chars', { n: v.length })} · ${v}` : t('chk.missing');
  if (v === 0) return ''; // "0 images without alt" says nothing the status does not
  if (v === null || v === undefined) return c.level === 'pass' ? '' : t('chk.missing');
  return String(v);
}

export function checkView(c) {
  return el('div', { className: `audit-check ${c.level}` }, [
    el('span', { className: `lvl ${c.level}`, textContent: t(`level.${c.level}`) }),
    el('div', {}, [
      el('div', { className: 'audit-check-label', textContent: checkLabel(c) }),
      checkValue(c) ? el('div', { className: 'audit-check-value', textContent: checkValue(c) }) : null,
      c.examples?.length ? el('ul', {}, c.examples.map((x) => el('li', { textContent: x }))) : null,
    ]),
  ]);
}

function show(pane, selector) {
  pane.send({ t: 'highlight', selector });
  modal?.close(); // so the outlined element can be seen on the live device
  pane.node.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
}

/* ---------- All devices ---------- */

function renderAll(panes) {
  modal.title.textContent = t('audit.allDevices');
  const rows = panes.map((p) => {
    const a = p.audit;
    const r = a?.result;
    const cell = (content, cls = '') => el('td', { className: cls }, [content]);
    let cells;
    const lh = p.lighthouse;
    let lhCell;
    if (lh?.status === 'queued') lhCell = cell(t('lh.queued', { n: lh.position || 1 }), 'muted');
    else if (lh?.status === 'running') {
      lhCell = el('td', { className: 'muted' }, [el('span', { className: 'lh-progress-text', textContent: t('lh.running', { s: Math.round((Date.now() - lh.startedAt) / 1000) }) })]);
      lhCell.dataset.lhPane = p.id;
    }
    else if (lh?.status === 'error') lhCell = cell(t('lh.failed', { error: lh.error }), 'bad');
    else if (lh?.result) {
      const worst = lhClass(Math.min(...LH_CATS.map((c) => lh.result.scores[c] ?? 0)));
      lhCell = cell(lhShort(lh.result), worst === 'bad' ? 'bad' : worst === 'avg' ? 'warn' : 'good');
    }
    else lhCell = cell(t('lh.notRun'), 'muted');
    if (!hasPage(p) && !r) cells = [cell(t('audit.noPage'), 'muted'), cell(''), cell('')];
    else if (a?.loading || !a) cells = [cell(t('audit.waiting'), 'muted'), cell(''), cell('')];
    else if (a.error) cells = [cell(t('audit.failed', { error: a.error }), 'bad'), cell(''), cell('')];
    else {
      const of = r.checks.find((c) => c.id === 'overflow');
      const byImpact = Object.keys(IMPACT_ORDER)
        .map((k) => [k, r.axe.violations.filter((v) => v.impact === k).length])
        .filter(([, n]) => n);
      const { f, w } = counts(r);
      cells = [
        cell(of?.level === 'fail' ? `${of.value.width}px / ${of.value.viewport}px` : t('audit.none'), of?.level === 'fail' ? 'bad' : 'good'),
        cell(byImpact.length ? byImpact.map(([k, n]) => `${n} ${t(`impact.${k}`)}`).join(' · ') : t('audit.none'), byImpact.some(([k]) => k === 'critical' || k === 'serious') ? 'bad' : byImpact.length ? 'warn' : 'good'),
        cell(`${f} ${t('level.fail').toLowerCase()} · ${w} ${t('level.warn').toLowerCase()}`, f ? 'bad' : w ? 'warn' : 'good'),
      ];
    }
    const details = el('button', { type: 'button', className: 'btn small ghost', textContent: t('audit.details'), disabled: !r && !lh?.result, onclick: () => open({ mode: 'one', paneId: p.id }) });
    return el('tr', {}, [
      el('th', {}, [el('span', { textContent: p.label }), el('small', { textContent: `${ctx.engineName(p.engine, p.engineVersion)} · ${p.viewport?.width}×${p.viewport?.height}` })]),
      ...cells,
      lhCell,
      el('td', {}, [details]),
    ]);
  });
  const runAll = el('button', {
    type: 'button',
    className: 'btn small',
    textContent: t('lh.runAll'),
    disabled: !panes.some((p) => hasPage(p) && !lhBusy(p)),
    onclick: () => {
      for (const p of panes) runLighthouse(p);
      render();
    },
  });
  modal.body.replaceChildren(
    el('div', { className: 'audit-tools' }, [runAll]),
    el('table', { className: 'audit-all' }, [
      el('thead', {}, el('tr', {}, [t('audit.device'), t('audit.overflowCol'), t('audit.a11yCol'), t('audit.seoCol'), t('lh.col'), ''].map((h) => el('th', { textContent: h })))),
      el('tbody', {}, rows),
    ]),
  );
}

/* ---------- Markdown ---------- */

function markdown(pane) {
  const r = pane.audit.result;
  const { v, f, w } = counts(r);
  const lines = [
    `## ${t('audit.title', { device: pane.label })}`,
    '',
    `- URL: ${r.url}`,
    `- ${ctx.engineName(pane.engine, pane.engineVersion)} · ${r.viewport.width}×${r.viewport.height} · ${new Date(r.at).toLocaleString(document.documentElement.lang || undefined)}`,
    `- ${t('audit.summary', { v, f, w })}`,
    '',
    `### ${t('audit.a11y')} (axe-core ${r.axeVersion})`,
    '',
  ];
  const violations = [...r.axe.violations].sort((x, y) => IMPACT_ORDER[x.impact] - IMPACT_ORDER[y.impact]);
  if (!violations.length) lines.push(t('audit.noViolations'));
  for (const vi of violations) {
    lines.push(`- **[${t(`impact.${vi.impact}`)}] ${vi.help}** (${vi.id}, ${t('audit.elements', { n: vi.count })}) — ${vi.helpUrl}`);
    for (const n of vi.nodes.slice(0, 5)) lines.push(`  - \`${n.target.replace(/`/g, "'")}\``);
  }
  lines.push('', `### ${t('audit.seo')}`, '');
  for (const c of [...r.checks].sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level])) {
    if (c.level === 'pass') continue;
    const val = checkValue(c);
    lines.push(`- **${t(`level.${c.level}`)}** · ${checkLabel(c)}${val ? `: ${val}` : ''}`);
    for (const x of c.examples || []) lines.push(`  - ${x}`);
  }
  const sec = pane.security?.result;
  if (sec) lines.push('', ...securityMarkdown(sec));
  const lk = pane.links?.result;
  if (lk) lines.push('', ...linksMarkdown(lk));
  const lr = pane.lighthouse?.result;
  if (lr) {
    lines.push('', `### Lighthouse ${lr.version} (${lr.formFactor}${lr.screen ? ` ${lr.screen.width}×${lr.screen.height}` : ''})`, '');
    lines.push(`- ${LH_CATS.map((c) => `${t(`lh.cat.${c}`)}: **${lr.scores[c] ?? '?'}**`).join(' · ')}`);
    lines.push(`- ${lr.metrics.map((m) => `${m.title} ${m.value}`).join(' · ')}`);
    for (const i of lr.performance) lines.push(`  - ${i.title}${i.value ? ` (${i.value})` : ''}`);
  }
  return lines.join('\n');
}
