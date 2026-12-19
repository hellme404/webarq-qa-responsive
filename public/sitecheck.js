/* Site Audit module: security headers, broken links, SEO & content and accessibility of one page, a
 * list of pages, the pages of a sitemap, or a whole site (crawl), checked on the server
 * (server/sitecheck.js) without opening live devices. The run goes on when the tester switches
 * module or closes the tab; the last one is picked up again from sessionStorage. */

import { t, addStrings, getLang } from './i18n.js';
import { el, toast, openModal, serverFetch, historyList, hostOf } from './dom.js';
import { icon, iconText } from './icons.js';
import { loadAuth, startExtras, originOf } from './logins.js';
import { securityChecks, securityHead, secValue, netError, linkRow, anchorRows } from './checks.js';
import { checkView, checkValue, violationView, IMPACT_ORDER } from './audit.js';
import { ADVICE_STRINGS, groupLinks, securityAdvice, headerSnippet, seoAdvice, robotsAdvice, a11yAdvice, impactLevel } from './site-advice.js';
import { securityScore, seoScore, a11yScore, scoreLevel } from './site-score.js';

export const SITECHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>';

const SESSION_KEY = 'wqa:sitecheck';
const FORM_KEY = 'wqa:sitecheck:form';
const MAX_PAGES = 500;
const CRAWL_CHOICES = [25, 50, 100, 250, 500];
const LIST_LIMIT = 200; // rows drawn at once; "show more" adds the next ones
const LEVEL_ORDER = { fail: 0, warn: 1, info: 2, pass: 3 };
const LEVELS = ['fail', 'warn', 'info'];

addStrings(ADVICE_STRINGS);
addStrings({
  en: {
    'mod.sitecheck': 'Site Audit',
    'sc.title': 'Site Audit',
    'sc.lead': 'Security headers, broken links, SEO & content and accessibility of a page, a list of pages, a sitemap or a whole site, checked from the server. No live device needed; your saved logins are used.',
    'sc.mode.single': 'One URL',
    'sc.mode.list': 'URL list',
    'sc.mode.sitemap': 'Sitemap',
    'sc.mode.crawl': 'Crawl the site',
    'sc.urlPh': 'https://example.com/page',
    'sc.listPh': 'One URL per line\nhttps://example.com/\nhttps://example.com/about\n# lines starting with # are skipped',
    'sc.sitemapPh': 'Site or sitemap.xml address',
    'sc.readSitemap': 'Read sitemap',
    'sc.reading': 'Reading…',
    'sc.sitemapLoaded': ({ n }) => `${n} URL${n === 1 ? '' : 's'} read from the sitemap; check the list, then start.`,
    'sc.sitemapEmpty': 'The sitemap has no URLs.',
    'sc.sitemapCut': 'Only the first {max} URLs were kept.',
    'sc.crawlPh': 'Start page, e.g. https://example.com/',
    'sc.crawlMax': 'At most',
    'sc.crawlPages': '{n} pages',
    'sc.crawlNote': 'Follows the links of the same site from the start page. Files (PDF, images) are checked as links, not opened; log-out, delete and cart links are never followed.',
    'sc.urlCount': ({ n }) => `${n} URL${n === 1 ? '' : 's'}`,
    'sc.tooMany': 'At most {max} pages per check.',
    'sc.checkSecurity': 'Security headers',
    'sc.checkLinks': 'Broken links',
    'sc.checkSeo': 'SEO & content',
    'sc.checkA11y': 'Accessibility (axe)',
    'sc.start': 'Start check',
    'sc.starting': 'Starting…',
    'sc.loginsNote': 'Uses the passwords under Logins and a login shared from a device.',
    'sc.history': 'Earlier checks',
    'sc.noHistory': 'No earlier checks on the server.',
    'sc.histPages': ({ n }) => `${n} page${n === 1 ? '' : 's'}`,
    'sc.histBroken': ({ n }) => `${n} broken`,
    'sc.histSeo': ({ n }) => `SEO: ${n} page${n === 1 ? '' : 's'} with problems`,
    'sc.histA11y': ({ n }) => `accessibility: ${n} page${n === 1 ? '' : 's'} with serious issues`,
    'sc.running': 'Checking… {done} / {total} pages',
    'sc.runningLinks': 'Checking links… {done} / {total}',
    'sc.done': ({ n }) => `Done: ${n} page${n === 1 ? '' : 's'} checked`,
    'sc.cancelled': ({ n }) => `Cancelled: ${n} page${n === 1 ? '' : 's'} checked`,
    'sc.meta': '{start} · {mode} · {time}',
    'sc.metaCrawl': 'crawl, at most {n} pages',
    'sc.metaList': 'list of pages',
    'sc.skipped': ({ n }) => `The crawl found ${n} more page${n === 1 ? '' : 's'} past the limit; they were not checked. Run again with a higher limit to include them.`,
    'sc.cancel': 'Cancel',
    'sc.new': 'New check',
    'sc.gone': 'That check is no longer on the server.',
    'sc.tab.links': 'Links',
    'sc.tab.security': 'Security headers',
    'sc.tab.seo': 'SEO & content',
    'sc.tab.a11y': 'Accessibility',
    'sc.tab.pages': 'Pages',
    'sa.tabsLabel': 'Parts of the audit',
    'sa.ask.links': 'Do all links work?',
    'sa.ask.security': 'Is the server set up safely?',
    'sa.ask.seo': 'Can people find and share it?',
    'sa.ask.a11y': 'Can everybody use it?',
    'sa.ask.pages': 'The result of each page',
    'sa.level.good': 'Good',
    'sa.level.fair': 'Needs work',
    'sa.level.poor': 'Poor',
    'sa.todo': ({ f, w }) => [f && `${f} to fix`, w && `${w} to improve`].filter(Boolean).join(', '),
    'sa.linksTodo': ({ f, w }) => [f && `${f} broken`, w && `${w} to check`].filter(Boolean).join(', '),
    'sa.fine': 'nothing to fix',
    'sa.noResult': 'No result: no page could be checked.',
    'sa.pagesDone': '{n} of {total} checked',
    'sa.linksFine': ({ n }) => `${n} link${n === 1 ? '' : 's'} without problems`,
    'sa.links': ({ n }) => `${n} link${n === 1 ? '' : 's'}`,
    'sa.scoreTitle': 'Score: {n} of 100',
    'sa.score': 'Score {n} of 100 · {level}',
    'sa.how': 'How is this score worked out?',
    'sa.how.security': 'Every check has a weight: HTTPS counts most, then the certificate and the script rules (CSP), then the other headers. What passes counts in full, what is weak counts half, what is missing counts nothing, averaged over the pages. Optional items cost no points. With something under "Fix now" the score is never above 49. From 90 is good, from 50 needs work.',
    'sa.how.seo': 'Every check has a weight: the title counts most, then the description, the main heading, the phone settings and picture descriptions. What passes counts in full, what is weak counts half, what is wrong or missing counts nothing, averaged over the pages. Optional items, noindex and robots.txt cost no points, because hiding a staging site is right. From 90 is good, from 50 needs work.',
    'sa.how.a11y': 'Starts at 100. Every broken rule takes off a part: up to 25% for a critical one, 15% for a serious one, 5% for a moderate one and 2% for a minor one, less when only some pages have it. With a critical or serious problem the score is never above 89. An automatic check finds only part of the problems, so also try the page with the keyboard.',
    'sa.gain': '+{n} points',
    'sa.gainTitle': 'Fixing only this raises the score by {n} points',
    'sa.head': ({ f, w }) => (f ? `${f} thing${f === 1 ? '' : 's'} to fix${w ? `, ${w} to improve` : ''}` : `Nothing broken, ${w} thing${w === 1 ? '' : 's'} to improve`),
    'sa.headFine': 'Nothing to fix',
    'sa.firstSome': 'Start with these {n}. Click one to see what to do.',
    'sa.firstAll': 'Click one to see what to do.',
    'sa.fineNote': 'All the checks of this run passed. What is optional is in the tabs below.',
    'sa.group.fail': 'Fix now',
    'sa.group.warn': 'Better to improve',
    'sa.group.info': 'Optional',
    'sa.groupNote.fail': 'Visitors or the site suffer from this already.',
    'sa.groupNote.warn': 'The site works, but this makes it safer, easier to find or easier to use.',
    'sa.groupNote.info': 'Nice to have, or only to know about.',
    'sa.check': 'Check: {name}',
    'sa.found': 'Found',
    'sa.why': 'Why it matters',
    'sa.do': 'Recommendation',
    'sa.showPages': 'Show pages',
    'sa.example': 'Show the elements',
    'sa.axe': '{help} · {impact} · {elements}',
    'sa.passed': ({ n }) => `${n} check${n === 1 ? '' : 's'} passed`,
    'sa.copy': 'Copy',
    'sa.copied': 'Copied',
    'sa.headers': 'All missing headers at once, to paste into the server settings',
    'sa.headersNote': 'Try it on staging first. Apache needs mod_headers; after a change in Nginx, reload it.',
    'sa.none.links': 'All links work.',
    'sa.none.security': 'All security headers are in order.',
    'sa.none.seo': 'All SEO and content checks passed.',
    'sa.none.a11y': 'The automatic check found no accessibility problems.',
    'sc.filterPh': 'Filter by URL or text',
    'sc.allPages': 'All pages',
    'sc.onPages': ({ n, list }) => `on ${n} page${n === 1 ? '' : 's'}: ${list}`,
    'sc.noMatch': 'Nothing matches the filter.',
    'sc.moreProblems': 'Only the first 500 problem links are listed here; links.csv has every link.',
    'sc.showMore': 'Show {n} more',
    'sc.secOn': '{n} of {total} pages',
    'sc.exportCsv': 'Export CSV',
    'sc.exportTitle': ({ name }) => `Download ${name}: what this tab shows, for every page`,
    'sc.secSame': 'Headers are usually the same on every page: one fix in the server or CMS settings fixes them all.',
    'sc.seoNote': 'noindex and a robots.txt block are right on a staging site; make sure they are gone on the live site.',
    'sc.robots': 'robots.txt · {origin}',
    'sc.robotsOk': ({ rules, maps }) => `${rules} rule${rules === 1 ? '' : 's'} for search engines · ${maps} sitemap${maps === 1 ? '' : 's'} listed`,
    'sc.robotsAll': 'Blocks the whole site for search engines (Disallow: /). Right for staging, wrong on the live site.',
    'sc.robotsMissing': 'No robots.txt (HTTP {status}): search engines may crawl every page.',
    'sc.robotsServer': 'robots.txt answers HTTP {status}: Google then crawls nothing of the site.',
    'sc.robotsHttp': 'robots.txt answers HTTP {status}.',
    'sc.robotsError': 'Could not read robots.txt: {error}',
    'sc.robotsText': 'Show robots.txt',
    'sc.dupNote': 'Pages whose canonical points to another page are left out: they say they are a copy.',
    'sc.dupPages': ({ n }) => `${n} pages`,
    'sc.dupMore': 'Only the first {n} are listed here; seo.csv has every page.',
    'sc.a11yExample': 'Example from {url}',
    'chk.robotsTxt': 'Not blocked by robots.txt',
    'chk.canonicalOther': 'Canonical points to another page',
    'chk.stagingMeta': 'No staging address in canonical, hreflang or Open Graph',
    'sc.col.page': 'Page',
    'sc.col.http': 'HTTP',
    'sc.col.security': 'Security',
    'sc.col.links': 'Links',
    'sc.col.seo': 'SEO',
    'sc.col.a11y': 'Accessibility',
    'sc.col.depth': 'Depth',
    'sc.depthTitle': 'Clicks from the start page',
    'sc.page.pending': 'waiting',
    'sc.page.running': 'opening…',
    'sc.page.error': 'could not open: {error}',
    'sc.page.cancelled': 'not checked',
    'sc.page.same': 'same page as {url}',
    'sc.page.broken': 'page is broken (HTTP {n})',
    'sc.page.timeout': 'did not finish loading',
    'sc.secOk': 'OK',
    'sc.secShort': ({ f, w }) => `${f} problem${f === 1 ? '' : 's'} · ${w} to check`,
    'sc.linksShort': '{f} broken · {w} to check',
    'sc.linksOk': 'OK',
    'sc.a11yShort': ({ n }) => `${n} rule${n === 1 ? '' : 's'}`,
    'sc.noindex': 'hidden',
    'sc.noindexTitle': 'noindex or blocked by robots.txt',
    'sc.wait': 'checking…',
    'sc.detail': 'Page details',
    'sc.foundOn': 'Found on {url}',
    'sc.finalUrl': 'Ends at {url}',
    'sc.titleLine': 'Title: {title}',
    'sc.loading': 'Loading…',
    'sc.pagesWith': 'Pages: {check}',
    'sc.firstPages': 'Only the first {n} are listed here; {file} has every page.',
    'sc.auditFailed': 'Could not audit the page: {error}',
    'err.sitecheck_busy': '{max} checks are already running. Wait for one to finish.',
    'err.sitecheck_no_urls': 'Enter at least one valid URL.',
    'err.sitecheck_too_many_urls': 'At most {max} pages per check.',
    'err.sitecheck_no_checks': 'Pick at least one check.',
    'err.sitecheck_gone': 'This check is no longer on the server: it was deleted or is past its keeping time.',
    'audit.toModule': 'Check the whole site',
    'audit.toModuleTitle': 'Open Site Audit and crawl this site',
  },
  id: {
    'mod.sitecheck': 'Audit Situs',
    'sc.title': 'Audit Situs',
    'sc.lead': 'Security header, broken link, SEO & konten, dan aksesibilitas dari satu halaman, daftar halaman, sitemap, atau seluruh situs, dicek dari server. Tidak perlu membuka perangkat live; login yang tersimpan ikut dipakai.',
    'sc.mode.single': 'Satu URL',
    'sc.mode.list': 'Daftar URL',
    'sc.mode.sitemap': 'Sitemap',
    'sc.mode.crawl': 'Crawl situs',
    'sc.urlPh': 'https://contoh.com/halaman',
    'sc.listPh': 'Satu URL per baris\nhttps://contoh.com/\nhttps://contoh.com/tentang\n# baris yang diawali # dilewati',
    'sc.sitemapPh': 'Alamat situs atau sitemap.xml',
    'sc.readSitemap': 'Baca sitemap',
    'sc.reading': 'Membaca…',
    'sc.sitemapLoaded': ({ n }) => `${n} URL dibaca dari sitemap; periksa daftarnya, lalu mulai.`,
    'sc.sitemapEmpty': 'Sitemap tidak berisi URL.',
    'sc.sitemapCut': 'Hanya {max} URL pertama yang diambil.',
    'sc.crawlPh': 'Halaman awal, mis. https://contoh.com/',
    'sc.crawlMax': 'Maksimal',
    'sc.crawlPages': '{n} halaman',
    'sc.crawlNote': 'Mengikuti link di situs yang sama mulai dari halaman awal. File (PDF, gambar) dicek sebagai link, tidak dibuka; link logout, hapus, dan keranjang tidak pernah diikuti.',
    'sc.urlCount': ({ n }) => `${n} URL`,
    'sc.tooMany': 'Maksimal {max} halaman per pengecekan.',
    'sc.checkSecurity': 'Security header',
    'sc.checkLinks': 'Broken link',
    'sc.checkSeo': 'SEO & konten',
    'sc.checkA11y': 'Aksesibilitas (axe)',
    'sc.start': 'Mulai cek',
    'sc.starting': 'Memulai…',
    'sc.loginsNote': 'Memakai password di menu Login dan login yang dibagikan dari perangkat.',
    'sc.history': 'Pengecekan sebelumnya',
    'sc.noHistory': 'Belum ada pengecekan sebelumnya di server.',
    'sc.histPages': ({ n }) => `${n} halaman`,
    'sc.histBroken': ({ n }) => `${n} rusak`,
    'sc.histSeo': 'SEO: {n} halaman bermasalah',
    'sc.histA11y': 'aksesibilitas: {n} halaman bermasalah serius',
    'sc.running': 'Mengecek… {done} / {total} halaman',
    'sc.runningLinks': 'Mengecek link… {done} / {total}',
    'sc.done': 'Selesai: {n} halaman dicek',
    'sc.cancelled': 'Dibatalkan: {n} halaman dicek',
    'sc.meta': '{start} · {mode} · {time}',
    'sc.metaCrawl': 'crawl, maksimal {n} halaman',
    'sc.metaList': 'daftar halaman',
    'sc.skipped': ({ n }) => `Crawl menemukan ${n} halaman lagi di luar batas; halaman itu tidak dicek. Jalankan lagi dengan batas lebih besar untuk menyertakannya.`,
    'sc.cancel': 'Batalkan',
    'sc.new': 'Pengecekan baru',
    'sc.gone': 'Pengecekan itu sudah tidak ada di server.',
    'sc.tab.links': 'Link',
    'sc.tab.security': 'Security header',
    'sc.tab.seo': 'SEO & konten',
    'sc.tab.a11y': 'Aksesibilitas',
    'sc.tab.pages': 'Halaman',
    'sa.tabsLabel': 'Bagian audit',
    'sa.ask.links': 'Apakah semua link berfungsi?',
    'sa.ask.security': 'Apakah server sudah diatur aman?',
    'sa.ask.seo': 'Apakah mudah ditemukan dan dibagikan?',
    'sa.ask.a11y': 'Apakah bisa dipakai semua orang?',
    'sa.ask.pages': 'Hasil untuk tiap halaman',
    'sa.level.good': 'Baik',
    'sa.level.fair': 'Perlu perbaikan',
    'sa.level.poor': 'Kurang',
    'sa.todo': ({ f, w }) => [f && `${f} masalah`, w && `${w} saran`].filter(Boolean).join(', '),
    'sa.linksTodo': ({ f, w }) => [f && `${f} rusak`, w && `${w} perlu dicek`].filter(Boolean).join(', '),
    'sa.fine': 'tidak ada masalah',
    'sa.noResult': 'Tidak ada hasil: tidak ada halaman yang bisa dicek.',
    'sa.pagesDone': '{n} dari {total} dicek',
    'sa.linksFine': '{n} link tanpa masalah',
    'sa.links': '{n} link',
    'sa.scoreTitle': 'Nilai: {n} dari 100',
    'sa.score': 'Nilai {n} dari 100 · {level}',
    'sa.how': 'Bagaimana nilai ini dihitung?',
    'sa.how.security': 'Tiap cek punya bobot: HTTPS paling besar, lalu sertifikat dan aturan script (CSP), lalu header lainnya. Yang lolos dihitung penuh, yang lemah setengah, yang tidak ada nol, dirata-rata untuk semua halaman. Yang opsional tidak mengurangi nilai. Selama masih ada isi di "Perbaiki sekarang", nilainya paling tinggi 49. Mulai 90 baik, mulai 50 perlu perbaikan.',
    'sa.how.seo': 'Tiap cek punya bobot: judul paling besar, lalu description, judul utama (H1), pengaturan layar HP, dan keterangan gambar. Yang lolos dihitung penuh, yang lemah setengah, yang salah atau tidak ada nol, dirata-rata untuk semua halaman. Yang opsional, noindex, dan robots.txt tidak mengurangi nilai, karena menyembunyikan situs staging memang benar. Mulai 90 baik, mulai 50 perlu perbaikan.',
    'sa.how.a11y': 'Dimulai dari 100. Tiap aturan yang dilanggar mengurangi sebagian: sampai 25% untuk yang kritis, 15% untuk yang serius, 5% untuk yang sedang, dan 2% untuk yang ringan, lebih sedikit bila hanya terjadi di beberapa halaman. Selama ada masalah kritis atau serius, nilainya paling tinggi 89. Cek otomatis hanya menemukan sebagian masalah, jadi coba juga halamannya dengan keyboard.',
    'sa.gain': '+{n} poin',
    'sa.gainTitle': 'Memperbaiki ini saja menaikkan nilai {n} poin',
    'sa.head': ({ f, w }) => (f ? `${f} hal harus diperbaiki${w ? `, ${w} sebaiknya ditambah` : ''}` : `Tidak ada yang rusak, ${w} hal sebaiknya ditambah`),
    'sa.headFine': 'Tidak ada yang perlu diperbaiki',
    'sa.firstSome': 'Mulai dari {n} hal ini. Klik untuk melihat caranya.',
    'sa.firstAll': 'Klik untuk melihat caranya.',
    'sa.fineNote': 'Semua cek di pengecekan ini lolos. Yang opsional ada di tab di bawah.',
    'sa.group.fail': 'Perbaiki sekarang',
    'sa.group.warn': 'Sebaiknya ditambah atau diperbaiki',
    'sa.group.info': 'Opsional',
    'sa.groupNote.fail': 'Ini sudah merugikan pengunjung atau situs.',
    'sa.groupNote.warn': 'Situs tetap berjalan, tapi ini membuatnya lebih aman, lebih mudah ditemukan, atau lebih mudah dipakai.',
    'sa.groupNote.info': 'Boleh ditambahkan, atau sekadar untuk diketahui.',
    'sa.check': 'Cek: {name}',
    'sa.found': 'Ditemukan',
    'sa.why': 'Kenapa penting',
    'sa.do': 'Rekomendasi',
    'sa.showPages': 'Lihat halaman',
    'sa.example': 'Lihat elemennya',
    'sa.axe': '{help} · {impact} · {elements}',
    'sa.passed': '{n} cek sudah lolos',
    'sa.copy': 'Salin',
    'sa.copied': 'Tersalin',
    'sa.headers': 'Semua header yang kurang sekaligus, siap tempel ke pengaturan server',
    'sa.headersNote': 'Coba dulu di staging. Apache butuh mod_headers; di Nginx, muat ulang setelah mengubah.',
    'sa.none.links': 'Semua link berfungsi.',
    'sa.none.security': 'Semua security header sudah beres.',
    'sa.none.seo': 'Semua cek SEO dan konten lolos.',
    'sa.none.a11y': 'Cek otomatis tidak menemukan masalah aksesibilitas.',
    'sc.filterPh': 'Saring berdasarkan URL atau teks',
    'sc.allPages': 'Semua halaman',
    'sc.onPages': ({ n, list }) => `di ${n} halaman: ${list}`,
    'sc.noMatch': 'Tidak ada yang cocok dengan saringan.',
    'sc.moreProblems': 'Hanya 500 link bermasalah pertama yang ditampilkan di sini; links.csv berisi semua link.',
    'sc.showMore': 'Tampilkan {n} lagi',
    'sc.secOn': '{n} dari {total} halaman',
    'sc.exportCsv': 'Ekspor CSV',
    'sc.exportTitle': ({ name }) => `Unduh ${name}: isi tab ini untuk semua halaman`,
    'sc.secSame': 'Header biasanya sama di semua halaman: satu perbaikan di setelan server atau CMS memperbaiki semuanya.',
    'sc.seoNote': 'noindex dan blokir robots.txt memang benar di situs staging; pastikan sudah hilang di situs live.',
    'sc.robots': 'robots.txt · {origin}',
    'sc.robotsOk': '{rules} aturan untuk mesin pencari · {maps} sitemap tercantum',
    'sc.robotsAll': 'Memblokir seluruh situs dari mesin pencari (Disallow: /). Benar untuk staging, salah di situs live.',
    'sc.robotsMissing': 'Tidak ada robots.txt (HTTP {status}): mesin pencari boleh meng-crawl semua halaman.',
    'sc.robotsServer': 'robots.txt menjawab HTTP {status}: Google lalu tidak meng-crawl apa pun dari situs ini.',
    'sc.robotsHttp': 'robots.txt menjawab HTTP {status}.',
    'sc.robotsError': 'robots.txt tidak bisa dibaca: {error}',
    'sc.robotsText': 'Tampilkan robots.txt',
    'sc.dupNote': 'Halaman yang canonical-nya menunjuk ke halaman lain tidak dihitung: halaman itu menyatakan dirinya salinan.',
    'sc.dupPages': '{n} halaman',
    'sc.dupMore': 'Hanya {n} pertama yang ditampilkan di sini; seo.csv berisi semua halaman.',
    'sc.a11yExample': 'Contoh dari {url}',
    'chk.robotsTxt': 'Tidak diblokir robots.txt',
    'chk.canonicalOther': 'Canonical menunjuk ke halaman lain',
    'chk.stagingMeta': 'Tidak ada alamat staging di canonical, hreflang, atau Open Graph',
    'sc.col.page': 'Halaman',
    'sc.col.http': 'HTTP',
    'sc.col.security': 'Security',
    'sc.col.links': 'Link',
    'sc.col.seo': 'SEO',
    'sc.col.a11y': 'Aksesibilitas',
    'sc.col.depth': 'Kedalaman',
    'sc.depthTitle': 'Jumlah klik dari halaman awal',
    'sc.page.pending': 'menunggu',
    'sc.page.running': 'membuka…',
    'sc.page.error': 'tidak bisa dibuka: {error}',
    'sc.page.cancelled': 'tidak dicek',
    'sc.page.same': 'halaman yang sama dengan {url}',
    'sc.page.broken': 'halaman rusak (HTTP {n})',
    'sc.page.timeout': 'tidak selesai dimuat',
    'sc.secOk': 'OK',
    'sc.secShort': '{f} masalah · {w} cek',
    'sc.linksShort': '{f} rusak · {w} cek',
    'sc.linksOk': 'OK',
    'sc.a11yShort': '{n} aturan',
    'sc.noindex': 'tersembunyi',
    'sc.noindexTitle': 'noindex atau diblokir robots.txt',
    'sc.wait': 'mengecek…',
    'sc.detail': 'Detail halaman',
    'sc.foundOn': 'Ditemukan di {url}',
    'sc.finalUrl': 'Berakhir di {url}',
    'sc.titleLine': 'Judul: {title}',
    'sc.loading': 'Memuat…',
    'sc.pagesWith': 'Halaman: {check}',
    'sc.firstPages': 'Hanya {n} pertama yang ditampilkan di sini; {file} berisi semua halaman.',
    'sc.auditFailed': 'Halaman tidak bisa diaudit: {error}',
    'err.sitecheck_busy': 'Sudah ada {max} pengecekan berjalan. Tunggu salah satu selesai.',
    'err.sitecheck_no_urls': 'Masukkan minimal satu URL yang valid.',
    'err.sitecheck_too_many_urls': 'Maksimal {max} halaman per pengecekan.',
    'err.sitecheck_no_checks': 'Pilih minimal satu pengecekan.',
    'err.sitecheck_gone': 'Pengecekan ini sudah tidak ada di server: sudah dihapus atau melewati masa simpannya.',
    'audit.toModule': 'Cek seluruh situs',
    'audit.toModuleTitle': 'Buka Audit Situs dan crawl situs ini',
  },
});

let ctx = { root: null, devices: () => [], visible: () => false, badge: () => {}, show: () => {} };
let current = null; // latest summary from the server
let history = [];
let historyInfo = null; // how long the server keeps results
let pollTimer = null;
let view = null; // the results skeleton, built once per check
const ui = { tab: 'links', filter: '', page: '', limit: LIST_LIMIT, server: 'apache', headers: false };
const form = loadForm();

function loadForm() {
  const base = { mode: 'single', url: '', urls: '', sitemap: '', maxPages: 100, security: true, links: true, seo: true, a11y: true };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(FORM_KEY) || '{}') };
  } catch {
    return base;
  }
}
const saveForm = () => localStorage.setItem(FORM_KEY, JSON.stringify(form));

const errText = (body, fallback) => {
  if (!body?.code) return body?.error || fallback;
  const s = t(`err.${body.code}`, body.params || {});
  return s === `err.${body.code}` ? body.error : s;
};

async function api(path, opts = {}) {
  const res = await serverFetch(`/api${path}`, {
    ...opts,
    headers: opts.body ? { 'content-type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(errText(body, res.statusText)), { status: res.status, body });
  return body;
}

const pathOf = (url) => {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
};
const timeLabel = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const parseUrls = (text) =>
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));

/* ---------------- Module life ---------------- */

/**
 * @param {object} c
 * @param {HTMLElement} c.root     where the module draws itself
 * @param {() => object[]} c.devices
 * @param {() => boolean} c.visible  is the module open now (polls slower when not)
 * @param {(text: string|null) => void} c.badge  progress on the module tab
 * @param {() => void} c.show      open the module
 */
export function initSiteCheck(c) {
  ctx = { ...ctx, ...c };
  const id = sessionStorage.getItem(SESSION_KEY);
  if (id) load(id, { quiet: true });
}

/** The module was opened (or the language changed): draw it. */
export function renderSiteCheck() {
  if (!ctx.root) return;
  view = null;
  draw();
  refreshHistory();
}

/** From the audit panel: crawl the site of the page a device shows. */
export function openSiteCheckWith({ url }) {
  form.mode = 'crawl';
  form.url = originOf(url) ? `${originOf(url)}/` : url;
  saveForm();
  if (current && current.status !== 'running') {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
  }
  ctx.show();
}

async function load(id, { quiet = false } = {}) {
  try {
    current = await api(`/sitecheck/${id}`);
    sessionStorage.setItem(SESSION_KEY, id);
  } catch (err) {
    if (err.status === 404) {
      sessionStorage.removeItem(SESSION_KEY);
      if (current?.id === id) current = null;
      if (!quiet) toast(t('sc.gone'));
    } else if (!quiet) toast(err.message);
  }
  updateBadge();
  if (ctx.visible()) draw();
  schedulePoll();
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (current?.status !== 'running') return;
  pollTimer = setTimeout(() => {
    const id = current?.id;
    if (!id) return;
    api(`/sitecheck/${id}`)
      .then((next) => {
        const finished = current?.id === id && current.status === 'running' && next.status !== 'running';
        current = next;
        if (finished) {
          refreshHistory();
          if (next.status === 'done' && !ctx.visible()) toast(t('sc.done', { n: next.pagesDone }), 'info');
        }
      })
      .catch((err) => {
        if (err.status === 404) {
          sessionStorage.removeItem(SESSION_KEY);
          current = null;
        }
      })
      .finally(() => {
        updateBadge();
        if (ctx.visible()) draw();
        schedulePoll();
      });
  }, ctx.visible() ? 1200 : 4000);
}

function updateBadge() {
  ctx.badge(current?.status === 'running' ? `${current.pagesDone}/${current.pages.length}` : null);
}

function refreshHistory() {
  api('/sitechecks')
    .then((res) => {
      history = res.checks;
      historyInfo = res.history || null;
      if (ctx.visible() && !current) draw();
      else if (view?.history) fillHistory(view.history);
    })
    .catch(() => {});
}

/* ---------------- Drawing ---------------- */

function draw() {
  if (!ctx.root) return;
  if (current) drawResults();
  else drawSetup();
}

function header() {
  return el('div', { className: 'sc-head has-ico' }, [icon('audit'), el('div', {}, [el('h2', { textContent: t('sc.title') }), el('p', { textContent: t('sc.lead') })])]);
}

/* ---------- Setup ---------- */

function drawSetup() {
  view = null;
  const modes = el(
    'div',
    { className: 'sc-modes', role: 'group' },
    ['single', 'list', 'sitemap', 'crawl'].map((m) =>
      el(
        'button',
        {
          type: 'button',
          ariaPressed: String(form.mode === m),
          onclick: () => {
            form.mode = m;
            saveForm();
            drawSetup();
          },
        },
        iconText(m, t(`sc.mode.${m}`)),
      ),
    ),
  );
  const start = el('button', { type: 'button', className: 'btn primary has-ico' }, iconText('play', t('sc.start')));
  const count = el('span', { className: 'sc-note' });
  const fields = [];

  if (form.mode === 'single' || form.mode === 'crawl') {
    const input = el('input', { type: 'text', className: 'sc-input', value: form.url, placeholder: t(form.mode === 'crawl' ? 'sc.crawlPh' : 'sc.urlPh'), spellcheck: false });
    input.addEventListener('input', () => {
      form.url = input.value;
      saveForm();
      update();
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && !start.disabled && start.click());
    const row = [el('div', { className: 'sc-ico-field' }, [icon('globe'), input])];
    if (form.mode === 'crawl') {
      const max = el(
        'select',
        {},
        CRAWL_CHOICES.map((n) => el('option', { value: n, textContent: t('sc.crawlPages', { n }), selected: form.maxPages === n })),
      );
      max.addEventListener('change', () => {
        form.maxPages = Number(max.value);
        saveForm();
      });
      row.push(el('label', {}, [el('span', { textContent: t('sc.crawlMax') }), max]));
    }
    fields.push(el('div', { className: 'sc-row' }, row));
    if (form.mode === 'crawl') fields.push(el('p', { className: 'sc-note', textContent: t('sc.crawlNote') }));
    setTimeout(() => input.focus(), 0);
  } else {
    if (form.mode === 'sitemap') {
      const sm = el('input', { type: 'text', className: 'sc-input', value: form.sitemap || originOf(parseUrls(form.urls)[0] || '') || '', placeholder: t('sc.sitemapPh'), spellcheck: false });
      const read = el('button', { type: 'button', className: 'btn', textContent: t('sc.readSitemap') });
      sm.addEventListener('input', () => {
        form.sitemap = sm.value;
        saveForm();
      });
      sm.addEventListener('keydown', (e) => e.key === 'Enter' && read.click());
      read.addEventListener('click', async () => {
        if (!sm.value.trim()) return sm.focus();
        read.disabled = true;
        read.textContent = t('sc.reading');
        try {
          const res = await api('/sitemap', { method: 'POST', body: { url: sm.value.trim(), auth: loadAuth() } });
          if (!res.urls.length) return toast(t('sc.sitemapEmpty'));
          form.urls = res.urls.slice(0, MAX_PAGES).join('\n');
          form.mode = 'list';
          saveForm();
          toast(t('sc.sitemapLoaded', { n: res.urls.length }), 'info');
          if (res.urls.length > MAX_PAGES) toast(t('sc.sitemapCut', { max: MAX_PAGES }));
          drawSetup();
        } catch (err) {
          toast(err.message);
        } finally {
          read.disabled = false;
          read.textContent = t('sc.readSitemap');
        }
      });
      fields.push(el('div', { className: 'sc-row' }, [el('div', { className: 'sc-ico-field' }, [icon('sitemap'), sm]), read]));
      setTimeout(() => sm.focus(), 0);
    } else {
      const area = el('textarea', { value: form.urls, placeholder: t('sc.listPh'), spellcheck: false, rows: 8 });
      area.addEventListener('input', () => {
        form.urls = area.value;
        saveForm();
        update();
      });
      fields.push(area, count);
    }
  }

  /* Checks. Pages are opened as a desktop: security headers are the same for every visitor. */
  const check = (key, prop) => {
    const box = el('input', { type: 'checkbox', checked: form[prop] });
    box.addEventListener('change', () => {
      form[prop] = box.checked;
      saveForm();
      update();
    });
    return el('label', { className: 'toggle sc-check' }, [box, ...iconText(prop, t(key))]);
  };
  const options = el('div', { className: 'sc-checks' }, [
    check('sc.checkSecurity', 'security'),
    check('sc.checkLinks', 'links'),
    check('sc.checkSeo', 'seo'),
    check('sc.checkA11y', 'a11y'),
  ]);

  start.addEventListener('click', async () => {
    start.disabled = true;
    start.textContent = t('sc.starting');
    try {
      const extras = startExtras();
      const body = {
        mode: form.mode === 'crawl' ? 'crawl' : 'list',
        checks: { security: form.security, links: form.links, seo: form.seo, a11y: form.a11y },
        auth: extras.auth,
        storageState: extras.storageState,
        locale: getLang(),
      };
      if (form.mode === 'crawl') Object.assign(body, { start: form.url.trim(), maxPages: form.maxPages });
      else body.urls = form.mode === 'single' ? [form.url.trim()] : parseUrls(form.urls);
      current = await api('/sitecheck', { method: 'POST', body });
      sessionStorage.setItem(SESSION_KEY, current.id);
      ui.tab = 'links';
      ui.filter = ui.page = '';
      ui.limit = LIST_LIMIT;
      updateBadge();
      draw();
      schedulePoll();
    } catch (err) {
      toast(err.message);
      start.disabled = false;
      start.replaceChildren(...iconText('play', t('sc.start')));
    }
  });

  function update() {
    let ok = form.security || form.links || form.seo || form.a11y;
    if (form.mode === 'list') {
      const n = parseUrls(form.urls).length;
      count.textContent = n > MAX_PAGES ? t('sc.tooMany', { max: MAX_PAGES }) : t('sc.urlCount', { n });
      count.classList.toggle('over', n > MAX_PAGES);
      ok &&= n > 0 && n <= MAX_PAGES;
    } else if (form.mode === 'sitemap') ok = false;
    else ok &&= Boolean(form.url.trim());
    start.disabled = !ok;
  }

  const historyBox = el('div', { className: 'sc-history' });
  fillHistory(historyBox);
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-form' }, [modes, ...fields, options, el('div', { className: 'sc-foot' }, [el('p', { className: 'sc-note', textContent: t('sc.loginsNote') }), start])]),
      el('section', { className: 'sc-card' }, [el('h3', { className: 'has-ico' }, iconText('history', t('sc.history'))), historyBox]),
    ]),
  );
  update();
}

function fillHistory(box) {
  historyList(box, {
    items: history,
    activeId: current?.id,
    info: historyInfo,
    empty: t('sc.noHistory'),
    render: (h) => [
      el('strong', { textContent: h.start }),
      el('small', { textContent: timeLabel(h.createdAt) }),
      el('small', {
        textContent: [t(h.mode === 'crawl' ? 'sc.mode.crawl' : 'sc.metaList'), t('sc.histPages', { n: h.pages }), h.broken ? t('sc.histBroken', { n: h.broken }) : '', h.seoFail ? t('sc.histSeo', { n: h.seoFail }) : '', h.a11ySevere ? t('sc.histA11y', { n: h.a11ySevere }) : '']
          .filter(Boolean)
          .join(' · '),
      }),
      el('small', { textContent: h.status === 'running' ? '…' : h.status === 'cancelled' ? t('sc.page.cancelled') : '' }),
    ],
    onOpen: (h) => {
      ui.tab = 'links';
      ui.filter = ui.page = '';
      ui.limit = LIST_LIMIT;
      view = null;
      load(h.id);
    },
    describe: (h) => `${hostOf(h.start, h.start)} · ${timeLabel(h.createdAt)}`,
    onDelete: async (h) => {
      await api(`/sitecheck/${h.id}?purge=1`, { method: 'DELETE' });
      if (current?.id === h.id) {
        current = null;
        sessionStorage.removeItem(SESSION_KEY);
        updateBadge();
        view = null;
        draw();
      }
      refreshHistory();
    },
  });
}

/* ---------- Results ---------- */

function statusText(s) {
  const total = s.pages.length;
  if (s.status === 'running' && s.pagesDone === total && s.links.todo > s.links.done) return t('sc.runningLinks', { done: s.links.done, total: s.links.todo });
  if (s.status === 'running') return t('sc.running', { done: s.pagesDone, total });
  return t(s.status === 'done' ? 'sc.done' : 'sc.cancelled', { n: s.pagesDone });
}

function buildResults(s) {
  const bar = el('span', { className: 'batch-bar-fill' });
  const status = el('strong');
  const meta = el('span', { className: 'sc-meta' });
  const cancel = el('button', { type: 'button', className: 'btn small', textContent: t('sc.cancel') });
  cancel.addEventListener('click', async () => {
    cancel.disabled = true;
    current = await api(`/sitecheck/${s.id}`, { method: 'DELETE' }).catch((err) => (toast(err.message), current));
    draw();
  });
  const again = el('button', { type: 'button', className: 'btn small primary', textContent: t('sc.new') });
  again.addEventListener('click', () => {
    current = null;
    sessionStorage.removeItem(SESSION_KEY);
    updateBadge();
    draw();
    refreshHistory();
  });
  const skip = el('p', { className: 'sc-skip' });
  const first = el('section', { className: 'sc-card sa-first', hidden: true });
  const tabs = el('div', { className: 'sa-tabs', role: 'tablist', ariaLabel: t('sa.tabsLabel') });
  const tools = el('div', { className: 'sc-filter' });
  const body = el('div', { role: 'tabpanel' });
  const historyBox = el('div', { className: 'sc-history' });
  view = { id: s.id, lang: getLang(), bar, status, meta, cancel, again, skip, first, tabs, tools, body, history: historyBox, sig: {} };
  ctx.root.replaceChildren(
    el('div', { className: 'sc' }, [
      header(),
      el('section', { className: 'sc-card sc-progress' }, [
        el('div', { className: 'sc-progress-top' }, [status, meta, el('div', { className: 'sc-actions' }, [cancel, again])]),
        el('div', { className: 'batch-bar' }, bar),
        skip,
      ]),
      first,
      tabs,
      el('section', { className: 'sc-card' }, [tools, body]),
      el('section', { className: 'sc-card' }, [el('h3', { className: 'has-ico' }, iconText('history', t('sc.history'))), historyBox]),
    ]),
  );
  fillHistory(historyBox);
}

function drawResults() {
  const s = current;
  if (!view || view.id !== s.id || view.lang !== getLang() || !ctx.root.contains(view.bar)) buildResults(s);
  const v = view;
  const work = s.pages.length + s.links.todo;
  v.bar.style.width = `${work ? ((s.pagesDone + s.links.done) / work) * 100 : 0}%`;
  v.bar.parentElement.classList.toggle('done', s.status !== 'running');
  v.status.textContent = statusText(s);
  v.meta.textContent = t('sc.meta', {
    start: s.start.replace(/^https?:\/\//, ''),
    mode: s.mode === 'crawl' ? t('sc.metaCrawl', { n: s.maxPages }) : t('sc.metaList'),
    time: timeLabel(s.createdAt),
  });
  v.cancel.hidden = s.status !== 'running';
  v.again.hidden = s.status === 'running';
  v.skip.textContent = s.skipped ? t('sc.skipped', { n: s.skipped }) : '';
  v.skip.hidden = !s.skipped;
  const areas = areasOf(s);
  fillTabs(v.tabs, s, areas);
  fillFirst(v.first, s, areas);
  const sig = JSON.stringify([ui, s.status, s.pagesDone, s.links.done, s.links.counts, s.security.pages, s.seo?.pages, s.a11y?.pages, s.seo?.robots?.length, s.pages.length]);
  if (v.sig.body !== sig) {
    v.sig.body = sig;
    fillTab(s, areas);
  }
}

/* What was found, per area: the same list feeds the cards, "Fix first" and the open tab. A finding:
 * { id, level, key, title, sub, value, examples, code, gain, pages, total, show, body } */

const levelOf = (c) => (c.counts.fail ? 'fail' : c.counts.warn ? 'warn' : c.counts.info ? 'info' : 'pass');

function checkFinding(s, c, view, advice, gain) {
  const level = levelOf(c);
  const a = advice || { key: null };
  const examples = (c.sample?.examples || []).slice(0, 6).map((x) => view.example(c, x));
  let value = c.sample ? view.value(c.sample) : '';
  const missing = value === t('chk.missing') && examples.length; // the examples are what is missing
  if (examples.length && /^\d+$/.test(value)) {
    // Only a count of the examples: say how many are not listed.
    if (Number(value) > examples.length) examples.push(t('audit.more', { n: Number(value) - examples.length }));
    value = '';
  }
  const n = level === 'info' ? c.counts.info : c.counts.fail + c.counts.warn;
  const total = c.counts.fail + c.counts.warn + c.counts.info + c.counts.pass;
  const pages = level === 'info' ? c.pages.info || [] : [...(c.pages.fail || []), ...(c.pages.warn || [])];
  return {
    id: c.id,
    level,
    key: a.key,
    title: a.key ? t(`adv.${a.key}.title`) : view.label(c),
    sub: view.label(c),
    value: missing ? `${value}: ${examples.join(', ')}` : value,
    examples: missing ? [] : examples,
    code: a.code,
    gain: gain?.[c.id],
    pages: n,
    total,
    show: pages.length ? () => openCheckPages(s, c, pages, view) : null,
  };
}

function linkArea(s) {
  const list = groupLinks(s.links.problems).map((g) => ({
    id: g.id,
    level: g.level,
    key: `link.${g.id}`,
    title: t(`adv.link.${g.id}.title`),
    count: g.links.length,
    links: g.links,
  }));
  const anchors = s.pages.filter((p) => p.links?.anchors).map((p) => p.u);
  if (anchors.length) list.push({ id: 'missing_anchor', level: 'warn', key: 'link.missing_anchor', title: t('adv.link.missing_anchor.title'), count: s.links.anchors, anchors });
  return { findings: list, passed: [], ready: s.links.done > 0 || s.status !== 'running' };
}

function checkArea(s, checks, view, adviceOf, scored) {
  const rows = checks.filter((c) => levelOf(c) !== 'pass');
  return {
    score: scored?.score ?? null,
    findings: rows.map((c) => checkFinding(s, c, view, adviceOf(c), scored?.gain)),
    passed: checks.filter((c) => levelOf(c) === 'pass').map((c) => ({ label: view.label(c), value: c.sample ? view.value(c.sample) : '' })),
    ready: checks.length > 0,
  };
}

function seoArea(s) {
  const scored = seoScore(s.seo);
  const area = checkArea(s, s.seo.checks, SEO_VIEW, (c) => seoAdvice(c.sample || c, s.pages[c.sample?.u] || {}), scored);
  for (const r of s.seo.robots) {
    const a = robotsAdvice(r);
    const label = t('sc.robots', { origin: r.origin.replace(/^https?:\/\//, '') });
    if (!a.key) area.passed.push({ label, value: robotsText(r), body: robotsFile(r) });
    else area.findings.push({ id: `robots:${r.origin}`, level: a.level, key: a.key, title: t(`adv.${a.key}.title`), sub: label, value: robotsText(r), code: a.code, body: robotsFile(r) });
  }
  for (const [id, key] of [['dupTitle', 'title'], ['dupDescription', 'description']]) {
    const d = s.seo.duplicates[key];
    if (d.total) area.findings.push({ id, level: 'warn', key: `seo.${id}`, title: t(`adv.seo.${id}.title`), count: d.total, gain: scored?.gain[id], body: () => dupList(s, d) });
  }
  return area;
}

function a11yArea(s) {
  const scored = a11yScore(s.a11y);
  const total = s.a11y.pages.issues + s.a11y.pages.clean;
  return {
    score: scored?.score ?? null,
    passed: [],
    ready: total > 0,
    findings: s.a11y.rules.map((r) => {
      const a = a11yAdvice(r);
      return {
        id: r.id,
        level: impactLevel(r.impact),
        key: a.key,
        title: t(`adv.${a.key}.title`),
        sub: t('sa.axe', { help: r.help, impact: t(`impact.${r.impact}`), elements: t('audit.elements', { n: r.elements }) }),
        code: a.code,
        gain: scored?.gain[r.id],
        pages: r.pageCount,
        total,
        learn: r.helpUrl,
        body: () => axeExample(s, r),
        show: () => openPageList(s, { title: t('sc.pagesWith', { check: r.help }), items: r.pages.map((u) => ({ u, level: impactLevel(r.impact) })), more: r.pageCount > r.pages.length ? 'a11y.csv' : null }),
      };
    }),
  };
}

/** The areas of this run, in the order of the cards. */
function areasOf(s) {
  const out = {};
  if (s.checks.links) out.links = linkArea(s);
  if (s.checks.security) out.security = checkArea(s, s.security.checks, SECURITY_VIEW, (c) => securityAdvice(c.sample || c), securityScore(s.security.checks));
  if (s.checks.seo && s.seo) out.seo = seoArea(s);
  if (s.checks.a11y && s.a11y) out.a11y = a11yArea(s);
  for (const a of Object.values(out)) {
    a.findings.sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level) || (y.gain || 0) - (x.gain || 0));
    a.fail = a.findings.filter((f) => f.level === 'fail').length;
    a.warn = a.findings.filter((f) => f.level === 'warn').length;
  }
  return out;
}

/* Cards: each is the tab of one area, with what it looks at and how it went */

function scoreRing(score) {
  const level = scoreLevel(score);
  return el('span', { className: `sa-ring ${level}`, style: `--p:${score}`, title: t('sa.scoreTitle', { n: score }) }, [el('strong', { textContent: String(score) })]);
}

function fillTabs(box, s, areas) {
  const keys = [...Object.keys(areas), ...(s.pages.length > 1 ? ['pages'] : [])];
  if (!keys.includes(ui.tab)) ui.tab = keys[0];
  const running = s.status === 'running';
  const cards = keys.map((key) => {
    const a = areas[key];
    let mark;
    let status;
    let level = 'none';
    if (key === 'pages') {
      mark = el('span', { className: 'sa-count' }, [el('strong', { textContent: String(s.pages.length) })]);
      status = t('sa.pagesDone', { n: s.pagesDone, total: s.pages.length });
    } else if (key === 'links') {
      const f = s.links.counts.fail;
      const w = s.links.counts.warn + s.links.anchors;
      level = !a.ready || (running && !f && !w) ? 'none' : f ? 'poor' : w ? 'fair' : 'good';
      mark = el('span', { className: `sa-count ${level}` }, [el('strong', { textContent: a.ready ? String(f || w) : '…' })]);
      status = level === 'none' ? t('sc.wait') : f || w ? t('sa.linksTodo', { f, w }) : t('sa.linksFine', { n: s.links.counts.ok + s.links.counts.info });
    } else {
      const score = running ? null : a.score;
      mark = score === null ? el('span', { className: 'sa-ring none' }, [el('strong', { textContent: running ? '…' : '–' })]) : scoreRing(score);
      level = score === null ? 'none' : scoreLevel(score);
      const todo = a.fail || a.warn ? t('sa.todo', { f: a.fail, w: a.warn }) : a.ready ? t('sa.fine') : running ? t('sc.wait') : t('sa.noResult');
      status = score === null ? todo : `${t(`sa.level.${level}`)} · ${todo}`;
    }
    return { key, level, mark, status };
  });
  const sig = JSON.stringify([cards.map((c) => [c.key, c.level, c.mark.textContent, c.status]), ui.tab, getLang()]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  const focused = box.contains(document.activeElement);
  box.replaceChildren(
    ...cards.map(({ key, level, mark, status }) =>
      el('button', { type: 'button', role: 'tab', className: `sa-tab ${key}`, ariaSelected: String(ui.tab === key), onclick: () => switchTab(key) }, [
        mark,
        el('span', { className: 'sa-tab-text' }, [el('strong', { textContent: t(`sc.tab.${key}`) }), el('span', { className: 'sa-ask', textContent: t(`sa.ask.${key}`) }), el('small', { textContent: status })]),
      ]),
    ),
  );
  if (focused) box.querySelector('[aria-selected="true"]')?.focus();
}

function switchTab(key) {
  ui.tab = key;
  ui.limit = LIST_LIMIT;
  drawResults();
}

/* "Fix first": the worst findings of all areas together */

const FIRST = 5;

function fillFirst(box, s, areas) {
  box.hidden = s.status === 'running' || !Object.values(areas).some((a) => a.ready);
  if (box.hidden) return;
  const all = Object.entries(areas).flatMap(([key, a]) => a.findings.map((f) => ({ ...f, area: key })));
  const fail = all.filter((f) => f.level === 'fail');
  const warn = all.filter((f) => f.level === 'warn');
  const first = [...fail, ...warn].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || (b.gain || (b.area === 'links' ? 99 : 0)) - (a.gain || (a.area === 'links' ? 99 : 0))).slice(0, FIRST);
  const level = fail.length ? 'fail' : warn.length ? 'warn' : 'pass';
  const sig = JSON.stringify([s.id, getLang(), first.map((f) => [f.area, f.id, f.count]), fail.length, warn.length]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.className = `sc-card sa-first ${level}`;
  box.replaceChildren(
    el('h3', { textContent: level === 'pass' ? t('sa.headFine') : t('sa.head', { f: fail.length, w: warn.length }) }),
    ...(first.length
      ? [
          el('p', { className: 'sc-note', textContent: t(fail.length + warn.length > FIRST ? 'sa.firstSome' : 'sa.firstAll', { n: FIRST }) }),
          el(
            'ol',
            {},
            first.map((f) =>
              el('li', {}, [
                el('button', { type: 'button', className: 'sa-first-row', onclick: () => jumpTo(f.area, f.id) }, [
                  el('span', { className: `sa-dot ${f.level}`, title: t(`sa.group.${f.level}`) }),
                  el('span', { className: 'sa-first-title', textContent: f.count > 1 ? `${f.title} (${f.count})` : f.title }),
                  el('small', { textContent: t(`sc.tab.${f.area}`) }),
                ]),
              ]),
            ),
          ),
        ]
      : [el('p', { className: 'sc-note', textContent: t('sa.fineNote') })]),
  );
}

/** Open the tab a finding is in and bring the finding into view. */
function jumpTo(area, id) {
  ui.filter = ui.page = '';
  switchTab(area);
  const row = [...view.body.querySelectorAll('.sa-find')].find((x) => x.dataset.id === id);
  if (!row) return;
  row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  row.classList.add('flash');
  row.focus({ preventScroll: true });
  setTimeout(() => row.classList.remove('flash'), 1800);
}

/* The open tab */

function fillTab(s, areas) {
  const { tools, body } = view;
  const filtered = ui.tab === 'pages' || (ui.tab === 'links' && (s.pages.length > 1 || s.links.problems.length > 10));
  tools.hidden = !filtered && hasScore(s, areas[ui.tab]); // the score has the note and the export then
  if (!filtered) {
    tools.dataset.tab = '';
    tools.replaceChildren(el('p', { className: 'sc-note', textContent: tabNote(s) }), exportLink(s));
  } else if (tools.dataset.tab !== ui.tab) {
    // Text filter (kept while results come in) + page filter.
    tools.dataset.tab = ui.tab;
    const input = el('input', { type: 'search', value: ui.filter, placeholder: t('sc.filterPh') });
    input.addEventListener('input', () => {
      ui.filter = input.value;
      ui.limit = LIST_LIMIT;
      drawResults();
    });
    const parts = [input];
    if (ui.tab === 'links' && s.pages.length > 1) {
      const page = el('select', { className: 'sc-page-filter', ariaLabel: t('sc.allPages') });
      page.addEventListener('change', () => {
        ui.page = page.value;
        drawResults();
      });
      parts.push(page);
    }
    tools.replaceChildren(...parts, exportLink(s));
  }
  const pageSel = tools.querySelector('.sc-page-filter');
  if (pageSel && pageSel.options.length !== s.pages.length + 1) {
    pageSel.replaceChildren(el('option', { value: '', textContent: t('sc.allPages') }), ...s.pages.map((p) => el('option', { value: String(p.u), textContent: pathOf(p.url), selected: String(p.u) === ui.page })));
  }
  // What the filter was set to from outside ("Fix first").
  const input = tools.querySelector('input');
  if (input && input.value !== ui.filter) input.value = ui.filter;
  if (pageSel && pageSel.value !== ui.page) pageSel.value = ui.page;
  body.replaceChildren(ui.tab === 'pages' ? pagesTab(s) : areaTab(s, ui.tab, areas[ui.tab]));
}

const hasScore = (s, area) => s.status !== 'running' && typeof area?.score === 'number';

function tabNote(s) {
  if (ui.tab === 'security') return s.pages.length > 1 ? t('sc.secSame') : '';
  if (ui.tab === 'seo') return t('sc.seoNote');
  if (ui.tab === 'a11y') return t('audit.a11ySub', { v: s.a11y.axeVersion });
  return '';
}

/** The CSV of the open tab (links.csv, security.csv, pages.csv): every row, not only what the filter shows. */
function exportLink(s) {
  const name = `${ui.tab}.csv`;
  return el('a', { className: 'btn small ghost sc-export', href: `/api/sitecheck/${s.id}/${name}`, textContent: t('sc.exportCsv'), title: t('sc.exportTitle', { name }), download: '' });
}

const matches = (text) => !ui.filter || text.toLowerCase().includes(ui.filter.trim().toLowerCase());

function more(total, shown) {
  if (total <= shown) return null;
  return el('button', {
    type: 'button',
    className: 'btn small sc-more',
    textContent: t('sc.showMore', { n: Math.min(LIST_LIMIT, total - shown) }),
    onclick: () => {
      ui.limit += LIST_LIMIT;
      view.sig.body = '';
      drawResults();
    },
  });
}

const SECURITY_VIEW = { label: (c) => t(`chk.sec.${c.id}`), value: (c) => secValue(c), example: (c, x) => (c.id === 'csp' ? t(`sec.note.${x}`) : c.id === 'cookies' ? `${x} (${t('chk.missing')})` : x), file: 'security.csv' };
const SEO_VIEW = { label: (c) => t(`chk.${c.id}`), value: (c) => checkValue(c), example: (c, x) => x, file: 'seo.csv' };

/** One area: its score, the findings under how urgent they are, and what is fine already. */
function areaTab(s, key, area) {
  if (!area.ready) return el('p', { className: 'sc-empty', textContent: s.status === 'running' ? t('sc.wait') : t('sa.noResult') });
  const out = [];
  if (hasScore(s, area)) {
    out.push(
      el('div', { className: 'sa-score' }, [
        scoreRing(area.score),
        el('div', {}, [
          el('strong', { textContent: t('sa.score', { n: area.score, level: t(`sa.level.${scoreLevel(area.score)}`) }) }),
          tabNote(s) ? el('p', { className: 'sc-note', textContent: tabNote(s) }) : null,
          el('details', {}, [el('summary', { textContent: t('sa.how') }), el('p', { className: 'sc-note', textContent: t(`sa.how.${key}`) })]),
        ]),
        exportLink(s),
      ]),
    );
  }
  let findings = area.findings;
  let cut = 0;
  if (key === 'links') ({ findings, cut } = filteredLinks(s, findings));
  if (key === 'security') out.push(headerBlock(s));
  if (!findings.length && area.findings.length) out.push(el('p', { className: 'sc-empty', textContent: t('sc.noMatch') }));
  else if (!findings.length) out.push(el('p', { className: s.status === 'running' ? 'sc-empty' : 'audit-ok', textContent: s.status === 'running' ? t('sc.wait') : t(`sa.none.${key}`) }));
  for (const level of LEVELS) {
    const group = findings.filter((f) => f.level === level);
    if (!group.length) continue;
    out.push(
      el('section', { className: `sa-group ${level}` }, [
        el('h4', {}, [el('span', { className: `sa-dot ${level}` }), t(`sa.group.${level}`), el('span', { className: 'count', textContent: String(group.length) })]),
        el('p', { className: 'sc-note', textContent: t(`sa.groupNote.${level}`) }),
        ...group.map((f) => findingCard(s, f)),
      ]),
    );
  }
  if (cut) out.push(more(cut, ui.limit));
  if (key === 'links') {
    if (s.links.counts.fail + s.links.counts.warn > s.links.problems.length) out.push(el('p', { className: 'modal-note', textContent: t('sc.moreProblems') }));
    const fine = s.links.counts.ok + s.links.counts.info;
    if (fine && area.findings.length) out.push(el('p', { className: 'audit-ok sa-rest', textContent: t('sa.linksFine', { n: fine }) }));
  }
  if (area.passed.length) {
    out.push(
      el('details', { className: 'sa-passed' }, [
        el('summary', {}, [el('span', { className: 'sa-dot pass' }), t('sa.passed', { n: area.passed.length })]),
        el('ul', {}, area.passed.map((p) => el('li', {}, [el('span', { textContent: p.label }), p.value ? el('small', { textContent: p.value }) : null, p.body || null]))),
      ]),
    );
  }
  return el('div', { className: 'sa-area' }, out.filter(Boolean));
}

/** The links the filter leaves, at most ui.limit in all; `cut`: how many there are when some are not drawn. */
function filteredLinks(s, findings) {
  const only = ui.page === '' ? null : Number(ui.page);
  let left = ui.limit;
  let total = 0;
  const out = [];
  for (const f of findings) {
    if (f.anchors) {
      const anchors = f.anchors.filter((u) => (only === null || u === only) && matches(s.pages[u].url));
      if (anchors.length) out.push({ ...f, anchors, count: anchors.reduce((n, u) => n + s.pages[u].links.anchors, 0) });
      continue;
    }
    const links = f.links.filter((l) => (only === null || l.pages.includes(only)) && matches(`${l.url} ${l.text || ''} ${l.finalUrl || ''}`));
    total += links.length;
    if (links.length && left > 0) out.push({ ...f, links: links.slice(0, left), count: links.length });
    left -= links.length;
  }
  return { findings: out, cut: total > ui.limit ? total : 0 };
}

/** One finding: what is wrong, why it matters, and what to do about it. */
function findingCard(s, f) {
  const many = s.pages.length > 1;
  const meta = [f.count > 1 && f.links ? t('sa.links', { n: f.count }) : '', many && f.pages ? t('sc.secOn', { n: f.pages, total: f.total }) : ''].filter(Boolean).join(' · ');
  const found = [f.value, ...(f.examples || [])].filter(Boolean);
  const body = typeof f.body === 'function' ? f.body() : f.body;
  const card = el('article', { className: `sa-find ${f.level}`, tabIndex: -1 }, [
    el('header', {}, [
      el('div', {}, [el('h5', { textContent: f.title }), f.sub ? el('small', { textContent: t('sa.check', { name: f.sub }) }) : null]),
      el('div', { className: 'sa-find-side' }, [
        f.gain ? el('span', { className: 'sa-gain', textContent: t('sa.gain', { n: f.gain }), title: t('sa.gainTitle', { n: f.gain }) }) : null,
        meta ? el('small', { textContent: meta }) : null,
        many && f.show ? el('button', { type: 'button', className: 'btn small ghost', textContent: t('sa.showPages'), onclick: f.show }) : null,
      ]),
    ]),
    el('dl', {}, [
      ...(found.length ? [el('dt', { textContent: t('sa.found') }), el('dd', { className: 'sa-found' }, found.length === 1 ? [found[0]] : [el('ul', {}, found.map((x) => el('li', { textContent: x })))])] : []),
      ...(f.key
        ? [
            el('dt', { textContent: t('sa.why') }),
            el('dd', { textContent: t(`adv.${f.key}.why`) }),
            el('dt', { className: 'sa-do', textContent: t('sa.do') }),
            el('dd', { className: 'sa-do' }, [
              el('p', {}, [t(`adv.${f.key}.fix`), f.learn ? ' ' : null, f.learn ? el('a', { href: f.learn, target: '_blank', rel: 'noopener', textContent: t('audit.learn') }) : null]),
              f.code ? codeBlock(f.code) : null,
            ]),
          ]
        : []),
    ]),
    f.links ? el('ul', { className: 'link-list' }, f.links.map((l) => linkRow(l, many ? { pages: (x) => linkPages(s, x) } : {}))) : null,
    f.anchors ? el('ul', { className: 'link-list' }, f.anchors.map((u) => el('li', { className: 'link-row' }, [el('div', { className: 'link-main' }, [pageLink(s, u), el('small', { className: 'link-pages', textContent: t('sa.links', { n: s.pages[u].links.anchors }) })])]))) : null,
    body || null,
  ]);
  card.dataset.id = f.id;
  return card;
}

const linkPages = (s, l) =>
  el('small', {
    className: 'link-pages',
    textContent: t('sc.onPages', { n: l.pageCount, list: l.pages.slice(0, 6).map((u) => pathOf(s.pages[u]?.url || '')).join(', ') + (l.pageCount > 6 ? ', …' : '') }),
  });

/** Lines to copy. Without https:// (a team server on the local network) browsers offer no clipboard: select by hand then. */
function codeBlock(text) {
  const copy =
    navigator.clipboard && window.isSecureContext
      ? el('button', { type: 'button', className: 'btn small', textContent: t('sa.copy'), onclick: () => navigator.clipboard.writeText(text).then(() => toast(t('sa.copied'), 'info'), (err) => toast(String(err))) })
      : null;
  return el('div', { className: 'sa-code' }, [el('pre', {}, [el('code', { textContent: text })]), copy]);
}

/** The missing security headers together, as settings for the server. */
function headerBlock(s) {
  const checks = s.security.checks.map((c) => ({ ...c.sample, id: c.id, level: levelOf(c) }));
  if (!headerSnippet(checks, ui.server)) return null;
  const slot = el('div');
  const choose = el('div', { className: 'sc-modes', role: 'group' });
  const fill = () => {
    choose.replaceChildren(
      ...[['apache', 'Apache (.htaccess)'], ['nginx', 'Nginx']].map(([id, label]) =>
        el('button', {
          type: 'button',
          textContent: label,
          ariaPressed: String(ui.server === id),
          onclick: () => {
            ui.server = id;
            fill();
          },
        }),
      ),
    );
    slot.replaceChildren(codeBlock(headerSnippet(checks, ui.server)));
  };
  fill();
  const box = el('details', { className: 'sa-headers', open: ui.headers }, [el('summary', { textContent: t('sa.headers') }), el('p', { className: 'sc-note', textContent: t('sa.headersNote') }), choose, slot]);
  box.addEventListener('toggle', () => (ui.headers = box.open));
  return box;
}

/** A page of the run as a link that opens its details. */
function pageLink(s, u, onBefore) {
  return el('a', {
    className: 'link-url',
    href: '#',
    textContent: s.pages[u]?.url || '',
    onclick: (e) => {
      e.preventDefault();
      onBefore?.();
      openPage(s, u);
    },
  });
}

function robotsText(r) {
  const n = (r.sitemaps || []).length;
  if (r.error) return t('sc.robotsError', { error: r.error });
  if (r.status === 404 || r.status === 410) return t('sc.robotsMissing', { status: r.status });
  if (r.status >= 500) return t('sc.robotsServer', { status: r.status });
  if (r.status >= 400) return t('sc.robotsHttp', { status: r.status });
  if (r.blocksAll) return t('sc.robotsAll');
  return t('sc.robotsOk', { rules: (r.text || '').split(/\r?\n/).filter((l) => /^\s*(dis)?allow\s*:/i.test(l)).length, maps: n });
}

const robotsFile = (r) => (r.text ? el('details', { className: 'sc-robots-text' }, [el('summary', { textContent: t('sc.robotsText') }), el('pre', { textContent: r.text + (r.truncated ? '\n…' : '') })]) : null);

/** The titles or descriptions more than one page uses, with those pages. */
function dupList(s, d) {
  const rows = d.groups.map((g) =>
    el('li', { className: 'link-row' }, [
      el('div', { className: 'link-main' }, [
        el('div', { className: 'link-what' }, [el('strong', { textContent: g.value }), el('small', { textContent: t('sc.dupPages', { n: g.pageCount }) })]),
        ...g.pages.map((u) => pageLink(s, u)),
        g.pageCount > g.pages.length ? el('small', { className: 'muted', textContent: t('audit.more', { n: g.pageCount - g.pages.length }) }) : null,
      ]),
    ]),
  );
  return el('div', {}, [
    el('ul', { className: 'link-list sc-dups' }, rows),
    d.total > d.groups.length ? el('p', { className: 'modal-note', textContent: t('sc.dupMore', { n: d.groups.length }) }) : null,
    el('p', { className: 'sc-note', textContent: t('sc.dupNote') }),
  ]);
}

/** Where one accessibility rule is broken, on one of the pages. */
function axeExample(s, r) {
  if (!r.sample) return null;
  return el('details', { className: 'sa-example' }, [
    el('summary', { textContent: s.pages.length > 1 ? t('sc.a11yExample', { url: pathOf(s.pages[r.sample.u]?.url || '') }) : t('sa.example') }),
    el(
      'ol',
      { className: 'audit-nodes' },
      r.sample.nodes.map((n) => el('li', {}, [el('div', { className: 'audit-node-head' }, [el('code', { textContent: n.target })]), el('pre', { textContent: n.html }), n.summary ? el('small', { textContent: n.summary }) : null])),
    ),
  ]);
}

function pageNote(p, s) {
  if (p.status === 'pending' || p.status === 'running' || p.status === 'cancelled') return t(`sc.page.${p.status}`);
  if (p.status === 'error') return t('sc.page.error', { error: p.error });
  if (p.sameAs !== undefined) return t('sc.page.same', { url: pathOf(s.pages[p.sameAs]?.url || '') });
  if (p.http >= 400) return t('sc.page.broken', { n: p.http });
  return p.warning === 'load_timeout' ? t('sc.page.timeout') : '';
}

function secChip(p) {
  const sec = p.security;
  if (!sec) return null;
  if (sec.state !== 'done') return el('span', { className: 'bchk-chip muted', textContent: sec.state === 'running' ? t('sc.wait') : '—' });
  if (sec.error) return el('span', { className: 'bchk-chip fail', textContent: netError(sec.error) });
  return el('span', { className: `bchk-chip ${sec.level}`, textContent: sec.fail || sec.warn ? t('sc.secShort', { f: sec.fail, w: sec.warn }) : t('sc.secOk') });
}

function linksChip(p) {
  const l = p.links;
  if (!l) return null;
  if (l.status === 'running') return el('span', { className: 'bchk-chip muted', textContent: `${l.done} / ${l.total}` });
  if (l.status !== 'done') return el('span', { className: 'bchk-chip muted', textContent: l.status === 'error' ? l.error : '—' });
  const f = l.counts.fail;
  const w = l.counts.warn + l.anchors;
  return el('span', { className: `bchk-chip ${f ? 'fail' : w ? 'warn' : 'pass'}`, textContent: f || w ? t('sc.linksShort', { f, w }) : t('sc.linksOk') });
}

function seoChip(p) {
  const seo = p.seo;
  if (!seo) return null;
  if (seo.state !== 'done') return el('span', { className: `bchk-chip ${seo.state === 'error' ? 'fail' : 'muted'}`, textContent: seo.state === 'error' ? t('sc.page.error', { error: seo.error }) : '—' });
  const chip = el('span', { className: `bchk-chip ${seo.level}`, textContent: seo.fail || seo.warn ? t('sc.secShort', { f: seo.fail, w: seo.warn }) : t('sc.secOk') });
  return seo.hidden ? [chip, ' ', el('span', { className: 'bchk-chip warn', textContent: t('sc.noindex'), title: t('sc.noindexTitle') })] : chip;
}

function a11yChip(p) {
  const a = p.a11y;
  if (!a) return null;
  if (a.state !== 'done') return el('span', { className: `bchk-chip ${a.state === 'error' ? 'fail' : 'muted'}`, textContent: a.state === 'error' ? t('sc.page.error', { error: a.error }) : '—' });
  if (!a.rules) return el('span', { className: 'bchk-chip pass', textContent: t('sc.secOk') });
  return el('span', { className: `bchk-chip ${a.worst === 'critical' || a.worst === 'serious' ? 'fail' : 'warn'}`, textContent: t('sc.a11yShort', { n: a.rules }), title: t(`impact.${a.worst}`) });
}

function pagesTab(s) {
  const rows = s.pages.filter((p) => matches(`${p.url} ${p.title || ''}`));
  if (!rows.length) return el('p', { className: 'sc-empty', textContent: t('sc.noMatch') });
  const head = el('tr', {}, [
    el('th', { textContent: t('sc.col.page') }),
    el('th', { className: 'num', textContent: t('sc.col.http') }),
    s.checks.security ? el('th', { textContent: t('sc.col.security') }) : null,
    s.checks.links ? el('th', { textContent: t('sc.col.links') }) : null,
    s.checks.seo ? el('th', { textContent: t('sc.col.seo') }) : null,
    s.checks.a11y ? el('th', { textContent: t('sc.col.a11y') }) : null,
    s.mode === 'crawl' ? el('th', { className: 'num', textContent: t('sc.col.depth'), title: t('sc.depthTitle') }) : null,
  ].filter(Boolean));
  const body = rows.slice(0, ui.limit).map((p) => {
    const note = pageNote(p, s);
    const tr = el('tr', {}, [
      el('td', { className: 'sc-url' }, [el('span', { textContent: p.url }), p.title ? el('small', { textContent: p.title }) : null, note ? el('small', { textContent: note }) : null]),
      el('td', { className: `num sc-http${p.http >= 400 ? ' bad' : ''}`, textContent: p.http ?? '' }),
      s.checks.security ? el('td', {}, [secChip(p)].filter(Boolean)) : null,
      s.checks.links ? el('td', {}, [linksChip(p)].filter(Boolean)) : null,
      s.checks.seo ? el('td', {}, [seoChip(p)].flat().filter(Boolean)) : null,
      s.checks.a11y ? el('td', {}, [a11yChip(p)].filter(Boolean)) : null,
      s.mode === 'crawl' ? el('td', { className: 'num', textContent: String(p.depth) }) : null,
    ].filter(Boolean));
    tr.addEventListener('click', () => openPage(s, p.u));
    return tr;
  });
  return el('div', {}, [el('table', { className: 'sc-table' }, [el('thead', {}, head), el('tbody', {}, body)]), more(rows.length, ui.limit)].filter(Boolean));
}

/* ---------- Details ---------- */

/** Everything about one page: how it loaded, its security checks, all its links. */
async function openPage(s, u) {
  const p = s.pages[u];
  const m = openModal({ title: `${t('sc.detail')} · ${pathOf(p.url)}`, className: 'audit-modal bchk-modal' });
  m.body.replaceChildren(el('p', { className: 'modal-note', textContent: t('sc.loading') }));
  let d;
  try {
    d = await api(`/sitecheck/${s.id}/page/${u}`);
  } catch (err) {
    m.body.replaceChildren(el('p', { className: 'audit-error', textContent: err.message }));
    return;
  }
  const out = [
    el('div', { className: 'sc-detail-meta' }, [
      el('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer', textContent: d.url }),
      d.title ? el('span', { textContent: t('sc.titleLine', { title: d.title }) }) : null,
      d.finalUrl && d.finalUrl !== d.url ? el('span', { textContent: t('sc.finalUrl', { url: d.finalUrl }) }) : null,
      d.fromUrl ? el('span', { textContent: t('sc.foundOn', { url: d.fromUrl }) }) : null,
      pageNote(d, s) ? el('span', { textContent: pageNote(d, s) }) : null,
    ]),
  ];
  if (d.security) {
    out.push(el('h4', { textContent: t('sc.tab.security') }));
    if (d.security.state !== 'done') out.push(el('p', { className: 'modal-note', textContent: d.security.state === 'running' ? t('sc.wait') : d.security.error || '—' }));
    else {
      out.push(securityHead(d.security));
      out.push(d.security.error ? el('p', { className: 'audit-error', textContent: t('sec.failed', { error: netError(d.security.error) }) }) : securityChecks(d.security.checks));
    }
  }
  if (d.links) {
    out.push(el('h4', { textContent: t('links.title') }));
    if (d.links.status !== 'done') out.push(el('p', { className: 'modal-note', textContent: d.links.status === 'running' ? t('links.running', d.links) : d.links.error || '—' }));
    else {
      const problems = d.links.links.filter((l) => l.level === 'fail' || l.level === 'warn' || l.level === 'info');
      const okRows = d.links.links.filter((l) => l.level === 'ok');
      out.push(el('p', { className: 'modal-note', textContent: t('links.summary', { total: d.links.total, fail: d.links.counts.fail, warn: d.links.counts.warn, info: d.links.counts.info }) }));
      if (problems.length) out.push(el('ul', { className: 'link-list' }, problems.map((l) => linkRow(l))));
      else out.push(el('p', { className: 'audit-ok', textContent: t('links.allGood') }));
      if (okRows.length) {
        const list = el('ul', { className: 'link-list', hidden: true }, okRows.map((l) => linkRow(l)));
        const toggle = el('button', { type: 'button', className: 'btn small ghost', textContent: t('links.showAll', { n: okRows.length }) });
        toggle.addEventListener('click', () => {
          list.hidden = !list.hidden;
          toggle.textContent = list.hidden ? t('links.showAll', { n: okRows.length }) : t('links.hideOk');
        });
        out.push(toggle, list);
      }
      if (d.links.anchors?.length) out.push(el('h5', { className: 'links-sub', textContent: t('links.anchors') }), el('ul', { className: 'link-list' }, anchorRows(d.links.anchors)));
      if (d.links.truncated) out.push(el('p', { className: 'modal-note', textContent: t('links.truncated', { max: 500 }) }));
    }
  }
  if (d.seo) {
    out.push(el('h4', { textContent: t('sc.tab.seo') }));
    if (d.seo.state !== 'done') out.push(el('p', { className: 'audit-error', textContent: t('sc.auditFailed', { error: d.seo.error || d.seo.state }) }));
    else out.push(el('div', { className: 'audit-checks' }, [...d.seo.checks].sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level]).map(checkView)));
  }
  if (d.a11y) {
    out.push(el('h4', { textContent: t('sc.tab.a11y') }));
    if (d.a11y.state !== 'done') out.push(el('p', { className: 'audit-error', textContent: t('sc.auditFailed', { error: d.a11y.error || d.a11y.state }) }));
    else {
      const vs = [...d.a11y.violations].sort((x, y) => IMPACT_ORDER[x.impact] - IMPACT_ORDER[y.impact] || y.count - x.count);
      out.push(...(vs.length ? vs.map((v) => violationView(null, v)) : [el('p', { className: 'audit-ok', textContent: t('audit.noViolations') })]));
      if (d.a11y.incomplete) out.push(el('p', { className: 'modal-note', textContent: t('audit.incomplete', { n: d.a11y.incomplete }) }));
    }
  }
  m.body.replaceChildren(...out.filter(Boolean));
}

/** The pages where one check is a problem (or info); each opens its details. */
function openCheckPages(s, c, us, view) {
  const level = (u) => (c.pages.fail?.includes(u) ? 'fail' : c.pages.warn?.includes(u) ? 'warn' : 'info');
  const shown = c.counts.fail || c.counts.warn ? c.counts.fail + c.counts.warn : c.counts.info;
  openPageList(s, { title: t('sc.pagesWith', { check: view.label(c) }), items: us.map((u) => ({ u, level: level(u) })), more: shown > us.length ? view.file : null });
}

/** A list of pages of the run with a level each; each opens its details. */
function openPageList(s, { title, items, more: file }) {
  const m = openModal({ title, className: 'audit-modal bchk-modal' });
  m.body.replaceChildren(
    el(
      'ul',
      { className: 'link-list' },
      items.map(({ u, level }) =>
        el('li', { className: `link-row ${level}` }, [el('span', { className: `lvl ${level}`, textContent: t(`level.${level}`) }), el('div', { className: 'link-main' }, [pageLink(s, u, () => m.close())])]),
      ),
    ),
    ...(file ? [el('p', { className: 'modal-note', textContent: t('sc.firstPages', { n: items.length, file }) })] : []),
  );
}
