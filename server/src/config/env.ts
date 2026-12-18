import "./loadEnvFile.js";
import { z } from "zod";

/** Flag boolean dari env ("true"/"false") untuk kebijakan MFA per peran. */
const envFlag = (defaultValue: "true" | "false" = "false") =>
  z
    .enum(["true", "false"])
    .default(defaultValue)
    .transform((v) => v === "true");

/**
 * Parsing konfigurasi server. Default hanya untuk development lokal.
 * Nilai default sesi/MFA mengikuti parameter sementara pra-DPIA di
 * ADR-001 (Gate 0); ubah lewat env, jangan hard-code di service.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("127.0.0.1"),
  DATABASE_URL: z.string().optional(),
  PGHOST: z.string().default("localhost"),
  PGPORT: z.coerce.number().int().positive().default(5432),
  PGUSER: z.string().default("sehat_user"),
  PGPASSWORD: z.string().default("CHANGE_ME"),
  PGDATABASE: z.string().default("sehatkepulauan_dev"),
  /** BR-08: jangan set true tanpa DPIA disetujui. */
  DPIA_APPROVED: envFlag("false"),
  /** Umur access JWT (menit) — default ADR-001: 15. */
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  /** Umur refresh token revocable (hari) — default ADR-001: 7. */
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  /** Idle lock klien PWA (menit) — default ADR-001: 15. */
  CLIENT_IDLE_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  /**
   * Rahasia penandatanganan JWT (F8). Bila terisi wajib >= 32 karakter;
   * operasi auth gagal tertutup (fail-closed) bila belum diisi/terlalu
   * pendek — opsional di schema hanya agar test non-auth tetap jalan.
   */
  JWT_SECRET: z.string().min(32).optional(),
  /**
   * Kunci enkripsi secret TOTP at-rest (AES-256-GCM, F8). Format yang
   * diterima: hex 64 karakter, base64 32 byte, atau passphrase yang
   * diturunkan SHA-256. Wajib diisi di production (fail-closed saat
   * enroll/verify MFA bila kosong); tidak pernah di-hardcode.
   */
  MFA_ENCRYPTION_KEY: z.string().min(16).optional(),
  /**
   * MFA per peran (DPIA A6 belum diputus): RS selalu wajib (flag per
   * user `mfa_enabled` + check DB), PUSKESMAS/DINKES configurable di sini.
   */
  MFA_REQUIRED_FOR_PUSKESMAS: envFlag("false"),
  MFA_REQUIRED_FOR_DINKES: envFlag("false"),
  /**
   * PII (Slice 2): kunci AES-256-GCM untuk NIK/kontak at-rest dan pepper
   * HMAC-SHA256 untuk hash NIK (dedup). Terpisah dari kunci MFA/JWT.
   * Opsional di schema agar test non-PII tetap jalan; operasi PII
   * fail-closed dengan pesan jelas bila kosong, dan production menolak
   * start tanpa keduanya.
   */
  PII_ENCRYPTION_KEY: z.string().min(16).optional(),
  NIK_HASH_PEPPER: z.string().min(16).optional(),
}).superRefine((value, ctx) => {
  if (value.NODE_ENV !== "production") return;
  for (const key of ["PII_ENCRYPTION_KEY", "NIK_HASH_PEPPER"] as const) {
    if (!value[key]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${key} wajib diisi di production (fail-closed, ambil dari secret manager).`,
      });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}

export const env = envSchema.parse(process.env);
