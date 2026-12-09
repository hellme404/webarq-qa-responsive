/* Shared views of the server-side page checks (server/security.js, server/links.js): the audit
 * modal shows them for one device's page, the Security & Link module (sitecheck.js) for every page
 * of a check. */

import { t, addStrings } from './i18n.js';
import { el } from './dom.js';

addStrings({
  en: {
    'sec.title': 'Security headers',
    'sec.sub': 'Read from one ordinary request for this page (and its http:// address) with this device\'s user agent and your logins; nothing is attacked. Headers usually apply to the whole site.',
    'sec.loading': 'Requesting the page…',
    'sec.failed': 'Could not request the page: {error}',
    'sec.head': 'HTTP {status} · {url}',
    'sec.redirects': ({ n }) => `${n} redirect${n === 1 ? '' : 's'}`,

    'chk.sec.https': 'Served over HTTPS',
    'chk.sec.httpRedirect': 'http:// redirects to https:// (301 or 308)',
    'chk.sec.tls': 'TLS certificate valid',
    'chk.sec.hsts': 'HSTS (Strict-Transport-Security, at least 180 days)',
    'chk.sec.csp': 'Content-Security-Policy',
    'chk.sec.frame': 'Clickjacking protection (X-Frame-Options or frame-ancestors)',
    'chk.sec.nosniff': 'X-Content-Type-Options: nosniff',
    'chk.sec.referrer': 'Referrer-Policy',
    'chk.sec.permissions': 'Permissions-Policy',
    'chk.sec.cookies': 'Cookie flags (Secure, HttpOnly, SameSite)',
    'chk.sec.leak': 'No server versions in the headers',
    'chk.sec.cors': 'CORS (Access-Control-Allow-Origin)',
    'sec.note.report_only': 'Report-Only: nothing is blocked yet',
    'sec.note.no_script_src': 'No script-src or default-src: scripts are not restricted',
    'sec.note.unsafe_inline': "'unsafe-inline' in script-src allows inline scripts (XSS)",
    'sec.note.unsafe_eval': "'unsafe-eval' allows eval()",
    'sec.note.wildcard': 'Scripts allowed from any host',
    'sec.tls': '{protocol} · {issuer} · valid until {date} ({days} days left)',
    'sec.tlsExpired': 'expired on {date}',
    'tls.CERT_HAS_EXPIRED': 'the certificate has expired',
    'tls.ERR_TLS_CERT_ALTNAME_INVALID': 'the certificate is for another domain',
    'tls.DEPTH_ZERO_SELF_SIGNED_CERT': 'self-signed certificate',
    'tls.SELF_SIGNED_CERT_IN_CHAIN': 'self-signed certificate in the chain',
    'tls.UNABLE_TO_VERIFY_LEAF_SIGNATURE': 'incomplete chain (intermediate certificate missing on the server)',
    'tls.UNABLE_TO_GET_ISSUER_CERT_LOCALLY': 'incomplete chain or unknown issuer',
    'tls.CERT_NOT_YET_VALID': 'the certificate is not valid yet',
    'net.dns': 'domain not found',
    'net.refused': 'connection refused',
    'net.reset': 'connection reset',
    'net.timeout': 'no answer in 15 s',
    'net.unreachable': 'host unreachable',
    'net.bad_response': 'invalid HTTP response',
    'net.tls': 'TLS error',
    'net.too_many_redirects': 'too many redirects',
    'net.network': 'network error',
    'net.no_page': 'no page open',
    'links.title': 'Links',
    'links.sub': 'Every link and resource on this page as this device shows it (also those added by scripts), checked from the server, at most 2 requests at a time per site. Links to a staging or local address on another host are flagged.',
    'links.run': 'Check links',
    'links.rerun': 'Check again',
    'links.collecting': 'Collecting the links…',
    'links.running': 'Checking {done} / {total}…',
    'links.failed': 'The link check failed: {error}',
    'links.summary': '{total} URLs checked · {fail} broken · {warn} to check · {info} redirected',
    'links.staging': ({ n }) => `${n} link${n === 1 ? '' : 's'} to a staging or local address`,
    'links.allGood': 'No broken links.',
    'links.showAll': 'Show the {n} working links too',
    'links.hideOk': 'Show problems only',
    'links.anchors': '#anchors on this page with no target',
    'links.truncated': 'Only the first {max} URLs of this page were checked.',
    'links.foundOn': ({ n }) => `on ${n} page${n === 1 ? '' : 's'}`,
    'links.redirectTo': '→ {url}',
    'reason.not_found': 'not found',
    'reason.server_error': 'server error',
    'reason.forbidden': 'refused (needs a login, or the site blocks bots)',
    'reason.rate_limited': 'too many requests',
    'reason.client_error': 'request refused',
    'reason.redirect_chain': 'redirect chain',
    'reason.redirect': 'redirect',
    'reason.staging': 'staging or local address',
    'reason.missing_anchor': 'no element with this id',
    'reason.not_followed': 'not requested (log out, delete or cart link)',
  },
  id: {
    'sec.title': 'Security header',
    'sec.sub': 'Dibaca dari satu request biasa ke halaman ini (dan alamat http://-nya) dengan user agent perangkat ini dan login Anda; tidak ada yang diserang. Header biasanya berlaku untuk seluruh situs.',
    'sec.loading': 'Meminta halaman…',
    'sec.failed': 'Halaman tidak bisa diminta: {error}',
    'sec.head': 'HTTP {status} · {url}',
    'sec.redirects': ({ n }) => `${n} redirect`,

    'chk.sec.https': 'Dimuat lewat HTTPS',
    'chk.sec.httpRedirect': 'http:// dialihkan ke https:// (301 atau 308)',
    'chk.sec.tls': 'Sertifikat TLS valid',
    'chk.sec.hsts': 'HSTS (Strict-Transport-Security, minimal 180 hari)',
    'chk.sec.csp': 'Content-Security-Policy',
    'chk.sec.frame': 'Proteksi clickjacking (X-Frame-Options atau frame-ancestors)',
    'chk.sec.nosniff': 'X-Content-Type-Options: nosniff',
    'chk.sec.referrer': 'Referrer-Policy',
    'chk.sec.permissions': 'Permissions-Policy',
    'chk.sec.cookies': 'Flag cookie (Secure, HttpOnly, SameSite)',
    'chk.sec.leak': 'Versi server tidak terlihat di header',
    'chk.sec.cors': 'CORS (Access-Control-Allow-Origin)',
    'sec.note.report_only': 'Report-Only: belum ada yang diblokir',
    'sec.note.no_script_src': 'Tanpa script-src atau default-src: script tidak dibatasi',
    'sec.note.unsafe_inline': "'unsafe-inline' di script-src mengizinkan script inline (XSS)",
    'sec.note.unsafe_eval': "'unsafe-eval' mengizinkan eval()",
    'sec.note.wildcard': 'Script boleh dari host mana saja',
    'sec.tls': '{protocol} · {issuer} · berlaku sampai {date} (sisa {days} hari)',
    'sec.tlsExpired': 'kedaluwarsa sejak {date}',
    'tls.CERT_HAS_EXPIRED': 'sertifikat sudah kedaluwarsa',
    'tls.ERR_TLS_CERT_ALTNAME_INVALID': 'sertifikat untuk domain lain',
    'tls.DEPTH_ZERO_SELF_SIGNED_CERT': 'sertifikat self-signed',
    'tls.SELF_SIGNED_CERT_IN_CHAIN': 'ada sertifikat self-signed di rantai',
    'tls.UNABLE_TO_VERIFY_LEAF_SIGNATURE': 'rantai tidak lengkap (sertifikat intermediate tidak dipasang di server)',
    'tls.UNABLE_TO_GET_ISSUER_CERT_LOCALLY': 'rantai tidak lengkap atau penerbit tidak dikenal',
    'tls.CERT_NOT_YET_VALID': 'sertifikat belum berlaku',
    'net.dns': 'domain tidak ditemukan',
    'net.refused': 'koneksi ditolak',
    'net.reset': 'koneksi terputus',
    'net.timeout': 'tidak ada jawaban dalam 15 dtk',
    'net.unreachable': 'host tidak terjangkau',
    'net.bad_response': 'respons HTTP tidak valid',
    'net.tls': 'error TLS',
    'net.too_many_redirects': 'terlalu banyak redirect',
    'net.network': 'error jaringan',
    'net.no_page': 'belum ada halaman',
    'links.title': 'Link',
    'links.sub': 'Semua link dan resource di halaman ini seperti yang tampil di perangkat ini (termasuk yang ditambahkan script), dicek dari server, maksimal 2 request sekaligus per situs. Link ke alamat staging atau lokal di host lain ditandai.',
    'links.run': 'Cek link',
    'links.rerun': 'Cek ulang',
    'links.collecting': 'Mengumpulkan link…',
    'links.running': 'Mengecek {done} / {total}…',
    'links.failed': 'Cek link gagal: {error}',
    'links.summary': '{total} URL dicek · {fail} rusak · {warn} perlu dicek · {info} redirect',
    'links.staging': ({ n }) => `${n} link ke alamat staging atau lokal`,
    'links.allGood': 'Tidak ada link rusak.',
    'links.showAll': 'Tampilkan juga {n} link yang normal',
    'links.hideOk': 'Hanya tampilkan yang bermasalah',
    'links.anchors': '#anchor di halaman ini yang tidak punya target',
    'links.truncated': 'Hanya {max} URL pertama di halaman ini yang dicek.',
    'links.foundOn': ({ n }) => `di ${n} halaman`,
    'links.redirectTo': '→ {url}',
    'reason.not_found': 'tidak ditemukan',
    'reason.server_error': 'error server',
    'reason.forbidden': 'ditolak (perlu login, atau situs memblokir bot)',
    'reason.rate_limited': 'terlalu banyak request',
    'reason.client_error': 'request ditolak',
    'reason.redirect_chain': 'redirect berantai',
    'reason.redirect': 'redirect',
    'reason.staging': 'alamat staging atau lokal',
    'reason.missing_anchor': 'tidak ada elemen dengan id ini',
    'reason.not_followed': 'tidak direquest (link logout, hapus, atau keranjang)',
  },
});

const LEVEL_ORDER = { fail: 0, warn: 1, info: 2, pass: 3, ok: 3 };
const date = (iso) => new Date(iso).toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const netError = (code) => {
  const s = t(`net.${code}`);
  return s === `net.${code}` ? code : s;
};

export function tlsText(v) {
  const err = v.error ? t(`tls.${v.error}`) : '';
  const parts = [];
  if (v.error) parts.push(err === `tls.${v.error}` ? v.error : err);
  if (v.daysLeft !== null && v.daysLeft < 0) parts.push(t('sec.tlsExpired', { date: date(v.validTo) }));
  else if (v.validTo) parts.push(t('sec.tls', { protocol: v.protocol || 'TLS', issuer: v.issuer || '?', date: date(v.validTo), days: v.daysLeft }));
  return parts.join(' · ');
}

export function secValue(c) {
  if (c.id === 'tls' && c.value) return tlsText(c.value);
  if (c.id === 'httpRedirect' && c.level === 'info') return netError(c.value);
  if (c.id === 'cookies' || c.id === 'https') return '';
  if (c.value === undefined || c.value === null || c.value === '') return c.level === 'pass' || c.level === 'info' || c.id === 'leak' ? '' : t('chk.missing');
  return String(c.value);
}

const secExample = (c, x) => (c.id === 'csp' ? t(`sec.note.${x}`) : x);

export function securityCounts(checks) {
  return { f: checks.filter((c) => c.level === 'fail').length, w: checks.filter((c) => c.level === 'warn').length };
}

/** The checks as rows (same look as the SEO checks of the audit). */
export function securityChecks(checks) {
  return el(
    'div',
    { className: 'audit-checks' },
    [...checks]
      .sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level])
      .map((c) => {
        const value = secValue(c);
        return el('div', { className: `audit-check ${c.level}` }, [
          el('span', { className: `lvl ${c.level}`, textContent: t(`level.${c.level}`) }),
          el('div', {}, [
            el('div', { className: 'audit-check-label', textContent: t(`chk.sec.${c.id}`) }),
            value ? el('div', { className: 'audit-check-value', textContent: value }) : null,
            c.examples?.length ? el('ul', {}, c.examples.map((x) => el('li', { textContent: secExample(c, x) }))) : null,
          ]),
        ]);
      }),
  );
}

/** "HTTP 200 · 1 redirect · https://…" above the checks. */
export function securityHead(r) {
  const bits = [t('sec.head', { status: r.status ?? '?', url: r.finalUrl })];
  if (r.redirects) bits.push(t('sec.redirects', { n: r.redirects }));
  return el('small', { className: 'sec-head', textContent: bits.join(' · ') });
}

export const reasonText = (reasons) =>
  reasons
    .map((r) => {
      const s = t(`reason.${r}`);
      return s === `reason.${r}` ? netError(r) : s;
    })
    .join(' · ');

const statusText = (l) => (l.error ? netError(l.error) : l.chain ? l.chain.join(' → ') : l.status ? `HTTP ${l.status}` : '');

/**
 * One checked link: level, what is wrong, the URL, where it was found.
 * @param {object} l  a link from server/links.js
 * @param {{ pages?: (us: number[]) => Node | null }} [opts]
 */
export function linkRow(l, opts = {}) {
  const level = l.level === 'ok' ? 'pass' : l.level;
  const meta = [l.kind === 'link' ? l.text || l.tag : l.tag, statusText(l), l.count > 1 ? `×${l.count}` : ''].filter(Boolean).join(' · ');
  return el('li', { className: `link-row ${level}` }, [
    el('span', { className: `lvl ${level}`, textContent: t(`level.${level}`) }),
    el('div', { className: 'link-main' }, [
      el('div', { className: 'link-what' }, [l.reasons?.length ? el('strong', { textContent: reasonText(l.reasons) }) : null, meta ? el('small', { textContent: meta }) : null]),
      el('a', { className: 'link-url', href: l.url, target: '_blank', rel: 'noopener noreferrer', textContent: l.url }),
      l.finalUrl && l.finalUrl !== l.url && !l.error ? el('small', { className: 'link-final', textContent: t('links.redirectTo', { url: l.finalUrl }) }) : null,
      opts.pages ? opts.pages(l) : null,
    ]),
  ]);
}

/** The #anchors with no target. */
export function anchorRows(anchors) {
  return anchors.map((a) =>
    el('li', { className: 'link-row warn' }, [
      el('span', { className: 'lvl warn', textContent: t('level.warn') }),
      el('div', { className: 'link-main' }, [
        el('div', { className: 'link-what' }, [el('strong', { textContent: a.href }), el('small', { textContent: [t('reason.missing_anchor'), a.text, a.count > 1 ? `×${a.count}` : ''].filter(Boolean).join(' · ') })]),
      ]),
    ]),
  );
}

export const linkSummaryText = (r) => t('links.summary', { total: r.total, fail: r.counts.fail, warn: r.counts.warn, info: r.counts.info });

/* ---------- Markdown (copied into a ticket) ---------- */

export function securityMarkdown(r) {
  const lines = [`### ${t('sec.title')}`, ''];
  if (r.error) return [...lines, t('sec.failed', { error: netError(r.error) })];
  lines.push(`- ${t('sec.head', { status: r.status ?? '?', url: r.finalUrl })}`);
  for (const c of [...r.checks].sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level])) {
    if (c.level === 'pass' || c.level === 'info') continue;
    const v = secValue(c);
    lines.push(`- **${t(`level.${c.level}`)}** · ${t(`chk.sec.${c.id}`)}${v ? `: ${v}` : ''}`);
    for (const x of c.examples || []) lines.push(`  - ${secExample(c, x)}`);
  }
  return lines;
}

export function linksMarkdown(r) {
  const lines = [`### ${t('links.title')}`, '', `- ${linkSummaryText(r)}`];
  if (r.staging) lines.push(`- ${t('links.staging', { n: r.staging })}`);
  for (const l of r.links.filter((x) => x.level === 'fail' || x.level === 'warn')) lines.push(`- **${t(`level.${l.level}`)}** · ${reasonText(l.reasons)} · ${statusText(l)} · ${l.url}`);
  for (const a of r.anchors || []) lines.push(`- **${t('level.warn')}** · ${t('reason.missing_anchor')} · ${a.href}`);
  return lines;
}
