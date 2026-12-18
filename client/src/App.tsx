import { useState } from "react";
import {
  USER_ROLES,
  type UserRole,
} from "@sehatkepulauan/shared";
import { RujukanBaruScreen } from "./features/puskesmas/RujukanBaruScreen";
import { RujukanMasukScreen } from "./features/rs/RujukanMasukScreen";
import { TugasTransportScreen } from "./features/transport/TugasTransportScreen";
import { DashboardWilayahScreen } from "./features/dinkes/DashboardWilayahScreen";

const ROLE_LABELS: Record<UserRole, string> = {
  PUSKESMAS: "Puskesmas",
  RS: "Rumah Sakit",
  TRANSPORT: "Transport",
  DINKES: "Dinas Kesehatan",
};

/**
 * Shell Iterasi 1: pemilih peran (maks. 3 layar utama per peran — lihat
 * features/) dan satu layar contoh per peran. Routing penuh menyusul.
 * Pasien tidak punya akun/login dan tidak muncul sebagai peran di sini.
 */
export function App() {
  const [role, setRole] = useState<UserRole>("PUSKESMAS");

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6">
      <header className="mx-auto mb-6 w-full max-w-3xl">
        <h1 className="text-2xl font-bold text-teal-800">SehatKepulauan</h1>
        <p className="text-sm text-slate-500">
          Sistem Jejaring Rujukan Wilayah Kepulauan — PWA offline-first
          (IndexedDB terenkripsi, antrean ≥ 72 jam).
        </p>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          Peran pengguna
          <select
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
          >
            {USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        </label>
      </header>

      {role === "PUSKESMAS" && <RujukanBaruScreen />}
      {role === "RS" && <RujukanMasukScreen />}
      {role === "TRANSPORT" && <TugasTransportScreen />}
      {role === "DINKES" && <DashboardWilayahScreen />}
    </main>
  );
}
