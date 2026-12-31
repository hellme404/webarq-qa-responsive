# WEBARQ QA · Responsive Live

Aplikasi internal QA WEBARQ untuk **real-time responsive testing** di simulator perangkat desktop, tablet dan mobile, terinspirasi dari fitur *Real Time Testing* TestMu AI (dulu LambdaTest).

Setiap perangkat adalah **browser sungguhan** (Chromium, WebKit/Safari atau Firefox via Playwright) yang berjalan di server. Layarnya di-stream langsung ke halaman, dan klik, tap, scroll serta ketikan dikirim balik ke perangkat tersebut.

## Brand

Tampilan mengikuti identitas brand [WEBARQ](https://webarq.com/):

- **Logo resmi** di `public/assets/`: `logo-webarq-white.svg` untuk header gelap, `logo-webarq.svg` versi berwarna, dan `favicon.svg` dari simbol W.
- **Font Plus Jakarta Sans**, disajikan lokal dari paket `@fontsource-variable/plus-jakarta-sans`, jadi tetap tampil di jaringan offline.
- **Warna:** navy (`#00123a` / `#002376`), biru logo `#0081C3`, aksen cyan `#34CDFE`, dan gradien signature `#00DC82 → #34CDFE → #0047E1`.

- **Mode gelap dan terang.** Tombol matahari/bulan di kanan atas mengganti mode. Pilihan disimpan di browser. Selama belum memilih, mode mengikuti setelan OS. Mode terang memakai logo berwarna, mode gelap memakai logo putih.

Warna brand berupa token `--wq-*` di bagian atas `public/styles.css`. Token UI didefinisikan di `:root` untuk mode gelap dan ditimpa di `:root[data-theme='light']` untuk mode terang.

## Modul

Aplikasi terdiri dari beberapa modul. Bilah paling atas berisi tab modul, dan di kanannya **Login**, bahasa (EN/ID), dan mode gelap/terang yang berlaku untuk semua modul. Tiap modul punya alamat sendiri, jadi bisa dibookmark atau dibagikan:

| Modul | Alamat | Isi |
|---|---|---|
| **Beranda** (*Home*) | `#/home` (default) | Halaman pertama: rekap semua modul. Lihat [Beranda](#beranda) |
| **Responsive Live** | `#/live` | Perangkat live, screenshot batch, perbandingan visual, audit per perangkat. Lihat [Fitur Responsive Live](#fitur-responsive-live) |
| **Audit Situs** (*Site Audit*) | `#/sitecheck` | Security header, broken link, SEO & konten, dan aksesibilitas satu halaman, daftar URL, sitemap, atau seluruh situs (crawl), tanpa membuka perangkat live. Lihat [Modul Audit Situs](#modul-audit-situs) |
| **Performa** | `#/perf` | Dua tab. **Lighthouse**: satu halaman, daftar halaman, atau sitemap, sebagai mobile dan/atau desktop, dengan batas skor dan perbandingan sebelum/sesudah deploy. **Load test**: banyak pengguna sekaligus ke satu situs, dengan form ala JMeter (pengguna, ramp-up, putaran, HTTP request; bisa dengan login, variabel, cek respons, dan data CSV) dan laporan lulus/gagal. Lihat [Modul Performa](#modul-performa) dan [Load test](#load-test) |
| **Tes Web** (*Web Tests*) | `#/webtest` | Rekam satu alur di website (login, form kontak, pesanan), lalu putar ulang di banyak perangkat dan browser sekaligus, dengan screenshot tiap langkah dan alasan gagalnya. Lihat [Modul Tes Web](#modul-tes-web) |
| **Aplikasi Mobile** (*Mobile App*) | `#/mobile` | Uji APK di HP virtual tanpa HP fisik (pilih versi Android dan ukuran layar, cek otomatis), atau uji di HP asli lewat adb: layar live, bukti bug, kondisi perangkat, performa, rekam dan putar ulang. Lihat [Modul Aplikasi Mobile](#modul-aplikasi-mobile) |
| **API Testing** | `#/api` | Kirim request ke API dan periksa jawabannya, dengan collection, environment, dan script ala Postman. Collection Postman bisa diimpor dan diekspor. Lihat [Modul API Testing](#modul-api-testing) |

Pindah modul tidak menutup perangkat live: perangkat tetap berjalan di latar belakang, dan pengecekan yang sedang berjalan tetap jalan di server (progresnya tampil sebagai badge di tab modul).

### Beranda

Halaman pertama yang terbuka, juga lewat logo WEBARQ atau ikon rumah. Isinya sama untuk semua tester:

- **Mulai cepat**: ketik satu alamat, lalu **Buka di perangkat**, **Audit Situs**, atau **Lighthouse**. Dua yang terakhir membuka formnya dengan alamat itu; belum ada yang berjalan sampai dimulai di sana.
- **Perlu ditindak**: hanya yang bermasalah di hasil **terbaru** tiap situs dan aplikasi, dari yang terparah. Klik untuk membuka hasilnya. Begitu pengecekan baru hasilnya baik, barisnya hilang sendiri.
- **Aktivitas terakhir**: yang sedang berjalan beserta progresnya, lalu 5 hasil terakhir.
- **Modul**: kondisi tiap modul dalam satu kalimat, sekaligus pintu masuknya. API Testing hanya menampilkan jumlah collection dan request, karena hasil **Jalankan** tidak disimpan di server.
- **Kesehatan per situs**: satu baris per situs (menurut host, tanpa `www.`), satu kolom per jenis cek. Tiap kotak memakai hasil terbaru yang memuat cek itu; arahkan kursor untuk melihat tanggal dan jumlah halamannya. **Belum diuji** membuka form cek tersebut. Skor Keamanan, SEO, dan Aksesibilitas sama dengan di Audit Situs; Lighthouse memakai skor performa halaman yang paling lambat; load test memakai p95.
- **Warna**: skor 90 ke atas baik, 50 sampai 89 perlu dicek, di bawah 50 bermasalah. Satu link rusak saja sudah bermasalah. Lighthouse juga perlu dicek bila ada batas yang dilewati atau skor yang turun. Load test mengikuti kriteria lulusnya.

Perangkat live baru menyala saat Responsive Live dibuka, jadi halaman pertama ringan.

### Riwayat hasil

Hasil batch screenshot, Audit Situs, Lighthouse modul Performa, load test, dan Tes Web **disimpan di disk server** begitu selesai, jadi tetap ada walau server restart (atau container di-rebuild) dan perbandingan sebelum/sesudah deploy bisa berjarak beberapa hari.

- **Lama simpan:** 30 hari (`HISTORY_DAYS`). Total ukurannya dibatasi 10 GB (`HISTORY_MAX_GB`); bila penuh, hasil paling lama dihapus lebih dulu. Hasil yang sedang dipakai sebagai pembanding oleh batch yang berjalan tidak pernah dihapus.
- **Daftar hasil sebelumnya** ada di tiap modul (**Batch sebelumnya** di dialog Batch, **Pengecekan / Pengukuran / Load test sebelumnya** di modul lain), terbaru di atas, dengan tanggal. Klik untuk membuka lagi beserta ekspor CSV dan ZIP-nya. Di bawah daftar tertulis lama simpan dan ruang disk yang terpakai.
- **Hapus:** tombol tempat sampah di tiap baris menghapus hasil itu dari server untuk semua tester, beserta file-nya (dengan konfirmasi).
- **Pembanding ikut tersimpan:** batch "sesudah" menyalin gambar "sebelum"-nya ke foldernya sendiri (hard link, tanpa tambahan ruang di kebanyakan disk), dan pengukuran Lighthouse menyimpan skor pembandingnya. Hasil pembanding boleh dihapus tanpa merusak perbandingan yang sudah jadi.
- **Unduh laporan (HTML)** di hasil Audit Situs, Lighthouse, dan load test: satu file berisi hasil lengkap dengan tampilan yang sama (klik satu baris untuk popup detailnya), untuk dikirim ke pemilik situs dan developer. Bisa dibuka tanpa alat ini dan tanpa internet; bahasanya mengikuti EN / ID. Laporan load test tidak memuat daftar request dan responsnya ([public/report-html.js](public/report-html.js)).
- **Tidak disimpan:** password staging, cookie login bersama, rahasia yang diisi saat menjalankan Tes Web, nilai header rahasia load test (`Authorization`, token, API key), dan file CSV data uji load test. Semua itu hanya dipakai selama pengecekan berjalan. Password, token, dan cookie sesi di body, header, dan request/respons load test disimpan sebagai `•••`.

## Fitur Responsive Live

- **Multi-perangkat sekaligus.** Desktop, tablet dan mobile tampil berdampingan dan live. Saat modul lain dibuka, perangkatnya tetap terbuka tetapi berhenti mengirim gambar dan animasinya ditahan, supaya tidak memakan CPU.
- **Preset perangkat akurat.** iPhone 15–17, iPhone SE, iPad Pro/Mini, Galaxy S24/A55/Fold/Flip/Tab, Pixel dan resolusi desktop umum. Setiap preset membawa user agent, ukuran viewport, device pixel ratio dan dukungan touch masing-masing.
- **Ukuran custom.** Untuk cek breakpoint (mis. 360 / 768 / 1024 / 1280).
- **Pilihan engine per perangkat.** Chromium (Chrome/Edge), WebKit (mendekati Safari) atau Firefox.
- **Engine, versi, dan identitas di header tiap perangkat**, misalnya `393×659 · @3x · WebKit 27.2 · UA iOS`.
  - **Engine + versi** adalah yang benar-benar merender halaman. Tulis ini di laporan bug.
  - **UA** adalah OS yang diklaim user agent. Ini emulasi, bukan perangkat asli.
  - Arahkan kursor ke baris itu untuk melihat penjelasan dan user agent lengkap.
  - Versi engine juga masuk ke nama file screenshot.
- **Panel Akurasi.** Tombol **Accuracy / Akurasi** di header menjelaskan isi panel:
  - apa yang bisa dipercaya dari hasil live,
  - apa yang berbeda dari perangkat asli (font sistem, toolbar dan `100vh`, safe area, keyboard, gestur, versi browser, codec video, hardware, performa),
  - kapan perlu cek di perangkat asli.
- **iPad: situs desktop atau mobile.** Seperti Safari di iPad asli, iPad defaultnya meminta situs desktop dan mengaku sebagai Mac. Tombol monitor/ponsel di header iPad mengganti ke situs mobile (mengaku sebagai iPad).
- **Interaksi live.**
  - Desktop: klik, hover, drag, scroll, keyboard dan paste.
  - Mobile/tablet: tap, drag untuk scroll, keyboard dan paste.
- **Sinkron navigasi.** URL bar, back/forward/reload dan klik link di satu perangkat ikut dijalankan di semua perangkat. Bisa dimatikan.
- **Sinkron scroll.** Dengan **Sync** dan **Scroll** aktif, scroll di satu perangkat membuat perangkat lain di halaman yang sama ikut ke konten yang sama. Posisinya dicocokkan lewat elemen (section) di atas layar, bukan sekadar persentase, jadi tetap pas walau layout desktop dan mobile beda tinggi. Hanya perangkat yang sedang di-scroll tester yang memimpin.
- **Kondisi pengunjung per perangkat** (ikon slider di header perangkat):
  - tampilan terang/gelap (`prefers-color-scheme`) dan kurangi animasi (`prefers-reduced-motion`);
  - jaringan: tanpa pembatasan, 4G cepat, 4G lambat, 3G lambat, offline;
  - CPU 4× atau 6× lebih lambat (HP kelas menengah / murah), khusus Chromium;
  - bahasa (`navigator.language` + header `Accept-Language`) dan zona waktu. Defaultnya pengunjung Indonesia: `id-ID` dan `Asia/Jakarta`.
  - Kondisi yang tidak biasa tampil sebagai chip di header perangkat (mis. "Gelap · 4G lambat · CPU 4×"). **Terapkan ke semua perangkat** juga menjadikannya default untuk perangkat baru dan screenshot batch, dan kondisinya ikut tercatat di laporan bug.
  - Di Chromium pembatasan jaringan dan CPU sama dengan DevTools. Di WebKit dan Firefox offline tepat, tapi kecepatan jaringan hanya perkiraan (lihat Keterbatasan) dan CPU tidak bisa diperlambat.
- **Rotasi** portrait/landscape.
- **Screenshot** viewport, satu halaman penuh, atau semua perangkat sekaligus. Nama file otomatis: `domain_perangkat_ukuran_waktu.png`.
- **Panel log.** Console error/warning dan network error (4xx, 5xx, request gagal) per perangkat, dengan badge jumlah error di tiap pane.
- **Screenshot batch.** Tombol **Batch** di header mengambil screenshot banyak halaman × banyak perangkat di latar belakang.
  - URL diketik satu per baris, atau dibaca dari `sitemap.xml` (termasuk sitemap index, `robots.txt` dan `.xml.gz`). Maksimal 200 URL dan 600 screenshot per batch.
  - Pilih perangkat (default: perangkat yang sedang terbuka), engine dan landscape per perangkat. Opsi: halaman penuh, scroll dulu untuk memuat gambar lazy, dan waktu tunggu tambahan.
  - Hasil tampil sebagai matriks (satu baris per URL, satu kolom per perangkat) dengan tanda HTTP 4xx/5xx, jumlah console error dan request gagal.
  - **Unduh ZIP** berisi PNG per folder perangkat, `index.html` (galeri) dan `summary.csv`. Batch tetap berjalan walau jendelanya ditutup, dan hasilnya disimpan di server (lihat [Riwayat hasil](#riwayat-hasil)): buka lagi lewat **Batch sebelumnya** di bawah form Batch.
  - Identitas perangkat sama persis dengan pane live (user agent, Client Hints, DPR), dan memakai login staging serta login bersama yang aktif.
  - **Perbandingan visual** (pilihan **Bandingkan**):
    - **Dengan situs lain (A vs B)**: path yang sama juga diambil di situs B (mis. staging vs production) dan dibandingkan per piksel. Semua halaman A diambil dulu, baru halaman B, jadi password staging tidak bolak-balik ganti.
    - **Dengan batch sebelumnya (sebelum / sesudah)**: jalankan batch sebelum deploy, lalu batch baru dengan pilihan ini, juga beberapa hari kemudian. Daftar pilihannya menampilkan situs dan tanggal tiap batch. URL dan perangkat yang sama dicocokkan.
    - Tiap sel matriks mendapat badge **Δ %** (hijau = tidak berubah, kuning < 2 %, merah ≥ 2 %; ↕ = tinggi halaman berbeda). Klik thumbnail untuk viewer: berdampingan (scroll bersama), slider, gambar perbedaan (merah = piksel berbeda), dan tombol lompat ke area yang berubah.
    - Animasi CSS dan kursor teks dimatikan saat capture supaya carousel atau kursor berkedip tidak terhitung sebagai perubahan. ZIP berisi juga folder `B_<situs>` / `before_<jam>` dan `diff/`, dan `summary.csv` mendapat kolom `diff_percent`.
- **Bar perangkat** (toggle **Bar perangkat** di header, default aktif): status bar, notch / Dynamic Island / lubang kamera, dan bar browser (Safari bawah di iPhone, Safari atas di iPad, Chrome atas + gesture bar di Android) digambar di sekitar layar.
  - Bar berada di luar area halaman, sama seperti di perangkat asli: viewport preset adalah area yang benar-benar didapat halaman. Status bar mengambil warna bagian atas halaman, seperti Safari dan Chrome.
  - Preset yang viewport-nya sama dengan layar penuh (iPad, Galaxy S24/A55, iPhone SE, Moto G4) diberi strip arsir merah di bawah: bagian itu tertutup bar browser di perangkat asli sampai bar tersembunyi saat scroll. Di situ biasanya elemen `100vh` dan tombol fixed di bawah terpotong.
- **Inspect** (ikon kursor di header perangkat):
  - Arahkan kursor ke elemen untuk melihat box model ala DevTools (margin, border, padding, konten), ukuran, font, warna, dan display/position. Penggaris di tepi atas dan kiri dalam pixel CSS perangkat.
  - Klik untuk pin satu elemen, lalu arahkan ke elemen lain untuk melihat jaraknya (gap antar-elemen, atau inset bila satu di dalam yang lain).
  - **Breakpoint** situs dibaca dari CSS (termasuk stylesheet lintas domain dan sintaks `width >= 768px`). Yang aktif di lebar perangkat ini disorot. Klik satu breakpoint untuk membuka perangkat custom selebar itu.
  - Selama inspect, klik tidak diteruskan ke halaman; wheel tetap scroll. `Esc` untuk berhenti.
- **Audit aksesibilitas, SEO, security header, link, dan Lighthouse** (ikon clipboard di header perangkat):
  - Aksesibilitas memakai axe-core (WCAG 2.2 A/AA + best practice), dijalankan di perangkat itu dengan viewport, user agent, bahasa, dan mode gelapnya sendiri.
  - SEO dan responsif: scroll ke samping (lebar halaman vs layar, dengan elemen penyebabnya), meta viewport (termasuk yang memblokir zoom), teks < 12px, title, meta description, jumlah H1, `lang`, canonical, noindex, Open Graph, Twitter card, hreflang, alt gambar, link tanpa teks, JSON-LD, favicon, mixed content.
  - **Tunjukkan di perangkat** menggulir perangkat ke elemen bermasalah dan menyorotnya 4 detik. **Semua perangkat terbuka** menampilkan ringkasan per perangkat. **Salin sebagai Markdown** untuk tiket (termasuk security header dan link bila sudah dicek).
  - **Security header**, dicek otomatis bersama audit dari satu request biasa ke halaman itu (dan alamat `http://`-nya) dengan user agent, cookie, dan password staging perangkat itu. Pasif, tidak ada yang diserang:
    - **Masalah**: tidak HTTPS; sertifikat TLS kedaluwarsa, untuk domain lain, self-signed, atau rantainya tidak lengkap; `http://` tidak dialihkan ke `https://`; cookie sesi tanpa `Secure` di HTTPS; `SameSite=None` tanpa `Secure`;
    - **Cek**: sertifikat habis dalam 21 hari; redirect http→https sementara (302/307, sebaiknya 301/308); HSTS tidak ada atau di bawah 180 hari; Content-Security-Policy tidak ada, hanya Report-Only, atau mengizinkan `'unsafe-inline'` / `'unsafe-eval'`; tanpa proteksi clickjacking (`X-Frame-Options` / `frame-ancestors`); tanpa `X-Content-Type-Options: nosniff`; cookie sesi tanpa `HttpOnly`; versi server terlihat (`Server: Apache/2.4.41`, `X-Powered-By: PHP/7.4`);
    - **Info**: Referrer-Policy, Permissions-Policy, CORS `*`.
  - **Cek link** (tombol tersendiri): semua link dan resource (gambar, script, CSS, favicon, iframe, video) di halaman seperti yang tampil di perangkat itu, termasuk yang ditambahkan JavaScript, dicek dari server. Tombol **Cek seluruh situs** di sebelahnya membuka modul Audit Situs dengan crawl situs itu:
    - **Masalah**: 404/410, 5xx, domain tidak ditemukan, koneksi ditolak, dan **link ke alamat staging atau lokal** di host lain (sub-domain `dev`, `staging`, `stg`, `uat`, `qa`, `test`, `demo`, `preview`…, `localhost`, `.local`, `.test`, IP privat, plus `STAGING_HOSTS`). Link yang di-redirect ke alamat staging juga tertangkap;
    - **Cek**: redirect berantai (2 lompatan atau lebih), 401/403 (perlu login, atau situs memblokir bot), 429, timeout, dan `#anchor` di halaman itu yang tidak punya elemen tujuan;
    - redirect tunggal dihitung tapi disembunyikan (tampilkan lewat **Tampilkan juga link yang normal**);
    - hanya header yang dibaca: koneksi ditutup begitu header datang, jadi link ke file besar tidak diunduh. Maksimal 6 request bersamaan dan 2 per situs, supaya situs klien tidak terbebani. Maksimal 500 URL per halaman.
  - **Lighthouse** (performa, aksesibilitas, praktik terbaik, SEO), dijalankan dengan tombol tersendiri karena butuh ±20–60 detik:
    - jalan di Chromium tersendiri yang meniru layar dan user agent perangkat itu, dengan throttling standar Lighthouse (mobile untuk HP/tablet, desktop untuk desktop). Skornya sebanding dengan PageSpeed Insights, bukan dengan engine atau setelan jaringan perangkat itu;
    - halaman di balik login tetap bisa diukur: password Basic Auth situs itu (hanya untuk origin-nya, tidak dikirim ke pihak ketiga) dan cookie perangkat itu ikut dipakai;
    - hasilnya: 4 skor, Core Web Vitals (FCP, LCP, TBT, CLS, Speed Index), "Perbaiki dulu" diurutkan dari penghematan terbesar, dan daftar yang perlu diperbaiki per kategori. **Buka laporan lengkap** atau **Unduh laporan** untuk laporan HTML Lighthouse (dalam bahasa tool, disimpan 1 jam);
    - satu run berjalan pada satu waktu supaya pengukuran performa tidak saling mengganggu. Run lain menunggu giliran, dengan posisi antrean ditampilkan; run dari panel Audit didahulukan dari antrean modul Performa. **Jalankan Lighthouse di semua perangkat** ada di tampilan semua perangkat;
    - **Ukur di modul Performa** membuka modul Performa dengan URL halaman itu, untuk mengukur sebagai mobile dan desktop sekaligus dengan batas skor.
- **Laporan bug sekali klik.** Ikon kumbang di header perangkat membuka editor laporan:
  - screenshot area terlihat atau halaman penuh, dengan anotasi panah, kotak, pena dan teks (5 warna, undo);
  - judul dan catatan (template langkah / seharusnya / yang terjadi);
  - detail otomatis: URL, judul halaman, perangkat, ukuran, DPR, orientasi, engine + versi, identitas UA, user agent lengkap, waktu dengan zona waktu, serta console error dan request gagal perangkat itu;
  - **Salin laporan** (teks + gambar sekaligus, untuk ditempel ke Gmail, Google Docs, Jira, ClickUp), **Salin Markdown**, **Salin gambar**, atau **Unduh** (PNG + file `.md`). Pilihan "cetak URL dan perangkat di bawah gambar" menambahkan keterangan di bawah screenshot.
  - Menyalin ke clipboard hanya bisa saat tool dibuka di `localhost` atau `https`. Lewat IP jaringan biasa (`http://192.168…`), pakai **Unduh**.
- **Login staging sekali untuk semua perangkat.** Tombol **Logins / Login** di header:
  - **Password staging (Basic Auth)** disimpan per situs di browser QA ini dan otomatis dipakai semua perangkat, termasuk batch dan pembacaan sitemap. Saat situs meminta password, form login muncul langsung di layar perangkat; isi sekali dan semua perangkat login.
  - **Login bersama**: login sekali di satu perangkat (CMS, area member, checkout), lalu klik ikon kunci di header perangkat itu (atau pilih di dialog Login). Cookie dan localStorage-nya disalin ke semua perangkat lain, termasuk perangkat yang ditambahkan kemudian. Bisa lintas engine. Login bersama hanya ada di memori dan hilang saat halaman di-reload.
  - Tidak ada yang dibagi antar-tester: semuanya lewat browser QA masing-masing.
- **Bahasa: Inggris (default) dan Indonesia.** Pindah lewat tombol EN / ID di kanan atas. Pilihan tersimpan di browser. Semua teks UI ada di [public/i18n.js](public/i18n.js). Pesan error dari server membawa `code` supaya ikut diterjemahkan.
- **Layout tersimpan.** Set perangkat, URL terakhir dan zoom tersimpan di browser.
- **Situs staging dan localhost.** Sertifikat HTTPS self-signed diterima.

## Modul Audit Situs

(Di UI berbahasa Inggris: *Site Audit*; sebelumnya bernama *Security & Link*.) Security header, broken link, SEO & konten, dan aksesibilitas tanpa perlu membuka perangkat live. Penilaiannya sama dengan yang ada di panel Audit (lihat di atas), tapi untuk banyak halaman sekaligus, ditambah cek yang hanya bisa dilakukan untuk seluruh situs (judul ganda, `robots.txt`).

- **Masukan:**
  - **Satu URL**, atau **Daftar URL** (satu per baris, maksimal 500);
  - **Sitemap**: dibaca seperti di Batch (termasuk sitemap index, `robots.txt`, dan `.xml.gz`), lalu masuk ke daftar URL untuk diperiksa dulu;
  - **Crawl situs**: mulai dari satu halaman, mengikuti link di situs yang sama (host yang sama, dengan atau tanpa `www.`), maksimal 25 / 50 / 100 / 250 / 500 halaman. File (PDF, gambar, ZIP, dan sejenisnya) dicek sebagai link tapi tidak dibuka sebagai halaman. Bila batasnya tercapai, jumlah halaman yang terlewat ditampilkan.
  - **Saran alamat**: klik kolom alamat untuk melihat alamat yang pernah dicek di Audit Situs atau Lighthouse, lalu ketik sebagian namanya untuk mencari. Memilih satu hanya mengisi kolom; pengecekan tetap dimulai dengan tombolnya. Alamat diambil dari hasil yang masih tersimpan di server, dan dari daftar URL hanya yang pertama. Untuk sitemap yang disarankan adalah situsnya ([public/url-field.js](public/url-field.js)).
- **Pengecekan** (centang di form, bisa dipilih sendiri-sendiri): **Security header**, **Broken link**, **SEO & konten**, dan **Aksesibilitas (axe)**. Dua yang terakhir membuat tiap halaman sedikit lebih lama dibuka. Lewat API, SEO dan aksesibilitas hanya jalan bila diminta (`checks: {seo: true, a11y: true}`).
- **Dibuka sebagai desktop** (Chromium, MacBook Air 1440×900): security header sama untuk semua pengunjung, jadi tidak perlu memilih perangkat. Link yang ditambahkan JavaScript ikut terkumpul. Password staging dari menu **Login** dan login yang dibagikan dari perangkat ikut dipakai.
- **Aman untuk situs klien:**
  - link logout, hapus (`delete`, `remove`, `hapus`), unsubscribe, dan tambah ke keranjang tidak pernah direquest atau di-crawl, supaya login tester tidak terputus dan data situs tidak berubah. Di hasil, link ini tampil sebagai Info "tidak direquest";
  - batas request link sama dengan cek link biasa (6 bersamaan, 2 per situs), dan 2 halaman dibuka bersamaan.
- **Hasil:**
  - **ringkasan sitemap.xml, index / follow, dan CSP**, selalu tampil di atas, juga bila sudah lolos. Klik satu kotak untuk ke penjelasannya;
  - **Yang harus diperbaiki dulu**: jumlah masalah dan maksimal lima temuan terpenting dari semua bagian. Klik satu temuan untuk langsung ke penjelasannya;
  - **kartu per bagian** (sekaligus tab): Link, Security header, SEO & konten, Aksesibilitas, dan Halaman (bila lebih dari satu), masing-masing dengan pertanyaan yang dijawabnya dan jumlah masalah;
  - **nilai 0–100** untuk Security header, SEO & konten, dan Aksesibilitas ([public/site-score.js](public/site-score.js)): 90 ke atas baik, 50–89 perlu perbaikan, di bawah 50 kurang. Cara hitungnya dijelaskan di tiap tab, dan tiap temuan menunjukkan berapa poin yang didapat bila diperbaiki (`+9 poin`). Yang opsional, `noindex`, `nofollow`, `robots.txt`, dan `sitemap.xml` tidak mengurangi nilai. Nilai ini buatan tool ini, bukan nilai Lighthouse atau securityheaders.com;
  - **rekomendasi per temuan** ([public/site-advice.js](public/site-advice.js)): apa yang ditemukan, kenapa penting, dan apa yang sebaiknya ditambah, dengan contoh kode yang bisa disalin. Urutannya **Perbaiki sekarang**, **Sebaiknya ditambah atau diperbaiki**, **Opsional**; yang sudah lolos dilipat di bawah. Tab Security header juga menyediakan semua header yang kurang sekaligus untuk Apache atau Nginx;
  - **Link**: link bermasalah dikelompokkan menurut penyebabnya, tiap link sekali beserta halaman tempat link itu muncul, dengan saringan teks dan halaman;
  - **Security header** per cek untuk seluruh situs (mis. "Content-Security-Policy · tidak ada · 40 dari 40 halaman"), karena header biasanya sama di semua halaman. Tombol **Lihat halaman** menampilkan halaman mana saja yang bermasalah;
  - **SEO & konten**:
    - `robots.txt` tiap situs: diblokir seluruhnya (`Disallow: /`), tidak ada, atau error 5xx (Google lalu tidak meng-crawl apa pun), beserta sitemap yang dicantumkan dan isi filenya;
    - `sitemap.xml` tiap situs (yang dicantumkan di `robots.txt`, atau `/sitemap.xml` dan `/sitemap_index.xml`, termasuk sitemap index dan `.xml.gz`; maksimal 50 file dan 50.000 alamat): tidak ada, tidak bisa dibaca, kosong, berisi alamat staging atau domain lain, berisi halaman yang disembunyikan dari mesin pencari, dan halaman yang dicek tetapi belum tercantum (opsional). Di situs staging, sitemap yang menyebut domain live dianggap normal;
    - **judul dan meta description yang sama** di lebih dari satu halaman (huruf besar/kecil dan spasi tidak dihitung), dengan daftar halamannya. Halaman yang canonical-nya menunjuk ke halaman lain tidak dihitung, karena halaman itu menyatakan dirinya salinan;
    - cek per halaman untuk seluruh situs, seperti di tab Security header: title, meta description, H1, `lang`, canonical, noindex dan nofollow (meta `robots` **dan** header `X-Robots-Tag`), diblokir `robots.txt`, canonical ke halaman lain, **alamat staging/lokal di canonical, hreflang, `og:url`, atau `og:image`**, Open Graph, Twitter card, hreflang, alt gambar, link tanpa teks, JSON-LD, favicon, mixed content, meta viewport. Cek responsif (scroll ke samping, teks kecil) tetap di panel Audit per perangkat;
    - noindex dan blokir `robots.txt` memang benar di situs staging; catatan di tab mengingatkan untuk memastikan keduanya hilang di situs live. Canonical yang menunjuk ke path yang sama di domain live (`staging.contoh.com/a` → `www.contoh.com/a`) dianggap normal;
  - **Aksesibilitas**: aturan axe-core (WCAG 2.2 A/AA + best practice) untuk seluruh situs, urut dari dampak terberat lalu jumlah halaman, dengan jumlah elemen, contoh elemen dari satu halaman, dan tombol **Lihat halaman**;
  - **Halaman**: status HTTP, chip security, link, SEO (plus tanda *tersembunyi* untuk noindex/robots.txt), dan aksesibilitas, kedalaman crawl. Klik satu baris untuk detail lengkap (semua cek security, semua link, #anchor, semua cek SEO, semua pelanggaran axe);
  - halaman yang rusak (4xx/5xx) tidak dicek lagi karena sudah tercatat sebagai link rusak, dan redirect ke halaman yang sudah ada (`/promo` → `/produk`) dicek sekali saja.
- **Ekspor CSV** di tiap tab: `links.csv` di tab Link, `security.csv` di tab Security header, `seo.csv` di tab SEO & konten (satu baris per halaman: title, description, berapa halaman lain yang memakai judul/description yang sama, H1, canonical, robots, robots.txt, hreflang, daftar masalah), `a11y.csv` di tab Aksesibilitas (satu baris per halaman dan aturan), `pages.csv` di tab Halaman. CSV berisi semua baris, bukan hanya yang lolos saringan.
- **Riwayat**: hasil disimpan di server (lihat [Riwayat hasil](#riwayat-hasil)) dan tampil di **Pengecekan sebelumnya**. Pengecekan tetap berjalan walau modul atau tab ditutup, dan hasil terakhir dibuka lagi otomatis.

## Modul Performa

Dua tab di kanan judul: **Lighthouse** dan **Load test** (lihat [di bawah](#load-test)).

Tab **Lighthouse**: Lighthouse untuk banyak halaman sekaligus, dengan batas skor tetap dan perbandingan sebelum/sesudah deploy. Cara ukurnya sama dengan Lighthouse di panel Audit (lihat di atas), tapi dengan layar standar Lighthouse.

- **Masukan**: satu URL, daftar URL, atau sitemap (dibaca ke daftar URL dulu). Alamat yang pernah dicek disarankan saat kolomnya diklik, sama seperti di [Audit Situs](#modul-audit-situs).
- **Ukur sebagai**: **Mobile**, **Desktop**, atau **Keduanya**. Layar, user agent, dan throttling-nya selalu standar Lighthouse (ponsel 412×823, desktop 1350×940), seperti PageSpeed Insights, jadi skornya bisa dibandingkan. Untuk mengukur dengan layar perangkat tertentu, pakai Lighthouse di panel Audit.
- **Run per halaman**: **Sekali**, atau **3× (lebih stabil)**, yang memakai run median. Skor performa bisa naik-turun beberapa poin antar-run; 3 run lebih stabil tapi 3× lebih lama.
- **Batas** (tetap, sama untuk semua tester dan proyek supaya hasilnya bisa dibandingkan; tampil di hasil): Performa ≥ 50, Aksesibilitas ≥ 90, Praktik terbaik ≥ 90, SEO ≥ 90, LCP ≤ 2,5 dtk, CLS ≤ 0,1, TBT ≤ 200 ms. Batas LCP, CLS, dan TBT mengikuti ambang "baik" dari Google; TBT dipakai sebagai pengganti INP, yang tidak bisa diukur di lab. Untuk mengubahnya, ubah `LIMITS` di [server/perf.js](server/perf.js).
- **Bandingkan dengan** pengukuran sebelumnya: pilihan ini baru muncul kalau situs yang diketik sudah pernah diukur dan hasilnya masih di server. Halaman yang sama dicocokkan per URL dan profil. Selisih skor dan metrik tampil di bawah angkanya, dan skor yang turun 10 poin atau lebih ditandai.
- **Lama**: satu run ±20–30 detik, satu per satu. Form menampilkan perkiraan waktu sebelum mulai. Maksimal 100 run per pengukuran (`PERF_MAX_RUNS`), misalnya 50 halaman × mobile + desktop. Run Lighthouse dari panel Audit tetap didahulukan, jadi tester lain tidak tertahan.
- **Hasil**:
  - ringkasan di atas: **LULUS / TIDAK LULUS** terhadap semua batas, lalu **Yang perlu diperbaiki**: tiap batas yang dilewati dengan nilai terburuknya, artinya, dan saran perbaikannya. Klik satu untuk membuka detail pengukuran terburuk;
  - kartu per profil (Mobile, Desktop): 4 skor, serta LCP, CLS, dan TBT terhadap batasnya; rata-rata bila halamannya lebih dari satu;
  - tabel per halaman × profil: 4 skor, LCP, CLS, TBT. Nilai yang melewati batas diberi kotak merah. Dengan lebih dari satu halaman ada saringan teks dan **Hanya yang di bawah batas atau turun**;
  - klik satu baris untuk detail: apa yang melewati batas, apa yang turun, skor, metrik, "Perbaiki dulu", dan laporan HTML Lighthouse lengkap;
  - halaman yang tidak bisa dimuat (404, timeout) tercatat "gagal diukur" dan tidak diulang.
- **Ekspor** (di atas tabel): **Ekspor CSV** (`lighthouse.csv`: skor, metrik dalam ms, batas yang dilewati, skor sebelumnya dan selisihnya) dan **ZIP** berisi CSV dan laporan HTML tiap halaman.
- **Riwayat**: hasil dan laporan HTML-nya disimpan di server (lihat [Riwayat hasil](#riwayat-hasil)) dan tampil di **Pengukuran sebelumnya**.

### Load test

Banyak pengguna simulasi mengirim request ke satu situs selama beberapa menit, untuk melihat seberapa kuat server, cache, dan CDN-nya. Request dikirim dari server QA sebagai HTTP biasa (`node:http` dengan keep-alive, tanpa browser): satu halaman adalah satu request, gambar, script, dan panggilan API-nya tidak ikut diambil kecuali dimasukkan ke daftar atau skenario.

Formnya mengikuti JMeter. Untuk tes paling sederhana cukup isi jumlah pengguna dan satu URL; sisanya opsional dan tertutup sampai dibutuhkan.

**Import dari JMeter**: pilih file `.jmx` (bersama file CSV-nya bila ada) dengan **Import .jmx** di kartu **Tes tersimpan**, atau tarik ke kartu itu. File dibaca di browser dan tidak dikirim ke mana pun ([public/jmx.js](public/jmx.js)).

- Yang terbawa: Thread Group (pengguna, ramp-up, loop atau durasi, aksi saat error), HTTP Request beserta HTTP Request Defaults, parameter, body, redirect, HTTP Header Manager, User Defined Variables (langsung ditulis sebagai nilainya), Once Only Controller, CSV Data Set, Regular Expression / JSON / Boundary Extractor, Response / JSON / Duration Assertion, dan timer (menjadi satu jeda). Elemen yang dinonaktifkan dilewati.
- Yang tidak bisa dibawa tidak hilang diam-diam: ringkasan setelah import menyebutkannya, misalnya Files Upload, script JSR223, syarat di If Controller, Thread Group kedua, request ke situs lain, dan request setelah yang ke-20.
- Di CSV Data Set nama kolom ada di test plan, bukan di file; saat kedua file dipilih bersama, baris judulnya ditambahkan sendiri.
- **Urungkan** mengembalikan form seperti sebelum import. Kriteria lulus tidak diubah, dan izin tetap harus dicentang.

**Tes tersimpan**: load test yang bisa dijalankan lagi kapan saja, dikelompokkan per project (misalnya per klien atau per situs).

- **Tes tersimpan** di bagian atas menampilkan setiap tes sebagai kotak: project, nama, jumlah URL, pengguna, putaran, dan hasil terakhirnya. Klik kotaknya untuk membukanya di form; ada pilihan project bila projectnya lebih dari satu. **Tes baru** mengosongkan form.
- **Bar di atas form** menunjukkan tes mana yang sedang diisi dan apakah sudah tersimpan, dan tetap terlihat saat halaman digulir. **Simpan** menyimpan seluruh isi form: semua URL dan request beserta parameter, header, body, cek, dan nilai yang diambil, lalu pengguna, putaran, dan kriteria lulus. Nama dan project sudah terisi otomatis dan bisa diganti. Setelah tesnya diubah ada **Simpan perubahan** dan **Simpan sebagai tes lain**.
- **Simpan tes ini** di halaman hasil menyimpan konfigurasi hasil itu, juga untuk hasil lama.
- **Buka di form** di setiap hasil mengembalikan semua URL dan pengaturan tes itu ke form, walau sesudahnya form dipakai untuk tes lain dan walau tidak pernah disimpan ke project. Bila isi form sebelumnya belum disimpan, **Kembali ke isi form sebelumnya** mengembalikannya. Hasil dari sebelum fitur ini hanya menyimpan 500 karakter pertama tiap body; form menyebutkan request mana yang perlu dilengkapi.
- Tes tersimpan berlaku untuk semua tester dan tidak dihapus setelah 30 hari (hasilnya tetap mengikuti aturan 30 hari). Bila dua orang mengubah tes yang sama, yang menyimpan belakangan ditanya dulu.
- Yang tidak disimpan di server: password, token, dan header rahasia (menjadi `•••`), isi file CSV, dan isi menu **Login**. Browser yang menyimpan tesnya mengingat password itu dan mengisinya lagi; di browser lain, form meminta password itu diketik ulang sebelum tes bisa dimulai. `${variabel}` tetap tersimpan apa adanya.
- **Load test sebelumnya** bisa disaring per project.

**1. Pengguna** (JMeter: Thread Group)

- **Jumlah pengguna** (Number of Threads): 1 sampai 200.
- **Ramp-up** (Ramp-up period): pengguna masuk satu per satu selama waktu ini, 0 sampai 120 detik. 0 berarti sekaligus.
- **Putaran** (Loop Count): berapa kali setiap pengguna mengirim semua request, 1 sampai 1.000. Tes selesai begitu semua pengguna selesai, juga bila ada halaman yang sangat lambat: 5 pengguna, 1 putaran, dan 18 halaman selalu berarti 90 request, seperti di JMeter.
- **Ulangi terus selama waktu tertentu** (Infinite): mengganti putaran dengan **Durasi**, 10 sampai 300 detik. Ramp-up paling lama setengah durasi.
- **Jeda**: waktu tunggu tiap pengguna di antara dua request (± 50 %), 0 sampai 10 detik. 0 berarti tanpa jeda, seperti JMeter tanpa timer.
- Kalimat di bawahnya merangkum tesnya, misalnya "5 pengguna masuk bertahap selama 1 detik, masing-masing 1 putaran: total 5 request".

**2. HTTP Request**: pilih **Request** atau **Banyak URL**.

**Banyak URL**: satu URL per baris, atau diambil dari sitemap (maksimal 100). Setiap pengguna membuka semuanya bergiliran, mulai dari URL yang berbeda. Link logout, hapus, dan keranjang ditolak.

**Request**: metode dan URL lengkap. `https://` boleh tidak ditulis. Tambahan lain ada di **Pengaturan lain**, dalam tab seperti di JMeter: Parameter, Body Data, Header, Cek respons, Ambil nilai, dan Lainnya (nama, ikuti redirect, sekali per pengguna).

- **Parameter**: nama dan nilai. Pada GET ditambahkan ke URL; pada metode lain dikirim sebagai form, atau ke URL bila Body Data diisi. Nilainya di-encode otomatis, termasuk isi `${variabel}`.
- **Beberapa request** (**+ Request**): setiap pengguna mengirim semuanya dari atas ke bawah (satu **putaran**, di JMeter: iteration). Request berikutnya boleh berupa path di situs yang sama (`/login`). Maksimal 20, dan bisa dinaikkan, diturunkan, dan dihapus. Metode: GET, POST, PUT, PATCH, DELETE. Content-Type diisi otomatis dari body (JSON, form `a=1&b=2`, atau teks).
- **Sekali per pengguna** (JMeter: Once Only Controller; tampil bila ada lebih dari satu request): misalnya membuka halaman login lalu login. Bila gagal, request ini diulang di putaran berikutnya, **paling banyak 3 kali per pengguna** (`onceTries` di `LOAD_LIMITS`). Setelah itu pengguna tersebut berhenti, supaya password yang salah tidak mengunci akun uji atau membuat IP server QA diblokir; hasil menampilkan nomor pengguna yang berhenti. Bila semua pengguna berhenti, tesnya ikut berhenti. Batasnya per pengguna, jadi bila beberapa pengguna memakai baris CSV yang sama, akun itu bisa dicoba lebih dari 3 kali.
- **Ikuti redirect** (bawaan aktif, seperti Follow Redirects): 301, 302, 303, 307, dan 308 ke situs yang sama diikuti (maksimal 5 lompatan) dan halaman akhirnya yang dicek; waktunya adalah total semua lompatan. Tanpa centang ini, redirect itu sendiri adalah jawabannya (cocok untuk cek status `302`).
- **Cookie per pengguna**: setiap pengguna simulasi menyimpan cookie dari situs seperti browser (session, `XSRF-TOKEN`), dimulai dari login yang dibagikan dari perangkat bila ada.
- **Variabel `${nama}`** di URL, header, body, dan cek:
  - kolom file CSV data uji (lihat di bawah);
  - **nilai yang diambil dari respons** (JMeter: extractor), maksimal 5 per request: JSON path (`$.data.token`, `$.items[0].id`, `$.items[*].id`, `$..id`), regular expression (grup pertama, misalnya `name="csrf-token" content="([^"]+)"`), header (misalnya `Location`), atau cookie (nilainya di-decode, untuk header `X-XSRF-TOKEN` Laravel). Bila ada beberapa yang cocok: yang pertama atau satu secara acak. Bisa diberi nilai default; tanpa default, request yang tidak menemukan nilainya dihitung gagal. Nilai disimpan per pengguna untuk request dan putaran berikutnya. Regular expression dijalankan terpisah dengan batas 500 ms, jadi pola yang lambat tidak membuat server QA macet;
  - fungsi: `${__threadNum}` (nomor pengguna), `${__iteration}`, `${__UUID()}`, `${__Random(1,100)}`, `${__RandomString(8)}`, `${__time()}`, dan `${__urlencode(${q})}` (bisa bersarang).
  - Variabel yang belum didefinisikan dan fungsi yang tidak dikenal ditolak sebelum tes mulai, dengan nomor requestnya. Variabel hanya bisa mengubah path dan query, tidak pernah situsnya.
- **Cek respons** (JMeter: assertion), maksimal 5 per request: status (`200`, `200, 302`, `2xx`, `301-308`), berisi teks, tidak berisi teks, JSON (`$.status = ok`, atau `$.data.id` untuk "ada"), dan waktu paling lama (ms). Request yang tidak lolos dihitung error, dengan alasannya. Tanpa cek status, status 400 ke atas adalah error; dengan cek status, status yang diharapkan (misalnya `404`) dihitung berhasil.
- **Bila request gagal** (JMeter: Action to be taken after a Sampler error): lanjut ke request berikutnya (bawaan, "Continue") atau mulai putaran berikutnya ("Start Next Thread Loop").
- **Data uji (CSV)**: file dengan baris judul (pemisah koma, titik koma, atau tab, seperti dari Excel), paling besar 1 MB dan 10.000 baris, maksimal 20 kolom. **Satu baris tetap per pengguna** (akun uji: pengguna 1 memakai baris 1, pengguna 2 baris 2, dan seterusnya, kembali ke baris 1 bila pengguna lebih banyak dari baris) atau **baris berikutnya di setiap putaran** (kata pencarian). Isi file hanya ada di halaman browser itu dan dikirim saat tes dimulai: tidak disimpan di server, di riwayat, atau di browser. Setelah halaman dimuat ulang, pilih file-nya lagi (nama file-nya diingat sebagai pengingat).
- **Coba dengan 1 pengguna**: mengirim setiap request sekali (tanpa centang izin, paling lama satu menit), lalu menampilkan status, waktu, nilai yang diambil, dan alasan gagal tiap request; klik salah satunya untuk request, redirect, dan respons lengkapnya. Cek ini dulu sebelum memberi beban.
- Bantuan **Variabel dan fungsi** di **Data uji (CSV) dan variabel** berisi contoh untuk login Laravel (token CSRF dari halaman, atau cookie `XSRF-TOKEN` ke header `X-XSRF-TOKEN`).

Untuk kedua cara:

- Semua URL harus di satu origin: satu load test membebani satu situs. Password staging dari menu **Login** dan login yang dibagikan dari perangkat ikut dipakai.
- **Kriteria lulus** (diisi di form, diingat browser): waktu respons paling lama, yaitu p95 (bawaan 1 detik, 0,1 sampai 10), dan request gagal paling banyak (bawaan 1 %, 0 sampai 50). Kriteria disimpan bersama hasilnya; mengubahnya hanya berlaku untuk tes berikutnya. Nilai bawaan di server: `passP95Ms` dan `passErrorPct` di `LOAD_LIMITS`. Hasilnya **LULUS** atau **TIDAK LULUS** atas seluruh tes; tes yang berhenti sendiri selalu gagal.
- **Batas tetap** (`LOAD_LIMITS` di [server/loadtest.js](server/loadtest.js)): paling banyak 200 pengguna, 1.000 putaran, dan 5 menit (tes dengan putaran yang belum selesai berakhir di batas ini, dan hasilnya menyebutkannya), 100 URL atau 20 request berurutan, dan 10 request yang mengubah data (POST, PUT, PATCH, DELETE). Satu request ditunggu paling lama 60 detik. Tes **berhenti sendiri** bila lebih dari 50 % request dalam 5 detik terakhir gagal. Tes dengan durasi (Infinite) juga berhenti bila p95 5 detik terakhir lebih dari 10 detik, atau tidak ada jawaban sama sekali. Tes dengan putaran tidak berhenti karena lambat: jumlah request-nya sudah pasti, tiap pengguna menunggu jawaban sebelum mengirim lagi, dan justru halaman yang lambat perlu terukur. Satu load test dalam satu waktu (untuk semua tester), dan tidak bersamaan dengan pengukuran Lighthouse modul Performa, karena keduanya saling mengganggu.
- **Izin**: tester harus mencentang bahwa ia berwenang memberi beban pada server itu, setiap kali memulai. Request dikirim dengan user agent `WEBARQ-QA-LoadTest/1.0`, jadi mudah dikenali (dan di-whitelist) di log server atau firewall.
- **Hasil** (diperbarui tiap detik selama berjalan), seperti laporan JMeter:
  - ringkasan di atas: vonis **LULUS / TIDAK LULUS** dengan alasannya dalam satu kalimat, tiap kriteria sebagai batang dengan nilai dan batasnya, lalu **Apa yang terjadi** (request mana yang melewati batas, error terbanyak) dan **Yang bisa dilakukan** ([public/load-verdict.js](public/load-verdict.js)). Sementara selama tes berjalan;
  - kartu: jumlah request, rata-rata request per detik, p50, p99, dan **APDEX** dengan T = 500 ms seperti JMeter (0 sampai 1: (memuaskan + diterima / 2) / semua request; memuaskan = dalam T, diterima = dalam 3 × T, sisanya dan request gagal membuat frustrasi);
  - tab **Per halaman** (JMeter: Aggregate Report dan Aggregate Graph), yang pertama terbuka bila tesnya punya beberapa request: grafik satu batang per halaman (pilih Average, Median, 90% / 95% / 99% Line, Min, atau Maximum), lalu tabel dengan kolom, nama, dan urutan yang sama dengan JMeter, waktu dalam milidetik. Klik judul kolom untuk mengurutkan. 95% Line berwarna merah bila melewati batas. **Semua kolom** menambah Std. Dev., APDEX, dan kode jawaban (misalnya `200 × 620 · 503 × 4`). Baris **Satu putaran** adalah semua request satu pengguna dari awal sampai akhir tanpa jeda (JMeter: Transaction Controller). Request "sekali per pengguna" ditandai **sekali**. Persentil dan Throughput dihitung dengan cara JMeter: 90% Line dari 5 jawaban adalah yang ke-4, dan Throughput sebuah halaman dihitung dari request pertamanya sampai jawaban terakhirnya. Load time di sini, seperti di JMeter, adalah waktu sampai jawaban HTML atau API diterima, tanpa gambar dan script;
  - tab **Waktu respons**: sebaran dari jawaban tercepat sampai paling lambat terhadap batas, dan grafik per detik: waktu respons p95, serta request yang dijawab dan error (grafik per detik tidak ada bila tesnya selesai dalam kurang dari 3 detik). Arahkan kursor ke grafik untuk angka detik itu (jumlah pengguna, request, error, p50, p95);
  - tab **Error**: jenis error (status HTTP, error jaringan, cek yang gagal, atau nilai yang tidak ditemukan), requestnya, jumlah, persen dari semua error dan dari semua request;
  - tab **Semua request** (JMeter: View Results Tree): setiap request yang dikirim, 100 per halaman, dengan detik, pengguna, putaran, status, waktu, dan ukurannya. Bisa disaring per request, per pengguna, atau hanya yang gagal; tombol **Lihat request** di tab Error langsung menampilkan yang gagal di langkah itu. Klik satu baris untuk responsnya (sampai 100.000 karakter, JSON dirapikan), header, redirect, nilai yang diambil, dan request yang dikirim, lalu **Berikutnya** untuk request sesudahnya. Password, token (juga di `<meta>` dan `<input>`), dan cookie sesi tampil sebagai `•••`. Supaya tesnya sendiri tidak melambat, ada batasnya (`LOG` di [server/load-log.js](server/load-log.js)): 20.000 baris dan 1.000 respons (32 MB) per tes, sebagian khusus untuk yang gagal, dan jawaban pertama yang berhasil untuk tiap request selalu disimpan. Halaman menyebutkannya bila ada yang tidak muat. Hasil dari sebelum versi ini hanya punya beberapa contoh;
  - catatan bila banyak jawaban 403/429 (kemungkinan firewall atau CDN yang memblokir, bukan situsnya) atau 503 (server kelebihan beban).
- **Ekspor CSV**: `timeline.csv` (per detik) di atas grafik, `aggregate.csv` di atas tabel per request (kolom Aggregate Report JMeter: Label, # Samples, Average, Median, 90% / 95% / 99% Line, Min, Maximum, Error %, Throughput, Received / Sent KB/sec, Std. Dev., lalu Apdex, metode, URL, dan kode jawaban; plus baris putaran skenario dan TOTAL), `errors.csv` di atas tabel error, dan `requests.csv` (satu baris per request, tanpa isi responsnya) di atas daftar semua request.
- **Riwayat**: hasil disimpan di server (lihat [Riwayat hasil](#riwayat-hasil)) dan tampil di **Load test sebelumnya**, dengan tanda **lulus / tidak lulus** dan alasannya. Isi formulir (tanpa file CSV) diingat di browser, dan disimpan bersama hasilnya supaya bisa dibuka lagi (lihat **Tes tersimpan** di atas).

## Modul Tes Web

Tes fungsional tanpa menulis kode: rekam sekali, jalankan setiap kali ada perubahan.

**Merekam.** Isi alamat halaman pertama, pilih perangkat, lalu **Mulai merekam**. Website dibuka di browser bersih, tanpa login bersama dari Responsive Live. Yang menjadi langkah: klik, ketikan, pilihan di dropdown, Enter/Escape/panah, serta kembali, muat ulang, dan alamat baru dari bilah alamat. Satu kolom isian menjadi satu langkah, berapa pun hurufnya. Daftar dropdown dibuka di dashboard, karena browser menggambarnya di luar halaman.

**Pemeriksaan.** Tanpa pemeriksaan, tes hanya membuktikan tombolnya bisa diklik. Ada empat: **teks tampil** (ketik, atau klik teksnya di layar), **teks tidak tampil**, **elemen terlihat** (klik elemennya), dan **alamat halaman**. Huruf besar/kecil dan spasi tidak berpengaruh. Teks yang masih transparan belum dianggap tampil; teks yang baru muncul saat digulir akan digulir dulu.

**Password.** Isi kolom password dan nomor kartu tidak pernah keluar dari halaman saat direkam. Yang disimpan hanya namanya; nilainya ditanya setiap kali tes dijalankan dan tidak ditulis ke disk. Bila website mengulanginya di alamat, pesan error, atau layar, di hasil dan screenshot tampil sebagai titik. Kolom lain, misalnya kode OTP, bisa dijadikan rahasia lewat ikon pensil pada langkahnya.

**Langkah manual (CAPTCHA, kode OTP).** Tambahkan **Lakukan manual** tepat sebelum bagian yang harus dikerjakan orang. Saat merekam, rekaman dijeda sampai **Lanjut merekam** ditekan. Saat dijalankan, tes berhenti di langkah itu, tab Tes Web menampilkan tanda **!**, dan panel **Giliran Anda** menampilkan layar perangkatnya: kerjakan dengan mouse dan keyboard, lalu **Selesai, lanjutkan tes** (atau **Tidak bisa dilakukan**, dan perangkat itu gagal). Halamannya tetap sama, jadi login dan isian form tidak hilang.

- Dikerjakan sekali per perangkat, dan paling lama ditunggu 10 menit. Waktu menunggu tidak dihitung dalam batas 10 menit per perangkat.
- Hanya satu dashboard yang memegang layarnya. Yang terakhir membuka mengambil alih; yang lain bisa memintanya lagi dengan **Tampilkan di sini**.
- Yang diketik di langkah manual tidak direkam, tetapi bisa terlihat di screenshot. Untuk password, pakai langkah rahasia.
- Dashboard tidak menyelesaikan CAPTCHA dan tidak menyamarkan browsernya, jadi layanan CAPTCHA bisa memberi tantangan lebih banyak atau menolak. CAPTCHA tanpa kotak centang (reCAPTCHA v3) tidak punya apa pun untuk dikerjakan. Untuk tes rutin, pakai kunci uji CAPTCHA di staging.

**Menjalankan.** Pilih sampai 12 perangkat dan engine-nya (Chromium, WebKit, Firefox); dua perangkat berjalan bersamaan. Setiap langkah menunggu sampai elemennya ada (5 sampai 30 detik, default 10), jadi langkah **Tunggu** jarang diperlukan. Password staging (Basic Auth) yang tersimpan di tombol **Login** ikut dipakai. Langkahnya benar-benar dilakukan: tes yang mengirim form akan mengirimnya sekali per perangkat.

**Hasil.** Per perangkat: langkah yang lulus, langkah yang gagal beserta alasannya, waktu, dan screenshot setelah setiap langkah. Error JavaScript dan jawaban server 500 ke atas ditampilkan sebagai informasi dan tidak menggagalkan tes.

**Putar proses.** Setiap perangkat, lulus maupun gagal, punya rekaman yang bisa diputar ulang di sebelah daftar langkahnya: jeda, geser ke waktu mana pun, dan atur kecepatannya (0,5× sampai 4×). Langkah yang sedang diputar disorot, dan elemen yang diklik atau diisi ditandai merah. Agar bisa diikuti, setiap langkah tampil minimal sekitar 1 detik dan waktu tunggu yang gambarnya diam dipersingkat; lama sebenarnya ada di daftar langkah.

- Ukurannya biasanya 1–3 MB per perangkat (paling banyak 40 MB), tersimpan bersama hasilnya dan ikut terhapus. Hasil dari sebelum fitur ini ada tidak punya rekaman.
- Bagian yang menampilkan password atau rahasia lain tidak ikut direkam; gantinya screenshot dengan titik. Yang dikerjakan orang di **Lakukan manual** juga tidak direkam.

| Alasan gagal | Artinya |
|---|---|
| Tidak ditemukan | Elemennya tidak ada, atau teks tombolnya berubah |
| Ada, tetapi tidak ditampilkan | Website menyembunyikannya di ukuran layar ini, misalnya artikel ke-4 yang hanya tampil di desktop. Kalau itu memang disengaja, klik **Lewati jika disembunyikan** di bawah langkahnya; kalau pengunjung seharusnya melihatnya, itu bug |
| Tertutup elemen lain | Misalnya banner cookie atau pop-up. Rekam langkah untuk menutupnya |
| Teks tidak muncul / masih tampil | Pemeriksaannya tidak terpenuhi |

**Menu di HP.** Bila elemen yang akan diklik atau diisi berada di menu yang tertutup di ukuran layar itu (tombol ☰), menunya dibuka dulu dan langkahnya diberi catatan. Tombol menunya dikenali dari `aria-controls` atau namanya. Pemeriksaan tidak membuka menu: yang diperiksa adalah yang benar-benar tampil.

**Langkah yang boleh dilewati.** Klik, isian, pilihan, dan tombol keyboard bisa ditandai boleh dilewati, dari hasil yang gagal atau lewat ikon pensil saat mengubah tes. Langkah itu dilewati hanya bila elemennya ada di halaman tetapi disembunyikan di ukuran layar tersebut; bila elemennya tidak ada sama sekali, tes tetap gagal. Yang dilewati tidak dihitung sebagai berhasil dan disebut di hasilnya.

Bila teks atau jumlah elemen berubah tetapi elemennya masih bisa dikenali, langkah tetap dijalankan dan diberi catatan kuning agar screenshotnya dicek.

## Modul Aplikasi Mobile

Menguji aplikasi **Android**. iOS belum didukung (butuh Mac dan Xcode). Halamannya punya dua tab: **Uji APK (tanpa HP)** dan **HP tersambung**.

### Uji APK (tanpa HP)

1. **Unggah APK.** Alat membaca nama paket, versi, Android minimum, dan jenis prosesor dari APK-nya.
2. **Pilih HP virtual.** Pilih HP (Pixel 8, Galaxy S24, Galaxy A55, HP kelas murah dengan layar HD, atau Galaxy Tab S9; digambar dengan skala yang sama) dan versi Androidnya. Untuk uji otomatis keduanya boleh lebih dari satu: setiap HP diuji dengan setiap versi. Versi yang tidak bisa menjalankan aplikasinya disebut beserta alasannya. Versi lain dari Google (Android 7 ke atas) diunduh sekali di **Unduh atau hapus versi Android** (1–2 GB, di disk beberapa kali lipat) setelah lisensi Android SDK disetujui.
3. **Coba sendiri:** pilih **Layar HP**, lalu klik **Buka aplikasi**. **Stabil** digambar oleh prosesor: selalu benar, tetapi geserannya patah-patah. **Lancar** digambar oleh kartu grafis: lebih mulus, tetapi layarnya bisa hilang saat laptop tidur atau charger dicolok/dicabut; halaman memberi tahu dan menyediakan tombol **Nyalakan ulang HP**. HP yang dipilih dinyalakan (biasanya 1–5 menit), APK-nya dipasang, lalu aplikasinya terbuka di halaman ini. Ketuk, geser, scroll, dan ketik di layarnya seperti di HP asli; semua fitur di bawah tersedia di sebelahnya. Data dan izin aplikasi dari pemakaian sebelumnya di HP virtual yang sama tetap ada. Setelah uji otomatis semua izin sudah diberikan; untuk mencoba dialog izin, cabut izinnya dulu di tab **Kondisi**. HP yang tidak dipakai mati sendiri setelah 15 menit. Kalau HP virtualnya diberi PIN, masukkan PIN itu di layarnya setiap kali HP baru menyala; aplikasinya lalu terbuka sendiri. Uji otomatis tidak bisa memasukkan PIN, jadi hapus PIN-nya dulu.
4. **Atau biar alat yang menguji:** pilih yang diperiksa, lalu **Mulai uji**. Selalu: pasang, buka, cari crash/ANR, screenshot, waktu buka, dan memori. Semua izin aplikasi diberikan saat dipasang, jadi dialog izin dicoba lewat **Buka aplikasi**. Pilihan: mode gelap, teks besar, layar mendatar, offline, jelajahi otomatis, dan satu tes rekaman. HP diuji satu per satu lalu dimatikan; hasilnya tersimpan dan bisa diekspor ke CSV.

- **Jelajahi otomatis** mengetuk maksimal 30 tombol (3 menit). Ia tidak pernah mengetik dan melewati tombol dengan kata seperti hapus, bayar, pesan, kirim, atau keluar. Daftar kata itu tidak mungkin lengkap: pakai build yang terhubung ke staging.
- **Layar HP terbuka sendiri** begitu aplikasinya mulai diuji, dengan hasil tiap pemeriksaan di sebelahnya. Ketukan ditolak sampai uji selesai. Setelah ditutup, layarnya bisa dibuka lagi dengan **Tonton**.
- **Syarat komputer:** Windows Hypervisor Platform (Windows), KVM (Linux), atau Mac; RAM bebas sekitar 3 GB per HP. Emulator dan Platform-Tools ikut diunduh ke `tools/` (tidak masuk git). Java dan Android Studio tidak diperlukan.

### HP tersambung: persiapan

1. **adb.** Unduh [SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) dari Google (perlu menyetujui lisensi Android SDK), lalu ekstrak sampai ada `tools/platform-tools/adb.exe` di folder project. Folder `tools/` tidak masuk git. adb dari Android Studio, `ANDROID_HOME`, atau `PATH` dikenali otomatis; lokasi lain lewat `ADB_PATH`.
2. **HP.** Setelan → Tentang ponsel → ketuk "Nomor build" 7 kali, lalu Opsi developer → **Proses debug USB**. Pasang kabel dan setujui di HP. Di Xiaomi/Redmi/POCO aktifkan juga "Debugging USB (Setelan keamanan)" dan "Instal via USB".
3. **Wi-Fi** (Android 11 ke atas): Opsi developer → Proses debug nirkabel, lalu isi alamat dan kode penyambungan di modul.
4. **Emulator.** Emulator yang sudah dibuat di Android Studio (Device Manager) tampil di daftar dan bisa dijalankan dari sini.

Belum punya HP? `npm run demo:mobile` membuka alat ini di port 5188 dengan HP tiruan.

### Yang bisa dilakukan di HP yang dibuka

- **Layar HP di browser.** Klik = ketuk, seret = geser, tahan = tekan lama, roda mouse = scroll, keyboard = mengetik. Satu perangkat dipakai satu tester; halaman yang dimuat ulang menemukan perangkatnya seperti semula.
- **Aplikasi.** Pasang APK, buka, paksa berhenti, hapus data, copot, dan buka deep link. Di atas layar HP tertulis file APK mana yang sedang terbuka, dan di daftar APK file itu bertanda **Sedang terbuka** atau **Terpasang**. Yang dicocokkan adalah isi filenya (SHA-256), jadi build dengan nama paket dan versi yang sama tetap bisa dibedakan. Butuh Android 6 atau lebih baru.
- **Bukti bug.** Screenshot, video (maks. 3 menit), logcat, serta deteksi crash Java/Kotlin, crash native, dan ANR. Semuanya dalam satu ZIP bersama versi perangkat dan aplikasi serta urutan yang dilakukan. Teks yang diketik tidak ikut dicatat, hanya jumlah karakternya. Log dan screenshot berisi apa pun yang ditampilkan aplikasi, jadi periksa dulu sebelum dibagikan.
- **Kondisi.** Mode gelap, ukuran font, rotasi, offline, bahasa per aplikasi (Android 13 ke atas), dan izin aplikasi. Tidak semua aplikasi mengikuti: yang tidak punya mode gelap tampak sama, yang mengunci posisi tegak tidak berputar (halaman memberi tahu), dan ada yang baru berubah setelah **Buka ulang aplikasi**. Saat perangkat dilepas, halaman ditutup lebih dari 5 menit, atau server dihentikan dengan normal, semuanya dikembalikan seperti semula.
- **Performa.** Waktu cold start (5 kali, nilai tengah, batas 5 detik dari Android vitals), memori (PSS), CPU, dan persentase frame patah-patah tiap 2 detik; ekspor CSV.
- **Rekam dan putar ulang.** Ketukan disimpan berdasarkan elemennya (id, teks, atau deskripsi), bukan posisi, jadi tetap jalan di ukuran layar lain. Posisi hanya dipakai bila elemennya tidak bisa dikenali (game, peta); langkah seperti itu ditandai di hasilnya. Tambahkan pemeriksaan "teks ini tampil/tidak tampil". Tes berhenti di langkah pertama yang gagal, atau bila aplikasinya crash, dan tiap langkah punya screenshot. Password yang diketik saat merekam tidak disimpan; nilainya diminta setiap kali tes dijalankan.

## Modul API Testing

Tampilan dan cara kerjanya mengikuti Postman: collection di kiri, tab request di kanan, respons di bawahnya.

- **Collection** berisi folder dan request (folder bisa bertingkat). Klik sekali membuka tab pratinjau (nama miring) yang diganti klik berikutnya; klik dua kali, mengubah, atau mengirimnya membuat tab itu tetap. Urutan diatur dengan menyeret, dan menu **…** (atau klik kanan) berisi tambah, jalankan, ganti nama, duplikat, ekspor, dan hapus.
- **Impor dan ekspor.** Collection Postman v2.0/v2.1, environment, globals, dan perintah cURL (juga bisa ditempel langsung di kolom alamat). Ekspor menghasilkan file v2.1 yang bisa dibuka lagi di Postman. File yang diunggah request harus dipilih ulang, dan OAuth 2.0 diambil sebagai Bearer token.
- **Request:** method, alamat, Params (dua arah dengan alamat, termasuk path variable `:id`), Authorization (Bearer, Basic, API key, atau ikut folder/collection di atasnya), Headers, Body (form-data dengan file, x-www-form-urlencoded, raw, binary, GraphQL), Scripts, Settings, dan Docs. Setiap tabel bisa diedit sebagai teks lewat **Bulk edit**.
- **Variabel** `{{nama}}` berwarna biru bila ada nilainya dan merah bila belum; mengetik `{{` menampilkan pilihannya. Urutannya: script, environment, collection, globals. Variabel dinamis seperti `{{$guid}}` dan `{{$timestamp}}` juga ada. Request dengan alamat yang variabelnya kosong tidak dikirim, dan nilainya bisa langsung diisi dari pesan itu.
- **Script** pre-request dan post-response memakai `pm` Postman: `pm.test`, `pm.expect`, `pm.response`, `pm.environment`, `pm.sendRequest`, dan lainnya. Ada contoh siap pakai di sampingnya. `require()` tidak didukung.
- **Respons:** Rapi, Mentah, Pratinjau, pencarian, cookie, header, hasil tes, rincian waktu, dan request yang benar-benar dikirim beserta redirect-nya. Jawaban bisa disimpan sebagai contoh di bawah request.
- **Jalankan** satu collection atau folder berurutan, dengan putaran, jeda, dan berhenti di kegagalan pertama. Request dianggap gagal bila ada tes yang gagal, tidak ada jawaban, atau statusnya 4xx/5xx tanpa tes.

**Yang dibagikan dan yang tidak.** Collection, environment, dan globals tersimpan di server (`DATA_DIR/api/`) untuk semua tester dan tidak ikut dihapus setelah 30 hari. Bila dua orang mengubah request yang sama, yang menyimpan belakangan ditanya dulu. Nilai variabel **Rahasia**, kolom **Nilai saya**, cookie, riwayat, dan tab yang terbuka hanya ada di browser masing-masing. Yang diketik langsung di Authorization, Headers, atau Body ikut tersimpan di collection, jadi pakai variabel rahasia untuk password dan token asli.

Request dikirim oleh server, bukan browser, jadi tidak terhalang CORS dan bisa menjangkau alamat yang bisa dijangkau server (misalnya lewat VPN server).

## Menjalankan

Butuh Node.js 22.19+ (syarat Lighthouse).

```powershell
npm install
```

Lalu unduh browser engine (sekali saja, sekitar 500 MB):

```powershell
npm run setup:browsers
```

Lalu jalankan:

```powershell
npm start
```

Buka <http://localhost:5177>. Untuk pengembangan, `npm run dev` me-restart server otomatis saat file di `server/` berubah. Perangkat yang terbuka menyambung ulang sendiri.

Cukup satu server: bila dashboard sudah berjalan, `npm start` kedua berhenti dengan pesan bahwa port-nya sudah dipakai.

### Konfigurasi (environment variable)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `5177` | Port HTTP |
| `HOST` | `127.0.0.1` | Pakai `0.0.0.0` agar bisa diakses tim QA lain di jaringan kantor |
| `QA_AUTH` | kosong | `user:password` untuk mengaktifkan HTTP Basic auth. **Wajib** diisi jika `HOST=0.0.0.0` |
| `MAX_SESSIONS` | `12` | Batas perangkat aktif bersamaan di server |
| `IDLE_MINUTES` | `15` | Sesi ditutup otomatis jika tidak ada interaksi |
| `POLL_MAX_FPS` | `30` | Frame rate maksimum WebKit/Firefox saat perangkat dipakai atau layarnya bergerak (`POLL_FPS` lama masih dibaca) |
| `POLL_IDLE_FPS` | `4` | Frame rate WebKit/Firefox saat layar diam |
| `BATCH_CONCURRENCY` | `2` | Jumlah perangkat yang diproses bersamaan dalam satu batch screenshot |
| `DATA_DIR` | `data/` di folder project | Folder hasil tersimpan semua modul (`batch/`, `sitecheck/`, `perf/`, `loadtest/`, `mobile/`, `apptest/`, tes tersimpan di `mobile-tests/`, load test per project di `load-plans/`, dan APK yang diunggah di `mobile-apks/`; APK disimpan sampai dihapus). Di Docker: `/app/data` di volume `qa-data` |
| `HISTORY_DAYS` | `30` | Berapa hari hasil disimpan (boleh pecahan, mis. `0.5`) |
| `HISTORY_MAX_GB` | `10` | Batas total ukuran hasil tersimpan; bila lewat, hasil paling lama dihapus lebih dulu |
| `ADB_PATH` | (dicari otomatis) | Lokasi `adb` untuk modul Aplikasi Mobile |
| `EMULATOR_PATH` | (dicari otomatis) | Lokasi emulator Android |
| `ANDROID_TOOLS_DIR` | `tools/` di folder project | Tempat Platform-Tools, emulator, versi Android, dan HP virtual |
| `MAX_EMULATORS` | `1` | HP virtual yang boleh menyala bersamaan. Tiap HP butuh sekitar 3 GB RAM |
| `EMULATOR_BOOT_SEC` | `600` | Berapa lama menunggu HP virtual menyala |
| `EMULATOR_SETTLE_SEC` | `120` | Berapa lama paling banyak menunggu HP virtual tenang setelah menyala, supaya ANR karena komputer sibuk tidak ikut tercatat |
| `EMULATOR_GPU` | kosong | Kosong: tester memilih **Stabil** atau **Lancar** di dashboard. `swiftshader` (prosesor) atau `host` (kartu grafis) mengunci pilihan itu untuk semua HP virtual |
| `EMULATOR_VULKAN` | kosong | `1` menyalakan Vulkan di HP virtual, misalnya untuk game yang membutuhkannya. Default mati: di GPU laptop Intel, aplikasi Flutter membuat layarnya kosong setelah beberapa kali dibuka. |
| `MOBILE_GRACE_SEC` | `300` | Berapa detik perangkat Android tetap dipegang setelah halamannya ditutup, sebelum dilepas dan dikembalikan seperti semula |
| `LIGHTHOUSE_CONCURRENCY` | `1` | Jumlah run Lighthouse bersamaan. Lebih dari 1 membuat skor performa kurang akurat |
| `LIGHTHOUSE_TIMEOUT_S` | `150` | Batas waktu satu run Lighthouse |
| `PERF_MAX_RUNS` | `100` | Batas run Lighthouse per pengukuran modul Performa (halaman × profil × run per halaman) |
| `STAGING_HOSTS` | (kosong) | Domain staging tambahan untuk cek link, dipisah koma (mis. domain staging agency). Sub-domainnya ikut. Pola umum (`dev.`, `staging.`, `localhost`, IP privat…) sudah dikenali tanpa ini |
| `LINK_CONCURRENCY` | `6` | Request cek link bersamaan per pengecekan (per perangkat atau per pengecekan Audit Situs) |
| `LINK_PER_HOST` | `2` | Request cek link bersamaan ke satu host |
| `SITECHECK_MAX_PAGES` | `500` | Batas halaman per pengecekan Audit Situs (daftar URL dan crawl) |
| `SITECHECK_CONCURRENCY` | `2` | Halaman yang dibuka bersamaan dalam satu pengecekan Audit Situs |

Contoh menjalankan untuk dipakai bersama di LAN:

```powershell
$env:HOST='0.0.0.0'; $env:QA_AUTH='qa:ganti-password-ini'; npm start
```

### Server tim (Docker)

Image dibangun dari image resmi Playwright (`mcr.microsoft.com/playwright:v1.65.2-noble`), yang sudah berisi Chromium, WebKit, Firefox, dan semua library sistemnya. Tag image harus sama dengan versi `playwright` di `package-lock.json`; ubah keduanya bersamaan saat upgrade.

```powershell
Copy-Item .env.example .env
```

Isi `QA_AUTH` di `.env` (wajib; compose menolak jalan tanpa itu), lalu:

```powershell
docker compose up -d --build
```

Buka `http://<server>:5177`. Hasil tersimpan ada di volume Docker `qa-data`, jadi tetap ada setelah `docker compose up -d --build` atau restart. Compose memberi `shm_size: 2gb` (Chromium crash dengan `/dev/shm` default 64 MB), `init: true` untuk proses browser, healthcheck ke `/api/health`, dan batas memori `QA_MEMORY` (default 6 GB, cukup untuk ±12 perangkat). Server tetap jangan dibuka ke internet publik.

### Test

```powershell
npm test
```

- `npm run test:unit`: fungsi murni (ZIP, PNG/diff, sanitasi input, URL, breakpoint, preset perangkat, asal engine dari error Playwright, konfigurasi dan ringkasan Lighthouse, penilaian security header, cookie, deteksi host staging, klasifikasi link, link yang tidak boleh direquest, cakupan crawl, penggabungan link antar halaman, batas skor Lighthouse, median 3 run, penurunan skor, statistik load test yang disimpan, APDEX dan vonis lulus/gagal, skenario load test (variabel dan fungsi, JSON path, daftar status, CSV, cookie per pengguna, penyamaran password/token, regular expression yang dihentikan setelah 500 ms, validasi langkah dengan nomornya), aturan `robots.txt` seperti Google, cek SEO per halaman di server, judul/description ganda, total axe per aturan) plus pengecek link terhadap server HTTP lokal (redirect, Basic Auth, cookie, batas 2 request per host) dan penyimpanan hasil di folder sementara (simpan tanpa rahasia, baca ulang setelah restart, folder run yang tidak selesai dibersihkan, hapus, batas hari dan ukuran, hasil yang sedang dipakai tidak dihapus), tanpa browser, ±4 detik.
- `npm run test:api`: modul API Testing: variabel, format Postman, cURL, dan script; server dengan API tiruan (kirim, simpan, dua tester sekaligus, restart); dan halamannya di Chromium
- `npm run test:home`: Beranda: aturan rekap (hasil terbaru per cek, masalah yang sudah beres hilang), dan halamannya di Chromium (server kosong, terisi, layar HP, server versi lama)
- `npm run test:web`: modul Tes Web dengan toko uji lokal ([tests/webtest-site.mjs](tests/webtest-site.mjs)), butuh browser Playwright, ±3 menit: merekam di Chromium, WebKit, dan Firefox (password tidak keluar dari halaman), memutar ulang di beberapa perangkat, langkah manual di iframe dari website lain, isi setiap alasan gagal, rekaman proses (rahasia tidak ikut), dan halamannya
- `npm run test:mobile`: modul Aplikasi Mobile dari awal sampai akhir dengan adb dan emulator tiruan ([tests/fake-adb.mjs](tests/fake-adb.mjs), [tests/fake-emulator.mjs](tests/fake-emulator.mjs)), tanpa HP, ±4 menit: termasuk unduhan yang terputus atau rusak, versi yang cocok untuk sebuah APK, uji otomatis di dua HP, aplikasi yang crash saat dibuka, dan uji yang dihentikan. Tes ini tidak membuktikan perilaku HP asli.
- `npm run test:smoke`: menjalankan server sungguhan di port acak beserta situs uji lokal, butuh browser Playwright, ±3 menit:
  - perangkat di Chromium, WebKit, dan Firefox: frame, inspect, breakpoint, audit, scroll, kondisi pengunjung;
  - **pemulihan crash** di ketiga engine, dengan mematikan proses sungguhan: proses browser dimatikan (perangkat dibuka ulang di URL yang sama, server tetap hidup), dimatikan lagi dalam 1 menit (dibuka di halaman kosong), dan proses render tab dimatikan (tab crash, perangkat dibuka ulang);
  - Lighthouse pada halaman ber-Basic Auth dengan iPhone, termasuk batal dan laporan HTML;
  - modul Performa: batas skor tetap (batas kiriman klien diabaikan, halaman dengan TBT tinggi ditandai), halaman 404 yang gagal diukur, perbandingan dengan pengukuran sebelumnya, `lighthouse.csv`, laporan, dan ZIP;
  - load test daftar URL: GET dan POST ke situs uji (body dan header terkirim, header rahasia tidak ditampilkan kembali), satu entri per detik, statistik per URL, CSV, dan penjaga: izin, batas pengguna, satu origin, link logout, satu load test sekaligus, Lighthouse ditolak selama load test;
  - load test skenario: toko uji ala Laravel (token CSRF di halaman, cookie sesi dan `XSRF-TOKEN`, redirect setelah login, API JSON, `PUT` dengan header `X-XSRF-TOKEN`): coba dengan 1 pengguna (password dan cookie tampil sebagai `•••`, password salah menghentikan langkah berikutnya, variabel tak dikenal ditolak dengan nomor langkahnya), lalu 4 pengguna dengan 2 akun CSV: tepat satu login per pengguna, cookie terpisah per pengguna, vonis lulus, setiap request beserta responsnya, `aggregate.csv`;
  - security header dan cek link di perangkat live (404, redirect berantai, link ke localhost, link dari JavaScript, anchor kosong), dan modul Audit Situs dengan crawl (hanya situs yang sama, redirect dicek sekali, halaman rusak tanpa cek, link logout tidak pernah direquest, `robots.txt`, noindex lewat header, halaman yang diblokir robots.txt, judul ganda, canonical ke localhost, tombol tanpa nama dari axe, `pages.csv`, `links.csv`, `security.csv`, `seo.csv`, `a11y.csv`);
  - batch dengan perbandingan A vs B dan sebelum/sesudah, ZIP, dan sitemap;
  - hasil tersimpan: tidak ada password staging atau header rahasia di disk, server di-restart lalu hasil keempat modul dibuka lagi (ringkasan, screenshot, laporan, CSV, ZIP), folder run yang tidak selesai dibersihkan, sebelum/sesudah dengan batch dari sebelum restart, dan hapus.

## Cara pakai singkat

1. Pilih **Set perangkat** (mis. *Standar: Desktop · Tablet · Mobile*), atau tambah satu per satu lewat:
   - tombol melayang **Add device** di kanan bawah (atau `Alt + N`), yang membuka daftar perangkat dengan pencarian dan ukuran custom, atau
   - kartu **Add another device** setelah perangkat terakhir, yang punya shortcut sekali klik untuk perangkat populer.
2. Ketik URL di bar atas, lalu **Buka**.
3. Berinteraksi langsung di layar perangkat mana pun. Klik layar dulu agar keyboard tertuju ke perangkat itu.
4. Untuk berpindah ke perangkat lain di kiri/kanan:
   - tombol bulat ‹ › di tepi area kerja (melompat satu perangkat), atau
   - scrollbar besar di bawah, atau
   - drag area kosong di sekitar perangkat, atau
   - Shift + scroll, atau `Alt + ←/→`.
5. Pakai ikon di header tiap perangkat untuk audit, inspect, laporan bug, kondisi pengunjung, salin login, putar, screenshot viewport, screenshot halaman penuh, atau tutup.
6. Buka **Log** di bawah untuk melihat console dan network error. Klik badge merah/kuning di perangkat untuk memfilter log perangkat tersebut.
7. Untuk situs staging berpassword, isi form login yang muncul di perangkat (sekali saja). Untuk screenshot banyak halaman, pakai **Batch**. Untuk security header, broken link, SEO, dan aksesibilitas seluruh situs, buka tab **Audit Situs**.

## Arsitektur

```
Browser QA (public/)                 Server Node (server/)
┌───────────────────────┐   WS /ws   ┌──────────────────────────────────┐
│ Pane perangkat ×N     │◀──frame────│ Session (1 per pane)             │
│  canvas + input       │──input────▶│  └ BrowserContext Playwright     │
│ URL bar, log, layout  │            │     (viewport, UA, DPR, touch)   │
└───────────────────────┘            │ Pool browser: 1 proses / engine  │
                                     └──────────────────────────────────┘
```

- **Satu WebSocket = satu perangkat.** Pesan JSON untuk perintah dan event, pesan biner untuk frame JPEG.
- **Chromium** memakai CDP `Page.startScreencast`. Frame hanya dikirim saat layar berubah, dan ack baru dikirim setelah frame terkirim, sehingga koneksi lambat tidak menumpuk frame.
- **Firefox** memakai `page.screencast` Playwright, yang juga berbasis compositor. Di halaman berat (filter blur, puluhan animasi CSS), screenshot Firefox turun ke 1–5 fps, sedangkan screencast tetap ±16–20 fps. Frame identik dibuang, dan selama satu frame masih dikirim hanya frame terbaru yang disimpan.
- **WebKit** memakai screenshot berkala, yang paling cepat di halaman biasa (30–40 fps). Bila 4 capture berturut-turut lebih lambat dari 150 ms (halaman berat), perangkat pindah otomatis ke `page.screencast` (±1,5–2× lebih cepat di halaman seperti itu), lalu kembali ke screenshot saat pindah halaman. Ketentuan screenshot berkala:
  - Frame yang identik dilewati.
  - Sampai `POLL_MAX_FPS` (30) selama ada input atau layar berubah, lalu turun ke `POLL_IDLE_FPS` (4) saat diam.
  - Begitu input masuk, capture langsung jalan tanpa menunggu tick berikutnya.
  - Saat bergerak, frame dikirim dengan kualitas JPEG 50 agar ringan. Setelah layar diam ±0,4 detik, satu frame tajam (kualitas 90) dikirim untuk membaca teks.
  - Capture memakai `caret: 'initial'`. Kursor teks tetap terlihat saat mengisi form, dan Playwright tidak perlu menyuntik style penyembunyi kursor di setiap frame (hemat ±15 ms per frame di Firefox). Kursor yang berkedip tidak dihitung sebagai gerakan.
  - Di Windows, timer Node tidak bisa tidur kurang dari ±15,6 ms. Jeda yang lebih pendek dilewati, jadi kecepatan capture sendiri yang menjadi pembatas.
  - Perangkat lain dengan engine yang sama turun ke 1 fps selama satu perangkat sedang dipakai, karena semua halaman satu engine berbagi satu proses browser.
- **Ukuran frame mengikuti ukuran tampil.** Browser QA melaporkan ukuran pane di layar (setelah zoom, dalam pixel layar). Chromium meng-encode frame tidak lebih besar dari itu, jadi Galaxy A55 di zoom Fit tidak lagi dikirim 960×2080.
- **Scroll dan gerakan mouse digabung.** Event wheel/mouse-move yang masih antre digabung dengan event berikutnya, jadi halaman mengikuti tangan dan tidak terus scroll sendiri setelah berhenti. Mouse move dilewati bila posisi pointer tidak berubah.
- **Tahan crash.**
  - Playwright kadang melempar error dari dalam dirinya sendiri, misalnya `Assertion error` di `WKPage._onTargetCreated` saat halaman WebKit menavigasi ulang dirinya ketika navigasi lintas-proses belum selesai. Server tidak ikut mati. Hanya perangkat engine itu yang sedang bernavigasi yang dibuka ulang di URL yang sama.
  - Bila proses browser mati, browser diluncurkan ulang dan perangkatnya dibuka ulang.
  - Bila hanya tab-nya yang crash (proses render mati, misalnya kehabisan memori di situs berat), perangkat itu dibuka ulang di URL yang sama.
  - Bila gagal lagi dalam 1 menit, perangkat dibuka di halaman kosong dan tester diberi tahu.
- **Sambung ulang otomatis.** Bila server restart atau koneksi putus, tiap perangkat menyambung ulang sendiri (1, 2, 4 … maks 10 detik, 8 kali) dan membuka URL terakhirnya.
- **Angka fps** di header tiap perangkat menunjukkan frame yang benar-benar tergambar per detik. Angka ini hanya muncul saat layar bergerak.
- **Mobile WebKit** tidak mendukung mouse wheel di Playwright, jadi scroll dijalankan langsung ke elemen di bawah jari.
- **Identitas perangkat** ([server/identity.js](server/identity.js)). Yang dilaporkan ke situs dibuat semirip perangkat aslinya:
  - **iPhone:** user agent Safari dengan versi iOS yang dibekukan (perilaku Safari sejak Safari 26), `navigator.platform = 'iPhone'`, `maxTouchPoints = 5`.
  - **iPad:** default situs desktop, yaitu user agent Safari macOS, `platform = 'MacIntel'` dan `maxTouchPoints = 5` (cara situs biasa mengenali iPad). Mode mobile memakai user agent `iPad; CPU OS …`.
  - **Android:** user agent preset, `platform = 'Linux armv81'`, serta Client Hints (`navigator.userAgentData`, header `Sec-CH-UA-*`) sebagai Chrome Android dengan model perangkatnya.
  - **Desktop Chromium:** user agent Chrome biasa (`Chrome/159.0.0.0`) tanpa `HeadlessChrome`, yang sering dianggap bot. Client Hints mengikuti Windows atau macOS (MacBook Air).
  - **Desktop WebKit:** mengaku Safari di macOS, karena Safari hanya ada di macOS.
  - Versi engine diambil langsung dari browser, jadi otomatis ikut saat Playwright di-update.
- **Hanya `http://` dan `https://`** yang boleh dibuka. `file://` dan protokol lain ditolak agar file server tidak terekspos.
- **Login.** Password staging dikirim bersama pesan `start` dan dipasang sebagai `httpCredentials` context Playwright untuk origin itu saja. Halaman utama yang menjawab 401 dengan `WWW-Authenticate: Basic` memicu pesan `auth_required` ke client. Login bersama memakai `context.storageState()` dari satu perangkat dan membuka ulang perangkat lain dengan state itu.
- **Kondisi pengunjung** ada di [server/conditions.js](server/conditions.js). Bahasa dan zona waktu adalah opsi context, jadi menggantinya membuka ulang perangkat (cookie dan storage dibawa). Terang/gelap dan reduced motion memakai `page.emulateMedia`. Chromium memakai CDP `Network.emulateNetworkConditions` dan `Emulation.setCPUThrottlingRate`; WebKit/Firefox memakai `context.setOffline` dan `context.route`.
- **Sinkron scroll**: init script di halaman melaporkan posisi scroll (maks. tiap 100 ms) lewat `exposeBinding`, berupa path elemen di atas layar + seberapa jauh di dalamnya + rasio scroll. Client meneruskannya sebagai `scroll_to` ke perangkat lain; posisi yang menumpuk di antrean diganti dengan yang terbaru.
- **Batch** berjalan di context terpisah lewat `openDevicePage()` yang sama dengan pane live. API: `POST /api/batch` (opsional `compare: {mode: 'origin', origin}` atau `{mode: 'batch', id}`), `GET /api/batches`, `GET /api/batch/:id`, `GET /api/batch/:id/shot/:i` (`?thumb=1` untuk thumbnail, `?v=b` untuk gambar pembanding, `?v=diff` untuk gambar perbedaan), `GET /api/batch/:id/zip`, `DELETE /api/batch/:id`, `POST /api/sitemap`.
- **Security header dan cek link** memakai `http`/`https` Node langsung ([server/probe.js](server/probe.js)), bukan browser: hanya status dan header yang dibutuhkan, sertifikat TLS bisa dibaca dari koneksinya, dan error sertifikat tidak menghentikan request (dilaporkan sebagai temuan). Redirect diikuti satu per satu supaya tiap lompatan tercatat. Link dikumpulkan dari DOM perangkat lewat `page.evaluate`, lalu dicek di luar antrean input, jadi perangkat tetap bisa dipakai selama pengecekan.
- **Audit Situs** ([server/sitecheck.js](server/sitecheck.js)) membuka halaman lewat `openDevicePage()` (Chromium, identitas perangkat yang dipilih), mengumpulkan link dengan `collectLinksInPage` yang sama, lalu mengecek security dan link di latar belakang lewat satu pengecek link bersama, jadi tiap URL hanya diminta sekali per pengecekan. SEO dan axe berjalan di halaman yang masih terbuka (`auditForSite` di [server/audit.js](server/audit.js), maksimal 30 detik per halaman); `robots.txt` diambil sekali per origin lewat `context.request` (cookie dan password ikut); cek yang butuh server atau banyak halaman ada di [server/seo.js](server/seo.js). API: `POST /api/sitecheck` (`{mode: 'list', urls}` atau `{mode: 'crawl', start, maxPages}`, plus `deviceId`, `checks`, `auth`, `storageState`), `GET /api/sitechecks`, `GET /api/sitecheck/:id`, `GET /api/sitecheck/:id/page/:u`, `GET /api/sitecheck/:id/{pages,links,security,seo,a11y}.csv`, `DELETE /api/sitecheck/:id` (`?purge=1` untuk menghapus).
- **Performa** ([server/perf.js](server/perf.js)) memasukkan run satu per satu ke antrean Lighthouse yang sama dengan panel Audit sebagai run latar belakang (`background: true`), jadi run tester selalu didahulukan. Laporan HTML tidak disimpan di memori seperti run Audit (`keepReport: false`) tapi ditulis ke disk. API: `POST /api/perf` (`{urls, profiles: ['mobile', 'desktop'], repeat: 1|3, compareWith, auth, storageState, locale}`), `GET /api/perfs`, `GET /api/perf/:id`, `GET /api/perf/:id/item/:i`, `GET /api/perf/:id/report/:i` (`?download=1`), `GET /api/perf/:id/lighthouse.csv`, `GET /api/perf/:id/zip`, `DELETE /api/perf/:id` (`?purge=1` untuk menghapus). Pengukuran ditolak (`perf_load_running`) selama load test berjalan.
- **Load test** ([server/loadtest.js](server/loadtest.js)): setiap pengguna simulasi adalah satu loop async yang mengirim request berikutnya dari daftar setelah jawaban sebelumnya selesai diterima. Waktu respons dicatat di histogram dengan jarak 2 % (persentil akurat sampai ±2 %, memori tetap berapa pun jumlah request), per detik dan per URL. Skenario ([server/scenario.js](server/scenario.js)): variabel `${...}` dan fungsi, JSON path, daftar status, CSV, cookie jar per pengguna, penyamaran rahasia, dan regular expression yang dijalankan di worker thread dengan batas 500 ms (worker dihentikan dan dibuat lagi bila lewat). Body respons hanya dibaca (dan didekompresi, maks. 8 MB) bila ada nilai yang diambil, cek teks/JSON, atau bila responsnya dibuka. Respons yang disimpan untuk dilihat ([server/load-log.js](server/load-log.js)) selama tes hanya ditahan seperti saat diterima; penyamaran dan penulisannya ke `responses.bin` dikerjakan setelah tes selesai, supaya waktu yang diukur tidak terpengaruh. API: `POST /api/loadtest` (daftar URL: `{requests: [{method: 'GET'|'POST', url, body, headers}], ...}`; skenario: `{origin, steps: [{name, method, url, headers, body, once, follow, extract: [{name, from: 'json'|'regex'|'header'|'cookie', expr, pick: 'first'|'random', fallback}], assert: [{type: 'status'|'text'|'not_text'|'json'|'max_ms', value}]}], data: {name, text, mode: 'user'|'iteration'}, onError: 'next'|'continue', ...}`; keduanya juga `users, loops` (atau `durationSec`), `rampSec, thinkMs, criteria: {p95Ms, errorPct}, consent: true, auth, storageState, locale`), `POST /api/loadtest/try` (skenario yang sama, satu pengguna satu putaran, tanpa `consent`; maks. 3 sekaligus), `GET /api/loadtests` (beserta batasnya), `GET /api/loadtest/:id`, `GET /api/loadtest/:id/requests` (`?step=&user=&result=ok|fail&from=&limit=`), `GET /api/loadtest/:id/sample/:n` (satu request dengan responsnya), `GET /api/loadtest/:id/timeline.csv`, `GET /api/loadtest/:id/aggregate.csv`, `GET /api/loadtest/:id/errors.csv`, `GET /api/loadtest/:id/requests.csv`, `DELETE /api/loadtest/:id` (`?purge=1` untuk menghapus).
- **Tes Web** ([server/webtest.js](server/webtest.js)): perekam ([server/webtest-page.js](server/webtest-page.js)) dipasang di halaman perangkat live yang dibuka dengan `record: true` dan melaporkan langkah lewat WebSocket yang sama. Setiap elemen dicatat dengan beberapa cara (`data-testid`, id, nama, teks, letak) beserta urutannya, dan pencarian saat diputar ulang memakai kode yang sama persis dengan saat direkam. Tes disimpan sebagai file di `DATA_DIR/web-tests/`. API: `GET /api/webtest`, `POST /api/webtest/tests`, `GET|DELETE /api/webtest/tests/:id`, `POST /api/webtest/runs`, `GET|DELETE /api/webtest/runs/:id` (`?purge=1` untuk menghapus), `GET /api/webtest/runs/:id/shot/:perangkat/:langkah`, `POST /api/webtest/runs/:id/hand/:perangkat` (`{ok}`, melanjutkan langkah manual). Layar langkah manual lewat WebSocket `/ws/webtest`, yang meminjamkan halaman tes itu sendiri (`GuestSession` di [server/session.js](server/session.js)).
- **Aplikasi Mobile** ([server/mobile.js](server/mobile.js)): semua lewat proses `adb` ([server/adb.js](server/adb.js)), tanpa aplikasi tambahan di HP. Layar diambil dengan `screencap` berulang dan hanya dikirim bila berubah. Satu WebSocket `/ws/mobile` = satu perangkat; halaman dari origin lain ditolak, karena browser mengizinkan situs mana pun membuka WebSocket ke localhost. Nilai dari tester selalu dikutip sebelum masuk shell HP, dan hanya perintah yang terdaftar yang bisa dipanggil. Elemen layar dibaca dengan `uiautomator dump` ([server/mobile-ui.js](server/mobile-ui.js)).
- **Uji APK** ([server/apptest.js](server/apptest.js)): katalog XML Google dibaca langsung dan tiap unduhan dicek SHA-1-nya ([server/android-sdk.js](server/android-sdk.js)), manifest biner APK dibaca tanpa alat tambahan ([server/apk.js](server/apk.js)), dan emulator dijalankan tanpa jendela ([server/virtual.js](server/virtual.js)). Uji otomatis memakai sesi perangkat yang sama dengan layar live. Layar dan sentuhan HP virtual lewat gRPC emulator, hanya di komputer ini dan dengan token ([server/emulator-screen.js](server/emulator-screen.js)); bila gagal, kembali ke screenshot adb. API: `GET /api/mobile/lab`, `POST|DELETE /api/mobile/sdk`, `POST /api/mobile/apks?name=`, `POST /api/mobile/virtual`, `POST /api/mobile/apptest`, `GET|DELETE /api/mobile/apptest/:id` (`?purge=1` untuk menghapus), `GET /api/mobile/apptest/:id/results.csv`.
- **API Testing** ([server/api-send.js](server/api-send.js), [server/api-store.js](server/api-store.js)): browser mengisi variabel dan menjalankan script, server mengirim request apa adanya lewat `http`/`https` Node (header dobel dan urutannya tetap, redirect dan cookie dicatat). Collection bisa berasal dari orang lain, jadi script-nya jalan di worker dalam iframe `sandbox` dengan CSP `default-src 'none'`: tidak bisa membaca halaman, login, atau jaringan, dan dihentikan setelah 10 detik. Satu-satunya jalan keluar adalah `pm.sendRequest`, lewat server. Setiap request punya nomor revisi untuk mendeteksi dua orang yang menyimpan bersamaan.
- **Hasil tersimpan** ([server/store.js](server/store.js)): satu folder per hasil, `DATA_DIR/<modul>/<id>/`, berisi file-nya sendiri (PNG, laporan HTML), `job.json.gz` (semua yang dibutuhkan halaman hasil, CSV, dan ZIP) dan `meta.json` (baris di daftar riwayat). `meta.json` ditulis terakhir, jadi folder tanpa `meta.json` adalah run yang tidak selesai dan dihapus saat server mulai. Hanya baris riwayat yang disimpan di memori; hasil dibaca dari disk saat dibuka, dan beberapa yang terakhir dibuka di-cache. Job yang sedang berjalan tetap di memori dan baru ditulis saat selesai. Pembersihan (umur dan ukuran) jalan saat server mulai dan tiap 10 menit. `DELETE …?purge=1` di tiap modul menghapus hasil dari disk.
- **Diff piksel** ([server/png.js](server/png.js)) memakai decoder/encoder PNG sendiri (zlib Node, tanpa library native) dan berjalan di worker thread ([server/diff-worker.js](server/diff-worker.js)), jadi stream perangkat live tidak tersendat. Piksel dianggap berbeda bila selisih RGB-nya > 48 (mengabaikan noise anti-aliasing). Area yang hanya ada di satu gambar dihitung berubah. Halaman di atas 60 juta piksel hanya dibandingkan bagian atasnya.
- **Inspect dan audit** berjalan di dalam halaman lewat `page.evaluate`, jadi hasilnya sama di ketiga engine dan tidak terhalang CSP situs. Stylesheet lintas domain (yang tidak bisa dibaca halaman) diambil lewat `context.request` dengan cookie dan password perangkat itu. axe-core disuntik sekali per dokumen.
- **Bar perangkat** ([public/chrome.js](public/chrome.js)) hanya digambar di browser QA, di luar canvas. Halaman dan screenshot tidak berubah. Ukurannya dalam pixel CSS lalu diskalakan dengan zoom pane (CSS `zoom`).

File utama:

- [server/index.js](server/index.js): HTTP, WebSocket, Basic auth, batas sesi
- [server/session.js](server/session.js): siklus hidup browser, streaming, input, log
- [server/devices.js](server/devices.js): daftar preset perangkat (tambah/kurangi di sini)
- [server/identity.js](server/identity.js): user agent, `navigator.platform`, touch dan Client Hints per perangkat
- [server/batch.js](server/batch.js): screenshot batch, pembacaan sitemap, ZIP berisi galeri dan CSV
- [server/sitecheck.js](server/sitecheck.js): modul Audit Situs (daftar URL dan crawl, ringkasan seluruh situs, CSV)
- [server/seo.js](server/seo.js): SEO dan aksesibilitas seluruh situs: `robots.txt`, header `X-Robots-Tag`, alamat staging di tag meta, judul/description ganda, total axe per aturan
- [server/perf.js](server/perf.js): modul Performa (antrean Lighthouse latar belakang, batas skor, median, perbandingan, CSV dan ZIP)
- [server/loadtest.js](server/loadtest.js): load test (pengguna simulasi, langkah skenario, histogram waktu respons, APDEX, vonis, aturan berhenti sendiri, CSV)
- [server/load-log.js](server/load-log.js): daftar setiap request load test dan batas respons yang disimpan
- [server/load-plans.js](server/load-plans.js): load test tersimpan per project, dan form dari sebuah hasil
- [server/scenario.js](server/scenario.js): bagian skenario load test (variabel dan fungsi, JSON path, CSV, cookie per pengguna, penyamaran rahasia, regular expression dengan batas waktu)
- [server/webtest.js](server/webtest.js), [server/webtest-play.js](server/webtest-play.js), [server/webtest-page.js](server/webtest-page.js), [server/webtest-film.js](server/webtest-film.js), [public/webtest-steps.js](public/webtest-steps.js), [public/webtest-film.js](public/webtest-film.js), [public/webtest-timeline.js](public/webtest-timeline.js): modul Tes Web (tes dan hasil, pemutar langkah, perekam dan pencari elemen di halaman, rekaman proses, aturan langkah, pemutar rekaman dan pengatur waktunya)
- [server/mobile.js](server/mobile.js), [server/adb.js](server/adb.js), [server/mobile-ui.js](server/mobile-ui.js), [server/mobile-report.js](server/mobile-report.js): modul Aplikasi Mobile (sesi perangkat, perintah adb dan pembaca output-nya, elemen layar dan langkah tes, laporan bug)
- [server/apptest.js](server/apptest.js), [server/virtual.js](server/virtual.js), [server/android-sdk.js](server/android-sdk.js), [server/apk.js](server/apk.js): Uji APK (uji otomatis, HP virtual, unduhan versi Android, pembaca APK)
- [server/api-store.js](server/api-store.js), [server/api-send.js](server/api-send.js): modul API Testing (collection dan environment di disk, pengirim request)
- [server/conditions.js](server/conditions.js): kondisi pengunjung, pembatasan jaringan/CPU, skrip sinkron scroll
- [server/store.js](server/store.js): hasil tersimpan semua modul (simpan, baca, hapus, batas hari dan ukuran)
- [server/overview.js](server/overview.js): rekap semua modul untuk Beranda (`GET /api/overview`)
- [server/zip.js](server/zip.js): penulis ZIP kecil tanpa dependensi
- [server/png.js](server/png.js), [server/diff-worker.js](server/diff-worker.js): decode/encode PNG dan diff piksel untuk perbandingan visual
- [server/inspect.js](server/inspect.js): box model di bawah kursor, elemen yang di-pin, breakpoint CSS
- [server/audit.js](server/audit.js): axe-core dan cek SEO/responsif (panel Audit dan Audit Situs), sorot elemen
- [server/lighthouse.js](server/lighthouse.js): antrean Lighthouse, emulasi perangkat, Basic Auth per origin, laporan HTML
- [server/security.js](server/security.js), [server/links.js](server/links.js), [server/probe.js](server/probe.js): security header, cek link (pengumpulan, antrean per host, deteksi staging), request HTTP dengan identitas perangkat
- [public/app.js](public/app.js): UI, pane perangkat, penerusan input, log
- [public/home.js](public/home.js), [public/home.css](public/home.css): Beranda
- [public/logins.js](public/logins.js), [public/batch.js](public/batch.js), [public/report.js](public/report.js), [public/conditions.js](public/conditions.js): login staging, batch, laporan bug, kondisi pengunjung
- [public/chrome.js](public/chrome.js), [public/inspect.js](public/inspect.js), [public/audit.js](public/audit.js), [public/checks.js](public/checks.js): bar perangkat, inspect, audit, tampilan security header dan link
- [public/sitecheck.js](public/sitecheck.js), [public/site-advice.js](public/site-advice.js), [public/site-score.js](public/site-score.js): halaman modul Audit Situs, rekomendasi per temuan (EN dan ID), dan perhitungan nilai 0–100
- [public/perf.js](public/perf.js), [public/loadtest.js](public/loadtest.js), [public/scenario.js](public/scenario.js), [public/jmx.js](public/jmx.js), [public/load-projects.js](public/load-projects.js): halaman modul Performa, tab Lighthouse dan Load test, editor skenario load test, import test plan JMeter, load test per project
- [public/mobile.js](public/mobile.js), [public/mobile-lab.js](public/mobile-lab.js), [public/mobile-tests.js](public/mobile-tests.js), [public/mobile-strings.js](public/mobile-strings.js): halaman modul Aplikasi Mobile
- [public/icons.js](public/icons.js), [public/result-parts.js](public/result-parts.js): ikon garis Audit Situs dan Performa, dan bagian bersama halaman hasil Lighthouse dan load test (ringkasan, kartu angka, batang dengan batas)
- [public/dom.js](public/dom.js): helper DOM, toast dan dialog
- [public/apitest.js](public/apitest.js) (daftar, tab, dialog) dan `public/api-*.js`: tampilan modul API Testing: model request dan variabel (`api-model`), Postman dan cURL (`api-convert`), script (`api-script`), editor, respons, runner, dan teksnya
- [tests/](tests/): unit test dan smoke test (`npm test`)
- [Dockerfile](Dockerfile), [docker-compose.yml](docker-compose.yml), [.env.example](.env.example): server tim

## Keterbatasan

- **Tes Web tidak merekam semuanya.** Isi iframe (form pembayaran, peta, video), upload file, drag, hover saja, dan daftar dengan beberapa pilihan tidak terekam; dashboard memberi tahu untuk iframe, file, dan daftar itu. CAPTCHA dan kode OTP asli tidak dikerjakan otomatis: pakai langkah **Lakukan manual**, atau lingkungan uji tanpa itu.
- **Aplikasi Mobile belum dicoba di HP fisik.** Yang sudah dicoba: emulator asli Android 14 dan adb tiruan. Merek HP bisa membatasi perintah tertentu; pesannya ditampilkan apa adanya.
- **HP virtual memakai Android dari Google**, bukan software Samsung, Xiaomi, atau merek lain. Versi Android dan ukuran layarnya sama, tetapi penghemat baterai, kamera, dan keyboard bawaan merek tetap perlu HP asli. Waktu buka dan memorinya hanya untuk perbandingan antar versi aplikasi.
- **Uji APK menemukan crash, bukan tampilan yang salah.** Layar yang berantakan harus dinilai dari screenshot-nya. Split APK (`.apks`, `.xapk`) dan `.aab` tidak didukung; minta satu APK universal.
- **Menyalakan HP virtual lama**: beberapa menit di laptop biasa, lebih lama bila komputer sedang sibuk. Saat CPU penuh, layarnya bisa hitam atau putih dulu dan Android bisa melaporkan "tidak merespons"; tutup program berat lain. Selama menyala, halamannya menunjukkan persentase, langkah yang sedang berjalan, dan perkiraan sisa waktu menurut penyalaan sebelumnya (`tools/avd/<HP>.avd/wqa-boot.json`); HP terbuka sendiri begitu siap.
- **Layar HP fisik berupa screenshot beruntun**, jadi geraknya patah-patah (perkiraan 1–3 gambar per detik). HP virtual memakai jalur layar emulator sendiri: di laptop Intel sekitar 25 gambar per detik dengan **Lancar** dan 5–10 dengan **Stabil** (gambar hanya dikirim saat layarnya berubah), lebih pelan selama beberapa menit pertama dan saat laptop memakai baterai. Untuk menilai kehalusan animasi, lihat langsung di HP atau rekam video.
- **adb hanya bisa mengetik huruf, angka, dan simbol biasa** (tanpa emoji atau huruf beraksen). Layar yang melarang screenshot (perbankan, password) tampil hitam.
- **Rekam dan putar ulang membaca elemen Android.** Game, peta, dan sebagian aplikasi Flutter tidak menyediakannya, jadi pemeriksaan teks tidak berlaku di sana dan ketukannya memakai posisi.
- **Modul Aplikasi Mobile tidak berlaku di Docker.** Container tidak melihat HP di USB; jalankan server langsung di komputer yang tersambung ke HP.
- **Load test dari satu mesin.** Beban dikirim dari server QA, jadi dibatasi oleh CPU dan jaringan server itu, dan semua request datang dari satu IP: firewall atau CDN bisa membatasi atau memblokirnya (403/429), dan cache CDN bisa membuat hasilnya lebih baik daripada server origin-nya. Request berupa HTTP biasa tanpa browser: JavaScript, gambar, dan panggilan API halaman tidak dijalankan, jadi 200 pengguna load test lebih ringan daripada 200 pengunjung sungguhan. Untuk uji beban besar (ribuan pengguna, dari banyak lokasi), pakai layanan khusus.
- **Skenario load test bukan JMeter penuh.** Yang ada: langkah berurutan, langkah sekali per pengguna, redirect, cookie per pengguna, variabel dari CSV dan dari respons, fungsi dasar, cek respons, dan laporan ala JMeter. Yang tidak ada: if/loop/controller lain, timer per langkah, upload file (multipart), WebSocket, beban dari banyak mesin, dan impor file `.jmx`. Token CSRF harus diambil sendiri dengan langkah dan nilai dari respons (lihat bantuan **Variabel dan fungsi** di editor).

- **Versi iOS asli tidak bisa diemulasikan lewat user agent.** Safari membekukan versi iOS di user agent sejak Safari 26, jadi header hanya menulis "UA iOS". Yang relevan untuk laporan bug adalah versi engine (mis. WebKit 27.2).
- **WebKit bukan iOS Safari asli.** Engine-nya sama, jadi sebagian besar bug layout/CSS Safari tertangkap. Perilaku khusus iOS (toolbar Safari, keyboard virtual, `100vh` dinamis, fitur sistem) tidak tersimulasi. Untuk itu tetap perlu perangkat asli atau Xcode Simulator di macOS.
- **Chromium dengan preset Android sama dengan device mode Chrome DevTools**, bukan Chrome Android asli.
- **Kehalusan stream tergantung CPU server.** Di laptop pengembang terukur saat scroll terus-menerus:
  - Chromium sekitar 30 fps, iPhone (WebKit) sekitar 40 fps, iPad (WebKit) sekitar 25 fps.
  - Desktop Firefox sekitar 18–24 fps. Pembatasnya proses event wheel Firefox sendiri (±25 ms per event). Scroll di Firefox sengaja tetap memakai event wheel asli agar scroll-snap, smooth scroll dan listener `wheel` situs teruji apa adanya.
  - Layar besar di WebKit lebih berat di-capture karena dirender pada DPR 2. Makin banyak perangkat yang bergerak bersamaan, makin rendah fps masing-masing.
  - Halaman berat (contoh: puluhan animasi skeleton, filter blur, 100+ gambar) tetap lambat di WebKit, sekitar 3–7 fps. WebKit headless di Windows merender tanpa GPU. Chromium tetap mulus di halaman yang sama.
- **Tiap perangkat aktif butuh kira-kira 150–400 MB RAM di server.** Sesuaikan `MAX_SESSIONS` dengan kapasitas mesin. Batch screenshot memakai browser yang sama, jadi batch besar ikut memperlambat stream live selama berjalan.
- **Pembatasan jaringan di WebKit dan Firefox hanya perkiraan.** Playwright tidak punya throttling untuk kedua engine itu. Halaman (HTML) hanya mendapat tambahan latency; gambar, CSS, JS dan request lain mendapat latency plus waktu transfer dari bandwidth yang dibagi semua request perangkat itu. WebSocket dan streaming tidak diperlambat, dan cache browser tidak dipakai selama pembatasan aktif. Untuk angka waktu muat yang bisa dipercaya, pakai Chromium. Perlambatan CPU hanya ada di Chromium.
- **Sinkron scroll mengikuti scroll halaman utama** (`window`). Situs yang menggulir di dalam elemen sendiri (mis. smooth-scroll berbasis transform) tidak ikut tersinkron.
- **Bar perangkat adalah perkiraan.** Tinggi bar memakai ukuran umum (status bar, Safari, Chrome) dan ukuran layar dari Playwright bila ada. Bar Safari/Chrome yang mengecil saat scroll, keyboard virtual, dan toolbar iOS 26 yang mengambang tidak disimulasikan. Pakai untuk melihat posisi elemen terhadap bar, bukan untuk ukuran pixel yang pasti.
- **Diff piksel tidak memahami pergeseran.** Bila satu elemen di atas bertambah tinggi, semua yang di bawahnya bergeser dan ikut dihitung berubah, jadi Δ % bisa besar walau perubahannya kecil. Badge ↕ dan daftar area berubah membantu menemukan titik awalnya. Konten dinamis (jam, slider acak, iklan, video) juga terhitung.
- **Audit otomatis menemukan sebagian masalah saja.** axe-core menangkap kira-kira sepertiga masalah aksesibilitas; navigasi keyboard, urutan fokus, dan screen reader tetap perlu dicek manual. Audit tidak memeriksa iframe.
- **SEO di Audit Situs dicek dari tampilan desktop**, seperti link. `robots.txt` dibaca dengan aturan Google untuk Googlebot (grup `Googlebot` bila ada, selain itu `*`); mesin pencari lain bisa berbeda. Judul dan description ganda hanya dibandingkan di antara halaman yang ikut dicek. hreflang hanya dicek ada tidaknya dan alamat staging-nya, bukan apakah halaman tujuannya menautkan balik. Di Audit Situs, axe menyimpan 3 contoh elemen per aturan per halaman (panel Audit: 15).
- **Lighthouse selalu Chromium.** Skornya menunjukkan halaman di Chromium dengan layar perangkat itu (di modul Performa: layar standar Lighthouse), bukan di Safari atau Firefox. Halaman dimuat ulang dari awal, jadi status yang dibuat dengan klik di perangkat (menu terbuka, isi form, langkah checkout) tidak ikut; login lewat cookie dan Basic Auth ikut. localStorage tidak ikut. Skor performa bisa berbeda beberapa poin antar-run dan tergantung beban server; pakai **3× (lebih stabil)** di modul Performa untuk angka yang lebih stabil. Saat server juga melayani banyak perangkat live atau batch, skor performa bisa sedikit lebih rendah dari aslinya; bandingkan sebelum/sesudah di kondisi server yang mirip.
- **Security header dibaca dari request server, bukan dari browser perangkat.** Header biasanya sama, tapi CDN atau WAF yang membedakan bot bisa memberi header lain. Sertifikat dinilai dengan daftar CA bawaan Node (Mozilla), sama seperti browser umum. Cek ini tidak menggantikan penetration test: tidak ada XSS, SQL injection, atau scan port.
- **Cek link berjalan dari server.** Situs yang memblokir bot (LinkedIn, sebagian situs ber-Cloudflare) bisa menjawab 403/999 walau link itu normal di browser; karena itu hasilnya "Cek", bukan "Masalah". Link di dalam iframe, `srcset` selain gambar yang dipakai, `background-image` di CSS, dan `#anchor` di halaman lain tidak dicek. Modul Audit Situs mengumpulkan link dari tampilan desktop; menu yang hanya muncul di mobile tidak ikut (cek link di perangkat mobile lewat panel Audit). Crawl hanya mengikuti link `<a>` yang ada di halaman; halaman yang hanya bisa dicapai lewat form, pencarian, atau login lain tidak ditemukan. Pola link yang tidak direquest (logout, hapus, keranjang) bisa sesekali mengenai halaman biasa, misalnya `/cara-hapus-akun`; halaman itu tampil sebagai Info, bukan dilewati diam-diam.
- **Inspect membaca elemen teratas di titik kursor** (`elementFromPoint`). Elemen di dalam iframe dan shadow DOM tertutup tidak bisa dipilih.
- **Password staging terikat ke satu context per situs.** Pindah ke situs lain yang juga berpassword membuat perangkat dibuka ulang (±1 detik); cookie dan localStorage ikut dibawa.
- **Hasil yang sedang berjalan saat server berhenti tidak tersimpan.** Batch, pengecekan, pengukuran, atau load test yang belum selesai saat server restart hilang (foldernya dibersihkan saat server mulai); jalankan ulang setelahnya. Hasil yang sudah selesai tetap ada.
- **Hasil tersimpan terlihat oleh semua tester di server itu**, dan siapa pun bisa menghapusnya. URL, judul halaman, screenshot, body request load test (500 karakter pertama), dan request/respons load test (sampai 1.000 per tes, termasuk data apa pun yang tampil di halaman itu) ikut tersimpan; password staging, cookie, header rahasia, dan data CSV tidak, dan password, token, serta cookie sesi di dalamnya disimpan sebagai `•••`.
- **Password staging disimpan apa adanya di localStorage browser QA.** Jangan simpan password produksi atau akun pribadi di sini.
- **Server bisa membuka semua alamat yang terjangkau dari mesinnya**, termasuk staging dan jaringan internal. Itu memang tujuannya, jadi jangan buka server ini ke internet publik.
