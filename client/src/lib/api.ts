import type {
  AdminDeviceSummary,
  AuditLogSummary,
  AuthUser,
  LoginRequest,
  LogoutRequest,
  MfaEnrollResponse,
  MfaVerifyResponse,
  Pagination,
  RefreshRequest,
  SessionStatusResponse,
  TokenResponse,
  TransportAssignmentSummary,
  WipeAckResponse,
} from "@sehatkepulauan/shared";

/**
 * API client + sesi auth F8 (Prompt 1B).
 *
 * Penyimpanan (trade-off pra-DPIA, didokumentasikan sadar):
 * - Access token & token terbatas (challenge/enrollment): HANYA di
 *   memory modul — hilang saat reload, tidak masuk storage.
 * - Refresh token: PERSISTED di localStorage karena PWA offline harus
 *   bisa melanjutkan sesi setelah reload tanpa login ulang. Risiko:
 *   dapat dibaca JavaScript (XSS) — dimitigasi konten tanpa HTML mentah
 *   & CSP di hosting; alternatif ideal (cookie httpOnly / IndexedDB
 *   terenkripsi PIN) adalah keputusan hardening lanjutan pra-DPIA.
 * - device_id: UUID stabil per perangkat di localStorage.
 * Refresh bersifat single-flight: semua 401 bersamaan menunggu satu
 * POST /auth/refresh yang sama sehingga tidak memicu deteksi reuse.
 */

/**
 * UUID v4 acak. `crypto.randomUUID` dipakai bila tersedia; fallback
 * `getRandomValues` menjaga kompatibilitas jsdom/peramban lama.
 */
export function secureRandomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

export function newIdempotencyKey(): string {
  return secureRandomId();
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly wipeRequired: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
    this.wipeRequired = isWipeRequiredSignal(code, details);
  }
}

export function isWipeRequiredSignal(code: string, details: unknown): boolean {
  if (details === null || typeof details !== "object") return false;
  const record = details as Record<string, unknown>;
  if (record.wipe_required === true) return true;
  return (
    code === "DEVICE_REVOKED" &&
    (record.device_status === "WIPE_PENDING" ||
      record.device_status === "WIPED")
  );
}

export interface LimitedToken {
  purpose: "MFA_CHALLENGE" | "MFA_ENROLLMENT";
  token: string;
}

export interface AuthSnapshot {
  user: AuthUser | null;
  hasAccessToken: boolean;
  limited: LimitedToken | null;
}

export interface AuthClient {
  getDeviceId(): string;
  getUser(): AuthUser | null;
  getAccessToken(): string | null;
  getLimited(): LimitedToken | null;
  getSnapshot(): AuthSnapshot;
  hasSessionHint(): boolean;
  onAuthChange(listener: (snapshot: AuthSnapshot) => void): () => void;
  onWipeRequired(handler: () => void): () => void;
  setTokens(data: TokenResponse): void;
  clearAccessToken(): void;
  clearAllSession(includeDevice?: boolean): void;
  login(input: LoginRequest): Promise<TokenResponse>;
  enrollMfa(): Promise<MfaEnrollResponse>;
  verifyMfa(otpCode: string): Promise<MfaVerifyResponse>;
  refresh(): Promise<TokenResponse>;
  logout(): Promise<void>;
  getSession(): Promise<SessionStatusResponse>;
  acknowledgeWipe(
    deviceId: string,
    accessTokenOverride?: string | null,
  ): Promise<WipeAckResponse>;
  request<T>(path: string, options?: RequestOptions): Promise<T>;
  /** GET daftar: mempertahankan blok `pagination` kursor dari server. */
  requestPage<T>(
    path: string,
    options?: RequestOptions,
  ): Promise<{ data: T[]; pagination: Pagination }>;
  /** GET dengan ETag/If-None-Match (master cache); 304 tanpa body. */
  requestConditional<T>(
    path: string,
    etag?: string,
  ): Promise<{ notModified: boolean; body: T | null; etag: string | null }>;
  /** Unduh berkas (CSV) dengan Authorization + retry refresh. */
  requestBlob(
    path: string,
  ): Promise<{ blob: Blob; contentDisposition: string | null }>;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Lewati retry-refresh (dipakai jalur auth itu sendiri). */
  skipRefreshRetry?: boolean;
  /**
   * Key eksplisit untuk retry logis (mis. submit form yang gagal jaringan):
   * pakai key yang sama agar server tidak memproses ganda. Bila kosong,
   * key UUID baru dibuat per panggilan.
   */
  idempotencyKey?: string;
}

const DEVICE_ID_KEY = "sehatkepulauan.deviceId";
const REFRESH_TOKEN_KEY = "sehatkepulauan.refreshToken";

/**
 * Kunci storage auth yang wajib dibersihkan saat logout/wipe lokal.
 * Tidak ada token terbatas/secret TOTP yang pernah disimpan di sini.
 */
export const AUTH_STORAGE_KEYS = [
  DEVICE_ID_KEY,
  REFRESH_TOKEN_KEY,
  "sehatkepulauan.userProfile",
  "sehatkepulauan.locked",
] as const;

function defaultStorage(): KeyValueStorage {
  try {
    return globalThis.localStorage;
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (k) => memory.get(k) ?? null,
      setItem: (k, v) => void memory.set(k, v),
      removeItem: (k) => void memory.delete(k),
    };
  }
}

export function createAuthClient(options: {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  storage?: KeyValueStorage;
} = {}): AuthClient {
  const baseUrl = options.baseUrl ?? "/api/v1";
  const fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
  const storage = options.storage ?? defaultStorage();

  let accessToken: string | null = null;
  let limited: LimitedToken | null = null;
  let user: AuthUser | null = null;
  let refreshPromise: Promise<TokenResponse> | null = null;
  const changeListeners = new Set<(s: AuthSnapshot) => void>();
  const wipeHandlers = new Set<() => void>();

  const snapshot = (): AuthSnapshot => ({
    user,
    hasAccessToken: accessToken !== null,
    limited,
  });
  const emit = () => {
    const snap = snapshot();
    for (const listener of changeListeners) listener(snap);
  };
  const notifyWipe = () => {
    for (const handler of wipeHandlers) handler();
  };

  function getDeviceId(): string {
    let existing = storage.getItem(DEVICE_ID_KEY);
    if (!existing) {
      existing = secureRandomId();
      storage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  }

  function setTokens(data: TokenResponse): void {
    user = data.user;
    if (data.access_token) {
      accessToken = data.access_token;
      limited = null;
    }
    if (data.refresh_token) {
      storage.setItem(REFRESH_TOKEN_KEY, data.refresh_token);
    }
    if (data.token_purpose === "MFA_CHALLENGE" && data.challenge_token) {
      limited = { purpose: "MFA_CHALLENGE", token: data.challenge_token };
      accessToken = null;
    } else if (data.token_purpose === "MFA_ENROLLMENT" && data.enrollment_token) {
      limited = { purpose: "MFA_ENROLLMENT", token: data.enrollment_token };
      accessToken = null;
    }
    emit();
  }

  function clearAccessToken(): void {
    accessToken = null;
    limited = null;
    emit();
  }

  function clearAllSession(includeDevice = false): void {
    accessToken = null;
    limited = null;
    user = null;
    storage.removeItem(REFRESH_TOKEN_KEY);
    if (includeDevice) storage.removeItem(DEVICE_ID_KEY);
    emit();
  }

  interface ApiEnvelope<T> {
    data: T;
    pagination?: Pagination;
  }

  async function rawFetchEnvelope<T>(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      token?: string | null | undefined;
      idempotencyKey?: string | undefined;
    },
  ): Promise<ApiEnvelope<T>> {
    const headers: Record<string, string> = {};
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;

    const requestInit: RequestInit = {
      method: init.method ?? "GET",
      headers,
    };
    if (init.body !== undefined) requestInit.body = JSON.stringify(init.body);

    const response = await fetchFn(`${baseUrl}${path}`, requestInit);
    const payload = (await response.json().catch(() => null)) as
      | {
          data?: T;
          pagination?: Pagination;
          error?: { code?: string; message?: string; details?: unknown };
        }
      | null;

    if (!response.ok) {
      const code = payload?.error?.code ?? `HTTP_${response.status}`;
      const message =
        payload?.error?.message ?? `Permintaan gagal: HTTP ${response.status}`;
      const error = new ApiClientError(
        response.status,
        code,
        message,
        payload?.error?.details,
      );
      if (error.wipeRequired) notifyWipe();
      throw error;
    }
    const data = (payload?.data ?? null) as T;
    if (
      data !== null &&
      typeof data === "object" &&
      (data as { wipe_required?: unknown }).wipe_required === true
    ) {
      notifyWipe();
    }
    return {
      data,
      ...(payload?.pagination ? { pagination: payload.pagination } : {}),
    };
  }

  async function rawFetch<T>(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      token?: string | null | undefined;
      idempotencyKey?: string | undefined;
    },
  ): Promise<T> {
    return (await rawFetchEnvelope<T>(path, init)).data;
  }

  function refresh(): Promise<TokenResponse> {
    if (refreshPromise) return refreshPromise;
    const promise = (async (): Promise<TokenResponse> => {
      const refreshToken = storage.getItem(REFRESH_TOKEN_KEY);
      if (!refreshToken) {
        throw new ApiClientError(401, "UNAUTHORIZED", "Sesi telah berakhir.");
      }
      try {
        const body: RefreshRequest = {
          refresh_token: refreshToken,
          device_id: getDeviceId(),
        };
        const data = await rawFetch<TokenResponse>("/auth/refresh", {
          method: "POST",
          body,
          idempotencyKey: newIdempotencyKey(),
        });
        setTokens(data);
        return data;
      } catch (error) {
        if (error instanceof ApiClientError) {
          if (error.wipeRequired) notifyWipe();
          if (error.status === 401 || error.status === 403) {
            clearAllSession(false);
          }
        }
        throw error;
      }
    })();
    refreshPromise = promise.finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const method = opts.method ?? "GET";
    // Satu key per panggilan logis; retry internal (dan retry form yang
    // mengirim key eksplisit) memakai key yang sama.
    const idempotencyKey =
      method === "GET"
        ? undefined
        : (opts.idempotencyKey ?? newIdempotencyKey());
    const isAuthPath =
      path.startsWith("/auth/login") ||
      path.startsWith("/auth/refresh") ||
      path.startsWith("/auth/mfa/");
    try {
      return await rawFetch<T>(path, {
        method,
        body: opts.body,
        token: accessToken,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });
    } catch (error) {
      if (
        opts.skipRefreshRetry ||
        isAuthPath ||
        !(error instanceof ApiClientError) ||
        error.status !== 401 ||
        !storage.getItem(REFRESH_TOKEN_KEY)
      ) {
        throw error;
      }
      await refresh();
      return rawFetch<T>(path, {
        method,
        body: opts.body,
        token: accessToken,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });
    }
  }

  async function requestPage<T>(
    path: string,
    opts: RequestOptions = {},
  ): Promise<{ data: T[]; pagination: Pagination }> {
    const read = async () => {
      const envelope = await rawFetchEnvelope<T[]>(path, {
        method: "GET",
        token: accessToken,
      });
      return {
        data: envelope.data ?? [],
        pagination:
          envelope.pagination ?? {
            nextCursor: null,
            hasMore: false,
            limit: envelope.data?.length ?? 0,
          },
      };
    };
    try {
      return await read();
    } catch (error) {
      if (
        opts.skipRefreshRetry ||
        !(error instanceof ApiClientError) ||
        error.status !== 401 ||
        !storage.getItem(REFRESH_TOKEN_KEY)
      ) {
        throw error;
      }
      await refresh();
      return read();
    }
  }

  async function requestConditional<T>(
    path: string,
    etag?: string,
  ): Promise<{ notModified: boolean; body: T | null; etag: string | null }> {
    const run = async () => {
      const headers: Record<string, string> = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      if (etag) headers["If-None-Match"] = etag;
      const response = await fetchFn(`${baseUrl}${path}`, {
        method: "GET",
        headers,
      });
      const responseEtag = response.headers?.get?.("ETag") ?? null;
      if (response.status === 304) {
        return { notModified: true, body: null, etag: responseEtag ?? etag ?? null };
      }
      const payload = (await response.json().catch(() => null)) as
        | T
        | { error?: { code?: string; message?: string; details?: unknown } }
        | null;
      if (!response.ok) {
        const errorPayload = payload as
          | { error?: { code?: string; message?: string; details?: unknown } }
          | null;
        const code = errorPayload?.error?.code ?? `HTTP_${response.status}`;
        const message =
          errorPayload?.error?.message ?? `Permintaan gagal: HTTP ${response.status}`;
        const error = new ApiClientError(
          response.status,
          code,
          message,
          errorPayload?.error?.details,
        );
        if (error.wipeRequired) notifyWipe();
        throw error;
      }
      return { notModified: false, body: payload as T | null, etag: responseEtag };
    };
    try {
      return await run();
    } catch (error) {
      if (
        !(error instanceof ApiClientError) ||
        error.status !== 401 ||
        !storage.getItem(REFRESH_TOKEN_KEY)
      ) {
        throw error;
      }
      await refresh();
      return run();
    }
  }

  async function requestBlob(
    path: string,
  ): Promise<{ blob: Blob; contentDisposition: string | null }> {
    const run = async () => {
      const headers: Record<string, string> = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
      const response = await fetchFn(`${baseUrl}${path}`, {
        method: "GET",
        headers,
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: { code?: string; message?: string; details?: unknown } }
          | null;
        const code = payload?.error?.code ?? `HTTP_${response.status}`;
        const message =
          payload?.error?.message ?? `Permintaan gagal: HTTP ${response.status}`;
        const error = new ApiClientError(
          response.status,
          code,
          message,
          payload?.error?.details,
        );
        if (error.wipeRequired) notifyWipe();
        throw error;
      }
      return {
        blob: await response.blob(),
        contentDisposition: response.headers?.get?.("Content-Disposition") ?? null,
      };
    };
    try {
      return await run();
    } catch (error) {
      if (
        !(error instanceof ApiClientError) ||
        error.status !== 401 ||
        !storage.getItem(REFRESH_TOKEN_KEY)
      ) {
        throw error;
      }
      await refresh();
      return run();
    }
  }

  const client: AuthClient = {
    getDeviceId,
    getUser: () => user,
    getAccessToken: () => accessToken,
    getLimited: () => limited,
    getSnapshot: snapshot,
    hasSessionHint: () =>
      accessToken !== null || storage.getItem(REFRESH_TOKEN_KEY) !== null,
    onAuthChange(listener) {
      changeListeners.add(listener);
      return () => void changeListeners.delete(listener);
    },
    onWipeRequired(handler) {
      wipeHandlers.add(handler);
      return () => void wipeHandlers.delete(handler);
    },
    setTokens,
    clearAccessToken,
    clearAllSession,

    async login(input) {
      const data = await rawFetch<TokenResponse>("/auth/login", {
        method: "POST",
        body: { ...input, device_id: input.device_id ?? getDeviceId() },
        idempotencyKey: newIdempotencyKey(),
      });
      setTokens(data);
      return data;
    },

    async enrollMfa() {
      // Secret TOTP hanya diteruskan ke pemanggil (layar enrollment),
      // tidak pernah disimpan client ini di storage/state.
      return rawFetch<MfaEnrollResponse>("/auth/mfa/enroll", {
        method: "POST",
        body: {},
        token: limited?.token ?? accessToken,
        idempotencyKey: newIdempotencyKey(),
      });
    },

    async verifyMfa(otpCode) {
      const data = await rawFetch<MfaVerifyResponse>("/auth/mfa/verify", {
        method: "POST",
        body: { otp_code: otpCode },
        token: limited?.token ?? accessToken,
        idempotencyKey: newIdempotencyKey(),
      });
      setTokens(data);
      return data;
    },

    refresh,

    async logout() {
      try {
        // Saat idle-lock access token sudah dibuang; refresh dulu supaya
        // refresh token benar-benar dicabut server sebelum sesi lokal hilang.
        if (!accessToken && storage.getItem(REFRESH_TOKEN_KEY)) {
          try {
            await refresh();
          } catch {
            // Gagal refresh (offline/dicabut): tetap bersihkan sesi lokal.
          }
        }
        if (accessToken) {
          const refreshToken = storage.getItem(REFRESH_TOKEN_KEY);
          const body: LogoutRequest = refreshToken
            ? { refresh_token: refreshToken }
            : {};
          await request<unknown>("/auth/logout", { method: "POST", body });
        }
      } finally {
        clearAllSession(false);
      }
    },

    async getSession() {
      // Tanpa retry-refresh: token kedaluwarsa ≤7 hari harus tetap bisa
      // membaca sinyal wipe sampai ke server (hardening 1A/1B).
      return rawFetch<SessionStatusResponse>("/auth/session", {
        method: "GET",
        token: accessToken,
      });
    },

    async acknowledgeWipe(deviceId, accessTokenOverride) {
      // accessTokenOverride dipakai wipe lokal: token access mungkin sudah
      // dibersihkan dari state sebelum ack selesai. Server tetap memverifikasi
      // signature/kepemilikan perangkat.
      return rawFetch<WipeAckResponse>(`/devices/${deviceId}/wipe-ack`, {
        method: "POST",
        body: {},
        token:
          accessTokenOverride !== undefined ? accessTokenOverride : accessToken,
        idempotencyKey: newIdempotencyKey(),
      });
    },

    request,
    requestPage,
    requestConditional,
    requestBlob,
  };
  return client;
}

/** Singleton aplikasi (access/limited token hanya di memory modul ini). */
export const authClient: AuthClient = createAuthClient();

/** Helper lama scaffolding, dipertahankan untuk kompatibilitas pemanggil. */
export async function postJson<T>(
  path: string,
  body: unknown,
  idempotencyKey = newIdempotencyKey(),
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Permintaan gagal: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

// Tipe respons yang dipakai layar (diekspor ulang agar import UI ringkas).
export type {
  AdminDeviceSummary,
  AuditLogSummary,
  TransportAssignmentSummary,
};
