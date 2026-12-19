import { useSyncExternalStore } from "react";
import { db } from "./db";
import { getQueueCounts } from "./sync-engine";

/** Store kecil status jaringan + antrean untuk `SyncStatusBar`. */
export interface NetworkSyncSnapshot {
  online: boolean;
  phase: "idle" | "syncing";
  pending: number;
  syncing: number;
  failed: number;
  conflicts: number;
  oldestQueuedAt: number | null;
  lastSyncedAt: number | null;
}

let snapshot: NetworkSyncSnapshot = {
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  phase: "idle",
  pending: 0,
  syncing: 0,
  failed: 0,
  conflicts: 0,
  oldestQueuedAt: null,
  lastSyncedAt: null,
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function updateNetworkSync(
  patch: Partial<NetworkSyncSnapshot>,
): void {
  snapshot = { ...snapshot, ...patch };
  emit();
}

export function subscribeNetworkSync(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function getNetworkSyncSnapshot(): NetworkSyncSnapshot {
  return snapshot;
}

export function useNetworkSync(): NetworkSyncSnapshot {
  return useSyncExternalStore(
    subscribeNetworkSync,
    getNetworkSyncSnapshot,
    getNetworkSyncSnapshot,
  );
}

export async function refreshQueueCounts(): Promise<void> {
  const counts = await getQueueCounts();
  updateNetworkSync({
    pending: counts.pending,
    syncing: counts.syncing,
    failed: counts.failed,
    conflicts: counts.conflicts,
    oldestQueuedAt: counts.oldestCreatedAt,
  });
}

/** Umur antrean tertua dalam format jam/hari (peringatan ≥ 72 jam). */
export function queueAgeLabel(
  oldestQueuedAt: number | null,
  now = Date.now(),
): string {
  if (!oldestQueuedAt) return "—";
  const hours = Math.max(0, Math.floor((now - oldestQueuedAt) / 3_600_000));
  if (hours >= 48) return `${Math.floor(hours / 24)} hari`;
  return `${hours} jam`;
}

export function isQueueAged(oldestQueuedAt: number | null, now = Date.now()): boolean {
  return oldestQueuedAt !== null && now - oldestQueuedAt >= 72 * 3_600_000;
}

let hooksInstalled = false;

/** Perbarui hitungan antrean otomatis saat item dibuat/diubah. */
export function installSyncQueueHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  db.syncQueue.hook("creating", () => {
    void refreshQueueCounts();
  });
  db.syncQueue.hook("updating", () => {
    void refreshQueueCounts();
  });
}

export function syncStatusLabel(state: NetworkSyncSnapshot): string {
  if (!state.online) {
    return `Tersimpan Lokal — Menunggu Jaringan (${state.pending} antrean)`;
  }
  if (state.phase === "syncing") return "Menyinkronkan...";
  if (state.conflicts > 0 || state.failed > 0) return "Perlu Perhatian / Konflik";
  if (state.pending + state.syncing > 0) {
    return `Tersimpan Lokal — Menunggu Jaringan (${state.pending + state.syncing} antrean)`;
  }
  return "Tersinkronisasi";
}
