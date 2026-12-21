/* A result of Site Audit or Performance as one HTML file, to send to the owner of the site and the
 * developers: the same cards as on the page, everything opened up, readable without this tool or a
 * network. The modules hand over the nodes they draw anyway; here they are copied, what only works
 * inside the tool is taken out, and the styles, the font and the logo are put into the file. */

import { t, addStrings, getLang } from './i18n.js';
import { CLOSE_ICON, el, toast, downloadBlob, hostOf, safeName, stamp } from './dom.js';
import { iconText } from './icons.js';

addStrings({
  en: {
    'rp.button': 'Download report (HTML)',
    'rp.buttonTitle': 'One file with the full result, to send to the site owner and the developers. Opens in any browser, also offline.',
    'rp.busy': 'Preparing…',
    'rp.done': 'Report saved: {name}',
    'rp.by': 'Made with WEBARQ QA Tools on {time}',
    'rp.tested': 'Tested',
    'rp.contents': 'In this report',
    'rp.close': 'Close',
  },
  id: {
    'rp.button': 'Unduh laporan (HTML)',
    'rp.buttonTitle': 'Satu file berisi hasil lengkap, untuk dikirim ke pemilik situs dan developer. Bisa dibuka di browser apa pun, juga tanpa internet.',
    'rp.busy': 'Menyiapkan…',
    'rp.done': 'Laporan tersimpan: {name}',
    'rp.by': 'Dibuat dengan WEBARQ QA Tools pada {time}',
    'rp.tested': 'Diuji',
    'rp.contents': 'Isi laporan',
    'rp.close': 'Tutup',
  },
});

/** The button of a finished result. `make` gives what saveReport() needs; it may take a moment. */
export function reportButton(make) {
  const b = el('button', { type: 'button', className: 'btn has-ico', title: t('rp.buttonTitle') }, iconText('download', t('rp.button')));
  b.addEventListener('click', async () => {
    b.disabled = true;
    b.replaceChildren(...iconText('download', t('rp.busy')));
    try {
      toast(t('rp.done', { name: await saveReport(await make()) }), 'info');
    } catch (err) {
      toast(err.message);
    } finally {
      b.disabled = false;
      b.replaceChildren(...iconText('download', t('rp.button')));
    }
  });
  return b;
}

/** The id of a part of the report, made from any text ("robots:https://…"). */
export const partId = (...parts) => parts.join('-').replace(/[^\w-]+/g, '-');

/** A part of the report with its heading. */
export const reportPart = (id, title, lead, content) =>
  el('section', { className: 'sc-card rp-part', id: partId(id) }, [el('h2', { textContent: title }), lead ? el('p', { className: 'sc-note', textContent: lead }) : null, ...[].concat(content)]);

const ONLY_IN_TOOL = '[hidden], .sc-export, .sc-actions, .sc-filter, .sc-more, .batch-bar, .lt-tip, .lt-cross';

/** A copy of a drawn node that makes sense outside the tool. Buttons with data-to become links inside the report. */
export function forReport(node) {
  const box = el('div', {}, [node.cloneNode(true)]);
  box.querySelectorAll(ONLY_IN_TOOL).forEach((x) => x.remove());
  box.querySelectorAll('.sa-example:not(.rp-where), .audit-v').forEach((x) => (x.open = true)); // the elements and files to fix
  for (const b of box.querySelectorAll('button')) {
    if (!b.dataset.to) {
      b.remove();
      continue;
    }
    const a = el('a', { className: b.className, href: `#${b.dataset.to}` });
    if (b.ariaLabel) a.ariaLabel = b.ariaLabel;
    a.append(...b.childNodes);
    b.replaceWith(a);
  }
  for (const a of box.querySelectorAll('a')) {
    const href = a.getAttribute('href') || '';
    if (href === '#' && /^https?:/.test(a.textContent)) Object.assign(a, { href: a.textContent, target: '_blank', rel: 'noopener noreferrer' }); // opened a dialog of the tool
    else if (href.startsWith('/') || href === '#') a.replaceWith(...a.childNodes); // only this server has it
  }
  return [...box.childNodes];
}

const asText = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};

/** A file as a data: address. */
export async function dataUrl(url, type) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const blob = new Blob([await res.arrayBuffer()], { type });
  return new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.readAsDataURL(blob);
  });
}

const CSS = `
html, body { height: auto; }
body { display: block; overflow: visible; background-attachment: scroll; padding: 26px 22px 60px; }
.sc { gap: 18px; }
.rp-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px 24px; }
.rp-head h1 { margin: 0 0 4px; font-size: 25px; line-height: 1.25; }
.rp-head a { color: var(--accent); word-break: break-all; }
.rp-head p { margin: 2px 0 0; color: var(--muted); }
.rp-head img { height: 22px; margin-top: 7px; }
.rp-nav { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: baseline; }
.rp-nav a { color: var(--accent); font-weight: 600; }
.rp-part { scroll-margin-top: 12px; }
.rp-part > h2 { margin: 0 0 4px; font-size: 18px; }
.rp-part > .sc-note { margin-bottom: 14px; }
.rp-part .pf-limits { margin-top: 12px; }
.sc-detail-meta a { color: var(--accent); }
.rp-part h4 { margin: 16px 0 6px; font-size: 14px; }
.rp-part .sa-find:target, .rp-part .sa-passed li:target, .rp-part details:target, .rp-part article:target { box-shadow: 0 0 0 2px var(--accent); }
.rp-item { padding: 14px 0 4px; border-top: 1px solid var(--line); scroll-margin-top: 12px; }
.rp-item > h3 { margin: 0 0 6px; font-size: 15.5px; }
.rp-pages > summary { cursor: pointer; font-weight: 600; margin-top: 8px; }
.rp-file { display: inline-block; }
.rp-card { padding: 0; border: 1px solid var(--line-2); border-radius: 14px; }
.rp-card + .rp-card { margin-top: 12px; }
.rp-card > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; cursor: pointer; font-size: 15.5px; font-weight: 700; list-style: none; }
.rp-card > summary::-webkit-details-marker { display: none; }
.rp-card > summary::after { content: ''; width: 8px; height: 8px; margin: 0 4px 0 auto; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(45deg); }
.rp-card:not([open]) > summary::after { margin-left: 0; }
.rp-card[open] > summary::after { transform: translateY(3px) rotate(225deg); }
.rp-card[open] > summary { border-bottom: 1px solid var(--line); }
.rp-card > summary .ico { color: var(--accent); }
.rp-card > .pf-detail { padding: 14px 16px 16px; }
.rp-scores { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 8px 0 auto; }
.rp-score { --c: var(--muted); display: inline-flex; align-items: baseline; gap: 6px; padding: 3px 9px; border-radius: 8px; background: color-mix(in srgb, var(--c) 12%, transparent); font-size: 13px; }
.rp-score small { color: var(--muted); font-size: 11.5px; font-weight: 500; }
.rp-score b { color: var(--c); font-variant-numeric: tabular-nums; }
.rp-score.good { --c: #078a3c; }
.rp-score.avg { --c: #b45309; }
.rp-score.bad { --c: #cc1f1f; }
.rp-card[open] > summary .rp-scores { display: none; }
.rp-foot { color: var(--muted); font-size: 12px; text-align: center; }
a.sa-tab, a.sa-fact, a.sa-first-row, a.pf-issue, a.icon-btn { text-decoration: none; }
.sc-table tbody tr { cursor: default; }
.sc-table tbody tr[data-to] { cursor: pointer; }
.sc-table tbody tr[data-to]:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.sc-table tbody tr:not([data-to]):hover { background: none; }
.sc-table th { position: static; }
.rp-scroll { overflow-x: auto; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; }
@media print {
  body { background: #fff; padding: 0; }
  .rp-scroll { overflow: visible; }
  .sc-table { font-size: 11px; }
  .sc-table th, .sc-table td { padding-left: 4px; padding-right: 4px; }
  .sc-table th { font-size: 9.5px; letter-spacing: 0; }
  * { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  .sa-find > header, .link-row, tr, h2, h3, h4, h5 { break-inside: avoid; }
  h2, h3, h4, h5 { break-after: avoid; }
}
`;

/* A closed part must open before a link into it can scroll there; on paper everything is open.
 * The details of one page or measurement (.rp-item) come up in a dialog, as in the tool: its content
 * moves there and back again, so the links in it keep working and nothing is in the file twice. */
const SCRIPT = `
function show() { var x = document.getElementById(decodeURIComponent(location.hash.slice(1))); for (var d = x; d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true; if (x) x.scrollIntoView(); }
addEventListener('hashchange', show); show();
var modal = null;
function popup(item) {
  if (modal) modal.close();
  var head = item.firstElementChild, wasOpen = item.open;
  var box = document.createElement('dialog'), top = document.createElement('div'), body = document.createElement('div'), title = document.createElement('h3'), x = document.createElement('button');
  box.className = 'modal audit-modal bchk-modal'; top.className = 'modal-head'; body.className = 'modal-body'; x.className = 'icon-btn sm'; x.type = 'button';
  title.textContent = head.dataset.title || head.textContent; x.innerHTML = document.body.dataset.closeIcon; x.setAttribute('aria-label', document.body.dataset.close); box.setAttribute('aria-label', title.textContent);
  while (head.nextSibling) body.append(head.nextSibling);
  if (item.tagName === 'DETAILS') item.open = false;
  top.append(title, x); box.append(top, body); document.body.append(box);
  var closed = false, me = modal = { close: function () {
    if (closed) return; // the browser tells it again, by then another one may be open
    closed = true;
    if (modal === me) modal = null;
    while (body.firstChild) item.append(body.firstChild);
    if (item.tagName === 'DETAILS') item.open = wasOpen;
    if (box.open) box.close();
    box.remove();
  } };
  var close = me.close;
  x.onclick = close; box.addEventListener('cancel', close); box.addEventListener('close', close);
  box.addEventListener('click', function (e) { if (e.target === box) close(); });
  box.showModal(); body.scrollTop = 0;
}
function itemOf(id) { var x = document.getElementById(decodeURIComponent(id)); return x && x.classList.contains('rp-item') ? x : null; }
document.addEventListener('click', function (e) {
  var a = e.target.closest('a[href]'), row = e.target.closest('tr[data-to]');
  var to = a ? a.getAttribute('href') : row ? '#' + row.dataset.to : '';
  if (to.charAt(0) !== '#') return;
  var item = itemOf(to.slice(1));
  if (item) { e.preventDefault(); popup(item); }
  else if (a && modal) modal.close();
});
document.querySelectorAll('tr[data-to]').forEach(function (tr) {
  if (!itemOf(tr.dataset.to)) tr.removeAttribute('data-to');
  else if (!tr.querySelector('a[href]')) { tr.tabIndex = 0; tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tr.click(); } }); }
});
addEventListener('beforeprint', function () { if (modal) modal.close(); });
addEventListener('beforeprint', function () { document.querySelectorAll('details').forEach(function (d) { d.open = true; }); });
`;

/**
 * @param {{ kind: string, title: string, url: string, time: string, about?: string, top: Node[], parts: Node[] }} o
 *   top: what is seen first; parts: from reportPart(), each gets a link in the contents
 * @returns {Promise<string>} the name of the saved file
 */
export async function saveReport(o) {
  const html = await reportHtml(o);
  const name = `${safeName(`${o.kind}-${hostOf(o.url)}`)}-${stamp()}.html`;
  downloadBlob(new Blob([html], { type: 'text/html' }), name);
  return name;
}

export async function reportHtml({ title, url, time, about, top, parts }) {
  const [styles, font, logo] = await Promise.all([
    asText('styles.css'),
    dataUrl('fonts/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2', 'font/woff2'),
    dataUrl('assets/logo-webarq.svg', 'image/svg+xml'),
  ]);
  const doc = document.implementation.createHTMLDocument(`${title} · ${hostOf(url, url)}`);
  const root = doc.documentElement;
  root.lang = getLang();
  root.dataset.theme = 'light';
  const face = `@font-face { font-family: 'Plus Jakarta Sans Variable'; font-weight: 200 800; src: url(${font}) format('woff2'); }`;
  doc.head.prepend(el('meta', { httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:" }));
  doc.head.prepend(el('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1' }));
  const charset = el('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(charset);
  doc.head.append(el('style', { textContent: `${face}\n${styles}\n${CSS}` }));

  const site = /^https?:/.test(url) ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: url }) : url;
  const shown = parts.filter(Boolean);
  const main = el('main', { className: 'sc' }, [
    el('header', { className: 'rp-head' }, [
      el('div', {}, [el('h1', { textContent: title }), el('p', {}, [site]), el('p', { textContent: [`${t('rp.tested')}: ${time}`, about].filter(Boolean).join(' · ') })]),
      el('img', { src: logo, alt: 'WEBARQ' }),
    ]),
    ...top.filter(Boolean).flatMap(forReport),
    shown.length > 1 ? el('nav', { className: 'sc-card rp-nav' }, [el('strong', { textContent: t('rp.contents') }), ...shown.map((p) => el('a', { href: `#${p.id}`, textContent: p.querySelector('h2').textContent }))]) : null,
    ...shown.flatMap(forReport),
    el('p', { className: 'rp-foot', textContent: t('rp.by', { time: new Date().toLocaleString(getLang(), { dateStyle: 'long', timeStyle: 'short' }) }) }),
  ]);
  main.querySelectorAll('table').forEach((x) => {
    const wrap = el('div', { className: 'rp-scroll' });
    x.replaceWith(wrap);
    wrap.append(x);
  });
  main.querySelectorAll('[role="tab"], [role="tablist"], [aria-selected]').forEach((x) => ['role', 'aria-selected'].forEach((k) => x.removeAttribute(k)));
  Object.assign(doc.body.dataset, { closeIcon: CLOSE_ICON, close: t('rp.close') });
  doc.body.append(main, el('script', { textContent: SCRIPT }));
  return `<!DOCTYPE html>\n${root.outerHTML}`;
}
