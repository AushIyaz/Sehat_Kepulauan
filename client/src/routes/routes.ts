import type { Role } from "@sehatkepulauan/shared";

/**
 * Registri rute aplikasi + peran yang boleh membukanya.
 * Default-deny: rute yang tidak terdaftar TIDAK boleh diakses siapa pun.
 * Maksimal 3 layar utama per peran (di luar Login/MFA/Lock).
 * Ini hanya lapisan UX; RBAC backend (requireAuth/requireRole) tetap
 * sumber kebenaran utama.
 */
export const APP_ROUTES = {
  "puskesmas-home": { label: "Beranda", roles: ["PUSKESMAS"] },
  "puskesmas-referral-form": { label: "Rujukan Baru", roles: ["PUSKESMAS"] },
  "puskesmas-tracker": { label: "Pelacak Rujukan", roles: ["PUSKESMAS"] },
  "rs-incoming": { label: "Antrean Masuk", roles: ["RS"] },
  "rs-clinical": { label: "Telaah Klinis", roles: ["RS"] },
  "rs-operations": { label: "Operasional", roles: ["RS"] },
  "tugas-transport": { label: "Tugas Transport", roles: ["TRANSPORT"] },
  "riwayat-transport": { label: "Riwayat Transport", roles: ["TRANSPORT"] },
  "posisi-transport": { label: "Pembaruan Posisi", roles: ["TRANSPORT"] },
  "dashboard-wilayah": { label: "Dashboard Wilayah", roles: ["DINKES"] },
  "audit-log": { label: "Audit Log", roles: ["DINKES"] },
  "admin-devices": { label: "Manajemen Perangkat", roles: ["DINKES"] },
} as const satisfies Record<string, { label: string; roles: readonly Role[] }>;

export type AppRouteId = keyof typeof APP_ROUTES;

export function canAccessRoute(role: Role | null | undefined, route: string): boolean {
  if (!role) return false;
  const entry = (APP_ROUTES as Record<string, { roles: readonly Role[] } | undefined>)[route];
  return entry !== undefined && entry.roles.includes(role);
}

export function allowedRoutes(role: Role | null | undefined): AppRouteId[] {
  if (!role) return [];
  return (Object.keys(APP_ROUTES) as AppRouteId[]).filter((route) =>
    canAccessRoute(role, route),
  );
}

export function defaultRouteFor(role: Role | null | undefined): AppRouteId | null {
  return allowedRoutes(role)[0] ?? null;
}
