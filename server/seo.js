/* SEO & content and accessibility of a whole site, for the Site Audit module (server/sitecheck.js).
 *
 * The checks inside one page are the audit panel's (server/audit.js, run without the responsive
 * ones). This file adds what needs the server or more than one page: robots.txt, the X-Robots-Tag
 * header, a staging address left in the canonical / hreflang / Open Graph tags, a canonical that
 * points at another page, titles and descriptions used on more than one page, and axe results per
 * rule across pages. Everything here is pure except fetchRobots. */

import { isStagingHost } from './links.js';

const MAX_ROBOTS_BYTES = 500 * 1024; // what Google reads of a robots.txt
const ROBOTS_TEXT_KEPT = 4000; // shown in the report
const IMPACT_RANK = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const LEVEL_RANK = { fail: 3, warn: 2, info: 1, pass: 0 };

/* ---------------- robots.txt ---------------- */

/** robots.txt → { groups: [{ agents: ['*'], rules: [{ allow, path }] }], sitemaps: [url] }. */
export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let group = null;
  let agentLine = false; // consecutive User-agent lines share one group
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = raw.replace(/#.*$/, '').match(/^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2];
    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === 'user-agent') {
      if (!agentLine || !group) groups.push((group = { agents: [], rules: [] }));
      group.agents.push(value.toLowerCase());
      agentLine = true;
      continue;
    }
    agentLine = false;
    if (group && (key === 'allow' || key === 'disallow')) group.rules.push({ allow: key === 'allow', path: value });
  }
  return { groups, sitemaps };
}

/** The rules that apply to a crawler: its own groups if it has any, otherwise those for "*". */
export function rulesFor(parsed, agent = 'googlebot') {
  const of = (name) => parsed.groups.filter((g) => g.agents.includes(name)).flatMap((g) => g.rules);
  return parsed.groups.some((g) => g.agents.includes(agent)) ? of(agent) : of('*');
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function ruleMatches(rulePath, path) {
  const anchored = rulePath.endsWith('$');
  const body = anchored ? rulePath.slice(0, -1) : rulePath;
  return new RegExp(`^${body.split('*').map(escapeRe).join('.*')}${anchored ? '$' : ''}`).test(path);
}

/**
 * The rule that decides a path ("/about?x=1"), as Google reads robots.txt: the longest matching
 * path wins, Allow wins a tie, "*" matches anything and "$" ends the path. null: nothing matches.
 */
export function robotsRule(rules, path) {
  let best = null;
  for (const r of rules || []) {
    if (!r.path || !ruleMatches(r.path, path)) continue; // "Disallow:" with no path allows everything
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow && !best.allow)) best = r;
  }
  return best;
}

export const robotsAllows = (rules, path) => robotsRule(rules, path)?.allow !== false;

/** What the report says about one robots.txt (status as fetched; text may be null). */
export function robotsReport({ url, status = null, error = null, text = null }) {
  const out = { url, status, error, level: 'pass', rules: [], sitemaps: [], blocksAll: false, text: null, truncated: false };
  if (error || !status) return { ...out, level: 'warn' };
  if (status === 404 || status === 410) return { ...out, level: 'info' }; // no robots.txt: everything may be crawled
  // Google treats a robots.txt it cannot read (5xx) as "crawl nothing".
  if (status >= 500) return { ...out, level: 'warn', blocksAll: true };
  if (status >= 400) return { ...out, level: 'warn' };
  const parsed = parseRobots(text);
  const rules = rulesFor(parsed);
  const blocksAll = !robotsAllows(rules, '/');
  return {
    ...out,
    level: blocksAll ? 'warn' : 'pass',
    rules,
    sitemaps: parsed.sitemaps.slice(0, 20),
    blocksAll,
    text: String(text || '').slice(0, ROBOTS_TEXT_KEPT),
    truncated: String(text || '').length > ROBOTS_TEXT_KEPT,
  };
}

/** Fetch /robots.txt with a Playwright request context (the crawl's cookies and staging password). */
export async function fetchRobots(request, origin) {
  const url = `${origin}/robots.txt`;
  try {
    const res = await request.get(url, { timeout: 15_000, maxRedirects: 5, failOnStatusCode: false });
    const body = res.ok() ? (await res.body()).subarray(0, MAX_ROBOTS_BYTES).toString('utf8') : null;
    return robotsReport({ url, status: res.status(), text: body });
  } catch (err) {
    return robotsReport({ url, error: String(err?.message || err).split('\n')[0].slice(0, 200) });
  }
}

/* ---------------- One page ---------------- */

/** Same page, on any host: a staging page's canonical normally names the live domain. */
const samePage = (a, b) => {
  const norm = (s) => {
    const u = new URL(s);
    return (u.pathname.replace(/\/+$/, '') || '/') + u.search;
  };
  try {
    return norm(a) === norm(b);
  } catch {
    return false;
  }
};

const hostOf = (s) => {
  try {
    return new URL(s).hostname;
  } catch {
    return '';
  }
};

/**
 * The SEO result of one crawled page: the in-page checks plus what only the server knows.
 * @param {{ checks: object[], facts: object }} seo   from auditForSite
 * @param {{ url: string, headers?: object, rules?: object[]|null }} page   its final URL, response headers, robots.txt rules
 */
export function pageSeo(seo, { url, headers = {}, rules = null }) {
  const checks = seo.checks.map((c) => ({ ...c }));
  const facts = { ...seo.facts };
  const byId = (id) => checks.find((c) => c.id === id);

  // noindex can also come from the server, in the X-Robots-Tag header.
  const header = headers['x-robots-tag'];
  if (header) {
    facts.robotsHeader = String(header).slice(0, 200);
    if (/\b(noindex|none)\b/i.test(header)) {
      const robots = byId('robots');
      const value = [robots?.value, `X-Robots-Tag: ${facts.robotsHeader}`].filter(Boolean).join(', ');
      if (robots) Object.assign(robots, { level: 'warn', value });
      else checks.push({ id: 'robots', level: 'warn', value });
    }
  }

  // robots.txt keeps search engines away from this page.
  if (rules) {
    let path = '/';
    try {
      const u = new URL(url);
      path = u.pathname + u.search;
    } catch {
      /* keep "/" */
    }
    const rule = robotsRule(rules, path);
    if (rule && !rule.allow) {
      facts.robotsTxt = `Disallow: ${rule.path}`;
      checks.push({ id: 'robotsTxt', level: 'warn', value: facts.robotsTxt });
    } else checks.push({ id: 'robotsTxt', level: 'pass' });
  }

  // A canonical to another path: this page says it is a copy of that one.
  if (facts.canonical && !samePage(facts.canonical, url)) {
    facts.canonicalOther = true;
    checks.push({ id: 'canonicalOther', level: 'info', value: facts.canonical });
  }

  // Addresses of a staging or local host left in tags search engines and social sites read.
  const pageHost = hostOf(url);
  const tagged = [
    ['canonical', facts.canonical],
    ['og:url', facts.ogUrl],
    ['og:image', facts.ogImage],
    ...(facts.hreflang || []).map((h) => [`hreflang ${h.lang}`, h.href]),
  ];
  const staging = tagged.filter(([, href]) => href && hostOf(href) && hostOf(href) !== pageHost && isStagingHost(hostOf(href))).map(([tag, href]) => `${tag} → ${href}`);
  checks.push(staging.length ? { id: 'stagingMeta', level: 'fail', value: staging.length, examples: staging.slice(0, 8) } : { id: 'stagingMeta', level: 'pass' });

  return { checks, facts };
}

/** Worst level of one page's SEO checks (info does not count). */
export function seoLevel(seo) {
  if (seo?.state !== 'done') return null;
  const levels = seo.checks.map((c) => c.level);
  return levels.includes('fail') ? 'fail' : levels.includes('warn') ? 'warn' : 'pass';
}

/** Kept out of search results: noindex (meta or header) or robots.txt. */
export const isHidden = (seo) => seo?.state === 'done' && seo.checks.some((c) => (c.id === 'robots' || c.id === 'robotsTxt') && c.level === 'warn');

/* ---------------- Across pages ---------------- */

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * Values shared by more than one page: [{ value, pages: [u] }], most pages first. Case and spaces
 * do not count; empty values are left out (the per-page check reports them).
 * @param {{ u: number, value: string|null }[]} list
 */
export function duplicateGroups(list) {
  const by = new Map();
  for (const { u, value } of list) {
    const v = clean(value);
    if (!v) continue;
    const key = v.toLowerCase();
    if (!by.has(key)) by.set(key, { value: v, pages: [] });
    by.get(key).pages.push(u);
  }
  return [...by.values()].filter((g) => g.pages.length > 1).sort((a, b) => b.pages.length - a.pages.length || a.value.localeCompare(b.value));
}

/**
 * Per check, the pages at each level and the page that shows the worst one; shared by the security
 * and SEO tabs. `list`: [{ u, checks }].
 */
export function checkRows(list) {
  const byCheck = new Map();
  for (const { u, checks } of list) {
    for (const c of checks) {
      if (!byCheck.has(c.id)) byCheck.set(c.id, { id: c.id, fail: [], warn: [], info: [], pass: [], sample: null });
      const row = byCheck.get(c.id);
      row[c.level].push(u);
      if (!row.sample || LEVEL_RANK[c.level] > LEVEL_RANK[row.sample.level]) row.sample = { ...c, u };
    }
  }
  return [...byCheck.values()].map((r) => ({
    id: r.id,
    counts: { fail: r.fail.length, warn: r.warn.length, info: r.info.length, pass: r.pass.length },
    pages: { fail: r.fail.slice(0, 50), warn: r.warn.slice(0, 50), info: r.info.slice(0, 50) },
    sample: r.sample,
  }));
}

/** SEO of the whole run: pages per level, per check, duplicate titles and descriptions. */
export function seoTotals(pages) {
  const done = pages.filter((p) => p.seo?.state === 'done');
  const counts = { fail: 0, warn: 0, pass: 0, error: 0, hidden: 0 };
  for (const p of pages) {
    if (p.seo?.state === 'error') counts.error++;
    const level = seoLevel(p.seo);
    if (level) counts[level]++;
    if (isHidden(p.seo)) counts.hidden++;
  }
  // A page with a canonical to another page is meant to be a copy: not a duplicate.
  const own = done.filter((p) => !p.seo.facts.canonicalOther);
  const groups = (key) => duplicateGroups(own.map((p) => ({ u: p.u, value: p.seo.facts[key] })));
  return { pages: counts, checks: checkRows(done.map((p) => ({ u: p.u, checks: p.seo.checks }))), duplicates: { title: groups('title'), description: groups('description') } };
}

/** axe results of the whole run, per rule: impact, the pages it is on, elements, one example. */
export function a11yTotals(pages) {
  const counts = { issues: 0, clean: 0, severe: 0, error: 0 };
  const rules = new Map();
  for (const p of pages) {
    const a = p.a11y;
    if (a?.state === 'error') counts.error++;
    if (a?.state !== 'done') continue;
    counts[a.violations.length ? 'issues' : 'clean']++;
    if (a.violations.some((v) => v.impact === 'critical' || v.impact === 'serious')) counts.severe++;
    for (const v of a.violations) {
      if (!rules.has(v.id)) rules.set(v.id, { id: v.id, impact: v.impact, help: v.help, description: v.description, helpUrl: v.helpUrl, tags: v.tags, pages: [], elements: 0, sample: null });
      const r = rules.get(v.id);
      r.pages.push(p.u);
      r.elements += v.count;
      r.sample ||= { u: p.u, nodes: v.nodes };
    }
  }
  const list = [...rules.values()].sort((a, b) => (IMPACT_RANK[a.impact] ?? 9) - (IMPACT_RANK[b.impact] ?? 9) || b.pages.length - a.pages.length || a.id.localeCompare(b.id));
  return { pages: counts, rules: list };
}

/** Worst axe impact on one page, and how many rules fail there. */
export function a11yBrief(a) {
  if (a?.state !== 'done') return a && { state: a.state, error: a.error };
  const impacts = a.violations.map((v) => v.impact);
  const worst = Object.keys(IMPACT_RANK).find((k) => impacts.includes(k)) || null;
  return { state: 'done', rules: a.violations.length, elements: a.violations.reduce((n, v) => n + v.count, 0), worst };
}
