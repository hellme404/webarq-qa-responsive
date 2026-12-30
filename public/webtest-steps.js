/* Steps of a recorded web test: what they may contain, and how recorded events become steps.
 * Used by the page and by the server (which never trusts what a page sends), so nothing here may
 * touch the DOM or Node. */

export const STEP_LIMITS = Object.freeze({ steps: 200, text: 500, manual: 200, value: 5000, waitMs: 30_000 });
export const STEP_KEYS = ['Enter', 'Escape', 'Tab', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'Space'];
export const CHECKS = ['see', 'gone', 'url', 'shown'];
const FINDERS = ['css', 'name', 'text', 'path'];

const text = (v, max) => String(v ?? '').slice(0, max);
const line = (v, max) => text(v, max * 4).replace(/\s+/g, ' ').trim().slice(0, max);
const whole = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : 0);

/** Only http(s), as everywhere in this tool. Null when it is not an address. */
export function webAddress(input) {
  const raw = String(input ?? '').trim();
  if (!raw || /\s/.test(raw)) return null;
  const local = /^(localhost|127\.|\[::1\]|10\.|192\.168\.|\d+\.\d+\.\d+\.\d+)/i.test(raw);
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `${local ? 'http' : 'https'}://${raw}`);
    url.username = url.password = ''; // a staging password belongs in the saved logins, not in a test
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** How an element is found again: several ways, the best first. */
export function cleanSelector(sel) {
  const any = (Array.isArray(sel?.any) ? sel.any : [])
    .filter((c) => FINDERS.includes(c?.by) && typeof c.value === 'string' && c.value)
    .slice(0, 8)
    .map((c) => ({ by: c.by, value: text(c.value, 1000), ...(c.role && { role: line(c.role, 30) }), n: whole(c.n, 5000), of: Math.max(1, whole(c.of, 5000)) }));
  return any.length ? { label: line(sel.label, 120), kind: line(sel.kind, 20) || 'element', any } : null;
}

/** Steps that use an element. A website may leave that out on a phone, on purpose or by mistake: the tester says which. */
export const canSkip = (s) => Boolean(s?.sel) && ['click', 'fill', 'select', 'key'].includes(s.type);

/** One step as it may be saved, or null when something it needs is missing. */
export function cleanStep(s) {
  const step = cleaned(s);
  return step && s.maySkip === true && canSkip(step) ? { ...step, maySkip: true } : step;
}
function cleaned(s) {
  const sel = cleanSelector(s?.sel);
  switch (s?.type) {
    case 'goto': {
      const url = webAddress(s.url);
      return url && { type: 'goto', url: text(url, 2000) };
    }
    case 'back':
    case 'reload':
      return { type: s.type };
    case 'click': {
      const pos = Array.isArray(s.pos) && s.pos.length === 2 && s.pos.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ? s.pos.map((v) => Math.round(v * 1000) / 1000) : null;
      return sel && { type: 'click', sel, ...(pos && { pos }) };
    }
    case 'fill':
      if (!sel) return null;
      // A password: only its name, never the value.
      return s.secret ? { type: 'fill', sel, secret: line(s.secret, 80) || 'Password' } : { type: 'fill', sel, value: text(s.value, STEP_LIMITS.value) };
    case 'select':
      return sel && { type: 'select', sel, value: text(s.value, STEP_LIMITS.text), label: line(s.label, 120) };
    case 'key':
      return STEP_KEYS.includes(s.key) ? { type: 'key', key: s.key, ...(sel && { sel }) } : null;
    case 'wait': {
      const ms = Math.round(Number(s.ms));
      return ms > 0 ? { type: 'wait', ms: Math.min(ms, STEP_LIMITS.waitMs) } : null;
    }
    case 'manual': {
      // The test stops here and hands its screen to the tester: a CAPTCHA, a code from a phone.
      const v = line(s.text, STEP_LIMITS.manual);
      return v ? { type: 'manual', text: v } : null;
    }
    case 'see':
    case 'gone': {
      const v = line(s.text, STEP_LIMITS.text);
      return v ? { type: s.type, text: v } : null;
    }
    case 'url': {
      const v = text(s.value, STEP_LIMITS.text).trim();
      return v ? { type: 'url', value: v } : null;
    }
    case 'shown':
      return sel && { type: 'shown', sel };
    default:
      return null;
  }
}

export const cleanWebSteps = (steps) => (Array.isArray(steps) ? steps : []).slice(0, STEP_LIMITS.steps).map(cleanStep).filter(Boolean);

/** Names of the passwords a test asks for when it runs, each once. */
export const secretNames = (steps) => [...new Set(steps.filter((s) => s.secret).map((s) => s.secret))];

/**
 * Add what was just recorded. Typing is one step per field, however many letters it took, and the
 * click that put the cursor in the field is part of it. `el` tells which element it was.
 * @returns {object[]} the steps, as a new array
 */
export function mergeStep(steps, step) {
  const last = steps.at(-1);
  if (step.type === 'fill' && last?.el && last.el === step.el && (last.type === 'fill' || last.type === 'click')) return [...steps.slice(0, -1), step];
  return steps.length >= STEP_LIMITS.steps ? steps : [...steps, step];
}
