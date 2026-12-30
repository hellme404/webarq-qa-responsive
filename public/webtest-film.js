/* Plays the film of one device of a web test back: play, drag, speed. What is shown when: webtest-timeline.js. */

import { el } from './dom.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { frameAt, sceneAt, startOfStep, timeline } from './webtest-timeline.js';

const SPEEDS = [0.5, 1, 2, 4];
let speed = 1; // the same for every device that is looked at

const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/**
 * @param {object} o
 * @param {() => Promise<ArrayBuffer>} o.load   all pictures, one after the other
 * @param {number[][]} o.frames                 [time, bytes] of each
 * @param {object[]} o.results
 * @param {(i: number) => boolean} o.byHand
 * @param {{width: number, height: number}} o.viewport
 * @param {(i: number, started: boolean) => void} o.onStep   another step is on screen now
 * @param {(err: Error) => void} o.onError
 */
export function filmPlayer({ load, frames, results, byHand, viewport, onStep, onError }) {
  const line = timeline(results, frames, byHand);
  const starts = [];
  frames.reduce((sum, f) => (starts.push(sum), sum + f[1]), 0);
  const canvas = el('canvas', { width: viewport.width, height: viewport.height });
  canvas.setAttribute('role', 'img');
  const g = canvas.getContext('2d');
  let bytes = null;
  let loading = null;
  let now = 0;
  let playing = false;
  let shown = -1; // the step on screen
  let tick = 0;
  let closed = false;
  let picture = null; // { n, bitmap }
  let wanted = null;
  let drawing = false;

  const word = el('span', {});
  const button = el('button', { type: 'button', className: 'btn primary small has-ico', onclick: () => (playing ? pause() : play()) });
  const bar = el('input', { type: 'range', min: 0, max: Math.round(line.total), step: 50, value: 0, className: 'wt-film-bar' });
  bar.setAttribute('aria-label', t('wt.film.bar'));
  const time = el('span', { className: 'num' });
  const pace = el('select', { title: t('wt.film.speed') }, SPEEDS.map((v) => el('option', { value: v, textContent: `${String(v).replace('.', t('wt.film.point'))}×`, selected: v === speed })));
  pace.setAttribute('aria-label', t('wt.film.speed'));
  pace.addEventListener('change', () => (speed = Number(pace.value)));
  const box = el('div', { className: 'wt-film' }, [button, bar, time, pace]);

  function dress() {
    const key = playing ? 'pause' : now >= line.total ? 'again' : now > 0 ? 'on' : 'play';
    word.textContent = t(`wt.film.${key}`);
    button.replaceChildren(icon(playing ? 'pause' : 'play'), word);
    bar.value = now;

    time.textContent = `${clock(now)} / ${clock(line.total)}`;
    bar.setAttribute('aria-valuetext', `${time.textContent}, ${t('wt.film.step', { n: Math.max(0, shown) + 1, total: results.length })}`);
  }

  /** Newest wish wins: dragging asks for more pictures than can be unpacked. */
  async function draw() {
    if (drawing) return;
    drawing = true;
    try {
      while (wanted && bytes && !closed) {
        const { n, mark } = wanted;
        wanted = null;
        if (picture?.n !== n) {
          const bitmap = await createImageBitmap(new Blob([bytes.slice(starts[n], starts[n] + frames[n][1])], { type: 'image/jpeg' })).catch(() => null);
          if (closed) return void bitmap?.close();
          if (!bitmap) continue;
          picture?.bitmap.close();
          picture = { n, bitmap };
        }
        g.drawImage(picture.bitmap, 0, 0, canvas.width, canvas.height);
        if (mark) point(mark);
      }
    } finally {
      drawing = false;
    }
  }
  /** A frame around the element and a dot where it was clicked. */
  function point({ x, y, w, h, pos = [0.5, 0.5] }) {
    const { width, height } = canvas;
    const unit = Math.max(2, width / 400);
    const color = getComputedStyle(box).getPropertyValue('--wt-mark').trim() || '#e11d48';
    g.save();
    g.strokeStyle = g.fillStyle = color;
    g.lineWidth = unit;
    g.strokeRect(x * width - unit, y * height - unit, w * width + unit * 2, h * height + unit * 2);
    g.beginPath();
    g.arc((x + w * pos[0]) * width, (y + h * pos[1]) * height, Math.min(18, unit * 5), 0, Math.PI * 2);
    g.globalAlpha = 0.35;
    g.fill();
    g.globalAlpha = 1;
    g.stroke();
    g.restore();
  }

  function show(started = false) {
    const scene = sceneAt(line, now);
    wanted = { n: frameAt(frames, scene.t), mark: scene.mark };
    canvas.setAttribute('aria-label', t('wt.film.step', { n: scene.step + 1, total: results.length }));
    draw();
    if (started || scene.step !== shown) onStep((shown = scene.step), started);
    dress();
  }

  async function ready() {
    if (bytes) return true;
    button.disabled = true;
    try {
      bytes = await (loading ??= load());
      return !closed;
    } catch (err) {
      loading = null;
      if (!closed) onError(err);
      return false;
    } finally {
      button.disabled = false;
    }
  }

  async function play() {
    if (!(await ready()) || playing) return;
    if (now >= line.total) now = 0;
    playing = true;
    let before = performance.now();
    show(true);
    const step = (at) => {
      if (!playing || closed) return;
      now = Math.min(line.total, now + (at - before) * speed);
      before = at;
      if (now >= line.total) playing = false;
      show();
      if (playing) tick = requestAnimationFrame(step);
    };
    tick = requestAnimationFrame(step);
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(tick);
    dress();
  }
  bar.addEventListener('input', async () => {
    const to = Number(bar.value);
    pause();
    now = to;
    if (await ready()) show(true);
  });
  dress();

  return {
    box,
    canvas,
    pause,
    /** The tester picked a step in the list: play from there. */
    goTo(i) {
      pause();
      now = startOfStep(line, i);
      shown = i;
      dress();
    },
    close() {
      closed = true;
      pause();
      picture?.bitmap.close();
      picture = bytes = null;
    },
  };
}
