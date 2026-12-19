import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Truck } from "lucide-react";
import type { TransportAssignmentSummary } from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { useAuth } from "../../lib/authStore";
import { pesanGalat } from "../../lib/pesan";
import { STATUS_LABEL, WEATHER_LABEL } from "../../lib/referralLabels";

function formatJadwal(value: string | null): string {
  return value ? new Date(value).toLocaleString("id-ID") : "Belum dijadwalkan";
}

/**
 * Penugasan penjemputan untuk TRANSPORT (US-TRP-01). Hanya field
 * operasional: tidak ada keluhan/diagnosis/tanda vital. Sesi dicek dulu
 * (termasuk sinyal wipe) sebelum sinkronisasi.
 */
export function TugasTransportScreen() {
  const { checkSession } = useAuth();
  const [rows, setRows] = useState<TransportAssignmentSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (cursor?: string, append = false) => {
      setLoading(true);
      setError(null);
      try {
        // Preflight wajib sebelum sinkronisasi: cek sesi/wipe lebih dulu.
        await checkSession();
        const query = new URLSearchParams({ limit: "20" });
        if (cursor) query.set("cursor", cursor);
        const page = await authClient.requestPage<TransportAssignmentSummary>(
          `/transport/assignments?${query.toString()}`,
        );
        setRows((prev) => (append ? [...prev, ...page.data] : page.data));
        setNextCursor(page.pagination.nextCursor);
      } catch (err) {
        setError(pesanGalat(err));
      } finally {
        setLoading(false);
      }
    },
    [checkSession],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="rounded-2xl border border-teal-100 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-xl bg-teal-50 p-2 text-teal-700">
          <Truck aria-hidden size={22} />
        </span>
        <div className="mr-auto">
          <h2 className="text-lg font-semibold text-slate-900">Tugas Transport</h2>
          <p className="text-sm text-slate-500">
            Penjemputan pasien antar fasilitas — hanya data operasional.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw aria-hidden size={16} />
          Muat ulang
        </button>
      </div>

      <p className="mt-4 flex items-start gap-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
        <ShieldCheck aria-hidden size={18} className="mt-0.5 shrink-0" />
        Tidak ada data klinis yang ditampilkan di layar ini (keluhan, diagnosis,
        tanda vital, tindakan). Detail klinis tetap di fasilitas kesehatan.
      </p>

      {error ? (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3">Rujukan</th>
              <th className="py-2 pr-3">Dari → Tujuan</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Cuaca</th>
              <th className="py-2">Jadwal</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-100">
                <td className="py-2 pr-3 font-mono text-xs text-slate-600">
                  {row.referral_code}
                </td>
                <td className="py-2 pr-3 text-slate-800">
                  {row.from_facility_code} → {row.to_facility_code}
                </td>
                <td className="py-2 pr-3 text-xs">{STATUS_LABEL[row.status]}</td>
                <td className="py-2 pr-3 text-xs">{WEATHER_LABEL[row.weather_code]}</td>
                <td className="py-2 text-xs text-slate-500">
                  {formatJadwal(row.scheduled_at)}
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sm text-slate-500">
                  Belum ada penugasan transport.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center gap-3">
        {loading ? <p className="text-sm text-slate-500">Memuat…</p> : null}
        {nextCursor ? (
          <button
            type="button"
            onClick={() => void load(nextCursor, true)}
            disabled={loading}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-60"
          >
            Muat berikutnya
          </button>
        ) : null}
      </div>
    </section>
  );
}
