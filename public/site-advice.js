/**
 * What to do about each finding of the Site Audit: why it matters, what to change, and a line to copy
 * where one helps. Texts (both languages) and the choice of text only, no DOM, so the unit tests can
 * import it; sitecheck.js draws it.
 */

/** key: [why (en), what to do (en), why (id), what to do (id)]; no braces, i18n.js fills those in */
const TEXTS = {
  /* Links */
  'link.not_found': [
    'Visitors land on an error page, and search engines lower their trust in pages with dead links.',
    'Change the link to the right address, or remove it. If the page was moved, add a 301 redirect from the old address to the new one.',
    'Pengunjung mendarat di halaman error, dan mesin pencari menurunkan kepercayaan pada halaman dengan link mati.',
    'Ganti link ke alamat yang benar, atau hapus. Bila halamannya pindah, tambahkan redirect 301 dari alamat lama ke yang baru.',
  ],
  'link.server_error': [
    'The server behind this address fails, so visitors see an error.',
    'Open the address once more. If it still fails, look in the error log of that server; when it is somebody else\'s site, replace the link.',
    'Server di alamat ini gagal menjawab, jadi pengunjung melihat error.',
    'Buka alamatnya sekali lagi. Bila tetap gagal, lihat error log server itu; bila itu situs pihak lain, ganti link-nya.',
  ],
  'link.client_error': [
    'The server refuses the request, so the link probably does not work for visitors either.',
    'Open the link in a browser. If it fails there too, correct the address or its parameters.',
    'Server menolak permintaannya, jadi kemungkinan link ini juga tidak bekerja untuk pengunjung.',
    'Buka link di browser. Bila di sana juga gagal, perbaiki alamat atau parameternya.',
  ],
  'link.staging': [
    'A staging or local address only works for the team. Visitors get an error, a password prompt, or unfinished content.',
    'Replace it with the address of the live site. In a CMS, search the content and the settings for the staging domain.',
    'Alamat staging atau lokal hanya bisa dibuka tim. Pengunjung mendapat error, permintaan password, atau konten yang belum jadi.',
    'Ganti dengan alamat situs live. Di CMS, cari domain staging di konten dan di pengaturan.',
  ],
  'link.network': [
    'The address did not answer at all: the domain may be gone or misspelled, or its server is off.',
    'Check the spelling of the domain and open it in a browser. If the site no longer exists, remove or replace the link.',
    'Alamat ini tidak menjawab sama sekali: domainnya mungkin sudah tidak ada atau salah ketik, atau servernya mati.',
    'Periksa ejaan domainnya dan buka di browser. Bila situsnya sudah tidak ada, hapus atau ganti link-nya.',
  ],
  'link.tls': [
    'The certificate of that site is not accepted, so browsers show a warning instead of the page.',
    'If the site is yours, install a valid certificate with its full chain. Otherwise link to another address.',
    'Sertifikat situs itu tidak diterima, jadi browser menampilkan peringatan, bukan halamannya.',
    'Bila situsnya milik Anda, pasang sertifikat valid lengkap dengan rantainya. Bila bukan, pakai alamat lain.',
  ],
  'link.timeout': [
    'No answer within 15 seconds. It can be slow only now, or not work at all.',
    'Open the link by hand. If it is always slow or empty, have the server checked or replace the link.',
    'Tidak ada jawaban dalam 15 detik. Bisa jadi hanya lambat saat ini, atau memang tidak bekerja.',
    'Buka link-nya sendiri. Bila selalu lambat atau kosong, minta servernya diperiksa atau ganti link-nya.',
  ],
  'link.forbidden': [
    'The page needs a login, or the site turns automatic checks away (LinkedIn and Instagram do). It may work fine for visitors.',
    'Open the link in a private window. If it opens there, nothing needs to change.',
    'Halamannya butuh login, atau situsnya menolak pengecekan otomatis (LinkedIn dan Instagram begitu). Untuk pengunjung bisa jadi normal.',
    'Buka link di jendela private. Bila terbuka di sana, tidak ada yang perlu diubah.',
  ],
  'link.rate_limited': [
    'The site received too many requests and paused this check. That says nothing about the link itself.',
    'Open the link by hand, or run the check again later.',
    'Situs itu menerima terlalu banyak permintaan dan menahan pengecekan ini. Ini tidak berarti link-nya rusak.',
    'Buka link-nya sendiri, atau ulangi pengecekan nanti.',
  ],
  'link.redirect_chain': [
    'The address is passed on two or more times, which makes the page open slower.',
    'Link straight to the final address, and let old addresses redirect to it in one step.',
    'Alamat ini dialihkan dua kali atau lebih, sehingga halaman lebih lambat terbuka.',
    'Tautkan langsung ke alamat akhirnya, dan buat alamat lama dialihkan ke sana dalam satu langkah.',
  ],
  'link.missing_anchor': [
    'A click does nothing: no element on the page has the id after the #.',
    'Give the section that id, or correct the link. Open a page to see which links these are.',
    'Klik tidak menghasilkan apa-apa: tidak ada elemen di halaman dengan id setelah tanda #.',
    'Beri id itu ke bagian yang dituju, atau perbaiki link-nya. Buka halamannya untuk melihat link yang mana.',
  ],

  /* Security headers */
  'sec.https': [
    'Without HTTPS anyone on the same network can read and change what visitors send, passwords included.',
    'Install a TLS certificate (Let\'s Encrypt is free) and redirect every http:// address to https://.',
    'Tanpa HTTPS, siapa pun di jaringan yang sama bisa membaca dan mengubah data pengunjung, termasuk password.',
    'Pasang sertifikat TLS (Let\'s Encrypt gratis) dan alihkan semua alamat http:// ke https://.',
  ],
  'sec.httpRedirect': [
    'Visitors who type the address without https:// stay on the unprotected version.',
    'Redirect all http:// addresses to https:// with status 301.',
    'Pengunjung yang mengetik alamat tanpa https:// tetap berada di versi yang tidak aman.',
    'Alihkan semua alamat http:// ke https:// dengan status 301.',
  ],
  'sec.httpRedirect.temporary': [
    'The redirect to https:// works, but it is marked temporary (302 or 307), so browsers and search engines keep asking for the old address.',
    'Change the status of the redirect to 301 (permanent).',
    'Pengalihan ke https:// sudah jalan, tapi ditandai sementara (302 atau 307), jadi browser dan mesin pencari terus memakai alamat lama.',
    'Ubah status pengalihannya menjadi 301 (permanen).',
  ],
  'sec.httpRedirect.closed': [
    'The http:// address does not answer. That is safe, but visitors who type the address without https:// may see an error.',
    'If you can, let port 80 answer with a 301 redirect to https://.',
    'Alamat http:// tidak menjawab. Ini aman, tapi pengunjung yang mengetik alamat tanpa https:// bisa melihat error.',
    'Bila bisa, buat port 80 menjawab dengan redirect 301 ke https://.',
  ],
  'sec.tls': [
    'Browsers do not accept this certificate and show a full-page warning instead of the site.',
    'Install a valid certificate for exactly this domain, together with the intermediate certificates (the full chain).',
    'Browser tidak menerima sertifikat ini dan menampilkan peringatan satu layar penuh, bukan situsnya.',
    'Pasang sertifikat valid untuk domain ini, lengkap dengan sertifikat intermediate (full chain).',
  ],
  'sec.tls.expired': [
    'The certificate has expired: browsers show a full-page warning instead of the site.',
    'Renew the certificate now and turn on automatic renewal.',
    'Sertifikatnya sudah kedaluwarsa: browser menampilkan peringatan satu layar penuh, bukan situsnya.',
    'Perbarui sertifikatnya sekarang dan nyalakan perpanjangan otomatis.',
  ],
  'sec.tls.soon': [
    'The certificate ends within three weeks. After that browsers block the site with a warning.',
    'Renew it, and check that automatic renewal works.',
    'Sertifikat berakhir dalam tiga minggu. Setelah itu browser memblokir situs dengan peringatan.',
    'Perpanjang sertifikatnya, dan pastikan perpanjangan otomatis berfungsi.',
  ],
  'sec.tls.old': [
    'The connection uses an old TLS version with known weaknesses.',
    'Turn on TLS 1.2 and 1.3 on the server and turn the older versions off.',
    'Koneksinya memakai versi TLS lama yang kelemahannya sudah diketahui.',
    'Aktifkan TLS 1.2 dan 1.3 di server, dan matikan versi yang lebih lama.',
  ],
  'sec.hsts': [
    'Without it, a visit can start over http:// first, and on public Wi-Fi that moment can be intercepted.',
    'Add this header once the whole site works over https://. Browsers then use https:// only, for a year.',
    'Tanpa ini, kunjungan bisa diawali lewat http://, dan di Wi-Fi publik momen itu bisa disadap.',
    'Tambahkan header ini setelah seluruh situs berjalan di https://. Browser lalu hanya memakai https:// selama setahun.',
  ],
  'sec.hsts.short': [
    'The header is there, but browsers forget it too soon.',
    'Raise max-age to at least 180 days; a year (31536000 seconds) is usual.',
    'Header-nya sudah ada, tapi browser terlalu cepat melupakannya.',
    'Naikkan max-age menjadi minimal 180 hari; umumnya setahun (31536000 detik).',
  ],
  'sec.csp': [
    'This header tells the browser which scripts may run. Without it, a script that somebody smuggles in (XSS) runs freely.',
    'Start with Report-Only, which blocks nothing. Add the domains the site really uses (analytics, fonts, video), then rename the header to Content-Security-Policy.',
    'Header ini memberi tahu browser script mana yang boleh jalan. Tanpa ini, script yang diselundupkan orang (XSS) bebas berjalan.',
    'Mulai dengan Report-Only, yang belum memblokir apa pun. Tambahkan domain yang memang dipakai situs (analytics, font, video), lalu ganti nama header-nya menjadi Content-Security-Policy.',
  ],
  'sec.csp.report_only': [
    'The policy is only being tried out: browsers report what breaks it but block nothing.',
    'When the reports are clean, send the same policy as Content-Security-Policy.',
    'Aturannya baru dicoba: browser melaporkan pelanggaran tapi tidak memblokir apa pun.',
    'Bila laporannya sudah bersih, kirim aturan yang sama sebagai Content-Security-Policy.',
  ],
  'sec.csp.no_script_src': [
    'There is a policy, but it says nothing about scripts, so a smuggled-in script (XSS) can still run.',
    'Add default-src and script-src to the policy. Try it as Report-Only next to the current header first, with the domains the site really uses.',
    'Aturannya ada, tapi tidak mengatur script, jadi script selundupan (XSS) tetap bisa jalan.',
    'Tambahkan default-src dan script-src ke aturannya. Coba dulu sebagai Report-Only di samping header yang sekarang, dengan domain yang memang dipakai situs.',
  ],
  'sec.csp.unsafe': [
    'The policy allows inline scripts, eval() or scripts from any address, and those are exactly the ways an attack (XSS) gets in.',
    'Name the domains scripts may come from, and give inline scripts a nonce or move them to files. Then remove unsafe-inline, unsafe-eval and the wildcard.',
    'Aturannya mengizinkan script inline, eval(), atau script dari alamat mana pun, padahal itulah jalan masuk serangan (XSS).',
    'Sebutkan domain asal script, dan beri nonce pada script inline atau pindahkan ke file. Setelah itu hapus unsafe-inline, unsafe-eval, dan wildcard.',
  ],
  'sec.frame': [
    'Another site can show this page in an invisible frame and make visitors click on things without knowing (clickjacking).',
    'Add this header. If a partner has to embed the page, use frame-ancestors in Content-Security-Policy with their domain instead.',
    'Situs lain bisa menampilkan halaman ini di frame tak terlihat dan membuat pengunjung mengklik tanpa sadar (clickjacking).',
    'Tambahkan header ini. Bila ada mitra yang harus menyematkan halaman ini, pakai frame-ancestors di Content-Security-Policy dengan domain mereka.',
  ],
  'sec.nosniff': [
    'Without it, a browser may guess the type of a file and run an uploaded file as a script.',
    'Add this header for every file. It is safe as long as the server sends the right Content-Type.',
    'Tanpa ini, browser bisa menebak jenis file dan menjalankan file unggahan sebagai script.',
    'Tambahkan header ini untuk semua file. Aman selama server mengirim Content-Type yang benar.',
  ],
  'sec.referrer': [
    'Browsers already use a good setting when it is missing. Sending it makes sure old browsers do the same.',
    'Add this header: other sites then only see your domain, not the full address of the page.',
    'Bila tidak ada, browser sudah memakai pengaturan yang baik. Header ini memastikan browser lama juga begitu.',
    'Tambahkan header ini: situs lain hanya melihat domain Anda, bukan alamat lengkap halamannya.',
  ],
  'sec.referrer.weak': [
    'Other sites receive the full address of the page, including anything private in it, such as a reset link.',
    'Change the value to the one below.',
    'Situs lain menerima alamat lengkap halaman, termasuk bagian yang rahasia, misalnya link reset password.',
    'Ganti nilainya menjadi seperti di bawah.',
  ],
  'sec.permissions': [
    'It switches off browser features the site does not use, so a foreign script cannot ask for the camera or the location.',
    'Add this header, and leave out the features the site does use.',
    'Header ini mematikan fitur browser yang tidak dipakai situs, jadi script asing tidak bisa meminta kamera atau lokasi.',
    'Tambahkan header ini, dan hapus dari daftar fitur yang memang dipakai situs.',
  ],
  'sec.cookies': [
    'Secure keeps a cookie off http://, HttpOnly hides it from scripts, and SameSite stops other sites from using it. A stolen session cookie is a stolen login.',
    'Set the missing flags where the cookie is made: the framework, the CMS or the server. Cookies that a script has to read cannot have HttpOnly.',
    'Secure mencegah cookie lewat http://, HttpOnly menyembunyikannya dari script, dan SameSite mencegah situs lain memakainya. Cookie sesi yang dicuri berarti login yang dicuri.',
    'Pasang flag yang kurang di tempat cookie dibuat: framework, CMS, atau server. Cookie yang harus dibaca script tidak bisa memakai HttpOnly.',
  ],
  'sec.leak': [
    'The version number tells attackers which known weaknesses to try. A server name without a number is harmless.',
    'Hide the version, and keep the software itself up to date.',
    'Nomor versi memberi tahu penyerang kelemahan mana yang bisa dicoba. Nama server tanpa nomor tidak berbahaya.',
    'Sembunyikan versinya, dan tetap perbarui software-nya.',
  ],
  'sec.cors': [
    'Any website may read the answers of this address. That is fine for public files, not for pages with personal data.',
    'If the content is not meant for everybody, name the sites that may read it.',
    'Situs mana pun boleh membaca jawaban alamat ini. Tidak masalah untuk file publik, tapi tidak untuk halaman berisi data pribadi.',
    'Bila isinya tidak untuk semua orang, sebutkan situs yang boleh membacanya.',
  ],
  'sec.cors.credentials': [
    'The server allows every site together with logins. Browsers refuse this combination, so it is a mistake in the settings.',
    'Name the sites that may use the logins of your visitors, and never use * together with credentials.',
    'Server mengizinkan semua situs sekaligus dengan login. Browser menolak kombinasi ini, jadi ini pengaturan yang salah.',
    'Sebutkan situs yang boleh memakai login pengunjung, dan jangan pernah memakai * bersama credentials.',
  ],

  /* SEO & content */
  'seo.title': [
    'The title is the blue line in search results and the text on the browser tab. Without it Google makes one up.',
    'Give every page its own title of 10 to 60 characters, the subject first and the brand last.',
    'Judul adalah baris biru di hasil pencarian dan teks di tab browser. Tanpa judul, Google membuatnya sendiri.',
    'Beri tiap halaman judul sendiri sepanjang 10 sampai 60 karakter, topiknya di depan dan nama brand di belakang.',
  ],
  'seo.title.length': [
    'A very short title says too little; a long one is cut off in search results.',
    'Rewrite it to 10 to 60 characters, with the most important words first.',
    'Judul yang terlalu pendek kurang menjelaskan; yang terlalu panjang terpotong di hasil pencarian.',
    'Tulis ulang menjadi 10 sampai 60 karakter, dengan kata terpenting di depan.',
  ],
  'seo.description': [
    'This is the text below the title in search results. Without it Google picks a random sentence, and fewer people click.',
    'Write one or two sentences of 50 to 160 characters that say what the visitor finds here.',
    'Ini teks di bawah judul di hasil pencarian. Tanpa ini Google mengambil kalimat sembarang, dan lebih sedikit orang yang mengklik.',
    'Tulis satu atau dua kalimat, 50 sampai 160 karakter, tentang apa yang ditemukan pengunjung di halaman ini.',
  ],
  'seo.description.length': [
    'A short description leaves space unused; a long one is cut off in search results.',
    'Rewrite it to 50 to 160 characters.',
    'Deskripsi pendek menyia-nyiakan ruang; yang panjang terpotong di hasil pencarian.',
    'Tulis ulang menjadi 50 sampai 160 karakter.',
  ],
  'seo.h1': [
    'The H1 is the main heading. Search engines and screen readers use it to learn what the page is about.',
    'Make the main heading of the page an h1. If a logo or a picture stands there, put the heading in text.',
    'H1 adalah judul utama. Mesin pencari dan screen reader memakainya untuk mengetahui isi halaman.',
    'Jadikan judul utama halaman sebagai h1. Bila di situ ada logo atau gambar, tulis judulnya sebagai teks.',
  ],
  'seo.h1.many': [
    'With several H1 headings it is unclear what the page is mainly about.',
    'Keep one h1 for the main heading and turn the others into h2 or h3.',
    'Dengan beberapa H1, tidak jelas apa topik utama halaman ini.',
    'Sisakan satu h1 untuk judul utama dan ubah yang lain menjadi h2 atau h3.',
  ],
  'seo.lang': [
    'Screen readers choose their pronunciation by it, and browsers decide whether to offer a translation.',
    'Put the language of the page on the html tag: id for Indonesian, en for English.',
    'Screen reader memilih cara pengucapan dari sini, dan browser memutuskan apakah menawarkan terjemahan.',
    'Tulis bahasa halaman di tag html: id untuk Indonesia, en untuk Inggris.',
  ],
  'seo.canonical': [
    'The same page is often reachable at several addresses (with ?utm=…, with or without www). Without a canonical, search engines divide its value between them.',
    'Add a canonical tag with the one address that counts.',
    'Halaman yang sama sering bisa dibuka lewat beberapa alamat (dengan ?utm=…, dengan atau tanpa www). Tanpa canonical, mesin pencari membagi nilainya.',
    'Tambahkan tag canonical dengan satu alamat yang dianggap utama.',
  ],
  'seo.canonical.host': [
    'The canonical names another domain, so search engines show that one instead of this page.',
    'On a staging site that names the live domain this is right. On the live site, change it to its own domain.',
    'Canonical-nya menyebut domain lain, jadi mesin pencari menampilkan domain itu, bukan halaman ini.',
    'Di situs staging yang menyebut domain live, ini benar. Di situs live, ganti ke domainnya sendiri.',
  ],
  'seo.canonicalOther': [
    'The page says it is a copy of another page and will not appear in search results itself.',
    'Right for copies, such as filtered lists. If this page should be found, let the canonical point to itself.',
    'Halaman ini menyatakan diri sebagai salinan halaman lain, jadi tidak muncul sendiri di hasil pencarian.',
    'Benar untuk salinan, misalnya daftar yang disaring. Bila halaman ini harus ditemukan, arahkan canonical ke dirinya sendiri.',
  ],
  'seo.robots': [
    'noindex keeps the page out of search results.',
    'Right for staging, a thank-you page or a login. On a live page that should be found, remove noindex from the robots tag and from the X-Robots-Tag header.',
    'noindex membuat halaman tidak muncul di hasil pencarian.',
    'Benar untuk staging, halaman terima kasih, atau login. Di halaman live yang harus ditemukan, hapus noindex dari tag robots dan header X-Robots-Tag.',
  ],
  'seo.follow': [
    'nofollow tells search engines not to go on to the pages this one links to, so those are found later or not at all.',
    'On a live page, remove nofollow from the robots tag and from the X-Robots-Tag header. Without a robots tag the page already counts as index, follow.',
    'nofollow meminta mesin pencari tidak melanjutkan ke halaman yang ditautkan dari sini, jadi halaman itu lebih lambat ditemukan atau tidak sama sekali.',
    'Di halaman live, hapus nofollow dari tag robots dan header X-Robots-Tag. Tanpa tag robots pun halaman sudah dianggap index, follow.',
  ],
  'seo.robotsTxt': [
    'robots.txt forbids search engines to read this page.',
    'Right for staging and admin pages. Otherwise remove the Disallow line that is shown here.',
    'robots.txt melarang mesin pencari membaca halaman ini.',
    'Benar untuk staging dan halaman admin. Selain itu, hapus baris Disallow yang ditampilkan di sini.',
  ],
  'seo.stagingMeta': [
    'Search engines and social media are sent to the staging site, where visitors cannot come in.',
    'Set the address of the live site in the CMS or SEO plugin, so that these tags use it.',
    'Mesin pencari dan media sosial diarahkan ke situs staging, yang tidak bisa dibuka pengunjung.',
    'Atur alamat situs live di CMS atau plugin SEO, supaya tag ini memakainya.',
  ],
  'seo.og': [
    'These tags make the preview when somebody shares the page on WhatsApp, Facebook or LinkedIn. Without them the link looks bare.',
    'Add the missing tags. The picture works best at 1200 × 630 pixels, with a full https:// address.',
    'Tag ini membentuk pratinjau saat halaman dibagikan di WhatsApp, Facebook, atau LinkedIn. Tanpa ini, link-nya tampil polos.',
    'Tambahkan tag yang belum ada. Gambar paling baik berukuran 1200 × 630 piksel, dengan alamat https:// lengkap.',
  ],
  'seo.twitter': [
    'X uses the Open Graph tags when this one is missing, only with a smaller picture.',
    'Add it if links are often shared on X.',
    'X memakai tag Open Graph bila tag ini tidak ada, hanya gambarnya lebih kecil.',
    'Tambahkan bila link sering dibagikan di X.',
  ],
  'seo.hreflang': [
    'It tells search engines which language version to show to whom.',
    'Only needed when the site has more than one language. Then list every version on every page, its own included.',
    'Memberi tahu mesin pencari versi bahasa mana yang ditampilkan ke siapa.',
    'Hanya perlu bila situs punya lebih dari satu bahasa. Cantumkan semua versi di tiap halaman, termasuk versi itu sendiri.',
  ],
  'seo.imgAlt': [
    'Blind visitors do not learn what the picture shows, and Google Images cannot place it.',
    'Describe each picture in the alt text. For decoration only, use an empty alt.',
    'Pengunjung tunanetra tidak tahu isi gambarnya, dan Google Images tidak bisa mengenalinya.',
    'Jelaskan isi tiap gambar di teks alt. Untuk gambar hiasan, pakai alt kosong.',
  ],
  'seo.linkText': [
    'A screen reader only says "link", and search engines do not know what the target is about. These are often icons.',
    'Put text in the link, or an aria-label when it only has an icon.',
    'Screen reader hanya menyebut "link", dan mesin pencari tidak tahu tujuannya. Sering kali ini link berupa ikon.',
    'Beri teks di dalam link, atau aria-label bila isinya hanya ikon.',
  ],
  'seo.structuredData': [
    'With it Google can show extras, such as the logo, stars, prices or questions.',
    'Optional. Start with Organization on the home page, and Product, Article or FAQPage where they fit.',
    'Dengan ini Google bisa menampilkan tambahan seperti logo, bintang, harga, atau tanya jawab.',
    'Opsional. Mulai dengan Organization di halaman utama, lalu Product, Article, atau FAQPage di halaman yang sesuai.',
  ],
  'seo.structuredData.broken': [
    'The JSON-LD has a writing error, so search engines ignore it completely.',
    'Correct the JSON: often a comma, a quotation mark or an unfilled template is the cause. Check it with the Rich Results Test of Google.',
    'JSON-LD-nya salah tulis, jadi mesin pencari mengabaikannya sama sekali.',
    'Perbaiki JSON-nya: sering karena koma, tanda kutip, atau template yang belum terisi. Periksa dengan Rich Results Test dari Google.',
  ],
  'seo.favicon': [
    'The small icon on the tab, in bookmarks and in mobile search results is missing.',
    'Add an icon of at least 48 × 48 pixels.',
    'Ikon kecil di tab, bookmark, dan hasil pencarian di HP tidak ada.',
    'Tambahkan ikon berukuran minimal 48 × 48 piksel.',
  ],
  'seo.mixedContent': [
    'The page is https://, but loads files over http://. Browsers block those files or call the page not secure.',
    'Change the addresses to https://, and check that each file opens there.',
    'Halamannya https://, tapi memuat file lewat http://. Browser memblokir file itu atau menandai halaman tidak aman.',
    'Ganti alamatnya ke https://, dan pastikan tiap file bisa dibuka di sana.',
  ],
  'seo.viewport': [
    'Without this tag phones show the desktop page in miniature, and Google judges the page as not fit for mobile.',
    'Add the tag to the head of every page.',
    'Tanpa tag ini HP menampilkan halaman desktop yang dikecilkan, dan Google menilai halaman tidak ramah HP.',
    'Tambahkan tag ini di head semua halaman.',
  ],
  'seo.viewportZoom': [
    'Visitors with poor eyesight cannot enlarge the page.',
    'Remove user-scalable=no and maximum-scale from the tag.',
    'Pengunjung dengan penglihatan lemah tidak bisa memperbesar halaman.',
    'Hapus user-scalable=no dan maximum-scale dari tag ini.',
  ],
  'seo.dupTitle': [
    'Search engines cannot tell the pages apart and may show the wrong one, or only one of them.',
    'Give every page a title of its own. If the pages really are the same, let the copies point to the original with a canonical.',
    'Mesin pencari tidak bisa membedakan halamannya dan bisa menampilkan yang salah, atau hanya salah satunya.',
    'Beri tiap halaman judul sendiri. Bila halamannya memang sama, arahkan salinannya ke yang asli dengan canonical.',
  ],
  'seo.dupDescription': [
    'In search results all these pages look alike, so visitors do not know which one to choose.',
    'Write a description of its own for each page. Often the CMS fills in one standard text: change that setting.',
    'Di hasil pencarian semua halaman ini tampak sama, jadi pengunjung tidak tahu harus memilih yang mana.',
    'Tulis deskripsi sendiri untuk tiap halaman. Sering kali CMS mengisi satu teks standar: ubah pengaturan itu.',
  ],
  'seo.robotsfile.blocked': [
    'No page of this site may be read by search engines.',
    'Right for staging. Before the site goes live, change "Disallow: /" to the lines below.',
    'Tidak ada halaman di situs ini yang boleh dibaca mesin pencari.',
    'Benar untuk staging. Sebelum situs live, ubah "Disallow: /" menjadi baris di bawah.',
  ],
  'seo.robotsfile.missing': [
    'Search engines may then read everything, which is usually fine.',
    'Optional: add a robots.txt that names the sitemap, so new pages are found sooner.',
    'Mesin pencari lalu boleh membaca semuanya, dan biasanya itu tidak masalah.',
    'Opsional: tambahkan robots.txt yang mencantumkan sitemap, supaya halaman baru lebih cepat ditemukan.',
  ],
  'seo.robotsfile.broken': [
    'Search engines cannot read robots.txt. With a server error, Google stops reading the whole site.',
    'Make /robots.txt answer with status 200, or with 404 when there is none.',
    'Mesin pencari tidak bisa membaca robots.txt. Bila servernya error, Google berhenti membaca seluruh situs.',
    'Buat /robots.txt menjawab dengan status 200, atau 404 bila memang tidak ada.',
  ],
  'seo.robotsfile.noMap': [
    'robots.txt does not name a sitemap, so search engines find new pages later.',
    'Add a line with the address of the sitemap.',
    'robots.txt tidak mencantumkan sitemap, jadi mesin pencari lebih lambat menemukan halaman baru.',
    'Tambahkan satu baris berisi alamat sitemap.',
  ],
  'seo.sitemap.missing': [
    'A sitemap is the list of pages you want search engines to find. Without it they only find pages through links.',
    'Have the CMS or the framework make a sitemap.xml with all public pages, and name it in robots.txt with the line below.',
    'Sitemap adalah daftar halaman yang ingin ditemukan mesin pencari. Tanpa itu, halaman hanya ditemukan lewat link.',
    'Minta CMS atau framework membuat sitemap.xml berisi semua halaman publik, lalu cantumkan di robots.txt dengan baris di bawah.',
  ],
  'seo.sitemap.broken': [
    'Search engines cannot use a sitemap that does not open or is not valid XML.',
    'Open each address shown here. It should answer with status 200 and a sitemap; remove it from robots.txt or from the sitemap index if it is no longer used.',
    'Mesin pencari tidak bisa memakai sitemap yang tidak terbuka atau bukan XML yang benar.',
    'Buka tiap alamat yang ditampilkan di sini. Harusnya menjawab status 200 dan berisi sitemap; bila sudah tidak dipakai, hapus dari robots.txt atau dari sitemap index.',
  ],
  'seo.sitemap.empty': [
    'The sitemap opens, but there is no page in it.',
    'Check the sitemap settings of the CMS: often the page types are not switched on, or the list was never made again.',
    'Sitemap-nya terbuka, tetapi tidak ada satu pun halaman di dalamnya.',
    'Periksa pengaturan sitemap di CMS: sering kali jenis halamannya belum diaktifkan, atau daftarnya belum dibuat ulang.',
  ],
  'seo.sitemap.staging': [
    'The live site sends search engines to a staging or local address.',
    'Set the address of the live site in the settings the sitemap is made with (often APP_URL or SITE_URL), then make the sitemap again.',
    'Situs live mengarahkan mesin pencari ke alamat staging atau lokal.',
    'Isi alamat situs live di pengaturan yang dipakai untuk membuat sitemap (biasanya APP_URL atau SITE_URL), lalu buat ulang sitemap-nya.',
  ],
  'seo.sitemap.otherHost': [
    'Search engines normally skip addresses of another domain in a sitemap.',
    'List only pages of this domain. If the site moved, make the sitemap again with the new address.',
    'Mesin pencari biasanya melewati alamat domain lain di dalam sitemap.',
    'Cantumkan hanya halaman dari domain ini. Bila situsnya pindah domain, buat ulang sitemap dengan alamat baru.',
  ],
  'seo.sitemap.hidden': [
    'The sitemap asks search engines to visit these pages, while noindex or robots.txt keeps them out.',
    'Decide per page: remove it from the sitemap, or remove the noindex or the Disallow line.',
    'Sitemap meminta mesin pencari mengunjungi halaman ini, padahal noindex atau robots.txt melarangnya.',
    'Tentukan per halaman: keluarkan dari sitemap, atau hapus noindex atau baris Disallow-nya.',
  ],
  'seo.sitemap.absent': [
    'These pages were found through links but are not in the sitemap, so changes to them are noticed later.',
    'Add the pages that matter. Leaving out filter, search and thank-you pages is fine.',
    'Halaman ini ditemukan lewat link tetapi tidak ada di sitemap, jadi perubahannya lebih lambat diketahui mesin pencari.',
    'Tambahkan halaman yang penting. Halaman filter, pencarian, dan terima kasih boleh tidak dicantumkan.',
  ],

  /* Accessibility (axe rules) */
  'a11y.names': [
    'A screen reader only says "button", "link" or "field", so blind visitors cannot use it.',
    'Give it text. If it only shows an icon, add an aria-label that says what it does.',
    'Screen reader hanya menyebut "tombol", "link", atau "kolom", jadi pengunjung tunanetra tidak bisa memakainya.',
    'Beri teks. Bila isinya hanya ikon, tambahkan aria-label yang menyebut fungsinya.',
  ],
  'a11y.forms': [
    'Without a label visitors do not hear what to fill in, and clicking the label does not select the field.',
    'Connect a label to every field: the for of the label and the id of the field are the same. A placeholder is not a label.',
    'Tanpa label, pengunjung tidak mendengar apa yang harus diisi, dan klik pada label tidak memilih kolomnya.',
    'Hubungkan label ke tiap kolom: for di label sama dengan id di kolom. Placeholder bukan pengganti label.',
  ],
  'a11y.images': [
    'Blind visitors do not learn what the picture shows.',
    'Describe the picture in the alt text. For decoration only, use an empty alt.',
    'Pengunjung tunanetra tidak tahu isi gambarnya.',
    'Jelaskan isi gambar di teks alt. Untuk gambar hiasan, pakai alt kosong.',
  ],
  'a11y.contrast': [
    'The text stands out too little from its background, and is hard to read in sunlight or with poor eyesight.',
    'Make the text darker or the background lighter until the contrast is at least 4.5 : 1 (3 : 1 for large text).',
    'Teksnya kurang kontras dengan latar, dan sulit dibaca di bawah sinar matahari atau oleh orang dengan penglihatan lemah.',
    'Gelapkan teks atau terangkan latarnya sampai kontrasnya minimal 4,5 : 1 (3 : 1 untuk teks besar).',
  ],
  'a11y.headings': [
    'Screen reader users jump from heading to heading. A missing or skipped level makes them lose their way.',
    'Start with one h1, then h2 for the sections and h3 below them. Choose the level by structure, and the size with CSS.',
    'Pengguna screen reader melompat dari judul ke judul. Tingkat yang hilang atau terlewat membuat mereka tersesat.',
    'Mulai dengan satu h1, lalu h2 untuk tiap bagian dan h3 di bawahnya. Pilih tingkatnya dari struktur, dan ukurannya dengan CSS.',
  ],
  'a11y.landmarks': [
    'Screen reader users skip to the menu, the content or the footer with these areas. Content outside them is easily missed.',
    'Put the content in header, nav, main and footer, with exactly one main on each page.',
    'Pengguna screen reader melompat ke menu, isi, atau footer lewat area ini. Isi di luar area itu mudah terlewat.',
    'Letakkan isi halaman di dalam header, nav, main, dan footer, dengan tepat satu main di tiap halaman.',
  ],
  'a11y.page': [
    'Screen readers announce the page title and pick the pronunciation by its language.',
    'Give the page a title, and put the right language on the html tag.',
    'Screen reader membacakan judul halaman dan memilih cara pengucapan dari bahasanya.',
    'Beri halaman judul, dan tulis bahasa yang benar di tag html.',
  ],
  'a11y.zoom': [
    'Visitors with poor eyesight cannot enlarge the page.',
    'Remove user-scalable=no and maximum-scale from the viewport tag.',
    'Pengunjung dengan penglihatan lemah tidak bisa memperbesar halaman.',
    'Hapus user-scalable=no dan maximum-scale dari tag viewport.',
  ],
  'a11y.lists': [
    'Screen readers say how many items a list has. With the wrong structure that is lost.',
    'Put only li directly inside ul or ol, and every li inside such a list.',
    'Screen reader menyebut jumlah isi daftar. Dengan struktur yang salah, informasi itu hilang.',
    'Letakkan hanya li langsung di dalam ul atau ol, dan setiap li di dalam daftar seperti itu.',
  ],
  'a11y.aria': [
    'A wrong ARIA attribute tells screen readers something that is not true, which is worse than none.',
    'Use the ordinary HTML element where there is one (button, a, input). Otherwise correct the role or attribute named in the example.',
    'Atribut ARIA yang salah memberi tahu screen reader hal yang tidak benar, dan itu lebih buruk daripada tidak ada.',
    'Pakai elemen HTML biasa bila ada (button, a, input). Bila tidak, perbaiki role atau atribut yang disebut di contoh.',
  ],
  'a11y.keyboard': [
    'Visitors who use the keyboard cannot reach it, or reach it in an unexpected order.',
    'Go through the page with the Tab key. Everything you can click should get the focus, in reading order; avoid a tabindex above 0.',
    'Pengunjung yang memakai keyboard tidak bisa menjangkaunya, atau urutannya tidak terduga.',
    'Telusuri halaman dengan tombol Tab. Semua yang bisa diklik harus mendapat fokus sesuai urutan baca; hindari tabindex di atas 0.',
  ],
  'a11y.target': [
    'Small buttons close together are hard to hit on a phone.',
    'Make them at least 24 × 24 pixels, or leave more space between them.',
    'Tombol kecil yang berdekatan sulit ditekan di HP.',
    'Buat ukurannya minimal 24 × 24 piksel, atau beri jarak lebih di antaranya.',
  ],
  'a11y.media': [
    'Deaf visitors miss what is said, and sound that starts by itself drowns out a screen reader.',
    'Add captions to videos, and do not let sound start by itself.',
    'Pengunjung tuli kehilangan isi ucapannya, dan suara yang menyala sendiri menutupi screen reader.',
    'Tambahkan teks (caption) pada video, dan jangan biarkan suara menyala sendiri.',
  ],
  'a11y.other': [
    'Part of the visitors cannot use or understand this element.',
    'See the example below for the element it is about, and "How to fix" for the solution step by step.',
    'Sebagian pengunjung tidak bisa memakai atau memahami elemen ini.',
    'Lihat contoh di bawah untuk elemennya, dan "Cara memperbaiki" untuk solusinya langkah demi langkah.',
  ],
};

/** key: the finding in a few words, as a problem [en, id] */
const TITLES = {
  'link.not_found': ['Page or file not found', 'Halaman atau file tidak ditemukan'],
  'link.server_error': ['The server behind the link fails', 'Server yang dituju error'],
  'link.client_error': ['The link is refused', 'Link ditolak server'],
  'link.staging': ['Link to a staging or local address', 'Link ke alamat staging atau lokal'],
  'link.network': ['The address does not answer', 'Alamat tidak menjawab'],
  'link.tls': ['The certificate of the linked site is not valid', 'Sertifikat situs yang dituju tidak valid'],
  'link.timeout': ['The link answers too slowly', 'Link terlalu lama menjawab'],
  'link.forbidden': ['Cannot be checked automatically', 'Tidak bisa dicek otomatis'],
  'link.rate_limited': ['The other site paused this check', 'Situs lain menahan pengecekan ini'],
  'link.redirect_chain': ['Passed on two or more times', 'Dialihkan dua kali atau lebih'],
  'link.missing_anchor': ['Link to a section that does not exist', 'Link ke bagian halaman yang tidak ada'],
  'sec.https': ['The page is not served over HTTPS', 'Halaman tidak memakai HTTPS'],
  'sec.httpRedirect': ['http:// is not redirected to https://', 'http:// tidak dialihkan ke https://'],
  'sec.httpRedirect.temporary': ['The redirect to https:// is only temporary', 'Pengalihan ke https:// hanya sementara'],
  'sec.httpRedirect.closed': ['The http:// address does not answer', 'Alamat http:// tidak menjawab'],
  'sec.tls': ['The certificate is not valid', 'Sertifikat tidak valid'],
  'sec.tls.expired': ['The certificate has expired', 'Sertifikat sudah kedaluwarsa'],
  'sec.tls.soon': ['The certificate expires soon', 'Sertifikat segera kedaluwarsa'],
  'sec.tls.old': ['An old TLS version is used', 'Memakai versi TLS lama'],
  'sec.hsts': ['Browsers are not told to always use HTTPS', 'Browser tidak diminta selalu memakai HTTPS'],
  'sec.hsts.short': ['"Always use HTTPS" lasts too short', 'Masa "selalu pakai HTTPS" terlalu pendek'],
  'sec.csp': ['No rule for which scripts may run', 'Belum ada aturan script yang boleh jalan'],
  'sec.csp.report_only': ['The script rules only report, they do not block', 'Aturan script baru melaporkan, belum memblokir'],
  'sec.csp.no_script_src': ['The policy does not limit scripts', 'Aturan yang ada tidak membatasi script'],
  'sec.csp.unsafe': ['The script rules are too loose', 'Aturan script terlalu longgar'],
  'sec.frame': ['Other sites can show this page in a frame', 'Situs lain bisa menampilkan halaman ini di frame'],
  'sec.nosniff': ['Browsers may guess file types', 'Browser boleh menebak jenis file'],
  'sec.referrer': ['No rule for what other sites see of the address', 'Belum ada aturan alamat yang terlihat situs lain'],
  'sec.referrer.weak': ['Other sites see the full page address', 'Situs lain melihat alamat lengkap halaman'],
  'sec.permissions': ['Camera, microphone and location are not switched off', 'Kamera, mikrofon, dan lokasi tidak dimatikan'],
  'sec.cookies': ['Cookies miss protection', 'Cookie kurang terlindungi'],
  'sec.leak': ['The headers give away the software used', 'Header membocorkan software yang dipakai'],
  'sec.cors': ['Every website may read this address', 'Semua situs boleh membaca alamat ini'],
  'sec.cors.credentials': ['Every website is allowed, logins included', 'Semua situs diizinkan, termasuk dengan login'],
  'seo.title': ['The page has no title', 'Halaman tidak punya judul'],
  'seo.title.length': ['The title is too short or too long', 'Judul terlalu pendek atau terlalu panjang'],
  'seo.description': ['The meta description is missing', 'Meta description belum ada'],
  'seo.description.length': ['The meta description is too short or too long', 'Meta description terlalu pendek atau terlalu panjang'],
  'seo.h1': ['The main heading (H1) is missing', 'Judul utama (H1) belum ada'],
  'seo.h1.many': ['More than one main heading (H1)', 'Judul utama (H1) lebih dari satu'],
  'seo.lang': ['The language of the page is not set', 'Bahasa halaman belum diatur'],
  'seo.canonical': ['The main address (canonical) is not set', 'Alamat utama (canonical) belum diatur'],
  'seo.canonical.host': ['The canonical names another domain', 'Canonical menyebut domain lain'],
  'seo.canonicalOther': ['The canonical points to another page', 'Canonical menunjuk ke halaman lain'],
  'seo.robots': ['Hidden from search engines (noindex)', 'Disembunyikan dari mesin pencari (noindex)'],
  'seo.follow': ['Search engines may not follow the links (nofollow)', 'Mesin pencari dilarang mengikuti link (nofollow)'],
  'seo.robotsTxt': ['Blocked by robots.txt', 'Diblokir robots.txt'],
  'seo.stagingMeta': ['Staging address left in the page tags', 'Alamat staging tertinggal di tag halaman'],
  'seo.og': ['No full preview when the link is shared', 'Pratinjau saat link dibagikan belum lengkap'],
  'seo.twitter': ['No preview card for X', 'Belum ada kartu pratinjau untuk X'],
  'seo.hreflang': ['No language versions listed', 'Versi bahasa tidak dicantumkan'],
  'seo.imgAlt': ['Pictures without a description (alt)', 'Gambar tanpa keterangan (alt)'],
  'seo.linkText': ['Links without text', 'Link tanpa teks'],
  'seo.structuredData': ['No structured data', 'Belum ada data terstruktur'],
  'seo.structuredData.broken': ['The structured data has an error', 'Data terstruktur salah tulis'],
  'seo.favicon': ['The site icon (favicon) is missing', 'Ikon situs (favicon) belum ada'],
  'seo.mixedContent': ['Files loaded over http://', 'Ada file yang dimuat lewat http://'],
  'seo.viewport': ['Not set up for phone screens (viewport)', 'Belum diatur untuk layar HP (viewport)'],
  'seo.viewportZoom': ['Zooming is blocked on phones', 'Zoom diblokir di HP'],
  'seo.dupTitle': ['Pages share the same title', 'Beberapa halaman memakai judul yang sama'],
  'seo.dupDescription': ['Pages share the same meta description', 'Beberapa halaman memakai meta description yang sama'],
  'seo.robotsfile.blocked': ['robots.txt blocks the whole site', 'robots.txt memblokir seluruh situs'],
  'seo.robotsfile.missing': ['There is no robots.txt', 'Tidak ada robots.txt'],
  'seo.robotsfile.broken': ['robots.txt cannot be read', 'robots.txt tidak bisa dibaca'],
  'seo.robotsfile.noMap': ['robots.txt does not name a sitemap', 'robots.txt tidak mencantumkan sitemap'],
  'seo.sitemap.missing': ['There is no sitemap.xml', 'Tidak ada sitemap.xml'],
  'seo.sitemap.broken': ['A sitemap cannot be read', 'Ada sitemap yang tidak bisa dibaca'],
  'seo.sitemap.empty': ['The sitemap is empty', 'Sitemap kosong'],
  'seo.sitemap.staging': ['Staging address in the sitemap', 'Ada alamat staging di sitemap'],
  'seo.sitemap.otherHost': ['The sitemap lists another domain', 'Sitemap mencantumkan domain lain'],
  'seo.sitemap.hidden': ['The sitemap lists pages hidden from search engines', 'Sitemap berisi halaman yang disembunyikan dari mesin pencari'],
  'seo.sitemap.absent': ['Pages missing from the sitemap', 'Ada halaman yang belum masuk sitemap'],
  'a11y.names': ['Buttons or links without a name', 'Tombol atau link tanpa nama'],
  'a11y.forms': ['Form fields without a label', 'Kolom form tanpa label'],
  'a11y.images': ['Pictures without a good description', 'Gambar tanpa keterangan yang baik'],
  'a11y.contrast': ['Text is hard to tell from its surroundings', 'Teks sulit dibedakan dari sekitarnya'],
  'a11y.headings': ['The headings are not in order', 'Susunan judul tidak rapi'],
  'a11y.landmarks': ['The page areas are not marked well', 'Area halaman belum ditandai dengan baik'],
  'a11y.page': ['Page title or language is not right', 'Judul atau bahasa halaman belum benar'],
  'a11y.zoom': ['Zooming is limited on phones', 'Zoom dibatasi di HP'],
  'a11y.lists': ['Lists are built the wrong way', 'Daftar disusun dengan cara yang salah'],
  'a11y.aria': ['ARIA is used the wrong way', 'ARIA dipakai dengan cara yang salah'],
  'a11y.keyboard': ['Hard to use with the keyboard', 'Sulit dipakai dengan keyboard'],
  'a11y.target': ['Buttons are too small or too close together', 'Tombol terlalu kecil atau terlalu rapat'],
  'a11y.media': ['Video, sound or moving text is not accessible', 'Video, suara, atau teks bergerak tidak aksesibel'],
  'a11y.other': ['Another accessibility issue', 'Masalah aksesibilitas lain'],
};

const strings = (lang) =>
  Object.fromEntries(Object.entries(TEXTS).flatMap(([key, x]) => [[`adv.${key}.title`, TITLES[key]?.[lang]], [`adv.${key}.why`, x[2 * lang]], [`adv.${key}.fix`, x[2 * lang + 1]]]));
/** For addStrings (i18n.js): adv.<key>.title, .why and .fix. */
export const ADVICE_STRINGS = { en: strings(0), id: strings(1) };
export const ADVICE_KEYS = Object.keys(TEXTS);

/* ---------------- Links ---------------- */

const LINK_ORDER = ['staging', 'not_found', 'server_error', 'client_error', 'tls', 'network', 'timeout', 'forbidden', 'rate_limited', 'redirect_chain'];

/** The reason a problem link is listed under: the one that needs something done first. */
export function linkGroup(link) {
  const reasons = (link.reasons || []).map((r) => (LINK_ORDER.includes(r) ? r : r === 'redirect' ? null : /^[A-Z_]+$/.test(r) || /cert|tls/i.test(r) ? 'tls' : 'network')).filter(Boolean);
  return LINK_ORDER.find((r) => reasons.includes(r)) || 'client_error';
}

/** Problem links by reason: [{ id, level, links }], broken ones first. */
export function groupLinks(links) {
  const by = new Map();
  for (const l of links) {
    const id = linkGroup(l);
    if (!by.has(id)) by.set(id, { id, level: 'warn', links: [] });
    const g = by.get(id);
    g.links.push(l);
    if (l.level === 'fail') g.level = 'fail';
  }
  return [...by.values()].sort((a, b) => (a.level === b.level ? LINK_ORDER.indexOf(a.id) - LINK_ORDER.indexOf(b.id) : a.level === 'fail' ? -1 : 1));
}

/* ---------------- Security ---------------- */

const CSP_START = "default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'";
const HEADERS = {
  hsts: ['Strict-Transport-Security', 'max-age=31536000'],
  csp: ['Content-Security-Policy-Report-Only', CSP_START],
  frame: ['X-Frame-Options', 'SAMEORIGIN'],
  nosniff: ['X-Content-Type-Options', 'nosniff'],
  referrer: ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  permissions: ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
};
const headerLine = (id) => HEADERS[id].join(': ');

const leakCode = (examples) => {
  const all = examples.filter((x) => /\d/.test(x.split(': ')[1] || '')).join('\n');
  const lines = [];
  if (/php\//i.test(all)) lines.push('; php.ini', 'expose_php = Off');
  if (/nginx/i.test(all)) lines.push('# nginx', 'server_tokens off;');
  if (/apache/i.test(all)) lines.push('# Apache', 'ServerTokens Prod', 'ServerSignature Off');
  if (/aspnet-version/i.test(all)) lines.push('<!-- web.config -->', '<httpRuntime enableVersionHeader="false" />');
  return lines.join('\n') || null;
};

/** { key, code? } for one security check that is not fine; null for a check without advice. */
export function securityAdvice(c) {
  const notes = c.examples || [];
  switch (c.id) {
    case 'httpRedirect':
      return { key: c.level === 'fail' ? 'sec.httpRedirect' : c.level === 'warn' ? 'sec.httpRedirect.temporary' : 'sec.httpRedirect.closed' };
    case 'tls': {
      const v = c.value || {};
      if (v.error === 'CERT_HAS_EXPIRED' || (!v.error && v.daysLeft < 0)) return { key: 'sec.tls.expired' };
      if (v.error) return { key: 'sec.tls' };
      return { key: /^(SSLv3|TLSv1(\.1)?)$/.test(v.protocol || '') ? 'sec.tls.old' : 'sec.tls.soon' };
    }
    case 'hsts':
      return { key: c.value ? 'sec.hsts.short' : 'sec.hsts', code: headerLine('hsts') };
    case 'csp':
      if (notes.includes('report_only')) return { key: 'sec.csp.report_only' };
      if (notes.includes('no_script_src')) return { key: 'sec.csp.no_script_src', code: headerLine('csp') };
      return notes.length ? { key: 'sec.csp.unsafe' } : { key: 'sec.csp', code: headerLine('csp') };
    case 'referrer':
      return { key: c.value ? 'sec.referrer.weak' : 'sec.referrer', code: headerLine('referrer') };
    case 'frame':
    case 'nosniff':
    case 'permissions':
      return { key: `sec.${c.id}`, code: headerLine(c.id) };
    case 'cookies':
      return { key: 'sec.cookies', code: 'Set-Cookie: name=value; Path=/; Secure; HttpOnly; SameSite=Lax' };
    case 'leak':
      return { key: 'sec.leak', code: leakCode(notes) };
    case 'cors':
      return { key: c.level === 'fail' ? 'sec.cors.credentials' : 'sec.cors', code: 'Access-Control-Allow-Origin: https://www.example.com' };
    case 'https':
      return { key: 'sec.https' };
    default:
      return null;
  }
}

/** The missing headers among these checks, as lines for one server; null with fewer than two. */
export function headerSnippet(checks, server) {
  const ids = Object.keys(HEADERS).filter((id) => {
    const c = checks.find((x) => x.id === id);
    // A policy that is there already needs thought, not a second header.
    return c && c.level !== 'pass' && (id !== 'csp' || !c.value || (c.examples || []).includes('no_script_src'));
  });
  if (ids.length < 2) return null;
  return ids.map((id) => (server === 'apache' ? `Header always set ${HEADERS[id][0]} "${HEADERS[id][1]}"` : `add_header ${HEADERS[id][0]} "${HEADERS[id][1]}" always;`)).join('\n');
}

/* ---------------- SEO & content ---------------- */

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const cleanUrl = (url) => {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return 'https://www.example.com/';
  }
};

/** { key, code? } for one SEO check that is not fine. `page`: { url, title } of the page it was seen on. */
export function seoAdvice(c, page = {}) {
  const url = attr(cleanUrl(page.url));
  switch (c.id) {
    case 'title':
      return c.value ? { key: 'seo.title.length' } : { key: 'seo.title', code: '<title>…</title>' };
    case 'description':
      return c.value ? { key: 'seo.description.length' } : { key: 'seo.description', code: '<meta name="description" content="…">' };
    case 'h1':
      return c.value > 1 ? { key: 'seo.h1.many' } : { key: 'seo.h1', code: '<h1>…</h1>' };
    case 'lang':
      return { key: 'seo.lang', code: '<html lang="id">' };
    case 'canonical':
      return c.value ? { key: 'seo.canonical.host' } : { key: 'seo.canonical', code: `<link rel="canonical" href="${url}">` };
    case 'og': {
      const values = { 'og:title': page.title ? attr(page.title) : '…', 'og:url': url, 'og:image': 'https://…/share.jpg' };
      const missing = c.examples?.length ? c.examples : ['og:title', 'og:description', 'og:image', 'og:url'];
      return { key: 'seo.og', code: missing.map((p) => `<meta property="${p}" content="${values[p] || '…'}">`).join('\n') };
    }
    case 'twitter':
      return { key: 'seo.twitter', code: '<meta name="twitter:card" content="summary_large_image">' };
    case 'hreflang':
      return { key: 'seo.hreflang', code: '<link rel="alternate" hreflang="id" href="https://…/id/">\n<link rel="alternate" hreflang="en" href="https://…/en/">' };
    case 'imgAlt':
      return { key: 'seo.imgAlt', code: '<img src="…" alt="…">' };
    case 'linkText':
      return { key: 'seo.linkText', code: '<a href="…" aria-label="…">' };
    case 'structuredData':
      return { key: c.level === 'fail' ? 'seo.structuredData.broken' : 'seo.structuredData' };
    case 'favicon':
      return { key: 'seo.favicon', code: '<link rel="icon" href="/favicon.png" sizes="48x48">' };
    case 'viewport':
    case 'viewportZoom':
      return { key: `seo.${c.id}`, code: '<meta name="viewport" content="width=device-width, initial-scale=1">' };
    default:
      return TEXTS[`seo.${c.id}`] ? { key: `seo.${c.id}` } : null;
  }
}

/** { level, key, code? } for a robots.txt (robotsReport in server/seo.js); key null when it is fine. */
export function robotsAdvice(r) {
  const map = `Sitemap: ${r.origin || 'https://www.example.com'}/sitemap.xml`;
  if (r.error || (r.status >= 400 && r.status !== 404 && r.status !== 410)) return { level: 'warn', key: 'seo.robotsfile.broken' };
  if (r.status === 404 || r.status === 410) return { level: 'info', key: 'seo.robotsfile.missing', code: `User-agent: *\nDisallow:\n\n${map}` };
  if (r.blocksAll) return { level: 'warn', key: 'seo.robotsfile.blocked', code: `User-agent: *\nDisallow:\n\n${map}` };
  if (!r.sitemaps?.length) return { level: 'info', key: 'seo.robotsfile.noMap', code: map };
  return { level: 'pass', key: null };
}

/** What is wrong with the sitemap of a site (sitemapReport in server/seo.js): [{ id, level, key, code? }], [] when it is fine. */
export function sitemapAdvice(r) {
  if (r.state === 'missing') return [{ id: 'missing', level: 'warn', key: 'seo.sitemap.missing', code: `Sitemap: ${r.origin}/sitemap.xml` }];
  const out = [];
  const add = (id, level) => out.push({ id, level, key: `seo.sitemap.${id}` });
  if (r.failedCount) add('broken', 'warn');
  if (r.state === 'found' && !r.urls && !r.partial) add('empty', 'warn');
  if (r.staging?.n) add('staging', 'fail');
  if (r.otherHost?.n) add('otherHost', 'warn');
  if (r.hidden?.total) add('hidden', 'warn');
  if (r.absent?.total) add('absent', 'info');
  return out;
}

/* ---------------- Accessibility ---------------- */

const A11Y = [
  ['forms', /^(label|label-title-only|select-name|autocomplete-valid|form-field-multiple-labels|aria-input-field-name|aria-toggle-field-name)$/],
  ['images', /^(image-alt|role-img-alt|svg-img-alt|input-image-alt|area-alt|object-alt|image-redundant-alt)$/],
  ['names', /^(button-name|link-name|input-button-name|summary-name|frame-title|aria-command-name|aria-dialog-name|aria-tooltip-name|aria-treeitem-name|aria-meter-name|aria-progressbar-name)$/],
  ['contrast', /^(color-contrast|color-contrast-enhanced|link-in-text-block)$/],
  ['headings', /heading/],
  ['landmarks', /^(region|bypass|skip-link)$|^landmark-/],
  ['page', /^(document-title|html-|valid-lang)/],
  ['zoom', /^meta-viewport/],
  ['lists', /^(list|listitem|definition-list|dlitem)$/],
  ['keyboard', /^(tabindex|scrollable-region-focusable|nested-interactive|focus-order-semantics|accesskeys|frame-focusable-content)$/],
  ['target', /^target-size$/],
  ['media', /^(video-caption|audio-caption|no-autoplay-audio|blink|marquee)$/],
  ['aria', /^aria-|^duplicate-id-aria$|^presentation-role-conflict$/],
];
const A11Y_CODE = {
  forms: '<label for="email">Email</label>\n<input id="email" type="email">',
  images: '<img src="…" alt="…">',
  zoom: '<meta name="viewport" content="width=device-width, initial-scale=1">',
};

/** { key, code? } for one axe rule. */
export function a11yAdvice(rule) {
  const group = A11Y.find(([, re]) => re.test(rule.id))?.[0] || 'other';
  return { key: `a11y.${group}`, code: A11Y_CODE[group] };
}

/** An axe impact as one of the levels of the other checks. */
export const impactLevel = (impact) => (impact === 'critical' || impact === 'serious' ? 'fail' : impact === 'minor' ? 'info' : 'warn');
