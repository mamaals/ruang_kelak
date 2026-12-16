# API Ruang Kelak

REST memakai prefix `/api/v1`. Rute di bawah relatif terhadap prefix itu. `GET /health` dan `POST /auth/*` memakai aturan autentikasi masing-masing. Semua rute lain memerlukan `Authorization: Bearer <accessToken>`. Parameter ID memakai UUID. Waktu pada respons JSON memakai ISO 8601. Validasi menolak field DTO asing.

Respons error berbentuk `{ error: { code, message, statusCode, timestamp, path, details? } }`. `details`, jika ada, berisi daftar `{ field, message }`. Kode umum meliputi `VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `RATE_LIMIT_EXCEEDED` (429), dan `SERVICE_UNAVAILABLE` (503). Resource yang tidak terlihat biasanya mengembalikan 404. Ketika tersedia, `Retry-After` menyatakan waktu tunggu dalam detik.

## Kesehatan, sesi, dan profil

| Metode dan rute | Input | Sukses | Error khusus |
| --- | --- | --- | --- |
| `GET /health` | — | 200 `{ status: 'ok', db: 'up', timestamp }` | 503 jika PostgreSQL tidak tersedia |
| `POST /auth/register` | `{ name, email, password }` | 201 `{ user }` | 409 `EMAIL_ALREADY_EXISTS` |
| `POST /auth/login` | `{ email, password }` | 200 sesi dan cookie refresh | 401 `INVALID_CREDENTIALS`, 429 pembatasan login |
| `POST /auth/refresh` | Cookie refresh dan header CSRF | 200 sesi dan cookie hasil rotasi | 401 `REFRESH_TOKEN_INVALID`, 403 `CSRF_ORIGIN_INVALID` |
| `POST /auth/logout` | Cookie refresh jika tersedia, header CSRF | 204, mengosongkan cookie | 403 `CSRF_ORIGIN_INVALID` |
| `GET /users/me` | Bearer | 200 `{ user }` | 401 jika akun tidak ada atau token tidak sah |

`user` berisi `id`, `name`, `email`, dan `createdAt`. Sesi berisi `{ user, accessToken, expiresIn }` dengan `expiresIn` dalam detik (default 900). Email ASCII divalidasi, dipangkas, dan dinormalisasi ke huruf kecil, maksimum 254 karakter. Nama registrasi dipangkas dan wajib 1–120 karakter. Kata sandi 8–128 code point dengan setidaknya satu karakter bukan spasi.

Cookie default `rk_refresh` adalah `HttpOnly`, `SameSite=Lax`, dan `Path=/api/v1/auth`. Transport produksi memakai `Secure`. Permintaan refresh/logout dari browser mengirim cookie dan `X-Requested-With: ruang-kelak`. Server memeriksa `Origin` atau fallback `Referer` bila tersedia. Klien non-browser tanpa keduanya tetap wajib mengirim header tersebut. CORS hanya mengizinkan origin terkonfigurasi. Deteksi penggunaan ulang refresh mencabut keluarga token.

| Pembatas default | Kuota | Dasar |
| --- | --- | --- |
| REST umum | 120/menit | IP per handler |
| Register, login | 5/15 menit, 5/menit | IP per handler |
| Refresh, logout | 20/menit masing-masing | IP per handler |
| Kegagalan login | 10/15 menit | email ternormalisasi |
| Kirim undangan | 10/15 menit dan 30/hari per kapsul | pengguna, serta kuota kapsul |
| Terima/tolak undangan | 15/15 menit | pengguna, kuota berbagi antara kedua operasi |

## Kapsul

| Metode dan rute | Input | Sukses |
| --- | --- | --- |
| `GET /capsules` | Filter dan pagination di bawah | 200 `{ items, counts, pagination }` |
| `POST /capsules` | `{ title }` | 201 `{ capsule }`, status `DRAFT` |
| `GET /capsules/:capsuleId` | — | 200 `{ capsule }` |
| `PATCH /capsules/:capsuleId` | `{ title }` | 200 `{ capsule }` |
| `DELETE /capsules/:capsuleId` | — | 204 |

Judul dipangkas, 1–120 code point, dan harus mengandung karakter terlihat. List menerima `scope=all|owned|shared` (default `all`), `status=DRAFT|SEALED|UNLOCKED`, `search` (pencarian judul literal tanpa membedakan besar-kecil huruf, maks. 120), `sort=updatedAt:desc|updatedAt:asc|createdAt:desc|createdAt:asc|title:asc|title:desc` (default `updatedAt:desc`), `page` (default 1) dan `limit` (default 12, 1–50). `counts` berisi `all`, `owned`, `shared`, dan `invitations` tanpa filter search/status. `pagination` berisi `page`, `limit`, `total`, `totalPages`, `hasNextPage`, dan `hasPrevPage`.

Item memuat `id`, `title`, `role`, `status`, `openingSummary: { kind, unlockAt }`, `updatedAt`, `createdAt`, dan `memberCount` (pemilik dan kolaborator aktif). `kind` ialah `UNSET`, `TIME`, atau `CONDITIONAL`. Detail menambahkan `scheduledSealAt`, `sealedAt`, `unlockedAt`, `lastSealError` (khusus pemilik DRAFT) serta `capabilities` dengan `canRename`, `canDelete`, `canManageSettings`, `canManageSharing`, `canEditStory`, `canLeave`, dan `canViewActivity`.

Rename dan delete khusus pemilik draf. Peran lain ditolak 403, dan status non-draf menghasilkan 409 `CAPSULE_NOT_DRAFT` setelah pemeriksaan peran. Delete dapat menghasilkan 409 `CAPSULE_REFERENCED_AS_DEPENDENCY`.

## Blok cerita dan media

Rute blok memakai prefix `/capsules/:capsuleId/blocks`. Pembaca yang sah mendapat 403 `STORY_SEALED` selama kapsul disegel. Mutasi memerlukan pemilik atau kolaborator aktif pada draf.

| Metode dan akhiran rute | Input | Sukses |
| --- | --- | --- |
| `GET /` | — | 200 `{ blocks }` |
| `POST /` | `{ type, textContent?, caption?, mediaAssetId? }` | 201 `{ block }` |
| `POST /reorder` | `{ blockId, targetPosition }`, indeks nol | 200 `{ blocks }` |
| `PATCH /:blockId` | Setidaknya satu dari `textContent`, `caption`, `mediaAssetId` | 200 `{ block }` |
| `DELETE /:blockId` | — | 200 `{ deletedBlockId, blocks }` |

Blok memuat `id`, `capsuleId`, `type`, `position`, `textContent`, `caption`, `creator: { id, name }`, `media`, `createdAt`, dan `updatedAt`. `TEXT` menerima teks maksimal 50.000 code point. `IMAGE`, `AUDIO`, dan `VIDEO` membutuhkan aset yang sesuai saat dibuat, dengan caption opsional 500 code point. PATCH menerima caption `null` untuk menghapusnya. Posisi di luar jangkauan menghasilkan 400 `VALIDATION_ERROR`. ID blok tidak dikenal menghasilkan 404 `BLOCK_NOT_FOUND`. Aset yang sudah dipakai atau tidak dapat dilampirkan menghasilkan 409 `MEDIA_NOT_AVAILABLE`.

| Metode dan rute | Input | Sukses |
| --- | --- | --- |
| `POST /capsules/:capsuleId/media` | `multipart/form-data` dengan `file` dan `mediaType=IMAGE|AUDIO|VIDEO` | 201 `{ asset }` |
| `GET /media/:assetId` | Bearer, opsional satu `Range: bytes=…` | 200 stream penuh, atau 206 dengan `Content-Range` |

Objek aset publik berisi `id`, `mediaType`, `originalFilename`, `mimeType`, `sizeBytes`, dan `url` relatif terhadap prefix API. Respons upload menambahkan `capsuleId`, `status` (`UPLOADED`), dan `createdAt`. Jenis yang didukung mencakup JPEG/PNG/WebP (10 MiB), MP3/M4A/WAV/Ogg/WebM audio (25 MiB), serta MP4/WebM video (100 MiB). Format/jenis yang tidak cocok memberi 415 `UNSUPPORTED_MEDIA_TYPE`, file melebihi batas 413 `PAYLOAD_TOO_LARGE`, dan range tidak valid 416 `RANGE_NOT_SATISFIABLE` dengan `Content-Range: bytes */<size>`. Media terkunci mengembalikan 403 `STORY_SEALED` kepada pembaca yang sah. Aset yang belum dilampirkan hanya dapat dibaca pengunggah yang masih boleh mengedit. Aset tersembunyi, terhapus, atau kehilangan file memberi 404. Respons file memakai `Cache-Control: private, no-store` dan `Accept-Ranges: bytes`.

## Berbagi dan undangan

Mutasi daftar berbagi hanya selama DRAFT. Undangan mengaktifkan kolaborator. Penetapan penerima berlaku terpisah dan tidak memerlukan penerimaan undangan kolaborator. Kedua POST yang menerima `{ email }` memakai validasi email yang sama dengan registrasi.

| Metode dan rute | Akses | Sukses |
| --- | --- | --- |
| `GET /capsules/:capsuleId/invitations` | Pemilik | 200 `{ invitations }` yang masih pending |
| `POST /capsules/:capsuleId/invitations` `{ email }` | Pemilik draf | 201 `{ invitation, notificationQueued: true }` |
| `DELETE /capsules/:capsuleId/invitations/:invitationId` | Pemilik draf | 204 |
| `GET /invitations` | Akun yang diundang | 200 `{ invitations }` yang masih bisa ditanggapi |
| `POST /invitations/:invitationId/accept` | Akun yang diundang | 200 `{ invitation, membership }` |
| `POST /invitations/:invitationId/decline` | Akun yang diundang | 200 `{ invitation }` |
| `GET /capsules/:capsuleId/members` | Pemilik atau kolaborator | 200 `{ owner, members }` |
| `DELETE /capsules/:capsuleId/members/me` | Kolaborator draf | 204 |
| `DELETE /capsules/:capsuleId/members/:memberId` | Pemilik draf | 204 |
| `GET /capsules/:capsuleId/recipients` | Pemilik | 200 `{ recipients }` |
| `POST /capsules/:capsuleId/recipients` `{ email }` | Pemilik draf | 201 `{ recipient }` |
| `DELETE /capsules/:capsuleId/recipients/:recipientId` | Pemilik draf | 204 |

Undangan terkirim memuat `id`, `email`, `role`, `status`, `expiresAt`, dan `createdAt`. Respons accept/decline menambah `capsuleId`. Item inbox memuat `id`, `capsuleId`, `capsuleTitle`, `capsuleStatus`, `inviter: { id, name }`, `role`, `status`, `expiresAt`, dan `createdAt`. `membership` memuat `id`, `capsuleId`, `userId`, `status`, dan `joinedAt`. Daftar anggota menambah `name` dan `role`, hanya pemilik mendapat `email` anggota. `owner` memuat `id`, `name`, dan `role`. Penerima memuat `id`, `email`, `name` dan `userId` yang boleh null, `status`, serta `createdAt`.

Kode konflik meliputi `INVITATION_ALREADY_PENDING`, `INVITATION_NOT_PENDING` (termasuk pengulangan accept/decline), `INVITATION_EXPIRED`, `ALREADY_MEMBER`, `DUPLICATE_GRANT`, dan `CAPSULE_NOT_DRAFT` (409). Pemilik tidak dapat memakai rute leave (400 `OWNER_CANNOT_LEAVE`). Pengguna yang tidak cocok dengan identitas undangan mendapat 404.

## Pengaturan, penyegelan, dan aktivitas

Semua rute berikut memakai prefix `/capsules/:capsuleId`.

| Metode dan akhiran rute | Input | Sukses |
| --- | --- | --- |
| `GET /settings` | — | 200 pengaturan dan progres |
| `GET /dependency-candidates` | Pemilik draf | 200 `{ candidates: [{ id, title, status }] }` |
| `PATCH /settings` | `{ scheduledSealAt?, policy?, confirmEarlyOpening? }` | 200 pengaturan dan progres |
| `POST /seal` | Pemilik, tanpa body | 200 `{ transitioned, outcome, sealedAt, status }` |
| `POST /conditions/:conditionId/approvals` | Pemilih terdaftar, tanpa body | 200 `{ approval, alreadyApproved, unlocked }` |
| `GET /activity` | `page` default 1, `limit` default 20, 1–50 | 200 `{ items, pagination }` |

Keadaan pengaturan berisi `scheduledSealAt`, `lastSealError`, `policy`, `progress`, `hasEarlyOpeningRisk`, `canConfigure`, dan `prerequisites`. Prasyarat pemilik draf memuat `hasBlock`, `hasPolicy`, `validElectorate`, `readyToSeal`, dan `reason`. Nilainya null untuk pembaca lain. `scheduledSealAt: null` menghapus jadwal, `policy: null` menghapus kebijakan. Field yang dihilangkan mempertahankan nilai sebelumnya.

Node kebijakan memiliki satu bentuk sesuai `type`.

- `GROUP_AND` dan `GROUP_OR` dengan `children` yang berisi minimal satu node.
- `TIME` dengan `unlockAt` ISO 8601, wajib bertanda zona, di masa depan, dan setelah jadwal segel bila ada.
- `APPROVAL` dengan `requiredApprovals` bilangan bulat positif.
- `DEPENDENCY` dengan `dependencyCapsuleId` yang terlihat bagi pemilik.

Pohon dibatasi 5 tingkat dan 25 node. Setiap progres memuat `id`, `type`, dan `satisfied`. Field lanjutannya ialah `children`, `unlockAt`, `approvals`/`requiredApprovals`/`eligible`/`alreadyApproved`, atau `dependencyStatus` dan judul yang boleh dilihat. ID dependensi disembunyikan dari pembaca saat kapsul tujuan tidak terlihat. Jika suatu kebijakan bisa terpenuhi tanpa syarat TIME yang dikonfigurasi, kirim `confirmEarlyOpening: true` (400 `EARLY_OPENING_CONFIRMATION_REQUIRED` jika absen). Siklus ditolak dengan 409 `CYCLE_DETECTED`.

`POST /seal` berhasil dengan `transitioned: true` dan `outcome: 'SEALED'`. `status` bisa langsung `UNLOCKED` jika syarat sudah terpenuhi. Prasyarat tidak terpenuhi menghasilkan 400 `SEAL_PREREQUISITES_UNMET`, segel ulang 409 `CAPSULE_ALREADY_SEALED`. Persetujuan memuat `id`, `conditionId`, `userId`, dan `approvedAt`. Pengulangan suara sewaktu masih SEALED mengembalikan `alreadyApproved: true`. Suara di luar status SEALED ditolak dengan 409 `CAPSULE_NOT_SEALED`, pemilih di luar snapshot 403.

Item aktivitas memuat `id`, `action`, `actorType`, `actor: { id, name } | null`, `metadata`, dan `createdAt`. Urutan terbaru dulu, lalu ID menurun. Recipient SEALED mendapat 403 untuk aktivitas. Endpoint hanya baca.

## Socket.IO

Gunakan namespace `/realtime` pada origin API, dengan `handshake.auth.token` berupa access JWT. Jangan mengirim token melalui query string. Server memvalidasi origin, usia token, identitas, room, dan otorisasi tiap operasi. Batas default 60 pesan/detik per koneksi. ACK sukses berbentuk `{ ok: true, ...payload }`. ACK gagal berbentuk `{ ok: false, error: { code, message, statusCode } }`. Token kedaluwarsa dapat memutus koneksi dengan `TOKEN_EXPIRED`.

| Event klien | Payload | Tambahan ACK sukses |
| --- | --- | --- |
| `auth:refresh` | `{ token }` untuk akun yang sama | — |
| `capsule:join` | `{ capsuleId }` | `{ capsuleId, role, status, documents, onlineUsers }` |
| `capsule:leave` | `{ capsuleId }` | — |
| `yjs:sync` | `{ capsuleId, blockId }` | `{ blockId, state, revision }` |
| `yjs:update` | `{ capsuleId, blockId, update }` dengan delta biner | `{ blockId, revision, textContent, updatedAt }` |

Dokumen join memuat `{ blockId, state, revision }` dengan state biner, dan kosong untuk kapsul SEALED. `onlineUsers` memuat `{ userId, name }`. Sync memerlukan izin membaca. Update memerlukan editor draf, maksimal 256 KiB per delta dan 2 MiB untuk snapshot.

Event perubahan domain menyertakan `capsuleId` dan `actorId` (nullable) dan dikirim setelah transaksi commit. `block:created`/`block:updated` menambahkan `block`, `blocks:reordered` menambahkan `blocks`, dan `block:deleted` menambahkan `deletedBlockId` serta `blocks`. `capsule:renamed` menambahkan `title` dan `updatedAt`. `capsule:deleted`, `capsule:settingsUpdated`, dan `activity:recorded` menjadi sinyal perubahan. `capsule:sealed`/`capsule:unlocked` membawa waktu transisi, dan `approval:recorded` membawa `conditionId`. `yjs:update` membawa `blockId`, delta `update`, `revision`, `textContent`, dan `updatedAt` ke room, dengan pengirim delta WebSocket dikecualikan. `presence:updated` membawa `{ capsuleId, onlineUsers }`. `membership:revoked` membawa `{ capsuleId, reason }` ke koneksi pengguna yang dikeluarkan dari room.
