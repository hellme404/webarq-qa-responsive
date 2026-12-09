/* Broken link check: every link and resource (images, scripts, styles, frames, video) on a page,
 * as the device rendered it (links added by scripts included), checked from the server.
 *
 * Problems: 404 / 5xx / unreachable, long redirect chains, same-page #anchors with no target, and
 * links to a staging or local address (dev., staging., localhost, 192.168.…) left on a page that is
 * not itself on that host: these slip through at go-live. Requests are rate-limited per host so a
 * client's site is not flooded, and every URL is checked once per run (a batch shares the results
 * between its pages). */

import { createProbe } from './probe.js';

export const MAX_LINKS_PER_PAGE = 500;
const CONCURRENCY = Math.max(1, Number(process.env.LINK_CONCURRENCY || 6));
const PER_HOST = Math.max(1, Number(process.env.LINK_PER_HOST || 2));
const STAGING_EXTRA = String(process.env.STAGING_HOSTS || '')
  .split(',')
  .map((s) => s.trim().toLowerCase().replace(/^\*?\./, ''))
  .filter(Boolean);
const ACCEPT_ANY = '*/*';

const STAGING_WORD = /^(dev|devel|develop|development|staging|stage|stg|uat|qa|test|testing|tst|preprod|preproduction|sandbox|demo|preview|local)\d*$/i;

/**
 * Does this host look like a staging, test or local address? Sub-domain words (dev2.example.com,
 * staging-api.example.com), local names and private IPs, plus STAGING_HOSTS (comma-separated
 * domains, e.g. the agency's own staging domain).
 */
export function isStagingHost(hostname, extra = STAGING_EXTRA) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0.0.0.0') return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return true; // a bare IP address is never a site's public address
  if (/\.(local|test|internal|lan|localdomain|example|invalid)$/.test(host)) return true;
  if (extra.some((s) => host === s || host.endsWith(`.${s}`))) return true;
  const labels = host.split('.');
  return labels.length > 2 && labels.slice(0, -2).some((l) => l.split('-').some((w) => STAGING_WORD.test(w)));
}

/**
 * Links a check must not request: log out (ends the tester's login, shared with every device),
 * delete / remove, unsubscribe, add to cart. A GET to them can change something on the site. Pure.
 */
export function isUnsafeLink(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return /(^|[/_.?&=-])(log-?out|log-?off|sign-?out|keluar|delete|remove|hapus|unsubscribe|add-to-cart|add_to_cart|cart\/add)([/_.?&=-]|$)/i.test(u.pathname + u.search);
}

/** Runs in the page: unique http(s) URLs of links and resources, and #anchors with no target. */
export function collectLinksInPage({ max }) {
  const out = new Map();
  let seen = 0;
  const label = (el) =>
    (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector?.('img[alt]')?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const add = (raw, kind, tag, text = '') => {
    raw = String(raw || '').trim();
    if (!raw || /^(#|javascript:|mailto:|tel:|sms:|data:|blob:|about:)/i.test(raw)) return;
    let u;
    try {
      u = new URL(raw, document.baseURI);
    } catch {
      return;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
    u.hash = '';
    seen++;
    const hit = out.get(u.href);
    if (hit) {
      hit.count++;
      if (kind === 'link' && hit.kind !== 'link') Object.assign(hit, { kind, tag, text: text || hit.text });
      return;
    }
    if (out.size < max) out.set(u.href, { url: u.href, kind, tag, text, count: 1 });
  };

  for (const a of document.querySelectorAll('a[href], area[href]')) add(a.getAttribute('href'), 'link', a.tagName.toLowerCase(), label(a));
  for (const img of document.querySelectorAll('img')) {
    add(img.getAttribute('src'), 'resource', 'img', img.alt || '');
    if (img.currentSrc && img.currentSrc !== img.src) add(img.currentSrc, 'resource', 'img', img.alt || '');
  }
  for (const s of document.querySelectorAll('script[src]')) add(s.getAttribute('src'), 'resource', 'script');
  for (const l of document.querySelectorAll('link[href]')) {
    const rel = (l.getAttribute('rel') || '').toLowerCase();
    if (/stylesheet|icon|manifest|preload|apple-touch/.test(rel)) add(l.getAttribute('href'), 'resource', `link:${rel.split(/\s+/)[0]}`);
  }
  for (const f of document.querySelectorAll('iframe[src], embed[src], video[src], audio[src], source[src], track[src]')) add(f.getAttribute('src'), 'resource', f.tagName.toLowerCase());
  for (const v of document.querySelectorAll('video[poster]')) add(v.getAttribute('poster'), 'resource', 'video');
  for (const o of document.querySelectorAll('object[data]')) add(o.getAttribute('data'), 'resource', 'object');

  // #anchors on this page that point at nothing (a menu item that does not scroll anywhere).
  const here = location.href.split('#')[0];
  const anchors = new Map();
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href').trim();
    let target;
    try {
      const u = new URL(href, document.baseURI);
      if (!u.hash || u.href.split('#')[0] !== here) continue;
      target = decodeURIComponent(u.hash.slice(1));
    } catch {
      continue;
    }
    // "#", "#top" scroll to the top by definition; "#/route" and "#!" are client-side routes.
    if (!target || target.toLowerCase() === 'top' || /^[/!]/.test(target)) continue;
    if (document.getElementById(target) || document.getElementsByName(target).length) continue;
    if (!anchors.has(href)) anchors.set(href, { href, text: label(a), count: 0 });
    anchors.get(href).count++;
  }
  return { url: location.href, host: location.hostname, links: [...out.values()], seen, truncated: seen > 0 && out.size >= max, anchors: [...anchors.values()].slice(0, 50) };
}

/**
 * Checks URLs with at most CONCURRENCY requests at once and PER_HOST per host. `check(url)` returns
 * the same promise for a URL already asked for.
 */
export function createLinkChecker({ userAgent, cookies, authList, locale, signal, concurrency = CONCURRENCY, perHost = PER_HOST }) {
  const probe = createProbe({ userAgent, cookies, authList, locale });
  const cache = new Map();
  const queue = [];
  const busy = new Map();
  let active = 0;

  const pump = () => {
    while (active < concurrency && !signal?.aborted) {
      const i = queue.findIndex((j) => (busy.get(j.host) || 0) < perHost);
      if (i < 0) return;
      const job = queue.splice(i, 1)[0];
      active++;
      busy.set(job.host, (busy.get(job.host) || 0) + 1);
      job
        .run()
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          busy.set(job.host, busy.get(job.host) - 1);
          pump();
        });
    }
  };
  signal?.addEventListener('abort', () => {
    for (const job of queue.splice(0)) job.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
  });

  const run = async (url, kind) => {
    const started = Date.now();
    const chain = await probe.follow(url, { accept: kind === 'link' ? undefined : ACCEPT_ANY, signal });
    const final = chain[chain.length - 1];
    const hops = chain.filter((h) => h.status >= 300 && h.status < 400);
    return {
      status: final.status ?? null,
      finalUrl: final.url,
      redirects: hops.length,
      ...(hops.length && { chain: chain.map((h) => h.status ?? h.error) }),
      ...(final.error && { error: final.error }),
      ms: Date.now() - started,
    };
  };

  return {
    check(url, kind = 'link') {
      if (!cache.has(url)) {
        if (signal?.aborted) return Promise.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
        let host = '';
        try {
          host = new URL(url).host;
        } catch {
          /* checked by the caller */
        }
        const p = new Promise((resolve, reject) => queue.push({ host, run: () => run(url, kind), resolve, reject }));
        p.catch(() => {});
        cache.set(url, p);
        pump();
      }
      return cache.get(url);
    },
    get size() {
      return cache.size;
    },
  };
}

const RANK = { ok: 0, info: 1, warn: 2, fail: 3 };

/** Level and reasons for one checked link. Pure. */
export function classifyLink(link, r, pageHost) {
  let level = 'ok';
  const reasons = [];
  const raise = (l, reason) => {
    reasons.push(reason);
    if (RANK[l] > RANK[level]) level = l;
  };
  if (r.skipped) return { level: 'info', reasons: ['not_followed'] };
  const s = r.status;
  if (r.error) raise(r.error === 'timeout' ? 'warn' : 'fail', r.error);
  else if (s === 404 || s === 410) raise('fail', 'not_found');
  else if (s >= 500 && s < 600) raise('fail', 'server_error');
  else if (s === 401 || s === 403 || s === 999) raise('warn', 'forbidden'); // a login, or a site that turns away bots (LinkedIn: 999)
  else if (s === 429) raise('warn', 'rate_limited');
  else if (s >= 400) raise('fail', 'client_error');
  if (r.redirects >= 2) raise('warn', 'redirect_chain');
  else if (r.redirects === 1) raise('info', 'redirect');
  const hosts = [link.url, r.finalUrl].map((u) => {
    try {
      return new URL(u).hostname;
    } catch {
      return '';
    }
  });
  if (hosts.some((h) => h && h !== pageHost && isStagingHost(h))) raise('fail', 'staging');
  return { level, reasons };
}

/** Check every link `collectLinksInPage` found. Rejects with an AbortError when cancelled. */
export async function checkCollectedLinks({ collected, checker, onProgress }) {
  let done = 0;
  const total = collected.links.length;
  const links = await Promise.all(
    collected.links.map(async (l) => {
      const r = l.kind === 'link' && isUnsafeLink(l.url) ? { status: null, finalUrl: l.url, redirects: 0, skipped: true } : await checker.check(l.url, l.kind);
      onProgress?.(++done, total);
      return { ...l, ...r, ...classifyLink(l, r, collected.host) };
    }),
  );
  links.sort((a, b) => RANK[b.level] - RANK[a.level] || (a.kind === b.kind ? 0 : a.kind === 'link' ? -1 : 1) || a.url.localeCompare(b.url));
  return summarizeLinks(collected, links);
}

export function summarizeLinks(collected, links) {
  const counts = { fail: 0, warn: 0, info: 0, ok: 0 };
  for (const l of links) counts[l.level]++;
  return {
    url: collected.url,
    total: links.length,
    counts,
    staging: links.filter((l) => l.reasons.includes('staging')).length,
    anchors: collected.anchors,
    truncated: collected.truncated,
    links,
    at: Date.now(),
  };
}
