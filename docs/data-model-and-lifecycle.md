# Model data dan lifecycle

Skema Prisma ada di [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma). [Tujuh migrasi SQL](../backend/prisma/migrations) menambahkan constraint dan indeks PostgreSQL. Empat belas tabel aplikasi berikut tidak mencakup tabel internal Prisma.

| Tabel | Isi dan invarian utama |
| --- | --- |
| `users` | Akun dengan email unik, lowercase dan terpangkas. Simpan hash kata sandi. |
| `refresh_tokens` | Hash token unik, keluarga, waktu kedaluwarsa idle/absolut, revokasi, dan ID token pengganti. User dihapus secara cascade. |
| `capsules` | Pemilik wajib dengan FK RESTRICT. Menyimpan title, status, waktu jadwal, waktu segel/buka aktual, dan kegagalan segel otomatis. Judul terpangkas wajib 1–120 karakter. |
| `memory_blocks` | Blok berurutan dengan creator (RESTRICT) serta media opsional yang unik (RESTRICT). Posisi >= 0. CHECK mewajibkan referensi media untuk jenis non-TEXT dan melarangnya untuk TEXT. |
| `media_assets` | Metadata file dan storage key unik. Ukuran positif. Uploader RESTRICT, referensi kapsul SET NULL. Status `UPLOADED`, `ATTACHED`, `ORPHANED`, `DELETED`. |
| `capsule_members` | Satu baris per pasangan kapsul/user, status `ACTIVE`, `LEFT`, atau `REMOVED`. Kedua FK memakai CASCADE. |
| `capsule_recipients` | Satu baris per kapsul dan email lowercase. Status `ACTIVE`/`REVOKED`. Kapsul CASCADE, user opsional SET NULL, pemberi RESTRICT. |
| `invitations` | Hash token unik, identitas penerima, tanggal kedaluwarsa dan respons. Status `PENDING`/`ACCEPTED`/`DECLINED`/`REVOKED`/`EXPIRED`. Role enum `COLLABORATOR`/`RECIPIENT`, API undangan membuat undangan kolaborator. Kapsul CASCADE, pengundang RESTRICT, user undangan SET NULL. |
| `document_states` | Satu snapshot Yjs dan state vector per blok teks yang sudah diinisialisasi. Revisi >= 0, blok CASCADE. |
| `unlock_policies` | Maksimal satu kebijakan per kapsul, menyimpan versi. Kapsul CASCADE. |
| `unlock_conditions` | Pohon `GROUP_AND`/`GROUP_OR`/`TIME`/`APPROVAL`/`DEPENDENCY`. Kebijakan dan parent CASCADE. FK `dependency_capsule_id` RESTRICT, `required_approvals` harus null atau positif. Snapshot pemilih disimpan sebagai JSON. Enum `electorate_rule` juga mendefinisikan `SEAL_TIME_RECIPIENTS` dan `EXPLICIT_LIST`, tetapi operasi segel menyimpan `SEAL_TIME_EDITORS`. |
| `approvals` | Suara dengan pasangan unik kondisi/user dan waktu persetujuan. Kondisi CASCADE, user RESTRICT. |
| `activity_logs` | Aksi dan metadata terfilter dengan `actor_type`. CHECK mewajibkan actor user untuk USER dan null untuk SYSTEM. Kapsul CASCADE. FK user SET NULL pada definisi SQL, tetapi CHECK menolak penghapusan yang akan meninggalkan baris USER tanpa actor. |
| `notifications` | Antrean dengan `idempotency_key` unik, payload JSON, email lowercase, `attempts >= 0` dan `max_attempts >= 1`. Kapsul dan user penerima SET NULL. |

```mermaid
erDiagram
    users ||--o{ refresh_tokens : has
    users ||--o{ capsules : owns
    users ||--o{ memory_blocks : creates
    users ||--o{ media_assets : uploads
    users ||--o{ capsule_members : joins
    users o|--o{ capsule_recipients : receives
    users ||--o{ capsule_recipients : grants
    users ||--o{ invitations : sends
    users o|--o{ invitations : answers
    users ||--o{ approvals : votes
    users o|--o{ activity_logs : acts
    users o|--o{ notifications : receives
    capsules ||--o{ memory_blocks : contains
    capsules o|--o{ media_assets : stages
    capsules ||--o{ capsule_members : shares
    capsules ||--o{ capsule_recipients : designates
    capsules ||--o{ invitations : invites
    capsules ||--o| unlock_policies : configures
    capsules o|--o{ unlock_conditions : referenced_by
    capsules ||--o{ activity_logs : records
    capsules o|--o{ notifications : queues
    memory_blocks o|--o| media_assets : attaches
    memory_blocks ||--o| document_states : hydrates
    unlock_policies ||--o{ unlock_conditions : defines
    unlock_conditions o|--o{ unlock_conditions : parents
    unlock_conditions ||--o{ approvals : collects
```

Constraint UNIQUE `memory_blocks_capsule_position_uq` berlaku pada `(capsule_id, position)` dan `DEFERRABLE INITIALLY DEFERRED`. Mutasi bisa menukar posisi dalam transaksi, dengan urutan unik saat commit. Indeks parsial menyasar undangan `PENDING` per kapsul/email/role, maksimum satu node akar per kebijakan (`parent_id IS NULL`), jadwal segel draf, node TIME yang bertanggal, node DEPENDENCY dengan target, dan notifikasi `PENDING` atau `FAILED` menurut `next_retry_at`. Node dan versi kebijakan diperiksa juga oleh parser dan layanan domain. FK yang mendefinisikan relasi di atas memakai ON UPDATE CASCADE.

## Hak akses dan transisi

Peran efektif diperiksa dalam urutan OWNER, COLLABORATOR aktif, lalu RECIPIENT aktif. Penerima yang hanya ditetapkan lewat email memperoleh visibilitas setelah masuk dengan email tersebut dan kapsul mencapai SEALED. Anggota yang sudah keluar/dihapus tidak memiliki hak kolaborator meski kontribusi mereka masih tercatat.

| Peran | DRAFT | SEALED | UNLOCKED |
| --- | --- | --- | --- |
| OWNER | Lihat detail, cerita, anggota, undangan, penerima, pengaturan, aktivitas. Edit cerita, rename, delete, kelola berbagi, atur jadwal dan segel. | Lihat detail/progres, daftar anggota dan berbagi, serta aktivitas. Boleh memilih sesuai snapshot. Cerita dan media terkunci. | Baca cerita, media, detail/progres, anggota, daftar berbagi, serta aktivitas. |
| COLLABORATOR | Lihat detail, cerita, anggota, progres, aktivitas. Edit cerita dan keluar. | Lihat detail/progres, anggota, dan aktivitas. Boleh memilih jika masuk snapshot. Cerita dan media terkunci. | Baca cerita, media, detail/progres, anggota, serta aktivitas. |
| RECIPIENT | Tidak terlihat (404). | Lihat detail/progres; story/media dan aktivitas 403. | Baca cerita/media, detail/progres, serta aktivitas. |
| Tanpa peran | 404. | 404. | 404. |

**Q1=1A.** Status berjalan maju dari DRAFT ke SEALED lalu UNLOCKED. Selama SEALED, story/media mengembalikan `STORY_SEALED` untuk pembaca yang sah. Semua peran membaca cerita dalam mode baca saja setelah terbuka. Ritual di frontend ditampilkan satu kali per kapsul selama sesi JavaScript tab. Pengaturan gerak pengguna dihormati dan ritual bisa dilewati.

**Q2=2A.** APPROVAL memakai snapshot pemilik dan kolaborator aktif pada saat segel. Setiap pemilih hanya bisa merekam satu suara per kondisi dan tidak dapat mencabutnya. Penerima tanpa hak kolaborator tidak ikut memilih.

**Q3=3A.** Pemilik dapat menyegel sendiri setelah tersedia setidaknya satu blok dan kebijakan valid. Ambang persetujuan harus muat dalam snapshot. Scheduler memanggil operasi domain yang sama dengan actor SYSTEM. Jika prasyarat belum siap, jadwal menyimpan `lastSealError` dan tetap DRAFT. Perubahan pengaturan atau penambahan blok menghapus kegagalan agar jadwal dapat dievaluasi lagi.

**Q4=4B.** AND/OR dievaluasi dari fakta DB dan waktu evaluasi: tanggal terlewati, ambang suara terpenuhi, atau dependensi UNLOCKED. Jika sebuah kebijakan memuat TIME tetapi bisa terpenuhi tanpa TIME, pemilik harus mengonfirmasi risiko pembukaan dini. Kebijakan yang merujuk diri sendiri, target tak terlihat, atau membentuk siklus ditolak. Respons menyembunyikan ID dan judul target dependensi yang berada di luar visibilitas pembaca.

## Transaksi, realtime, dan worker

- `CapsuleLockService` mengantrekan mutasi per ID kapsul lewat mutex FIFO lokal dengan ref count, lalu mengambil `FOR NO KEY UPDATE` di PostgreSQL. Otorisasi dan mutasi memakai baris yang dikunci. `afterCommit` dikirim sesudah commit dan sebelum mutex lokal dilepas agar pengiriman berurutan. Rollback tidak menyiarkan perubahan. Kegagalan siaran dicatat setelah commit dan klien dapat mengambil ulang state yang sudah tersimpan. Room dan presence bersifat lokal pada proses Socket.IO.
- Delta Yjs diterapkan pada `Y.Doc` sementara dari state DB. Service memvalidasi teks dan ukuran snapshot, lalu menyimpan state, vector, revisi, dan teks biasa dalam transaksi yang sama. ACK dan broadcast memakai revisi commit. Saat menyambung ulang, klien meminta snapshot terbaru dan izin diperiksa kembali. Dokumen bertipe teks lama dapat dibuat saat join/sync yang diotorisasi.
- Upload ditulis ke staging dan diperiksa tanpa menahan kunci kapsul selama transfer. Finalisasi memeriksa ulang status. Upload yang kalah dalam race dengan seal menjadi orphan atau staging-nya dihapus. Proses attach memeriksa tipe, pengunggah, status dan kapsul. Pembersih memproses orphan dan upload tidak terikat setelah grace period dan memperlakukan file yang sudah tidak ada secara idempoten.
- Penulis graf kebijakan memakai advisory lock transaksi dan CTE rekursif untuk memeriksa siklus. FK dependensi RESTRICT menolak delete target yang masih dirujuk. Setelah kunci kapsul asal dilepas, pembukaan dependensi mengevaluasi kapsul terpengaruh secara serial menurut ID. Worker lifecycle merekonsiliasi jadwal dan pembukaan yang terlewat saat restart. Worker juga menghapus refresh token yang sudah kedaluwarsa atau direvokasi selama minimal tujuh hari.
- Aktivitas dan notifikasi lifecycle dicatat bersama perubahan domain. Satu notifikasi per transisi dan alamat audiens disimpan lewat kunci idempoten. Worker berstatus `PENDING`/`FAILED` mengambil batch dengan `FOR UPDATE SKIP LOCKED`, menandai `PROCESSING` serta memberi lease, lalu mengirim email di luar transaksi. Sukses menjadi `SENT`. Gagal memakai backoff eksponensial (maks. satu jam), lalu `DEAD` pada batas upaya. Lease kedaluwarsa dapat diambil kembali. Tergantung waktu kegagalan setelah SMTP menerima pesan, pengiriman dapat berulang walau baris outbox unik.
- Riwayat memuat perubahan kapsul, blok, berbagi, pengaturan, segel, persetujuan, dan pembukaan. Metadata memakai allowlist per aksi dan disensor kembali ketika dibaca. Isi cerita, caption, storage key, nama file, email mentah, kredensial, dan delta per ketukan tidak diamati lewat riwayat.

## Batas keamanan

Server menjadi sumber otorisasi untuk REST, file, dan WebSocket. Penyimpanan lokal privat menolak jalur yang keluar dari root dan mengecek konten unggahan. Teks ditampilkan dengan escaping React. Log backend menyensor kredensial dan payload sensitif. Hash kata sandi memakai Argon2id bila tersedia dengan fallback scrypt. Access JWT bersifat singkat, dan refresh cookie diputar, dibatasi origin dan header, serta bisa dicabut sebagai keluarga.

Sebagaimana ruang lingkup PRD, server dan operator penyimpanan tepercaya. Database dan file lokal tidak menyediakan enkripsi ujung ke ujung atau kontrol terhadap salinan yang sudah diunduh. Hak akses, grace period dan backup DB/media merupakan tanggung jawab deployment.
