/* How the film of a web test is shown. A test runs too fast to follow and waits too long to watch, so the
 * time on screen is not the time of the run: every step stays for a moment, the picture stands still where
 * a click lands, and a wait in which nothing changes is cut short. No DOM and no Node in here. */

export const PACE = Object.freeze({ step: 1100, mark: 800, still: 1500, manual: 1600 }); // ms

/**
 * @param {{at?: number, ms: number, marks?: {t: number}[]}[]} results  one per step that ran
 * @param {number[][]} frames  [time in the run, bytes] of each picture
 * @param {(i: number) => boolean} [byHand]  is this step done by a person? Then it is not in the film.
 * @returns {{total: number, parts: object[]}} each part: `at` and `len` on screen, `from`–`to` in the run, step, mark
 */
export function timeline(results, frames, byHand = () => false) {
  const parts = [];
  let total = 0;
  const add = (from, to, len, step, mark = null) => {
    if (len <= 0) return;
    const p = parts.at(-1);
    if (p && !mark && !p.mark && p.step === step && p.to === from && p.len === p.to - p.from && len === to - from) Object.assign(p, { to, len: p.len + len });
    else parts.push({ at: total, len, from, to, step, mark });
    total += len;
  };
  const play = (from, to, step) => {
    let t = from;
    for (const stop of [...frames.map((f) => f[0]).filter((f) => f > from && f < to), to]) {
      add(t, stop, Math.min(stop - t, PACE.still), step);
      t = stop;
    }
  };
  const lastFrame = frames.at(-1)?.[0] ?? 0;
  results.forEach((r, i) => {
    if (!Number.isFinite(r.at)) return; // stopped before it began
    const from = i ? r.at : Math.max(r.at, frames[0]?.[0] ?? 0); // not the empty window before the first page
    const end = Math.max(from, results[i + 1]?.at ?? Math.max(r.at + r.ms, lastFrame));
    const began = total;
    if (byHand(i)) return add(end, end, PACE.manual, i);
    let t = from;
    for (const mark of r.marks || []) {
      const here = Math.min(end, Math.max(t, mark.t));
      play(t, here, i);
      add(here, here, PACE.mark, i, mark);
      t = here;
    }
    play(t, end, i);
    add(end, end, PACE.step - (total - began), i);
  });
  return { total, parts };
}

/** What is on screen at this moment: { t: time in the run, step, mark }. */
export function sceneAt({ total, parts }, now) {
  const at = Math.min(Math.max(0, now), total);
  const p = parts.findLast((x) => x.at <= at) || parts[0];
  return p ? { t: p.from + ((p.to - p.from) * Math.min(at - p.at, p.len)) / p.len, step: p.step, mark: p.mark } : { t: 0, step: 0, mark: null };
}

/** When a step begins on screen. */
export const startOfStep = ({ parts }, step) => parts.find((p) => p.step >= step)?.at ?? 0;

/** The picture of a moment in the run: the last one taken until then. */
export function frameAt(frames, t) {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (frames[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
