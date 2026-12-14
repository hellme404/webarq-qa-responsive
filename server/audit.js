/* Accessibility (axe-core) and SEO / responsive checks for the page a device has open, and for every
 * page of a Site Audit crawl (auditForSite, used by server/sitecheck.js).
 * Runs inside the page with page.evaluate, so it sees exactly what this device sees (its viewport,
 * user agent, language and colour scheme). Lighthouse is not used: it needs Chromium's DevTools
 * protocol and its own page load, so it could not run on the WebKit and Firefox devices. */

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const AXE_SOURCE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
export const AXE_VERSION = JSON.parse(readFileSync(require.resolve('axe-core/package.json'), 'utf8')).version;

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const MAX_NODES = 15;
const SITE_MAX_NODES = 3; // per rule and page in a Site Audit: hundreds of pages are kept
const SITE_TIMEOUT_MS = 30_000;

/** Runs in the page: axe-core, reduced to what the report shows. */
async function runAxe({ tags, maxNodes, summaryMax = 400 }) {
  const trim = (s, n) => (s && s.length > n ? `${s.slice(0, n)}…` : s || '');
  const res = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'], iframes: false });
  return {
    violations: res.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      description: v.description,
      helpUrl: v.helpUrl,
      tags: v.tags.filter((t) => /^wcag\d|best-practice/.test(t)),
      count: v.nodes.length,
      nodes: v.nodes.slice(0, maxNodes).map((n) => ({
        target: n.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' » '),
        html: trim(n.html, 220),
        summary: trim(n.failureSummary, summaryMax),
      })),
    })),
    incomplete: res.incomplete.length,
    passes: res.passes?.length || 0,
  };
}

/**
 * Runs in the page: SEO and responsive checks. Each check: { id, level: pass|warn|fail|info, value?, examples? }.
 * `facts` are the raw values a Site Audit compares across pages (duplicate titles, canonical, hreflang).
 * Without `responsive` the sideways-scroll and small-text checks are left out (one device's matter).
 */
function runSeo({ responsive = true } = {}) {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const meta = (name) => $(`meta[name="${name}" i]`)?.getAttribute('content')?.trim() ?? null;
  const prop = (p) => $(`meta[property="${p}" i]`)?.getAttribute('content')?.trim() ?? null;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = [...el.classList].slice(0, 2).map((c) => `.${c}`).join('');
    return `${el.tagName.toLowerCase()}${id}${cls}`;
  };
  const checks = [];
  const add = (id, level, value, examples) => checks.push({ id, level, ...(value !== undefined && { value }), ...(examples?.length && { examples: examples.slice(0, 8) }) });

  // Responsive: content wider than the screen means sideways scrolling on this device.
  const root = document.scrollingElement || document.documentElement;
  const overflow = root.scrollWidth - innerWidth;
  if (!responsive) {
    /* checked per device in Responsive Live */
  } else if (overflow > 1) {
    const wide = $$('body *')
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > innerWidth + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed';
      })
      .filter((el, _, all) => !all.some((p) => p !== el && p.contains(el) && p.getBoundingClientRect().right >= el.getBoundingClientRect().right))
      .slice(0, 8)
      .map((el) => `${describe(el)} → ${Math.round(el.getBoundingClientRect().right)}px`);
    add('overflow', 'fail', { width: root.scrollWidth, viewport: innerWidth }, wide);
  } else add('overflow', 'pass', { width: root.scrollWidth, viewport: innerWidth });

  const vp = meta('viewport');
  if (!vp) add('viewport', 'fail');
  else if (!/width\s*=\s*device-width/i.test(vp)) add('viewport', 'warn', vp);
  else if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*(0?\.\d+|1(\.0+)?)\b/i.test(vp)) add('viewportZoom', 'warn', vp);
  else add('viewport', 'pass', vp);

  // Small text: under 12 px is hard to read on a phone.
  const small = [];
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = responsive ? walker.nextNode() : null, i = 0; n && i < 4000; n = walker.nextNode(), i++) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !n.textContent.trim()) continue;
    seen.add(el);
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size < 12 && visible(el)) small.push(`${describe(el)} (${size}px): “${n.textContent.trim().slice(0, 40)}”`);
  }
  if (responsive) add('smallText', small.length ? 'warn' : 'pass', small.length, small);

  // Title and description
  const title = document.title.trim();
  add('title', !title ? 'fail' : title.length < 10 || title.length > 60 ? 'warn' : 'pass', title || null);
  const desc = meta('description');
  add('description', !desc ? 'fail' : desc.length < 50 || desc.length > 160 ? 'warn' : 'pass', desc);

  const h1 = $$('h1').filter(visible);
  add('h1', h1.length === 1 ? 'pass' : h1.length === 0 ? 'fail' : 'warn', h1.length, h1.map((h) => h.textContent.trim().slice(0, 80)));

  const lang = document.documentElement.getAttribute('lang');
  add('lang', lang ? 'pass' : 'fail', lang);

  const canonical = $('link[rel="canonical" i]')?.href || null;
  add('canonical', canonical ? (new URL(canonical).host === location.host ? 'pass' : 'warn') : 'warn', canonical);

  const robots = [meta('robots'), meta('googlebot')].filter(Boolean).join(', ');
  add('robots', /noindex/i.test(robots) ? 'warn' : 'pass', robots || null);

  const og = { title: prop('og:title'), description: prop('og:description'), image: prop('og:image'), url: prop('og:url') };
  const ogMissing = Object.entries(og).filter(([, v]) => !v).map(([k]) => `og:${k}`);
  add('og', ogMissing.length === 0 ? 'pass' : ogMissing.length === 4 ? 'fail' : 'warn', og.image || null, ogMissing);
  add('twitter', meta('twitter:card') ? 'pass' : 'info', meta('twitter:card'));

  const alternates = $$('link[rel="alternate" i][hreflang]').map((l) => ({ lang: l.hreflang, href: l.href }));
  const hreflang = alternates.map((a) => `${a.lang} → ${a.href}`);
  add('hreflang', hreflang.length ? 'pass' : 'info', hreflang.length, hreflang);

  const imgs = $$('img').filter((i) => !i.hasAttribute('alt') && visible(i));
  add('imgAlt', imgs.length ? 'fail' : 'pass', imgs.length, imgs.map((i) => (i.currentSrc || i.src).split('/').pop().slice(0, 80)));

  const emptyLinks = $$('a[href]').filter((a) => visible(a) && !(a.textContent.trim() || a.getAttribute('aria-label') || a.getAttribute('title') || a.querySelector('img[alt]:not([alt=""]), svg title, [aria-label]')));
  add('linkText', emptyLinks.length ? 'fail' : 'pass', emptyLinks.length, emptyLinks.map((a) => `${describe(a)} → ${a.getAttribute('href').slice(0, 80)}`));

  const ld = $$('script[type="application/ld+json"]');
  const ldTypes = [];
  let ldErrors = 0;
  for (const s of ld) {
    try {
      const data = JSON.parse(s.textContent);
      for (const d of [].concat(data['@graph'] || data)) if (d?.['@type']) ldTypes.push([].concat(d['@type']).join('/'));
    } catch {
      ldErrors++;
    }
  }
  add('structuredData', ldErrors ? 'fail' : ld.length ? 'pass' : 'info', ldTypes.length ? ldTypes.join(', ') : ld.length, ldErrors ? [`${ldErrors} JSON-LD block(s) do not parse`] : []);

  add('favicon', $('link[rel~="icon" i]') ? 'pass' : 'warn');

  if (location.protocol === 'https:') {
    const insecure = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((u) => u.startsWith('http:'));
    add('mixedContent', insecure.length ? 'fail' : 'pass', insecure.length, insecure);
  }
  const facts = {
    title,
    description: desc,
    h1: h1.slice(0, 5).map((h) => h.textContent.replace(/\s+/g, ' ').trim().slice(0, 200)),
    canonical,
    robots: robots || null,
    lang,
    hreflang: alternates.slice(0, 50),
    ogUrl: og.url,
    ogImage: og.image,
  };
  return { checks, facts, url: location.href, title, viewport: { width: innerWidth, height: innerHeight } };
}

/** Both audits for a page. axe is injected once per document (evaluate is not blocked by the page's CSP). */
export async function auditPage(page) {
  const started = Date.now();
  const hasAxe = await page.evaluate(() => typeof window.axe?.run === 'function').catch(() => false);
  if (!hasAxe) await page.evaluate(AXE_SOURCE);
  const [axe, seo] = await Promise.all([page.evaluate(runAxe, { tags: AXE_TAGS, maxNodes: MAX_NODES }), page.evaluate(runSeo)]);
  return { ...seo, axe, axeVersion: AXE_VERSION, ms: Date.now() - started, at: Date.now() };
}

/**
 * The SEO checks (without the responsive ones) and / or axe for one page of a Site Audit, with fewer
 * elements per rule than the audit panel keeps. Gives up after 30 s (a page that never settles).
 */
export async function auditForSite(page, { seo = true, a11y = true } = {}) {
  let timer;
  const timeout = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('The page audit took longer than 30 s')), SITE_TIMEOUT_MS)));
  const work = (async () => {
    if (a11y && !(await page.evaluate(() => typeof window.axe?.run === 'function').catch(() => false))) await page.evaluate(AXE_SOURCE);
    const [axe, s] = await Promise.all([
      a11y ? page.evaluate(runAxe, { tags: AXE_TAGS, maxNodes: SITE_MAX_NODES, summaryMax: 240 }) : null,
      seo ? page.evaluate(runSeo, { responsive: false }) : null,
    ]);
    return { axe, seo: s && { checks: s.checks, facts: s.facts } };
  })();
  work.catch(() => {}); // still running when the timeout wins
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs in the page: scroll an element into view and outline it for a few seconds. */
export function highlightElement(selector) {
  let el = null;
  try {
    // axe targets are "a » b" when inside shadow roots: follow them.
    const parts = selector.split(' » ');
    let root = document;
    for (const p of parts) {
      el = root.querySelector(p);
      root = el?.shadowRoot || el;
      if (!el) break;
    }
  } catch {
    el = null;
  }
  if (!el) return false;
  el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const prev = { outline: el.style.outline, offset: el.style.outlineOffset, shadow: el.style.boxShadow };
  el.style.outline = '3px solid #e11d48';
  el.style.outlineOffset = '2px';
  el.style.boxShadow = '0 0 0 9999px rgba(225, 29, 72, 0.12)';
  setTimeout(() => {
    el.style.outline = prev.outline;
    el.style.outlineOffset = prev.offset;
    el.style.boxShadow = prev.shadow;
  }, 4000);
  return true;
}
