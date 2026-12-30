/* Web Tests: the film of a run on one device. The browser hands over a picture whenever its page changes;
 * these are written one after the other into a single file, and the result says when each was taken and
 * how long it is. The dashboard plays them back (public/webtest-film.js).
 *
 * A film never shows a secret. Once one was typed, a picture is kept only when the page showed no secret
 * right before and right after it; else the screenshot of the step, with its dots, takes its place. */

import fs from 'node:fs';
import { once } from 'node:events';

const EVERY = [[60_000, 120], [180_000, 330], [Infinity, 1000]]; // ms between pictures, coarser in a long test
const MAX_BYTES = 40 * 1024 ** 2;
const LONGEST = 1280; // px
const CALM = 3; // looks in a row without a secret before pictures count again
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** As sharp as the result page shows it: a phone a little sharper than its CSS pixels. */
function sizeOf({ width, height }, ratio) {
  const scale = Math.min(width <= 600 ? Math.min(ratio, 1.5) : 1, LONGEST / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * @param {object} o
 * @param {string} o.file
 * @param {number} o.began  the time that counts as 0
 * @param {() => Promise<boolean> | null} o.look  null while no secret was typed, else: is none to be seen now?
 */
export function createFilm({ file, began, look }) {
  const out = fs.createWriteStream(file);
  let broken = false;
  out.on('error', () => (broken = true));
  const frames = [];
  let bytes = 0;
  let last = null; // the picture before, to leave out repeated ones
  let next = null; // the newest picture, not judged yet
  let calm = CALM;
  let page = null;
  let over = false;

  const keep = (data, at) => {
    if (broken || over || bytes + data.length > MAX_BYTES || last?.equals(data)) return;
    last = data;
    bytes += data.length;
    frames.push([Math.max(frames.at(-1)?.[0] ?? 0, Math.round(at - began)), data.length]);
    out.write(data);
  };
  // One look at a time: the clock and the end of a step both ask for one.
  let turn = Promise.resolve();
  const judge = () =>
    (turn = turn.then(async () => {
      const shot = next;
      next = null;
      const asked = look();
      if (asked) calm = (await asked.catch(() => false)) ? calm + 1 : 0;
      if (shot && calm >= CALM) keep(shot.data, shot.at);
    }));
  const clock = (async () => {
    while (!over) {
      const spent = Date.now() - began;
      await sleep(EVERY.find(([until]) => spent < until)[1]);
      if (page) await judge();
    }
  })();

  const film = {
    /** From now on this page. A browser that cannot do it has no film; the test runs all the same. */
    async start(p, viewport, ratio) {
      await film.pause();
      page = p;
      await p.screencast
        .start({ size: sizeOf(viewport, ratio), quality: 60, fps: 10, onFrame: ({ data, timestamp }) => void (page === p && (next = { data, at: timestamp > began ? timestamp : Date.now() })) })
        .catch(() => (page = null));
    },
    async pause() {
      const p = page;
      if (!p) return;
      await judge();
      page = null;
      next = null;
      await Promise.race([p.screencast.stop().catch(() => {}), sleep(2000)]);
    },
    /** A secret is about to be typed where it can be read. */
    hush() {
      next = null;
      calm = 0;
    },
    /** The end of a step. `shot`: its screenshot, which has dots where a secret is. */
    async mark(shot) {
      if (page) await judge();
      if (calm >= CALM || !shot) return;
      const data = await fs.promises.readFile(shot).catch(() => null);
      if (data) keep(data, Date.now());
    },
    /** @returns {Promise<{frames: number[][]} | null>} */
    async end() {
      await film.pause();
      over = true;
      await clock;
      out.end();
      if (!broken) await Promise.race([once(out, 'finish').catch(() => {}), sleep(5000)]);
      if (!broken && frames.length) return { frames };
      await fs.promises.rm(file, { force: true }).catch(() => {});
      return null;
    },
  };
  return film;
}
