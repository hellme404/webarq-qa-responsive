/* Mobile App module: an Android phone or emulator in the page (server/mobile.js drives it through adb).
 * On the left the live screen: click, drag and type go to the phone. On the right the tools: the app,
 * evidence for a bug report, conditions, performance, and record & replay (mobile-tests.js).
 * The session lives on the server, so a reload of the page finds the device as it was left. */

import './mobile-strings.js';
import { t } from './i18n.js';
import { el, toast, serverFetch, confirmDialog, downloadBlob, download } from './dom.js';
import { icon, iconText } from './icons.js';
import { initTests, showRun, testsPanel, testsState, refreshTests, onRun, testsBadge, savedTests } from './mobile-tests.js';
import { initLab, labPanel, showAppTest, refreshLab, pauseLab, labBadge, labApks, when, openLater, startAgain, testedPanel, unfollow } from './mobile-lab.js';

export const MOBILE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>';
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  home: svg('<circle cx="12" cy="12" r="6.5"/>'),
  recent: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  wake: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>'),
  power: svg('<path d="M12 4v8"/><path d="M7 7a7 7 0 1 0 10 0"/>'),
};
const SESSION_KEY = 'wqa:mobile';
const TAB_KEY = 'wqa:mobile:tab';
const START_KEY = 'wqa:mobile:start';
const TABS = ['app', 'bug', 'cond', 'perf', 'test'];
const PLATFORM_TOOLS = 'https://developer.android.com/tools/releases/platform-tools';
const LOG_MAX = 3000;
const LOG_SHOWN = 400;

let ctx = { root: null, visible: () => false, badge: () => {}, show: () => {} };
let list = null; // what GET /api/mobile said
let listTimer = null;
let dev = null; // the open device: see open()
let tab = TABS.includes(localStorage.getItem(TAB_KEY)) ? localStorage.getItem(TAB_KEY) : 'app';
let notice = null; // why the phone that was open is not shown any more: { serial, text, elsewhere }, above the list
let start = localStorage.getItem(START_KEY) === 'phones' ? 'phones' : 'lab'; // which tab of the first page
let view = null; // elements of the open device that are updated in place
const net = { pairAddr: '', code: '', addr: '' };
const logView = { text: '', level: 'V', app: true };
let note = '';
let linkDraft = '';

/* ---------------- Server ---------------- */

/** An error of the server ({ code, params, error }) in the tester's language. */
function errorText(e) {
  const params = { ...e.params };
  if (e.code === 'mb_install_failed') {
    const known = t(`mb.ins.${params.reason}`);
    if (known !== `mb.ins.${params.reason}`) params.reason = known;
  }
  const s = e.code ? t(`err.${e.code}`, params) : '';
  return s && s !== `err.${e.code}` ? s : e.error || e.message || String(e.code);
}

async function api(path, { body, method } = {}) {
  const res = await serverFetch(`/api${path}`, { method: method || (body ? 'POST' : 'GET'), headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(errorText({ error: res.statusText, ...out })), { status: res.status, code: out.code });
  return out;
}

/** A command for the open device. */
function call(cmd, args) {
  const d = dev;
  return new Promise((resolve, reject) => {
    if (d?.ws?.readyState !== WebSocket.OPEN) return reject(new Error(t('mb.lost')));
    const id = ++d.seq;
    d.waiting.set(id, { resolve, reject });
    d.ws.send(JSON.stringify({ id, cmd, args }));
  });
}
const tell = (cmd, args) => call(cmd, args).catch((err) => toast(err.message));

/* ---------------- Module life ---------------- */

export function initMobile(c) {
  ctx = { ...ctx, ...c };
  initTests({ api, call, errorText, device: () => (dev?.ready ? dev.state : null), redraw });
  initLab({
    api,
    errorText,
    redraw,
    visible: () => ctx.visible() && (dev ? !!dev.state?.auto : start === 'lab'),
    open,
    upload: uploadFile,
    dropBox,
    tests: savedTests,
    top: () => ctx.root.scrollTo?.({ top: 0, behavior: 'smooth' }),
  });
  document.addEventListener('visibilitychange', watchScreen);
  const serial = sessionStorage.getItem(SESSION_KEY);
  if (serial) open(serial, { quiet: true });
}

/** The module was opened (or the language changed): draw it. */
export function renderMobile() {
  if (!ctx.root) return;
  view = null;
  watchScreen();
  draw();
  refreshTests();
}

/** From the landing page: a saved result is shown on the first page, under the phones or the virtual phones. */
async function openResult(tabId, show, id) {
  try {
    await show(id);
  } catch (err) {
    return toast(err.message);
  }
  start = tabId;
  if (dev) toast(t('mb.closeFirst'), 'info');
  ctx.show();
}
export const openAppTest = (id) => openResult('lab', showAppTest, id);
export const openAppRun = (id) => openResult('phones', showRun, id);

/** Another module is shown: the phone does not have to send its screen. */
export function hideMobile() {
  clearTimeout(listTimer);
  pauseLab();
  watchScreen();
}

function watchScreen() {
  const on = ctx.visible() && document.visibilityState === 'visible';
  if (dev?.ready && dev.watching !== on) {
    dev.watching = on;
    call('view', { on }).catch(() => {});
  }
}

function pushBadge() {
  const run = testsBadge();
  ctx.badge(run || labBadge() || (dev?.ready && dev.state.recording ? 'REC' : null));
}

/** Draw the tools again without losing what is being typed. */
function redraw() {
  pushBadge();
  if (!ctx.visible()) return;
  if (view?.panel) drawPanel();
  else if (!dev) drawList();
  else draw();
}

function draw() {
  if (dev) return drawDevice();
  view = null;
  drawList();
  if (start === 'lab') refreshLab({ all: true });
  else refreshList();
}

/* ---------------- Device list ---------------- */

async function refreshList() {
  clearTimeout(listTimer);
  if (dev || !ctx.visible() || start !== 'phones') return;
  try {
    const next = await api('/mobile');
    const changed = JSON.stringify(next) !== JSON.stringify(list);
    list = next;
    if (changed && !dev && ctx.visible()) drawList();
  } catch (err) {
    if (!list) toast(err.message);
  }
  if (!dev && ctx.visible() && start === 'phones' && list?.adb) listTimer = setTimeout(refreshList, 4000);
}

const btn = (label, onclick, cls = '') => el('button', { type: 'button', className: `btn ${cls}`, textContent: label, onclick });
const card = (title, children, ico = '') => el('div', { className: 'sc-card' }, [title && (ico ? el('h3', { className: 'has-ico' }, iconText(ico, title)) : el('h3', { textContent: title })), ...children]);
const tile = (name) => el('span', { className: 'mb-tile' }, [icon(name)]);
const lead = (text) => el('p', { className: 'sc-note', textContent: text });
const steps = (keys) => el('ol', { className: 'mb-how' }, keys.map((k) => el('li', { textContent: t(k) })));

/** Replace what is on the page but keep the field the tester is typing in, its caret and the scroll position. */
function swap(box, nodes) {
  const active = box.contains(document.activeElement) ? document.activeElement : null;
  const index = active ? [...box.querySelectorAll('input, textarea, select')].indexOf(active) : -1;
  const caret = index >= 0 && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  box.replaceChildren(...nodes.filter(Boolean));
  const again = index >= 0 ? [...box.querySelectorAll('input, textarea, select')][index] : null;
  if (again && again.type === active.type) {
    again.focus({ preventScroll: true });
    if (caret) again.setSelectionRange(...caret);
  }
}

// A page drawn again between pressing and releasing the mouse would swallow the click.
let pressed = false;
let dueList = false;
document.addEventListener('pointerdown', () => (pressed = true), true);
for (const type of ['pointerup', 'pointercancel'])
  document.addEventListener(
    type,
    () =>
      setTimeout(() => {
        pressed = false;
        if (dueList && !dev && ctx.visible()) drawList();
      }),
    true,
  );

function drawList() {
  dueList = pressed;
  if (pressed) return undefined;
  const head = el('div', { className: 'sc-head has-ico' }, [icon('mobile'), el('div', {}, [el('h2', { textContent: t('mb.title') }), el('p', { textContent: t('mb.lead') })])]);
  let box = ctx.root.querySelector(':scope > .sc.mb-list');
  if (!box) ctx.root.replaceChildren((box = el('div', { className: 'sc mb-list' })));
  const tabs = el(
    'div',
    { className: 'sc-tabs mb-start', role: 'tablist' },
    ['lab', 'phones'].map((id) =>
      el('button', {
        type: 'button',
        role: 'tab',
        ariaSelected: String(id === start),
        className: 'has-ico',
        onclick: () => {
          start = id;
          localStorage.setItem(START_KEY, id);
          pauseLab();
          pressed = false;
          draw();
        },
      }, iconText(id === 'lab' ? 'apk' : 'plug', t(`mb.start.${id}`))),
    ),
  );
  const said = notice ? [noticeBar()] : [];
  if (start === 'lab') return swap(box, [head, tabs, ...said, ...labPanel()]);
  const body = !list ? [card('', [lead(t('mb.loading'))])] : list.adb ? deviceCards() : [setupCard()];
  return swap(box, [head, tabs, ...said, ...body, ...(list ? testsPanel() : [])]);
}

function noticeBar() {
  const n = notice;
  return el('div', { className: 'mb-notice', role: 'status' }, [
    el('p', {}, [el('strong', { textContent: n.text }), n.elsewhere && el('span', { textContent: t('mb.notice.goesOn') })]),
    btn(t(n.elsewhere ? 'mb.notice.here' : 'mb.reopen'), () => open(n.serial), 'primary'),
    btn(t('mb.notice.close'), () => ((notice = null), drawList())),
  ]);
}

function setupCard() {
  return card(t('mb.setup.title'), [
    lead(t('mb.setup.lead')),
    steps(['mb.setup.1', 'mb.setup.2', 'mb.setup.3']),
    el('div', { className: 'sc-actions' }, [el('a', { className: 'btn', href: PLATFORM_TOOLS, target: '_blank', rel: 'noopener', textContent: t('mb.setup.link') }), btn(t('mb.recheck'), refreshList, 'primary')]),
  ], 'download');
}

function deviceCards() {
  const rows = list.devices.map((d) => {
    const ready = d.state === 'device';
    const state = ready ? (d.inUse ? t('mb.inUse') : t('mb.state.device')) : d.state === 'unauthorized' || d.state === 'offline' ? t(`mb.state.${d.state}`) : t('mb.state.other', { state: d.state });
    const about = [d.android && `Android ${d.android}`, d.emulator && t('mb.emulator'), d.network && t('mb.wifi'), d.serial].filter(Boolean).join(' · ');
    return el('div', { className: 'mb-row' }, [
      tile(d.emulator ? 'desktop' : 'mobile'),
      el('div', { className: 'mb-row-main' }, [el('strong', { textContent: d.name || d.avd || d.model || d.serial }), el('small', { textContent: about })]),
      el('span', { className: `mb-state ${ready && !d.inUse ? 'ok' : 'wait'}`, textContent: state }),
      ready && Object.assign(btn(t('mb.use'), () => open(d.serial), 'primary small'), { disabled: d.inUse && !d.canTake }),
    ]);
  });
  const avds =
    list.avds &&
    card(
      t('mb.avd.title'),
      list.avds.length
        ? list.avds.map((a) =>
            el('div', { className: 'mb-row' }, [
              tile('desktop'),
              el('div', { className: 'mb-row-main' }, [el('strong', { textContent: a.name.replace(/_/g, ' ') })]),
              a.running
                ? el('span', { className: 'mb-state ok', textContent: t('mb.avd.running') })
                : btn(
                    t('mb.avd.start'),
                    (e) => {
                      e.target.disabled = true;
                      api('/mobile/emulator', { body: { name: a.name } })
                        .then(() => toast(t('mb.avd.starting', { name: a.name }), 'info'))
                        .catch((err) => ((e.target.disabled = false), toast(err.message)));
                    },
                    'small',
                  ),
            ]),
          )
        : [lead(t('mb.avd.none'))],
      'desktop',
    );
  return [card(t('mb.devices'), rows.length ? rows : [el('p', { className: 'sc-empty', textContent: t('mb.noDevices') })], 'mobile'), avds, card(t('mb.how.title'), [steps(['mb.how.1', 'mb.how.2', 'mb.how.3']), wifiForm()], 'plug')];
}

let wifiOpen = false;
function wifiForm() {
  const field = (key, label) => {
    const input = el('input', { type: 'text', className: 'sc-input', value: net[key], spellcheck: false, placeholder: label, oninput: () => (net[key] = input.value) });
    input.setAttribute('aria-label', label);
    return input;
  };
  const go = (label, path, body, done) =>
    btn(label, async (e) => {
      e.target.disabled = true;
      try {
        await api(path, { body: body() });
        toast(t(done), 'info');
        refreshList();
      } catch (err) {
        toast(err.message);
      }
      e.target.disabled = false;
    });
  const box = el('details', { className: 'mb-wifi', open: wifiOpen }, [
    el('summary', { textContent: t('mb.net.title') }),
    lead(t('mb.net.lead')),
    el('div', { className: 'sc-row' }, [field('pairAddr', t('mb.net.pairAddr')), field('code', t('mb.net.code')), go(t('mb.net.pair'), '/mobile/pair', () => ({ address: net.pairAddr, code: net.code }), 'mb.net.paired')]),
    el('div', { className: 'sc-row' }, [field('addr', t('mb.net.addr')), go(t('mb.net.connect'), '/mobile/connect', () => ({ address: net.addr }), 'mb.net.connected')]),
  ]);
  box.addEventListener('toggle', () => (wifiOpen = box.open));
  return box;
}

/* ---------------- The connection to one device ---------------- */

function open(serial, { quiet = false, tries = 0 } = {}) {
  clearTimeout(listTimer);
  notice = null;
  const d = (dev = { serial, ws: null, seq: 0, waiting: new Map(), ready: false, watching: true, state: null, log: [], apps: null, cond: null, upload: null, videoBusy: false });
  sessionStorage.setItem(SESSION_KEY, serial);
  const ws = (d.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/mobile?serial=${encodeURIComponent(serial)}${quiet ? '' : '&take=1'}`));
  ws.binaryType = 'arraybuffer'; // a blob would be copied to another process of the browser and back, for every picture
  const close = (problem) => {
    if (dev !== d) return;
    for (const w of d.waiting.values()) w.reject(new Error(t('mb.lost')));
    d.waiting.clear();
    d.ready = false;
    // Still starting: the list shows how far it is, and opens it when it is ready.
    if (problem?.code === 'mb_virtual_starting') {
      return void openLater(serial).then(
        (starting) => {
          if (dev !== d) return;
          if (starting) start = 'lab';
          leave();
          if (!starting) toast(errorText(problem));
        },
        () => dev === d && leave(),
      );
    }
    // Right after a reload the server may not have noticed yet that the old page is gone.
    if (problem?.code === 'mb_in_use' && quiet && tries < 5) return void setTimeout(() => dev === d && open(serial, { quiet, tries: tries + 1 }), 700);
    if (quiet && !d.state) return leave(); // the device of before the reload is not there any more
    // Not a page of its own: the list stays usable, and says what happened.
    notice = { serial, text: problem ? errorText(problem) : t('mb.lost'), elsewhere: ['mb_taken', 'mb_in_use'].includes(problem?.code) };
    if (d.state?.device?.emulator) start = 'lab';
    leave();
  };
  ws.addEventListener('message', (e) => {
    if (dev !== d) return;
    if (typeof e.data !== 'string') return paint(e.data);
    const msg = JSON.parse(e.data);
    if (msg.t === 'closed') {
      // The automatic test is done with this phone: back to its result.
      if (msg.code === 'mb_auto_done' && d.state?.auto) return void (dev === d && leave());
      d.closing = msg;
      return ws.close();
    }
    onMessage(d, msg);
  });
  ws.addEventListener('close', () => close(d.closing));
  if (ctx.visible()) draw();
}

/** Back to the list, without telling the server (the device is gone or released). */
function leave() {
  const ws = dev?.ws;
  dev = null;
  view = null;
  canvas = null;
  sessionStorage.removeItem(SESSION_KEY);
  ws?.close();
  pushBadge();
  if (ctx.visible()) draw();
}

function onMessage(d, msg) {
  const s = d.state;
  switch (msg.t) {
    case 'reply': {
      const w = d.waiting.get(msg.id);
      d.waiting.delete(msg.id);
      if (msg.error) w?.reject(Object.assign(new Error(errorText(msg)), { code: msg.code }));
      else w?.resolve(msg.result);
      return undefined;
    }
    case 'state':
      d.state = msg;
      d.ready = true;
      testsState(msg);
      loadApps();
      watchScreen();
      pushBadge();
      view = null;
      return ctx.visible() && draw();
    case 'front':
      s.front = msg.pkg;
      if (d.apps && !d.apps.includes(msg.pkg)) loadApps(); // perhaps installed from outside this page
      pickFront();
      drawNow();
      return tab === 'app' ? redraw() : undefined;
    case 'log':
      if (msg.reset) d.log = [];
      d.log.push(...msg.lines);
      if (d.log.length > LOG_MAX) d.log.splice(0, d.log.length - LOG_MAX);
      return drawLog();
    case 'pid':
      for (const l of d.log) if (l.pid === msg.pid) l.app = true;
      return drawLog();
    case 'live':
      s.live = msg.on;
      return undefined;
    case 'starting':
      if (s.starting?.step === 'open' && !msg.starting) waitForApp(s.starting.name);
      s.starting = msg.starting;
      return drawStarting();
    case 'crash':
      s.crashes.push(msg.crash);
      // Parts of Android that are too busy on a slow computer say little about the app under test. Without a
      // name it is no app at all (servers from before 23 Dec 2026 still report those).
      if (msg.crash.app && (!s.pkg || s.pkg === msg.crash.app)) toast(t('mb.bug.crashToast', { app: msg.crash.app, title: msg.crash.title.slice(0, 120) }));
      return redraw();
    case 'video':
      s.video = null;
      d.videoBusy = false;
      if (msg.video) {
        s.videos.push(msg.video);
        toast(t('mb.videoDone', { n: msg.video.n }), 'info');
      } else toast(errorText(msg.error));
      drawBar();
      return redraw();
    case 'perf':
      s.perf = msg.perf;
      return tab === 'perf' ? redraw() : undefined;
    case 'recording':
      s.recording = msg.recording;
      return redraw();
    case 'run':
      onRun(msg.run);
      return redraw();
    case 'screen':
      d.screenProblem = msg.ok ? null : errorText(msg);
      d.screenLost = msg.code === 'mb_screen_lost';
      return drawScreenProblem();
    default:
      return undefined;
  }
}

async function loadApps() {
  try {
    dev.apps = (await call('apps')).apps;
    redraw();
    pickFront();
    await loadFiles();
  } catch {
    /* said by the connection itself */
  }
}

/** Which uploaded file every installed app came from. */
async function loadFiles() {
  const d = dev;
  const r = await call('installed').catch(() => null);
  if (!r || dev !== d) return;
  d.installed = r.installed;
  drawNow();
  if (tab === 'app') redraw();
}

/** The app that is open is the one to test, until the tester picks another. */
function pickFront() {
  const { pkg, front, auto, starting, recording } = dev.state;
  if (dev.picked || pkg || auto || starting || recording || !dev.apps?.includes(front)) return;
  dev.picked = true;
  call('select', { pkg: front }).then(took, () => {});
}

/* ---------------- The phone ---------------- */

let canvas = null; // kept between redraws, so the picture does not blink

/** Pictures arrive faster than a slow browser draws them: only the newest one waits. */
let painting = false;
let nextPicture = null;
async function paint(data) {
  nextPicture = data;
  if (painting) return;
  painting = true;
  while (nextPicture) {
    const now = nextPicture;
    nextPicture = null;
    await paintOne(now).catch(() => {});
  }
  painting = false;
}

const upright = document.createElement('canvas'); // the screen as the phone is held
/**
 * A picture of the live screen: kind (1 RGBA pixels, 2 PNG), quarter turns, width and height in 8 bytes,
 * then the picture. A screenshot over adb is a PNG without those.
 */
async function paintOne(data) {
  const d = dev;
  const head = new Uint8Array(data, 0, 8);
  if (head[0] > 2) return paintShot(new Blob([data]));
  const [kind, turned] = head;
  const h = (head[4] << 8) | head[5];
  const w = (head[2] << 8) | head[3];
  const picture = kind === 1 ? new ImageData(new Uint8ClampedArray(data, 8), w, h) : await createImageBitmap(new Blob([new Uint8Array(data, 8)]));
  if (dev !== d || !canvas) return;
  const draw = (to) => (kind === 1 ? to.putImageData(picture, 0, 0) : to.drawImage(picture, 0, 0));
  fitCanvas(turned % 2 ? h : w, turned % 2 ? w : h);
  if (turned % 2 && d.cond?.held) {
    d.cond.held = false; // another app is in front now, and that one does turn
    if (tab === 'cond') redraw();
  }
  const c = canvas.getContext('2d');
  if (!turned) return draw(c);
  if (upright.width !== w || upright.height !== h) Object.assign(upright, { width: w, height: h });
  draw(upright.getContext('2d'));
  c.save();
  c.translate(canvas.width / 2, canvas.height / 2);
  c.rotate((-turned * Math.PI) / 2);
  c.drawImage(upright, -w / 2, -h / 2);
  c.restore();
}

function fitCanvas(w, h) {
  if (canvas.width === w && canvas.height === h) return;
  canvas.width = w;
  canvas.height = h;
  canvas.style.aspectRatio = `${w} / ${h}`;
  canvas.classList.toggle('wide', w > h);
}

async function paintShot(blob) {
  const d = dev;
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp || dev !== d || !canvas) return bmp?.close();
  fitCanvas(bmp.width, bmp.height);
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close();
}

function makeCanvas() {
  const c = el('canvas', { className: 'mb-screen', width: 360, height: 780, tabIndex: 0 });
  const at = (e) => {
    const r = c.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  };
  const act = (a) => tell('act', a);
  // A phone with a live screen follows the finger. While a test is recorded, taps are sent as a whole:
  // the element under them has to be looked up first.
  const live = () => dev?.state?.live && !dev.state.recording && !dev.state.auto;
  const finger = (s, p) => {
    const sent = call('touch', { s, x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) });
    sent.catch((err) => s === 'down' && toast(err.message));
  };
  let touching = false;
  let moved = null; // newest place of the finger, sent once per picture of the browser
  const follow = () => {
    if (touching && moved) finger('move', moved);
    moved = null;
  };
  c.addEventListener('pointermove', (e) => {
    if (!touching || wheel) return;
    if (!moved) requestAnimationFrame(follow);
    moved = at(e);
  });
  const lift = (p) => {
    touching = false;
    moved = null;
    finger('up', p);
  };
  let down = null;
  c.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    flush();
    if (live()) {
      if (wheel) endWheel();
      touching = true;
      c.setPointerCapture?.(e.pointerId);
      return finger('down', at(e));
    }
    down = { ...at(e), t: performance.now() };
    c.setPointerCapture?.(e.pointerId);
  });
  c.addEventListener('pointerup', (e) => {
    if (touching && !wheel) return lift(at(e));
    if (!down) return;
    const from = down;
    down = null;
    const to = at(e);
    const ms = Math.round(performance.now() - from.t);
    const moved = Math.hypot((to.x - from.x) * to.w, (to.y - from.y) * to.h) > 8;
    if (moved) act({ type: 'swipe', x: from.x, y: from.y, x2: to.x, y2: to.y, ms });
    else act({ type: ms > 550 ? 'long' : 'tap', x: from.x, y: from.y });
    ripple(to);
  });
  c.addEventListener('pointercancel', (e) => {
    down = null;
    if (touching && !wheel) lift(at(e));
  });
  c.addEventListener('contextmenu', (e) => e.preventDefault());

  // The wheel: one swipe for the turns made within a moment.
  let wheel = null;
  const endWheel = () => {
    clearTimeout(wheel.timer);
    const { p } = wheel;
    wheel = null;
    lift(p);
  };
  c.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = at(e);
      if (live() && (!touching || wheel)) {
        // On a live screen: a finger that drags along with the wheel, and starts again at the edge.
        const dy = (e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY) / p.h;
        if (wheel && (wheel.p.y - dy < 0.1 || wheel.p.y - dy > 0.9)) endWheel();
        if (!wheel) {
          wheel = { p: { x: p.x, y: Math.min(0.8, Math.max(0.2, p.y)) } };
          touching = true;
          finger('down', wheel.p);
        }
        wheel.p = { x: wheel.p.x, y: Math.min(0.92, Math.max(0.08, wheel.p.y - dy)) };
        finger('move', wheel.p);
        clearTimeout(wheel.timer);
        wheel.timer = setTimeout(endWheel, 160);
        return;
      }
      if (!wheel) {
        wheel = { p, dy: 0 };
        setTimeout(() => {
          const { p: from, dy } = wheel;
          wheel = null;
          const len = Math.max(-0.5, Math.min(0.5, dy / from.h));
          if (Math.abs(len) < 0.02) return;
          const y = Math.min(0.85, Math.max(0.15, from.y));
          act({ type: 'swipe', x: from.x, y, x2: from.x, y2: Math.min(0.95, Math.max(0.05, y - len)), ms: 250 });
        }, 180);
      }
      wheel.dy += e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    },
    { passive: false },
  );

  // The keyboard: letters typed quickly go as one text, which is much faster than one by one.
  let typed = '';
  let timer = null;
  function flush() {
    clearTimeout(timer);
    if (typed) act({ type: 'text', text: typed });
    typed = '';
  }
  const KEYS = { Enter: 'enter', Backspace: 'delete', Escape: 'back', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  c.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYS[e.key]) {
      flush();
      act({ type: 'key', key: KEYS[e.key] });
    } else if (e.key.length === 1) {
      typed += e.key;
      clearTimeout(timer);
      timer = setTimeout(flush, live() ? 40 : 300); // a phone over adb takes a moment for every text
    } else return;
    e.preventDefault();
  });
  c.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain');
    if (text) act({ type: 'text', text: text.slice(0, 1000) });
  });
  return c;
}

/** Shows where was clicked: the phone itself answers a moment later. */
function ripple({ x, y }) {
  const box = canvas?.parentElement;
  if (!box) return;
  const dot = el('i', { className: 'mb-ripple' });
  dot.style.left = `${canvas.offsetLeft + x * canvas.offsetWidth}px`;
  dot.style.top = `${canvas.offsetTop + y * canvas.offsetHeight}px`;
  box.append(dot);
  setTimeout(() => dot.remove(), 500);
}

function drawDevice() {
  const d = dev;
  if (!d.ready) {
    view = null;
    const what = card('', [el('p', { className: 'mb-booting' }, [el('i', { className: 'spinner', ariaHidden: 'true' }), el('span', { textContent: t('mb.opening') })])]);
    return ctx.root.replaceChildren(el('div', { className: 'sc' }, [el('div', { className: 'sc-head' }, [el('h2', { textContent: t('mb.title') })]), what]));
  }
  const { device } = d.state;
  canvas ??= makeCanvas();
  canvas.setAttribute('aria-label', t('mb.screenLabel'));
  canvas.setAttribute('role', 'application');
  const key = (k) => {
    const b = el('button', { type: 'button', className: 'icon-btn', innerHTML: ICONS[k], title: t(`mb.key.${k}`), onclick: () => tell('act', { type: 'key', key: k }) });
    b.setAttribute('aria-label', t(`mb.key.${k}`));
    return b;
  };
  const text = el('input', { type: 'text', className: 'sc-input', placeholder: t('mb.typePh'), autocomplete: 'off', spellcheck: false });
  const secret = el('input', { type: 'checkbox', onchange: () => (text.type = secret.checked ? 'password' : 'text') });
  const typing = el('form', { className: 'mb-type' }, [text, el('label', { className: 'toggle', title: t('mb.secretTitle') }, [secret, t('mb.secret')]), el('button', { type: 'submit', className: 'btn small', textContent: t('mb.send') })]);
  typing.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!text.value) return;
    call('act', { type: 'text', text: text.value, secret: secret.checked })
      .then(() => (text.value = ''))
      .catch((err) => toast(err.message));
  });
  view = {
    screen: el('div', { className: 'mb-phone' }, [canvas]),
    starting: el('p', { className: 'mb-starting', hidden: true, role: 'status' }),
    now: el('p', { className: 'mb-now', hidden: true }),
    problem: el('p', { className: 'mb-problem', hidden: true }),
    bar: el('div', { className: 'mb-bar' }),
    tabs: el('div', { className: 'sc-tabs', role: 'tablist' }),
    panel: el('div', { className: 'mb-panel' }),
  };
  ctx.root.replaceChildren(
    el('div', { className: 'sc mb' }, [
      el('div', { className: 'mb-head' }, [
        el('div', {}, [el('h2', { textContent: device.name }), el('p', { className: 'sc-note', textContent: [`Android ${device.android}`, device.emulator && t('mb.emulator'), device.abi, d.serial].filter(Boolean).join(' · ') })]),
        d.state.auto ? btn(t('mb.auto.close'), () => (unfollow(), leave())) : Object.assign(btn(t('mb.release'), release, 'danger'), { title: t('mb.releaseTitle') }),
      ]),
      d.state.auto && el('p', { className: 'sc-skip', textContent: t('mb.auto.note') }),
      el('div', { className: 'mb-cols' }, [
        el('div', { className: 'mb-left' }, d.state.auto ? [view.screen, view.problem] : [view.now, view.starting, view.screen, view.problem, el('div', { className: 'mb-keys' }, ['back', 'home', 'recent', 'wake', 'power'].map(key)), view.bar, typing, el('p', { className: 'sc-hist-note', textContent: t('mb.screenHint') })]),
        el('div', { className: 'mb-right' }, [view.tabs, view.panel]),
      ]),
    ]),
  );
  drawNow();
  drawStarting();
  drawScreenProblem();
  drawBar();
  drawPanel();
  if (d.state.auto) refreshLab();
}

/** Above the screen: which app is on it, and from which file. Builds of one app look the same. */
function drawNow() {
  if (!view?.now) return;
  const { front } = dev.state;
  view.now.hidden = !front || !dev.apps;
  if (view.now.hidden) return;
  const mine = dev.apps.includes(front);
  const file = dev.installed?.find((x) => x.pkg === front);
  view.now.replaceChildren(
    mine ? el('span', { className: 'mb-state ok', textContent: t('mb.now.open') }) : '',
    el(mine ? 'strong' : 'span', { textContent: mine ? file?.name || front : t('mb.now.none') }),
    mine && file ? el('small', { textContent: file.name || !file.read ? front : t('mb.now.other') }) : '',
  );
}

/** The app this phone was started for is being installed and opened. */
function drawStarting() {
  if (!view?.starting) return;
  const x = dev.state.starting || (dev.loading && { step: 'load', name: dev.loading });
  view.starting.hidden = !x;
  if (!x) return;
  view.starting.classList.toggle('bad', x.step === 'bad');
  view.starting.textContent = x.step === 'bad' ? `${x.name}: ${errorText(x)}` : t(`mb.starting.${x.step}`, { name: x.name });
}

/** An app that was opened shows an empty screen at first, half a minute on a virtual phone: say so until there is something to see. */
function waitForApp(name) {
  const d = dev;
  const from = Date.now();
  let seen = 0;
  d.loading = name;
  drawStarting();
  const look = () => {
    if (dev !== d || d.loading !== name) return;
    seen = blankScreen() ? 0 : seen + 1;
    if (seen < 2 && Date.now() - from < 90_000) return void setTimeout(look, 700);
    d.loading = null;
    drawStarting();
  };
  setTimeout(look, 1000);
}

const small = Object.assign(document.createElement('canvas'), { width: 30, height: 60 });
/** One colour between the status bar and the buttons at the bottom. */
function blankScreen() {
  if (!canvas?.width) return true;
  const c = small.getContext('2d', { willReadFrequently: true });
  c.drawImage(canvas, 0, canvas.height * 0.07, canvas.width, canvas.height * 0.85, 0, 0, 30, 60);
  const px = c.getImageData(0, 0, 30, 60).data;
  for (let i = 4; i < px.length; i += 4) if (Math.abs(px[i] - px[0]) + Math.abs(px[i + 1] - px[1]) + Math.abs(px[i + 2] - px[2]) > 24) return false;
  return true;
}

async function openApp(name) {
  const r = await call('app', { action: 'open' });
  waitForApp(name);
  return r;
}
/** After an APK was installed here: open it, as somebody who installs it wants to see it. */
async function installed(r, name) {
  took(r);
  loadFiles();
  if (!r.pkg || dev.state.recording) return;
  took(await openApp(name));
}

function drawScreenProblem() {
  if (!view?.problem) return;
  view.problem.hidden = !dev.screenProblem;
  view.problem.replaceChildren(
    dev.screenProblem || '',
    dev.screenLost
      ? action(
          t('mb.lab.again'),
          async () => {
            const { serial } = dev;
            await call('release').catch(() => {});
            leave();
            await startAgain(serial);
          },
          'small primary',
        )
      : '',
  );
}

/** Screenshot and video buttons. */
function drawBar() {
  if (!view?.bar) return;
  const s = dev.state;
  const shot = btn(t('mb.shot'), async () => {
    shot.disabled = true;
    try {
      const x = await call('shot');
      s.shots.push(x);
      toast(t('mb.shotDone', { n: x.n }), 'info');
      redraw();
    } catch (err) {
      toast(err.message);
    }
    shot.disabled = false;
  });
  const clock = () => {
    const sec = Math.max(0, Math.round((Date.now() - s.video.at) / 1000));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  };
  const video = btn(dev.videoBusy ? t('mb.videoSaving') : s.video ? t('mb.videoStop', { t: clock() }) : t('mb.video'), async () => {
    try {
      if (s.video) {
        dev.videoBusy = true;
        drawBar();
        await call('videoStop');
      } else {
        s.video = await call('videoStart');
        drawBar();
      }
    } catch (err) {
      dev.videoBusy = false;
      toast(err.message);
      drawBar();
    }
  });
  video.disabled = dev.videoBusy;
  video.classList.toggle('danger', !!s.video);
  view.bar.replaceChildren(shot, video);
  clearTimeout(view.clock);
  if (s.video && !dev.videoBusy) view.clock = setTimeout(drawBar, 1000);
}

async function release() {
  const s = dev.state;
  if ((s.shots.length || s.videos.length || s.crashes.length) && !(await confirmDialog({ title: t('mb.release'), text: t('mb.releaseAsk'), ok: t('mb.release') }))) return;
  await call('release').catch((err) => toast(err.message));
  list = null;
  leave();
}

/* ---------------- Tools ---------------- */

function drawPanel() {
  if (!view?.panel || !dev?.ready) return;
  const s = dev.state;
  // Nothing can be changed during an automatic test: how far it is instead of the tools.
  view.tabs.hidden = !!s.auto;
  if (s.auto) return view.panel.replaceChildren(...testedPanel());
  const count = { bug: s.crashes.length };
  view.tabs.replaceChildren(
    ...TABS.map((id) =>
      el(
        'button',
        {
          type: 'button',
          role: 'tab',
          ariaSelected: String(id === tab),
          onclick: () => {
            tab = id;
            localStorage.setItem(TAB_KEY, id);
            drawPanel();
            if (id === 'cond') loadConditions();
          },
        },
        [t(`mb.tab.${id}`), count[id] ? el('span', { className: 'count', textContent: count[id] }) : null, id === 'test' && s.recording ? el('i', { className: 'mb-dot' }) : null],
      ),
    ),
  );
  view.log = null;
  swap(view.panel, { app: appPanel, bug: bugPanel, cond: condPanel, perf: perfPanel, test: testsPanel }[tab]());
  if (tab === 'bug') drawLog();
  if (tab === 'cond' && !dev.cond && !dev.condLoading) loadConditions();
}

/** Runs an action of a button, which is off until the phone answered. */
const action = (label, fn, cls) =>
  btn(
    label,
    async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      try {
        await fn();
      } catch (err) {
        toast(err.message);
      }
      b.disabled = false;
    },
    cls,
  );
const took = (r) => {
  if (r.apps) dev.apps = r.apps;
  if ('app' in r) dev.state.app = r.app;
  if ('pkg' in r) dev.state.pkg = r.pkg;
  if (r.conditions) dev.cond = r.conditions;
  redraw();
};

/* ---- App ---- */

function appPanel() {
  const { pkg, app } = dev.state;
  const pick = el('select', { disabled: !dev.apps }, [el('option', { value: '', textContent: t('mb.app.none') }), ...(dev.apps || []).map((p) => el('option', { value: p, textContent: p, selected: p === pkg }))]);
  pick.addEventListener('change', () => {
    dev.cond = null;
    dev.picked = true;
    call('select', { pkg: pick.value || null })
      .then(took)
      .catch((err) => toast(err.message));
  });
  const ask = (what) => async () => {
    if (what === 'clear' || what === 'uninstall') {
      const sure = await confirmDialog({ title: t(`mb.app.${what}`), text: t(`mb.app.${what}Ask`, { pkg }), ok: t(`mb.app.${what}`) });
      if (!sure) return;
    }
    const r = what === 'open' ? await openApp(pkg) : await call('app', { action: what });
    if (what === 'uninstall') await loadApps();
    took(r);
  };
  const file = dev.installed?.find((x) => x.pkg === pkg);
  const facts = app && [
    file?.read && ['mb.app.file', file.name || t('mb.now.other')],
    ['mb.app.version', `${app.versionName || '?'} (${app.versionCode || '?'})`],
    ['mb.app.sdk', t('mb.app.sdkText', { min: app.minSdk ?? '?', target: app.targetSdk ?? '?' })],
    ['mb.app.debug', t(app.debuggable ? 'mb.app.debugYes' : 'mb.app.debugNo')],
  ];
  const link = el('input', { type: 'text', className: 'sc-input', placeholder: 'myapp://product/1', value: linkDraft, spellcheck: false, oninput: () => (linkDraft = link.value) });
  link.setAttribute('aria-label', t('mb.link.title'));
  const openLink = action(t('mb.link.open'), () => call('link', { url: link.value }));
  link.addEventListener('keydown', (e) => e.key === 'Enter' && openLink.click());
  return [
    card(t('mb.app.pick'), [
      el('div', { className: 'sc-row' }, [pick]),
      dev.apps && !dev.apps.length ? lead(t('mb.app.empty')) : null,
      pkg && el('div', { className: 'sc-actions mb-gap' }, [action(t('mb.app.open'), ask('open'), 'primary'), action(t('mb.app.stop'), ask('stop')), action(t('mb.app.clear'), ask('clear'), 'danger'), action(t('mb.app.uninstall'), ask('uninstall'), 'danger')]),
      facts && el('dl', { className: 'mb-facts' }, facts.filter(Boolean).flatMap(([k, v]) => [el('dt', { textContent: t(k) }), el('dd', { textContent: v })])),
    ]),
    card(t('mb.install.title'), [installBox(), uploadedApks()]),
    card(t('mb.link.title'), [lead(t('mb.link.lead')), el('div', { className: 'sc-row mb-gap' }, [link, openLink])]),
  ];
}

const installBox = () => dropBox({ upload: dev.upload, label: t('mb.install.pick'), onFile: install });

/** A field for one APK: click or drop; while it is sent, how far it is. */
function dropBox({ upload, label, onFile }) {
  if (upload) return el('div', { className: 'mb-drop busy' }, [el('span', { textContent: upload.pct < 100 ? t('mb.install.sending', upload) : t('mb.install.installing', upload) }), el('progress', { max: 100, value: upload.pct })]);
  const take = (f) => {
    const max = (list?.limits || { apkMb: 1024 }).apkMb;
    if (!f) return;
    if (!/\.apk$/i.test(f.name)) toast(t('err.mb_not_apk'));
    else if (f.size > max * 1024 * 1024) toast(t('err.mb_apk_big', { mb: max }));
    else onFile(f);
  };
  const file = el('input', { type: 'file', accept: '.apk', className: 'mb-file', onchange: () => take(file.files[0]) });
  const box = el('label', { className: 'mb-drop' }, [file, icon('upload'), el('span', { textContent: label })]);
  box.addEventListener('dragover', (e) => (e.preventDefault(), box.classList.add('over')));
  box.addEventListener('dragleave', () => box.classList.remove('over'));
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    box.classList.remove('over');
    take(e.dataTransfer.files[0]);
  });
  return box;
}

/** Send an APK as the body of a request. fetch() cannot say how much was sent. */
function uploadFile({ url, file, progress, done }) {
  const x = new XMLHttpRequest();
  let last = 0;
  const end = () => {
    let body = {};
    try {
      body = JSON.parse(x.responseText);
    } catch {
      /* no answer */
    }
    if (x.status === 200) done(null, body);
    else done(new Error(x.status ? errorText(body) : t('err.server_unreachable')));
  };
  x.open('POST', url);
  x.setRequestHeader('content-type', 'application/vnd.android.package-archive');
  x.upload.addEventListener('progress', (e) => {
    const pct = Math.round((e.loaded / e.total) * 100);
    if (pct !== last) progress((last = pct));
  });
  x.addEventListener('load', end);
  x.addEventListener('error', end);
  x.send(file);
}

function install(file) {
  const d = dev;
  d.upload = { name: file.name, pct: 0 };
  redraw();
  uploadFile({
    url: `/api/mobile/session/${d.state.id}/apk?name=${encodeURIComponent(file.name)}`,
    file,
    progress: (pct) => {
      d.upload = { name: file.name, pct };
      if (tab === 'app') redraw();
    },
    done: (err, body) => {
      d.upload = null;
      if (dev !== d) return;
      if (err) {
        toast(err.message);
        redraw();
        return;
      }
      toast(t('mb.install.done', { name: file.name }), 'info');
      d.cond = null;
      installed(body, file.name).catch((e) => toast(e.message));
    },
  });
}

/** The APKs uploaded for "Test an APK" can be installed here as well. */
function uploadedApks() {
  const apks = labApks();
  if (!apks.length || dev.upload) return null;
  return el(
    'div',
    { className: 'mb-gap' },
    apks.map((x) => {
      const on = !!dev.installed?.some((i) => i.apks.includes(x.id)) && !!dev.apps?.includes(x.pkg);
      const open = on && dev.state.front === x.pkg;
      const button = on
        ? action(
            t('mb.app.open'),
            async () => {
              dev.cond = null;
              dev.picked = true;
              took(await call('select', { pkg: x.pkg }));
              took(await openApp(x.name));
            },
            'small',
          )
        : action(
            t('mb.install.this'),
            async () => {
              const r = await call('installApk', { apk: x.id });
              toast(t('mb.install.done', { name: x.name }), 'info');
              dev.cond = null;
              await installed(r, x.name);
            },
            'small',
          );
      return el('div', { className: `mb-row${open ? ' mb-open' : ''}` }, [
        el('div', { className: 'mb-row-main' }, [el('strong', { textContent: x.name }), el('small', { textContent: [x.pkg, x.versionName && `v${x.versionName}`, t('mb.install.at', { at: when(x.at) })].filter(Boolean).join(' · ') })]),
        on && el('span', { className: `mb-state${open ? ' ok' : ' on'}`, textContent: t(open ? 'mb.now.open' : 'mb.now.on') }),
        !open && button,
      ]);
    }),
  );
}

/* ---- Bug evidence ---- */

function bugPanel() {
  const s = dev.state;
  const area = el('textarea', { value: note, placeholder: t('mb.bug.notePh'), rows: 3, oninput: () => (note = area.value) });
  area.setAttribute('aria-label', t('mb.bug.report'));
  const report = action(
    t('mb.bug.download'),
    async () => {
      const res = await serverFetch(`/api/mobile/session/${s.id}/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lang: document.documentElement.lang, note }) });
      if (!res.ok) throw new Error(errorText(await res.json().catch(() => ({ error: res.statusText }))));
      const name = res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] || 'bug.zip';
      downloadBlob(await res.blob(), name);
    },
    'primary',
  );
  const media = [
    ...s.shots.map((x) => el('a', { href: `/api/mobile/session/${s.id}/shot/${x.n}`, target: '_blank', rel: 'noopener', title: `${t('mb.shot')} ${x.n}` }, [el('img', { src: `/api/mobile/session/${s.id}/shot/${x.n}`, alt: `${t('mb.shot')} ${x.n}`, loading: 'lazy' })])),
    ...s.videos.map((x) => el('video', { src: `/api/mobile/session/${s.id}/video/${x.n}`, controls: true, preload: 'metadata' })),
  ];
  const filter = el('input', { type: 'text', value: logView.text, placeholder: t('mb.log.filter'), spellcheck: false, oninput: () => ((logView.text = filter.value), drawLog()) });
  filter.setAttribute('aria-label', t('mb.log.filter'));
  const level = el('select', { onchange: () => ((logView.level = level.value), drawLog()) }, [['V', 'mb.log.all'], ['W', 'mb.log.W'], ['E', 'mb.log.E']].map(([v, k]) => el('option', { value: v, textContent: t(k), selected: v === logView.level })));
  level.setAttribute('aria-label', t('mb.log.level'));
  const only = el('input', { type: 'checkbox', checked: logView.app && !!s.pkg, disabled: !s.pkg, onchange: () => ((logView.app = only.checked), drawLog()) });
  view.log = el('div', { className: 'mb-log', tabIndex: 0 });
  return [
    card(t('mb.bug.crashes'), s.crashes.length ? [...s.crashes].reverse().map((c) => el('details', { className: 'mb-crash' }, [el('summary', {}, [el('b', { textContent: `${t(`mb.crash.${c.type}`)} · ${c.app || '?'} · ${c.time.slice(6, 14)}` }), el('span', { textContent: c.title })]), el('pre', { textContent: c.text })])) : [el('p', { className: 'sc-empty', textContent: t('mb.bug.noCrash') })]),
    card(t('mb.bug.media'), [media.length ? el('div', { className: 'mb-media' }, media) : el('p', { className: 'sc-empty', textContent: t('mb.bug.noMedia') })]),
    card(t('mb.bug.report'), [lead(t('mb.bug.reportLead')), el('div', { className: 'sc-form mb-gap' }, [area]), el('div', { className: 'sc-actions mb-end' }, [report])]),
    card(t('mb.log.title'), [el('div', { className: 'sc-filter' }, [filter, level, el('label', { className: 'toggle' }, [only, t('mb.log.app')]), btn(t('mb.log.clear'), () => ((dev.log = []), drawLog()), 'small')]), view.log]),
  ];
}

let logDue = false;
function drawLog() {
  if (logDue || !view?.log) return;
  logDue = true;
  setTimeout(() => {
    logDue = false;
    const box = view?.log;
    if (!box || !dev?.ready) return;
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    const want = logView.text.trim().toLowerCase();
    const levels = logView.level === 'E' ? 'EF' : logView.level === 'W' ? 'WEF' : 'VDIWEF';
    const onlyApp = logView.app && dev.state.pkg;
    const lines = dev.log.filter((l) => levels.includes(l.level) && (!onlyApp || l.app) && (!want || `${l.tag} ${l.text}`.toLowerCase().includes(want))).slice(-LOG_SHOWN);
    box.replaceChildren(...(lines.length ? lines.map((l) => el('div', { className: `l-${l.level}` }, [el('time', { textContent: l.time.slice(6) }), el('b', { textContent: `${l.level}/${l.tag}` }), el('span', { textContent: l.text })])) : [el('p', { className: 'sc-empty', textContent: t('mb.log.empty') })]));
    if (atEnd) box.scrollTop = box.scrollHeight;
  }, 150);
}

/* ---- Conditions ---- */

async function loadConditions() {
  const d = dev;
  if (!d?.ready || d.condLoading) return;
  d.condLoading = true;
  try {
    d.cond = await call('conditions');
  } catch (err) {
    d.cond = {};
    toast(err.message);
  }
  d.condLoading = false;
  if (dev === d && tab === 'cond') redraw();
}

const LOCALES = [['', 'mb.cond.localeDefault'], ['id-ID', 'Bahasa Indonesia'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['ar', 'العربية (RTL)'], ['zh-CN', '简体中文'], ['ja-JP', '日本語'], ['de-DE', 'Deutsch']];

/** One after the other: a change takes a virtual phone seconds, and what is clicked meanwhile must not get lost. */
async function setCondition(key, value) {
  const d = dev;
  const wait = (d.condWait ||= new Map());
  wait.set(key === 'permission' ? value.name : key, { key, value }); // the last choice counts
  redraw();
  if (d.condBusy) return;
  d.condBusy = true;
  while (wait.size && dev === d) {
    const [id, next] = wait.entries().next().value;
    const answer = await call('condition', next).catch((err) => err);
    if (wait.get(id) === next) wait.delete(id);
    if (dev !== d) break;
    if (answer instanceof Error) {
      toast(answer.message);
      redraw();
    } else took(answer);
  }
  d.condBusy = false;
}

function condPanel() {
  const c = dev.cond;
  const { app, pkg, device, fontScales } = dev.state;
  if (!c) return [card('', [lead(t('mb.loading'))])];
  const wait = dev.condWait || new Map();
  const shown = (key) => (wait.has(key) ? wait.get(key).value : c[key]);
  const info = (key, text) => (wait.has(key) ? t('mb.cond.changing') : text);
  const seg = (options, value, pick, disabled) => el('div', { className: 'seg', role: 'group' }, options.map(([v, label]) => el('button', { type: 'button', className: v === value ? 'on' : '', ariaPressed: String(v === value), textContent: label, disabled: !!disabled, onclick: () => v !== value && pick(v) })));
  const row = (label, control, info) => el('div', { className: 'mb-cond' }, [el('span', { textContent: label }), el('div', {}, [control, info && el('small', { textContent: info })])]);
  const locales = LOCALES.some(([v]) => v === c.locale) || !c.locale ? LOCALES : [...LOCALES, [c.locale, c.locale]];
  const locale = el('select', { disabled: c.locale === null, onchange: () => setCondition('locale', locale.value) }, locales.map(([v, label]) => el('option', { value: v, textContent: v ? label : t(label), selected: v === (shown('locale') || '') })));
  const perms = (app?.permissions || []).map((p) => {
    const box = el('input', { type: 'checkbox', checked: wait.has(p.name) ? wait.get(p.name).value.granted : p.granted, onchange: () => setCondition('permission', { name: p.name, granted: box.checked }) });
    return el('label', { className: 'toggle', title: p.name }, [box, p.name.replace(/^.*\./, '').replace(/_/g, ' ').toLowerCase()]);
  });
  return [
    card('', [
      lead(t('mb.cond.lead')),
      row(t('mb.cond.dark'), seg([[false, t('mb.cond.off')], [true, t('mb.cond.on')]], shown('dark'), (v) => setCondition('dark', v)), info('dark')),
      row(t('mb.cond.font'), seg(fontScales.map((v) => [v, `${Math.round(v * 100)}%`]), shown('font'), (v) => setCondition('font', v)), info('font')),
      row(t('mb.cond.rotation'), seg(['auto', 'portrait', 'landscape'].map((v) => [v, t(`mb.cond.${v}`)]), shown('rotation'), (v) => setCondition('rotation', v)), info('rotation', c.held && t('mb.cond.held'))),
      row(t('mb.cond.net'), seg([[false, t('mb.cond.online')], [true, t('mb.cond.offline')]], shown('offline'), (v) => setCondition('offline', v), c.network), info('offline', c.network && t('mb.cond.netNote'))),
      row(t('mb.cond.locale'), locale, info('locale', device.sdk < 33 ? t('mb.cond.localeOld') : !pkg && t('mb.needApp'))),
      el('div', { className: 'sc-actions mb-end' }, [
        pkg &&
          action(t('mb.cond.reopen'), async () => {
            await call('app', { action: 'stop' });
            took(await openApp(pkg));
          }),
        Object.assign(
          action(t('mb.cond.restore'), async () => {
            took(await call('restore'));
            toast(t('mb.cond.restored'), 'info');
          }),
          { disabled: !c.changed?.length || wait.size > 0 },
        ),
      ]),
    ]),
    card(t('mb.cond.perms'), !pkg ? [lead(t('mb.needApp'))] : perms.length ? [lead(t('mb.cond.permsNote')), el('div', { className: 'mb-perms' }, perms)] : [lead(t('mb.cond.noPerms'))]),
  ];
}

/* ---- Performance ---- */

const nf = (v, digits = 0) => v.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: digits });
const stat = (label, value, info, cls = '') => el('div', { className: `sc-stat ${cls}` }, [el('small', { textContent: label }), el('strong', { textContent: value }), info && el('small', { textContent: info })]);

function perfPanel() {
  const { pkg, app, perf: shown } = dev.state;
  if (!pkg) return [card('', [lead(t('mb.needApp'))])];
  const p = shown.pkg === pkg ? shown : { starts: [], samples: [], frames: null, on: false, measuring: false, limitMs: shown.limitMs };
  const total = list?.limits?.coldStarts || 5;
  const slow = p.medianMs >= p.limitMs;
  const measure = action(p.measuring ? t('mb.perf.measuring', { n: Math.min(total, p.starts.length + 1), total }) : t('mb.perf.measure'), () => call('coldStarts'), 'primary');
  const watch = action(t(p.on ? 'mb.perf.stop' : 'mb.perf.watch'), () => call('watchPerf', { on: !p.on }).then((perf) => ((dev.state.perf = perf), setTimeout(redraw))), p.on ? 'danger' : 'primary');
  const mem = p.samples.filter((s) => s.mb !== null);
  const cpu = p.samples.filter((s) => s.cpu !== null);
  const now = p.samples.at(-1);
  const csv = btn(t('mb.perf.csv'), () => download(`/api/mobile/session/${dev.state.id}/performance.csv`, ''), 'small');
  csv.disabled = !p.starts.length && !p.samples.length;
  return [
    app?.debuggable && el('p', { className: 'sc-skip', textContent: t('mb.perf.debugNote') }),
    card(t('mb.perf.start'), [
      lead(t('mb.perf.startLead', { n: total, s: p.limitMs / 1000 })),
      el('div', { className: 'sc-actions mb-gap' }, [Object.assign(measure, { disabled: p.measuring || p.on })]),
      p.starts.length > 0 && el('div', { className: 'sc-cards mb-gap' }, [stat(t('mb.perf.median'), `${nf(p.medianMs)} ms`, t('mb.perf.runs', { list: p.starts.map((s) => `${nf(s.ms)} ms`).join(', ') }), p.measuring ? '' : slow ? 'fail' : 'pass')]),
    ]),
    card(t('mb.perf.use'), [
      lead(t('mb.perf.useLead')),
      el('div', { className: 'sc-actions mb-gap' }, [Object.assign(watch, { disabled: p.measuring }), csv]),
      p.samples.length > 0 &&
        el('div', { className: 'sc-cards mb-gap' }, [
          stat(t('mb.perf.memNow'), now.mb === null ? '–' : `${nf(now.mb)} MB`, now.mb === null ? t('mb.perf.notRunning') : ''),
          stat(t('mb.perf.memPeak'), mem.length ? `${nf(Math.max(...mem.map((s) => s.mb)))} MB` : '–'),
          stat(t('mb.perf.cpuAvg'), cpu.length ? `${nf(cpu.reduce((n, s) => n + s.cpu, 0) / cpu.length)}%` : '–', t('mb.perf.cpuNote')),
          stat(t('mb.perf.jank'), p.frames ? `${nf((p.frames.janky / p.frames.total) * 100, 1)}%` : '–', p.frames ? t('mb.perf.jankNote', { janky: nf(p.frames.janky), total: nf(p.frames.total), p95: p.frames.p95 ?? '?' }) : t('mb.perf.noFrames')),
        ]),
      ...(p.samples.length > 1 ? [chart(t('mb.perf.chart.mem'), mem, 'mb', 'MB'), chart(t('mb.perf.chart.cpu'), cpu, 'cpu', '%')] : p.samples.length ? [lead(t('mb.perf.chartEmpty'))] : []),
    ]),
  ];
}

/** One line over time, with the nearest measurement on hover. Same look as the load test charts. */
function chart(title, samples, key, unit) {
  if (samples.length < 2) return null;
  const [W, H] = [640, 170];
  const pad = { l: 46, r: 12, t: 10, b: 24 };
  const top = Math.max(...samples.map((s) => s[key]), 1);
  const unitSize = 10 ** Math.floor(Math.log10(top));
  const max = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((f) => f * unitSize).find((v) => v >= top);
  const [t0, t1] = [samples[0].t, samples.at(-1).t];
  const x = (v) => pad.l + ((v - t0) / Math.max(0.1, t1 - t0)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const grid = [0, 0.5, 1].map((f) => `<line class="lt-grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(max * f)}" y2="${y(max * f)}"/><text class="lt-axis" x="${pad.l - 6}" y="${y(max * f) + 4}" text-anchor="end">${nf(max * f, 1)}</text>`).join('');
  const ticks = [[t0, 'start'], [(t0 + t1) / 2, 'middle'], [t1, 'end']].map(([v, a]) => `<text class="lt-axis" x="${x(v)}" y="${H - 6}" text-anchor="${a}">${nf(v)} s</text>`).join('');
  const plot = el('div', { className: 'lt-plot' });
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">${grid}${ticks}<polyline class="lt-line lt-s-main" points="${samples.map((s) => `${x(s.t).toFixed(1)},${y(s[key]).toFixed(1)}`).join(' ')}"/><line class="lt-cross" y1="${pad.t}" y2="${H - pad.b}" visibility="hidden"/></svg>`;
  plot.firstChild.setAttribute('aria-label', title);
  const cross = plot.querySelector('.lt-cross');
  const tip = el('div', { className: 'lt-tip', hidden: true });
  plot.append(tip);
  plot.addEventListener('pointermove', (e) => {
    const box = plot.getBoundingClientRect();
    const at = t0 + (((e.clientX - box.left) / box.width) * W - pad.l) / ((W - pad.l - pad.r) / Math.max(0.1, t1 - t0));
    const s = samples.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a));
    for (const a of ['x1', 'x2']) cross.setAttribute(a, x(s.t));
    cross.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.textContent = `${nf(s.t, 1)} s: ${nf(s[key], 1)} ${unit}`;
    tip.style.left = `${Math.min(Math.max((x(s.t) / W) * box.width + 12, 0), box.width - tip.offsetWidth - 4)}px`;
  });
  plot.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });
  return el('figure', { className: 'lt-chart' }, [el('figcaption', { textContent: title }), plot]);
}
