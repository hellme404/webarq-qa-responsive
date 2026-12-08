/* Accessibility (axe-core) + SEO / responsive audit of what a device has open. One device in
 * detail, or every open device side by side (sideways scrolling, for example, is a per-device
 * problem). "Show" scrolls the live device to the element and outlines it. */

import { t, addStrings } from './i18n.js';
import { el, toast, openModal } from './dom.js';

addStrings({
  en: {
    'audit.paneButton': 'Audit: accessibility and SEO on this device',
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
  },
  id: {
    'audit.paneButton': 'Audit: aksesibilitas dan SEO di perangkat ini',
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
  },
});

export const AUDIT_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/><rect x="9" y="2.5" width="6" height="3.5" rx="1"/><path d="M9 12.5l2 2 4-4M9 17.5h6"/></svg>';

const IMPACT_ORDER = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const LEVEL_ORDER = { fail: 0, warn: 1, info: 2, pass: 3 };

let ctx = { panes: () => [], engineName: (e) => e };
let modal = null; // { mode: 'one' | 'all', paneId }

export function initAudit(context) {
  ctx = { ...ctx, ...context };
}

const hasPage = (p) => p.currentUrl && p.currentUrl !== 'about:blank';

function run(pane) {
  if (!hasPage(pane)) return;
  pane.audit = { loading: true, url: pane.currentUrl };
  pane.send({ t: 'audit' });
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

/** Re-render after a language switch. */
export function renderAuditTexts() {
  if (modal) render();
}

function open(state) {
  if (!modal) {
    const m = openModal({ title: '', className: 'audit-modal', onClose: () => (modal = null) });
    modal = { ...m };
  }
  Object.assign(modal, state);
  render();
}

function render() {
  const panes = ctx.panes();
  if (modal.mode === 'all') return renderAll(panes);
  const pane = panes.find((p) => p.id === modal.paneId);
  if (!pane) return modal.close();
  renderOne(pane, panes);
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
  modal.body.replaceChildren(...parts);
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

function violationView(pane, v) {
  const nodes = v.nodes.map((n) =>
    el('li', {}, [
      el('div', { className: 'audit-node-head' }, [
        el('code', { textContent: n.target }),
        el('button', { type: 'button', className: 'link-btn', textContent: t('audit.show'), onclick: () => show(pane, n.target) }),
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

function checkValue(c) {
  const v = c.value;
  if (c.id === 'overflow') return c.level === 'fail' ? t('chk.overflowFail', v) : `${v.width}px`;
  if (c.id === 'title' || c.id === 'description') return v ? `${t('chk.chars', { n: v.length })} · ${v}` : t('chk.missing');
  if (v === 0) return ''; // "0 images without alt" says nothing the status does not
  if (v === null || v === undefined) return c.level === 'pass' ? '' : t('chk.missing');
  return String(v);
}

function checkView(c) {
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
    const details = el('button', { type: 'button', className: 'btn small ghost', textContent: t('audit.details'), disabled: !r, onclick: () => open({ mode: 'one', paneId: p.id }) });
    return el('tr', {}, [
      el('th', {}, [el('span', { textContent: p.label }), el('small', { textContent: `${ctx.engineName(p.engine, p.engineVersion)} · ${p.viewport?.width}×${p.viewport?.height}` })]),
      ...cells,
      el('td', {}, [details]),
    ]);
  });
  modal.body.replaceChildren(
    el('table', { className: 'audit-all' }, [
      el('thead', {}, el('tr', {}, [t('audit.device'), t('audit.overflowCol'), t('audit.a11yCol'), t('audit.seoCol'), ''].map((h) => el('th', { textContent: h })))),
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
  return lines.join('\n');
}
