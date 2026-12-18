# Server SehatKepulauan (dev)

Workspace `@sehatkepulauan/server`: Express + Knex/PostgreSQL.
Status: fondasi Gate 0 + auth F8 (Prompt 1A/1B: login, MFA TOTP, RBAC,
remote wipe, audit log) sudah diimplementasikan dan teruji. Endpoint
fitur klinis Iterasi 1 lain masih menyusul sesuai roadmap.

## Menjalankan migrasi & seed lokal

Syarat: PostgreSQL lokal berjalan dan kredensial pada `.env` valid.

```bash
cp server/.env.example server/.env   # sesuaikan DATABASE_URL lokal; jangan commit .env
npm run build --workspace=@sehatkepulauan/shared
npm run migrate --workspace=@sehatkepulauan/server
npm run seed --workspace=@sehatkepulauan/server
```

Bila database lokal sudah ter-migrasi versi scaffolding sebelum Gate 0,
rollback dulu (`npm run migrate:rollback --workspace=@sehatkepulauan/server`)
lalu migrate + seed ulang. Semua data dev bersifat sintetis.

## Akun demo seed (khusus development)

Seed membuat 4 akun demo sintetis — **bukan kredensial nyata**; nilai
di bawah ini placeholder inert penanda skema. Untuk login sungguhan
dari browser, buat/reset akun uji lewat provisioning (bagian bawah),
bukan lewat seed:

| Username | Peran | Fasilitas | MFA |
| --- | --- | --- | --- |
| `syn.pkm01` | PUSKESMAS | PKM-MLK-01 | nonaktif (configurable) |
| `syn.rs01` | RS | RSU-MLK-01 | **aktif (wajib)** |
| `syn.tr01` | TRANSPORT | — | nonaktif |
| `syn.dinkes01` | DINKES | DINKES-MLK-01 | nonaktif (configurable) |

- `password_hash` seed bernilai literal
  `synthetic-demo-only-bukan-hash-nyata` — sengaja bukan hash yang valid
  untuk login mana pun. Saat service auth dibangun, ganti dengan hash
  bcrypt/argon2 dari password demo yang dibuat lewat secret management
  lokal; jangan pernah commit password asli.
- `totp_secret_encrypted` akun RS bernilai
  `dev-dummy-enc:v1:c2ludGV0aWMtdG90cC1kZW1vLWJ1a3Vubnk=`
  (prefix `dev-dummy-enc:v1:` + base64 teks sintetis
  "synthetic-totp-demo-bukannyata"). Label dummy ini disengaja agar
  tidak ada yang mengira nilai tersebut rahasia sungguhan atau
  enkripsi produksi. Implementasi auth kelak wajib menggantinya
  dengan secret TOTP asli yang terenkripsi (mis. AES-256-GCM) memakai
  kunci dari secret manager.
- `DPIA_APPROVED=false` adalah default wajib (BR-08). Jangan mengubah
  tanpa bukti persetujuan DPIA.

## Provisioning akun uji tanpa password hardcoded (1B)

Buat/reset akun aktor yang bisa login sungguhan (hash scrypt). Password
diambil dari variabel env — **jangan tulis password asli di kode,
laporan, atau git**. Skrip menolak `--password=<nilai>` dan menolak
jalan di `NODE_ENV=production`.

```powershell
$env:F8_USER_PASSWORD = '<isi manual di sesi shell Anda>'
npm run dev:provision-user --workspace=@sehatkepulauan/server -- --username syn.rs01 --role RS --facility-code RSU-MLK-01 --password-env F8_USER_PASSWORD
npm run dev:provision-user --workspace=@sehatkepulauan/server -- --username syn.dinkes01 --role DINKES --facility-code DINKES-MLK-01 --password-env F8_USER_PASSWORD
```

Reset akun lama: tambahkan `--reset-password` (token lama gugur).
Akun RS hasil provisioning berstatus `PENDING_ENROLLMENT` — login
pertama dari browser akan diarahkan ke enrollment TOTP.
