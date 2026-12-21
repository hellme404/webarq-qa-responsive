/**
 * The score (0–100) of a Site Audit for security headers, SEO & content, and accessibility, and how
 * many points each finding costs. No DOM, so the unit tests can import it; the explanation testers
 * read is in sitecheck.js (sa.how.*): keep the two in step.
 *
 * Security and SEO: every check has a weight. Passed or optional counts in full, weak counts half,
 * missing or wrong counts nothing, averaged over the pages. A security problem that has to be fixed
 * before going live keeps the score at 49 or lower.
 * Accessibility: axe only tells what is wrong, so every broken rule takes a share of what is left, by
 * how bad it is and on how many pages. A critical or serious one keeps the score below 90.
 */

const SECURITY = { https: 25, httpRedirect: 10, tls: 15, hsts: 10, csp: 15, frame: 10, nosniff: 5, referrer: 3, permissions: 2, cookies: 10, leak: 5, cors: 5 };
// Not here: noindex, nofollow and robots.txt (right on a staging site), sitemap.xml (one per site, not
// per page), and what is only optional.
const SEO = { title: 15, description: 10, h1: 10, lang: 5, canonical: 8, viewport: 10, viewportZoom: 10, og: 8, imgAlt: 10, linkText: 8, mixedContent: 8, stagingMeta: 10, favicon: 3, structuredData: 3 };
const DUPLICATES = { dupTitle: 8, dupDescription: 5 };
const IMPACT = { critical: 0.25, serious: 0.15, moderate: 0.05, minor: 0.02 };
const MUST_FIX_MAX = 49;
const SERIOUS_MAX = 89;
// A warning about one of these without a value: the protection or tag is not there at all.
const MISSING = new Set(['hsts', 'csp', 'frame', 'nosniff', 'canonical', 'favicon']);

/** good from 90, fair from 50, poor below (as Lighthouse does). */
export const scoreLevel = (n) => (n >= 90 ? 'good' : n >= 50 ? 'fair' : 'poor');

const total = (c) => c.counts.fail + c.counts.warn + c.counts.info + c.counts.pass;
const share = (c) => {
  const weak = MISSING.has(c.id) && !c.sample?.value ? 0 : 0.5;
  return (c.counts.pass + c.counts.info + weak * c.counts.warn) / total(c);
};

function weighted(checks, weights, extra = {}) {
  let have = 0;
  let all = 0;
  for (const c of checks) {
    const w = weights[c.id];
    if (!w || !total(c)) continue;
    all += w;
    have += w * share(c);
  }
  for (const { w, part } of Object.values(extra)) {
    all += w;
    have += w * part;
  }
  return all ? (100 * have) / all : null;
}

// 99.6 is not a perfect score: something is still wrong.
const round = (x, perfect) => (perfect ? 100 : Math.min(99, Math.round(x)));

/** { score, gain: { id: points } }: `fixed(id)` is the score once that finding is gone. */
function withGains(score, ids, fixed) {
  const gain = {};
  for (const id of ids) {
    const points = fixed(id) - score;
    if (points > 0) gain[id] = points;
  }
  return { score, gain };
}

const bad = (c) => c.counts.fail + c.counts.warn > 0;
const asPassed = (checks, id) => checks.map((c) => (c.id === id ? { ...c, counts: { fail: 0, warn: 0, info: 0, pass: total(c) } } : c));

/** @param {object[]} checks  rows of checkRows (server/seo.js); null when there is nothing to score */
export function securityScore(checks) {
  const of = (list) => {
    const x = weighted(list, SECURITY);
    if (x === null) return null;
    const n = round(x, !list.some((c) => SECURITY[c.id] && bad(c)));
    return list.some((c) => c.counts.fail) ? Math.min(MUST_FIX_MAX, n) : n;
  };
  const score = of(checks);
  return score === null ? null : withGains(score, checks.filter(bad).map((c) => c.id), (id) => of(asPassed(checks, id)));
}

/** @param {{ checks: object[], duplicates: object, pages: object }} seo  as in the summary of a check */
export function seoScore({ checks, duplicates, pages }) {
  const n = pages.pass + pages.warn + pages.fail;
  const dup = (key) => (n > 1 ? 1 - Math.min(1, (duplicates?.[key]?.groups || []).reduce((a, g) => a + g.pageCount, 0) / n) : 1);
  const extra = n > 1 ? { dupTitle: { w: DUPLICATES.dupTitle, part: dup('title') }, dupDescription: { w: DUPLICATES.dupDescription, part: dup('description') } } : {};
  const of = (list, more) => {
    const x = weighted(list, SEO, more);
    return x === null ? null : round(x, !list.some((c) => SEO[c.id] && bad(c)) && Object.values(more).every((e) => e.part === 1));
  };
  if (!checks.length) return null;
  const score = of(checks, extra);
  if (score === null) return null;
  const ids = [...checks.filter(bad).map((c) => c.id), ...Object.keys(extra)];
  return withGains(score, ids, (id) => (extra[id] ? of(checks, { ...extra, [id]: { ...extra[id], part: 1 } }) : of(asPassed(checks, id), extra)));
}

/** @param {{ rules: object[], pages: { issues: number, clean: number } }} a11y */
export function a11yScore({ rules, pages }) {
  const n = pages.issues + pages.clean;
  if (!n) return null;
  const of = (list) => {
    const x = list.reduce((left, r) => left * (1 - (IMPACT[r.impact] ?? IMPACT.moderate) * Math.min(1, r.pageCount / n)), 100);
    const score = round(x, !list.length);
    return list.some((r) => r.impact === 'critical' || r.impact === 'serious') ? Math.min(SERIOUS_MAX, score) : score;
  };
  return withGains(of(rules), rules.map((r) => r.id), (id) => of(rules.filter((r) => r.id !== id)));
}
