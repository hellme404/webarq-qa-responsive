/* Inspect mode: what is under the pointer (box model, font, colours), a pinned element to measure
 * distances from, and the site's CSS breakpoints. Everything runs in the page with page.evaluate,
 * so it works the same in Chromium, WebKit and Firefox. */

/**
 * Runs in the page. Returns the element at (x, y) and the pinned element, both with fresh rects
 * (viewport CSS px). pin: 'toggle' pins the element at the point (or unpins it), 'clear' unpins.
 */
export function inspectAt({ x, y, pin }) {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const sides = (cs, prop, suffix = '') =>
    ['top', 'right', 'bottom', 'left'].map((s) => px(cs.getPropertyValue(`${prop}-${s}${suffix}`)));
  const describe = (el) => {
    if (!el || !el.isConnected) return null;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const classes = [...el.classList].slice(0, 4);
    return {
      tag: el.tagName.toLowerCase(),
      id: el.id || '',
      classes,
      moreClasses: Math.max(0, el.classList.length - classes.length),
      rect: { x: px(r.x), y: px(r.y), w: px(r.width), h: px(r.height) },
      margin: sides(cs, 'margin'),
      padding: sides(cs, 'padding'),
      border: sides(cs, 'border', '-width'),
      font: {
        size: cs.fontSize,
        family: (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim(),
        weight: cs.fontWeight,
        lineHeight: cs.lineHeight,
      },
      color: cs.color,
      background: cs.backgroundColor,
      display: cs.display,
      position: cs.position,
      radius: cs.borderTopLeftRadius,
      text: (el.innerText || el.alt || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 60),
    };
  };
  let el = document.elementFromPoint(x, y);
  // Pseudo-ish wrappers around the whole page say little: prefer what is under them.
  if (el && (el === document.documentElement || el === document.body) && document.body) el = document.body;
  if (pin === 'clear') window.__wqaPin = null;
  else if (pin === 'toggle' && el) window.__wqaPin = window.__wqaPin === el ? null : el;
  const pinned = window.__wqaPin && window.__wqaPin.isConnected ? window.__wqaPin : null;
  return { el: describe(el), pin: describe(pinned), x, y, vw: innerWidth, vh: innerHeight };
}

/** Runs in the page: media queries of readable stylesheets, plus the URLs of the unreadable ones. */
function collectMedia() {
  const queries = [];
  const unreadable = [];
  const walk = (rules) => {
    for (const rule of rules) {
      if (rule.type === CSSRule.MEDIA_RULE) queries.push(rule.media.mediaText);
      if (rule.type === CSSRule.IMPORT_RULE) {
        if (rule.media?.mediaText) queries.push(rule.media.mediaText);
        try {
          if (rule.styleSheet) walk(rule.styleSheet.cssRules);
        } catch {
          if (rule.styleSheet?.href) unreadable.push(rule.styleSheet.href);
        }
      }
      if (rule.cssRules) walk(rule.cssRules);
    }
  };
  for (const sheet of document.styleSheets) {
    if (sheet.media?.mediaText) queries.push(sheet.media.mediaText); // <link media="(min-width: …)">
    try {
      walk(sheet.cssRules);
    } catch {
      if (sheet.href) unreadable.push(sheet.href); // cross-origin without CORS
    }
  }
  return { queries, unreadable, vw: innerWidth };
}

const WIDTH_RE = /\b(min|max)-width\s*:\s*([\d.]+)\s*(px|em|rem)\b|\bwidth\s*(>=|<=|>|<)\s*([\d.]+)\s*(px|em|rem)\b|([\d.]+)\s*(px|em|rem)\s*(>=|<=|>|<)\s*width\b/g;

/** Turn media query texts into width breakpoints: [{ width, min, max }] sorted by width. */
export function parseBreakpoints(queries) {
  const points = new Map();
  const add = (value, unit, kind) => {
    const width = Math.round(Number(value) * (unit === 'px' ? 1 : 16) * 100) / 100;
    if (!(width > 0 && width < 10000)) return;
    const p = points.get(width) || { width, min: 0, max: 0 };
    p[kind]++;
    points.set(width, p);
  };
  for (const q of queries) {
    if (/\bprint\b/.test(q) && !/\bscreen\b|\ball\b/.test(q)) continue;
    for (const m of q.matchAll(WIDTH_RE)) {
      if (m[1]) add(m[2], m[3], m[1]);
      else if (m[4]) add(m[5], m[6], m[4].startsWith('>') ? 'min' : 'max'); // width >= 768px
      else if (m[9]) add(m[7], m[8], m[9].startsWith('<') ? 'min' : 'max'); // 768px <= width
    }
  }
  return [...points.values()].sort((a, b) => a.width - b.width);
}

/**
 * Breakpoints the site uses. Cross-origin stylesheets cannot be read from the page, so their text is
 * fetched with the context's own request client (same cookies and staging password).
 */
export async function collectBreakpoints(page, context) {
  const { queries, unreadable, vw } = await page.evaluate(collectMedia);
  const fetched = await Promise.all(
    unreadable.slice(0, 20).map(async (href) => {
      try {
        const res = await context.request.get(href, { timeout: 8000 });
        if (!res.ok()) return [];
        const css = await res.text();
        return [...css.matchAll(/@media([^{]+)\{/g)].map((m) => m[1]);
      } catch {
        return [];
      }
    }),
  );
  return { points: parseBreakpoints([...queries, ...fetched.flat()]), width: vw, skipped: Math.max(0, unreadable.length - 20) };
}

export function sanitizeInspect(msg) {
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(20000, Number(v))) : 0);
  return { x: num(msg.x), y: num(msg.y), pin: msg.pin === 'toggle' || msg.pin === 'clear' ? msg.pin : undefined };
}
