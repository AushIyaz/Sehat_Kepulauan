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
import type {
  AuthUser,
  MfaEnrollResponse,
  TokenResponse,
} from "@sehatkepulauan/shared";
import { useIdleLock } from "../hooks/useIdleLock";
import {
  ApiClientError,
  authClient,
  type AuthClient,
  type AuthSnapshot,
} from "./api";
import { executeLocalWipe, type WipeResult } from "./wipe";

/**
 * Store sesi auth client (F8/Prompt 1B).
 *
 * - Access token & token terbatas hanya hidup di memory `api.ts`.
 * - Refresh token + device_id dipersistenkan (lihat trade-off di api.ts).
 * - Setiap sinyal `wipe_required`/`DEVICE_REVOKED` memicu `executeLocalWipe`.
 * - Idle 15 menit mengunci UI dan membuang access token; membuka kunci
 *   mewajibkan password (dan MFA bila diwajibkan server).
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
  login(username: string, password: string): Promise<void>;
  enrollMfa(): Promise<void>;
  verifyMfa(code: string): Promise<void>;
  confirmRecoveryCodes(): void;
  cancelMfa(): void;
  unlock(password: string): Promise<void>;
  lockNow(): void;
  logout(): Promise<void>;
  checkSession(): Promise<void>;
}

const AuthContext = createContext<AuthStoreValue | null>(null);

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
  const [locked, setLocked] = useState(false);
  const [wipeState, setWipeState] = useState<WipeState>("none");
  const [wipeResult, setWipeResult] = useState<WipeResult | null>(null);
  const [enrollment, setEnrollment] = useState<MfaEnrollResponse | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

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

  const startWipe = useCallback(async () => {
    if (wipeStarted.current) return;
    wipeStarted.current = true;
    setWipeState("wiping");
    const accessToken = client.getAccessToken();
    const result = await executeLocalWipe({
      deviceId: client.getDeviceId(),
      accessToken,
      acknowledge: (deviceId, token) =>
        client.acknowledgeWipe(deviceId, token),
      clearSession: () => client.clearAllSession(true),
    });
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

  // Startup: pulihkan sesi (refresh dari memory loss reload) lalu cek wipe.
  // Sengaja tanpa guard "sekali jalan": StrictMode memasang efek dua kali dan
  // operasi ini idempoten (refresh single-flight, cek sesi read-only).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!client.hasSessionHint()) {
        if (!cancelled) setPhase("login");
        return;
      }
      try {
        if (!client.getAccessToken()) await client.refresh();
        if (cancelled) return;
        setPhase("app");
        await checkSession();
      } catch {
        if (!cancelled) setPhase("login");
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
    client.clearAccessToken();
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
      applyTokens(result);
    },
    [client, applyTokens],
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
      if (result.recovery_codes && result.recovery_codes.length > 0) {
        setRecoveryCodes(result.recovery_codes);
        setPhase("recovery-codes");
      } else {
        setPhase("app");
      }
    },
    [client],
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
      const username = client.getUser()?.username;
      if (!username) {
        setLocked(false);
        setPhase("login");
        return;
      }
      const result = await client.login({ username, password });
      setLocked(false);
      applyTokens(result);
    },
    [client, applyTokens],
  );

  const logout = useCallback(async () => {
    try {
      await client.logout();
    } finally {
      setLocked(false);
      setEnrollment(null);
      setRecoveryCodes(null);
      setPhase("login");
    }
  }, [client]);

  const value = useMemo<AuthStoreValue>(
    () => ({
      snapshot,
      user: snapshot.user,
      deviceId: client.getDeviceId(),
      phase,
      locked,
      wipeState,
      wipeResult,
      enrollment,
      recoveryCodes,
      login,
      enrollMfa,
      verifyMfa,
      confirmRecoveryCodes,
      cancelMfa,
      unlock,
      lockNow,
      logout,
      checkSession,
    }),
    [
      snapshot,
      client,
      phase,
      locked,
      wipeState,
      wipeResult,
      enrollment,
      recoveryCodes,
      login,
      enrollMfa,
      verifyMfa,
      confirmRecoveryCodes,
      cancelMfa,
      unlock,
      lockNow,
      logout,
      checkSession,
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
