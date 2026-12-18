# ADR-001 — Arsitektur Hibrida Offline-First PWA

- Status: **Proposed** (fondasi Gate 0 Teknis dikunci oleh ADR ini;
  parameter pra-DPIA dapat direvisi setelah keputusan DPIA)
- Tanggal: 2026-12-18
- Iterasi terkait: 1 (fondasi), 2–3 (konsultasi, tindak lanjut, F10)
- Kontrak terkait: `docs/openapi.yaml`, schema Zod di `shared/`

## Konteks

Wilayah kepulauan memiliki konektivitas intermiten. Jejaring rujukan
(PUSKESMAS → RS, dibantu TRANSPORT) dan pemantauan DINKES harus tetap
berjalan saat offline, lalu menyinkronkan data secara andal begitu
tersambung — termasuk keterlambatan berhari-hari. Pada saat yang sama,
data klinis adalah data pribadi yang wajib dilindungi (gerbang DPIA,
BR-08), jejak keputusan harus dapat diaudit, dan perangkat lapangan
dapat hilang/dicabut sewaktu-waktu.

## Keputusan

Arsitektur yang dipilih adalah **hibrida offline-first PWA**:

1. **Klien PWA offline-first.** Client (React + Vite + Tailwind CSS v4)
   adalah PWA yang menyimpan data lokal di IndexedDB (Dexie.js),
   terenkripsi **AES-256-GCM via Web Crypto API** (lihat sub-bab
   enkripsi di bawah). Antrean store-and-forward `sync_queue` hidup
   **hanya di IndexedDB klien**, tetap valid **≥ 72 jam** di perangkat.
   Dilarang membuat tabel `sync_queue` di PostgreSQL.
2. **Server terpusat yang menerima sinkronisasi.** Server Node.js 22 +
   Express + Knex/PostgreSQL menerima payload tersinkronisasi
   (≤ 50 KB per payload, kompresi Brotli/Gzip, paginasi kursor, header
   `Idempotency-Key` wajib pada semua mutasi POST/PATCH), mencatat
   konflik di `sync_conflicts` (server), dan tidak pernah menyimpan
   antrean offline klien.
3. **ID dibuat klien.** `patient_id` dan `referral_id` adalah UUID yang
   dibuat di sisi klien (bukan auto-increment server) agar relasi
   offline tetap valid sebelum sinkronisasi pertama. Payload memakai
   `from_facility_code`/`to_facility_code`; server memetakannya ke FK
   `facilities.id` lewat kolom unik `facilities.code`
   (cth. `PKM-MLK-01`, `RSU-MLK-01`, `DINKES-MLK-01`).
4. **Cap waktu ganda (BR-05).** `decision_at_device` diisi klien saat
   keputusan dibuat; `received_at_server` diisi server saat payload
   diterima. Keduanya tidak saling menimpa sehingga keterlambatan
   sinkronisasi terlihat di audit.
5. **Audit append-only.** Tabel `audit_logs` menolak UPDATE/DELETE di
   level database (trigger PostgreSQL); koreksi dilakukan dengan entri
   baru. Aksi audit memakai enum baku `AUDIT_ACTIONS`.
6. **Batasan peran & layar.** Maksimal 3 layar utama per peran
   (`PUSKESMAS`, `RS`, `TRANSPORT`, `DINKES`). Pasien tidak
   memiliki akun/login. Peran TRANSPORT menerima penugasan operasional
   **tanpa data klinis** (guardrail US-TRP-01; skema
   `transport/assignments` tidak memuat field klinis).
7. **Aturan domain yang tidak dimatikan UI.** Mode F4 "Kirim Dulu,
   Data Menyusul" (BR-03): rujukan `GAWAT_DARURAT` tidak dapat ditolak
   RS lewat alur normal. Penolakan non-darurat wajib kode alasan **dan**
   alternatif (BR-04), ditegakkan di schema Zod, service, dan DB.
   Gerbang DPIA (BR-08): data pengembangan wajib sintetis; migrasi F10
   terblokir selama `dpia_approved = false`.
8. **Bahasa antarmuka 100% Bahasa Indonesia**, hard-coded (bukan i18n),
   kecuali diputuskan lewat ADR baru.

### Parameter sesi & MFA sementara pra-DPIA

Nilai berikut adalah **default sementara Gate 0** yang dapat direvisi
setelah keputusan DPIA (khususnya A6 untuk MFA). Nilai yang sama
diimplementasikan di konstanta `shared`, env server, dan OpenAPI:

| Parameter | Default sementara |
| --- | --- |
| Access JWT TTL | **15 menit** |
| Refresh token | **7 hari**, tersimpan sebagai hash dan **revocable** di server (`refresh_tokens`); pencabutan perangkat via `revoked_devices` |
| Idle lock klien (PWA) | **15 menit** |

MFA dibuat berbasis **flag per user/role** (`users.mfa_enabled`):

- Peran **RS: `mfa_enabled` wajib `true`** (ditegakkan seed dan check
  DB `users_rs_mfa_required_check`).
- Peran **DINKES dan PUSKESMAS: configurable** lewat seed/env
  (`MFA_REQUIRED_FOR_DINKES`, `MFA_REQUIRED_FOR_PUSKESMAS`), menunggu
  keputusan DPIA A6. Default Gate 0: `false`.

### Enkripsi IndexedDB

Payload lokal (termasuk `sync_queue`) dienkripsi **AES-256-GCM via
Web Crypto API** dengan **kunci sesi yang diturunkan (PBKDF2/HKDF)
dari kredensial aktif/PIN sesi lokal** pengguna yang sedang masuk di
perangkat. Dengan demikian data tetap dapat dibuka/ditulis saat
offline (tidak bergantung jaringan untuk memperoleh kunci), tetapi
tidak tersimpan sebagai plaintext di IndexedDB. Kunci turunan tidak
disimpan permanen; ia diturunkan ulang setiap sesi dibuka dan hilang
saat idle lock/logout. Pencabutan perangkat (DEVICE_REVOKED) menolak
sesi server baru; kunci lokal perangkat lama tidak dapat dipakai
untuk sinkronisasi lagi. Rincian algoritma (iterasi PBKDF2/salt per
perangkat) dikunci saat implementasi crypto klien Iterasi 1, tanpa
mengubah keputusan arsitektur ini.

## Alternatif yang Ditolak

| Alternatif | Alasan penolakan |
| --- | --- |
| **Full Centralized EMR** (semua rekam klinis terpusat server sejak awal) | Melanggar prinsip data minimal & gerbang DPIA; gagal total saat koneksi kepulauan putus berhari-hari; vendor/lisensi EMR penuh di luar lingkup Iterasi 1. |
| **Fully Federated Mesh** (tiap fasilitas server sendiri, sinkron peer-to-peer) | Biaya operasional & pemeliharaan per pulau tidak realistis; resolusi konflik dan audit terpusat (DINKES) jauh lebih sulit; perangkat lapangan tidak bisa diasumsikan selalu online satu sama lain. |
| **Online-Only Cloud Web** (tanpa offline-first; semua lewat internet) | Bertentangan langsung dengan konteks: konektivitas intermiten adalah kondisi normal, bukan pengecualian. Rujukan gawat darurat tidak boleh menunggu sinyal. |
| **Proprietary Adapter** (integrasi lewat adapter vendor proprietary) | Mengunci vendor, bertentangan dengan kontrak terbuka (OpenAPI + schema Zod bersama di `shared`), dan menambah permukaan lisensi tanpa manfaat untuk Iterasi 1. Integrasi eksternal kelak harus lewat ADR baru. |

## Konsekuensi

- (+) Tahan koneksi putus; sinkronisasi dapat diulang dengan aman
  (`Idempotency-Key` + `idempotency_keys` + UUID sisi klien).
- (+) Jejak waktu keputusan vs penerimaan tetap dapat diaudit (BR-05);
  audit append-only di level DB.
- (+) Data klinis tidak menyebar ke peran yang tidak berhak
  (guardrail TRANSPORT) dan tidak ada akun pasien yang menjadi
  permukaan serangan baru.
- (−) Kompleksitas konflik sinkronisasi dan manajemen kunci perangkat
  adalah nyata sejak hari pertama; kebijakan resolusinya harus
  diimplementasikan hati-hati di Iterasi 1.
- (−) Uji offline/browser nyata wajib (Playwright + pengujian manual),
  tidak cukup unit test.
- (−) Parameter pra-DPIA (MFA per peran, TTL) dapat berubah setelah
  DPIA; karena itu semuanya berbasis konfigurasi/flag, bukan
  hard-code alur.

## Hal yang Belum Diputuskan (TODO)

- [ ] Kebijakan resolusi konflik `sync_conflicts` per `ConflictType`
      (pencatatan sudah dikunci; aturan menang/kalah per jenis konflik
      diputuskan saat service sync Iterasi 1).
- [ ] Rincian derivasi kunci IndexedDB (parameter PBKDF2/HKDF, salt,
      rotasi) saat implementasi crypto klien; keputusan arsitekturnya
      sudah di ADR ini.
- [ ] Batas batch push sementara dikunci 50 item di schema Gate 0;
      evaluasi ulang setelah uji beban lokal.
- [ ] Keputusan DPIA A6 (MFA untuk PUSKESMAS/DINKES) dan persetujuan
      DPIA umum — prasyarat sebelum F10 dan sebelum ADR ini
      `Accepted`.
- [ ] Kriteria pindah status ADR ini dari `Proposed` ke `Accepted`:
      review keamanan (auth/MFA/revocation), DPIA A6, dan uji offline
      nyata lolos.
