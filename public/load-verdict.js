/**
 * Why a load test passed or not, read from its summary (server/loadtest.js, loadSummary): which title
 * fits, what happened, and what to do about it. Only facts and ids here, no words: the texts are in
 * loadtest.js (lt.why.*). No DOM, so the unit tests can import it.
 */

const FEW = 20; // below this many requests the p95 is simply the slowest one

/** What kind of failure an error key is, for the advice that goes with it. */
export function errorKind(key) {
  if (/^(assert|extract)/.test(key)) return 'check';
  if (key === '404' || key === '410') return 'notFound';
  if (key === '401' || key === '419') return 'login';
  if (key === '403' || key === '429') return 'blocked';
  if (/^5\d\d$/.test(key)) return 'server';
  if (/^\d+$/.test(key)) return 'refused';
  if (key === 'timeout') return 'timeout';
  return 'network';
}

/** { title, facts: [{ id, ... }], advice: [{ id, ... }] }, or null for a test without a verdict. */
export function explainVerdict(s) {
  const v = s.verdict;
  if (!v) return null;
  const failed = (id) => v.checks.find((c) => c.id === id && !c.pass);
  const { requests, errors } = s.total;
  const answered = typeof s.total.p95 === 'number';
  const slow = answered ? failed('p95') : null;
  const broken = failed('errors');
  const facts = [];
  const advice = [];

  let title = 'other';
  if (v.pass) title = errors ? 'passSome' : 'pass';
  else if (s.status === 'error') title = 'internal';
  else if (s.status === 'stopped') title = 'stopped';
  else if (!answered) title = 'none';
  else if (slow && broken) title = 'both';
  else if (slow) title = errors ? 'slow' : 'slowOnly';
  else if (broken) title = 'errors';
  if (!v.final) return { title, facts, advice };

  if (title === 'slowOnly') facts.push({ id: 'allAnswered', n: requests });
  if (slow) {
    const limit = slow.limit;
    const over = s.endpoints.filter((e) => e.p95 > limit).sort((a, b) => b.p95 - a.p95);
    if (s.endpoints.length > 1 && over.length) facts.push({ id: 'over', list: over.slice(0, 3).map((e) => ({ name: e.name, p95: e.p95 })), more: Math.max(0, over.length - 3) });
    const always = over.find((e) => e.requests > 1 && e.minMs > limit);
    if (always) facts.push({ id: 'always', name: always.name, min: always.minMs });
    advice.push({ id: 'slow' });
  }
  const top = s.errors?.[0];
  if (broken && top) {
    facts.push({ id: 'topError', step: top.step, key: top.key, n: top.count, errors });
    advice.push({ id: errorKind(top.key) });
  }
  if (s.status === 'done' && !broken && requests < FEW) advice.push({ id: 'few', n: requests });
  return { title, facts, advice };
}
