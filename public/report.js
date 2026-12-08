/* One-click bug report: a screenshot of one device, annotated (arrow, box, pen, text), plus the
 * details a developer needs (URL, device, engine and version, user agent, console and network
 * errors of that device). Copy it as rich text (pastes with the image into Gmail, Docs, Jira…),
 * as Markdown, as an image, or download the PNG and a .md file. */

import { t, addStrings } from './i18n.js';
import { el, toast, openModal, downloadBlob, stamp, hostOf, safeName } from './dom.js';
import { conditionsLabel } from './conditions.js';

export const BUG_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="6" width="8" height="14" rx="4"/><path d="M12 10v10M8 13H4M20 13h-4M8 17l-3 2M16 17l3 2M8 9L5 7M16 9l3-2M10 6a2 2 0 0 1 4 0"/></svg>';

const COLORS = ['#ff2d55', '#ffb800', '#0081c3', '#00c271', '#111827'];
const TOOLS = {
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19L19 5M10 5h9v9"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="4" y="6" width="16" height="12" rx="1.5"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20c3-1 4-4 7-7l6-6a2 2 0 0 0-3-3l-6 6c-3 3-6 4-7 7z"/></svg>',
  text: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 6V4h14v2M12 4v16M9 20h6"/></svg>',
};
const UNDO_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>';

addStrings({
  en: {
    'report.paneButton': 'Report a bug on this device',
    'report.title': 'Bug report · {label}',
    'report.capturing': '{label}: capturing for the bug report…',
    'report.visible': 'Visible area',
    'report.full': 'Full page',
    'report.replaceConfirm': 'Switching the screenshot removes your annotations. Continue?',
    'report.tool.arrow': 'Arrow',
    'report.tool.box': 'Box',
    'report.tool.pen': 'Pen',
    'report.tool.text': 'Text (click on the image)',
    'report.undo': 'Undo',
    'report.clear': 'Clear all',
    'report.color': 'Colour',
    'report.textPh': 'Type, then Enter',
    'report.fTitle': 'Title',
    'report.fTitlePh': 'e.g. Menu overlaps the logo on iPhone',
    'report.fNotes': 'Notes',
    'report.notesTpl': 'Steps:\n1. \n\nExpected:\n\nActual:\n',
    'report.details': 'Details added automatically',
    'report.includeLogs': 'Console and network errors of this device',
    'report.infoStrip': 'Print URL and device under the image',
    'report.copyRich': 'Copy report',
    'report.copyRichTitle': 'Text and image together: paste into Gmail, Google Docs, Jira, ClickUp…',
    'report.copyMd': 'Copy Markdown',
    'report.copyImg': 'Copy image',
    'report.download': 'Download',
    'report.downloadTitle': 'PNG with annotations, plus the report as a .md file',
    'report.copied': 'Copied.',
    'report.noClipboard': 'Copying needs the tool on localhost or https. Use Download instead.',
    'report.copyFailed': 'Could not copy: {msg}',
    'report.k.url': 'URL',
    'report.k.page': 'Page title',
    'report.k.device': 'Device',
    'report.k.engine': 'Engine',
    'report.k.ua': 'Identifies as',
    'report.k.conditions': 'Conditions',
    'report.k.uaFull': 'User agent',
    'report.k.time': 'Time',
    'report.k.tool': 'Tested with',
    'report.portrait': 'portrait',
    'report.landscape': 'landscape',
    'report.toolName': 'WEBARQ QA Responsive Live (emulation, not a real device)',
    'report.console': 'Console errors',
    'report.network': 'Failed requests',
    'report.none': 'none',
    'report.more': '… and {n} more',
    'report.shot': 'Screenshot',
    'report.untitled': 'Bug on {page}',
  },
  id: {
    'report.paneButton': 'Laporkan bug di perangkat ini',
    'report.title': 'Laporan bug · {label}',
    'report.capturing': '{label}: mengambil gambar untuk laporan bug…',
    'report.visible': 'Area terlihat',
    'report.full': 'Halaman penuh',
    'report.replaceConfirm': 'Mengganti screenshot akan menghapus anotasi. Lanjutkan?',
    'report.tool.arrow': 'Panah',
    'report.tool.box': 'Kotak',
    'report.tool.pen': 'Pena',
    'report.tool.text': 'Teks (klik di gambar)',
    'report.undo': 'Urungkan',
    'report.clear': 'Hapus semua',
    'report.color': 'Warna',
    'report.textPh': 'Ketik, lalu Enter',
    'report.fTitle': 'Judul',
    'report.fTitlePh': 'mis. Menu menutupi logo di iPhone',
    'report.fNotes': 'Catatan',
    'report.notesTpl': 'Langkah:\n1. \n\nSeharusnya:\n\nYang terjadi:\n',
    'report.details': 'Detail yang ditambahkan otomatis',
    'report.includeLogs': 'Error console dan network perangkat ini',
    'report.infoStrip': 'Cetak URL dan perangkat di bawah gambar',
    'report.copyRich': 'Salin laporan',
    'report.copyRichTitle': 'Teks dan gambar sekaligus: tempel ke Gmail, Google Docs, Jira, ClickUp…',
    'report.copyMd': 'Salin Markdown',
    'report.copyImg': 'Salin gambar',
    'report.download': 'Unduh',
    'report.downloadTitle': 'PNG beserta anotasi, dan laporan sebagai file .md',
    'report.copied': 'Tersalin.',
    'report.noClipboard': 'Menyalin hanya bisa saat tool dibuka di localhost atau https. Pakai Unduh.',
    'report.copyFailed': 'Gagal menyalin: {msg}',
    'report.k.url': 'URL',
    'report.k.page': 'Judul halaman',
    'report.k.device': 'Perangkat',
    'report.k.engine': 'Engine',
    'report.k.ua': 'Mengaku sebagai',
    'report.k.conditions': 'Kondisi',
    'report.k.uaFull': 'User agent',
    'report.k.time': 'Waktu',
    'report.k.tool': 'Diuji dengan',
    'report.portrait': 'portrait',
    'report.landscape': 'landscape',
    'report.toolName': 'WEBARQ QA Responsive Live (emulasi, bukan perangkat asli)',
    'report.console': 'Error console',
    'report.network': 'Request gagal',
    'report.none': 'tidak ada',
    'report.more': '… dan {n} lainnya',
    'report.shot': 'Screenshot',
    'report.untitled': 'Bug di {page}',
  },
});

const MAX_LOG_LINES = 15;
let ctx = { logs: () => [], engineName: (e) => e, uaLabel: () => '', locale: () => undefined };
let open = null; // the report being edited

export function initReport(context) {
  ctx = { ...ctx, ...context };
}

/** Pane button: ask the device for a screenshot meant for the report. */
export function startReport(pane, fullPage = false) {
  if (!pane.viewport) return;
  pane.send({ t: 'screenshot', fullPage, purpose: 'report' });
  if (!open || open.pane !== pane) toast(t('report.capturing', { label: pane.label }), 'info');
}

/** The screenshot arrived: open the report, or swap the image of the one already open. */
export async function onReportShot(pane, msg) {
  const img = new Image();
  img.src = `data:image/png;base64,${msg.data}`;
  await img.decode();
  if (open && open.pane === pane) {
    open.img = img;
    open.fullPage = msg.fullPage;
    open.shapes = [];
    sizeCanvas();
    draw();
    renderMode();
    return;
  }
  open?.modal.close();
  openEditor(pane, msg, img);
}

/* ---------------- Details ---------------- */

function collectMeta(pane, msg) {
  const id = pane.identity || {};
  const vp = pane.viewport || { width: 0, height: 0 };
  const logs = ctx.logs().filter((e) => e.paneId === pane.id);
  return {
    url: msg.url || pane.currentUrl,
    page: msg.title || pane.title || '',
    label: pane.label,
    device: `${pane.label} · ${vp.width}×${vp.height} @${pane.dpr || 1}x · ${t(pane.landscape ? 'report.landscape' : 'report.portrait')}`,
    engine: ctx.engineName(pane.engine, pane.engineVersion),
    ua: [ctx.uaLabel(id), id.browser ? `${id.browser} ${id.browserVersion || ''}`.trim() : ''].filter(Boolean).join(' · '),
    uaFull: pane.userAgent || '',
    conditions: pane.conditions ? conditionsLabel(pane.conditions, { full: true }) : '',
    time: new Date(),
    console: logs.filter((e) => e.kind === 'console' && e.level === 'error'),
    network: logs.filter((e) => e.kind === 'net'),
  };
}

const timeText = (d) =>
  `${d.toLocaleString(ctx.locale(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })} (UTC${-d.getTimezoneOffset() >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(d.getTimezoneOffset()) / 60)).padStart(2, '0')}:${String(Math.abs(d.getTimezoneOffset()) % 60).padStart(2, '0')})`;

function detailRows(m) {
  return [
    ['report.k.url', m.url],
    ['report.k.page', m.page],
    ['report.k.device', m.device],
    ['report.k.engine', m.engine],
    ['report.k.ua', m.ua],
    ['report.k.conditions', m.conditions],
    ['report.k.uaFull', m.uaFull],
    ['report.k.time', timeText(m.time)],
    ['report.k.tool', t('report.toolName')],
  ].filter(([, v]) => v);
}

function logLines(entries) {
  const lines = entries.slice(-MAX_LOG_LINES).map((e) => `${e.text}${e.source ? ` (${e.source})` : ''}`.replace(/\s+/g, ' ').slice(0, 400));
  if (entries.length > MAX_LOG_LINES) lines.unshift(t('report.more', { n: entries.length - MAX_LOG_LINES }));
  return lines;
}

function reportTitle() {
  return open.titleInput.value.trim() || t('report.untitled', { page: open.meta.page || hostOf(open.meta.url) });
}

function fileBase() {
  const vp = open.pane.viewport || { width: 0, height: 0 };
  return safeName(`bug_${hostOf(open.meta.url)}_${open.meta.label}_${vp.width}x${vp.height}_${stamp(open.meta.time)}`);
}

function markdown(imageName) {
  const m = open.meta;
  const notes = open.notesInput.value.trim();
  const esc = (s) => String(s).replace(/\|/g, '\\|');
  const rows = detailRows(m).map(([k, v]) => `| ${t(k)} | ${k === 'report.k.uaFull' ? `\`${v}\`` : esc(v)} |`);
  const out = [`## ${reportTitle()}`, ''];
  if (notes && notes !== t('report.notesTpl').trim()) out.push(notes, '');
  out.push('| | |', '|---|---|', ...rows, '');
  if (open.includeLogs.checked) {
    for (const [key, list] of [['report.console', m.console], ['report.network', m.network]]) {
      out.push(`**${t(key)} (${list.length})**`);
      if (list.length) out.push('```', ...logLines(list), '```');
      else out.push(`_${t('report.none')}_`);
      out.push('');
    }
  }
  if (imageName) out.push(`${t('report.shot')}: ${imageName}`);
  return out.join('\n').trim() + '\n';
}

function richHtml(dataUrl) {
  const m = open.meta;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const notes = open.notesInput.value.trim();
  const cell = 'style="border:1px solid #d6e2f0;padding:4px 8px;text-align:left;vertical-align:top"';
  const rows = detailRows(m)
    .map(([k, v]) => `<tr><th ${cell}>${esc(t(k))}</th><td ${cell}>${k === 'report.k.url' ? `<a href="${esc(v)}">${esc(v)}</a>` : k === 'report.k.uaFull' ? `<code>${esc(v)}</code>` : esc(v)}</td></tr>`)
    .join('');
  let logs = '';
  if (open.includeLogs.checked) {
    for (const [key, list] of [['report.console', m.console], ['report.network', m.network]]) {
      logs += `<p><b>${esc(t(key))} (${list.length})</b></p>`;
      logs += list.length ? `<pre style="background:#f4f8fc;padding:8px;white-space:pre-wrap">${esc(logLines(list).join('\n'))}</pre>` : `<p><i>${esc(t('report.none'))}</i></p>`;
    }
  }
  const showNotes = notes && notes !== t('report.notesTpl').trim();
  return `<h3>${esc(reportTitle())}</h3>${showNotes ? `<p>${esc(notes).replace(/\n/g, '<br>')}</p>` : ''}<table style="border-collapse:collapse;font-size:13px">${rows}</table>${logs}<p><img src="${dataUrl}" alt="${esc(t('report.shot'))}" style="max-width:100%;border:1px solid #d6e2f0"></p>`;
}

/* ---------------- Editor ---------------- */

function openEditor(pane, msg, img) {
  const meta = collectMeta(pane, msg);
  const modal = openModal({ title: t('report.title', { label: pane.label }), className: 'report-modal', onClose: () => (open = null) });
  open = { pane, modal, img, meta, fullPage: msg.fullPage, shapes: [], tool: 'arrow', color: COLORS[0], drawing: null };

  /* Toolbar */
  const toolBtns = Object.keys(TOOLS).map((tool) => {
    const b = el('button', { type: 'button', className: 'icon-btn sm rt-tool', innerHTML: TOOLS[tool], title: t(`report.tool.${tool}`) });
    b.setAttribute('aria-label', t(`report.tool.${tool}`));
    b.dataset.tool = tool;
    b.addEventListener('click', () => {
      commitText();
      open.tool = tool;
      renderTools();
    });
    return b;
  });
  const colorBtns = COLORS.map((c) => {
    const b = el('button', { type: 'button', className: 'rt-color', title: `${t('report.color')} ${c}` });
    b.style.setProperty('--c', c);
    b.dataset.color = c;
    b.addEventListener('click', () => {
      open.color = c;
      renderTools();
    });
    return b;
  });
  const undo = el('button', { type: 'button', className: 'icon-btn sm', innerHTML: UNDO_ICON, title: t('report.undo') });
  undo.addEventListener('click', () => {
    open.shapes.pop();
    draw();
  });
  const clear = el('button', { type: 'button', className: 'btn small ghost', textContent: t('report.clear') });
  clear.addEventListener('click', () => {
    open.shapes = [];
    draw();
  });
  const modeVisible = el('button', { type: 'button', textContent: t('report.visible') });
  const modeFull = el('button', { type: 'button', textContent: t('report.full') });
  const switchMode = (full) => {
    if (open.fullPage === full) return;
    if (open.shapes.length && !confirm(t('report.replaceConfirm'))) return;
    startReport(pane, full);
  };
  modeVisible.addEventListener('click', () => switchMode(false));
  modeFull.addEventListener('click', () => switchMode(true));
  const toolbar = el('div', { className: 'rt-bar' }, [
    el('div', { className: 'seg' }, [modeVisible, modeFull]),
    el('span', { className: 'rt-sep' }),
    ...toolBtns,
    el('span', { className: 'rt-sep' }),
    ...colorBtns,
    el('span', { className: 'rt-sep' }),
    undo,
    clear,
  ]);

  /* Canvas */
  const canvas = el('canvas', { className: 'rt-canvas' });
  const stage = el('div', { className: 'rt-stage' }, canvas);
  open.canvas = canvas;
  open.stage = stage;
  open.ctx = canvas.getContext('2d');
  bindDrawing(canvas);

  /* Form */
  const titleInput = el('input', { type: 'text', placeholder: t('report.fTitlePh') });
  const notesInput = el('textarea', { rows: 7, value: t('report.notesTpl') });
  const includeLogs = el('input', { type: 'checkbox', checked: true });
  const infoStrip = el('input', { type: 'checkbox', checked: true });
  Object.assign(open, { titleInput, notesInput, includeLogs, infoStrip, modeVisible, modeFull, toolBtns, colorBtns });
  for (const input of [titleInput, notesInput]) input.addEventListener('keydown', (e) => e.stopPropagation());

  const details = el(
    'dl',
    { className: 'rt-details' },
    detailRows(meta).flatMap(([k, v]) => [el('dt', { textContent: t(k) }), el('dd', { textContent: v, title: v })]),
  );
  const counts = el('p', { className: 'rt-counts' }, [
    el('span', { className: meta.console.length ? 'bad' : '', textContent: `${t('report.console')}: ${meta.console.length}` }),
    el('span', { className: meta.network.length ? 'bad' : '', textContent: `${t('report.network')}: ${meta.network.length}` }),
  ]);

  const copyRich = el('button', { type: 'button', className: 'btn primary', textContent: t('report.copyRich'), title: t('report.copyRichTitle') });
  const copyMd = el('button', { type: 'button', className: 'btn', textContent: t('report.copyMd') });
  const copyImg = el('button', { type: 'button', className: 'btn', textContent: t('report.copyImg') });
  const dl = el('button', { type: 'button', className: 'btn', textContent: t('report.download'), title: t('report.downloadTitle') });
  copyRich.addEventListener('click', () => copy('rich'));
  copyMd.addEventListener('click', () => copy('md'));
  copyImg.addEventListener('click', () => copy('img'));
  dl.addEventListener('click', downloadAll);

  const side = el('div', { className: 'rt-side' }, [
    el('label', { className: 'field' }, [el('span', { textContent: t('report.fTitle') }), titleInput]),
    el('label', { className: 'field' }, [el('span', { textContent: t('report.fNotes') }), notesInput]),
    el('h5', { textContent: t('report.details') }),
    details,
    counts,
    el('label', { className: 'toggle' }, [includeLogs, el('span', { textContent: t('report.includeLogs') })]),
    el('label', { className: 'toggle' }, [infoStrip, el('span', { textContent: t('report.infoStrip') })]),
    el('div', { className: 'rt-actions' }, [copyRich, copyMd, copyImg, dl]),
  ]);

  modal.body.replaceChildren(el('div', { className: 'rt-layout' }, [el('div', { className: 'rt-main' }, [toolbar, stage]), side]));
  sizeCanvas();
  draw();
  renderTools();
  renderMode();
  requestAnimationFrame(() => titleInput.focus());
}

function renderTools() {
  for (const b of open.toolBtns) b.classList.toggle('on', b.dataset.tool === open.tool);
  for (const b of open.colorBtns) b.classList.toggle('on', b.dataset.color === open.color);
  open.canvas.dataset.tool = open.tool;
}

function renderMode() {
  open.modeVisible.classList.toggle('on', !open.fullPage);
  open.modeFull.classList.toggle('on', Boolean(open.fullPage));
  // The visible area fits the editor; a full page keeps the width and scrolls.
  open.canvas.classList.toggle('fit', !open.fullPage);
}

function sizeCanvas() {
  open.canvas.width = open.img.naturalWidth;
  open.canvas.height = open.img.naturalHeight;
  // Lines and text scale with the image so they look the same on a phone (3x) or a desktop shot.
  open.lw = Math.max(3, Math.round(Math.min(open.img.naturalWidth, 1800) / 170));
}

/* ---------- Drawing ---------- */

function toImage(e) {
  const r = open.canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * open.canvas.width, y: ((e.clientY - r.top) / r.height) * open.canvas.height };
}

function bindDrawing(canvas) {
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const p = toImage(e);
    if (open.tool === 'text') {
      e.preventDefault(); // keep the mouse-down from taking focus away from the new text field
      return placeText(e, p);
    }
    commitText();
    canvas.setPointerCapture(e.pointerId);
    open.drawing = { type: open.tool, color: open.color, w: open.lw, points: [p], x1: p.x, y1: p.y, x2: p.x, y2: p.y };
  });
  canvas.addEventListener('pointermove', (e) => {
    const d = open?.drawing;
    if (!d) return;
    const p = toImage(e);
    if (d.type === 'pen') d.points.push(p);
    d.x2 = p.x;
    d.y2 = p.y;
    draw();
  });
  const end = () => {
    const d = open?.drawing;
    if (!d) return;
    open.drawing = null;
    const tiny = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) < d.w * 2 && d.points.length < 3;
    if (!tiny) open.shapes.push(d);
    draw();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

function placeText(e, p) {
  commitText();
  const r = open.stage.getBoundingClientRect();
  const input = el('input', { type: 'text', className: 'rt-text-input', placeholder: t('report.textPh') });
  input.style.left = `${e.clientX - r.left + open.stage.scrollLeft}px`;
  input.style.top = `${e.clientY - r.top + open.stage.scrollTop}px`;
  input.style.color = open.color;
  open.stage.append(input);
  open.textEdit = { input, x: p.x, y: p.y, color: open.color };
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') commitText();
    if (ev.key === 'Escape') {
      ev.preventDefault();
      input.remove();
      open.textEdit = null;
    }
  });
  input.addEventListener('blur', () => setTimeout(commitText, 0));
  input.focus({ preventScroll: true });
}

function commitText() {
  const te = open?.textEdit;
  if (!te) return;
  open.textEdit = null;
  const text = te.input.value.trim();
  te.input.remove();
  if (text) {
    open.shapes.push({ type: 'text', color: te.color, w: open.lw, x1: te.x, y1: te.y, text });
    draw();
  }
}

function drawShape(g, s) {
  g.save();
  g.strokeStyle = s.color;
  g.fillStyle = s.color;
  g.lineWidth = s.w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // A light halo keeps marks readable on dark and on busy backgrounds.
  g.shadowColor = 'rgba(255,255,255,0.9)';
  g.shadowBlur = s.w * 1.2;
  if (s.type === 'box') {
    g.strokeRect(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1));
  } else if (s.type === 'arrow') {
    const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
    const head = s.w * 5;
    g.beginPath();
    g.moveTo(s.x1, s.y1);
    g.lineTo(s.x2 - Math.cos(ang) * head * 0.6, s.y2 - Math.sin(ang) * head * 0.6);
    g.stroke();
    g.beginPath();
    g.moveTo(s.x2, s.y2);
    g.lineTo(s.x2 - head * Math.cos(ang - Math.PI / 7), s.y2 - head * Math.sin(ang - Math.PI / 7));
    g.lineTo(s.x2 - head * Math.cos(ang + Math.PI / 7), s.y2 - head * Math.sin(ang + Math.PI / 7));
    g.closePath();
    g.fill();
  } else if (s.type === 'pen') {
    g.beginPath();
    s.points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.stroke();
  } else if (s.type === 'text') {
    const size = s.w * 5;
    g.font = `700 ${size}px 'Plus Jakarta Sans Variable', system-ui, sans-serif`;
    g.textBaseline = 'top';
    g.shadowBlur = 0;
    g.lineWidth = Math.max(3, s.w * 1.1);
    g.strokeStyle = '#fff';
    g.strokeText(s.text, s.x1, s.y1);
    g.fillText(s.text, s.x1, s.y1);
  }
  g.restore();
}

function draw() {
  const g = open.ctx;
  g.clearRect(0, 0, open.canvas.width, open.canvas.height);
  g.drawImage(open.img, 0, 0);
  for (const s of open.shapes) drawShape(g, s);
  if (open.drawing) drawShape(g, open.drawing);
}

/* ---------- Export ---------- */

/** The annotated image, optionally with a band underneath that says what and where it is. */
function exportCanvas() {
  const w = open.canvas.width;
  const h = open.canvas.height;
  const lines = open.infoStrip.checked
    ? [open.meta.url, `${open.meta.device} · ${open.meta.engine}${open.meta.ua ? ` · ${open.meta.ua}` : ''}`, timeText(open.meta.time)]
    : [];
  const font = Math.max(12, Math.round(w / 70));
  const pad = Math.round(font * 0.8);
  const band = lines.length ? pad * 2 + lines.length * font * 1.4 : 0;
  const out = el('canvas', { width: w, height: Math.round(h + band) });
  const g = out.getContext('2d');
  g.drawImage(open.canvas, 0, 0);
  if (band) {
    g.fillStyle = '#00123a';
    g.fillRect(0, h, w, band);
    g.fillStyle = '#eef4ff';
    g.textBaseline = 'top';
    lines.forEach((line, i) => {
      g.font = `${i === 0 ? 700 : 500} ${font}px 'Plus Jakarta Sans Variable', system-ui, sans-serif`;
      let text = line;
      while (g.measureText(text).width > w - pad * 2 && text.length > 10) text = `${text.slice(0, -2)}…`;
      g.fillText(text, pad, h + pad + i * font * 1.4);
    });
  }
  return out;
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

async function copy(kind) {
  commitText();
  if (!navigator.clipboard || !window.isSecureContext) return toast(t('report.noClipboard'));
  try {
    if (kind === 'md') {
      await navigator.clipboard.writeText(markdown());
    } else if (kind === 'img') {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(exportCanvas()) })]);
    } else {
      const canvas = exportCanvas();
      const html = richHtml(canvas.toDataURL('image/png'));
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([markdown()], { type: 'text/plain' }),
        }),
      ]);
    }
    toast(t('report.copied'), 'info');
  } catch (err) {
    toast(t('report.copyFailed', { msg: err.message }));
  }
}

async function downloadAll() {
  commitText();
  const base = fileBase();
  const png = await toBlob(exportCanvas());
  downloadBlob(png, `${base}.png`);
  // Two downloads from one click: some browsers ask once to allow it.
  setTimeout(() => downloadBlob(new Blob([markdown(`${base}.png`)], { type: 'text/markdown' }), `${base}.md`), 300);
}

