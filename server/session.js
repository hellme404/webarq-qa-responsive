import { chromium, firefox, webkit } from 'playwright';
import { resolveDevice } from './devices.js';
import { buildIdentity, clientHints, describeIdentity, navigatorOverrides } from './identity.js';
import { sanitizeConditions, contextOptions, applyConditions, scrollReporter, applyScroll, sanitizeScroll } from './conditions.js';
import { inspectAt, collectBreakpoints, sanitizeInspect } from './inspect.js';
import { auditPage, highlightElement } from './audit.js';
import { requestLighthouse } from './lighthouse.js';
import { createProbe } from './probe.js';
import { checkSecurity } from './security.js';
import { installToolkit, installChooser, installRecorder, pickAt, describeSelect } from './webtest-page.js';
import { cleanStep, cleanSelector } from '../public/webtest-steps.js';
import { collectLinksInPage, createLinkChecker, checkCollectedLinks, MAX_LINKS_PER_PAGE } from './links.js';

const ENGINES = { chromium, firefox, webkit };
// Firefox/WebKit have no CDP screencast, so they are captured by screenshots. The rate adapts:
// fast while the tester interacts or the page moves, slow while nothing changes.
const POLL_MAX_FPS = Number(process.env.POLL_MAX_FPS || process.env.POLL_FPS || 30);
const POLL_IDLE_FPS = Number(process.env.POLL_IDLE_FPS || 4);
const ACTIVE_AFTER_INPUT_MS = 1500; // stay fast this long after the last input
const CHANGE_WINDOW_MS = 1000; // ...or while the page keeps changing on its own (animation, video)
const CHANGES_FOR_MOTION = 3; // changes per window that count as motion; a blinking caret makes only ~2
const SHARP_AFTER_MS = 400; // once the screen settles, send one high-quality frame
const MOTION_QUALITY = 50; // soft but light while moving; the sharp frame follows
const SHARP_QUALITY = 90;
// caret 'initial' keeps the text cursor visible (testers need it in forms) and skips the style
// injection Playwright does for 'hide' on every capture, which costs ~15 ms per frame in Firefox.
const CAPTURE = { type: 'jpeg', scale: 'css', caret: 'initial', timeout: 5000 };
const CDP_QUALITY = 70;
const CAST_QUALITY = 70; // page.screencast has one fixed quality, so no separate sharp frame
const HEAVY_CAPTURE_MS = 150; // WebKit screenshots slower than this...
const HEAVY_CAPTURE_COUNT = 4; // ...this many times in a row switch the page to the screencast
const SETTLE_AFTER_NAV_MS = 3000; // ignore slow captures this long after a navigation
const POLL_BACKGROUND_FPS = 1; // other panes of the same engine while one is being used
const TIMER_GRANULARITY_MS = 16;

// Pages of one engine share one browser process, so their screenshots queue behind each other.
// Remember which session the tester last touched per engine; the others back off meanwhile.
const engineFocus = new Map(); // engine -> { session, at }
const IDLE_MS = Number(process.env.IDLE_MINUTES || 15) * 60_000;
const MAX_LOG_TEXT = 2000;

/* ------------------------------------------------------------------ */
/* Shared browser pool: one browser process per engine, one context per session */
/* ------------------------------------------------------------------ */

const browsers = new Map();

async function getBrowser(engine) {
  const existing = browsers.get(engine);
  if (existing) {
    const b = await existing.catch(() => null);
    if (b?.isConnected()) return b;
    if (browsers.get(engine) === existing) browsers.delete(engine); // crashed: launch a new one
  }
  return launchBrowser(engine);
}

/**
 * newContext on the pooled browser. When that browser has just died, its contexts report the
 * close before the browser reports the disconnect, so the pool can still hand it out: drop it
 * and try once more on a fresh one.
 */
async function newContext(engine, optionsFor) {
  for (let attempt = 0; ; attempt++) {
    const browser = await getBrowser(engine);
    try {
      return await browser.newContext(optionsFor(browser));
    } catch (err) {
      if (attempt > 0 || !/has been closed|Target closed|disconnected/i.test(String(err?.message))) throw err;
      const pooled = browsers.get(engine);
      if (pooled && (await pooled.catch(() => null)) === browser) browsers.delete(engine);
    }
  }
}

/**
 * A browser context and page that look like `device` to websites (see identity.js). Used by live
 * sessions and by batch capture, so both report exactly the same identity.
 * @param {object} o
 * @param {object} o.device  from resolveDevice()
 * @param {string} o.engine
 * @param {boolean} [o.landscape]
 * @param {boolean} [o.desktopSite]  iPad only
 * @param {{username: string, password: string, origin: string}} [o.httpCredentials]  Basic Auth, one origin
 * @param {{cookies: object[], origins: object[]}} [o.storageState]  a login shared from another device
 */
export async function openDevicePage({ device, engine, landscape, desktopSite, httpCredentials, storageState, conditions }) {
  const cond = sanitizeConditions(conditions);
  const viewport = landscape ? { width: device.viewport.height, height: device.viewport.width } : { ...device.viewport };
  let identity;
  let engineVersion = '';
  const context = await newContext(engine, (browser) => {
    engineVersion = browser.version();
    identity = buildIdentity(device, engine, engineVersion, { desktopSite });
    return {
      viewport,
      deviceScaleFactor: device.deviceScaleFactor,
      // Firefox does not support isMobile emulation in Playwright.
      ...(engine !== 'firefox' && { isMobile: device.isMobile }),
      hasTouch: device.hasTouch,
      userAgent: identity.userAgent,
      ignoreHTTPSErrors: true, // staging servers often use self-signed certs
      acceptDownloads: false,
      ...(httpCredentials && { httpCredentials }),
      ...(storageState && { storageState }),
      ...contextOptions(cond), // language, time zone, light/dark, reduced motion
    };
  });
  try {
    const hints = engine === 'chromium' ? clientHints(device, engineVersion, identity.userAgent) : undefined;
    await context.addInitScript(navigatorOverrides, {
      platform: identity.platform,
      maxTouchPoints: identity.maxTouchPoints,
      noUserAgentData: hints === null,
    });
    const page = await context.newPage();
    let cdp = null;
    if (engine === 'chromium') {
      // Client hints can only be set through CDP. Without metadata (iPhone/iPad presets)
      // Chromium sends no Sec-CH-UA hints, like Safari.
      cdp = await context.newCDPSession(page);
      await cdp
        .send('Emulation.setUserAgentOverride', {
          userAgent: identity.userAgent,
          ...(identity.platform && { platform: identity.platform }),
          ...(hints && { userAgentMetadata: hints }),
        })
        .catch(() => {});
    }
    return { context, page, cdp, identity, engineVersion, viewport };
  } catch (err) {
    await context.close().catch(() => {});
    throw err;
  }
}

const originOf = (url) => {
  try {
    return new URL(normalizeUrl(url)).origin;
  } catch {
    return null;
  }
};

/** Basic Auth entry for the origin of `url`, in the shape Playwright's httpCredentials expects. */
export function credentialsFor(authList, url) {
  const origin = originOf(url);
  const hit = origin && (authList || []).find((a) => a.origin === origin);
  return hit ? { username: hit.username, password: hit.password, origin: hit.origin } : undefined;
}

const authKeyOf = (c) => (c ? `${c.origin}\n${c.username}\n${c.password}` : '');

/** Logins come from the client: keep only well-formed http(s) entries, and not too many. */
export function sanitizeAuthList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 50)
    .map((a) => ({ origin: originOf(a?.origin), username: String(a?.username ?? '').slice(0, 256), password: String(a?.password ?? '').slice(0, 256) }))
    .filter((a) => a.origin && a.username);
}

/** A storage state (cookies + localStorage) shared between the tester's devices. */
export function sanitizeStorageState(s) {
  if (!s || typeof s !== 'object') return undefined;
  const cookies = Array.isArray(s.cookies)
    ? s.cookies
        .slice(0, 500)
        .filter((c) => c && typeof c.name === 'string' && typeof c.value === 'string' && typeof c.domain === 'string')
        .map((c) => ({
          name: c.name,
          value: c.value,
          domain: c.domain,
          path: typeof c.path === 'string' ? c.path : '/',
          expires: Number.isFinite(c.expires) ? c.expires : -1,
          httpOnly: Boolean(c.httpOnly),
          secure: Boolean(c.secure),
          // Chromium refuses SameSite=None without Secure; Firefox reports it for plain cookies.
          sameSite: ['Strict', 'Lax', 'None'].includes(c.sameSite) ? (c.sameSite === 'None' && !c.secure ? 'Lax' : c.sameSite) : 'Lax',
        }))
    : [];
  const origins = Array.isArray(s.origins)
    ? s.origins
        .slice(0, 50)
        .filter((o) => o && originOf(o.origin) && Array.isArray(o.localStorage))
        .map((o) => ({ origin: originOf(o.origin), localStorage: o.localStorage.slice(0, 500).filter((i) => typeof i?.name === 'string' && typeof i?.value === 'string') }))
    : [];
  return cookies.length || origins.length ? { cookies, origins } : undefined;
}

function launchBrowser(engine) {
  let pending = browsers.get(engine);
  if (!pending) {
    pending = ENGINES[engine]
      .launch({ headless: true })
      .then((b) => {
        b.on('disconnected', () => browsers.delete(engine));
        return b;
      })
      .catch((err) => {
        browsers.delete(engine);
        throw err;
      });
    browsers.set(engine, pending);
  }
  return pending;
}

export async function closeAllBrowsers() {
  const all = [...browsers.values()];
  browsers.clear();
  await Promise.allSettled(all.map(async (p) => (await p).close()));
}

/* ------------------------------------------------------------------ */

/** Error with a stable code + params so the client can show it in the tester's language. */
export class CodedError extends Error {
  constructor(code, params, message) {
    super(message);
    this.code = code;
    this.params = params;
  }
}

/** Only http(s) may be opened: file://, chrome:// etc. would expose the server itself. */
export function normalizeUrl(input) {
  let raw = String(input || '').trim();
  if (!raw || raw === 'about:blank') return 'about:blank';
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || /^(about|data|javascript|file|chrome|view-source|blob):/i.test(raw);
  if (!hasScheme) {
    raw = (/^(localhost|127\.|\d+\.\d+\.\d+\.\d+)(:\d+)?/i.test(raw) ? 'http://' : 'https://') + raw;
  }
  const url = new URL(raw);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CodedError('protocol_blocked', { protocol: url.protocol }, `Protocol ${url.protocol} is not allowed. Use http or https.`);
  }
  return url.href;
}

/** Runs in the page: scroll the nearest scrollable ancestor of the point, else the document. */
function scrollAtPoint({ x, y, dx, dy }) {
  const opts = { left: dx, top: dy, behavior: 'instant' };
  let el = document.elementFromPoint(x, y);
  while (el && el !== document.body && el !== document.documentElement) {
    const s = getComputedStyle(el);
    const canY = dy && /(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight;
    const canX = dx && /(auto|scroll|overlay)/.test(s.overflowX) && el.scrollWidth > el.clientWidth;
    if (canY || canX) return el.scrollBy(opts);
    el = el.parentElement;
  }
  (document.scrollingElement || document.documentElement).scrollBy(opts);
}

/**
 * One live browser tab streamed to one WebSocket client.
 */
/**
 * Which engine an uncaught error came from, judged by Playwright's internal class names in the
 * stack (WKPage, FFPage, CRPage...). Returns null when the error is not from Playwright at all.
 */
export function engineOfError(err) {
  const stack = String(err?.stack || '');
  if (!stack.includes('playwright-core')) return null;
  if (/\b_?WK[A-Z]\w*/.test(stack)) return 'webkit';
  if (/\b_?FF[A-Z]\w*/.test(stack)) return 'firefox';
  if (/\b_?CR[A-Z]\w*/.test(stack)) return 'chromium';
  return 'unknown';
}

const RECOVER_LOOP_MS = 60_000; // a second engine failure within this window stops reopening the URL

const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

/* Run in the page (see setPaused): CSS and Web animations, videos, and what is drawn per animation frame. */
function holdMotion() {
  if (window.__wqaHeld) return;
  const raf = window.requestAnimationFrame;
  const held = { raf, waiting: [], animations: document.getAnimations().filter((a) => a.playState === 'running'), videos: [...document.querySelectorAll('video')].filter((v) => !v.paused) };
  Object.defineProperty(window, '__wqaHeld', { value: held, configurable: true, enumerable: false });
  held.animations.forEach((a) => a.pause());
  held.videos.forEach((v) => v.pause());
  window.requestAnimationFrame = (cb) => -held.waiting.push(cb);
}
function releaseMotion() {
  const held = window.__wqaHeld;
  if (!held) return;
  delete window.__wqaHeld;
  window.requestAnimationFrame = held.raf;
  held.waiting.forEach((cb) => held.raf.call(window, cb));
  held.animations.forEach((a) => a.playState === 'paused' && a.play());
  held.videos.forEach((v) => v.play().catch(() => {}));
}

export class Session {
  /**
   * @param {{ sendJson: (obj: object) => void, sendFrame: (buf: Buffer) => Promise<void>, onIdle: () => void }} io
   */
  constructor(io) {
    this.io = io;
    this.context = null;
    this.page = null;
    this.cdp = null;
    this.polling = false;
    this.device = null;
    this.engine = null;
    this.viewport = null;
    this.queue = Promise.resolve();
    this.generation = 0; // bumps on every (re)start so stale callbacks are ignored
    this.lastActivity = Date.now();
    this.display = null; // on-screen size of the pane in device pixels, sent by the client
    this.wakePoll = null; // cuts the polling sleep short right after an input
    this.paused = false; // the tester is in another module: no frames (see setPaused)
    this.idleTimer = setInterval(() => {
      if (this.page && Date.now() - this.lastActivity > IDLE_MS) this.io.onIdle();
    }, 30_000);
  }

  /** Run actions strictly in order so input events never overtake each other. */
  enqueue(fn) {
    this.lastActivity = Date.now();
    if (this.engine) engineFocus.set(this.engine, { session: this, at: this.lastActivity });
    const run = this.queue.then(fn);
    this.queue = run.catch(() => {});
    // Capture the result of the input straight away instead of waiting for the next poll tick.
    this.queue.then(() => this.wakePoll?.());
    return run;
  }

  async start({ deviceId, custom, engine, url, landscape, desktopSite, auth, storageState, conditions, record }) {
    // Basic Auth logins and a shared login state come from the tester's own browser (see logins.js).
    this.authList = sanitizeAuthList(auth);
    storageState = sanitizeStorageState(storageState);
    conditions = sanitizeConditions(conditions);
    this.conditions = conditions;
    this.lastStart = { deviceId, custom, engine, url, landscape, desktopSite, auth: this.authList, storageState, conditions, record: record === true };
    const device = resolveDevice(deviceId, custom);
    if (!device) throw new CodedError('unknown_device', { id: deviceId }, `Unknown device "${deviceId}"`);
    engine = ENGINES[engine] ? engine : device.defaultEngine;
    desktopSite = device.family === 'ipad' ? desktopSite !== false : false; // iPad Safari's default

    await this.stop();
    const gen = ++this.generation;

    const viewport = landscape
      ? { width: device.viewport.height, height: device.viewport.width }
      : { ...device.viewport };

    const httpCredentials = credentialsFor(this.authList, url);
    let opened;
    try {
      opened = await openDevicePage({ device, engine, landscape, desktopSite, httpCredentials, storageState, conditions });
    } catch (err) {
      if (!storageState) throw err;
      // A cookie from another engine was refused: open without the shared login rather than not at all.
      const detail = String(err?.message || err).split('\n')[0];
      this.io.sendJson({ t: 'error', code: 'state_rejected', params: { detail }, message: `The shared login could not be applied: ${detail}` });
      this.lastStart.storageState = undefined;
      opened = await openDevicePage({ device, engine, landscape, desktopSite, httpCredentials, conditions });
    }
    const { context, identity, engineVersion } = opened;
    if (gen !== this.generation) {
      await context.close().catch(() => {});
      return;
    }

    // Closed without stop() asking for it: the browser process died. Reopen the device.
    context.on('close', () => {
      if (gen === this.generation) this.recover();
    });
    this.context = context;
    this.device = device;
    this.identity = identity;
    this.engine = engine;
    this.viewport = viewport;
    this.page = opened.page;
    this.cdp = opened.cdp; // Chromium: carries the client hints and, later, the screencast
    this.authOrigin = httpCredentials?.origin || null;
    this.authKey = authKeyOf(httpCredentials);
    this.pointer = null; // where Playwright's mouse is on this page
    this.throttleRoute = null;
    this.throttleKey = '';
    this.pendingScroll = null;
    this.pendingInspect = null;
    this.pendingPick = null;
    this.attachPageListeners(gen);
    // Scroll sync: the page reports its scroll position; the client mirrors it to the other devices.
    await context
      .exposeBinding('__wqaScroll', (_source, data) => {
        if (gen === this.generation) this.io.sendJson({ t: 'scroll', ...sanitizeScroll(data) });
      })
      .catch(() => {});
    await context.addInitScript(scrollReporter).catch(() => {});
    if (record === true) {
      // Web Tests: what the tester does on the page becomes the steps of a test (see webtest-page.js).
      await context.exposeBinding('__wqaWebtest', (_source, data) => gen === this.generation && this.recorded(data));
      await context.addInitScript(installToolkit);
      await context.addInitScript(installRecorder);
      await context.addInitScript(installChooser);
    }
    await applyConditions(this, conditions);

    const userAgent = await this.page.evaluate(() => navigator.userAgent).catch(() => identity.userAgent || '');
    this.io.sendJson({
      t: 'ready',
      device: { id: device.id, name: device.name, category: device.category, hasTouch: device.hasTouch, family: device.family },
      engine,
      engineVersion,
      viewport,
      dpr: device.deviceScaleFactor,
      landscape: Boolean(landscape),
      desktopSite,
      userAgent,
      identity: describeIdentity(userAgent, device),
      conditions,
      fullThrottling: engine === 'chromium', // WebKit/Firefox: network approximated, no CPU throttling
    });

    await this.startStreaming(gen);
    if (url) this.navigate(url);
  }

  /** One message of the recorder in the page. Pages are not trusted: only what a step may hold passes. */
  recorded(data) {
    if (data?.t === 'step') {
      const step = cleanStep(data.step);
      if (step) this.io.sendJson({ t: 'rec', step: { ...step, el: String(data.step.el || '').slice(0, 40) } });
    } else if (data?.t === 'options') {
      const line = (v) => String(v ?? '').slice(0, 500);
      const options = (Array.isArray(data.options) ? data.options : []).slice(0, 500).map((o) => ({ value: line(o?.value), text: line(o?.text) }));
      this.io.sendJson({ t: 'rec', options: { label: line(data.label), value: line(data.value), options } });
    } else if (['frame', 'file', 'multiple'].includes(data?.t)) this.io.sendJson({ t: 'rec', note: data.t });
    else if (data?.t === 'problem') console.error('[webtest] recorder:', String(data.message).slice(0, 200));
  }

  /** The element at a point: while the pointer moves only its place, on a click everything a check needs. */
  async pick({ x, y, hover }) {
    if (!this.page) return;
    const found = await this.page.evaluate(pickAt, { x: Number(x) || 0, y: Number(y) || 0 }).catch(() => null);
    const sel = cleanSelector(found?.sel);
    this.io.sendJson({ t: 'rec', pick: sel && { hover: hover === true, sel, text: String(found.text || '').slice(0, 300), rect: found.rect } });
  }

  async chooseOption(value) {
    if (!this.page) return;
    const step = await this.page.evaluate(describeSelect, String(value)).catch(() => null);
    const el = step && (await this.page.evaluateHandle(() => window.__wqaSelect)).asElement();
    if (!el) return;
    // First the step: choosing may open another page.
    this.recorded({ t: 'step', step: { type: 'select', ...step, value: String(value) } });
    await el.selectOption({ value: String(value) }, { timeout: 5000 });
  }

  attachPageListeners(gen) {
    const page = this.page;
    const live = () => gen === this.generation;
    const send = (obj) => live() && this.io.sendJson(obj);

    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return;
      this.lastNavAt = Date.now();
      send({ t: 'url', url: frame.url() });
      // WebKit switched to the screencast because the previous page was heavy: a new page may be
      // light again, where screenshots are faster. The poll loop switches back if it is not.
      if (live() && this.streamMode === 'cast' && this.castReason === 'heavy' && Date.now() - this.castSince > SETTLE_AFTER_NAV_MS) {
        this.castToken = null;
        page.screencast.stop().catch(() => {});
        this.startPolling(gen);
      }
    });
    page.on('load', async () => {
      const title = await page.title().catch(() => '');
      send({ t: 'loaded', url: page.url(), title });
    });
    page.on('console', (msg) => {
      const loc = msg.location();
      send({
        t: 'log',
        level: msg.type(),
        text: msg.text().slice(0, MAX_LOG_TEXT),
        source: loc?.url ? `${loc.url}:${loc.lineNumber + 1}` : '',
      });
    });
    page.on('pageerror', (err) => {
      send({ t: 'log', level: 'error', text: String(err?.stack || err).slice(0, MAX_LOG_TEXT), source: 'uncaught' });
    });
    page.on('requestfailed', (req) => {
      const reason = req.failure()?.errorText || 'failed';
      if (reason.includes('ERR_ABORTED') || reason === 'NS_BINDING_ABORTED') return; // navigation noise
      send({ t: 'net', status: 'ERR', method: req.method(), url: req.url(), type: req.resourceType(), note: reason });
    });
    page.on('response', (res) => {
      if (res.status() === 401 && res.frame() === page.mainFrame() && res.request().isNavigationRequest()) {
        const challenge = res.headers()['www-authenticate'] || '';
        if (/^\s*basic/i.test(challenge)) {
          const origin = new URL(res.url()).origin;
          const realm = /realm="?([^",]*)/i.exec(challenge)?.[1] || '';
          send({ t: 'auth_required', origin, realm, failed: this.authOrigin === origin });
        }
      }
      if (res.status() >= 400) {
        const req = res.request();
        send({ t: 'net', status: res.status(), method: req.method(), url: res.url(), type: req.resourceType(), note: res.statusText() });
      }
    });
    // The tab's renderer died (out of memory, a GPU or renderer bug): the page stays frozen
    // forever, so reopen the device the same way as when the whole browser dies.
    page.on('crash', () => {
      if (live()) this.recover('page_crashed');
    });
    page.on('dialog', async (dialog) => {
      send({ t: 'log', level: 'warning', text: `[${dialog.type()}] ${dialog.message()}`, source: 'dialog (auto-accepted)' });
      await dialog.accept().catch(() => {});
    });

    // Keep everything in a single tab: links with target=_blank / window.open load here instead.
    this.context.on('page', async (popup) => {
      if (popup === page || !live()) return;
      try {
        await popup.waitForURL((u) => u.href !== 'about:blank', { timeout: 5000 }).catch(() => {});
        const target = popup.url();
        await popup.close();
        if (target && target !== 'about:blank') {
          send({ t: 'log', level: 'info', text: `New tab opened in this pane: ${target}`, source: 'popup' });
          this.navigate(target);
        }
      } catch {
        /* popup already gone */
      }
    });
  }

  /* ---------------- Streaming ---------------- */

  /**
   * Three ways to get frames, picked per engine:
   * - cdp:  Chromium's compositor screencast (fast, pushes only on change).
   * - cast: Playwright's page.screencast, also compositor-based. Used for Firefox, whose
   *         screenshots slow to 1–5 fps on heavy pages (blur filters, many animations) while
   *         the screencast holds ~16–20 fps. Used for WebKit only once its screenshots turn slow.
   * - poll: screenshots. Fastest for WebKit on ordinary pages (30–40 fps).
   */
  async startStreaming(gen) {
    if (this.engine === 'chromium') {
      this.streamMode = 'cdp';
      this.cdp ||= await this.context.newCDPSession(this.page);
      this.cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
        if (gen !== this.generation) return;
        // Ack only after the frame is flushed to the socket: natural back-pressure on slow links.
        this.io
          .sendFrame(Buffer.from(data, 'base64'))
          .finally(() => this.cdp?.send('Page.screencastFrameAck', { sessionId }).catch(() => {}));
      });
      await this.startScreencast();
    } else if (this.engine === 'firefox') {
      await this.startCast(gen, 'engine');
    } else {
      this.startPolling(gen);
    }
  }

  startPolling(gen) {
    this.streamMode = 'poll';
    if (this.paused) return;
    const token = (this.pollToken = Symbol('poll'));
    this.polling = true;
    this.pollLoop(gen, token);
  }

  /** Size for page.screencast: CSS pixels like the screenshots, never larger than the pane on screen. */
  castSize() {
    const { width, height } = this.frameSize();
    return { width: Math.min(width, this.viewport.width), height: Math.min(height, this.viewport.height) };
  }

  async startCast(gen, reason) {
    const page = this.page;
    if (!page || gen !== this.generation) return;
    this.polling = false;
    this.pollToken = null;
    this.streamMode = 'cast';
    this.castReason = reason;
    if (this.paused) return;
    this.castSince = Date.now();
    const token = (this.castToken = Symbol('cast'));
    let last = null;
    let pending = null;
    let sending = false;
    // Keep only the newest frame while one is being sent, so a slow link never builds a backlog.
    const flush = async () => {
      sending = true;
      try {
        while (pending && token === this.castToken) {
          const buf = pending;
          pending = null;
          await this.io.sendFrame(buf);
        }
      } finally {
        sending = false;
      }
    };
    await page.screencast.stop().catch(() => {});
    if (token !== this.castToken || gen !== this.generation) return;
    await page.screencast.start({
      size: this.castSize(),
      quality: CAST_QUALITY,
      fps: POLL_MAX_FPS,
      onFrame: ({ data }) => {
        if (token !== this.castToken || gen !== this.generation) return;
        if (last && data.equals(last)) return; // Firefox repeats identical frames on a still page
        last = data;
        pending = data;
        if (!sending) flush();
      },
    });
  }

  /** Re-apply size changes (rotation, zoom) to whichever stream is running. */
  async restartStream() {
    if (this.streamMode === 'cdp') await this.startScreencast();
    else if (this.streamMode === 'cast') await this.startCast(this.generation, this.castReason);
  }

  /**
   * Frames are encoded no larger than the pane is drawn on the tester's screen: a phone at 50 %
   * zoom does not need a 1080×2340 JPEG. Smaller frames encode, travel and decode much faster.
   */
  frameSize() {
    const scale = Math.min(this.device.deviceScaleFactor, 2);
    let width = Math.round(this.viewport.width * scale);
    let height = Math.round(this.viewport.height * scale);
    if (this.display) {
      width = Math.min(width, this.display.width);
      height = Math.min(height, this.display.height);
    }
    return { width: Math.max(160, width), height: Math.max(160, height) };
  }

  /**
   * While another module of the page is open nobody sees this device: no frames, and the animations of
   * the page stand still (drawing those takes more processor time than the frames). The page stays as
   * it is, with its login and scroll position, and goes on when the tester comes back.
   */
  async setPaused(on) {
    if (this.paused === on) return;
    this.paused = on;
    if (!this.page) return;
    const still = Promise.all(this.page.frames().map((f) => f.evaluate(on ? holdMotion : releaseMotion).catch(() => {})));
    if (!on) {
      this.lastActivity = Date.now();
      await within(still, 2000);
      if (this.streamMode === 'poll') this.startPolling(this.generation);
      else await this.restartStream().catch(() => {});
      return;
    }
    this.polling = false;
    this.pollToken = null;
    this.castToken = null;
    this.wakePoll?.();
    if (this.streamMode === 'cast') await this.page.screencast.stop().catch(() => {});
    if (this.streamMode === 'cdp') await this.cdp?.send('Page.stopScreencast').catch(() => {});
    await within(still, 2000); // a page that is stuck must not hold up the next command
  }

  async startScreencast() {
    if (!this.cdp || this.paused) return;
    const { width, height } = this.frameSize();
    await this.cdp.send('Page.stopScreencast').catch(() => {});
    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: CDP_QUALITY,
      maxWidth: width,
      maxHeight: height,
      everyNthFrame: 1,
    });
  }

  /** The client reports how big the pane is on screen (after zoom, in device pixels). */
  async setDisplay(width, height) {
    const w = Math.round(Number(width));
    const h = Math.round(Number(height));
    if (!(w > 0 && h > 0)) return;
    this.display = { width: Math.min(w, 4096), height: Math.min(h, 4096) };
    // Best effort: the page may be closing or restarting right now; the next start uses this size anyway.
    await this.restartStream().catch(() => {});
  }

  /** Sleep that an input can cut short (see enqueue). */
  pollSleep(ms) {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (this.wakePoll === done) this.wakePoll = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wakePoll = done;
    });
  }

  async pollLoop(gen, token) {
    let last = null; // last motion-quality capture, compared like for like
    let lastChange = 0;
    let changes = []; // timestamps of recent visible changes
    let sharpSent = true;
    let slowInARow = 0;
    const shoot = (quality) => this.page.screenshot({ ...CAPTURE, quality });
    const currentFps = () => {
      const now = Date.now();
      changes = changes.filter((at) => now - at < CHANGE_WINDOW_MS);
      const focus = engineFocus.get(this.engine);
      if (now - this.lastActivity < ACTIVE_AFTER_INPUT_MS) return POLL_MAX_FPS;
      if (focus && focus.session !== this && now - focus.at < ACTIVE_AFTER_INPUT_MS) return POLL_BACKGROUND_FPS;
      if (changes.length >= CHANGES_FOR_MOTION) return POLL_MAX_FPS;
      return POLL_IDLE_FPS;
    };
    while (this.polling && token === this.pollToken && gen === this.generation && this.page) {
      const started = Date.now();
      try {
        // One capture at a time: Playwright queues screenshots per page, so overlapping them gains nothing.
        const buf = await shoot(MOTION_QUALITY);
        if (gen !== this.generation || token !== this.pollToken) break;
        // Heavy page (blur filters, dozens of running animations): screenshots repaint the whole
        // viewport in software and can take 300–700 ms. The compositor screencast does better there.
        // Captures during a page load are slow anyway, so those don't count.
        const loading = Date.now() - (this.lastNavAt || 0) < SETTLE_AFTER_NAV_MS;
        slowInARow = !loading && Date.now() - started > HEAVY_CAPTURE_MS ? slowInARow + 1 : 0;
        if (slowInARow >= HEAVY_CAPTURE_COUNT) {
          await this.startCast(gen, 'heavy').catch(() => this.startPolling(gen));
          return;
        }
        if (!last || !buf.equals(last)) {
          last = buf;
          lastChange = Date.now();
          changes.push(lastChange);
          sharpSent = false;
          await this.io.sendFrame(buf);
        } else if (!sharpSent && Date.now() - lastChange >= SHARP_AFTER_MS) {
          // The screen has settled: replace the soft motion frame with a crisp one for reading text.
          const sharp = await shoot(SHARP_QUALITY);
          if (gen !== this.generation || token !== this.pollToken) break;
          sharpSent = true;
          await this.io.sendFrame(sharp);
        }
      } catch {
        /* page navigating or closed: retry next tick */
      }
      const wait = 1000 / currentFps() - (Date.now() - started);
      // Windows timers cannot sleep less than ~15.6 ms, so a "6 ms" sleep after a 27 ms capture
      // would cost 15 ms and cut ~30 fps to ~21. Short waits are skipped: the capture itself paces us.
      if (wait > TIMER_GRANULARITY_MS) await this.pollSleep(wait);
      else await new Promise((resolve) => setImmediate(resolve));
    }
  }

  /** Ask the client to re-render the last frame (e.g. after a pane reconnects). */
  async refreshFrame() {
    if (!this.page) return;
    await this.restartStream();
  }

  /* ---------------- Commands ---------------- */

  /**
   * Navigation is fired without awaiting it, so the tester can keep scrolling/clicking
   * while a slow page loads. A newer navigation simply interrupts the older one.
   */
  navigate(input) {
    const page = this.page;
    if (!page) return;
    let url;
    try {
      url = normalizeUrl(input);
    } catch (err) {
      this.io.sendJson({ t: 'error', message: err.message, code: err.code, params: err.params });
      return;
    }
    // Basic Auth credentials are fixed per context: another origin with its own login needs a new
    // context. Cookies and localStorage move along, so logins on other sites stay.
    const wanted = credentialsFor(this.authList, url);
    if (wanted && wanted.origin !== this.authOrigin) return this.reopenWith({ url });
    const gen = this.generation;
    this.lastNavAt = Date.now();
    this.io.sendJson({ t: 'loading', url });
    page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 }).catch((err) => {
      this.reportNavError(gen, 'open_failed', { url }, err);
    });
  }

  /** Restart the device on the same rotation, keeping its cookies and localStorage. */
  async reopenWith({ url, storageState } = {}) {
    if (!this.lastStart || !this.context) return;
    let current = '';
    try {
      current = this.page?.url() || '';
    } catch {
      /* page gone */
    }
    const kept = storageState || (await this.context.storageState().catch(() => undefined));
    await this.start({
      ...this.lastStart,
      landscape: this.currentLandscape(),
      url: url || (current && current !== 'about:blank' ? current : this.lastStart.url),
      storageState: kept,
    });
  }

  currentLandscape() {
    return this.viewport && this.device ? this.viewport.width !== this.device.viewport.width : Boolean(this.lastStart?.landscape);
  }

  /** New or changed Basic Auth logins from the client. Reopen if the current site uses one. */
  async setAuth(list, retry) {
    this.authList = sanitizeAuthList(list);
    if (this.lastStart) this.lastStart.auth = this.authList;
    if (!this.page) return;
    const url = this.page.url();
    const wanted = credentialsFor(this.authList, url);
    // retry: the tester typed the login again after a refusal, maybe after fixing it on the server.
    if (wanted && (retry || authKeyOf(wanted) !== this.authKey)) await this.reopenWith({ url });
  }

  /**
   * Visitor conditions changed in the client. Language and time zone are fixed per browser context,
   * so the device reopens (keeping cookies and storage); everything else changes on the live page.
   */
  async setConditions(input) {
    const next = sanitizeConditions(input);
    const prev = this.conditions || next;
    this.conditions = next;
    if (this.lastStart) this.lastStart.conditions = next;
    if (!this.page) return;
    if (prev.locale !== next.locale || prev.timezone !== next.timezone) return this.reopenWith();
    await applyConditions(this, next);
    this.io.sendJson({ t: 'conditions', conditions: next });
  }

  /** Cookies + localStorage of this device, to copy a login to the tester's other devices. */
  async exportState() {
    if (!this.context) return;
    const state = await this.context.storageState();
    let url = '';
    try {
      url = this.page?.url() || '';
    } catch {
      /* ignore */
    }
    this.io.sendJson({ t: 'state', state, url });
  }

  /** A login copied from another device: reopen with it, on the page currently shown. */
  async importState(state) {
    const clean = sanitizeStorageState(state);
    if (!clean || !this.context) return;
    await this.reopenWith({ storageState: clean });
    this.io.sendJson({ t: 'state_imported', cookies: clean.cookies.length, origins: clean.origins.length });
  }

  history(action) {
    const page = this.page;
    if (!page) return;
    const gen = this.generation;
    const opts = { waitUntil: 'domcontentloaded', timeout: 30_000 };
    const run =
      action === 'back' ? page.goBack(opts) : action === 'forward' ? page.goForward(opts) : action === 'reload' ? page.reload(opts) : null;
    if (run) {
      this.io.sendJson({ t: 'loading', url: page.url() });
      run.catch((err) => this.reportNavError(gen, 'nav_failed', {}, err));
    }
  }

  reportNavError(gen, code, params, err) {
    const text = String(err?.message || err).split('\n')[0];
    // Superseded by a newer navigation or the session restarted: not a real failure.
    if (gen !== this.generation || /interrupted by another navigation|Target.*closed|has been closed/i.test(text)) return;
    const message = code === 'open_failed' ? `Could not open ${params.url}: ${text}` : `Navigation failed: ${text}`;
    this.io.sendJson({ t: 'error', message, code, params: { ...params, detail: text } });
  }

  async rotate() {
    if (!this.page) return;
    this.viewport = { width: this.viewport.height, height: this.viewport.width };
    await this.page.setViewportSize(this.viewport);
    await this.restartStream();
    this.io.sendJson({ t: 'viewport', viewport: this.viewport, landscape: this.viewport.width > this.viewport.height });
  }

  async screenshot(fullPage, purpose) {
    if (!this.page) return;
    const buf = await this.page.screenshot({ type: 'png', fullPage: Boolean(fullPage), timeout: 30_000 });
    const extra = purpose === 'report' ? { purpose, url: this.page.url(), title: await this.page.title().catch(() => '') } : {};
    this.io.sendJson({ t: 'screenshot', fullPage: Boolean(fullPage), data: buf.toString('base64'), ...extra });
  }

  async input(msg) {
    const page = this.page;
    if (!page) return;
    const x = Math.round(Number(msg.x) || 0);
    const y = Math.round(Number(msg.y) || 0);
    // A mouse move is a full round trip (~13 ms in Firefox). Skip it when the pointer is already
    // there, which is the normal case while scrolling with the wheel.
    const moveTo = async () => {
      if (this.pointer && this.pointer.x === x && this.pointer.y === y) return;
      await page.mouse.move(x, y);
      this.pointer = { x, y };
    };
    switch (msg.t) {
      case 'mouse':
        if (msg.a === 'move') await moveTo();
        else if (msg.a === 'down') {
          await moveTo();
          await page.mouse.down({ button: msg.button || 'left' });
        } else if (msg.a === 'up') {
          await moveTo();
          await page.mouse.up({ button: msg.button || 'left' });
        }
        break;
      case 'tap':
        await page.touchscreen.tap(x, y);
        break;
      case 'wheel': {
        const dx = Number(msg.dx) || 0;
        const dy = Number(msg.dy) || 0;
        // Playwright has no mouse wheel for mobile WebKit: scroll the element under the finger instead.
        if (this.engine === 'webkit' && this.device.isMobile) {
          await page.evaluate(scrollAtPoint, { x, y, dx, dy }).catch(() => {});
        } else {
          await moveTo();
          await page.mouse.wheel(dx, dy);
        }
        break;
      }
      case 'key':
        if (msg.a === 'type') await page.keyboard.type(String(msg.key).slice(0, 1)); // falls back to insertText for non-US chars
        else if (msg.a === 'press') await page.keyboard.press(msg.key);
        else if (msg.a === 'down') await page.keyboard.down(msg.key);
        else if (msg.a === 'up') await page.keyboard.up(msg.key);
        break;
      case 'text':
        await page.keyboard.insertText(String(msg.text || '').slice(0, 10_000));
        break;
    }
  }

  /**
   * Wheel and mouse-move events arrive faster than a slow engine can replay them. A queued one
   * that has not run yet absorbs the next one (deltas summed, latest position kept), so the page
   * follows the hand instead of replaying a growing backlog after the tester stops.
   */
  coalesce(msg) {
    const isWheel = msg.t === 'wheel';
    const isMove = msg.t === 'mouse' && msg.a === 'move';
    if (!isWheel) this.pendingWheel = null;
    if (!isMove) this.pendingMove = null;
    if (!isWheel && !isMove) return null;

    const pending = isWheel ? this.pendingWheel : this.pendingMove;
    if (pending) {
      pending.x = msg.x;
      pending.y = msg.y;
      if (isWheel) {
        pending.dx = (Number(pending.dx) || 0) + (Number(msg.dx) || 0);
        pending.dy = (Number(pending.dy) || 0) + (Number(msg.dy) || 0);
      }
      this.lastActivity = Date.now();
      return Promise.resolve();
    }
    const item = { ...msg };
    if (isWheel) this.pendingWheel = item;
    else this.pendingMove = item;
    return this.enqueue(() => {
      if (this.pendingWheel === item) this.pendingWheel = null;
      if (this.pendingMove === item) this.pendingMove = null;
      return this.input(item);
    });
  }

  /** Dispatch one client message. */
  handle(msg) {
    const merged = this.coalesce(msg);
    if (merged) return merged;
    switch (msg.t) {
      case 'start':
        return this.enqueue(() => this.start(msg));
      case 'goto':
        return this.enqueue(() => this.navigate(msg.url));
      case 'history':
        return this.enqueue(() => this.history(msg.a));
      case 'rotate':
        return this.enqueue(() => this.rotate());
      case 'screenshot':
        return this.enqueue(() => this.screenshot(msg.fullPage, msg.purpose));
      case 'refresh':
        return this.enqueue(() => this.refreshFrame());
      case 'pause':
        return this.enqueue(() => this.setPaused(msg.on === true));
      case 'display':
        return this.enqueue(() => this.setDisplay(msg.width, msg.height));
      case 'set_auth':
        return this.enqueue(() => this.setAuth(msg.auth, Boolean(msg.retry)));
      case 'export_state':
        return this.enqueue(() => this.exportState());
      case 'import_state':
        return this.enqueue(() => this.importState(msg.state));
      case 'conditions':
        return this.enqueue(() => this.setConditions(msg.conditions));
      case 'scroll_to': {
        // Only the newest position matters: a queued one is replaced, not added.
        const queued = Boolean(this.pendingScroll);
        this.pendingScroll = sanitizeScroll(msg);
        if (queued) return Promise.resolve();
        return this.enqueue(async () => {
          const target = this.pendingScroll;
          this.pendingScroll = null;
          if (target && this.page) await this.page.evaluate(applyScroll, target).catch(() => {});
        });
      }
      case 'inspect': {
        // Hover updates: only the newest point matters, but a pin/unpin click keeps its own point.
        const next = sanitizeInspect(msg);
        const pending = this.pendingInspect;
        if (pending && !pending.target.pin) {
          pending.target = next;
          return Promise.resolve();
        }
        const job = { target: next };
        this.pendingInspect = job;
        return this.enqueue(async () => {
          if (this.pendingInspect === job) this.pendingInspect = null;
          if (!this.page) return;
          const result = await this.page.evaluate(inspectAt, job.target).catch(() => null);
          if (result) this.io.sendJson({ t: 'inspect', ...result });
        });
      }
      case 'audit':
        return this.enqueue(async () => {
          if (!this.page) return;
          try {
            this.io.sendJson({ t: 'audit', ...(await auditPage(this.page)) });
          } catch (err) {
            this.io.sendJson({ t: 'audit', error: String(err?.message || err).split('\n')[0].slice(0, 300) });
          }
        });
      case 'lighthouse':
        if (msg.cancel) {
          this.lighthouseJob?.handle?.cancel();
          return Promise.resolve();
        }
        return this.startLighthouse(msg);
      case 'security':
        return this.startSecurity();
      case 'links':
        if (msg.cancel) {
          this.linkJob?.abort();
          return Promise.resolve();
        }
        return this.startLinks();
      case 'highlight':
        return this.enqueue(async () => {
          if (!this.page || typeof msg.selector !== 'string') return;
          const found = await this.page.evaluate(highlightElement, msg.selector.slice(0, 2000)).catch(() => false);
          if (!found) this.io.sendJson({ t: 'error', code: 'highlight_missing', message: 'That element is no longer on the page.' });
        });
      case 'rec_pick': {
        // As with inspect: only the newest place of the pointer matters, a click keeps its own.
        const waiting = this.pendingPick;
        if (waiting && msg.hover && waiting.hover) {
          Object.assign(waiting, { x: msg.x, y: msg.y });
          return Promise.resolve();
        }
        const job = { x: msg.x, y: msg.y, hover: msg.hover === true };
        this.pendingPick = job;
        return this.enqueue(() => {
          if (this.pendingPick === job) this.pendingPick = null;
          return this.pick(job);
        });
      }
      case 'rec_select':
        return this.enqueue(() => this.chooseOption(msg.value));
      case 'breakpoints':
        return this.enqueue(async () => {
          if (!this.page) return;
          const result = await collectBreakpoints(this.page, this.context).catch(() => null);
          this.io.sendJson({ t: 'breakpoints', ...(result || { points: [], width: this.page.viewportSize()?.width || 0, failed: true }) });
        });
      case 'mouse':
      case 'tap':
      case 'wheel':
      case 'key':
      case 'text':
        return this.enqueue(() => this.input(msg));
      default:
        return Promise.resolve();
    }
  }

  async stop() {
    this.polling = false;
    this.pollToken = null;
    this.castToken = null;
    this.streamMode = null;
    this.generation++;
    this.wakePoll?.(); // let the old poll loop exit now rather than after its sleep
    const { cdp, context } = this;
    this.cdp = null;
    this.page = null;
    this.context = null;
    // A context whose engine just failed may never answer: don't let it block a restart.
    const settle = (p) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
    if (cdp) await settle(cdp.send('Page.stopScreencast'));
    if (context) await settle(context.close());
  }

  /**
   * Playwright threw inside this engine (an internal assertion, not a page error). Reopen the
   * device with a fresh context on the URL it was showing. If it fails again within a minute,
   * the URL itself probably triggers it: reopen on a blank page and tell the tester.
   */
  async recover(reason) {
    if (!this.lastStart || !this.device || this.recovering || this.disposed) return;
    this.recovering = true;
    try {
      await this.reopen(reason);
    } finally {
      this.recovering = false;
    }
  }

  async reopen(reason) {
    const now = Date.now();
    const repeated = now - (this.lastCrash || 0) < RECOVER_LOOP_MS;
    this.lastCrash = now;
    let url = this.lastStart.url;
    try {
      const current = this.page?.url();
      if (current && current !== 'about:blank') url = current;
    } catch {
      /* page already unusable */
    }
    const landscape = this.viewport ? this.viewport.width !== this.device.viewport.width : this.lastStart.landscape;
    const code = repeated ? 'engine_failed_again' : reason === 'page_crashed' ? 'page_crashed' : 'engine_recovered';
    const message = repeated
      ? `The ${this.engine} engine failed again on ${url}. The device was reopened on a blank page.`
      : code === 'page_crashed'
        ? `The page crashed in ${this.engine} (often out of memory). The device was reopened.`
        : `The ${this.engine} engine had an internal error. The device was reopened.`;
    this.io.sendJson({ t: 'error', code, params: { engine: this.engine, url }, message });
    // Not through the queue: a stuck input on the broken page must not hold the restart back.
    this.queue = Promise.resolve();
    await this.start({ ...this.lastStart, landscape, url: repeated ? 'about:blank' : url }).catch((err) => {
      this.io.sendJson({ t: 'error', fatal: true, message: `Could not reopen the device: ${String(err?.message || err).split('\n')[0]}` });
    });
  }

  /**
   * Lighthouse on the URL this device shows, in its own Chromium with this device's screen, user
   * agent, Basic Auth login and cookies (so a page behind a login is measured logged in).
   */
  async startLighthouse(msg) {
    const url = this.page?.url() || '';
    if (!/^https?:/i.test(url)) {
      this.io.sendJson({ t: 'lighthouse', status: 'error', code: 'no_page', error: 'Open a page on this device first.' });
      return;
    }
    this.lighthouseJob?.handle?.cancel();
    const cookies = await this.context?.cookies().catch(() => []);
    const job = {
      url,
      viewport: { ...this.viewport },
      deviceScaleFactor: this.device.deviceScaleFactor,
      userAgent: this.identity?.userAgent,
      mobile: !!this.device.isMobile,
      locale: msg.locale,
      auth: credentialsFor(this.authList, url),
      cookies: cookies || [],
      onUpdate: (m) => {
        if (this.lighthouseJob !== job || this.disposed) return;
        if (['done', 'error', 'cancelled'].includes(m.status)) this.lighthouseJob = null;
        this.io.sendJson({ t: 'lighthouse', url, ...m });
      },
    };
    this.lighthouseJob = job;
    job.handle = requestLighthouse(job);
  }

  /** What the server-side checks send along with each request: this device's identity and the tester's logins. */
  async requestIdentity() {
    return {
      userAgent: this.identity?.userAgent,
      cookies: (await this.context?.cookies().catch(() => [])) || [],
      authList: this.authList || [],
      locale: this.conditions?.locale,
    };
  }

  /** Security headers of the page this device shows (outside the input queue: a slow site does not freeze the device). */
  async startSecurity() {
    const url = this.page?.url() || '';
    if (!/^https?:/i.test(url)) {
      this.io.sendJson({ t: 'security', url, error: 'no_page' });
      return;
    }
    try {
      const result = await checkSecurity(createProbe(await this.requestIdentity()), url);
      if (!this.disposed) this.io.sendJson({ t: 'security', ...result });
    } catch (err) {
      if (!this.disposed) this.io.sendJson({ t: 'security', url, error: 'network', detail: String(err?.message || err).split('\n')[0].slice(0, 200) });
    }
  }

  /** Every link and resource on the page as this device rendered it, checked from the server. */
  async startLinks() {
    const url = this.page?.url() || '';
    if (!/^https?:/i.test(url)) {
      this.io.sendJson({ t: 'links', status: 'error', code: 'no_page' });
      return;
    }
    this.linkJob?.abort();
    const job = new AbortController();
    this.linkJob = job;
    const send = (m) => this.linkJob === job && !this.disposed && this.io.sendJson({ t: 'links', url, ...m });
    try {
      const collected = await this.enqueue(() => this.page.evaluate(collectLinksInPage, { max: MAX_LINKS_PER_PAGE }));
      if (job.signal.aborted) throw Object.assign(new Error('cancelled'), { name: 'AbortError' });
      const checker = createLinkChecker({ ...(await this.requestIdentity()), signal: job.signal });
      send({ status: 'running', done: 0, total: collected.links.length });
      let last = 0;
      const result = await checkCollectedLinks({
        collected,
        checker,
        onProgress: (done, total) => {
          if (Date.now() - last < 400 && done < total) return;
          last = Date.now();
          send({ status: 'running', done, total });
        },
      });
      send({ status: 'done', result });
    } catch (err) {
      if (job.signal.aborted) send({ status: 'cancelled' });
      else send({ status: 'error', error: String(err?.message || err).split('\n')[0].slice(0, 300) });
    } finally {
      if (this.linkJob === job) this.linkJob = null;
    }
  }

  async dispose() {
    this.disposed = true;
    this.lighthouseJob?.handle?.cancel();
    this.linkJob?.abort();
    clearInterval(this.idleTimer);
    for (const [engine, focus] of engineFocus) if (focus.session === this) engineFocus.delete(engine);
    await this.stop();
  }
}

const GUEST = new Set(['mouse', 'tap', 'wheel', 'key', 'text', 'display', 'pause', 'refresh', 'rec_select']);

/**
 * The page of a running web test, lent to the tester for a step only a person can do. The picture and the
 * input of a live device, but the page belongs to the test: it is never opened, restarted or closed here.
 */
export class GuestSession extends Session {
  constructor(io) {
    super(io);
    clearInterval(this.idleTimer); // the test itself ends the waiting
  }

  async adopt({ context, page, viewport, device, engine }) {
    Object.assign(this, { context, page, viewport, device, engine, conditions: null, pointer: null, pendingPick: null });
    const gen = ++this.generation;
    // Once per page: a second tester who takes over finds them there, and lent.to says who gets the messages.
    const lent = (context.__wqaLent ||= { to: null, ready: null });
    lent.to = this;
    lent.ready ||= (async () => {
      await context.exposeBinding('__wqaWebtest', (_source, data) => lent.to?.recorded(data));
      await context.addInitScript(installChooser);
    })();
    await lent.ready;
    await page.evaluate(installChooser).catch(() => {});
    this.io.sendJson({ t: 'ready' });
    await this.startStreaming(gen);
  }

  /** Only what a hand can do. Going elsewhere, other logins and checks are not part of the step. */
  handle(msg) {
    return this.page && GUEST.has(msg?.t) ? super.handle(msg) : Promise.resolve();
  }

  /** What is done by hand is not recorded; only a dropdown has to be shown. */
  recorded(data) {
    if (data?.t === 'options') super.recorded(data);
  }

  recover() {}

  /** Give the page back as it is. */
  async leave() {
    if (!this.page) return;
    const { cdp, context, page, paused, streamMode } = this;
    await within(this.queue, 2000); // a key that is still being pressed is let go first
    if (context.__wqaLent?.to === this) context.__wqaLent.to = null;
    this.generation++;
    this.polling = false;
    this.pollToken = this.castToken = this.streamMode = null;
    this.wakePoll?.();
    this.page = this.context = this.cdp = null;
    for (const [name, focus] of engineFocus) if (focus.session === this) engineFocus.delete(name);
    const tidy = async () => {
      if (cdp) await cdp.detach().catch(() => {}); // ends its screencast too
      if (streamMode === 'cast') await page.screencast.stop().catch(() => {});
      if (paused) await Promise.all(page.frames().map((f) => f.evaluate(releaseMotion).catch(() => {})));
    };
    await within(tidy(), 3000);
  }

  async dispose() {
    this.disposed = true;
    await this.leave();
  }
}
