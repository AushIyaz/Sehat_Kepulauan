import { AuthProvider, useAuth } from "./lib/authStore";
import { LoginPage } from "./features/auth/LoginPage";
import { MfaChallengePage } from "./features/auth/MfaChallengePage";
import { MfaEnrollmentPage } from "./features/auth/MfaEnrollmentPage";
import { RecoveryCodesPanel } from "./features/auth/RecoveryCodesPanel";
import { LockScreen } from "./features/auth/LockScreen";
import { WipedScreen } from "./features/auth/WipedScreen";
import { AppShell } from "./components/AppShell";

function Splash({ text }: { text: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <p className="text-sm text-slate-500">{text}</p>
    </main>
  );
}

/** Pemilih layar berdasarkan fase sesi; guard rute ada di AppShell. */
function AppRoutes() {
  const auth = useAuth();

  if (auth.wipeState === "done") return <WipedScreen />;
  if (auth.wipeState === "wiping") return <Splash text="Menghapus data lokal perangkat…" />;
  if (auth.locked) return <LockScreen />;

  switch (auth.phase) {
    case "restoring":
      return <Splash text="Memulihkan sesi…" />;
    case "login":
      return <LoginPage />;
    case "mfa-challenge":
      return <MfaChallengePage />;
    case "mfa-enrollment":
      return <MfaEnrollmentPage />;
    case "recovery-codes":
      return <RecoveryCodesPanel />;
    case "app":
      return <AppShell />;
  }
}

export function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
