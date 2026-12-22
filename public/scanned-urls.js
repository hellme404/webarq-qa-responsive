/* Which addresses were checked before, and which of them fit what is typed. Pure, so it can be tested without a page. */

const parse = (url) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

/**
 * One line per address, the last one checked first.
 * @param {Record<string, object[]>} lists  history lines ({ start, createdAt }) per kind of check
 * @param {{sites?: boolean}} [o]  sites: whole sites instead of pages (for a sitemap field)
 * @returns {{url: string, at: number, kinds: string[]}[]}
 */
export function scannedUrls(lists, { sites = false } = {}) {
  const found = new Map();
  for (const [kind, entries] of Object.entries(lists)) {
    for (const e of entries) {
      const u = parse(e.start);
      if (!u || !/^https?:$/.test(u.protocol)) continue;
      u.hash = '';
      const url = sites ? u.origin : u.href;
      const line = found.get(url) || { url, at: 0, kinds: [] };
      line.at = Math.max(line.at, e.createdAt);
      if (!line.kinds.includes(kind)) line.kinds.push(kind);
      found.set(url, line);
    }
  }
  return [...found.values()].sort((a, b) => b.at - a.at);
}

const wordsOf = (query) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);

/** The addresses that contain every typed word. A site whose name starts with it comes first, then the last one checked. */
export function findUrls(list, query) {
  const words = wordsOf(query);
  if (!words.length) return list;
  const first = words[0].replace(/^https?:\/\//, '').replace(/^www\./, '');
  const starts = (x) => new URL(x.url).host.replace(/^www\./, '').startsWith(first.split('/')[0]);
  const fits = list.filter((x) => words.every((w) => x.url.toLowerCase().includes(w)));
  return [...fits.filter(starts), ...fits.filter((x) => !starts(x))];
}

/** The address in pieces, with the typed words marked: [text, isMatch][] */
export function markParts(url, query) {
  const on = new Array(url.length).fill(false);
  const low = url.toLowerCase();
  for (const w of wordsOf(query)) {
    const i = low.indexOf(w);
    if (i >= 0) on.fill(true, i, i + w.length);
  }
  const parts = [];
  for (let i = 0; i < url.length; i++) {
    if (parts.length && parts.at(-1)[1] === on[i]) parts.at(-1)[0] += url[i];
    else parts.push([url[i], on[i]]);
  }
  return parts;
}
