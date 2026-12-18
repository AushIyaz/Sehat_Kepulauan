# AGENTS.md — Aturan Wajib Proyek SehatKepulauan

Sistem Jejaring Rujukan, Konsultasi Jarak Jauh, dan Tindak Lanjut Pasien
Wilayah Kepulauan. Ringkasan ini wajib dibaca sebelum sesi OpenCode
berikutnya. Bila ada konflik, file ini didahulukan bersama
`docs/adr/ADR-001-*.md` (bila sudah `Accepted`).

## 1. Arsitektur: hibrida offline-first PWA

- Client adalah PWA offline-first: data lokal di **IndexedDB (Dexie.js)**,
  terenkripsi **AES-256-GCM via Web Crypto API**, dengan antrean
  store-and-forward (`sync_queue`) yang **tetap valid ≥ 72 jam** di perangkat.
- `sync_queue` hidup **hanya di IndexedDB klien**. Dilarang membuat tabel
  `sync_queue` di PostgreSQL.
- Server (Node.js 22 + Express + Knex/PostgreSQL) menerima payload yang
  disinkronkan, menyimpan cap waktu server secara terpisah (lihat §4), dan
  mencatat konflik sinkronisasi di `sync_conflicts`.

## 2. Batasan layar & peran

- Maksimal **3 layar utama per peran**: `PUSKESMAS`, `RS`, `TRANSPORT`,
  `DINKES`. Penambahan layar utama baru wajib melalui ADR.
- **Pasien tanpa akun/login.** Akses pasien (bila ada) bersifat publik/
  berbasis tautan-akses, bukan akun. Jangan buat tabel/flow login pasien.
- Stack UI: React + TypeScript + Vite + Tailwind CSS v4 + Lucide icons.
  Semua ikon dari `lucide-react`, bukan emoji/gambar ikon ad-hoc.

## 3. Kontrak API

- Payload API **≤ 50 KB**. Kompresi response **Brotli/Gzip** wajib aktif.
- Paginasi daftar memakai **paginasi kursor** (bukan offset/limit halaman).
- Semua mutasi `POST`/`PATCH` **wajib header `Idempotency-Key`**;
  server harus aman terhadap pengiriman ulang dari antrean offline.
- Validasi input memakai Zod (schema bersama di workspace `shared`).

## 4. Cap waktu ganda (BR-05)

- Pisahkan selalu `decision_at_device` (cap waktu keputusan di perangkat,
  diisi klien) dari `received_at_server` (cap waktu penerimaan, diisi
  server saat payload diterima). Jangan menimpa salah satunya dengan yang
  lain; keterlambatan sinkronisasi harus tetap terlihat di audit.

## 5. Pengecualian gawat darurat F4 & penolakan (BR-03, BR-04)

- Mode F4 **"Kirim Dulu, Data Menyusul"**: untuk kasus gawat darurat,
  **tombol tolak di RS dimatikan** — rujukan darurat tidak boleh ditolak
  lewat alur normal.
- Penolakan **non-darurat wajib** mengisi kode alasan **dan** alternatif
  (mis. fasilitas/jalur lain). Penolakan tanpa keduanya harus ditolak
  validasi, di klien maupun server.

## 6. Audit append-only

- Tabel `audit_logs` bersifat **append-only**: larang `UPDATE`/`DELETE`
  pada level database (trigger PostgreSQL penolak, lihat migrasi awal).
  Koreksi dilakukan dengan entri baru, bukan mengubah entri lama.

## 7. Data sintetis & gerbang DPIA (BR-08)

- Selama development & testing **wajib data sintetis**. Dilarang commit
  data pasien nyata, NIK nyata, atau rahasia sungguhan (termasuk di
  `.env.example`, seed, fixture, screenshot contoh).
- Commit migrasi **F10 diblokir bila `dpia_approved = false`**. Jangan
  ubah default `false` tanpa bukti persetujuan DPIA.

## 8. Bahasa antarmuka

- Bahasa antarmuka **100% Bahasa Indonesia** (label, pesan error, status,
  dokumen pengguna). Istilah teknis/asing hanya bila tak ada padanan dan
  sudah lazim. Teks UI hard-coded dalam Bahasa Indonesia, bukan i18n
  multi-bahasa, kecuali diputuskan lewat ADR.

## 9. Konvensi kerja singkat

- Monorepo npm workspaces: `shared`, `client`, `server`. Node.js v22.
- Jangan implementasikan logika bisnis penuh di luar lingkup iterasi yang
  active; folder Iterasi 2/3 berupa stub minimal sebelum waktunya.
- Perubahan kontrak API/schema bersama harus lewat workspace `shared`
  dan direfleksikan di `docs/openapi.yaml`.
