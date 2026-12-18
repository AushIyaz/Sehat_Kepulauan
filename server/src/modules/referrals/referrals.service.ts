import type { CreateReferralInput } from "@sehatkepulauan/shared";
import { listReferralsStub } from "./referrals.repository.js";

/**
 * Service rujukan (stub). Aturan bisnis yang WAJIB diterapkan di Iterasi 1:
 * - F4 gawat darurat: tolak RS dimatikan (BR-03).
 * - Penolakan non-darurat wajib alasan + alternatif (BR-04).
 * - Mutasi idempotent via Idempotency-Key / client_mutation_id.
 */
export async function listReferrals() {
  return listReferralsStub();
}

export async function createReferral(_input: CreateReferralInput) {
  // TODO Iterasi 1: insert + set received_at_server = now(), tulis audit_logs.
  return { stub: true as const };
}
