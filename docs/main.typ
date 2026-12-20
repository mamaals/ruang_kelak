// Ruang Kelak | Dokumentasi Final Project PBKK
// Compile dari root repository: typst compile docs/main.typ docs/main.pdf
// Tidak memerlukan paket Typst eksternal.
#set document(title: "Ruang Kelak | Dokumentasi Final Project PBKK")
#set page(
  paper: "a4",
  margin: (top: 19mm, bottom: 19mm, x: 20mm),
  header: align(right, text(size: 8pt, fill: rgb("#6c655c"))[RUANG KELAK / PBKK]),
  numbering: "1",
)
#set text(font: "Libertinus Serif", size: 11.5pt, lang: "id")
#set par(justify: true, leading: 0.62em)
#set heading(numbering: "1.")
#show heading.where(level: 1): set text(size: 19pt, fill: rgb("#3d5147"))
#show heading.where(level: 2): set text(size: 13pt, fill: rgb("#3d5147"))
#show raw.where(block: true): it => block(
  width: 100%, fill: rgb("#f3f2ee"), inset: 8pt, radius: 3pt,
  text(size: 8.5pt, it),
)
#show table.cell: set par(justify: false)
#set table(inset: 5pt, stroke: 0.55pt + rgb("#d5d4cd"), align: left + top)
#let head(..cells) = table.header(..cells.pos().map(c => text(weight: "bold", fill: rgb("#3d5147"), c)))
#let node(body) = block(width: 100%, inset: 7pt, radius: 4pt, fill: rgb("#eff2ec"), stroke: 0.6pt + rgb("#a2b0a4"), align(center, body))
#let diagram(..args) = grid(align: center + horizon, ..args)
#let tree-node(x, y, label, w: 43mm, h: 14mm) = place(top + left, dx: x - w / 2, dy: y - h / 2, rect(width: w, height: h, radius: 3pt, fill: rgb("#eff2ec"), stroke: 0.6pt + rgb("#a2b0a4"), align(center + horizon, label)))
#let edge(x1, y1, x2, y2) = place(top + left, line(start: (x1, y1), end: (x2, y2), stroke: 0.7pt + rgb("#637d6c")))

#let note(body) = block(width: 100%, fill: rgb("#f5f1e8"), inset: 9pt, radius: 3pt, body)
#let src(path) = text(size: 8.5pt, fill: rgb("#555555"), [Sumber: #raw(path)])

#text(size: 30pt, weight: "bold", fill: rgb("#3d5147"))[Ruang Kelak]
#v(2pt)
#text(size: 14pt)[Dokumentasi Final Project Pemrograman Berbasis Kerangka Kerja]
#v(7pt)
#text(size: 10pt, fill: rgb("#6c655c"))[20 Desember 2026 | Institut Teknologi Sepuluh Nopember]
#line(length: 100%, stroke: 0.75pt + rgb("#a2b0a4"))

= Pendahuluan

Ruang Kelak merupakan aplikasi kapsul waktu digital untuk menyimpan kenangan pribadi maupun bersama. Pengguna dapat menyusun cerita dalam bentuk blok teks, foto, audio, dan video. Pemilik kapsul dapat mengatur siapa yang berkontribusi, siapa yang menerima kapsul, kapan kapsul disegel, dan kondisi apa yang harus terpenuhi sebelum cerita dapat dibuka.

Masalah yang ingin diselesaikan bukan hanya penyimpanan file, tetapi pengelolaan akses dan waktu. Sebelum disegel, cerita dapat diedit bersama. Saat disegel, bahkan pemilik tidak dapat mengambil isi melalui API. Setelah syarat pembukaan terpenuhi, cerita menjadi tersedia dalam mode baca saja.

== Tujuan
- Menyediakan satu model kapsul yang bisa digunakan sendiri atau secara kolaboratif.
- Mengelola siklus hidup kapsul secara konsisten pada backend, termasuk saat beberapa pengguna bekerja bersamaan.
- Menerapkan konsep PBKK melalui REST API, autentikasi, otorisasi, validasi, integrasi database, upload file, dan pengujian.
- Mengembangkan sinkronisasi teks real-time serta kebijakan pembukaan yang dapat dikombinasikan.

== Ruang lingkup dan dasar dokumentasi
Dokumen ini menjelaskan implementasi yang terdapat pada repository #link("https://github.com/mamaals/ruang_kelak")[mamaals/ruang_kelak], dengan kode acuan `2d6c4339c0deffee3ef56ede9fc812e214d97387` (Phase 8). Bagian deployment merupakan rancangan penerapan, bukan keterangan bahwa aplikasi sudah di-hosting.

#note[
  *Batas keamanan:* kapsul dikunci dengan aturan akses pada server, bukan dengan enkripsi ujung ke ujung. Administrator yang memiliki akses ke database atau direktori penyimpanan tetap berpotensi membaca data. Karena itu aplikasi ini tidak mengklaim penyimpanan zero-knowledge.
]

== Isi dokumen
#grid(columns: (1fr, 1fr), gutter: 12pt,
  [2. Fitur dan user stories \ 3. Arsitektur dan framework \ 4. Antarmuka dan hak akses \ 5. Model data \ 6. API dan keamanan],
  [7. Collaborative editing \ 8. Sealing dan konkurensi \ 9. Opening policy \ 10. Storage dan email \ 11. Menjalankan dan menguji \ 12. Deployment dan presentasi],
)

#pagebreak()
= Fitur dan user stories

User stories berikut merangkum fitur yang terdapat pada kode aplikasi. Skenario penerimaan dapat digunakan sebagai checklist demonstrasi; tabel ini bukan klaim bahwa seluruh skenario telah diuji ulang untuk dokumen ini.

#table(columns: (0.6fr, 1.1fr, 2.6fr, 2.2fr),
  head([ID], [Aktor], [Kebutuhan pengguna], [Kriteria penerimaan / demo]),
  [US-01], [Pengunjung], [Sebagai pengguna, saya ingin membuat akun dan masuk agar memiliki identitas sendiri.], [Register, login, akses profil, refresh sesi, logout.],
  [US-02], [Pemilik], [Saya ingin membuat kapsul cukup dengan memberi judul.], [Kapsul baru berstatus DRAFT; judul dapat diubah; kapsul draf dapat dihapus.],
  [US-03], [Pengguna], [Saya ingin mencari dan menyaring daftar kapsul agar mudah menemukannya.], [Search judul, scope, status, sort, dan pagination berfungsi.],
  [US-04], [Editor], [Saya ingin menyusun cerita menggunakan blok teks dan multimedia.], [Tambah, edit, hapus, dan ubah urutan blok. Satu aset per blok media.],
  [US-05], [Pemilik], [Saya ingin mengajak orang lain berkontribusi dan menentukan penerima.], [Undangan dapat diterima atau ditolak; anggota dan penerima dapat dikelola saat draf.],
  [US-06], [Editor], [Saya ingin menulis teks yang sama secara bersamaan tanpa saling menimpa seluruh isi.], [Dua sesi mengedit blok yang sama melalui Yjs; state kembali konsisten.],
  [US-07], [Pemilik], [Saya ingin memilih kapan dan dengan syarat apa kapsul dibuka.], [Simpan jadwal segel dan policy TIME, APPROVAL, DEPENDENCY, maupun AND/OR.],
  [US-08], [Pemilik / sistem], [Saya ingin menyegel kapsul agar cerita tidak dapat dibaca atau diubah lagi sampai waktunya.], [Segel manual dan terjadwal; edit terlambat ditolak; media terkunci.],
  [US-09], [Pemilih / penerima], [Saya ingin memberi persetujuan yang sah dan menerima kapsul yang sudah terbuka.], [Satu suara per kondisi; syarat terpenuhi mengubah status; cerita read-only.],
  [US-10], [Penerima], [Saya ingin mengetahui peristiwa undangan, segel, dan buka.], [Job email terbentuk; worker mencoba pengiriman sesuai transport.],
  [US-11], [Pengguna berhak], [Saya ingin mengetahui riwayat perubahan penting.], [Activity history menampilkan aktor, aksi dan waktu dengan pagination.],
)

#v(5pt)
Dalam ketentuan custom project PBKK, minimal terdapat enam core features atau user stories. Sebelas kelompok fitur di atas dapat dipakai untuk memperlihatkan keterkaitan kebutuhan, implementasi, dan demonstrasi. Detail kontrak endpoint tersedia dalam `docs/api.md`.

#pagebreak()
= Arsitektur dan konsep framework

#figure(
  diagram(columns: (1fr, auto, 1.25fr, auto, 1fr), gutter: 5pt,
    node[*Browser* \ Next.js / React], [↔],
    node[*NestJS API* \ REST + Socket.IO], [↔],
    node[*PostgreSQL* \ Prisma],
    [], [], [↓], [], [],
    node[*Media service* \ Multer + private files], [↔], node[*Domain services* \ lifecycle, sharing, story], [↔], node[*Scheduler + worker* \ queue / SMTP],
  ),
  caption: [Gambaran komponen. Penyimpanan file dipakai oleh layanan media; worker membaca job dari database.],
)

Frontend dan backend dipisahkan. Frontend menangani interaksi pengguna, sedangkan NestJS menjadi sumber keputusan untuk akses dan perubahan data. Backend juga memproses pekerjaan yang harus berjalan walaupun browser ditutup, yaitu pemeriksaan jadwal dan pengiriman notifikasi.

== Pembagian tanggung jawab NestJS
#table(columns: (1.15fr, 2.85fr),
  head([Komponen], [Peran dalam Ruang Kelak]),
  [Module], [`AppModule` menyusun controller dan provider. Folder domain memisahkan tanggung jawab auth, kapsul, media, kolaborasi, lifecycle, dan notifikasi.],
  [Controller], [Memetakan HTTP method/path, menerima parameter, DTO, serta meneruskan operasi ke service.],
  [Provider / service], [Menjalankan business logic. Dependency injection menyediakan service yang dibutuhkan tanpa membuat dependensi sendiri di setiap controller.],
  [Guard dan pipe], [Guard memeriksa autentikasi; aturan domain memeriksa izin per kapsul. ValidationPipe memvalidasi DTO dan menolak field asing.],
  [Gateway], [Menangani koneksi dan event Socket.IO pada namespace `/realtime`.],
  [Prisma service], [Menyediakan akses PostgreSQL, query, relasi, serta transaksi. Migrasi SQL menjaga constraint dan indeks.],
)
== Hubungan dengan materi PBKK
- W02 Life Before Frameworks (slide 4, 9, 13-15, 17-18) dan W03 NestJS CRUD (9-15, 20-22, 25-26): routing, decorator, module, service dan dependency injection.
- W04 Database Integration (31-44): pemodelan relasional, ORM, migration, dan persistence.
- W05 MVC EJS dan W06 Client-side Rendering (13-19, 25, 27, 31): pembanding rendering server dan interaksi React. Project memakai Next.js App Router, tidak persis Pages Router pada materi.
- W07 Authentication (5-10, 15-22, 25-30, 33) dan W08 File Upload (7-18, 32-34, 41, 43): JWT, proteksi endpoint, Multer dan akses file. WebSocket, CRDT, locking, dan policy tree merupakan pengembangan di luar topik dasar.

#pagebreak()
= Antarmuka, alur pengguna, dan otorisasi

== Alur utama
#figure(
  diagram(columns: (1fr, auto, 1fr, auto, 1fr), gutter: 5pt,
    node[Landing \ Register / login], [→], node[Workspace \ Create Capsule], [→], node[Editor kapsul],
    [], [], [], [], [↓],
    node[Baca cerita \ UNLOCKED], [←], node[Status terkunci \ SEALED], [←], node[Settings / Share \ Seal],
  ),
  caption: [Alur pengguna secara umum. Pembukaan terjadi ketika policy terpenuhi, bukan karena tombol baca saja.],
)
Workspace menyajikan daftar kapsul, menu navigasi, filter, dan tombol Create Capsule. Pembuatan hanya meminta judul. Pengaturan jadwal, kebijakan pembukaan, undangan, serta penerima diletakkan di halaman kapsul. Editor memakai blok-blok berurutan sehingga cerita dapat disusun oleh lebih dari satu kontributor.

== Personal dan collaborative memakai satu model
Tidak ada tabel kapsul personal dan kapsul kolaboratif yang terpisah. Kapsul selalu memiliki satu owner. Kapsul personal cukup tidak memiliki anggota aktif selain owner; kapsul bersama terbentuk ketika pengguna lain menjadi kolaborator. Pendekatan ini menghindari duplikasi CRUD, lifecycle, penyimpanan cerita dan policy. Perbedaan akses ditentukan oleh relasi anggota dan penerima, bukan tipe tabel kapsul.

== Matriks akses
#table(columns: (1.1fr, 2fr, 2fr, 1.65fr),
  head([Peran], [DRAFT], [SEALED], [UNLOCKED]),
  [Owner], [Baca/edit cerita, ubah judul, hapus, kelola sharing/settings, segel.], [Metadata, progres, aktivitas dan voting sesuai snapshot. Isi terkunci.], [Baca cerita dan media.],
  [Collaborator aktif], [Baca/edit cerita, termasuk blok editor lain; keluar.], [Metadata, progres dan aktivitas; voting jika terdaftar. Isi terkunci.], [Baca cerita dan media.],
  [Recipient], [Tidak terlihat.], [Metadata dan progres saja; belum dapat membaca cerita, media, aktivitas.], [Baca cerita, media dan aktivitas.],
  [Tanpa peran], [404], [404], [404],
)
Peran efektif memiliki prioritas owner, kolaborator aktif, lalu penerima aktif. Kolaborator yang keluar atau dihapus kehilangan hak kolaborasi, namun kontribusinya tetap disimpan. Owner tidak dapat keluar dari kapsul miliknya. Penerima yang ditetapkan menggunakan email memperoleh akses sesuai identitas email ketika masuk dan kapsul sudah disegel.

#note[Menonaktifkan tombol di UI saja tidak cukup. REST API dan gateway tetap memeriksa identitas, peran, status, dan resource yang dituju. URL file juga tidak boleh menjadi jalan pintas untuk membuka cerita yang masih SEALED.]

#pagebreak()
== Use case inti kapsul

Diagram berikut menunjukkan use case berdasarkan peran pada sebuah kapsul. Peran ini tidak bersifat global: satu user dapat menjadi owner di kapsul A, sekaligus collaborator atau recipient di kapsul B.

#let actor(x, y, label) = place(top + left, dx: x - 18mm, dy: y - 6mm, rect(width: 36mm, height: 12mm, radius: 2pt, stroke: 0.6pt + rgb("#a2b0a4"), align(center + horizon, label)))
#let usecase(y, label) = place(top + left, dx: 78mm, dy: y - 8mm, ellipse(width: 82mm, height: 16mm, fill: rgb("#eff2ec"), stroke: 0.6pt + rgb("#a2b0a4"), align(center + horizon, label)))
#figure(
  box(width: 100%, height: 104mm)[
    #place(top + left, dx: 61mm, dy: 1mm, rect(width: 108mm, height: 100mm, stroke: 0.6pt + rgb("#a2b0a4"), radius: 3pt))
    #place(top + left, dx: 65mm, dy: 4mm, text(size: 9pt, weight: "bold")[Sistem Ruang Kelak])
    #edge(39mm, 23mm, 78mm, 21mm)
    #edge(39mm, 23mm, 78mm, 44mm)
    #edge(39mm, 23mm, 78mm, 67mm)
    #edge(39mm, 23mm, 78mm, 90mm)
    #edge(39mm, 55mm, 78mm, 44mm)
    #edge(39mm, 55mm, 78mm, 67mm)
    #edge(39mm, 55mm, 78mm, 90mm)
    #edge(39mm, 90mm, 78mm, 90mm)
    #actor(21mm, 23mm, [Owner])
    #actor(21mm, 55mm, [Collaborator])
    #actor(21mm, 90mm, [Recipient])
    #usecase(21mm, [Buat dan kelola kapsul, \ sharing, settings, segel])
    #usecase(44mm, [Kelola blok dan tulis bersama])
    #usecase(67mm, [Berikan approval sesuai snapshot])
    #usecase(90mm, [Baca cerita setelah terbuka])
  ],
  caption: [Use case utama bagi tiga peran. Detail visibilitas dan batas status mengikuti matriks akses sebelumnya.],
)

== Contoh skenario demonstrasi
1. Owner membuat kapsul, mengundang satu collaborator, dan menetapkan satu recipient.
2. Collaborator menerima undangan dan kedua editor mengisi satu blok teks bersama. Recipient belum melihat draf.
3. Owner mengatur pembukaan dengan dua approval lalu menyegel. Kedua editor dan recipient dapat melihat status terkunci, tetapi tidak dapat membaca cerita.
4. Owner dan collaborator memberi masing-masing satu persetujuan. Policy terpenuhi dan ketiga akun dapat membaca cerita, tanpa kontrol edit.

Skenario ini menggunakan akun terpisah, bukan sekadar dua tab dengan sesi yang sama. Riwayat aktivitas membantu menjelaskan perubahan penting dari awal hingga pembukaan.

#pagebreak()
= Model data

Database memakai PostgreSQL dengan Prisma Schema sebagai definisi model. Tujuh migrasi SQL pada kode acuan membentuk 14 tabel aplikasi. Diagram berikut menampilkan inti relasi konseptual (CDM); detail FK, cardinality tambahan, dan ERD lengkap tersedia dalam `docs/data-model-and-lifecycle.md`.

#figure(
  diagram(columns: (1fr, auto, 1fr, auto, 1fr), gutter: 5pt,
    node[User], [1 : N], node[Capsule], [1 : N], node[Memory block],
    [↓ 1 : N], [], [↓ 1 : 0..1], [], [↓ 1 : 0..1],
    node[Refresh token], [], node[Unlock policy], [], node[Document state],
    [], [], [↓ 1 : N], [], [],
    [], [], node[Unlock condition \ parent/child], [], [],
    [], [], [↓ 1 : N], [], [],
    [], [], node[Approval], [], [],
  ),
  caption: [CDM inti. Relasi ke user, media, anggota, penerima, undangan serta log dan notifikasi dirinci pada PDM dan ERD repository.],
)

== Physical data model (PDM), bagian 1
Tabel ini memakai nama fisik SQL (`snake_case`). Setiap tabel memiliki primary key `id` (UUID). Daftar kolom adalah kolom penting, tidak mencakup semua waktu, indeks, dan metadata.

#table(columns: (1.3fr, 3.1fr, 1.65fr),
  head([Tabel], [Kolom utama], [Relasi / constraint]),
  [`users`], [`email`, `name`, `password_hash`], [Email unik.],
  [`refresh_tokens`], [`user_id`, `token_hash`, `family_id`, `expires_at`, `absolute_expires_at`, `revoked_at`], [FK user; hash unik.],
  [`capsules`], [`owner_id`, `title`, `status`, `scheduled_seal_at`, `sealed_at`, `unlocked_at`, `last_seal_error`], [FK owner, status enum.],
  [`memory_blocks`], [`capsule_id`, `creator_id`, `type`, `position`, `text_content`, `caption`, `media_asset_id`], [FK kapsul, creator, media; posisi unik per kapsul.],
  [`media_assets`], [`capsule_id`, `uploader_id`, `media_type`, `storage_key`, `mime_type`, `size_bytes`, `status`], [FK kapsul/uploader; storage key unik.],
  [`document_states`], [`block_id`, `yjs_state` (Bytes), `state_vector` (Bytes), `revision`], [FK blok unik.],
  [`capsule_members`], [`capsule_id`, `user_id`, `status`, `joined_at`, `left_at`], [Unik (kapsul, user).],
)
#src("backend/prisma/schema.prisma")

#pagebreak()
== Physical data model (PDM), bagian 2

#table(columns: (1.3fr, 3.1fr, 1.65fr),
  head([Tabel], [Kolom utama], [Relasi / constraint]),
  [`capsule_recipients`], [`capsule_id`, `user_id` (opsional), `recipient_email`, `status`, `granted_by_id`], [Unik (kapsul, email).],
  [`invitations`], [`capsule_id`, `inviter_id`, `invitee_email`, `invitee_user_id`, `role`, `status`, `token_hash`, `expires_at`], [Hash unik; pending unik per kapsul/email/role.],
  [`unlock_policies`], [`capsule_id`, `version`], [FK kapsul unik.],
  [`unlock_conditions`], [`policy_id`, `parent_id`, `node_type`, `sort_order`, `unlock_at`, `required_approvals`, `electorate_snapshot`, `dependency_capsule_id`], [FK policy, parent dan kapsul dependensi; satu akar per policy.],
  [`approvals`], [`condition_id`, `user_id`, `approved_at`], [Unik (condition, user).],
  [`activity_logs`], [`capsule_id`, `actor_type`, `actor_user_id`, `action`, `metadata`, `created_at`], [FK kapsul dan aktor; isi aktor sesuai tipe.],
  [`notifications`], [`capsule_id`, `recipient_user_id`, `recipient_email`, `event_type`, `idempotency_key`, `payload`, `status`, `attempts`, `next_retry_at`], [Idempotency key unik.],
)

== Mengapa satu blok hanya memuat satu media?
Tipe blok adalah TEXT, IMAGE, AUDIO atau VIDEO. Blok teks menyimpan isi teks; blok media mengacu pada satu `media_asset_id` unik dan dapat memiliki caption. Dengan demikian, setiap foto atau rekaman dapat dipindah atau dihapus secara independen. File biner tidak dimasukkan ke dalam database; database menyimpan metadata dan lokasi file. Blok TEXT dapat memiliki satu state Yjs terpisah.

== Invarian yang dijaga oleh database
- FK mencegah referensi terhadap entitas yang tidak ada. Kebijakan penghapusan disesuaikan dengan relasinya.
- Constraint posisi unik dalam satu kapsul dibuat deferred pada migrasi. Penukaran posisi boleh mempunyai duplikasi sementara di tengah transaksi, tetapi harus unik saat commit.
- Satu media hanya dapat dilampirkan ke satu blok. Blok TEXT tidak boleh memiliki referensi media, sementara blok non-TEXT wajib memilikinya.
- Suara tidak boleh ganda untuk kondisi dan pengguna yang sama. Snapshot pemilih disimpan di kondisi APPROVAL saat penyegelan.
- Relasi ke user dan kapsul memisahkan peran, kepemilikan, pembuat blok, pemberi izin dan identitas penerima.
- Idempotency key membantu mencegah pembuatan job notifikasi duplikat.

Skema field di Prisma tidak menggantikan seluruh constraint khusus PostgreSQL. Karena itu bootstrap database menggunakan migrasi yang sudah tersedia, bukan hanya menghasilkan tabel dari definisi model.

#src("backend/prisma/schema.prisma; backend/prisma/migrations/")

#pagebreak()
= REST API dan keamanan

API menggunakan prefix `/api/v1`. REST dipakai ketika aksi dapat direpresentasikan sebagai request dan response terhadap resource, misalnya membuat kapsul. Endpoint di bawah adalah ringkasan; parameter dan response lengkap terdapat di `docs/api.md`. Notasi C berarti `/capsules/:capsuleId`.

#block[
#set text(size: 10.5pt)
#table(columns: (1.4fr, 2.25fr, 1.65fr),
  head([Operasi], [Endpoint (relatif)], [Input / tujuan]),
  [Register / login], [POST `/auth/register` \ POST `/auth/login`], [Nama, email, password; login mengeluarkan sesi.],
  [Sesi / profil], [POST `/auth/refresh`, `/auth/logout` \ GET `/users/me`], [Rotasi refresh, revokasi, profil.],
  [CRUD kapsul], [GET/POST `/capsules` \ GET/PATCH/DELETE C], [List; buat, lihat, rename, hapus.],
  [Blok cerita], [GET/POST C`/blocks` \ PATCH/DELETE C`/blocks/:blockId` \ POST C`/blocks/reorder`], [Tipe blok, isi/media, target posisi.],
  [Upload / baca media], [POST C`/media` \ GET `/media/:assetId`], [Multipart dan streaming.],
  [Berbagi], [C`/invitations`, C`/members`, C`/recipients` \ POST `/invitations/:invitationId/accept` atau `/decline`], [Undangan, anggota, penerima.],
  [Settings / lifecycle], [GET/PATCH C`/settings` \ POST C`/seal` \ POST C`/conditions/:conditionId/approvals`], [Policy, jadwal, segel, suara.],
  [Riwayat], [GET C`/activity`], [Pagination aktivitas.],
)
]
Contoh query list:
```http
GET /capsules?scope=owned&status=DRAFT&search=kuliah&page=1&limit=12
``` Filter dilakukan di backend berdasarkan hak akses. Parameter `sort` menentukan urutan.

== Autentikasi dan otorisasi
Login memverifikasi hash password (Argon2id, dengan fallback scrypt yang disediakan kode). Access JWT default berlaku 900 detik dan dikirim sebagai Bearer pada permintaan terlindungi. Guard memverifikasi token lalu menyediakan identitas pengguna untuk service. Refresh token di-hash di database, dikirim melalui cookie HttpOnly, dan dirotasi saat refresh. Deteksi reuse mencabut keluarga token; logout mencabut refresh yang sesuai.

Selain JWT, terdapat validasi DTO, pembatasan request, pemeriksaan CORS origin dan header CSRF untuk request refresh/logout. Cookie produksi perlu Secure melalui HTTPS. JWT menjawab siapa pengguna; otorisasi domain menjawab apakah pengguna tersebut boleh melakukan aksi pada kapsul tertentu.

#note[HTTP 400 berarti input/prasyarat tidak valid, 401 sesi tidak sah, 403 aksi tidak diizinkan, 404 resource tidak terlihat atau tidak ada, 409 konflik status, 413 file terlalu besar, 415 tipe media tidak didukung, dan 429 rate limit. Kode error domain memperjelas penyebabnya.]

#pagebreak()
= Collaborative editing: WebSocket dan Yjs

== Mengapa bukan REST saja?
REST tetap dipakai untuk CRUD, karena client mengetahui kapan harus meminta dan menerima response. Apabila dua pengguna menulis satu teks bersama, server perlu segera mengirim perubahan kepada pengguna lain tanpa menunggu polling HTTP. Socket.IO menyediakan jalur komunikasi dua arah yang mendukung WebSocket, room, event, dan acknowledgement (ACK).

Yjs menyelesaikan masalah berbeda. WebSocket mengangkut data; Yjs (CRDT atau Conflict-free Replicated Data Type) merepresentasikan operasi tulisan supaya update dari dokumen yang sama dapat digabung secara konsisten, termasuk saat urutan kedatangan berbeda. Yjs bukan sekadar parser atau saringan teks.

#figure(
  diagram(columns: (1fr, auto, 1.1fr, auto, 1fr), gutter: 5pt,
    node[Editor A \ Y.Doc A], [↔],
    node[Gateway \ Yjs service], [↔],
    node[Editor B \ Y.Doc B],
    [], [], [↓ ↑], [], [],
    [], [], node[PostgreSQL \ state, vector, revision], [], [],
  ),
  caption: [Dua pengguna pada blok yang sama. Delta melewati gateway; hasil valid dipersistenkan ke database.],
)
== Alur penyimpanan dan sinkronisasi
+ Saat membuka kapsul, client bergabung ke room melalui `capsule:join` menggunakan access JWT di handshake. Server memberikan dokumen yang boleh dibaca dan presence.
+ Setiap blok TEXT mempunyai Y.Doc sendiri. Ketika mengetik, Yjs menghasilkan delta biner. Client mengirim `yjs:update` dengan capsuleId, blockId, dan update (debounce pengiriman sekitar 120 ms pada editor).
+ Server memeriksa status DRAFT, keanggotaan aktif, ukuran update, serta validitas teks. Server merekonstruksi dokumen dari snapshot yang tersimpan, menerapkan update, dan menghitung state baru.
+ Snapshot Yjs, state vector, revisi, serta representasi teks biasa disimpan bersama dalam transaksi. Setelah commit, ACK dan broadcast update memberi konfirmasi dan memperbarui editor lain.
+ Saat bergabung kembali, client dapat menggunakan `yjs:sync` untuk memperoleh state resmi. Latensi jaringan tetap memengaruhi kecepatan dan kegagalan koneksi perlu ditangani; tidak ada jaminan setiap milidetik tersinkron.

Event struktural (tambah, hapus, reorder), status segel/buka dan perubahan membership disiarkan setelah operasi domain commit. REST tetap tersedia untuk operasi blok, termasuk penggantian isi teks melalui Yjs; collaborative typing normal memakai delta, bukan mengirim ulang seluruh string. Penggantian string yang sudah stale tidak otomatis memahami maksud pengguna lain.

#src("backend/src/modules/collaboration/yjs-document.service.ts; docs/api.md")

#pagebreak()
= Sealing: transaction dan locking

== Siklus hidup kapsul
#figure(
  diagram(columns: (1fr, auto, 1fr, auto, 1fr), gutter: 7pt,
    node[*DRAFT* \ Bisa diedit], [→], node[*SEALED* \ Cerita terkunci], [→], node[*UNLOCKED* \ Read-only],
    [], text(size: 8pt)[segel], [], text(size: 8pt)[policy benar], [],
  ),
  caption: [State machine satu arah. Status tidak kembali menjadi draf.],
)
Segel dapat diminta owner atau scheduler. Syaratnya minimal satu blok, policy valid, dan ambang approval dapat dipenuhi oleh daftar pemilih saat segel. Saat berhasil, status, waktu segel, snapshot pemilih, catatan aktivitas dan job notifikasi harus konsisten.

== Perbedaan transaction dan locking
*Transaction* adalah mekanisme database untuk menjadikan beberapa query sebagai satu unit kerja. Jika query terakhir gagal, query sebelumnya dalam transaksi ikut rollback; jika semuanya berhasil, commit membuat perubahan menjadi permanen. Query terpisah dapat commit sendiri-sendiri, sehingga perubahan sebagian mungkin terjadi. Misalnya, status sudah SEALED tetapi daftar pemilih belum tercatat karena query kedua gagal. Transaction tidak otomatis menyelesaikan seluruh race condition dan tidak dapat rollback email atau file eksternal.

*Locking* mengatur siapa yang boleh memodifikasi resource pada saat yang sama. Tanpa penguncian yang tepat, edit dapat membaca status DRAFT, sementara request lain menyegel kapsul sebelum edit pertama menulis data. Kode menggunakan satu batas mutasi per kapsul dengan antrean FIFO lokal dan row lock PostgreSQL di dalam transaksi.

```sql
SELECT id, owner_id, title, status::text AS status,
       scheduled_seal_at, sealed_at, unlocked_at, last_seal_error
FROM capsules WHERE id = ...::uuid FOR NO KEY UPDATE;
```
#src("backend/src/common/capsule-lock.service.ts (SQL disingkat)")
#v(3pt)
#table(columns: (1fr, 2fr, 2fr),
  head([Urutan lock], [Request pertama], [Request berikutnya]),
  [Edit dulu], [Status DRAFT diperiksa; delta disimpan; commit.], [Segel membaca hasil terbaru; cerita yang telah diterima tetap ada.],
  [Segel dulu], [Status berubah SEALED; commit.], [Edit membaca status SEALED, ditolak oleh service.],
)
== Apa yang terjadi ketika seal berjalan?
Di `LifecycleService.sealCapsule`, operasi membaca fakta di dalam lock, memvalidasi prasyarat, merekam snapshot pemilih, mengubah status, dan membuat activity log serta notifikasi. Callback `afterCommit` baru menyiarkan `capsule:sealed` ketika transaksi berhasil. Frontend kemudian mengunci editor. Ini juga menolak update yang terlambat sampai ke server, bukan sekadar menghilangkan tombol edit. Hilangnya koneksi sebelum ACK harus dibedakan dari kegagalan menyimpan: client perlu sinkron ulang.

#src("backend/src/modules/lifecycle/lifecycle.service.ts; backend/src/common/capsule-lock.service.ts")

#pagebreak()
== Activity diagram / swimlane penyegelan

Tabel alur berikut memisahkan pekerjaan pengguna, backend, dan database. Urutan aktivitas berjalan dari atas ke bawah. Skenario yang digambarkan adalah penyegelan manual; penyegelan terjadwal mengganti pemicu owner dengan scheduler yang menjalankan operasi domain yang sama.

#figure(
  table(columns: (1.05fr, 1.4fr, 1.5fr, 1.7fr),
    head([Tahap], [Owner / editor], [NestJS service], [PostgreSQL]),
    [1. Permintaan], [Owner menekan Seal. Editor mungkin masih mengirim delta.], [Terima request dan autentikasi.], [Belum ada perubahan.],
    [2. Tunggu giliran], [Menunggu respons.], [Antrean FIFO per kapsul. Masuk transaksi.], [Lock baris kapsul; baca status terkini.],
    [3. Validasi], [Tidak ada aksi], [Cek owner, status DRAFT, blok, policy dan daftar pemilih.], [Jika prasyarat gagal, rollback; kapsul tetap draf.],
    [4. Mutasi], [Menunggu], [Snapshot pemilih, status SEALED, log serta antrean notifikasi.], [Semua write berada dalam transaksi yang sama.],
    [5. Commit], [Menunggu], [Setelah transaksi berhasil, kirim event seal.], [Commit; lock dilepas.],
    [6. Respons], [Editor menjadi terkunci. Owner melihat status.], [Request edit berikutnya divalidasi ulang.], [Status bukan DRAFT; edit ditolak.],
    [7. Asinkron], [Penerima mendapat status / notifikasi.], [Worker memproses job; scheduler mengevaluasi policy.], [Job dan status tetap tersimpan.],
  ),
  caption: [Activity diagram dalam bentuk swimlane. Urutan transaksi ditentukan oleh lock, bukan waktu klik di browser.],
)

== Mengapa tidak hanya mengunci tombol?
Bayangkan editor sudah mengetik, tetapi koneksi sedang lambat. Pemilik menekan Seal di browser lain. Walaupun frontend segera menonaktifkan editor setelah menerima event, delta lama bisa masih berada dalam perjalanan. Backend harus membaca status setelah memperoleh lock. Jika segel telah commit lebih dulu, delta tersebut ditolak. Jika delta lebih dulu commit, hasilnya menjadi bagian dari kapsul.

Prinsipnya: transaksi menjamin perubahan database tidak setengah jadi; lock memastikan perubahan yang bersaing terhadap kapsul yang sama mempunyai urutan yang jelas.

#pagebreak()
= Opening policy berbentuk tree

== Model aturan
Suatu kapsul dapat mempunyai satu tanggal buka, jumlah persetujuan tertentu, atau ketergantungan dengan kapsul lain. Aturan tersebut dapat dikombinasikan. Tree dipilih karena kondisi dapat menjadi anak dari kondisi grup lain, tanpa membuat kolom baru untuk setiap variasi logika.

#figure(
  box(width: 100%, height: 64mm)[
    #edge(85mm, 15mm, 39mm, 27mm)
    #edge(85mm, 15mm, 123mm, 27mm)
    #edge(123mm, 39mm, 98mm, 50mm)
    #edge(123mm, 39mm, 146mm, 50mm)
    #tree-node(85mm, 8mm, [*AND*])
    #tree-node(39mm, 33mm, [TIME \ waktu tercapai])
    #tree-node(123mm, 33mm, [*OR*])
    #tree-node(98mm, 56mm, [APPROVAL \ 2 suara])
    #tree-node(146mm, 56mm, [DEPENDENCY \ kapsul B terbuka])
  ],
  caption: [Contoh policy: tanggal tercapai DAN (dua persetujuan ATAU kapsul B terbuka).],
)
Simpul GROUP_AND dan GROUP_OR menyimpan hubungan induk-anak. Daunnya TIME, APPROVAL dan DEPENDENCY. Secara fisik, `unlock_conditions.parent_id` mengacu kembali ke tabel yang sama; `policy_id` menentukan pohon asal.

== Evaluasi rekursif
Potongan fungsi berikut menunjukkan inti evaluasi di `unlock-policy.ts`.

```ts
export function evaluatePolicyTree<T extends Expression<T>>(
  node: T, testLeaf: (leaf: T) => boolean
): boolean {
  if (node.type === 'GROUP_AND')
    return node.children.every(child => evaluatePolicyTree(child, testLeaf));
  if (node.type === 'GROUP_OR')
    return node.children.some(child => evaluatePolicyTree(child, testLeaf));
  return testLeaf(node);
}
```
Pada contoh tree, walaupun dua pemilih telah memberi approval, root belum bernilai benar jika tanggal belum tiba. Sebaliknya jika tanggal sudah tiba dan kapsul B terbuka, root benar tanpa perlu dua suara. Apabila root OR dapat melewati syarat TIME, pemilik diminta memberikan konfirmasi eksplisit.

== Validasi dan evaluasi otomatis
Parser membatasi tree hingga 5 tingkat dan 25 node, menolak tipe salah, grup kosong, serta waktu tidak valid. Dependensi tidak boleh menunjuk dirinya sendiri, membentuk siklus, atau merujuk kapsul yang tidak terlihat oleh pemilik. APPROVAL memakai snapshot owner dan kolaborator aktif pada saat segel, bukan semua recipient; satu pemilih satu suara per kondisi.

Scheduler memeriksa draf yang mencapai jadwal segel dan kapsul SEALED dengan kandidat kondisi terpenuhi. Interval default 30 detik; persetujuan dan pembukaan dependensi juga dapat memicu evaluasi. Jadwal tersimpan di DB agar dapat diperiksa lagi setelah restart. Draf yang gagal disegel mencatat `lastSealError`, dan dapat dievaluasi kembali setelah perbaikan yang relevan. Pembukaan dilakukan service domain, termasuk mengubah status dan membuat notifikasi, bukan timer di browser.

#pagebreak()
= Penyimpanan media dan notifikasi

== Storage saat ini: local private server storage
Aplikasi saat ini tidak memakai AWS S3 atau Supabase Storage. Multer menerima multipart upload melalui controller NestJS. File disimpan pada direktori privat yang ditentukan oleh `MEDIA_STORAGE_DIR` (contoh konfigurasi `../storage/private`). File tidak disajikan sebagai static public assets.

#table(columns: (1fr, 1.65fr, 2.35fr),
  head([Jenis], [Ukuran maksimum], [Format yang didukung]),
  [Foto], [10 MiB], [JPEG, PNG, WebP],
  [Audio], [25 MiB], [MP3, M4A, WAV, Ogg, WebM audio],
  [Video], [100 MiB], [MP4, WebM video],
)
Upload memakai file staging, validasi tipe/tanda tangan file serta batas ukuran. Aset mendapat storage key unik, metadata dicatat di database, dan kemudian dapat dilampirkan ke satu blok. Finalisasi upload juga perlu memeriksa status dan izin kembali karena kapsul dapat disegel selama proses upload. Aset yang tidak lagi dilampirkan dibersihkan setelah masa tenggang default 24 jam.

Saat membaca media, server memeriksa izin akses terhadap kapsul dan statusnya, lalu melakukan streaming. Header Range mendukung pengambilan bagian file audio/video. Database transaction tidak meliputi filesystem, sehingga diperlukan penanganan aset lepas dan cleanup.

== Email menggunakan antrean
#figure(
  diagram(columns: (1fr, auto, 1fr, auto, 1fr), gutter: 6pt,
    node[Peristiwa domain \ undang/segel/buka], [→],
    node[Job notifikasi \ PostgreSQL], [→],
    node[Worker \ log/test/SMTP],
  ),
  caption: [Pola transactional outbox: job tersimpan bersama perubahan domain, lalu dikirim terpisah.],
)
Notifikasi diambil worker menggunakan lease dan row lock `FOR UPDATE SKIP LOCKED`. Status, jumlah percobaan, jadwal retry dan idempotency key tersimpan di tabel notifications. Kegagalan pengiriman tidak membatalkan segel yang sudah commit; worker mencoba kembali sesuai batas dan backoff. Pengiriman SMTP pada akhirnya bersifat at-least-once: kegagalan setelah server email menerima pesan, tetapi sebelum status tersimpan, masih dapat menyebabkan duplikat. 

#table(columns: (1fr, 2.5fr),
  head([Transport], [Kegunaan]),
  [`log`], [Default lokal; mencatat peristiwa, tidak mengirim email sungguhan.],
  [`test`], [Menampung pengiriman di memori untuk pengujian.],
  [`smtp`], [Mengirim ke SMTP terkonfigurasi; bisa Mailpit lokal atau penyedia email.],
)
#src("backend/src/modules/media/; backend/src/modules/notifications/; backend/.env.example")

#pagebreak()
= Menjalankan dan menguji aplikasi

== Setup lokal
Prasyarat repository: Node.js `>=24.15.0 <25`, pnpm `12.14.0` dan Docker Compose. Jalankan dari root repository. Salin file env contoh hanya apabila file tujuan belum ada, lalu isi secret yang berbeda dan kuat. Contoh PowerShell:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env.local)) {
  Copy-Item frontend/.env.example frontend/.env.local
}
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
pnpm install --frozen-lockfile
pnpm --filter backend exec prisma generate
pnpm db:up
pnpm db:migrate
```
Jalankan perintah Node dua kali untuk mengisi `JWT_ACCESS_SECRET` dan `REFRESH_TOKEN_PEPPER` pada backend. Pastikan `DATABASE_URL` mengarah ke DB dev dan `TEST_DATABASE_URL` ke DB tes bernama `ruang_kelak_test`. Jalankan `pnpm dev:backend` dan `pnpm dev:frontend` pada terminal terpisah. Frontend: #link("http://localhost:3000")[localhost:3000]. Health API: #link("http://localhost:4000/api/v1/health")[localhost:4000/api/v1/health].

== Pengujian manual multi-user dan email
Satu PC dan localhost sudah dapat mendemonstrasikan multi-user jika akun/sesi berbeda mengakses backend dan database yang sama. Gunakan profil browser berbeda atau browser biasa dan incognito; dua tab biasa dapat berbagi refresh cookie. Untuk tiga aktor gunakan tiga profil terisolasi. `pnpm demo:seed` menyediakan akun demo lokal seperti pada README; jangan gunakan seed tersebut di produksi.

Untuk menguji email tanpa mengirim pesan betulan, jalankan:
```powershell
docker compose --profile mail up -d mailpit
```
Ubah `backend/.env`, restart backend:
```ini
MAIL_TRANSPORT=smtp
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
LIFECYCLE_RECONCILE_INTERVAL_MS=1000
NOTIFICATION_POLL_INTERVAL_MS=1000
```
Gunakan tanggal segel dan buka yang berdekatan tetapi valid (TIME setelah jadwal segel). Jika UI tidak menyediakan input detik, gunakan API pengaturan dengan ISO 8601 bertanda zona waktu atau jadwalkan beberapa menit ke depan. Alternatif demo cepat: pilih approval satu suara, seal lalu approve. Cek email di #link("http://localhost:8025")[Mailpit localhost:8025]. Interval 1 detik hanya untuk tes lokal; bukan jaminan pengiriman tepat satu detik. Kembalikan interval normal setelah selesai.

#pagebreak()
== Verifikasi teknis dan rubrik PBKK

Jalankan secara berurutan, terutama di Windows. Unit test dan E2E menggunakan Jest, dengan Supertest untuk endpoint HTTP. Harness E2E menggunakan DB tes khusus; jangan mengarahkannya ke database yang menyimpan data penting.

```powershell
pnpm typecheck
pnpm lint
pnpm --filter backend build
pnpm --filter frontend build
pnpm test:backend
pnpm test:backend:e2e
pnpm test:backend:cov
```
Coverage memakai V8, mencakup suite unit dan E2E, dengan ambang global 70 persen pada statements, branches, functions, dan lines. Laporan HTML berada di `backend/coverage`. Angka aktual harus diambil dari perintah tersebut, bukan dari nilai threshold konfigurasi.

#table(columns: (1.3fr, 2.9fr),
  head([Skenario], [Hal yang perlu dibuktikan saat demo / pengujian]),
  [Auth], [Login berhasil; token tidak sah mendapat 401; percobaan akses kapsul orang lain tidak membocorkan isi.],
  [CRUD dan filter], [Buat, rename, hapus draf; hasil search, filter, dan halaman sesuai data yang berhak dilihat.],
  [Upload], [File valid dapat dibaca editor; tipe atau ukuran salah ditolak; URL media SEALED tidak dapat dibaca.],
  [Kolaborasi], [Dua akun menulis blok sama; lihat hasil gabungan; reload kedua browser; hasil tetap konsisten.],
  [Sealing], [Edit yang sampai sebelum commit tersimpan; edit setelah segel ditolak; recipient dan editor tidak membaca isi.],
  [Opening], [Satu pemilih tidak bisa memberi dua suara. AND, OR, TIME, threshold dan dependensi memberikan hasil sesuai kebijakan.],
  [Worker / scheduler], [Buat jadwal cepat, lihat status berubah tanpa klik; lihat job email dan pesan Mailpit atau retry saat gagal.],
)
== Kesesuaian ketentuan tugas
- Ide proyek, fitur/user stories dan skema database didokumentasikan sebagai bagian dari source code (dokumen ini, README, API, serta model data).
- Konsep custom project mencakup autentikasi JWT dengan refresh, akses berdasarkan peran, CRUD, upload lokal dengan validasi tipe/ukuran, pencarian, filtering, pagination, dan pengujian.
- Target coverage minimal 70 persen dikonfigurasi, namun perlu menyimpan hasil pengujian aktual sebelum menyatakan lulus.
- Deliverable lain: source code, video demo YouTube unlisted yang menunjukkan user stories yang diimplementasikan dan menjelaskan kode (webcam sesuai ketentuan), dan `youtube.link`.

#note[Status verifikasi dokumen: analisis berdasarkan source code acuan. Aplikasi, database, e2e, coverage dan pengiriman SMTP eksternal tidak dijalankan ulang dalam penyusunan dokumen ini. Deployment bukan syarat wajib yang dinyatakan di brief final project; pastikan instruksi tambahan terbaru dari dosen.]

#pagebreak()
= Rencana deployment dan persiapan presentasi

== Opsi deployment
Demo lokal merupakan opsi yang memadai selama semua alur dapat didemonstrasikan. Jika ingin aplikasi dapat diakses melalui internet, pisahkan layanan sesuai kebutuhan runtime.

#figure(
  diagram(columns: (1fr, auto, 1.25fr, auto, 1fr), gutter: 5pt,
    node[Frontend \ mis. Vercel], [↔],
    node[Backend NestJS \ proses jangka panjang], [↔],
    node[PostgreSQL \ mis. Supabase],
    [], [], [↓], [], [],
    [], [], node[Volume persisten \ media privat], [], [],
  ),
  caption: [Rancangan hosting, bukan deployment aktual. Backend juga terhubung ke SMTP jika diaktifkan.],
)
Pertahankan satu proses backend yang dapat menjalankan koneksi Socket.IO, scheduler dan worker secara berkelanjutan, misalnya pada VM atau platform container dengan volume persisten. Frontend dapat di-host terpisah. Supabase PostgreSQL dapat menjadi alternatif PostgreSQL lokal selama koneksi dan migrasi Prisma dikonfigurasi dengan tepat. Menaruh seluruh sistem di lingkungan function yang berhenti setelah request kurang sesuai dengan scheduler dan koneksi persisten saat ini. Jika ingin memakai object storage seperti S3, diperlukan perubahan layanan media dan skema pengamanan akses file; bukan sekadar mengganti URL database.

== Checklist produksi
- Konfigurasikan `DATABASE_URL`, migrasi database tujuan, secret JWT/refresh, `CORS_ALLOWED_ORIGINS`, serta `NEXT_PUBLIC_API_BASE_URL` yang benar pada frontend.
- Gunakan HTTPS/WSS dan `COOKIE_SECURE=true`. Atur cookie SameSite berdasarkan topologi domain, idealnya origin yang same-site atau reverse proxy. Uji credentialed CORS, refresh dan Socket.IO lewat URL publik.
- Mount volume privat yang persisten (misalnya `/data/private` sebagai MEDIA_STORAGE_DIR), backup file dan DB bersama. Jangan menempatkan file privat pada direktori publik.
- Isi `APP_PUBLIC_URL` dan konfigurasi SMTP dengan kredensial aman; uji pengiriman nyata. Jangan commit file env, menjalankan seed demo atau test DB pada produksi.
- Uji cold restart: jadwal dan job tetap dapat ditemukan; file dapat dibaca setelah restart; sesi pengguna dan status akses benar.

== Pokok penjelasan pada video
1. Mengapa REST untuk CRUD dan WebSocket untuk komunikasi dua arah? Mengapa Yjs diperlukan meskipun sudah ada socket?
2. Mengapa satu model kapsul dan relasi anggota lebih baik daripada dua sistem CRUD terpisah?
3. Bedakan atomicity transaksi dengan serialisasi row lock. Tunjukkan dua urutan edit vs seal.
4. Gambarkan policy tree dan evaluasi satu contoh kombinasi AND/OR.
5. Terangkan keterkaitan NestJS, Prisma, JWT, Multer, dan Jest dengan materi PBKK. Tunjukkan pengujian aktual dan keterbatasan project.

== Referensi
- #link("https://github.com/mamaals/ruang_kelak")[Repository Ruang Kelak], README, `docs/api.md`, `docs/data-model-and-lifecycle.md`, Prisma schema dan source implementation.
- Brief Final Project PBKK (bagian 1.3, 2, 4.3) serta slide W02-W08, sesuai referensi pembelajaran mata kuliah.
- #link("https://docs.nestjs.com/")[NestJS], #link("https://docs.yjs.dev/")[Yjs], #link("https://socket.io/docs/v4/")[Socket.IO], dan #link("https://www.prisma.io/docs/")[Prisma] (rujukan konsep).

