/* WEBARQ QA · Responsive Live — client */

import { t, applyI18n, getLang, setLang, getLocale, addStrings } from './i18n.js';
import { $, el, toast, download, hostOf } from './dom.js';
import { initLogins, startExtras, onPaneMessage, shareLoginFrom, openLoginsModal, renderModal as renderLoginsModal, KEY_ICON } from './logins.js';
import { initBatch, openBatch, openBatchModal, renderBatchTexts, BATCH_ICON } from './batch.js';
import { initReport, startReport, onReportShot, BUG_ICON } from './report.js';
import {
  initConditions,
  toggleConditions,
  closeConditions,
  renderConditionsPopover,
  normalizeConditions,
  loadDefaults,
  conditionsLabel,
  COND_ICON,
} from './conditions.js';
import { chromeSpec, chromeNodes } from './chrome.js';
import { AUDIT_ICON, initAudit, startAudit, onAuditMessage, onLighthouseMessage, onSecurityMessage, onLinksMessage, renderAuditTexts } from './audit.js';
import { initSiteCheck, renderSiteCheck, openSiteCheck, openSiteCheckWith, SITECHECK_ICON } from './sitecheck.js';
import { initPerf, renderPerf, openPerf, openPerfWith, openLoadTest, openLoadForm, PERF_ICON } from './perf.js';
import { initMobile, renderMobile, hideMobile, openAppTest, openAppRun, MOBILE_ICON } from './mobile.js';
import { initApi, renderApi, API_ICON } from './apitest.js';
import { initWebTests, renderWebTests, hideWebTests, openWebRun, WEBTEST_ICON } from './webtest.js';
import { initHome, renderHome, HOME_ICON } from './home.js';
import { INSPECT_ICON, initInspect, attachInspect, renderInspectTexts, toggleInspect, onInspectMessage, refreshInspect, layoutInspect, isInspecting } from './inspect.js';

const ICONS = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  forward: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  reload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  rotate: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="16" rx="2"/><path d="M3 15a8 8 0 0 0 7 6"/><path d="M3 20v-5h5"/></svg>',
  shot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  fullshot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 7v9"/><path d="M8.5 12.5L12 16l3.5-3.5"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  siteDesktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  siteMobile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
};

const ENGINE_LABEL = { chromium: 'Chromium', webkit: 'WebKit', firefox: 'Firefox' };

/** "WebKit 27.2", "Chromium 159", "Firefox 159": the engine that really renders the page. */
function engineName(engine, version) {
  const label = ENGINE_LABEL[engine] || engine || '';
  if (!version) return label;
  return `${label} ${engine === 'webkit' ? version : String(version).split('.')[0]}`;
}

/** Short label for what the user agent claims, e.g. "iOS", "Android 14", "iPadOS (desktop site)". */
function uaLabel(id) {
  if (!id?.os) return '';
  if (id.desktopSite) return t('meta.desktopSite', { os: id.os });
  if (id.osFrozen || !id.osVersion) return id.os; // a frozen iOS version says nothing about the real one
  return `${id.os} ${id.osVersion}`;
}
const CATEGORY_LABEL = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
const STORAGE_KEY = 'wqa:layout:v1';
const SYNC_WINDOW_MS = 4000; // a pane's own navigation is mirrored only right after the tester interacted with it
const SCROLL_SYNC_MS = 1500; // a pane's scrolling is mirrored while the tester scrolls it (and its momentum)
const RECONNECT_TRIES = 8; // automatic reconnects (~1 minute in total) before asking the tester
const MAX_LOGS = 1500;

const LAYOUTS = {
  standard: { labelKey: 'layout.standard', panes: ['desktop-1440', 'ipad-pro-11', 'iphone-16', 'galaxy-a55'] },
  mobile: { labelKey: 'layout.mobile', panes: ['iphone-17-pro-max', 'iphone-16', 'iphone-se-3rd-gen', 'galaxy-a55', 'galaxy-s24', 'pixel-8'] },
  tablet: { labelKey: 'layout.tablet', panes: ['ipad-pro-11', 'ipad-mini', 'galaxy-tab-s9'] },
  desktop: { labelKey: 'layout.desktop', panes: ['desktop-1920', 'desktop-1440', 'desktop-1366'] },
  breakpoints: {
    labelKey: 'layout.breakpoints',
    panes: [
      { deviceId: 'custom', custom: { width: 360, height: 780 } },
      { deviceId: 'custom', custom: { width: 768, height: 1024 } },
      { deviceId: 'custom', custom: { width: 1024, height: 768 } },
      { deviceId: 'custom', custom: { width: 1280, height: 800 } },
    ],
  },
};

/* Keys forwarded with keyboard.down/up. Printable characters go through keyboard.type instead. */
const NAMED_KEYS = new Set([
  'Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift', 'Control', 'Alt', 'Meta',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);
const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta'];


const state = {
  devices: [],
  byId: new Map(),
  panes: [],
  active: null,
  url: '',
  sync: true,
  syncScroll: true,
  deviceChrome: true, // status bar, notch and browser bars around phones/tablets (chrome.js)
  zoom: 'fit',
  logs: [],
  logTab: 'console',
  logPane: '',
  logLevel: '',
  seq: 0,
};

/* ================================================================== */
/* Pane: one live device                                               */
/* ================================================================== */

class Pane {
  constructor(cfg) {
    this.id = `p${++state.seq}`;
    this.deviceId = cfg.deviceId;
    this.custom = cfg.custom || null;
    this.engine = cfg.engine || null; // null = device default
    this.landscape = Boolean(cfg.landscape);
    this.desktopSite = cfg.desktopSite !== false; // iPad only: Safari's "Request Desktop Website" default
    this.conditions = normalizeConditions(cfg.conditions || loadDefaults()); // dark mode, network, language… (conditions.js)
    this.engineVersion = '';
    this.identity = null;
    this.userAgent = '';
    this.viewport = null;
    this.hasTouch = false;
    this.category = 'desktop';
    this.currentUrl = '';
    this.title = '';
    this.label = '';
    this.errors = 0;
    this.netErrors = 0;
    this.lastInput = 0;
    this.closed = false;
    this.pendingFrame = null;
    this.decoding = false;
    this.hasFrame = false;
    this.heldKeys = new Set();
    this.build();
    if (moduleId === 'live') this.connect(); // else when Responsive Live is opened (showModule)
  }

  /* ---------- DOM ---------- */
  build() {
    const node = $('#pane-tpl').content.firstElementChild.cloneNode(true);
    applyI18n(node);
    this.node = node;
    this.devSelect = $('.dev-select', node);
    this.engineSelect = $('.engine-select', node);
    this.customForm = $('.custom-form', node);
    this.metaSize = $('.meta-size', node);
    this.dot = $('.status-dot', node);
    this.errBadge = $('.badge.err', node);
    this.netBadge = $('.badge.net', node);
    this.urlLine = $('.pane-url', node);
    this.canvas = $('canvas', node);
    this.ctx = this.canvas.getContext('2d');
    this.overlay = $('.overlay', node);

    $('.act-rotate', node).innerHTML = ICONS.rotate;
    $('.act-shot', node).innerHTML = ICONS.shot;
    $('.act-fullshot', node).innerHTML = ICONS.fullshot;
    $('.act-close', node).innerHTML = ICONS.close;
    $('.act-login', node).innerHTML = KEY_ICON;
    $('.act-bug', node).innerHTML = BUG_ICON;
    $('.act-cond', node).innerHTML = COND_ICON;
    $('.act-inspect', node).innerHTML = INSPECT_ICON;
    $('.act-audit', node).innerHTML = AUDIT_ICON;
    this.condChip = $('.cond-chip', node);
    this.siteBtn = $('.act-site', node);

    fillDeviceSelect(this.devSelect, this.deviceId);
    this.applyDeviceMeta();

    this.devSelect.addEventListener('change', () => {
      if (this.devSelect.value.startsWith('custom:')) return; // re-selected the current custom size
      if (this.devSelect.value === 'custom') {
        this.customForm.hidden = false;
        $('.cw', this.customForm).focus();
        return;
      }
      this.customForm.hidden = true;
      this.deviceId = this.devSelect.value;
      this.custom = null;
      this.engine = null;
      this.landscape = false;
      this.desktopSite = true;
      this.restart();
    });
    this.customForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const width = Number($('.cw', this.customForm).value);
      const height = Number($('.ch', this.customForm).value);
      if (!(width >= 240 && height >= 240)) return toast(t('toast.minSize'));
      this.deviceId = 'custom';
      this.custom = { width, height };
      this.engine = null;
      this.landscape = false;
      this.customForm.hidden = true;
      this.restart();
    });
    this.engineSelect.addEventListener('change', () => {
      this.engine = this.engineSelect.value;
      this.restart();
    });
    $('.act-rotate', node).addEventListener('click', () => this.send({ t: 'rotate' }));
    $('.act-shot', node).addEventListener('click', () => this.screenshot(false));
    $('.act-fullshot', node).addEventListener('click', () => this.screenshot(true));
    $('.act-close', node).addEventListener('click', () => removePane(this));
    $('.act-login', node).addEventListener('click', () => shareLoginFrom(this));
    $('.act-bug', node).addEventListener('click', () => startReport(this));
    $('.act-cond', node).addEventListener('click', (e) => toggleConditions(this, e.currentTarget));
    $('.act-inspect', node).addEventListener('click', () => toggleInspect(this));
    $('.act-audit', node).addEventListener('click', () => startAudit(this));
    this.condChip.addEventListener('click', () => toggleConditions(this, this.condChip));
    this.renderConditions();
    this.siteBtn.addEventListener('click', () => {
      this.desktopSite = !this.desktopSite;
      this.restart(); // the user agent is fixed per browser context, so the device reopens
    });
    this.errBadge.addEventListener('click', () => openLogs('console', this.id));
    this.netBadge.addEventListener('click', () => openLogs('net', this.id));
    node.addEventListener('pointerdown', () => setActive(this), true);

    this.bindInput();
    attachInspect(this); // inspect.js: its listeners run before the input forwarding above
  }

  applyDeviceMeta() {
    const d = this.deviceId === 'custom' ? null : state.byId.get(this.deviceId);
    if (d) {
      this.category = d.category;
      this.hasTouch = d.hasTouch;
      this.label = d.name;
      this.viewport = this.viewport || (this.landscape ? { width: d.viewport.height, height: d.viewport.width } : { ...d.viewport });
      this.engineSelect.value = this.engine || d.defaultEngine;
    } else if (this.custom) {
      const w = this.custom.width;
      this.category = w < 768 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop';
      this.hasTouch = w < 1024;
      this.label = `Custom ${this.custom.width}×${this.custom.height}`;
      this.viewport = this.viewport || { ...this.custom };
      this.engineSelect.value = this.engine || 'chromium';
      ensureCustomOption(this.devSelect, this.custom);
    }
    this.node.dataset.category = this.category;
    this.node.dataset.touch = String(this.hasTouch);
    this.renderSiteBtn();
    this.renderChrome();
    this.updateMeta();
    this.layout();
  }

  /** The device's bars, or null (desktop, custom size, or the toggle is off). */
  chromeSpec() {
    if (!state.deviceChrome || this.deviceId === 'custom') return null;
    return chromeSpec(state.byId.get(this.deviceId), this.landscape);
  }

  /**
   * Draw the status bar / notch / browser bars around the canvas. When the preset's viewport is the
   * whole screen (no screen size known), the real browser shows less: that part of the page is
   * marked with a hatched strip at the bottom ("hidden behind the browser bars on the real device").
   */
  renderChrome() {
    const screen = $('.screen', this.node);
    screen.querySelectorAll('.dc').forEach((n) => n.remove());
    const spec = this.chromeSpec();
    this.chrome = spec;
    screen.classList.toggle('has-dc', Boolean(spec));
    screen.classList.toggle('dc-dark', this.conditions?.colorScheme === 'dark');
    if (!spec) return;
    const d = state.byId.get(this.deviceId);
    const vp = this.viewport || d.viewport;
    const gap = !spec.landscape && d.screen ? Math.max(0, d.screen.height - vp.height) : 0;
    // iPhone landscape: the preset is the portrait viewport turned around, so nothing to mark.
    const hidden = spec.kind === 'iphone' && spec.landscape ? 0 : Math.max(0, spec.top + spec.bottom - gap);
    screen.style.setProperty('--dc-top', spec.top);
    screen.style.setProperty('--dc-bottom', spec.bottom);
    screen.style.setProperty('--dc-side', spec.left);
    screen.style.setProperty('--dc-hidden', hidden);
    screen.style.setProperty('--dc-w', vp.width);
    screen.style.setProperty('--dc-h', vp.height);
    screen.dataset.dc = spec.kind;
    const nodes = chromeNodes(spec, hostOf(this.currentUrl, ''));
    if (hidden && Math.min(hidden, vp.height) > 0) {
      nodes.push(el('div', { className: 'dc-hidden', title: t('chrome.hiddenTitle', { px: hidden }) }, [el('span', { textContent: t('chrome.hidden', { px: hidden }) })]));
    }
    for (const n of nodes) n.classList.add('dc');
    screen.prepend(...nodes);
    this.statusColor = null;
  }

  /** Safari / Chrome tint the status bar with the page's top colour: sample it from the frame. */
  sampleStatusColor() {
    if (!this.chrome || !this.hasFrame || !this.canvas.width) return;
    try {
      const [r, g, b] = this.ctx.getImageData(Math.floor(this.canvas.width / 2), 1, 1, 1).data;
      const color = `rgb(${r},${g},${b})`;
      if (color === this.statusColor) return;
      this.statusColor = color;
      const screen = $('.screen', this.node);
      screen.style.setProperty('--dc-tint', color);
      screen.classList.toggle('dc-tint-dark', 0.299 * r + 0.587 * g + 0.114 * b < 140);
    } catch {
      /* canvas not readable: keep the default */
    }
  }

  /** iPad only: toggle between the desktop website (Safari's default) and the mobile website. */
  renderSiteBtn() {
    const d = this.deviceId === 'custom' ? null : state.byId.get(this.deviceId);
    this.siteBtn.hidden = d?.family !== 'ipad';
    if (this.siteBtn.hidden) return;
    this.siteBtn.innerHTML = this.desktopSite ? ICONS.siteDesktop : ICONS.siteMobile;
    const label = t(this.desktopSite ? 'pane.siteDesktop' : 'pane.siteMobile');
    this.siteBtn.title = label;
    this.siteBtn.setAttribute('aria-label', label);
    this.siteBtn.setAttribute('aria-pressed', String(this.desktopSite));
  }

  updateMeta(dpr) {
    if (!this.viewport) return;
    const parts = [`${this.viewport.width}×${this.viewport.height}`];
    if (dpr) parts.push(`@${+dpr.toFixed(2)}x`);
    parts.push(engineName(this.engineSelect.value, this.engineVersion));
    const ua = uaLabel(this.identity);
    if (ua) parts.push(`UA ${ua}`);
    if (this.fps) parts.push(`${this.fps} fps`);
    this.metaSize.textContent = parts.join(' · ');
    this.metaSize.title = this.metaTooltip();
    const host = $('.dc-host', this.node);
    if (host) host.textContent = hostOf(this.currentUrl, '');
    this.urlLine.textContent = this.title ? `${this.title} — ${this.currentUrl}` : this.currentUrl || 'about:blank';
    this.urlLine.title = this.currentUrl;
  }

  /** Spell out that this is an engine emulating a device, not the device itself. */
  metaTooltip() {
    if (!this.engineVersion) return '';
    const lines = [t('meta.engineTip', { engine: engineName(this.engine, this.engineVersion) })];
    const id = this.identity;
    if (id?.os) {
      const os = id.osVersion ? `${id.os} ${id.osVersion}` : id.os;
      const browser = id.browser ? `${id.browser} ${id.browserVersion}` : '';
      lines.push(t('meta.uaTip', { ua: [os, browser].filter(Boolean).join(' · ') }));
      if (id.osFrozen) lines.push(t('meta.frozenTip'));
      if (id.desktopSite) lines.push(t('meta.desktopSiteTip'));
    }
    if (this.userAgent) lines.push('', this.userAgent);
    return lines.join('\n');
  }

  /** Size the canvas box to viewport × zoom. Bitmap resolution follows the incoming frames. */
  layout() {
    if (!this.viewport) return;
    const zoom = computeZoom(this);
    this.zoom = zoom;
    this.node.style.setProperty('--dcz', zoom);
    this.canvas.style.width = `${Math.round(this.viewport.width * zoom)}px`;
    this.canvas.style.height = `${Math.round(this.viewport.height * zoom)}px`;
    this.reportDisplay();
    layoutInspect(this);
    scheduleNavUpdate();
  }

  /**
   * Tell the server how many device pixels the pane really covers, so it encodes frames at that
   * size instead of the device's full resolution. Small changes are ignored to avoid restarts.
   */
  reportDisplay() {
    if (!this.viewport || this.ws?.readyState !== WebSocket.OPEN) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(this.viewport.width * this.zoom * ratio);
    const height = Math.round(this.viewport.height * this.zoom * ratio);
    const last = this.sentDisplay;
    if (last && Math.abs(width - last.width) / last.width < 0.08 && Math.abs(height - last.height) / last.height < 0.08) return;
    this.sentDisplay = { width, height };
    this.send({ t: 'display', width, height });
  }

  /* ---------- Connection ---------- */
  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.binaryType = 'blob';
    // A Lighthouse run belongs to the old connection's session, which the server cancelled.
    if (this.lighthouse?.status === 'queued' || this.lighthouse?.status === 'running') onLighthouseMessage(this, { status: 'cancelled' });
    if (this.links?.status === 'collecting' || this.links?.status === 'running') onLinksMessage(this, { status: 'cancelled' });
    if (this.security?.loading) onSecurityMessage(this, { url: this.security.url, error: 'network' });
    this.ws = ws;
    this.setStatus('loading', 'overlay.preparing');

    ws.onopen = () => this.sendStart();
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') {
        this.pendingFrame = ev.data;
        if (!this.decoding) this.decodeFrames();
        return;
      }
      this.onMessage(JSON.parse(ev.data));
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      this.releaseKeys();
      this.setStatus('down');
      this.scheduleReconnect();
    };
  }

  /**
   * The server went away (restart, crash, network blip): reconnect by itself with backoff
   * (1 s, 2 s, 4 s … max 10 s). After RECONNECT_TRIES failures, wait for the tester instead.
   */
  scheduleReconnect() {
    clearTimeout(this.reconnectTimer);
    const attempt = this.reconnectAttempts || 0;
    const reconnect = () => {
      clearTimeout(this.reconnectTimer);
      this.hasFrame = false;
      this.connect();
    };
    if (attempt >= RECONNECT_TRIES) {
      this.showOverlay('overlay.disconnected', 'overlay.reconnect', () => {
        this.reconnectAttempts = 0;
        reconnect();
      });
      return;
    }
    this.reconnectAttempts = attempt + 1;
    this.showOverlay('overlay.reconnecting', 'overlay.reconnectNow', reconnect);
    this.reconnectTimer = setTimeout(reconnect, Math.min(1000 * 2 ** attempt, 10_000));
  }

  sendStart() {
    this.sentDisplay = null; // a new server session knows nothing yet: report again after 'ready'
    this.send({ t: 'pause', on: !liveSeen() });
    this.send({
      t: 'start',
      deviceId: this.deviceId,
      custom: this.custom,
      engine: this.engine,
      landscape: this.landscape,
      desktopSite: this.desktopSite,
      url: this.currentUrl || state.url || 'about:blank',
      conditions: this.conditions,
      ...startExtras(), // staging passwords + a shared login (logins.js)
    });
  }

  restart() {
    this.viewport = null;
    this.hasFrame = false;
    this.engineVersion = ''; // until the new 'ready' says what is running
    this.identity = null;
    this.userAgent = '';
    this.applyDeviceMeta();
    this.showOverlay('overlay.preparing');
    this.setStatus('loading');
    if (this.ws?.readyState === WebSocket.OPEN) this.sendStart();
    else if (!this.ws || this.ws.readyState === WebSocket.CLOSED) this.connect();
    saveLayout();
  }

  send(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  onMessage(msg) {
    switch (msg.t) {
      case 'ready':
        this.reconnectAttempts = 0;
        this.viewport = msg.viewport;
        this.engine = msg.engine;
        this.engineSelect.value = msg.engine;
        this.category = msg.device.category;
        this.hasTouch = msg.device.hasTouch;
        this.label = msg.device.name;
        this.landscape = msg.landscape;
        this.dpr = msg.dpr;
        this.engineVersion = msg.engineVersion || '';
        this.identity = msg.identity || null;
        this.userAgent = msg.userAgent || '';
        if (msg.device.family === 'ipad') this.desktopSite = msg.desktopSite !== false;
        this.fullThrottling = msg.fullThrottling;
        if (msg.conditions) this.conditions = normalizeConditions(msg.conditions);
        this.renderConditions();
        this.renderSiteBtn();
        this.node.dataset.category = this.category;
        this.node.dataset.touch = String(this.hasTouch);
        this.renderChrome();
        this.updateMeta(msg.dpr);
        this.layout();
        refreshInspect(this, { breakpoints: true });
        refreshPaneFilter();
        if (!this.currentUrl && !state.url) this.showOverlay('overlay.enterUrl');
        break;
      case 'loading':
        this.setStatus('loading');
        break;
      case 'url':
        this.currentUrl = msg.url;
        if (msg.url !== 'about:blank' && this.hasFrame) this.hideOverlay();
        this.updateMeta(this.dpr);
        if (state.active === this) $('#url-input').value = displayUrl(msg.url);
        mirrorNavigation(this, msg.url);
        break;
      case 'loaded':
        this.currentUrl = msg.url;
        this.title = msg.title;
        this.setStatus('live');
        this.updateMeta(this.dpr);
        refreshInspect(this, { breakpoints: true });
        break;
      case 'viewport':
        this.viewport = msg.viewport;
        this.landscape = msg.landscape;
        this.renderChrome();
        this.updateMeta(this.dpr);
        this.layout();
        refreshInspect(this, { breakpoints: true });
        saveLayout();
        break;
      case 'log':
        if (msg.level === 'error') this.bump('errors');
        addLog({ pane: this, kind: 'console', level: normLevel(msg.level), text: msg.text, source: msg.source });
        break;
      case 'net':
        this.bump('netErrors');
        addLog({
          pane: this,
          kind: 'net',
          level: msg.status === 'ERR' || msg.status >= 500 ? 'error' : 'warning',
          text: `${msg.status} ${msg.method} ${msg.url}`,
          source: [msg.type, msg.note].filter(Boolean).join(' · '),
        });
        break;
      case 'screenshot':
        if (msg.purpose === 'report') onReportShot(this, msg).catch((err) => toast(err.message));
        else downloadScreenshot(this, msg);
        break;
      case 'error':
        toast(`${this.label}: ${serverMessage(msg)}`);
        if (msg.fatal) {
          this.closed = true;
          this.setStatus('down');
          this.showOverlay({ text: serverMessage(msg) }, 'overlay.retry', () => {
            this.closed = false;
            this.hasFrame = false;
            this.connect();
          });
        } else {
          this.setStatus(this.hasFrame ? 'live' : 'down');
          // Nothing loaded yet (e.g. the start URL was rejected): don't leave the spinner up.
          if (!this.currentUrl || this.currentUrl === 'about:blank') this.showOverlay('overlay.enterUrl');
        }
        break;
      case 'conditions':
        this.conditions = normalizeConditions(msg.conditions);
        this.renderConditions();
        break;
      case 'scroll':
        mirrorScroll(this, msg);
        refreshInspect(this);
        break;
      case 'inspect':
      case 'breakpoints':
        onInspectMessage(this, msg);
        break;
      case 'audit':
        onAuditMessage(this, msg);
        break;
      case 'lighthouse':
        onLighthouseMessage(this, msg);
        break;
      case 'security':
        onSecurityMessage(this, msg);
        break;
      case 'links':
        onLinksMessage(this, msg);
        break;
      default:
        onPaneMessage(this, msg);
    }
  }

  /** Chip under the device name when it does not browse like a normal visitor (dark, slow 3G…). */
  renderConditions() {
    const label = conditionsLabel(this.conditions);
    this.condChip.hidden = !label;
    this.condChip.textContent = label;
    this.condChip.title = t('cond.chipTitle');
    $('.screen', this.node).classList.toggle('dc-dark', this.conditions?.colorScheme === 'dark');
  }

  async decodeFrames() {
    this.decoding = true;
    while (this.pendingFrame) {
      const blob = this.pendingFrame;
      this.pendingFrame = null; // drop intermediate frames if decoding falls behind
      try {
        const bmp = await createImageBitmap(blob);
        if (this.canvas.width !== bmp.width || this.canvas.height !== bmp.height) {
          this.canvas.width = bmp.width;
          this.canvas.height = bmp.height;
        }
        this.ctx.drawImage(bmp, 0, 0);
        bmp.close();
        this.frameCount = (this.frameCount || 0) + 1;
        if (!this.hasFrame) {
          this.hasFrame = true;
          if (this.currentUrl && this.currentUrl !== 'about:blank') this.hideOverlay();
          if (this.dot.classList.contains('loading') && this.currentUrl) this.setStatus('live');
        }
      } catch {
        /* corrupt frame: skip */
      }
    }
    this.decoding = false;
  }

  setStatus(kind, text) {
    this.dot.className = `status-dot ${kind || ''}`;
    this.status = kind;
    this.dot.title = kind ? t(`status.${kind}`) : '';
    if (text) this.showOverlay(text);
  }

  /**
   * @param {string|{text: string}} message  i18n key, or literal text (already translated)
   * @param {string} [actionKey]  i18n key for the button label
   */
  showOverlay(message, actionKey, action) {
    this.overlayState = { message, actionKey, action };
    this.renderOverlay();
    this.overlay.hidden = false;
  }

  /**
   * An overlay with its own content (e.g. the staging login form). It stays up when frames or
   * URL changes arrive, until another overlay replaces it or the tester navigates away.
   * @param {() => Node[]} render  called again after a language switch
   */
  showCustomOverlay(render) {
    this.overlayState = { render, sticky: true };
    this.renderOverlay();
    this.overlay.hidden = false;
  }

  renderOverlay() {
    if (this.overlayState?.render) return this.overlay.replaceChildren(...this.overlayState.render());
    const { message, actionKey, action } = this.overlayState || {};
    if (!message) return;
    const p = el('p', { textContent: typeof message === 'string' ? t(message) : message.text });
    let kids;
    if (actionKey) {
      kids = [p, el('button', { className: 'btn primary', textContent: t(actionKey), onclick: action })];
      if (message === 'overlay.reconnecting') kids.unshift(el('div', { className: 'spinner' }));
    } else if (message === 'overlay.enterUrl') kids = [p];
    else kids = [el('div', { className: 'spinner' }), p];
    this.overlay.replaceChildren(...kids);
  }

  hideOverlay(force = false) {
    if (this.overlayState?.sticky && !force) return;
    if (force && this.overlayState?.sticky) this.overlayState = null;
    this.authPrompt = null;
    this.overlay.hidden = true;
  }

  bump(field) {
    this[field]++;
    this.renderBadge(field);
  }

  renderBadge(field) {
    const badge = field === 'errors' ? this.errBadge : this.netBadge;
    badge.hidden = this[field] === 0;
    badge.textContent = t(field === 'errors' ? 'badge.errors' : 'badge.failed', { n: this[field] });
  }

  /** Re-render every translated string after a language switch. */
  refreshTexts() {
    applyI18n(this.node);
    const selected = this.devSelect.value;
    fillDeviceSelect(this.devSelect, selected);
    if (this.custom) ensureCustomOption(this.devSelect, this.custom);
    this.dot.title = this.status ? t(`status.${this.status}`) : '';
    this.renderBadge('errors');
    this.renderBadge('netErrors');
    this.renderOverlay();
    this.renderChrome(); // the "hidden behind browser bars" label
    renderInspectTexts(this);
    this.renderSiteBtn();
    this.renderConditions();
    this.updateMeta(this.dpr);
  }

  resetCounters() {
    this.errors = 0;
    this.netErrors = 0;
    this.errBadge.hidden = true;
    this.netBadge.hidden = true;
  }

  /* Navigations started by this app (not by the tester inside the page) are never mirrored. */
  goto(url) {
    this.expectNav = Date.now();
    this.currentUrl = '';
    this.title = '';
    if (url && url !== 'about:blank' && this.hasFrame) this.hideOverlay(true);
    this.send({ t: 'goto', url });
  }

  history(action) {
    this.expectNav = Date.now();
    if (this.overlayState?.sticky) this.hideOverlay(true);
    this.send({ t: 'history', a: action });
  }

  screenshot(fullPage) {
    this.send({ t: 'screenshot', fullPage });
    toast(t('toast.shot', { label: this.label, full: fullPage }), 'info');
  }

  /* ---------- Input forwarding ---------- */
  toViewport(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(this.viewport.width - 1, ((e.clientX - r.left) / r.width) * this.viewport.width)),
      y: Math.max(0, Math.min(this.viewport.height - 1, ((e.clientY - r.top) / r.height) * this.viewport.height)),
    };
  }

  bindInput() {
    const c = this.canvas;
    let moveQueued = null;
    let wheelAcc = null;
    let touch = null; // { startX, startY, lastX, lastY, dragging }

    const flushMove = () => {
      if (moveQueued) this.send({ t: 'mouse', a: 'move', ...moveQueued });
      moveQueued = null;
    };
    const flushWheel = () => {
      if (wheelAcc) this.send({ t: 'wheel', ...wheelAcc });
      wheelAcc = null;
    };
    const queueWheel = (pt, dx, dy) => {
      if (!wheelAcc) {
        wheelAcc = { ...pt, dx: 0, dy: 0 };
        requestAnimationFrame(flushWheel);
      }
      wheelAcc.dx += dx;
      wheelAcc.dy += dy;
    };
    const button = (b) => ['left', 'middle', 'right'][b] || 'left';

    c.addEventListener('pointerdown', (e) => {
      if (!this.viewport) return;
      this.kbd.focus({ preventScroll: true });
      this.lastInput = Date.now();
      const pt = this.toViewport(e);
      c.setPointerCapture(e.pointerId);
      if (this.hasTouch) {
        touch = { startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, dragging: false };
      } else {
        flushMove();
        this.send({ t: 'mouse', a: 'down', ...pt, button: button(e.button) });
      }
      e.preventDefault();
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.viewport) return;
      const pt = this.toViewport(e);
      if (this.hasTouch) {
        if (!touch) return;
        if (!touch.dragging && Math.hypot(e.clientX - touch.startX, e.clientY - touch.startY) > 6) touch.dragging = true;
        if (touch.dragging) {
          // Finger drag = scroll in the opposite direction, scaled back to viewport pixels.
          const k = 1 / (this.zoom || 1);
          queueWheel(pt, -(e.clientX - touch.lastX) * k, -(e.clientY - touch.lastY) * k);
          this.lastInput = Date.now();
        }
        touch.lastX = e.clientX;
        touch.lastY = e.clientY;
        return;
      }
      if (!moveQueued) requestAnimationFrame(flushMove);
      moveQueued = pt;
    });

    const end = (e) => {
      if (!this.viewport) return;
      const pt = this.toViewport(e);
      if (this.hasTouch) {
        if (touch && !touch.dragging && e.type === 'pointerup') this.send({ t: 'tap', ...pt });
        touch = null;
      } else {
        flushMove();
        this.send({ t: 'mouse', a: 'up', ...pt, button: button(e.button) });
      }
      this.lastInput = Date.now();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('contextmenu', (e) => e.preventDefault());

    c.addEventListener(
      'wheel',
      (e) => {
        if (!this.viewport) return;
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.viewport.height : 1;
        queueWheel(this.toViewport(e), e.deltaX * unit, e.deltaY * unit);
        this.lastInput = Date.now();
      },
      { passive: false },
    );

    /* Keyboard goes through an invisible textarea: it receives keydown like any element,
       and also IME/composition and insertText input that never produces a keydown. */
    const kbd = el('textarea', { className: 'kbd-proxy', tabIndex: -1, autocapitalize: 'off', spellcheck: false });
    kbd.setAttribute('aria-hidden', 'true');
    c.after(kbd);
    this.kbd = kbd;
    c.addEventListener('focus', () => kbd.focus({ preventScroll: true }));
    kbd.addEventListener('focus', () => c.parentElement.classList.add('focused'));
    kbd.addEventListener('blur', () => c.parentElement.classList.remove('focused'));
    kbd.addEventListener('input', (e) => {
      if (!e.isComposing && e.data) this.send({ t: 'text', text: e.data });
      kbd.value = '';
    });
    kbd.addEventListener('compositionend', (e) => {
      if (e.data) this.send({ t: 'text', text: e.data });
      kbd.value = '';
    });

    kbd.addEventListener('keydown', (e) => {
      if (e.isComposing || e.key === 'Unidentified' || e.key === 'Dead' || e.key === 'Process') return;
      const mod = e.ctrlKey || e.metaKey;
      // Let Ctrl/Cmd+V reach the paste handler below.
      if (mod && e.key.toLowerCase() === 'v') return;
      e.preventDefault();
      this.lastInput = Date.now();
      if (NAMED_KEYS.has(e.key)) {
        this.heldKeys.add(e.key);
        this.send({ t: 'key', a: 'down', key: e.key });
      } else if (e.key.length === 1) {
        this.send({ t: 'key', a: mod || e.altKey ? 'press' : 'type', key: e.key });
      }
    });
    kbd.addEventListener('keyup', (e) => {
      if (NAMED_KEYS.has(e.key) && this.heldKeys.delete(e.key)) {
        e.preventDefault();
        this.send({ t: 'key', a: 'up', key: e.key });
      }
    });
    kbd.addEventListener('blur', () => this.releaseKeys());
  }

  releaseKeys() {
    for (const key of this.heldKeys) this.send({ t: 'key', a: 'up', key });
    this.heldKeys.clear();
  }

  dispose() {
    closeConditions();
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.node.remove();
  }
}

/* ================================================================== */
/* Workspace                                                           */
/* ================================================================== */

function fillDeviceSelect(select, selectedId) {
  select.replaceChildren();
  for (const cat of ['desktop', 'tablet', 'mobile']) {
    const group = el('optgroup', { label: CATEGORY_LABEL[cat] });
    for (const d of state.devices.filter((x) => x.category === cat)) {
      group.append(el('option', { value: d.id, textContent: `${d.name} · ${d.viewport.width}×${d.viewport.height}` }));
    }
    select.append(group);
  }
  select.append(el('option', { value: 'custom', textContent: t('device.custom') }));
  select.value = selectedId;
}

function ensureCustomOption(select, custom) {
  let opt = select.querySelector('option[data-custom]');
  if (!opt) {
    opt = el('option');
    opt.dataset.custom = '1';
    select.insertBefore(opt, select.querySelector('option[value="custom"]'));
  }
  opt.value = `custom:${custom.width}x${custom.height}`;
  opt.textContent = `Custom · ${custom.width}×${custom.height}`;
  select.value = opt.value;
}

function computeZoom(pane) {
  if (state.zoom !== 'fit') return Number(state.zoom);
  const ws = $('#workspace');
  // Height left for the screen = workspace minus pane chrome (header, meta, padding, bezel).
  // The device bars scale with the zoom, so they count as part of the screen height.
  const screen = $('.screen', pane.node);
  const chrome = pane.node.isConnected ? pane.node.offsetHeight - screen.offsetHeight : 150;
  const avail = ws.clientHeight - 32 - chrome;
  const bars = pane.chrome ? pane.chrome.top + pane.chrome.bottom : 0;
  return Math.max(0.2, Math.min(1, avail / (pane.viewport.height + bars)));
}

/** Once a second, show how many frames each pane actually drew (hidden when the screen is still). */
function startFpsMeter() {
  setInterval(() => {
    for (const p of state.panes) {
      p.sampleStatusColor();
      const fps = p.frameCount || 0;
      p.frameCount = 0;
      if (fps !== (p.fps || 0)) {
        p.fps = fps;
        p.updateMeta(p.dpr);
      }
    }
  }, 1000);
}

function relayout() {
  // Two passes: the first lets chrome heights settle after zoom changes.
  for (const p of state.panes) p.layout();
  for (const p of state.panes) p.layout();
}

function addPane(cfg, { save = true } = {}) {
  const pane = new Pane(typeof cfg === 'string' ? { deviceId: cfg } : cfg);
  state.panes.push(pane);
  $('#workspace').append(pane.node);
  pane.layout();
  if (!state.active) setActive(pane);
  refreshPaneFilter();
  showEmpty();
  if (save) saveLayout();
  return pane;
}

function removePane(pane) {
  pane.dispose();
  state.panes = state.panes.filter((p) => p !== pane);
  if (state.active === pane) setActive(state.panes[0] || null);
  showEmpty();
  refreshPaneFilter();
  saveLayout();
  scheduleNavUpdate();
  updateFabAttention();
}

/* Quick-add shortcuts shown on the "Add device" card: one per category. */
const QUICK_ADD = ['desktop-1440', 'ipad-pro-11', 'iphone-16', 'galaxy-a55'];

/**
 * The "Add device" card always sits after the last device and fills the empty space.
 * With no devices open it becomes the large empty state.
 */
function showEmpty() {
  const ws = $('#workspace');
  const solo = state.panes.length === 0;
  if (!state.addTile) {
    state.addTile = el('div', { className: 'add-tile' });
  }
  const tile = state.addTile;
  tile.classList.toggle('solo', solo);
  const chips = QUICK_ADD.filter((id) => state.byId.has(id)).map((id) => {
    const d = state.byId.get(id);
    const chip = el('button', { type: 'button', className: 'chip' }, [
      el('span', { className: 'cat-ico', innerHTML: CATEGORY_ICON[d.category] }),
      d.name,
    ]);
    chip.addEventListener('click', () => addDeviceFromPicker(id));
    return chip;
  });
  const more = el('button', { type: 'button', className: 'btn primary add-tile-main' }, [
    el('span', { className: 'plus', innerHTML: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>' }),
    t('tile.more'),
  ]);
  more.addEventListener('click', (e) => {
    e.stopPropagation();
    openPicker();
  });
  tile.replaceChildren(
    el('img', { className: 'add-tile-mark', src: 'assets/favicon.svg', alt: '' }),
    el('h3', { textContent: solo ? t('empty.title') : t('tile.title') }),
    el('p', { textContent: solo ? t('empty.hint') : t('tile.hint') }),
    el('div', { className: 'chips' }, chips),
    more,
  );
  ws.append(tile); // (re)attach as the last child
  scheduleNavUpdate();
}

function setActive(pane) {
  if (state.active === pane) return;
  state.active?.node.classList.remove('active');
  state.active = pane;
  if (!pane) return;
  pane.node.classList.add('active');
  if (pane.currentUrl) $('#url-input').value = displayUrl(pane.currentUrl);
}

function applyLayout(key) {
  const layout = LAYOUTS[key];
  if (!layout) return;
  for (const p of [...state.panes]) p.dispose();
  state.panes = [];
  state.active = null;
  $('#workspace').replaceChildren();
  for (const entry of layout.panes) {
    if (typeof entry === 'string' && !state.byId.has(entry)) continue;
    addPane(entry, { save: false });
  }
  showEmpty();
  saveLayout();
  updateFabAttention();
}

/** Mirror a pane's own navigation (link click, form submit) to the other panes. */
function mirrorNavigation(source, url) {
  if (!state.sync || !url || url === 'about:blank') return;
  if (Date.now() - source.lastInput > SYNC_WINDOW_MS) return;
  if (Date.now() - (source.expectNav || 0) < SYNC_WINDOW_MS) return;
  if (sameUrl(url, state.url)) return;
  state.url = url;
  saveLayout();
  for (const p of state.panes) {
    if (p !== source && !sameUrl(p.currentUrl, url)) p.goto(url);
  }
}

/**
 * Scroll sync: the device the tester is scrolling reports its position (an anchor element + ratio),
 * and the others on the same page scroll to the same content. Only the device with the most recent
 * input leads, so followers' own scroll reports never bounce back.
 */
function mirrorScroll(source, pos) {
  if (!state.sync || !state.syncScroll) return;
  if (Date.now() - source.lastInput > SCROLL_SYNC_MS) return;
  if (state.panes.some((p) => p !== source && p.lastInput > source.lastInput)) return;
  for (const p of state.panes) {
    if (p !== source && samePage(p.currentUrl, source.currentUrl)) p.send({ t: 'scroll_to', sel: pos.sel, frac: pos.frac, probe: pos.probe, ratio: pos.ratio });
  }
}

function samePage(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname.replace(/\/$/, '') === y.pathname.replace(/\/$/, '');
  } catch {
    return false;
  }
}

const sameUrl = (a, b) => (a || '').replace(/\/$/, '') === (b || '').replace(/\/$/, '');
const displayUrl = (u) => (u === 'about:blank' ? '' : u);

function targets() {
  return state.sync ? state.panes : state.active ? [state.active] : [];
}

/* ================================================================== */
/* Logs                                                                */
/* ================================================================== */

function normLevel(level) {
  if (level === 'error' || level === 'assert') return 'error';
  if (level === 'warning' || level === 'warn') return 'warning';
  return 'info';
}

function addLog({ pane, kind, level, text, source }) {
  const entry = { paneId: pane.id, label: pane.label, kind, level, text, source, time: new Date() };
  state.logs.push(entry);
  if (state.logs.length > MAX_LOGS) state.logs.splice(0, state.logs.length - MAX_LOGS);
  updateCounts();
  if (matchesFilter(entry)) {
    const list = $('#log-list');
    $('.log-empty', list)?.remove();
    const body = list.parentElement;
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 30;
    list.append(renderLog(entry));
    while (list.children.length > MAX_LOGS) list.firstElementChild.remove();
    if (atBottom) body.scrollTop = body.scrollHeight;
  }
}

function matchesFilter(e) {
  if (e.kind !== state.logTab) return false;
  if (state.logPane && e.paneId !== state.logPane) return false;
  if (state.logLevel === 'error' && e.level !== 'error') return false;
  if (state.logLevel === 'warning' && e.level === 'info') return false;
  return true;
}

function renderLog(e) {
  const text = el('span', { className: 'log-text', textContent: e.text });
  if (e.source) text.append(el('span', { className: 'log-src', textContent: e.source }));
  return el('li', { className: e.level }, [
    el('span', { className: 'log-time', textContent: e.time.toLocaleTimeString(getLocale(), { hour12: false }) }),
    el('span', { className: 'log-pane', textContent: e.label, title: e.label }),
    text,
  ]);
}

function renderLogs() {
  const items = state.logs.filter(matchesFilter);
  const list = $('#log-list');
  list.replaceChildren(...(items.length ? items.map(renderLog) : [el('li', { className: 'log-empty', textContent: t('log.empty') })]));
  const body = list.parentElement;
  body.scrollTop = body.scrollHeight;
}

function updateCounts() {
  $('#count-console').textContent = state.logs.filter((l) => l.kind === 'console').length;
  $('#count-net').textContent = state.logs.filter((l) => l.kind === 'net').length;
}

function refreshPaneFilter() {
  const sel = $('#log-pane-filter');
  const current = sel.value;
  sel.replaceChildren(el('option', { value: '', textContent: t('log.allDevices') }), ...state.panes.map((p) => el('option', { value: p.id, textContent: p.label })));
  sel.value = state.panes.some((p) => p.id === current) ? current : '';
  state.logPane = sel.value;
}

function setDrawer(open) {
  const drawer = $('#drawer');
  drawer.classList.toggle('collapsed', !open);
  $('#drawer-toggle').setAttribute('aria-expanded', String(open));
  relayout();
}

function openLogs(tab, paneId) {
  state.logTab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('#log-pane-filter').value = paneId || '';
  state.logPane = paneId || '';
  renderLogs();
  setDrawer(true);
}

/* ================================================================== */
/* Misc                                                                */
/* ================================================================== */

function downloadScreenshot(pane, msg) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const host = (() => {
    try {
      return new URL(pane.currentUrl).hostname.replace(/^www\./, '');
    } catch {
      return t('shot.fallbackHost');
    }
  })();
  // e.g. staging.example.com_iPhone-16_webkit-27.2_393x659_20261207-101500.png
  const engine = pane.engineVersion ? `${pane.engine}-${engineName(pane.engine, pane.engineVersion).split(' ')[1]}` : pane.engine;
  const site = pane.identity?.desktopSite ? '_desktop-site' : '';
  const name = `${host}_${pane.label}_${engine}${site}_${pane.viewport.width}x${pane.viewport.height}${msg.fullPage ? '_full' : ''}_${stamp}.png`
    .replace(/[^\w.-]+/g, '-');
  const a = el('a', { href: `data:image/png;base64,${msg.data}`, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

/** Server errors carry a `code` (+ params) for translation; `message` is the English fallback. */
function serverMessage(msg) {
  if (!msg.code) return msg.message;
  const translated = t(`err.${msg.code}`, msg.params || {});
  return translated === `err.${msg.code}` ? msg.message : translated;
}


function saveLayout() {
  const data = {
    url: state.url,
    sync: state.sync,
    syncScroll: state.syncScroll,
    zoom: state.zoom,
    ...(!state.deviceChrome && { deviceChrome: false }),
    panes: state.panes.map((p) => ({
      deviceId: p.deviceId,
      custom: p.custom,
      engine: p.engine,
      landscape: p.landscape,
      ...(p.desktopSite === false && { desktopSite: false }),
      conditions: p.conditions,
    })),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function loadLayout() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
  } catch {
    return null;
  }
}

/* ================================================================== */
/* Theme (light / dark)                                                */
/* ================================================================== */

const THEME_KEY = 'wqa:theme';
const THEME_COLOR = { dark: '#00123a', light: '#f4f8fc' };

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  const label = t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark');
  const btn = $('#theme-toggle');
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

/* ================================================================== */
/* Floating "Add device" button + quick picker                         */
/* ================================================================== */

const CATEGORY_ICON = {
  desktop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  tablet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  mobile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
};

/** Add a device from the picker: new pane goes live, becomes active and is scrolled into view. */
function addDeviceFromPicker(cfg) {
  const pane = addPane(cfg);
  setActive(pane);
  pane.node.classList.add('just-added');
  setTimeout(() => pane.node.classList.remove('just-added'), 1600);
  requestAnimationFrame(() => pane.node.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }));
  closePicker();
  updateFabAttention();
}

function renderPicker() {
  const query = $('#picker-search').value.trim().toLowerCase();
  const list = $('#picker-list');
  const openCount = (id) => state.panes.filter((p) => p.deviceId === id).length;
  const groups = [];
  for (const cat of ['desktop', 'tablet', 'mobile']) {
    const items = state.devices.filter(
      (d) => d.category === cat && (!query || `${d.name} ${d.viewport.width}x${d.viewport.height} ${cat}`.toLowerCase().includes(query)),
    );
    if (!items.length) continue;
    const head = el('h5', {}, [el('span', { className: 'cat-ico', innerHTML: CATEGORY_ICON[cat] }), CATEGORY_LABEL[cat]]);
    const rows = items.map((d) => {
      const n = openCount(d.id);
      const btn = el('button', { type: 'button', className: 'picker-item' }, [
        el('span', { className: 'pi-name', textContent: d.name }),
        el('span', { className: 'pi-meta', textContent: `${d.viewport.width}×${d.viewport.height} · ${ENGINE_LABEL[d.defaultEngine]}` }),
      ]);
      if (n) btn.append(el('span', { className: 'pi-open', textContent: t('picker.open', { n }) }));
      btn.addEventListener('click', () => addDeviceFromPicker(d.id));
      return btn;
    });
    groups.push(el('div', { className: 'picker-group' }, [head, ...rows]));
  }
  list.replaceChildren(...(groups.length ? groups : [el('p', { className: 'picker-empty', textContent: t('picker.empty', { q: query }) })]));
}

function openPicker() {
  const picker = $('#device-picker');
  renderPicker();
  picker.hidden = false;
  $('#btn-add').setAttribute('aria-expanded', 'true');
  $('#picker-search').focus();
}

function closePicker() {
  const picker = $('#device-picker');
  if (picker.hidden) return;
  picker.hidden = true;
  $('#btn-add').setAttribute('aria-expanded', 'false');
  $('#picker-search').value = '';
}

/** Gentle pulse on the button while there is nothing open, so first-time users find it. */
function updateFabAttention() {
  $('#btn-add').classList.toggle('attention', state.panes.length === 0);
}

function initDevicePicker() {
  const btn = $('#btn-add');
  const picker = $('#device-picker');
  btn.addEventListener('click', () => (picker.hidden ? openPicker() : closePicker()));
  $('#picker-close').addEventListener('click', () => {
    closePicker();
    btn.focus();
  });
  $('#picker-search').addEventListener('input', renderPicker);
  $('#picker-search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('#picker-list .picker-item')?.click(); // first match
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      $('#picker-list .picker-item')?.focus();
    }
  });
  // Arrow keys move between devices in the list.
  $('#picker-list').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...picker.querySelectorAll('.picker-item')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) $('#picker-search').focus();
    else items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  $('#picker-custom').addEventListener('submit', (e) => {
    e.preventDefault();
    const width = Number($('#picker-cw').value);
    const height = Number($('#picker-ch').value);
    if (!(width >= 240 && height >= 240)) return toast(t('toast.minSize'));
    addDeviceFromPicker({ deviceId: 'custom', custom: { width, height } });
    $('#picker-cw').value = '';
    $('#picker-ch').value = '';
  });
  document.addEventListener('pointerdown', (e) => {
    if (!picker.hidden && !picker.contains(e.target) && !btn.contains(e.target)) closePicker();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !picker.hidden) {
      closePicker();
      btn.focus();
    }
    // Alt+N opens the picker from anywhere (except while typing inside a device).
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'n') {
      if (state.panes.some((p) => p.kbd === document.activeElement)) return;
      e.preventDefault();
      picker.hidden ? openPicker() : closePicker();
    }
  });
  updateFabAttention();
}

/* ================================================================== */
/* Sync info popover                                                   */
/* ================================================================== */

function markSyncState() {
  document.querySelectorAll('#sync-info .info-section[data-state]').forEach((s) =>
    s.classList.toggle('current', s.dataset.state === ($('#sync-toggle').checked ? 'on' : 'off')),
  );
}

function positionPopover(pop, anchor) {
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  pop.style.top = `${r.bottom + 12}px`;
  pop.style.left = `${left}px`;
  pop.style.setProperty('--pop-max', `${Math.max(200, window.innerHeight - r.bottom - 24)}px`);
  pop.style.setProperty('--caret-x', `${r.left + r.width / 2 - left}px`);
}

/** An info button that opens a popover below it; closes on ✕, Escape or a click outside. */
function initInfoPopover(btn, pop, closeBtn, onOpen) {
  const open = () => {
    onOpen?.();
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    positionPopover(pop, btn);
  };
  const close = () => {
    if (pop.hidden) return;
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  btn.addEventListener('click', () => (pop.hidden ? open() : close()));
  closeBtn.addEventListener('click', () => {
    close();
    btn.focus();
  });
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      close();
      btn.focus();
    }
  });
  window.addEventListener('resize', () => !pop.hidden && positionPopover(pop, btn));
}

function initSyncInfo() {
  initInfoPopover($('#sync-info-btn'), $('#sync-info'), $('#sync-info-close'), markSyncState);
  $('#sync-toggle').addEventListener('change', markSyncState);
}

function initAccuracyInfo() {
  initInfoPopover($('#accuracy-btn'), $('#accuracy-info'), $('#accuracy-info-close'));
}

/* ================================================================== */
/* Horizontal workspace navigation                                     */
/* ================================================================== */

let navFrame = 0;
function scheduleNavUpdate() {
  if (navFrame) return;
  navFrame = requestAnimationFrame(() => {
    navFrame = 0;
    const ws = $('#workspace');
    const wrap = $('#workspace-wrap');
    const max = ws.scrollWidth - ws.clientWidth;
    wrap.classList.toggle('more-left', ws.scrollLeft > 2);
    wrap.classList.toggle('more-right', ws.scrollLeft < max - 2);
  });
}

/** Scroll so the next/previous device that is not fully in view lines up at the left edge. */
function scrollToNeighbour(dir) {
  const ws = $('#workspace');
  const pad = 18;
  const left = ws.scrollLeft;
  const nodes = state.panes.map((p) => p.node);
  let target;
  if (dir > 0) target = nodes.find((n) => n.offsetLeft - pad > left + 4);
  else target = [...nodes].reverse().find((n) => n.offsetLeft - pad < left - 4);
  const x = target ? target.offsetLeft - pad : dir > 0 ? ws.scrollWidth : 0;
  ws.scrollTo({ left: x, behavior: 'smooth' });
}

function initWorkspaceNav() {
  const ws = $('#workspace');
  ws.addEventListener('scroll', scheduleNavUpdate, { passive: true });
  new ResizeObserver(scheduleNavUpdate).observe(ws);
  $('#ws-prev').addEventListener('click', () => scrollToNeighbour(-1));
  $('#ws-next').addEventListener('click', () => scrollToNeighbour(1));

  // A vertical wheel over empty space scrolls sideways when there is nothing to scroll vertically.
  // Over a device screen the wheel still goes to the page inside the device.
  ws.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('.screen, select')) return;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // already horizontal
      if (ws.scrollHeight > ws.clientHeight + 1 || ws.scrollWidth <= ws.clientWidth) return;
      ws.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      e.preventDefault();
    },
    { passive: false },
  );

  // Drag the empty background (between and around devices) to pan.
  const isBackground = (target) => target === ws || target.classList.contains('stage');
  ws.addEventListener('pointerover', (e) => ws.classList.toggle('can-pan', isBackground(e.target) && ws.scrollWidth > ws.clientWidth));
  ws.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !isBackground(e.target) || ws.scrollWidth <= ws.clientWidth) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = ws.scrollLeft;
    const startTop = ws.scrollTop;
    try {
      ws.setPointerCapture(e.pointerId);
    } catch {
      return; // pointer already gone (e.g. synthetic event)
    }
    ws.classList.add('panning');
    const move = (ev) => {
      ws.scrollLeft = startLeft - (ev.clientX - startX);
      ws.scrollTop = startTop - (ev.clientY - startY);
    };
    const up = () => {
      ws.classList.remove('panning');
      ws.removeEventListener('pointermove', move);
      ws.removeEventListener('pointerup', up);
      ws.removeEventListener('pointercancel', up);
    };
    ws.addEventListener('pointermove', move);
    ws.addEventListener('pointerup', up);
    ws.addEventListener('pointercancel', up);
    e.preventDefault();
  });

  // Keyboard: Alt+← / Alt+→ jump between devices (plain arrows stay with the focused device).
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      if (state.panes.some((p) => p.kbd === document.activeElement)) return;
      e.preventDefault();
      scrollToNeighbour(e.key === 'ArrowRight' ? 1 : -1);
    }
  });
}

/* ================================================================== */
/* Modules: Responsive Live, Site Audit, …                         */
/* ================================================================== */

addStrings({
  en: { 'mod.nav': 'QA tools', 'mod.live': 'Responsive Live' },
  id: { 'mod.nav': 'Alat QA', 'mod.live': 'Responsive Live' },
});

const LIVE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="13" height="10" rx="1.5"/><path d="M6 18h5"/><rect x="17" y="8" width="5" height="12" rx="1.2"/></svg>';
// The live devices stay open while another module is, but send no frames: those take processor time.
const MODULES = [
  { id: 'home', key: 'mod.home', icon: HOME_ICON },
  { id: 'live', key: 'mod.live', icon: LIVE_ICON },
  { id: 'sitecheck', key: 'mod.sitecheck', icon: SITECHECK_ICON },
  { id: 'perf', key: 'mod.perf', icon: PERF_ICON },
  { id: 'webtest', key: 'mod.webtest', icon: WEBTEST_ICON },
  { id: 'mobile', key: 'mod.mobile', icon: MOBILE_ICON },
  { id: 'api', key: 'mod.api', icon: API_ICON },
];
let moduleId = 'home';

const moduleFromHash = () => {
  const id = location.hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  return MODULES.some((m) => m.id === id) ? id : 'home';
};

function renderModuleTabs() {
  const tabs = $('#mod-tabs');
  const badges = new Map([...tabs.querySelectorAll('.mod-tab')].map((a) => [a.dataset.mod, $('.btn-badge', a)]));
  tabs.replaceChildren(
    ...MODULES.map((m) => {
      const a = el('a', { className: 'mod-tab', href: `#/${m.id}`, role: 'tab', innerHTML: m.icon }, [el('span', { className: 'mod-label', textContent: t(m.key) })]);
      a.dataset.mod = m.id;
      a.setAttribute('aria-selected', String(m.id === moduleId));
      a.title = t(m.key);
      const badge = badges.get(m.id);
      if (badge) a.append(badge);
      return a;
    }),
  );
  document.title = `WEBARQ · QA · ${t(MODULES.find((m) => m.id === moduleId).key)}`;
}

function setModuleBadge(id, text) {
  const tab = $(`#mod-tabs [data-mod="${id}"]`);
  if (!tab) return;
  let badge = $('.btn-badge', tab);
  if (text && !badge) tab.append((badge = el('span', { className: 'btn-badge' })));
  if (badge) {
    badge.hidden = !text;
    badge.textContent = text || '';
  }
}

/** Does anybody see the live devices: their module is open, in a browser tab that is in front. */
const liveSeen = () => moduleId === 'live' && document.visibilityState === 'visible';
document.addEventListener('visibilitychange', () => state.panes.forEach((p) => p.ws && p.send({ t: 'pause', on: !liveSeen() })));

function showModule(id) {
  const was = moduleId;
  moduleId = id;
  const live = id === 'live';
  $('#live-bar').hidden = !live;
  $('#workspace-wrap').hidden = !live;
  $('#drawer').hidden = !live;
  $('#mod-home').hidden = id !== 'home';
  $('#mod-sitecheck').hidden = id !== 'sitecheck';
  $('#mod-perf').hidden = id !== 'perf';
  $('#mod-webtest').hidden = id !== 'webtest';
  $('#mod-mobile').hidden = id !== 'mobile';
  $('#mod-api').hidden = id !== 'api';
  if (!live) {
    closePicker();
    document.querySelectorAll('.popover:not([hidden])').forEach((pop) => (pop.hidden = true));
    document.querySelectorAll('[aria-controls][aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  renderModuleTabs();
  if (id === 'home') renderHome();
  if (id === 'sitecheck') renderSiteCheck();
  if (id === 'perf') renderPerf();
  if (id === 'api') renderApi();
  if (id === 'webtest') renderWebTests();
  else if (was === 'webtest') hideWebTests();
  if (id === 'mobile') renderMobile();
  else if (was === 'mobile') hideMobile();
  // Sizes were measured while hidden: fit the devices again.
  if (live && was !== 'live') requestAnimationFrame(relayout);
  if (live !== (was === 'live'))
    for (const p of state.panes) {
      if (p.ws) p.send({ t: 'pause', on: !liveSeen() });
      else if (live) p.connect();
    }
}

/** From the landing page: open an address on the devices of Responsive Live. */
function openLiveWith(url) {
  state.url = url;
  $('#url-input').value = url;
  for (const p of state.panes) {
    p.resetCounters();
    if (p.ws) p.goto(url);
    else p.currentUrl = ''; // starts with state.url when it is shown
  }
  saveLayout();
  location.hash = '#/live';
}

function initModules() {
  initHome({
    root: $('#mod-home'),
    visible: () => moduleId === 'home',
    modules: MODULES.filter((m) => m.id !== 'home'),
    start: { live: openLiveWith, audit: (url) => openSiteCheckWith({ url }), lighthouse: (url) => openPerfWith({ url }), load: openLoadForm },
    open: {
      sitecheck: openSiteCheck,
      perf: openPerf,
      loadtest: openLoadTest,
      apptest: openAppTest,
      run: openAppRun,
      webtest: openWebRun,
      batch: (id) => ((location.hash = '#/live'), openBatch(id)),
    },
  });
  initSiteCheck({
    root: $('#mod-sitecheck'),
    devices: () => state.devices,
    visible: () => moduleId === 'sitecheck',
    badge: (text) => setModuleBadge('sitecheck', text),
    show: () => (location.hash === '#/sitecheck' ? showModule('sitecheck') : (location.hash = '#/sitecheck')),
  });
  initPerf({
    root: $('#mod-perf'),
    visible: () => moduleId === 'perf',
    badge: (text) => setModuleBadge('perf', text),
    show: () => (location.hash === '#/perf' ? showModule('perf') : (location.hash = '#/perf')),
  });
  initWebTests({
    root: $('#mod-webtest'),
    devices: () => state.devices,
    visible: () => moduleId === 'webtest',
    badge: (text) => setModuleBadge('webtest', text),
    show: () => (location.hash === '#/webtest' ? showModule('webtest') : (location.hash = '#/webtest')),
  });
  initMobile({
    root: $('#mod-mobile'),
    visible: () => moduleId === 'mobile',
    badge: (text) => setModuleBadge('mobile', text),
    show: () => (location.hash = '#/mobile'),
  });
  initApi({ root: $('#mod-api'), visible: () => moduleId === 'api' });
  window.addEventListener('hashchange', () => showModule(moduleFromHash()));
  showModule(moduleFromHash());
}

/* ================================================================== */
/* Language (EN default / ID)                                          */
/* ================================================================== */

function renderLanguage() {
  const lang = getLang();
  document.documentElement.lang = lang;
  document.querySelectorAll('.lang-switch [data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  applyI18n(document);
}

function initLanguage() {
  renderLanguage();
  document.querySelectorAll('.lang-switch [data-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.lang === getLang()) return;
      setLang(b.dataset.lang);
      renderLanguage();
      refreshDynamicTexts();
    }),
  );
}

/** Strings built in JS (not data-i18n attributes) after a language switch. */
function refreshDynamicTexts() {
  const layoutSelect = $('#layout-select');
  for (const opt of layoutSelect.options) if (LAYOUTS[opt.value]) opt.textContent = t(LAYOUTS[opt.value].labelKey);
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  state.panes.forEach((p) => p.refreshTexts());
  showEmpty();
  if (!$('#device-picker').hidden) renderPicker();
  refreshPaneFilter();
  renderLogs();
  renderLoginsModal();
  renderBatchTexts();
  renderConditionsPopover();
  renderAuditTexts();
  renderModuleTabs();
  if (moduleId === 'home') renderHome();
  if (moduleId === 'sitecheck') renderSiteCheck();
  if (moduleId === 'perf') renderPerf();
  if (moduleId === 'api') renderApi();
  if (moduleId === 'webtest') renderWebTests();
  if (moduleId === 'mobile') renderMobile();
}

function initTheme() {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
  $('#theme-toggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
  });
  // Follow the OS setting until the tester picks a mode explicitly.
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => {
    if (!localStorage.getItem(THEME_KEY)) applyTheme(e.matches ? 'light' : 'dark');
  });
}

/* ================================================================== */
/* Boot                                                                */
/* ================================================================== */

async function init() {
  initLanguage();
  initTheme();
  initWorkspaceNav();
  startFpsMeter();
  initSyncInfo();
  initAccuracyInfo();
  initLogins({ panes: () => state.panes, active: () => state.active, locale: getLocale });
  initReport({ logs: () => state.logs, engineName, uaLabel, locale: getLocale });
  initConditions({ panes: () => state.panes, toast, save: () => saveLayout() });
  initAudit({ panes: () => state.panes, engineName, openSiteCheck: (url) => openSiteCheckWith({ url }), openPerf: (url) => openPerfWith({ url }) });
  initInspect({
    // A breakpoint chip opens a custom device exactly that wide, to check both sides of it.
    onCustomWidth: (width) => {
      const height = state.active?.viewport?.height || 800;
      const pane = addPane({ deviceId: 'custom', custom: { width: Math.max(240, width), height: Math.min(2400, Math.max(240, height)) } });
      pane.node.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    },
  });
  // Esc leaves inspect mode (before the key reaches the page).
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      const inspecting = state.panes.filter(isInspecting);
      if (!inspecting.length) return;
      inspecting.forEach((p) => toggleInspect(p, false));
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
  $('#logins-btn').prepend(el('span', { className: 'btn-ico', innerHTML: KEY_ICON }));
  $('#batch-btn').prepend(el('span', { className: 'btn-ico', innerHTML: BATCH_ICON }));
  $('#logins-btn').addEventListener('click', openLoginsModal);
  $('#batch-btn').addEventListener('click', openBatchModal);
  $('#btn-back').innerHTML = ICONS.back;
  $('#btn-forward').innerHTML = ICONS.forward;
  $('#btn-reload').innerHTML = ICONS.reload;

  const res = await fetch('/api/devices');
  const { devices } = await res.json();
  state.devices = devices;
  state.byId = new Map(devices.map((d) => [d.id, d]));
  initBatch({ devices: () => state.devices, panes: () => state.panes, active: () => state.active, url: () => state.url, button: $('#batch-btn') });
  initModules();

  const layoutSelect = $('#layout-select');
  for (const [key, l] of Object.entries(LAYOUTS)) layoutSelect.append(el('option', { value: key, textContent: t(l.labelKey) }));

  const saved = loadLayout();
  state.url = saved?.url || '';
  state.sync = saved?.sync ?? true;
  state.syncScroll = saved?.syncScroll ?? true;
  state.zoom = saved?.zoom || 'fit';
  state.deviceChrome = saved?.deviceChrome !== false;
  $('#device-chrome').checked = state.deviceChrome;
  $('#url-input').value = state.url;
  $('#sync-toggle').checked = state.sync;
  $('#sync-scroll').checked = state.syncScroll;
  $('#sync-scroll').disabled = !state.sync;
  $('#zoom-select').value = state.zoom;

  const panes = saved?.panes?.filter((p) => p.deviceId === 'custom' || state.byId.has(p.deviceId));
  if (panes?.length) panes.forEach((p) => addPane(p, { save: false }));
  else applyLayout('standard');
  refreshPaneFilter();

  /* Top bar */
  $('#url-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('#url-input').value.trim();
    if (!url) return;
    // Same rule as the server: only http(s). Rejected here so a bad URL is never saved as the start URL.
    const scheme = (url.match(/^([a-z][a-z0-9+.-]*):\/\//i) || url.match(/^(about|data|javascript|file|chrome|view-source|blob):/i))?.[1];
    if (scheme && !/^https?$/i.test(scheme)) {
      toast(t('err.protocol_blocked', { protocol: `${scheme.toLowerCase()}:` }));
      return;
    }
    if (state.sync) state.url = url;
    for (const p of targets()) {
      p.resetCounters();
      p.goto(url);
    }
    saveLayout();
  });
  $('#btn-back').addEventListener('click', () => targets().forEach((p) => p.history('back')));
  $('#btn-forward').addEventListener('click', () => targets().forEach((p) => p.history('forward')));
  $('#btn-reload').addEventListener('click', () => targets().forEach((p) => p.history('reload')));
  $('#sync-toggle').addEventListener('change', (e) => {
    state.sync = e.target.checked;
    $('#sync-scroll').disabled = !state.sync;
    saveLayout();
  });
  $('#sync-scroll').addEventListener('change', (e) => {
    state.syncScroll = e.target.checked;
    saveLayout();
  });
  $('#zoom-select').addEventListener('change', (e) => {
    state.zoom = e.target.value;
    relayout();
    saveLayout();
  });
  $('#device-chrome').addEventListener('change', (e) => {
    state.deviceChrome = e.target.checked;
    state.panes.forEach((p) => p.renderChrome());
    relayout();
    saveLayout();
  });
  layoutSelect.addEventListener('change', () => {
    applyLayout(layoutSelect.value);
    layoutSelect.value = '';
  });
  initDevicePicker();
  $('#btn-shot-all').addEventListener('click', () => state.panes.forEach((p) => p.screenshot(false)));

  /* Paste text into the focused device */
  document.addEventListener('paste', (e) => {
    const pane = state.panes.find((p) => p.kbd === document.activeElement);
    if (!pane) return;
    e.preventDefault();
    const text = e.clipboardData?.getData('text');
    if (text) pane.send({ t: 'text', text });
  });

  /* Logs */
  $('#drawer-toggle').addEventListener('click', () => setDrawer($('#drawer').classList.contains('collapsed')));
  document.querySelectorAll('.tab').forEach((t) =>
    t.addEventListener('click', () => {
      state.logTab = t.dataset.tab;
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      renderLogs();
    }),
  );
  $('#log-pane-filter').addEventListener('change', (e) => {
    state.logPane = e.target.value;
    renderLogs();
  });
  $('#log-level-filter').addEventListener('change', (e) => {
    state.logLevel = e.target.value;
    renderLogs();
  });
  $('#log-clear').addEventListener('click', () => {
    state.logs = [];
    state.panes.forEach((p) => p.resetCounters());
    updateCounts();
    renderLogs();
  });
  renderLogs();

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(relayout, 80);
  });
  requestAnimationFrame(relayout);
}

init().catch((err) => toast(t('toast.loadFailed', { msg: err.message })));
