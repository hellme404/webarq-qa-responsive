/* Inspect mode for one pane: hover shows the element's box model (margin / border / padding /
 * content, like DevTools), its size, font and colours; a click pins an element, and hovering another
 * one then shows the distances between them. Rulers run along the top and left edge, and the site's
 * CSS breakpoints are listed with the ones active at this width highlighted.
 * While inspecting, clicks go to the inspector, not to the page; the wheel still scrolls. */

import { t, addStrings } from './i18n.js';
import { $, el } from './dom.js';

addStrings({
  en: {
    'inspect.paneButton': 'Inspect: sizes, spacing, fonts and breakpoints (Esc to stop)',
    'inspect.hint': 'Hover an element. Click to pin it, then hover another to measure the distance. Esc stops.',
    'inspect.breakpoints': 'Breakpoints',
    'inspect.bpLoading': 'reading the CSS…',
    'inspect.bpNone': 'no width media queries found',
    'inspect.bpFailed': 'could not read the CSS',
    'inspect.bpTitle': '{w}px · min-width ×{min} · max-width ×{max}. Highlighted = active at this width ({vw}px). Click to open a custom device at this width.',
    'inspect.bpSkipped': '+{n} stylesheets not read',
    'inspect.pinned': 'Pinned',
    'inspect.unpin': 'Unpin',
    'inspect.margin': 'margin',
    'inspect.padding': 'padding',
    'inspect.border': 'border',
  },
  id: {
    'inspect.paneButton': 'Inspect: ukuran, jarak, font, dan breakpoint (Esc untuk berhenti)',
    'inspect.hint': 'Arahkan kursor ke elemen. Klik untuk pin, lalu arahkan ke elemen lain untuk mengukur jarak. Esc berhenti.',
    'inspect.breakpoints': 'Breakpoint',
    'inspect.bpLoading': 'membaca CSS…',
    'inspect.bpNone': 'tidak ada media query lebar',
    'inspect.bpFailed': 'CSS tidak bisa dibaca',
    'inspect.bpTitle': '{w}px · min-width ×{min} · max-width ×{max}. Disorot = aktif di lebar ini ({vw}px). Klik untuk membuka perangkat custom selebar ini.',
    'inspect.bpSkipped': '+{n} stylesheet tidak dibaca',
    'inspect.pinned': 'Di-pin',
    'inspect.unpin': 'Lepas pin',
    'inspect.margin': 'margin',
    'inspect.padding': 'padding',
    'inspect.border': 'border',
  },
});

export const INSPECT_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><path d="M10 10l7 3-3 1-1 3z"/></svg>';

const COLORS = {
  margin: 'rgba(246, 178, 107, 0.55)',
  border: 'rgba(255, 229, 153, 0.7)',
  padding: 'rgba(147, 196, 125, 0.55)',
  content: 'rgba(111, 168, 220, 0.55)',
  pin: '#e11d48',
  measure: '#e11d48',
  ruler: 'rgba(15, 23, 42, 0.82)',
  rulerText: '#e2e8f0',
};
const RULER = 16; // ruler band thickness, screen px

let openCustom = null; // set by app.js: (width) => open a custom device

export function initInspect({ onCustomWidth }) {
  openCustom = onCustomWidth;
}

/** Wire one pane. Listeners sit on .screen in the capture phase, ahead of the canvas's own input. */
export function attachInspect(pane) {
  const screen = $('.screen', pane.node);
  const layer = el('canvas', { className: 'insp-layer', ariaHidden: 'true' });
  screen.append(layer);
  const info = el('div', { className: 'insp-info', hidden: true });
  $('.pane-url', pane.node).after(info);
  pane.insp = { on: false, layer, info, hover: null, pin: null, pt: null, bps: null, queued: null };

  let raf = 0;
  const sendHover = () => {
    raf = 0;
    const q = pane.insp.queued;
    pane.insp.queued = null;
    if (q) pane.send({ t: 'inspect', ...q });
  };
  const queue = (pt, pin) => {
    pane.insp.pt = pt;
    if (pin) {
      // A click is sent at once with its own point; a pending hover is no longer needed.
      pane.insp.queued = null;
      pane.send({ t: 'inspect', ...pt, pin });
      return;
    }
    pane.insp.queued = pt;
    if (!raf) raf = requestAnimationFrame(sendHover);
  };
  const inCanvas = (e) => e.target === pane.canvas || e.target === layer;
  const swallow = (e) => {
    if (!pane.insp.on || !inCanvas(e)) return false;
    e.stopPropagation();
    e.preventDefault();
    return true;
  };
  screen.addEventListener('pointermove', (e) => swallow(e) && pane.viewport && queue(pane.toViewport(e)), true);
  screen.addEventListener('pointerdown', (e) => swallow(e) && pane.viewport && queue(pane.toViewport(e), 'toggle'), true);
  screen.addEventListener('pointerup', swallow, true);
  screen.addEventListener('click', swallow, true);
  screen.addEventListener('contextmenu', swallow, true);
  screen.addEventListener('pointerleave', () => {
    if (!pane.insp.on) return;
    pane.insp.hover = null;
    pane.insp.pt = null;
    draw(pane);
  });
}

export function isInspecting(pane) {
  return Boolean(pane.insp?.on);
}

export function toggleInspect(pane, force) {
  const s = pane.insp;
  s.on = force ?? !s.on;
  pane.node.classList.toggle('inspecting', s.on);
  $('.act-inspect', pane.node)?.setAttribute('aria-pressed', String(s.on));
  s.info.hidden = !s.on;
  if (s.on) {
    s.bps = null;
    pane.send({ t: 'breakpoints' });
    pane.canvas.focus({ preventScroll: true });
  } else {
    s.hover = null;
    if (s.pin) pane.send({ t: 'inspect', x: 0, y: 0, pin: 'clear' });
    s.pin = null;
  }
  renderInfo(pane);
  // The info box changes the pane's height: fit the device again (two passes, like relayout()).
  pane.layout();
  pane.layout();
}

/** Messages from the server for this pane. Returns true when handled. */
export function onInspectMessage(pane, msg) {
  const s = pane.insp;
  if (!s) return false;
  if (msg.t === 'inspect') {
    if (!s.on) return true;
    s.hover = s.pt ? msg.el : null;
    s.pin = msg.pin;
    renderInfo(pane);
    draw(pane);
    return true;
  }
  if (msg.t === 'breakpoints') {
    s.bps = msg;
    renderInfo(pane);
    return true;
  }
  return false;
}

/** The page scrolled or changed: element rects moved, so ask again for the same point. */
export function refreshInspect(pane, { breakpoints = false } = {}) {
  const s = pane.insp;
  if (!s?.on) return;
  if (breakpoints) {
    s.bps = null;
    pane.send({ t: 'breakpoints' });
    renderInfo(pane);
  }
  pane.send({ t: 'inspect', ...(s.pt || { x: 0, y: 0 }) });
}

/** Re-render the info box after a language switch. */
export function renderInspectTexts(pane) {
  if (pane.insp?.on) renderInfo(pane);
}

/** Keep the overlay on top of the canvas after a zoom / layout change. */
export function layoutInspect(pane) {
  if (pane.insp?.on) draw(pane);
}

/* ------------------------------------------------------------------ */

const fmt = (n) => (Math.round(n * 10) / 10).toString();
const label = (d) => `${d.tag}${d.id ? `#${d.id}` : ''}${d.classes.map((c) => `.${c}`).join('')}${d.moreClasses ? '…' : ''}`;
const sidesText = (v) => (v.every((n) => n === v[0]) ? fmt(v[0]) : v.map(fmt).join(' '));

function swatch(color) {
  return el('i', { className: 'insp-swatch', style: `background:${color}` });
}

function describeRows(d) {
  const rows = [
    el('div', { className: 'insp-title' }, [
      el('code', { textContent: label(d) }),
      el('span', { className: 'insp-size', textContent: `${fmt(d.rect.w)} × ${fmt(d.rect.h)}` }),
    ]),
    el('div', { className: 'insp-row' }, [
      el('span', { textContent: `${d.font.size} · ${d.font.weight} · ${d.font.family}` }),
      el('span', { textContent: `lh ${d.font.lineHeight}` }),
      el('span', {}, [swatch(d.color), d.color]),
      /rgba\(\d+, \d+, \d+, 0\)|transparent/.test(d.background) ? null : el('span', {}, [swatch(d.background), d.background]),
    ]),
    el('div', { className: 'insp-row muted' }, [
      el('span', { textContent: `${t('inspect.margin')} ${sidesText(d.margin)}` }),
      el('span', { textContent: `${t('inspect.padding')} ${sidesText(d.padding)}` }),
      d.border.some(Boolean) ? el('span', { textContent: `${t('inspect.border')} ${sidesText(d.border)}` }) : null,
      el('span', { textContent: `${d.display}${d.position !== 'static' ? ` · ${d.position}` : ''}` }),
    ]),
  ];
  return rows;
}

function renderInfo(pane) {
  const s = pane.insp;
  if (!s.on) return;
  const parts = [];
  const shown = s.hover || s.pin;
  if (shown) parts.push(...describeRows(shown));
  else parts.push(el('div', { className: 'insp-row muted', textContent: t('inspect.hint') }));
  if (s.pin) {
    parts.push(
      el('div', { className: 'insp-row insp-pinrow' }, [
        el('span', { className: 'insp-pin-tag', textContent: t('inspect.pinned') }),
        el('code', { textContent: label(s.pin) }),
        el('button', {
          className: 'link-btn',
          type: 'button',
          textContent: t('inspect.unpin'),
          onclick: () => pane.send({ t: 'inspect', ...(s.pt || { x: 0, y: 0 }), pin: 'clear' }),
        }),
      ]),
    );
  }
  parts.push(breakpointRow(pane));
  s.info.replaceChildren(...parts.filter(Boolean));
}

function breakpointRow(pane) {
  const b = pane.insp.bps;
  const head = el('span', { className: 'insp-bp-head', textContent: t('inspect.breakpoints') });
  if (!b) return el('div', { className: 'insp-bps' }, [head, el('span', { className: 'muted', textContent: t('inspect.bpLoading') })]);
  if (b.failed) return el('div', { className: 'insp-bps' }, [head, el('span', { className: 'muted', textContent: t('inspect.bpFailed') })]);
  if (!b.points.length) return el('div', { className: 'insp-bps' }, [head, el('span', { className: 'muted', textContent: t('inspect.bpNone') })]);
  const vw = b.width;
  const chips = b.points.map((p) => {
    // A min-width query is on at or above it, a max-width one at or below it.
    const active = (p.min && vw >= p.width) || (p.max && vw <= p.width);
    return el('button', {
      type: 'button',
      className: `insp-bp${active ? ' on' : ''}`,
      textContent: `${p.min && !p.max ? '≥' : p.max && !p.min ? '≤' : ''}${p.width}`,
      title: t('inspect.bpTitle', { w: p.width, min: p.min, max: p.max, vw }),
      onclick: () => openCustom?.(Math.round(p.width)),
    });
  });
  return el('div', { className: 'insp-bps' }, [head, ...chips, b.skipped ? el('span', { className: 'muted', textContent: t('inspect.bpSkipped', { n: b.skipped }) }) : null]);
}

/* ---------- Overlay drawing ---------- */

function draw(pane) {
  const s = pane.insp;
  const { layer, canvas } = { layer: s.layer, canvas: pane.canvas };
  if (!s.on || !pane.viewport) {
    layer.hidden = true;
    return;
  }
  layer.hidden = false;
  const w = canvas.offsetWidth;
  const h = canvas.offsetHeight;
  const dpr = window.devicePixelRatio || 1;
  Object.assign(layer.style, { left: `${canvas.offsetLeft}px`, top: `${canvas.offsetTop}px`, width: `${w}px`, height: `${h}px` });
  if (layer.width !== Math.round(w * dpr) || layer.height !== Math.round(h * dpr)) {
    layer.width = Math.round(w * dpr);
    layer.height = Math.round(h * dpr);
  }
  const ctx = layer.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const k = w / pane.viewport.width; // viewport px → screen px

  if (s.hover) boxModel(ctx, s.hover, k);
  if (s.pin) {
    const r = s.pin.rect;
    ctx.save();
    ctx.strokeStyle = COLORS.pin;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(r.x * k, r.y * k, r.w * k, r.h * k);
    ctx.restore();
  }
  if (s.pin && s.hover) measure(ctx, s.pin.rect, s.hover.rect, k);
  if (s.hover) sizeTag(ctx, s.hover, k, w, h);
  rulers(ctx, pane, k, w, h);
}

function boxModel(ctx, d, k) {
  const { x, y, w, h } = d.rect;
  const [mt, mr, mb, ml] = d.margin;
  const [bt, br, bb, bl] = d.border;
  const [pt, pr, pb, pl] = d.padding;
  const ring = (outer, inner, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.rect(outer.x * k, outer.y * k, outer.w * k, outer.h * k);
    ctx.rect(inner.x * k, inner.y * k, inner.w * k, inner.h * k);
    ctx.fill('evenodd');
  };
  const border = { x, y, w, h };
  const margin = { x: x - Math.max(0, ml), y: y - Math.max(0, mt), w: w + Math.max(0, ml) + Math.max(0, mr), h: h + Math.max(0, mt) + Math.max(0, mb) };
  const padding = { x: x + bl, y: y + bt, w: Math.max(0, w - bl - br), h: Math.max(0, h - bt - bb) };
  const content = { x: padding.x + pl, y: padding.y + pt, w: Math.max(0, padding.w - pl - pr), h: Math.max(0, padding.h - pt - pb) };
  ring(margin, border, COLORS.margin);
  ring(border, padding, COLORS.border);
  ring(padding, content, COLORS.padding);
  ctx.fillStyle = COLORS.content;
  ctx.fillRect(content.x * k, content.y * k, content.w * k, content.h * k);
}

function pill(ctx, text, x, y, bg, fg = '#fff', align = 'left') {
  ctx.font = '600 11px system-ui, sans-serif';
  const tw = ctx.measureText(text).width + 10;
  const bx = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(bx, y, tw, 18, 4);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 5, y + 9.5);
  return tw;
}

function sizeTag(ctx, d, k, w, h) {
  const text = `${label(d)}  ${fmt(d.rect.w)} × ${fmt(d.rect.h)}`;
  ctx.font = '600 11px system-ui, sans-serif';
  const tw = Math.min(ctx.measureText(text).width + 10, w - RULER - 4);
  let x = Math.max(RULER + 2, Math.min(d.rect.x * k, w - tw - 2));
  let y = d.rect.y * k - 22;
  if (y < RULER + 2) y = Math.min(h - 20, (d.rect.y + d.rect.h) * k + 4);
  pill(ctx, text.length > 70 ? `${text.slice(0, 68)}…` : text, x, y, 'rgba(15, 23, 42, 0.9)');
}

/** Distances between two boxes (Figma-style): gaps when apart, insets when one is inside the other. */
function measure(ctx, a, b, k) {
  const A = { l: a.x, t: a.y, r: a.x + a.w, b: a.y + a.h };
  const B = { l: b.x, t: b.y, r: b.x + b.w, b: b.y + b.h };
  const lines = [];
  const inside = (o, i) => i.l >= o.l && i.r <= o.r && i.t >= o.t && i.b <= o.b;
  if (inside(A, B) || inside(B, A)) {
    const [o, i] = inside(A, B) ? [A, B] : [B, A];
    const cy = (i.t + i.b) / 2;
    const cx = (i.l + i.r) / 2;
    lines.push([o.l, cy, i.l, cy], [i.r, cy, o.r, cy], [cx, o.t, cx, i.t], [cx, i.b, cx, o.b]);
  } else {
    // Horizontal gap
    const midY = (Math.max(A.t, B.t) + Math.min(A.b, B.b)) / 2;
    const y = Math.max(A.t, B.t) <= Math.min(A.b, B.b) ? midY : (B.t + B.b) / 2;
    if (B.l >= A.r) lines.push([A.r, y, B.l, y]);
    else if (A.l >= B.r) lines.push([B.r, y, A.l, y]);
    // Vertical gap
    const midX = (Math.max(A.l, B.l) + Math.min(A.r, B.r)) / 2;
    const x = Math.max(A.l, B.l) <= Math.min(A.r, B.r) ? midX : (B.l + B.r) / 2;
    if (B.t >= A.b) lines.push([x, A.b, x, B.t]);
    else if (A.t >= B.b) lines.push([x, B.b, x, A.t]);
  }
  ctx.save();
  ctx.strokeStyle = COLORS.measure;
  ctx.lineWidth = 1.5;
  for (const [x1, y1, x2, y2] of lines) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    if (dist < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(x1 * k, y1 * k);
    ctx.lineTo(x2 * k, y2 * k);
    ctx.stroke();
    // end caps
    const vertical = x1 === x2;
    ctx.beginPath();
    for (const [px, py] of [[x1, y1], [x2, y2]]) {
      if (vertical) { ctx.moveTo(px * k - 4, py * k); ctx.lineTo(px * k + 4, py * k); }
      else { ctx.moveTo(px * k, py * k - 4); ctx.lineTo(px * k, py * k + 4); }
    }
    ctx.stroke();
    pill(ctx, fmt(dist), ((x1 + x2) / 2) * k, ((y1 + y2) / 2) * k - 9, COLORS.measure, '#fff', 'center');
  }
  ctx.restore();
}

function rulers(ctx, pane, k, w, h) {
  ctx.save();
  ctx.fillStyle = COLORS.ruler;
  ctx.fillRect(0, 0, w, RULER);
  ctx.fillRect(0, RULER, RULER, h - RULER);
  ctx.strokeStyle = COLORS.rulerText;
  ctx.fillStyle = COLORS.rulerText;
  ctx.lineWidth = 1;
  ctx.font = '9px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  // Pick a step so labels are at least ~50 screen px apart.
  const steps = [10, 20, 50, 100, 200, 500];
  const major = steps.find((s) => s * k >= 50) || 1000;
  const minor = major / (major === 20 || major === 200 ? 4 : 5);
  ctx.beginPath();
  for (let v = 0; v * k <= w; v += minor) {
    const x = Math.round(v * k) + 0.5;
    const isMajor = v % major === 0;
    ctx.moveTo(x, RULER);
    ctx.lineTo(x, isMajor ? 2 : RULER - 4);
    if (isMajor && v) ctx.fillText(String(v), x + 2, 2);
  }
  for (let v = 0; v * k <= h; v += minor) {
    const y = Math.round(v * k) + 0.5;
    const isMajor = v % major === 0;
    ctx.moveTo(RULER, y);
    ctx.lineTo(isMajor ? 2 : RULER - 4, y);
    if (isMajor && v) {
      ctx.save();
      ctx.translate(2, y + 2);
      ctx.rotate(Math.PI / 2);
      ctx.fillText(String(v), 0, -11);
      ctx.restore();
    }
  }
  ctx.stroke();
  // Pointer position on both rulers, and the element's extent.
  const s = pane.insp;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
  if (s.hover) {
    const r = s.hover.rect;
    ctx.fillRect(r.x * k, 0, r.w * k, RULER);
    ctx.fillRect(0, r.y * k, RULER, r.h * k);
  }
  if (s.pt) {
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(s.pt.x * k - 0.5, 0, 1.5, RULER);
    ctx.fillRect(0, s.pt.y * k - 0.5, RULER, 1.5);
    pill(ctx, `${Math.round(s.pt.x)}, ${Math.round(s.pt.y)}`, w - 4, h - 22, 'rgba(15, 23, 42, 0.85)', '#fff', 'right');
  }
  ctx.restore();
}
