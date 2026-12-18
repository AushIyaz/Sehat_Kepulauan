/**
 * Konstanta lintas-klien/server.
 * Batas payload 50 KB, antrean offline minimal 72 jam (AGENTS.md §1, §3).
 */

export const MAX_PAYLOAD_BYTES = 50 * 1024;
export const OFFLINE_QUEUE_MIN_RETENTION_HOURS = 72;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

/** Batas batch push sinkronisasi per permintaan (sementara, Gate 0). */
export const MAX_SYNC_PUSH_ITEMS = 50;

/**
 * Parameter sesi default sementara pra-DPIA (keputusan di ADR-001).
 * Access JWT 15 menit; refresh token 7 hari (revocable di server);
 * kunci layar (idle lock) klien 15 menit.
 */
export const ACCESS_TOKEN_TTL_MINUTES = 15;
export const REFRESH_TOKEN_TTL_DAYS = 7;
export const CLIENT_IDLE_LOCK_MINUTES = 15;

/** 12 elemen data minimum (draf pra-M7) — definisi di berkas khusus. */
export * from "./constants/minimum-dataset.js";
