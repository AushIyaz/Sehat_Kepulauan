import { useEffect, useState } from "react";
import { LockKeyhole, LogOut } from "lucide-react";
import type { Role } from "@sehatkepulauan/shared";
import { useAuth } from "../lib/authStore";
import {
  APP_ROUTES,
  allowedRoutes,
  canAccessRoute,
  defaultRouteFor,
  type AppRouteId,
} from "../routes/routes";
import { RoleGuard, TidakBerhak } from "../routes/RoleGuard";
import { AuditOperasionalScreen } from "../features/dinkes/AuditOperasionalScreen";
import { AdminDevicesScreen } from "../features/dinkes/AdminDevicesScreen";
import { DashboardWilayahScreen } from "../features/dinkes/DashboardWilayahScreen";
import { RujukanBaruScreen } from "../features/puskesmas/RujukanBaruScreen";
import { AntreanRujukanScreen } from "../features/puskesmas/AntreanRujukanScreen";
import { PasienTindakLanjutScreen } from "../features/puskesmas/PasienTindakLanjutScreen";
import { RujukanMasukScreen } from "../features/rs/RujukanMasukScreen";
import { KonsultasiMasukScreen } from "../features/rs/KonsultasiMasukScreen";
import { RingkasanPulangScreen } from "../features/rs/RingkasanPulangScreen";
import { TugasTransportScreen } from "../features/transport/TugasTransportScreen";
import { RiwayatTransportScreen } from "../features/transport/RiwayatTransportScreen";
import { PembaruanPosisiScreen } from "../features/transport/PembaruanPosisiScreen";

const ROLE_LABELS: Record<Role, string> = {
  PUSKESMAS: "Puskesmas",
  RS: "Rumah Sakit",
  TRANSPORT: "Transport",
  DINKES: "Dinas Kesehatan",
};

function ScreenForRoute({ route }: { route: AppRouteId }) {
  switch (route) {
    case "dashboard-wilayah":
      return <DashboardWilayahScreen />;
    case "audit-log":
      return <AuditOperasionalScreen />;
    case "admin-devices":
      return <AdminDevicesScreen />;
    case "rujukan-baru":
      return <RujukanBaruScreen />;
    case "antrean-rujukan":
      return <AntreanRujukanScreen />;
    case "tindak-lanjut":
      return <PasienTindakLanjutScreen />;
    case "rujukan-masuk":
      return <RujukanMasukScreen />;
    case "konsultasi-masuk":
      return <KonsultasiMasukScreen />;
    case "ringkasan-pulang":
      return <RingkasanPulangScreen />;
    case "tugas-transport":
      return <TugasTransportScreen />;
    case "riwayat-transport":
      return <RiwayatTransportScreen />;
    case "posisi-transport":
      return <PembaruanPosisiScreen />;
  }
}

/**
 * Kerangka aplikasi setelah login. Menu dibangun dari daftar rute yang
 * diizinkan peran (default-deny); konten tetap dibungkus RoleGuard.
 * Backend tetap menolak 403 bila peran tidak berhak.
 */
export function AppShell() {
  const { user, deviceId, lockNow, logout } = useAuth();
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

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-teal-100 bg-white">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="mr-auto">
            <h1 className="text-lg font-bold text-teal-800">SehatKepulauan</h1>
            <p className="text-xs text-slate-500">
              {user ? `${user.username} · ${ROLE_LABELS[user.role]}` : "Sesi aktif"} ·
              perangkat {deviceId.slice(0, 8)}
            </p>
          </div>
          <button
            type="button"
            onClick={lockNow}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            <LockKeyhole aria-hidden size={16} />
            Kunci
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            <LogOut aria-hidden size={16} />
            Keluar
          </button>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-5 md:flex-row">
        <nav aria-label="Menu utama" className="md:w-56 md:shrink-0">
          <ul className="flex flex-wrap gap-1 md:flex-col">
            {routes.map((route) => (
              <li key={route}>
                <button
                  type="button"
                  aria-current={activeRoute === route ? "page" : undefined}
                  onClick={() => setActiveRoute(route)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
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
              <ScreenForRoute route={activeRoute} />
            </RoleGuard>
          ) : (
            <TidakBerhak />
          )}
        </main>
      </div>
    </div>
  );
}
