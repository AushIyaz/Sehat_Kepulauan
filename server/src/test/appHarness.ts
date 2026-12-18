import { randomBytes } from "node:crypto";
import type { Express } from "express";
import type { Knex } from "knex";
import { vi } from "vitest";
import {
  createIsolatedTestDb,
  migrateTestDb,
  type IsolatedTestDb,
} from "./isolatedDb.js";

/**
 * Menyiapkan app Express + DB uji schema unik. Env rahasia HANYA nilai acak
 * sementara di process test (tidak pernah ditulis ke file/git).
 */
export interface TestAppHarness {
  app: Express;
  db: Knex;
  isolated: IsolatedTestDb;
  signToken: typeof import("../modules/auth/token.js").signToken;
  cleanup(): Promise<void>;
}

export async function createTestApp(
  prefix = "test_slice2",
): Promise<TestAppHarness> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Harness test dilarang di production.");
  }
  const isolated = await createIsolatedTestDb(prefix);
  process.env.DATABASE_URL = isolated.databaseUrl;
  process.env.JWT_SECRET = randomBytes(48).toString("base64url");
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString("hex");
  process.env.NIK_HASH_PEPPER = randomBytes(24).toString("hex");
  process.env.DPIA_APPROVED = "false";
  process.env.MFA_REQUIRED_FOR_PUSKESMAS = "false";
  process.env.MFA_REQUIRED_FOR_DINKES = "false";

  vi.resetModules();
  const { createApp } = await import("../app.js");
  const app = createApp();
  const { db } = await import("../db/knex.js");
  await migrateTestDb(db);
  const { signToken } = await import("../modules/auth/token.js");

  return {
    app,
    db,
    isolated,
    signToken,
    async cleanup(): Promise<void> {
      await db.destroy().catch(() => undefined);
      await isolated.cleanup();
    },
  };
}
