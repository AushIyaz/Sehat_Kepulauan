import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  authUserSchema,
  type AuthUser,
  type MfaEnrollResponse,
  type TokenResponse,
} from "@sehatkepulauan/shared";
import { useIdleLock } from "../hooks/useIdleLock";
import {
  ApiClientError,
  authClient,
  type AuthClient,
  type AuthSnapshot,
} from "./api";
import { db, ensureDbOpen } from "./db";
import {
  clearLocalKeyFromMemory,
  ensureLocalKey,
  ensureUnlockVerifier,
  loadLocalKey,
  verifyLocalPassword,
} from "./crypto";
import { executeLocalWipe, type WipeResult } from "./wipe";

/**
 * Store sesi auth client (F8/Prompt 1B + F7 Slice 3).
 *
 * - Access token & token terbatas hanya hidup di memory `api.ts`.
 * - Refresh token + device_id dipersistenkan (lihat trade-off di api.ts).
 * - Profil ringkas non-sensitif dipersistenkan agar mode offline setelah
 *   reload tetap punya peran/faskes; TIDAK pernah password/token.
 * - DEK AES-GCM hanya dimuat ke memory saat sesi valid & tidak terkunci.
 * - Setiap sinyal `wipe_required`/`DEVICE_REVOKED` memicu wipe lokal.
 * - Idle 15 menit mengunci UI dan membuang access token + kunci lokal;
 *   membuka kunci mewajibkan password (offline: verifier PBKDF2 maks. 5x).
 */
export type AuthPhase =
  | "restoring"
  | "login"
  | "mfa-challenge"
  | "mfa-enrollment"
  | "recovery-codes"
  | "app";

export type WipeState = "none" | "wiping" | "done";

export interface AuthStoreValue {
  snapshot: AuthSnapshot;
  user: AuthUser | null;
  deviceId: string;
  phase: AuthPhase;
  locked: boolean;
  wipeState: WipeState;
  wipeResult: WipeResult | null;
  enrollment: MfaEnrollResponse | null;
  recoveryCodes: string[] | null;
  logoutConfirmOpen: boolean;
  pendingQueueCount: number;
  login(username: string, password: string): Promise<void>;
  enrollMfa(): Promise<void>;
  verifyMfa(code: string): Promise<void>;
  confirmRecoveryCodes(): void;
  cancelMfa(): void;
  unlock(password: string): Promise<void>;
  lockNow(): void;
  requestLogout(): Promise<void>;
  confirmLogout(): Promise<void>;
  cancelLogout(): void;
  checkSession(): Promise<void>;
  handleWipeSignal(): Promise<void>;
}

const AuthContext = createContext<AuthStoreValue | null>(null);

const LOCKED_KEY = "sehatkepulauan.locked";
const PROFILE_KEY = "sehatkepulauan.userProfile";

function readLocked(): boolean {
  try {
    return globalThis.localStorage?.getItem(LOCKED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeLocked(locked: boolean): void {
  try {
    if (locked) globalThis.localStorage?.setItem(LOCKED_KEY, "1");
    else globalThis.localStorage?.removeItem(LOCKED_KEY);
  } catch {
    // Storage diblokir: status kunci tetap di memory.
  }
}

function readProfile(): AuthUser | null {
  try {
    const raw = globalThis.localStorage?.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = authUserSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeProfile(user: AuthUser | null): void {
  try {
    if (user) globalThis.localStorage?.setItem(PROFILE_KEY, JSON.stringify(user));
    else globalThis.localStorage?.removeItem(PROFILE_KEY);
  } catch {
    // Profil offline opsional.
  }
}

export interface AuthProviderProps {
  children: ReactNode;
  /** Dapat diganti pada test; default singleton aplikasi. */
  client?: AuthClient;
  idleTimeoutMs?: number;
}

export function AuthProvider({
  children,
  client = authClient,
  idleTimeoutMs,
}: AuthProviderProps) {
  const [snapshot, setSnapshot] = useState<AuthSnapshot>(() =>
    client.getSnapshot(),
  );
  const [phase, setPhase] = useState<AuthPhase>("restoring");
  const [locked, setLocked] = useState<boolean>(() => readLocked());
  const [offlineUser, setOfflineUser] = useState<AuthUser | null>(() =>
    readProfile(),
  );
  const [wipeState, setWipeState] = useState<WipeState>("none");
  const [wipeResult, setWipeResult] = useState<WipeResult | null>(null);
  const [enrollment, setEnrollment] = useState<MfaEnrollResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);

  const wipeStarted = useRef(false);
  const lockedRef = useRef(false);
  lockedRef.current = locked;

  const applyTokens = useCallback((result: TokenResponse) => {
    setEnrollment(null);
    if (result.token_purpose === "MFA_CHALLENGE") {
      setPhase("mfa-challenge");
    } else if (result.token_purpose === "MFA_ENROLLMENT") {
      setPhase("mfa-enrollment");
    } else {
      setRecoveryCodes(null);
      setPhase("app");
    }
  }, []);

  const rememberUser = useCallback((user: AuthUser | null) => {
    if (!user) return;
    setOfflineUser(user);
    writeProfile(user);
  }, []);

  const startWipe = useCallback(async () => {
    if (wipeStarted.current) return;
    wipeStarted.current = true;
    setWipeState("wiping");
    clearLocalKeyFromMemory();
    const accessToken = client.getAccessToken();
    const result = await executeLocalWipe({
      deviceId: client.getDeviceId(),
      accessToken,
      acknowledge: (deviceId, token) => client.acknowledgeWipe(deviceId, token),
      clearSession: () => client.clearAllSession(true),
    });
    writeProfile(null);
    writeLocked(false);
    setOfflineUser(null);
    setLocked(false);
    setWipeResult(result);
    setWipeState("done");
  }, [client]);

  const checkSession = useCallback(async () => {
    if (lockedRef.current || wipeStarted.current) return;
    try {
      if (!client.getAccessToken() && client.hasSessionHint()) {
        await client.refresh();
      }
      if (!client.getAccessToken()) return;
      const session = await client.getSession();
      if (session.wipe_required) await startWipe();
    } catch (error) {
      // Sinyal wipe bisa datang lewat 403 DEVICE_REVOKED saat refresh/cek.
      if (error instanceof ApiClientError && error.wipeRequired) {
        await startWipe();
      }
      // Galat jaringan/401 biasa ditangani alur login/refresh normal.
    }
  }, [client, startWipe]);

  // Startup: pulihkan sesi (refresh setelah reload) atau mode offline bila
  // refresh token + profil ringkas tersedia. Kunci lokal hanya dimuat saat
  // sesi valid dan layar tidak terkunci.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!client.hasSessionHint()) {
        if (!cancelled) setPhase("login");
        return;
      }
      const offline = typeof navigator !== "undefined" && !navigator.onLine;
      try {
        if (!client.getAccessToken() && !offline) await client.refresh();
        if (cancelled) return;
        setPhase("app");
        if (!lockedRef.current) {
          await loadLocalKey().catch(() => undefined);
        }
        if (!offline) await checkSession();
      } catch {
        if (!cancelled) setPhase(offline ? "app" : "login");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, checkSession]);

  useEffect(() => client.onAuthChange(setSnapshot), [client]);

  useEffect(
    () =>
      client.onWipeRequired(() => {
        void startWipe();
      }),
    [client, startWipe],
  );

  // Cek ulang saat jaringan kembali (polling ringan berbasis event).
  useEffect(() => {
    const onOnline = () => {
      void checkSession();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [checkSession]);

  const lockNow = useCallback(() => {
    clearLocalKeyFromMemory();
    client.clearAccessToken();
    writeLocked(true);
    setLocked(true);
  }, [client]);

  useIdleLock({
    enabled: phase === "app" && !locked && wipeState === "none",
    onLock: lockNow,
    ...(idleTimeoutMs !== undefined ? { timeoutMs: idleTimeoutMs } : {}),
  });

  const login = useCallback(
    async (username: string, password: string) => {
      const result = await client.login({ username, password });
      setLocked(false);
      writeLocked(false);
      rememberUser(client.getUser());
      await ensureUnlockVerifier(password).catch(() => undefined);
      applyTokens(result);
      if (result.token_purpose === "ACCESS") {
        await ensureLocalKey().catch(() => undefined);
      }
    },
    [client, applyTokens, rememberUser],
  );

  const enrollMfa = useCallback(async () => {
    const result = await client.enrollMfa();
    setEnrollment(result);
  }, [client]);

  const verifyMfa = useCallback(
    async (code: string) => {
      const result = await client.verifyMfa(code);
      // Secret enrollment tidak dibutuhkan lagi setelah verifikasi sukses.
      setEnrollment(null);
      rememberUser(client.getUser());
      await ensureLocalKey().catch(() => undefined);
      if (result.recovery_codes && result.recovery_codes.length > 0) {
        setRecoveryCodes(result.recovery_codes);
        setPhase("recovery-codes");
      } else {
        setPhase("app");
      }
    },
    [client, rememberUser],
  );

  const confirmRecoveryCodes = useCallback(() => {
    setRecoveryCodes(null);
    setPhase("app");
  }, []);

  const cancelMfa = useCallback(() => {
    client.clearAccessToken();
    setEnrollment(null);
    setPhase("login");
  }, [client]);

  const unlock = useCallback(
    async (password: string) => {
      const online =
        typeof navigator === "undefined" || navigator.onLine;
      if (!online) {
        // Offline unlock memakai verifier lokal; maksimal 5 kegagalan.
        const matches = await verifyLocalPassword(password);
        if (!matches) {
          throw new Error(
            "Password salah. Percobaan terbatas sebelum unlock lokal diblokir.",
          );
        }
        await loadLocalKey();
        writeLocked(false);
        setLocked(false);
        return;
      }

      const username = client.getUser()?.username ?? offlineUser?.username;
      if (!username) {
        writeLocked(false);
        setLocked(false);
        setPhase("login");
        return;
      }
      const result = await client.login({ username, password });
      writeLocked(false);
      setLocked(false);
      rememberUser(client.getUser());
      await ensureUnlockVerifier(password).catch(() => undefined);
      applyTokens(result);
      if (result.token_purpose === "ACCESS") {
        await ensureLocalKey().catch(() => undefined);
      }
    },
    [client, offlineUser, applyTokens, rememberUser],
  );

  const performLogout = useCallback(async () => {
    try {
      await client.logout();
    } finally {
      clearLocalKeyFromMemory();
      // Logout manual: bersihkan data lokal agar tidak bocor antar akun.
      await executeLocalWipe({
        deviceId: client.getDeviceId(),
        accessToken: client.getAccessToken(),
        clearSession: () => client.clearAllSession(false),
      }).catch(() => undefined);
      writeProfile(null);
      writeLocked(false);
      setOfflineUser(null);
      setLocked(false);
      setLogoutConfirmOpen(false);
      setEnrollment(null);
      setRecoveryCodes(null);
      setPhase("login");
    }
  }, [client]);

  const requestLogout = useCallback(async () => {
    let count = 0;
    try {
      await ensureDbOpen();
      count = await db.syncQueue
        .where("status")
        .anyOf("PENDING", "FAILED", "SYNCING")
        .count();
    } catch {
      count = 0;
    }
    setPendingQueueCount(count);
    if (count > 0) {
      setLogoutConfirmOpen(true);
      return;
    }
    await performLogout();
  }, [performLogout]);

  const cancelLogout = useCallback(() => setLogoutConfirmOpen(false), []);

  const value = useMemo<AuthStoreValue>(
    () => ({
      snapshot,
      user: snapshot.user ?? offlineUser,
      deviceId: client.getDeviceId(),
      phase,
      locked,
      wipeState,
      wipeResult,
      enrollment,
      recoveryCodes,
      logoutConfirmOpen,
      pendingQueueCount,
      login,
      enrollMfa,
      verifyMfa,
      confirmRecoveryCodes,
      cancelMfa,
      unlock,
      lockNow,
      requestLogout,
      confirmLogout: performLogout,
      cancelLogout,
      checkSession,
      handleWipeSignal: startWipe,
    }),
    [
      snapshot,
      offlineUser,
      client,
      phase,
      locked,
      wipeState,
      wipeResult,
      enrollment,
      recoveryCodes,
      logoutConfirmOpen,
      pendingQueueCount,
      login,
      enrollMfa,
      verifyMfa,
      confirmRecoveryCodes,
      cancelMfa,
      unlock,
      lockNow,
      requestLogout,
      performLogout,
      cancelLogout,
      checkSession,
      startWipe,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthStoreValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth harus dipakai di dalam <AuthProvider>.");
  }
  return value;
}
