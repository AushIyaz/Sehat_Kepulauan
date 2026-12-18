import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Auto-load `server/.env` tanpa dependency eksternal (Prompt 1A/F8).
 *
 * - Path dihitung dari lokasi berkas ini, sehingga benar di semua mode:
 *   tsx (`server/src/config/`) maupun hasil build (`server/dist/config/`)
 *   sama-sama dua level di bawah root `server/`, dan tidak bergantung
 *   pada direktori kerja (root monorepo vs folder `server/`).
 * - Variabel yang sudah ada di environment proses (CI/production/shell)
 *   TIDAK ditimpa — file hanya mengisi yang belum ter-set.
 * - Bila file tidak ada, fungsi no-op (aman untuk CI/production).
 * - Isi file tidak pernah dicetak/dilog.
 */
export function resolveServerEnvPath(fromModuleUrl: string = import.meta.url): string {
  const moduleDir = dirname(fileURLToPath(fromModuleUrl));
  // src/config -> server/ ; dist/config -> server/
  return join(moduleDir, "..", "..", ".env");
}

/** Parse sederhana format KEY=value (baris kosong/# diabaikan, tanda kutip dibuang). */
export function loadEnvFileFrom(filePath: string): boolean {
  if (!existsSync(filePath)) return false;
  const content = readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ")
      ? line.slice("export ".length).trim()
      : line;
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) continue;
    const key = withoutExport.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = withoutExport.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
      if (rawLine.includes('"')) {
        value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
      }
    }
    process.env[key] = value;
  }
  return true;
}

/** Muat `server/.env` untuk aplikasi ini (dipanggil module-load). */
export function loadServerEnvFile(): boolean {
  return loadEnvFileFrom(resolveServerEnvPath(import.meta.url));
}

// Efek samping module-load: env.ts mengimpor berkas ini sebelum parse.
loadServerEnvFile();
