import { env } from "../../config/env.js";
import { listMigrationBatchesStub } from "./migrationBatches.repository.js";

export async function listMigrationBatches() {
  return listMigrationBatchesStub();
}

/**
 * BR-08: commit batch F10 diblokir bila dpia_approved = false.
 * Service Iterasi 3 wajib memeriksa flag ini (env / kolom batch) sebelum commit.
 */
export function assertDpiaApproved(): void {
  if (!env.DPIA_APPROVED) {
    throw new Error("Migrasi F10 terblokir: dpia_approved masih false (BR-08).");
  }
}
