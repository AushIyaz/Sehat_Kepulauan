import type { ReactNode } from "react";
import type { Role } from "@sehatkepulauan/shared";
import { ShieldX } from "lucide-react";
import { canAccessRoute } from "./routes";

interface RoleGuardProps {
  role: Role | null;
  route: string;
  children: ReactNode;
}

/**
 * Penjaga rute frontend (default-deny). Bukan pengganti RBAC server:
 * API tetap menolak 403 dan mencatat audit bila peran tidak berhak.
 */
export function RoleGuard({ role, route, children }: RoleGuardProps) {
  if (!canAccessRoute(role, route)) {
    return <TidakBerhak />;
  }
  return <>{children}</>;
}

export function TidakBerhak() {
  return (
    <section
      role="alert"
      className="mx-auto w-full max-w-3xl rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-800"
    >
      <div className="flex items-center gap-3">
        <ShieldX aria-hidden size={22} />
        <h2 className="text-lg font-semibold">Tidak berhak mengakses layar ini</h2>
      </div>
      <p className="mt-2 text-sm">
        Peran Anda tidak memiliki izin. Hubungi DINKES bila akses ini memang
        dibutuhkan; penolakan juga dicatat di audit server.
      </p>
    </section>
  );
}
