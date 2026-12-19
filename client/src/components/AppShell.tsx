import { lazy, Suspense, useEffect, useState } from "react";
import { LockKeyhole, LogOut } from "lucide-react";
import type { AuthUser, Role } from "@sehatkepulauan/shared";
import { useAuth } from "../lib/authStore";
import {
  APP_ROUTES,
  allowedRoutes,
  canAccessRoute,
  defaultRouteFor,
  type AppRouteId,
} from "../routes/routes";
import { RoleGuard, TidakBerhak } from "../routes/RoleGuard";
import { LogoutConfirmDialog } from "../features/auth/LogoutConfirmDialog";
import { SyncStatusBar } from "./SyncStatusBar";
import { LoadingLine } from "./ui";
import { TugasTransportScreen } from "../features/transport/TugasTransportScreen";
import { RiwayatTransportScreen } from "../features/transport/RiwayatTransportScreen";
import { PembaruanPosisiScreen } from "../features/transport/PembaruanPosisiScreen";

// Layar berat di-code-split per peran agar bundle PUSKESMAS/RS tetap ringan
// (tanpa library grafik; hanya React + lucide).
const HomeScreen = lazy(() =>
  import("../features/puskesmas/HomeScreen").then((m) => ({ default: m.HomeScreen })),
);
const ReferralFormScreen = lazy(() =>
  import("../features/puskesmas/ReferralFormScreen").then((m) => ({
    default: m.ReferralFormScreen,
  })),
);
const ReferralTrackerScreen = lazy(() =>
  import("../features/puskesmas/ReferralTrackerScreen").then((m) => ({
    default: m.ReferralTrackerScreen,
  })),
);
const IncomingQueueScreen = lazy(() =>
  import("../features/rs/IncomingQueueScreen").then((m) => ({
    default: m.IncomingQueueScreen,
  })),
);
const ClinicalReviewScreen = lazy(() =>
  import("../features/rs/ClinicalReviewScreen").then((m) => ({
    default: m.ClinicalReviewScreen,
  })),
);
const OperationsScreen = lazy(() =>
  import("../features/rs/OperationsScreen").then((m) => ({
    default: m.OperationsScreen,
  })),
);
const DashboardWilayahScreen = lazy(() =>
  import("../features/dinkes/DashboardWilayahScreen").then((m) => ({
    default: m.DashboardWilayahScreen,
  })),
);
const AuditOperasionalScreen = lazy(() =>
  import("../features/dinkes/AuditOperasionalScreen").then((m) => ({
    default: m.AuditOperasionalScreen,
  })),
);
const AdminDevicesScreen = lazy(() =>
  import("../features/dinkes/AdminDevicesScreen").then((m) => ({
    default: m.AdminDevicesScreen,
  })),
);

const ROLE_LABELS: Record<Role, string> = {
  PUSKESMAS: "Puskesmas",
  RS: "Rumah Sakit",
  TRANSPORT: "Transport",
  DINKES: "Dinas Kesehatan",
};

function ScreenForRoute({
  route,
  user,
  onNavigate,
}: {
  route: AppRouteId;
  user: AuthUser;
  onNavigate: (route: AppRouteId) => void;
}) {
  switch (route) {
    case "puskesmas-home":
      return <HomeScreen user={user} onNavigate={onNavigate} />;
    case "puskesmas-referral-form":
      return <ReferralFormScreen user={user} onNavigate={onNavigate} />;
    case "puskesmas-tracker":
      return <ReferralTrackerScreen user={user} />;
    case "rs-incoming":
      return <IncomingQueueScreen user={user} />;
    case "rs-clinical":
      return <ClinicalReviewScreen user={user} />;
    case "rs-operations":
      return <OperationsScreen user={user} />;
    case "tugas-transport":
      return <TugasTransportScreen />;
    case "riwayat-transport":
      return <RiwayatTransportScreen />;
    case "posisi-transport":
      return <PembaruanPosisiScreen />;
    case "dashboard-wilayah":
      return <DashboardWilayahScreen />;
    case "audit-log":
      return <AuditOperasionalScreen />;
    case "admin-devices":
      return <AdminDevicesScreen />;
  }
}

/**
 * Kerangka aplikasi setelah login. Menu dibangun dari daftar rute yang
 * diizinkan peran (default-deny); konten tetap dibungkus RoleGuard.
 * Backend tetap menolak 403 bila peran tidak berhak.
 */
export function AppShell() {
  const { user, deviceId, lockNow, requestLogout } = useAuth();
  const role = user?.role ?? null;
  const [activeRoute, setActiveRoute] = useState<AppRouteId | null>(() =>
    defaultRouteFor(role),
  );

  useEffect(() => {
    if (!canAccessRoute(role, activeRoute ?? "")) {
      setActiveRoute(defaultRouteFor(role));
    }
  }, [role, activeRoute]);

  const routes = allowedRoutes(role);
  if (!user) return <TidakBerhak />;

  return (
    <div className="min-h-screen bg-slate-50">
      <SyncStatusBar />
      <header className="border-b border-teal-100 bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="mr-auto">
            <h1 className="text-lg font-bold text-teal-800">SehatKepulauan</h1>
            <p className="text-xs text-slate-500">
              {user.username} · {ROLE_LABELS[user.role]} · perangkat{" "}
              {deviceId.slice(0, 8)}
            </p>
          </div>
          <button
            type="button"
            onClick={lockNow}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            <LockKeyhole aria-hidden size={16} />
            Kunci
          </button>
          <button
            type="button"
            onClick={() => void requestLogout()}
            className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            <LogOut aria-hidden size={16} />
            Keluar
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5 md:flex-row">
        <nav aria-label="Menu utama" className="md:w-56 md:shrink-0">
          <ul className="flex flex-wrap gap-1 md:flex-col">
            {routes.map((route) => (
              <li key={route}>
                <button
                  type="button"
                  aria-current={activeRoute === route ? "page" : undefined}
                  onClick={() => setActiveRoute(route)}
                  className={`min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm ${
                    activeRoute === route
                      ? "bg-teal-700 font-semibold text-white"
                      : "text-slate-700 hover:bg-teal-50"
                  }`}
                >
                  {APP_ROUTES[route].label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <main className="min-w-0 flex-1">
          {activeRoute ? (
            <RoleGuard role={role} route={activeRoute}>
              <Suspense fallback={<LoadingLine text="Memuat layar…" />}>
                <ScreenForRoute
                  route={activeRoute}
                  user={user}
                  onNavigate={setActiveRoute}
                />
              </Suspense>
            </RoleGuard>
          ) : (
            <TidakBerhak />
          )}
        </main>
      </div>
      <LogoutConfirmDialog />
    </div>
  );
}
