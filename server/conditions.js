/* Visitor conditions per device: language, time zone, light/dark mode, reduced motion, network
 * speed and CPU speed. Plus the two small page scripts behind scroll sync. */

/** What a typical visitor of an Indonesian site has. */
export const DEFAULT_CONDITIONS = Object.freeze({
  colorScheme: 'light',
  reducedMotion: false,
  network: 'none',
  cpu: 1,
  locale: 'id-ID',
  timezone: 'Asia/Jakarta',
});

/**
 * Network profiles, close to Chrome DevTools' presets (latency already includes DevTools' adjustment
 * for a real connection). Throughput in kbit/s.
 */
export const NETWORKS = {
  none: null,
  fast4g: { latency: 165, down: 9000, up: 1500 },
  slow4g: { latency: 562, down: 1600, up: 750 },
  '3g': { latency: 2000, down: 400, up: 400 },
  offline: { offline: true },
};
const CPU_RATES = [1, 4, 6];

function validLocale(s) {
  try {
    return Intl.getCanonicalLocales(String(s))[0] || null;
  } catch {
    return null;
  }
}

function validTimezone(s) {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: String(s) }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function sanitizeConditions(c) {
  const d = DEFAULT_CONDITIONS;
  if (!c || typeof c !== 'object') return { ...d };
  return {
    colorScheme: c.colorScheme === 'dark' ? 'dark' : 'light',
    reducedMotion: Boolean(c.reducedMotion),
    network: Object.hasOwn(NETWORKS, c.network) ? c.network : d.network,
    cpu: CPU_RATES.includes(Number(c.cpu)) ? Number(c.cpu) : 1,
    locale: validLocale(c.locale) || d.locale,
    timezone: validTimezone(c.timezone) || d.timezone,
  };
}

/** Context options that can only be set when the context is created. */
export function contextOptions(c) {
  return {
    locale: c.locale,
    timezoneId: c.timezone,
    colorScheme: c.colorScheme,
    reducedMotion: c.reducedMotion ? 'reduce' : 'no-preference',
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

/**
 * Apply what can change on a live page. `target` holds engine, page, context, cdp, and keeps the
 * route handler between calls.
 * Chromium throttles network and CPU natively (like DevTools). WebKit and Firefox have no such API:
 * offline is exact, slow networks are approximated by delaying every response by the latency plus
 * its size over a bandwidth shared by all requests of the device.
 */
export async function applyConditions(target, c) {
  const { engine, page, context, cdp } = target;
  await page.emulateMedia({ colorScheme: c.colorScheme, reducedMotion: c.reducedMotion ? 'reduce' : 'no-preference' }).catch(() => {});
  const net = NETWORKS[c.network];
  if (engine === 'chromium' && cdp) {
    await cdp.send('Network.enable').catch(() => {});
    await cdp
      .send(
        'Network.emulateNetworkConditions',
        net?.offline
          ? { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
          : net
            ? { offline: false, latency: net.latency, downloadThroughput: (net.down * 1000) / 8, uploadThroughput: (net.up * 1000) / 8 }
            : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
      )
      .catch(() => {});
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: c.cpu }).catch(() => {});
    return;
  }
  await context.setOffline(Boolean(net?.offline)).catch(() => {});
  await setRouteThrottle(target, net && !net.offline ? net : null);
}

async function setRouteThrottle(target, net) {
  const key = net ? `${net.latency}/${net.down}` : '';
  if (target.throttleKey === key) return;
  if (target.throttleRoute) await target.context.unroute('**/*', target.throttleRoute).catch(() => {});
  target.throttleRoute = null;
  target.throttleKey = key;
  if (!net) return;
  const bytesPerMs = net.down / 8; // kbit/s → bytes per ms
  let nextFree = 0; // when the shared "link" is free again
  const handler = async (route) => {
    await sleep(net.latency);
    // Pages themselves only get the latency: WebKit cannot hand a redirect back to the page, and
    // a login form posted twice would be worse than a slightly fast HTML document.
    if (route.request().isNavigationRequest()) return route.continue().catch(() => {});
    let response;
    try {
      response = await route.fetch({ timeout: 60_000 });
    } catch {
      return route.continue().catch(() => {});
    }
    const body = await response.body().catch(() => Buffer.alloc(0));
    const now = Date.now();
    nextFree = Math.max(now, nextFree) + body.length / bytesPerMs;
    await sleep(nextFree - now);
    await route.fulfill({ response, body }).catch(() => {});
  };
  target.throttleRoute = handler;
  await target.context.route('**/*', handler);
}

/* ---------------- Scroll sync ---------------- */

/**
 * Runs in every page (init script): reports where the page is scrolled, at most every 100 ms.
 * The position is an anchor (a block element at the top of the screen, by DOM path, plus how far
 * into it) so that devices with different layouts end up at the same content; the scroll ratio is
 * the fallback when the anchor cannot be found on the other device.
 */
export function scrollReporter() {
  if (window.top !== window || window.__wqaScrollInstalled) return;
  window.__wqaScrollInstalled = true;
  const pathOf = (el) => {
    const parts = [];
    while (el && el !== document.body && el !== document.documentElement && parts.length < 14) {
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll(`#${el.id}`).length === 1) {
        parts.unshift(`#${el.id}`);
        return parts.join('>');
      }
      let i = 1;
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === el.tagName) i++;
      parts.unshift(`${el.tagName.toLowerCase()}:nth-of-type(${i})`);
      el = el.parentElement;
    }
    return parts.length ? `body>${parts.join('>')}` : '';
  };
  const fixedLike = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const p = getComputedStyle(e).position;
      if (p === 'fixed' || p === 'sticky') return true;
    }
    return false;
  };
  const anchor = () => {
    // A little below the top, so a fixed header is usually skipped by the check below anyway.
    const probeY = Math.min(innerHeight - 1, Math.round(innerHeight * 0.12));
    const hits = document.elementsFromPoint(innerWidth / 2, probeY);
    let el = hits.find((h) => h !== document.documentElement && h !== document.body && !fixedLike(h));
    if (!el) return null;
    // Climb to a block big enough to exist on every layout (a section, not a word in it).
    while (el.parentElement && el.parentElement !== document.body && el.getBoundingClientRect().height < innerHeight * 0.4) el = el.parentElement;
    const r = el.getBoundingClientRect();
    if (r.height < 1) return null;
    return { sel: pathOf(el), frac: (probeY - r.top) / r.height, probe: probeY / innerHeight };
  };
  let timer = 0;
  let last = 0;
  const report = () => {
    timer = 0;
    last = Date.now();
    const root = document.scrollingElement || document.documentElement;
    const max = root.scrollHeight - innerHeight;
    if (max <= 0) return;
    const a = anchor();
    window.__wqaScroll?.({ y: Math.round(scrollY), ratio: Math.min(1, Math.max(0, scrollY / max)), ...(a || {}) }).catch?.(() => {});
  };
  addEventListener(
    'scroll',
    () => {
      if (timer) return;
      timer = setTimeout(report, Math.max(0, 100 - (Date.now() - last)));
    },
    { passive: true },
  );
}

/** Runs on a following device: scroll to the same anchor, or to the same ratio. */
export function applyScroll(d) {
  const root = document.scrollingElement || document.documentElement;
  let y = null;
  if (d.sel) {
    let el = null;
    try {
      el = document.querySelector(d.sel);
    } catch {
      /* not a valid selector here */
    }
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.height > 0) y = scrollY + r.top + d.frac * r.height - d.probe * innerHeight;
    }
  }
  if (y == null) y = d.ratio * (root.scrollHeight - innerHeight);
  window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
}

export function sanitizeScroll(d) {
  const num = (v, min, max) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : 0);
  return {
    sel: typeof d?.sel === 'string' ? d.sel.slice(0, 600) : '',
    frac: num(d?.frac, -2, 3),
    probe: num(d?.probe, 0, 1),
    ratio: num(d?.ratio, 0, 1),
  };
}
