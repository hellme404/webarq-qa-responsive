/* SEO & content and accessibility of a whole site, for the Site Audit module (server/sitecheck.js).
 *
 * The checks inside one page are the audit panel's (server/audit.js, run without the responsive
 * ones). This file adds what needs the server or more than one page: robots.txt, sitemap.xml, the X-Robots-Tag
 * header, a staging address left in the canonical / hreflang / Open Graph tags, a canonical that
 * points at another page, titles and descriptions used on more than one page, and axe results per
 * rule across pages. Everything here is pure except fetchRobots and fetchSitemaps. */

import zlib from 'node:zlib';
import { isStagingHost } from './links.js';

const MAX_ROBOTS_BYTES = 500 * 1024; // what Google reads of a robots.txt
const ROBOTS_TEXT_KEPT = 4000; // shown in the report
const IMPACT_RANK = { critical: 0, serious: 1, moderate: 2, minor: 3 };
const MAX_SITEMAPS = 50; // files read per site
const MAX_SITEMAP_URLS = 50_000;
const MAX_SITEMAP_BYTES = 50 * 1024 * 1024; // the sitemap protocol's own limit, unpacked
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

/* ---------------- sitemap.xml ---------------- */

const xmlText = (s) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]);

/** One sitemap file → { kind: 'index'|'urls'|'feed', locs }; null when it is not a sitemap. */
export function parseSitemap(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const root = s.match(/<(?:\w+:)?(urlset|sitemapindex|rss|feed)\b/i)?.[1].toLowerCase();
  if (root === 'urlset' || root === 'sitemapindex') {
    const locs = [...s.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => xmlText(m[1]));
    return { kind: root === 'urlset' ? 'urls' : 'index', locs };
  }
  if (root) return { kind: 'feed', locs: [] }; // RSS and Atom are allowed too, but only list what is new
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); // a plain list of addresses
  return lines.length && lines.every((l) => /^https?:\/\/\S+$/i.test(l)) ? { kind: 'urls', locs: lines } : null;
}

/** The same page on the live and the staging host, with or without a final slash. */
const pathKey = (url) => {
  try {
    const u = new URL(url);
    let path = u.pathname;
    try {
      path = decodeURI(path);
    } catch {
      /* keep it encoded */
    }
    return (path.replace(/\/+$/, '') || '/') + u.search;
  } catch {
    return null;
  }
};

/**
 * What the report says about the sitemap of one site.
 * @param {{ origin: string, listed?: boolean, files?: string[], failed?: object[], urls?: string[], partial?: boolean }} r
 *   files: the sitemaps read; failed: [{ url, status, error }]; partial: not every address is known
 */
export function sitemapReport({ origin, listed = false, files = [], failed = [], urls = [], partial = false }) {
  const site = hostOf(origin).replace(/^www\./, '');
  const others = urls.filter((u) => hostOf(u).replace(/^www\./, '') !== site);
  // The sitemap of a staging site normally names the live domain.
  const foreign = isStagingHost(hostOf(origin)) ? [] : others;
  const staging = foreign.filter((u) => isStagingHost(hostOf(u)));
  const rest = foreign.filter((u) => !isStagingHost(hostOf(u)));
  return {
    origin,
    url: files[0] || failed[0]?.url || `${origin}/sitemap.xml`,
    state: files.length ? 'found' : failed.length ? 'broken' : 'missing',
    listed,
    files: files.length,
    urls: urls.length,
    partial,
    failed: failed.slice(0, 10),
    failedCount: failed.length,
    staging: { n: staging.length, examples: staging.slice(0, 5) },
    otherHost: { n: rest.length, examples: rest.slice(0, 5) },
  };
}

/**
 * Read the sitemaps of a site: those robots.txt names, otherwise /sitemap.xml and /sitemap_index.xml.
 * @returns {Promise<{ report: object, has: (url: string) => boolean }>} `has`: is this page in it?
 */
export async function fetchSitemaps(request, origin, listed = [], { stopped = () => false } = {}) {
  const files = [];
  const failed = [];
  const urls = new Set();
  const seen = new Set();
  let partial = false;

  const read = async (url, named) => {
    let status = null;
    try {
      const res = await request.get(url, { timeout: 15_000, maxRedirects: 5, failOnStatusCode: false });
      status = res.status();
      let body = res.ok() ? await res.body() : null;
      if (body?.[0] === 0x1f && body[1] === 0x8b) body = zlib.gunzipSync(body, { maxOutputLength: MAX_SITEMAP_BYTES });
      const map = body && parseSitemap(body.toString('utf8'));
      if (map) return { url, map };
      // Nobody promised a sitemap at this address: a 404, or the site's own "not found" page, is no error.
      if (!named && (body || status === 404 || status === 410)) return null;
      return { url, status, error: body ? 'not_sitemap' : null };
    } catch (err) {
      return { url, status, error: String(err?.message || err).split('\n')[0].slice(0, 200) };
    }
  };

  const readAll = async (start, named) => {
    let queue = start.map((url) => ({ url, named }));
    while (queue.length && !stopped()) {
      const room = MAX_SITEMAPS - files.length - failed.length;
      const fresh = queue.filter(({ url }) => !seen.has(url) && seen.add(url));
      if (fresh.length > room) partial = true;
      queue = [];
      const batch = fresh.slice(0, Math.max(0, room));
      for (let i = 0; i < batch.length && !stopped(); i += 4) {
        for (const r of await Promise.all(batch.slice(i, i + 4).map((x) => read(x.url, x.named)))) {
          if (!r) continue;
          if (!r.map) {
            failed.push(r);
            partial = true;
            continue;
          }
          files.push(r.url);
          if (r.map.kind === 'feed') partial = true;
          else if (r.map.kind === 'index') queue.push(...r.map.locs.map((url) => ({ url, named: true })));
          else
            for (const u of r.map.locs) {
              if (urls.size < MAX_SITEMAP_URLS) urls.add(u);
              else partial = true;
            }
        }
      }
    }
  };

  const absolute = listed.flatMap((u) => {
    try {
      const url = new URL(u, origin);
      return /^https?:$/.test(url.protocol) ? [url.href] : [];
    } catch {
      return [];
    }
  });
  await readAll(absolute, true);
  if (!files.length) await readAll([`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`], false);
  const keys = new Set([...urls].map(pathKey));
  return { report: sitemapReport({ origin, listed: listed.length > 0, files, failed, urls: [...urls], partial: partial || stopped() }), has: (url) => keys.has(pathKey(url)) };
}

/** Crawled pages against the sitemap: hidden pages it lists, and pages for search engines it leaves out. */
export function sitemapPages(report, pages) {
  const own = pages.filter((p) => p.seo?.state === 'done' && typeof p.inSitemap === 'boolean' && hostOf(p.finalUrl || p.url) === hostOf(report.origin));
  return {
    hidden: own.filter((p) => p.inSitemap && isHidden(p.seo)).map((p) => p.u),
    // With part of the sitemap unread, "not in it" would be a guess.
    absent: report.partial || !report.urls ? [] : own.filter((p) => !p.inSitemap && !isHidden(p.seo) && !p.seo.facts.canonicalOther).map((p) => p.u),
    pages: own.length,
  };
}

/* ---------------- One page ---------------- */

/** "googlebot: noindex, max-snippet:-1" → ['noindex', 'max-snippet:-1']: the rules, without the crawler's name. */
const robotsWords = (value) =>
  String(value || '')
    .toLowerCase()
    .split(',')
    .map((w) => w.trim().replace(/^[\w-]+\s*:\s*(?=(noindex|nofollow|index|follow)$)/, ''));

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

  // "none" is short for "noindex, nofollow".
  const tag = robotsWords(facts.robots);
  if (tag.includes('none') && byId('robots')) Object.assign(byId('robots'), { level: 'warn', value: facts.robots });

  // noindex can also come from the server, in the X-Robots-Tag header.
  const header = headers['x-robots-tag'];
  if (header) {
    facts.robotsHeader = String(header).slice(0, 200);
    if (robotsWords(header).some((w) => w === 'none' || /\bnoindex\b/.test(w))) {
      const robots = byId('robots');
      const value = [robots?.value, `X-Robots-Tag: ${facts.robotsHeader}`].filter(Boolean).join(', ');
      if (robots) Object.assign(robots, { level: 'warn', value });
      else checks.push({ id: 'robots', level: 'warn', value });
    }
  }

  // nofollow: search engines do not go on to the pages this one links to.
  if (byId('robots')) {
    const says = (value) => robotsWords(value).some((w) => w === 'none' || /\bnofollow\b/.test(w));
    const from = [says(facts.robots) && facts.robots, says(header) && `X-Robots-Tag: ${facts.robotsHeader}`].filter(Boolean);
    checks.push(from.length ? { id: 'follow', level: 'warn', value: from.join(', ') } : { id: 'follow', level: 'pass' });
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
