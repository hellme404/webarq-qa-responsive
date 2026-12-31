/* Every request of a load test, to look at later (JMeter: View Results Tree). A line for each one, and
 * the response with it while there is room.
 *
 * Looking at a response costs time (decompressing, masking secrets, compressing again) that would slow
 * down the test itself. So while the test runs a response is only held as it arrived, and a sample is
 * made of it when somebody opens it, or when the test is over and all of them go to disk.
 *
 * The room is limited, and part of it is for failures only: a long test fills the rest with good answers
 * before the site starts to fail. The first good answer to each step always gets its place. */

export const LOG = Object.freeze({
  lines: 20_000,
  okLines: 16_000,
  responses: 1000,
  okResponses: 800,
  bytes: 32 * 1024 * 1024, // as they arrive, mostly compressed
  okBytes: 24 * 1024 * 1024,
  perResponse: 256 * 1024,
});

export function createLog(steps) {
  const lines = []; // { t, user, iteration, step, fail, status, ms, bytes }, in the order they were answered
  const kept = new Map(); // number of the line → the result of the request, as runStep gave it
  const firstOk = new Array(steps).fill(false);
  let bytes = 0;
  const room = (step, failed) =>
    failed ? kept.size < LOG.responses && bytes < LOG.bytes : !firstOk[step] || (kept.size < LOG.okResponses && bytes < LOG.okBytes);
  return {
    lines,
    kept,
    /** Whether the body of a response with this status will be kept (asked when its headers are there). */
    wants: (step, status) => room(step, status >= 400),
    add(line, r) {
      if (lines.length >= (line.fail ? LOG.lines : LOG.okLines) && (line.fail || firstOk[line.step])) return;
      const n = lines.push(line) - 1;
      if (!room(line.step, !!line.fail)) return;
      if (!line.fail) firstOk[line.step] = true;
      const { decoded, ...held } = r; // the text again would take many times the room
      if (held.raw?.length > LOG.perResponse) {
        held.raw = Buffer.from(held.raw.subarray(0, LOG.perResponse)); // a copy: the rest is let go
        held.truncated = true;
      }
      bytes += (held.raw?.length || 0) + (held.request?.body?.length || 0) + 2048; // headers and the like
      kept.set(n, held);
    },
  };
}

/* On disk a line is a short row; `at` is where its response is in the file next to it: [from, length]. */

export const encodeLines = (lines) => lines.map((x) => [x.t, x.user, x.iteration, x.step, x.fail || 0, x.status ?? 0, x.ms ?? -1, x.bytes, ...(x.at || [])]);
export const decodeLines = (rows) =>
  rows.map(([t, user, iteration, step, fail, status, ms, bytes, from, length]) => ({ t, user, iteration, step, fail: fail || null, status: status || null, ms: ms < 0 ? null : ms, bytes, ...(length && { at: [from, length] }) }));

const PAGE = 100;
const PAGE_MAX = 1000;
const whole = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? Number(v) : null);

/** The lines that match, a page at a time: by step, by user, only the good or only the failed ones. */
export function findLines(lines, query = {}, has = () => true) {
  const [step, user] = [whole(query.step), whole(query.user)];
  const from = whole(query.from) ?? 0;
  const limit = Math.min(PAGE_MAX, whole(query.limit) || PAGE);
  const rows = [];
  let total = 0;
  lines.forEach((x, n) => {
    if (step !== null && x.step !== step) return;
    if (user !== null && x.user !== user) return;
    if (query.result === 'ok' ? x.fail : query.result === 'fail' ? !x.fail : false) return;
    if (total >= from && rows.length < limit) rows.push({ n, t: x.t, user: x.user, iteration: x.iteration, step: x.step, ok: !x.fail, fail: x.fail || null, status: x.status, ms: x.ms, bytes: x.bytes, kept: has(x, n) });
    total++;
  });
  return { total, rows };
}
