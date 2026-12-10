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
| **Responsive Live** | `#/live` (default) | Perangkat live, screenshot batch, perbandingan visual, audit per perangkat. Lihat [Fitur Responsive Live](#fitur-responsive-live) |
| **Security & Link** | `#/sitecheck` | Security header dan broken link satu halaman, daftar URL, sitemap, atau seluruh situs (crawl), tanpa membuka perangkat live. Lihat [Modul Security & Link](#modul-security--link) |
| **Performa** | `#/perf` | Dua tab. **Lighthouse**: satu halaman, daftar halaman, atau sitemap, sebagai mobile dan/atau desktop, dengan batas skor dan perbandingan sebelum/sesudah deploy. **Load test**: banyak pengguna sekaligus ke satu situs (halaman GET dan API POST). Lihat [Modul Performa](#modul-performa) dan [Load test](#load-test) |

Pindah modul tidak menutup perangkat live: perangkat tetap berjalan di latar belakang, dan pengecekan yang sedang berjalan tetap jalan di server (progresnya tampil sebagai badge di tab modul).

## Fitur Responsive Live

- **Multi-perangkat sekaligus.** Desktop, tablet dan mobile tampil berdampingan dan live.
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
  - **Unduh ZIP** berisi PNG per folder perangkat, `index.html` (galeri) dan `summary.csv`. Hasil disimpan di server selama 1 jam, dan batch tetap berjalan walau jendelanya ditutup.
  - Identitas perangkat sama persis dengan pane live (user agent, Client Hints, DPR), dan memakai login staging serta login bersama yang aktif.
  - **Perbandingan visual** (pilihan **Bandingkan**):
    - **Dengan situs lain (A vs B)**: path yang sama juga diambil di situs B (mis. staging vs production) dan dibandingkan per piksel. Semua halaman A diambil dulu, baru halaman B, jadi password staging tidak bolak-balik ganti.
    - **Dengan batch sebelumnya (sebelum / sesudah)**: jalankan batch sebelum deploy, lalu batch baru dengan pilihan ini. URL dan perangkat yang sama dicocokkan.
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
  - **Cek link** (tombol tersendiri): semua link dan resource (gambar, script, CSS, favicon, iframe, video) di halaman seperti yang tampil di perangkat itu, termasuk yang ditambahkan JavaScript, dicek dari server. Tombol **Cek seluruh situs** di sebelahnya membuka modul Security & Link dengan crawl situs itu:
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

## Modul Security & Link

Security header dan broken link tanpa perlu membuka perangkat live. Penilaiannya sama dengan yang ada di panel Audit (lihat di atas), tapi untuk banyak halaman sekaligus.

- **Masukan:**
  - **Satu URL**, atau **Daftar URL** (satu per baris, maksimal 500);
  - **Sitemap**: dibaca seperti di Batch (termasuk sitemap index, `robots.txt`, dan `.xml.gz`), lalu masuk ke daftar URL untuk diperiksa dulu;
  - **Crawl situs**: mulai dari satu halaman, mengikuti link di situs yang sama (host yang sama, dengan atau tanpa `www.`), maksimal 25 / 50 / 100 / 250 / 500 halaman. File (PDF, gambar, ZIP, dan sejenisnya) dicek sebagai link tapi tidak dibuka sebagai halaman. Bila batasnya tercapai, jumlah halaman yang terlewat ditampilkan.
- **Dibuka sebagai desktop** (Chromium, MacBook Air 1440×900): security header sama untuk semua pengunjung, jadi tidak perlu memilih perangkat. Link yang ditambahkan JavaScript ikut terkumpul. Password staging dari menu **Login** dan login yang dibagikan dari perangkat ikut dipakai.
- **Aman untuk situs klien:**
  - link logout, hapus (`delete`, `remove`, `hapus`), unsubscribe, dan tambah ke keranjang tidak pernah direquest atau di-crawl, supaya login tester tidak terputus dan data situs tidak berubah. Di hasil, link ini tampil sebagai Info "tidak direquest";
  - batas request link sama dengan cek link biasa (6 bersamaan, 2 per situs), dan 2 halaman dibuka bersamaan.
- **Hasil:**
  - kartu ringkasan: halaman dicek, link rusak, link perlu dicek, link ke staging/lokal, #anchor tanpa target, halaman dengan masalah security;
  - **Link bermasalah**: tiap link sekali beserta halaman tempat link itu muncul, dengan saringan teks, level, dan halaman;
  - **Security header** per cek untuk seluruh situs (mis. "Content-Security-Policy · tidak ada · 40 dari 40 halaman"), karena header biasanya sama di semua halaman. Tombol **Halaman** menampilkan halaman mana saja yang bermasalah;
  - **Halaman**: status HTTP, chip security dan link, kedalaman crawl. Klik satu baris untuk detail lengkap (semua cek security, semua link, #anchor);
  - halaman yang rusak (4xx/5xx) tidak dicek lagi karena sudah tercatat sebagai link rusak, dan redirect ke halaman yang sudah ada (`/promo` → `/produk`) dicek sekali saja.
- **Ekspor CSV** di tiap tab: `links.csv` di tab Link bermasalah, `security.csv` di tab Security header, `pages.csv` di tab Halaman. CSV berisi semua baris, bukan hanya yang lolos saringan.
- **Riwayat**: hasil disimpan di server selama 1 jam (`BATCH_KEEP_MIN`). Pengecekan tetap berjalan walau modul atau tab ditutup, dan hasil terakhir dibuka lagi otomatis.

## Modul Performa

Dua tab di kanan judul: **Lighthouse** dan **Load test** (lihat [di bawah](#load-test)).

Tab **Lighthouse**: Lighthouse untuk banyak halaman sekaligus, dengan batas skor tetap dan perbandingan sebelum/sesudah deploy. Cara ukurnya sama dengan Lighthouse di panel Audit (lihat di atas).

- **Masukan**: satu URL, daftar URL, atau sitemap (dibaca ke daftar URL dulu).
- **Ukur sebagai**: **Mobile**, **Desktop**, atau **Mobile + desktop**, masing-masing dengan layar dan user agent perangkat yang dipilih. Defaultnya Pixel 8 (412 px) dan HD Laptop (1366 px), mendekati yang dipakai PageSpeed Insights. Throttling standar Lighthouse, jadi skornya sebanding dengan PageSpeed Insights.
- **Run per halaman**: sekali, atau **3×, ambil median**. Skor performa bisa naik-turun beberapa poin antar-run; 3 run lebih stabil tapi 3× lebih lama.
- **Batas** (tetap, sama untuk semua tester dan proyek supaya hasilnya bisa dibandingkan; tampil di form dan di hasil): Performa ≥ 50, Aksesibilitas ≥ 90, Praktik terbaik ≥ 90, SEO ≥ 90, LCP ≤ 2,5 dtk, CLS ≤ 0,1, TBT ≤ 200 ms. Batas LCP, CLS, dan TBT mengikuti ambang "baik" dari Google; TBT dipakai sebagai pengganti INP, yang tidak bisa diukur di lab. Untuk mengubahnya, ubah `LIMITS` di [server/perf.js](server/perf.js).
- **Bandingkan dengan** pengukuran sebelumnya (masih di server): halaman yang sama dicocokkan per URL dan profil. Selisih skor dan metrik tampil di bawah angkanya, dan skor yang turun 10 poin atau lebih ditandai.
- **Lama**: satu run ±20–30 detik, satu per satu. Form menampilkan perkiraan waktu sebelum mulai. Maksimal 100 run per pengukuran (`PERF_MAX_RUNS`), misalnya 50 halaman × mobile + desktop. Run Lighthouse dari panel Audit tetap didahulukan, jadi tester lain tidak tertahan.
- **Hasil**:
  - kartu: jumlah diukur, di bawah batas, turun 10+ poin, rata-rata performa per profil, gagal diukur;
  - tabel per halaman × profil: 4 skor, LCP, CLS, TBT. Nilai yang melewati batas diberi kotak merah. Saringan teks dan **Hanya yang di bawah batas atau turun**;
  - klik satu baris untuk detail: apa yang melewati batas, apa yang turun, skor, metrik, "Perbaiki dulu", dan laporan HTML Lighthouse lengkap;
  - halaman yang tidak bisa dimuat (404, timeout) tercatat "gagal diukur" dan tidak diulang.
- **Ekspor** (di atas tabel): **Ekspor CSV** (`lighthouse.csv`: skor, metrik dalam ms, batas yang dilewati, skor sebelumnya dan selisihnya) dan **ZIP** berisi CSV dan laporan HTML tiap halaman.
- **Riwayat**: hasil disimpan 1 jam (`BATCH_KEEP_MIN`). Untuk membandingkan sebelum dan sesudah deploy yang jaraknya lebih lama, naikkan `BATCH_KEEP_MIN`.

### Load test

Banyak pengguna simulasi mengirim request ke satu situs selama beberapa menit, untuk melihat seberapa kuat server, cache, dan CDN-nya. Request dikirim dari server QA sebagai HTTP biasa (`node:http` dengan keep-alive, tanpa browser): satu halaman adalah satu request, gambar, script, dan panggilan API-nya tidak ikut diambil kecuali dimasukkan ke daftar.

- **Halaman (GET)**: satu URL, daftar URL, atau sitemap (dibaca ke daftar URL dulu). Link logout, hapus, dan keranjang ditolak.
- **Request API (POST)**: URL, body (JSON atau teks), dan header (satu per baris, misalnya `X-Api-Key: abc`). Maksimal 10. Request POST benar-benar dikirim, berulang-ulang oleh setiap pengguna, jadi pakai endpoint yang tidak mengubah data (pencarian, perhitungan) atau lingkungan uji. Nilai header yang rahasia (`Authorization`, `Cookie`, token, API key) tidak ditampilkan kembali di hasil.
- Semua URL harus di satu origin: satu load test membebani satu situs. Password staging dari menu **Login** dan login yang dibagikan dari perangkat ikut dipakai.
- **Beban**: **Pengguna** (10 sampai 200), **Durasi** (30 detik sampai 5 menit), **Ramp-up** (pengguna masuk satu per satu selama waktu ini, paling lama setengah durasi, supaya titik saat server mulai melambat terlihat), dan **Jeda** antar-request per pengguna (± 50 %, atau tanpa jeda).
- **Batas tetap** (`LOAD_LIMITS` di [server/loadtest.js](server/loadtest.js)): paling banyak 200 pengguna selama 5 menit, 100 URL, 10 POST. Tes **berhenti sendiri** bila lebih dari 50 % request dalam 5 detik terakhir gagal, p95 5 detik terakhir lebih dari 10 detik, atau tidak ada jawaban sama sekali. Satu load test dalam satu waktu (untuk semua tester), dan tidak bersamaan dengan pengukuran Lighthouse modul Performa, karena keduanya saling mengganggu.
- **Izin**: tester harus mencentang bahwa ia berwenang memberi beban pada server itu, setiap kali memulai. Request dikirim dengan user agent `WEBARQ-QA-LoadTest/1.0`, jadi mudah dikenali (dan di-whitelist) di log server atau firewall.
- **Hasil** (diperbarui tiap detik selama berjalan):
  - kartu: jumlah request, rata-rata request per detik, p50, p95, p99, dan persentase error;
  - grafik per detik: request yang dijawab dan error, serta waktu respons p95. Arahkan kursor ke grafik untuk angka detik itu (jumlah pengguna, request, error, p50, p95);
  - tabel per URL: request, error, p50, p95, p99, waktu terlama, dan kode jawaban (misalnya `200 × 620 · 503 × 4`);
  - catatan bila banyak jawaban 403/429 (kemungkinan firewall atau CDN yang memblokir, bukan situsnya) atau 503 (server kelebihan beban).
- **Ekspor CSV**: `timeline.csv` (per detik) di atas grafik, `endpoints.csv` (per URL beserta total) di atas tabel.
- **Riwayat**: hasil disimpan 1 jam (`BATCH_KEEP_MIN`).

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
| `BATCH_KEEP_MIN` | `60` | Berapa menit hasil batch disimpan di server (folder temp `wqa-batch`) |
| `BATCH_DIR` | `<temp>/wqa-batch` | Folder hasil batch. Dikosongkan setiap server mulai |
| `LIGHTHOUSE_CONCURRENCY` | `1` | Jumlah run Lighthouse bersamaan. Lebih dari 1 membuat skor performa kurang akurat |
| `LIGHTHOUSE_TIMEOUT_S` | `150` | Batas waktu satu run Lighthouse |
| `PERF_MAX_RUNS` | `100` | Batas run Lighthouse per pengukuran modul Performa (halaman × profil × run per halaman) |
| `PERF_DIR` | `<temp>/wqa-perf` | Folder laporan HTML modul Performa. Dikosongkan saat pengukuran pertama setelah server mulai |
| `STAGING_HOSTS` | (kosong) | Domain staging tambahan untuk cek link, dipisah koma (mis. domain staging agency). Sub-domainnya ikut. Pola umum (`dev.`, `staging.`, `localhost`, IP privat…) sudah dikenali tanpa ini |
| `LINK_CONCURRENCY` | `6` | Request cek link bersamaan per pengecekan (per perangkat atau per pengecekan Security & Link) |
| `LINK_PER_HOST` | `2` | Request cek link bersamaan ke satu host |
| `SITECHECK_MAX_PAGES` | `500` | Batas halaman per pengecekan Security & Link (daftar URL dan crawl) |
| `SITECHECK_CONCURRENCY` | `2` | Halaman yang dibuka bersamaan dalam satu pengecekan Security & Link |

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

Buka `http://<server>:5177`. Compose memberi `shm_size: 2gb` (Chromium crash dengan `/dev/shm` default 64 MB), `init: true` untuk proses browser, healthcheck ke `/api/health`, dan batas memori `QA_MEMORY` (default 6 GB, cukup untuk ±12 perangkat). Server tetap jangan dibuka ke internet publik.

### Test

```powershell
npm test
```

- `npm run test:unit`: fungsi murni (ZIP, PNG/diff, sanitasi input, URL, breakpoint, preset perangkat, asal engine dari error Playwright, konfigurasi dan ringkasan Lighthouse, penilaian security header, cookie, deteksi host staging, klasifikasi link, link yang tidak boleh direquest, cakupan crawl, penggabungan link antar halaman, batas skor Lighthouse, median 3 run, penurunan skor) plus pengecek link terhadap server HTTP lokal (redirect, Basic Auth, cookie, batas 2 request per host), tanpa browser, ±3 detik.
- `npm run test:smoke`: menjalankan server sungguhan di port acak beserta situs uji lokal, butuh browser Playwright, ±2 menit:
  - perangkat di Chromium, WebKit, dan Firefox: frame, inspect, breakpoint, audit, scroll, kondisi pengunjung;
  - **pemulihan crash** di ketiga engine, dengan mematikan proses sungguhan: proses browser dimatikan (perangkat dibuka ulang di URL yang sama, server tetap hidup), dimatikan lagi dalam 1 menit (dibuka di halaman kosong), dan proses render tab dimatikan (tab crash, perangkat dibuka ulang);
  - Lighthouse pada halaman ber-Basic Auth dengan iPhone, termasuk batal dan laporan HTML;
  - modul Performa: batas skor tetap (batas kiriman klien diabaikan, halaman dengan TBT tinggi ditandai), halaman 404 yang gagal diukur, perbandingan dengan pengukuran sebelumnya, `lighthouse.csv`, laporan, dan ZIP;
  - load test: GET dan POST ke situs uji (body dan header terkirim, header rahasia tidak ditampilkan kembali), satu entri per detik, statistik per URL, CSV, dan penjaga: izin, batas pengguna, satu origin, link logout, satu load test sekaligus, Lighthouse ditolak selama load test;
  - security header dan cek link di perangkat live (404, redirect berantai, link ke localhost, link dari JavaScript, anchor kosong), dan modul Security & Link dengan crawl (hanya situs yang sama, redirect dicek sekali, halaman rusak tanpa cek, link logout tidak pernah direquest, `pages.csv`, `links.csv`, `security.csv`);
  - batch dengan perbandingan A vs B dan sebelum/sesudah, ZIP, dan sitemap.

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
7. Untuk situs staging berpassword, isi form login yang muncul di perangkat (sekali saja). Untuk screenshot banyak halaman, pakai **Batch**. Untuk security header dan broken link seluruh situs, buka tab **Security & Link**.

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
- **Security & Link** ([server/sitecheck.js](server/sitecheck.js)) membuka halaman lewat `openDevicePage()` (Chromium, identitas perangkat yang dipilih), mengumpulkan link dengan `collectLinksInPage` yang sama, lalu mengecek security dan link di latar belakang lewat satu pengecek link bersama, jadi tiap URL hanya diminta sekali per pengecekan. API: `POST /api/sitecheck` (`{mode: 'list', urls}` atau `{mode: 'crawl', start, maxPages}`, plus `deviceId`, `checks`, `auth`, `storageState`), `GET /api/sitechecks`, `GET /api/sitecheck/:id`, `GET /api/sitecheck/:id/page/:u`, `GET /api/sitecheck/:id/{pages,links,security}.csv`, `DELETE /api/sitecheck/:id` (`?purge=1` untuk menghapus).
- **Performa** ([server/perf.js](server/perf.js)) memasukkan run satu per satu ke antrean Lighthouse yang sama dengan panel Audit sebagai run latar belakang (`background: true`), jadi run tester selalu didahulukan. Laporan HTML tidak disimpan di memori seperti run Audit (`keepReport: false`) tapi ditulis ke disk. API: `POST /api/perf` (`{urls, profiles: ['mobile', 'desktop'], devices: {mobile, desktop}, repeat: 1|3, compareWith, auth, storageState, locale}`), `GET /api/perfs` (beserta batasnya), `GET /api/perf/:id`, `GET /api/perf/:id/item/:i`, `GET /api/perf/:id/report/:i` (`?download=1`), `GET /api/perf/:id/lighthouse.csv`, `GET /api/perf/:id/zip`, `DELETE /api/perf/:id` (`?purge=1` untuk menghapus). Pengukuran ditolak (`perf_load_running`) selama load test berjalan.
- **Load test** ([server/loadtest.js](server/loadtest.js)): setiap pengguna simulasi adalah satu loop async yang mengirim request berikutnya dari daftar setelah jawaban sebelumnya selesai diterima. Waktu respons dicatat di histogram dengan jarak 2 % (persentil akurat sampai ±2 %, memori tetap berapa pun jumlah request), per detik dan per URL. API: `POST /api/loadtest` (`{requests: [{method: 'GET'|'POST', url, body, headers}], users, durationSec, rampSec, thinkMs, consent: true, auth, storageState, locale}`), `GET /api/loadtests` (beserta batasnya), `GET /api/loadtest/:id`, `GET /api/loadtest/:id/timeline.csv`, `GET /api/loadtest/:id/endpoints.csv`, `DELETE /api/loadtest/:id` (`?purge=1` untuk menghapus).
- **Diff piksel** ([server/png.js](server/png.js)) memakai decoder/encoder PNG sendiri (zlib Node, tanpa library native) dan berjalan di worker thread ([server/diff-worker.js](server/diff-worker.js)), jadi stream perangkat live tidak tersendat. Piksel dianggap berbeda bila selisih RGB-nya > 48 (mengabaikan noise anti-aliasing). Area yang hanya ada di satu gambar dihitung berubah. Halaman di atas 60 juta piksel hanya dibandingkan bagian atasnya.
- **Inspect dan audit** berjalan di dalam halaman lewat `page.evaluate`, jadi hasilnya sama di ketiga engine dan tidak terhalang CSP situs. Stylesheet lintas domain (yang tidak bisa dibaca halaman) diambil lewat `context.request` dengan cookie dan password perangkat itu. axe-core disuntik sekali per dokumen.
- **Bar perangkat** ([public/chrome.js](public/chrome.js)) hanya digambar di browser QA, di luar canvas. Halaman dan screenshot tidak berubah. Ukurannya dalam pixel CSS lalu diskalakan dengan zoom pane (CSS `zoom`).

File utama:

- [server/index.js](server/index.js): HTTP, WebSocket, Basic auth, batas sesi
- [server/session.js](server/session.js): siklus hidup browser, streaming, input, log
- [server/devices.js](server/devices.js): daftar preset perangkat (tambah/kurangi di sini)
- [server/identity.js](server/identity.js): user agent, `navigator.platform`, touch dan Client Hints per perangkat
- [server/batch.js](server/batch.js): screenshot batch, pembacaan sitemap, ZIP berisi galeri dan CSV
- [server/sitecheck.js](server/sitecheck.js): modul Security & Link (daftar URL dan crawl, ringkasan seluruh situs, CSV)
- [server/perf.js](server/perf.js): modul Performa (antrean Lighthouse latar belakang, batas skor, median, perbandingan, CSV dan ZIP)
- [server/loadtest.js](server/loadtest.js): load test (pengguna simulasi, histogram waktu respons, aturan berhenti sendiri, CSV)
- [server/conditions.js](server/conditions.js): kondisi pengunjung, pembatasan jaringan/CPU, skrip sinkron scroll
- [server/zip.js](server/zip.js): penulis ZIP kecil tanpa dependensi
- [server/png.js](server/png.js), [server/diff-worker.js](server/diff-worker.js): decode/encode PNG dan diff piksel untuk perbandingan visual
- [server/inspect.js](server/inspect.js): box model di bawah kursor, elemen yang di-pin, breakpoint CSS
- [server/audit.js](server/audit.js): axe-core dan cek SEO/responsif, sorot elemen
- [server/lighthouse.js](server/lighthouse.js): antrean Lighthouse, emulasi perangkat, Basic Auth per origin, laporan HTML
- [server/security.js](server/security.js), [server/links.js](server/links.js), [server/probe.js](server/probe.js): security header, cek link (pengumpulan, antrean per host, deteksi staging), request HTTP dengan identitas perangkat
- [public/app.js](public/app.js): UI, pane perangkat, penerusan input, log
- [public/logins.js](public/logins.js), [public/batch.js](public/batch.js), [public/report.js](public/report.js), [public/conditions.js](public/conditions.js): login staging, batch, laporan bug, kondisi pengunjung
- [public/chrome.js](public/chrome.js), [public/inspect.js](public/inspect.js), [public/audit.js](public/audit.js), [public/checks.js](public/checks.js): bar perangkat, inspect, audit, tampilan security header dan link
- [public/sitecheck.js](public/sitecheck.js): halaman modul Security & Link
- [public/perf.js](public/perf.js), [public/loadtest.js](public/loadtest.js): halaman modul Performa, tab Lighthouse dan Load test
- [public/dom.js](public/dom.js): helper DOM, toast dan dialog
- [tests/](tests/): unit test dan smoke test (`npm test`)
- [Dockerfile](Dockerfile), [docker-compose.yml](docker-compose.yml), [.env.example](.env.example): server tim

## Keterbatasan

- **Load test dari satu mesin.** Beban dikirim dari server QA, jadi dibatasi oleh CPU dan jaringan server itu, dan semua request datang dari satu IP: firewall atau CDN bisa membatasi atau memblokirnya (403/429), dan cache CDN bisa membuat hasilnya lebih baik daripada server origin-nya. Request berupa HTTP biasa tanpa browser: JavaScript, gambar, dan panggilan API halaman tidak dijalankan, jadi 200 pengguna load test lebih ringan daripada 200 pengunjung sungguhan. Cookie yang diset oleh situs selama tes tidak disimpan per pengguna. Untuk uji beban besar (ribuan pengguna, dari banyak lokasi), pakai layanan khusus.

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
- **Lighthouse selalu Chromium.** Skornya menunjukkan halaman di Chromium dengan layar perangkat itu, bukan di Safari atau Firefox. Halaman dimuat ulang dari awal, jadi status yang dibuat dengan klik di perangkat (menu terbuka, isi form, langkah checkout) tidak ikut; login lewat cookie dan Basic Auth ikut. localStorage tidak ikut. Skor performa bisa berbeda beberapa poin antar-run dan tergantung beban server; pakai **3×, ambil median** di modul Performa untuk angka yang lebih stabil. Saat server juga melayani banyak perangkat live atau batch, skor performa bisa sedikit lebih rendah dari aslinya; bandingkan sebelum/sesudah di kondisi server yang mirip.
- **Security header dibaca dari request server, bukan dari browser perangkat.** Header biasanya sama, tapi CDN atau WAF yang membedakan bot bisa memberi header lain. Sertifikat dinilai dengan daftar CA bawaan Node (Mozilla), sama seperti browser umum. Cek ini tidak menggantikan penetration test: tidak ada XSS, SQL injection, atau scan port.
- **Cek link berjalan dari server.** Situs yang memblokir bot (LinkedIn, sebagian situs ber-Cloudflare) bisa menjawab 403/999 walau link itu normal di browser; karena itu hasilnya "Cek", bukan "Masalah". Link di dalam iframe, `srcset` selain gambar yang dipakai, `background-image` di CSS, dan `#anchor` di halaman lain tidak dicek. Modul Security & Link mengumpulkan link dari tampilan desktop; menu yang hanya muncul di mobile tidak ikut (cek link di perangkat mobile lewat panel Audit). Crawl hanya mengikuti link `<a>` yang ada di halaman; halaman yang hanya bisa dicapai lewat form, pencarian, atau login lain tidak ditemukan. Pola link yang tidak direquest (logout, hapus, keranjang) bisa sesekali mengenai halaman biasa, misalnya `/cara-hapus-akun`; halaman itu tampil sebagai Info, bukan dilewati diam-diam.
- **Inspect membaca elemen teratas di titik kursor** (`elementFromPoint`). Elemen di dalam iframe dan shadow DOM tertutup tidak bisa dipilih.
- **Password staging terikat ke satu context per situs.** Pindah ke situs lain yang juga berpassword membuat perangkat dibuka ulang (±1 detik); cookie dan localStorage ikut dibawa.
- **Password staging disimpan apa adanya di localStorage browser QA.** Jangan simpan password produksi atau akun pribadi di sini.
- **Server bisa membuka semua alamat yang terjangkau dari mesinnya**, termasuk staging dan jaringan internal. Itu memang tujuannya, jadi jangan buka server ini ke internet publik.
