# Ruang Kelak

Aplikasi kapsul waktu dengan halaman publik dan workspace terautentikasi. Fase 1 memakai Next.js 15, NestJS 11, Prisma 6, dan PostgreSQL 16.

## Menjalankan secara lokal

Gunakan Node 24.15.0, pnpm 12.14.0, dan Docker Compose dengan daemon aktif. Dari root repo, siapkan konfigurasi sekali pada checkout baru.

```powershell
Copy-Item .env.example .env
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
```

Isi `JWT_ACCESS_SECRET` dan `REFRESH_TOKEN_PEPPER` di `backend/.env` dengan dua nilai acak berbeda. Jalankan perintah berikut dua kali untuk membuatnya. Simpan hasil hanya di file lokal. Jika mengubah kredensial PostgreSQL di `.env`, sesuaikan kedua URL database di `backend/.env`.

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

```powershell
pnpm install --frozen-lockfile
pnpm --filter backend exec prisma generate
pnpm db:up
pnpm db:migrate
```

Jalankan `pnpm dev:backend` dan `pnpm dev:frontend` pada dua terminal. Buka [Ruang Kelak](http://localhost:3000) dan [status API](http://localhost:4000/api/v1/health). Gunakan hostname `localhost` yang sama untuk kedua aplikasi. Build frontend mengambil font Google sekali dan menyajikannya dari origin frontend.

## Migrasi dan data

`pnpm db:migrate` menerapkan migrasi tertunda pada `DATABASE_URL`. Migrasi pertama membuat `users` dan `refresh_tokens` beserta indeks dan pemeriksaan email. Checkout sebelum Fase 1 tidak membaca tabel ini. Untuk rollback kode, hentikan aplikasi dan kembali ke revisi sebelumnya dengan tabel tetap tersimpan. Untuk mengubah skema berikutnya, buat migrasi baru melalui `pnpm --filter backend prisma:migrate:dev`.

`pnpm db:down` menghentikan container dan mempertahankan volume. **`pnpm db:down -v` menghapus seluruh database dev dan tes dalam volume.** Gunakan hanya untuk reset lokal yang disengaja.

## Verifikasi

```powershell
pnpm typecheck
pnpm lint
pnpm test:backend
pnpm test:backend:e2e
pnpm test:backend:cov
pnpm --filter backend build
pnpm --filter frontend build
```

Unit test berjalan tanpa database. E2E dan coverage gabungan memerlukan PostgreSQL. Harness memeriksa nama database `ruang_kelak_test`, membuatnya jika belum ada, dan menjalankan `prisma migrate deploy`. Reset memeriksa database aktif sebelum mengosongkan kedua tabel tes. Jalankan kedua perintah berurutan karena keduanya memakai database tes yang sama. Coverage resmi menggabungkan unit dan E2E dengan ambang 70% untuk statement, branch, function, dan line.

Untuk uji browser, arahkan backend lokal ke `ruang_kelak_test` setelah migrasi tes, lalu mulai kedua dev server. Jalankan isi [skenario browser](frontend/test/phase-1.openbot.js) sebagai program `openbot_browser.run_script` di tab lokal baru dengan timeout 90 detik. Program membuat satu akun sintetis di instance tersebut. Jalankan pada viewport desktop dan 375 px. Skenario mencakup foto, tautan personal/bersama, validasi konfirmasi, login salah dan benar, refresh setelah reload, logout, dan proteksi workspace.

## Sesi dan konfigurasi

Access JWT hidup 900 detik di memori. Refresh cookie hanya dapat dibaca server, berotasi setiap pemakaian, dan tunduk pada batas absolut 30 hari. Logout dan reuse mencabut keluarga token. Guard CSRF memeriksa header aplikasi dan origin. Untuk deployment HTTPS gunakan `COOKIE_SECURE=true`, origin HTTPS eksplisit dan dua secret dari penyimpanan rahasia deployment. Limiter Fase 1 berada di memori satu instance API.

Frontend menggabungkan refresh yang berbarengan dalam satu tab. Web Locks menserialkan refresh antartab pada browser yang mendukungnya. Reload serentak tanpa Web Locks dapat memicu deteksi reuse dan membutuhkan login ulang. CSP mengizinkan skrip inline yang dipakai bootstrap App Router. `unsafe-eval` hanya aktif pada development untuk HMR. Pembersihan berkala baris refresh yang kedaluwarsa dijadwalkan untuk fase scheduler.

Password baru memakai Argon2id. Pada host yang gagal memuat modul native, fallback memakai scrypt bawaan Node. Hash scrypt tetap dapat diverifikasi setelah Argon2id tersedia. Akun dengan hash Argon2id membutuhkan runtime yang dapat memuat Argon2id.
