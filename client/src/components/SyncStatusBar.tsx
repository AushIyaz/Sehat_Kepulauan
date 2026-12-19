import { useCallback, useEffect } from "react";
import {
  CheckCircle2,
  CloudOff,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "../lib/authStore";
import { flushQueue, pullChanges } from "../lib/sync-engine";
import {
  installSyncQueueHooks,
  isQueueAged,
  queueAgeLabel,
  refreshQueueCounts,
  syncStatusLabel,
  updateNetworkSync,
  useNetworkSync,
} from "../lib/network.store";

/**
 * Status sinkronisasi selalu terlihat di atas layar:
 * Tersimpan Lokal / Menyinkronkan / Tersinkronisasi / Perlu Perhatian.
 * Tidak pernah memicu flush saat Idle Lock aktif.
 */
export function SyncStatusBar() {
  const { locked, handleWipeSignal } = useAuth();
  const state = useNetworkSync();

  const runSync = useCallback(async () => {
    if (locked || !navigator.onLine) return;
    updateNetworkSync({ phase: "syncing" });
    try {
      const result = await flushQueue({
        locked,
        onWipeRequired: handleWipeSignal,
      });
      if (!result.wipeRequired && result.skippedReason === undefined) {
        await pullChanges().catch(() => undefined);
      }
      await refreshQueueCounts();
      updateNetworkSync({ phase: "idle", lastSyncedAt: Date.now() });
    } catch {
      updateNetworkSync({ phase: "idle" });
      await refreshQueueCounts().catch(() => undefined);
    }
  }, [locked, handleWipeSignal]);

  useEffect(() => {
    installSyncQueueHooks();
    const onOnline = () => {
      updateNetworkSync({ online: true });
      void runSync();
    };
    const onOffline = () => updateNetworkSync({ online: false });
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void refreshQueueCounts().catch(() => undefined);
    // Polling ringan saat online; berhenti otomatis saat offline/locked.
    const interval = window.setInterval(() => {
      if (navigator.onLine) void runSync();
    }, 60_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(interval);
    };
  }, [runSync]);

  const label = syncStatusLabel(state);
  const tone =
    !state.online
      ? "border-slate-200 bg-slate-50 text-slate-700"
      : state.phase === "syncing"
        ? "border-sky-200 bg-sky-50 text-sky-800"
        : state.conflicts > 0 || state.failed > 0
          ? "border-rose-200 bg-rose-50 text-rose-800"
          : "border-teal-200 bg-teal-50 text-teal-800";
  const Icon =
    !state.online
      ? CloudOff
      : state.conflicts > 0 || state.failed > 0
        ? ShieldAlert
        : state.phase === "syncing"
          ? RefreshCw
          : CheckCircle2;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm ${tone}`}
    >
      <Icon aria-hidden size={16} />
      <span data-testid="sync-status-label" className="font-medium">
        {label}
      </span>
      <span className="mr-auto text-xs opacity-80">
        PENDING {state.pending} · FAILED {state.failed} · CONFLICT{" "}
        {state.conflicts} · tertua {queueAgeLabel(state.oldestQueuedAt)}
        {isQueueAged(state.oldestQueuedAt) ? " · PERINGATAN ≥72 jam" : ""}
      </span>
      <button
        type="button"
        onClick={() => void runSync()}
        disabled={!state.online || locked || state.phase === "syncing"}
        className="rounded-lg border border-current px-2 py-1 text-xs font-semibold disabled:opacity-50"
      >
        Sinkronkan Sekarang
      </button>
    </div>
  );
}
