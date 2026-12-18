import { listSyncConflictsStub } from "./sync.repository.js";

export async function listSyncConflicts() {
  return listSyncConflictsStub();
}

export async function receivePush(_body: unknown) {
  // TODO Iterasi 1/2: terima batch store-and-forward, dedup via
  // Idempotency-Key/client_mutation_id, catat konflik ke sync_conflicts,
  // dan isi received_at_server per item (BR-05).
  return { stub: true as const };
}
