# SehatKepulauan

Sistem Jejaring Rujukan, Konsultasi Jarak Jauh, dan Tindak Lanjut Pasien
Wilayah Kepulauan — scaffolding awal monorepo (npm workspaces, Node.js 22).

Fokus kesiapan **Iterasi 1**; folder fitur Iterasi 2 dan 3 disiapkan
sebagai stub minimal. Aturan wajib proyek ada di [`AGENTS.md`](./AGENTS.md).

## Struktur

| Workspace | Isi |
| --- | --- |
| `shared/` | Skema Zod, enum peran/status, 12 elemen data minimum (draf) |
| `client/` | React + Vite + Tailwind CSS v4 PWA (Dexie/IndexedDB, Web Crypto) |
| `server/` | Express + Knex (PostgreSQL), pola per-modul routes→controller→service→repo |
| `docs/` | `openapi.yaml` kontrak Gate 0 (Iterasi 1), ADR-001 |
| `tests/` | `e2e/` (Playwright), `load/` (k6) — kerangka awal |

## Setup

Prasyarat: Node.js v22, npm ≥ 10, PostgreSQL lokal (untuk migrasi/seed).

```bash
cp .env.example .env        # PowerShell: Copy-Item .env.example .env — sesuaikan DATABASE_URL lokal; jangan commit .env
npm install
npm run build --workspace=@sehatkepulauan/shared   # server/client memakai hasil build shared
npm run typecheck
npm test
```

Migrasi & seed (data sintetis saja, butuh PostgreSQL berjalan):

```bash
npm run migrate --workspace=@sehatkepulauan/server
npm run seed --workspace=@sehatkepulauan/server
```

Jalur pengembangan:

```bash
npm run dev:server   # http://localhost:3000/api/v1/health
npm run dev:client   # http://localhost:5173
```

Catatan: data di seed/fixture adalah **sintetis**. Migrasi F10 terblokir
selama `dpia_approved = false` (BR-08). Antarmuka 100% Bahasa Indonesia.
