/* Web Tests: the live screen a test is recorded on. The same socket and picture as a device of Responsive
 * Live, but on its own: it opens without the shared login, and reports what is done on it as steps. */

import { el } from './dom.js';
import { loadAuth } from './logins.js';

const NAMED = new Set(['Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Shift', 'Control', 'Alt', 'Meta']);
const HOVER_MS = 60;

export class LiveScreen {
  /**
   * @param {object} o
   * @param {object} o.device  one of /api/devices
   * @param {string} o.url
   * @param {{ run: string, k: number }} [o.hand]  not a recording: the screen of a running test that waits for a step by hand
   * @param {string} o.label   what the picture is, for screen readers
   * @param {(event: object) => void} o.on  { step } { pick } { options } { note } { url } { ready } { frame } { error, fatal } { auth } { lost }
   */
  constructor({ device, url, hand, label, on }) {
    Object.assign(this, { device, url, hand, on, picking: false, seen: false });
    this.canvas = el('canvas', { width: device.viewport.width, height: device.viewport.height });
    this.mark = el('span', { className: 'wt-mark', hidden: true });
    // Keys go through a text field that nobody sees: it also gets what an input method composes.
    this.keys = el('textarea', { className: 'kbd-proxy', autocapitalize: 'off', spellcheck: false, ariaLabel: label });
    this.box = el('div', { className: `wt-screen ${device.category}` }, [this.canvas, this.mark, this.keys]);
    this.box.style.setProperty('--ratio', `${device.viewport.width} / ${device.viewport.height}`);
    this.bind();
    this.connect();
  }

  connect() {
    this.seen = false;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${this.hand ? `/webtest?run=${this.hand.run}&device=${this.hand.k}` : ''}`);
    ws.binaryType = 'blob';
    this.ws = ws;
    ws.onopen = () => {
      if (!this.hand) this.send({ t: 'start', deviceId: this.device.id, url: this.url, auth: loadAuth(), record: true });
      this.size();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      if (typeof e.data === 'string') return this.message(JSON.parse(e.data));
      this.next = e.data;
      if (!this.drawing) this.draw();
    };
    ws.onclose = () => this.ws === ws && this.on({ lost: true });
  }

  /** From the first page again, with an empty browser; a running test just shows its screen again. */
  again() {
    const old = this.ws;
    this.ws = null;
    old?.close();
    this.connect();
  }

  close() {
    const old = this.ws;
    this.ws = null;
    old?.close();
    this.sizes?.disconnect();
  }

  send(m) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Pictures no larger than they are shown. */
  size() {
    const r = this.canvas.getBoundingClientRect();
    if (r.width) this.send({ t: 'display', width: Math.round(r.width * (devicePixelRatio || 1)), height: Math.round(r.height * (devicePixelRatio || 1)) });
  }

  message(m) {
    if (m.t === 'rec') {
      if (m.step) this.on({ step: m.step });
      if (m.note) this.on({ note: m.note });
      if (m.options) this.on({ options: m.options });
      if ('pick' in m && this.picking) this.picked(m.pick);
    } else if (m.t === 'url') this.on({ url: m.url });
    else if (m.t === 'ready') this.size(), this.on({ ready: true });
    else if (m.t === 'auth_required') this.on({ auth: m.origin });
    else if (m.t === 'error') this.on({ error: m });
  }

  async draw() {
    this.drawing = true;
    while (this.next) {
      const blob = this.next;
      this.next = null; // only the newest one, when they come faster than they can be drawn
      try {
        const bmp = await createImageBitmap(blob);
        if (this.canvas.width !== bmp.width || this.canvas.height !== bmp.height) Object.assign(this.canvas, { width: bmp.width, height: bmp.height });
        this.canvas.getContext('2d').drawImage(bmp, 0, 0);
        bmp.close();
        if (!this.seen) this.on({ frame: (this.seen = true) });
      } catch {
        /* a broken picture: the next one comes */
      }
    }
    this.drawing = false;
  }

  /* ---- Choosing an element for a check instead of using the page ---- */

  pick(on) {
    this.picking = on;
    this.mark.hidden = true;
    this.box.classList.toggle('picking', on);
  }

  picked(p) {
    this.mark.hidden = !p;
    if (!p) return;
    const { width, height } = this.device.viewport;
    const pct = (v, of) => `${(100 * v) / of}%`;
    Object.assign(this.mark.style, { left: pct(p.rect.x, width), top: pct(p.rect.y, height), width: pct(p.rect.w, width), height: pct(p.rect.h, height) });
    if (!p.hover) this.on({ pick: p });
  }

  /* ---- Mouse, finger and keys ---- */

  at(e) {
    const r = this.canvas.getBoundingClientRect();
    const { width, height } = this.device.viewport;
    const within = (v, max) => Math.max(0, Math.min(max - 1, v));
    return { x: within(((e.clientX - r.left) / r.width) * width, width), y: within(((e.clientY - r.top) / r.height) * height, height) };
  }

  bind() {
    const { canvas: c, keys } = this;
    const touch = this.device.hasTouch;
    let finger = null;
    let move = null;
    let wheel = null;
    let hoverAt = 0;
    const later = (fn) => requestAnimationFrame(fn);
    const sendMove = () => {
      if (move) this.send({ t: 'mouse', a: 'move', ...move });
      move = null;
    };
    const scroll = (at, dx, dy) => {
      if (!wheel) {
        wheel = { ...at, dx: 0, dy: 0 };
        later(() => {
          this.send({ t: 'wheel', ...wheel });
          wheel = null;
        });
      }
      wheel.dx += dx;
      wheel.dy += dy;
      this.mark.hidden = true;
    };
    const button = (e) => ['left', 'middle', 'right'][e.button] || 'left';

    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      keys.focus({ preventScroll: true });
      if (this.picking) return this.send({ t: 'rec_pick', ...this.at(e) });
      c.setPointerCapture(e.pointerId);
      if (touch) return (finger = { x: e.clientX, y: e.clientY, from: [e.clientX, e.clientY], drag: false });
      sendMove();
      this.down = true;
      this.send({ t: 'mouse', a: 'down', ...this.at(e), button: button(e) });
    });
    c.addEventListener('pointermove', (e) => {
      if (this.picking) {
        if (performance.now() - hoverAt < HOVER_MS) return;
        hoverAt = performance.now();
        return this.send({ t: 'rec_pick', hover: true, ...this.at(e) });
      }
      if (!touch) {
        if (!move) later(sendMove);
        return (move = this.at(e));
      }
      if (!finger) return;
      if (Math.hypot(e.clientX - finger.from[0], e.clientY - finger.from[1]) > 6) finger.drag = true;
      if (finger.drag) {
        const k = this.device.viewport.width / c.getBoundingClientRect().width;
        scroll(this.at(e), (finger.x - e.clientX) * k, (finger.y - e.clientY) * k);
      }
      Object.assign(finger, { x: e.clientX, y: e.clientY });
    });
    const up = (e) => {
      if (touch) {
        if (finger && !finger.drag && e.type === 'pointerup') this.send({ t: 'tap', ...this.at(e) });
        finger = null;
      } else if (this.down) {
        sendMove();
        this.down = false;
        this.send({ t: 'mouse', a: 'up', ...this.at(e), button: button(e) });
      }
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.device.viewport.height : 1;
      scroll(this.at(e), e.deltaX * unit, e.deltaY * unit);
    }, { passive: false });

    const held = new Set();
    const release = () => {
      for (const key of held) this.send({ t: 'key', a: 'up', key });
      held.clear();
    };
    keys.addEventListener('input', (e) => {
      if (!e.isComposing && e.data) this.send({ t: 'text', text: e.data });
      if (!e.isComposing) keys.value = '';
    });
    keys.addEventListener('compositionend', (e) => {
      if (e.data) this.send({ t: 'text', text: e.data });
      keys.value = '';
    });
    keys.addEventListener('paste', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = e.clipboardData?.getData('text');
      if (text) this.send({ t: 'text', text });
    });
    keys.addEventListener('keydown', (e) => {
      if (e.isComposing || ['Unidentified', 'Dead', 'Process'].includes(e.key)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'v') return; // paste
      e.preventDefault();
      e.stopPropagation();
      if (NAMED.has(e.key)) {
        held.add(e.key);
        this.send({ t: 'key', a: 'down', key: e.key });
      } else if (e.key.length === 1) this.send({ t: 'key', a: mod || e.altKey ? 'press' : 'type', key: e.key });
    });
    keys.addEventListener('keyup', (e) => {
      if (held.delete(e.key)) this.send({ t: 'key', a: 'up', key: e.key });
    });
    keys.addEventListener('focus', () => this.box.classList.add('focused'));
    keys.addEventListener('blur', () => (this.box.classList.remove('focused'), release()));
    this.sizes = new ResizeObserver(() => {
      clearTimeout(this.sizeTimer);
      this.sizeTimer = setTimeout(() => this.size(), 200);
    });
    this.sizes.observe(c);
  }
}
