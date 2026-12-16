# Ruang Kelak

Ruang Kelak adalah aplikasi kapsul waktu untuk menulis kenangan pribadi atau bersama. Pemilik mengatur siapa yang boleh berkontribusi, siapa yang menerima kapsul, kapan kapsul disegel, dan syarat pembukaannya. Cerita mendukung teks kolaboratif, foto, audio, dan video. Setelah terbuka, cerita dapat dibaca tanpa kontrol edit.

Cerita dan media terkunci selama `SEALED` (Q1=1A). Pemilik dan kolaborator aktif saat segel membentuk daftar pemilih (Q2=2A). Pemilik dapat menyegel secara unilateral setelah ada minimal satu blok dan kebijakan valid (Q3=3A). Pohon AND/OR menentukan syarat pembukaan, dengan konfirmasi jika cabang OR dapat mendahului tanggal pembukaan (Q4=4B). Server menerapkan otorisasi dan menyimpan media di direktori privat. Aplikasi tidak menerapkan enkripsi ujung ke ujung atau penyimpanan *zero-knowledge*.

## Setup lokal

Gunakan Node.js `>=24.15.0 <25`, pnpm `12.14.0`, dan Docker Compose. Jalankan dari root repo di PowerShell 5.1. Salin contoh hanya untuk file yang belum ada.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env.local)) { Copy-Item frontend/.env.example frontend/.env.local }
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Jalankan perintah Node dua kali. Masukkan nilai yang berbeda ke `JWT_ACCESS_SECRET` dan `REFRESH_TOKEN_PEPPER` di `backend/.env`. Simpan nilai tersebut di konfigurasi lokal. Gunakan host `localhost` secara konsisten di browser dan URL pengembangan.

| File | Variabel yang dibaca |
| --- | --- |
| [`.env`](.env.example) | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` |
| [`backend/.env`](backend/.env.example) | `NODE_ENV`, `PORT`, `DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TOKEN_PEPPER`, `REFRESH_TOKEN_TTL_DAYS`, `REFRESH_ABSOLUTE_TTL_DAYS` |
| Backend, keamanan HTTP | `COOKIE_NAME_REFRESH`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `CORS_ALLOWED_ORIGINS`, `THROTTLE_TTL_MS`, `THROTTLE_LIMIT`, pasangan `_TTL_MS`/`_LIMIT` untuk `THROTTLE_LOGIN`, `THROTTLE_REGISTER`, `THROTTLE_REFRESH`, `THROTTLE_LOGOUT`, `THROTTLE_INVITE`, dan `THROTTLE_INVITE_RESPOND`, serta `LOGIN_FAIL_WINDOW_MS`, `LOGIN_FAIL_LIMIT` |
| Backend, cerita dan lifecycle | `MEDIA_STORAGE_DIR`, `MEDIA_ORPHAN_GRACE_HOURS`, `WS_RATE_LIMIT_PER_SEC`, `LIFECYCLE_RECONCILE_INTERVAL_MS`, `INVITATION_TTL_DAYS`, `INVITE_DAILY_CAPSULE_LIMIT` |
| Backend, email | `MAIL_TRANSPORT`, `MAIL_FROM`, `APP_PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `NOTIFICATION_POLL_INTERVAL_MS`, `NOTIFICATION_MAX_ATTEMPTS`, `NOTIFICATION_BACKOFF_BASE_MS` |
| [`frontend/.env.local`](frontend/.env.example) | `NEXT_PUBLIC_API_BASE_URL` |

Jika mengubah konfigurasi PostgreSQL, sesuaikan kedua URL database di backend. `DATABASE_URL` menunjuk DB dev. `TEST_DATABASE_URL` harus menunjuk database bernama `ruang_kelak_test`. Untuk konfigurasi lintas origin, masukkan origin frontend tanpa path ke `CORS_ALLOWED_ORIGINS`. Cookie produksi wajib memakai HTTPS dan `COOKIE_SECURE=true`.

```powershell
pnpm install --frozen-lockfile
pnpm --filter backend exec prisma generate
pnpm db:up
pnpm db:migrate
```

Compose menginisialisasi DB dev dan DB tes pada volume baru. `pnpm db:migrate` menerapkan tujuh migrasi yang membuat 14 tabel aplikasi pada DB dev. Harness E2E menerapkan migrasi pada DB tes dan mengosongkan tabelnya saat berjalan. `pnpm db:down` mempertahankan volume. `docker compose down -v` menghapus seluruh data dalam volume proyek.

Jalankan `pnpm dev:backend` dan `pnpm dev:frontend` di terminal terpisah. Buka [aplikasi](http://localhost:3000) dan [status API](http://localhost:4000/api/v1/health).

## Email dan media privat

`MAIL_TRANSPORT=log` mencatat peristiwa email yang disensor. `test` menyimpan pengiriman di memori. `smtp` mengirim lewat server yang dikonfigurasi. `APP_PUBLIC_URL` menentukan origin pada tautan email. Isi `SMTP_USER` dan `SMTP_PASS` bersamaan jika server meminta autentikasi. SMTP jarak jauh harus memakai TLS dengan verifikasi sertifikat.

Untuk Mailpit lokal, jalankan `docker compose --profile mail up -d mailpit`, lalu pilih `MAIL_TRANSPORT=smtp`, `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, dan kosongkan kredensial SMTP. Lihat hasil di [Mailpit](http://localhost:8025). Email dikirim oleh worker dari antrean setelah transaksi domain selesai.

Media disimpan di `MEDIA_STORAGE_DIR` (default `storage/private` jika backend dijalankan dari folder paket). Unggahan dibatasi per jenis, yakni foto 10 MiB, audio 25 MiB, dan video 100 MiB. Server memvalidasi tanda tangan file, mengotorisasi unduhan, dan membersihkan unggahan lepas setelah masa tenggang default 24 jam. Tempatkan direktori media di luar folder publik dan cadangkan bersama database.

## Demo lokal

Jalankan `pnpm demo:seed` setelah migrasi. Gunakan kata sandi demo lokal `RuangKelak-Demo-2026!` untuk ketiga akun berikut.

| Akun | Peran dalam kapsul bersama |
| --- | --- |
| `owner@demo.ruangkelak.test` | Pemilik |
| `editor@demo.ruangkelak.test` | Kolaborator aktif |
| `recipient@demo.ruangkelak.test` | Penerima |

Seed membuat satu draf pribadi, satu draf bersama dengan kebijakan TIME dan dokumen Yjs, serta satu kapsul bersama yang sudah terbuka dengan riwayat aktivitas. Pengulangan mempertahankan edit, kebijakan, dan status kapsul yang sudah ada. Seed menolak `NODE_ENV=production` dan DB `ruang_kelak_test`.

1. **Pribadi.** Daftar dari landing page atau masuk sebagai pemilik demo. Buat kapsul, tambah teks dan foto, buka **Settings**, pilih **Group approval** dengan satu suara, lalu simpan dan pilih **Seal capsule**. Konfirmasi, pilih **Approve opening**, dan buka kapsul. Baca cerita, kembali lewat workspace, lalu buka **Activity history**.
2. **Bersama.** Gunakan tiga sesi browser terpisah. Pemilik membuat kapsul baru, mengundang editor sebagai kolaborator, dan menambahkan penerima. Editor menerima undangan dari **Invitations** dan mengedit cerita. Penerima belum melihat draf. Pemilik menyimpan kebijakan dua suara dan menyegel. Penerima kini melihat status terkunci. Setelah pemilik dan editor memberikan suara, ketiga akun dapat membuka cerita baca saja.

## Verifikasi

Jalankan build dan tes secara berurutan, terutama di Windows.

```powershell
pnpm typecheck
pnpm lint
pnpm --filter backend build
pnpm --filter frontend build
pnpm test:backend
pnpm test:backend:e2e
pnpm test:backend:cov
```

Coverage memakai V8 pada Node 24 dengan satu worker serial yang didaur ulang antar-suite saat melewati batas memori. Coverage menghasilkan laporan teks, LCOV, serta HTML di `backend/coverage`. Ambang proyek adalah **70%** untuk statements, branches, functions, dan lines. Rubrik resmi PBKK dinilai terpisah. Setup verifikasi ini menggunakan `openbot_browser` pada 1440 px dan 375 px karena `dev-browser` tidak tersedia.

- [Referensi REST dan Socket.IO](docs/api.md)
- [Model data, lifecycle, dan konkurensi](docs/data-model-and-lifecycle.md)
