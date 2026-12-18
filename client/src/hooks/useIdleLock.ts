import { useEffect, useRef } from "react";
import { CLIENT_IDLE_LOCK_MINUTES } from "@sehatkepulauan/shared";

export interface UseIdleLockOptions {
  /** Aktif hanya saat pengguna benar-benar berada di dalam aplikasi. */
  enabled: boolean;
  onLock: () => void;
  /** Default dari konstanta shared (ADR-001): 15 menit. */
  timeoutMs?: number;
}

const DEFAULT_IDLE_MS = CLIENT_IDLE_LOCK_MINUTES * 60 * 1000;

const ACTIVITY_EVENTS = [
  "mousemove",
  "mousedown",
  "keydown",
  "touchstart",
  "scroll",
] as const;

/**
 * Idle lock 15 menit (ADR-001). Setiap aktivitas pengguna mereset timer;
 * saat habis, `onLock` dipanggil (UI mengunci sesi dan membuang access
 * token dari memory). Data draf di Dexie TIDAK dihapus di sini.
 */
export function useIdleLock({
  enabled,
  onLock,
  timeoutMs = DEFAULT_IDLE_MS,
}: UseIdleLockOptions): void {
  const onLockRef = useRef(onLock);
  useEffect(() => {
    onLockRef.current = onLock;
  }, [onLock]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;

    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => onLockRef.current(), timeoutMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") reset();
    };

    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, reset, { passive: true });
    }
    document.addEventListener("visibilitychange", onVisibility);
    reset();

    return () => {
      clearTimeout(timer);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, reset);
      }
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, timeoutMs]);
}
