/**
 * Repo sinkronisasi (stub). Server TIDAK menyimpan sync_queue —
 * antrean hanya di IndexedDB klien. Di sini hanya konflik (sync_conflicts).
 */
export async function listSyncConflictsStub(): Promise<never[]> {
  return [];
}
