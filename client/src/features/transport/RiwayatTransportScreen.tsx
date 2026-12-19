import { useCallback, useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import type { TransportHistoryItem } from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { readCachedReferrals } from "../../lib/sync-engine";
import { pesanGalat } from "../../lib/pesan";
import { Card, EmptyState, ErrorAlert, LoadingLine } from "../../components/ui";
import {
  DELAY_CATEGORY_LABEL,
  STATUS_LABEL,
  TRANSPORT_STATUS_LABEL,
  WEATHER_LABEL,
  formatTanggalIndonesia,
} from "../../lib/referralLabels";

/** F12: riwayat perjalanan selesai/dibatalkan, tanpa data klinis. */
export function RiwayatTransportScreen() {
  const [rows, setRows] = useState<TransportHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      const page = await authClient.requestPage<TransportHistoryItem>(
        "/transport/history?limit=20",
      );
      setRows(page.data);
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        // Offline: pakai cache rujukan final (operasional) yang sudah ada.
        const cached = await readCachedReferrals<Record<string, unknown>>().catch(
          () => [],
        );
        setRows(
          cached
            .filter((row) =>
              ["ARRIVED", "SERVED", "CANCELLED"].includes(String(row.status)),
            )
            .map((row) => {
              const latest = row.transport_latest as
                | {
                    status?: string;
                    weather_code?: string;
                    delay_category?: string;
                    operational_delay_minutes?: number;
                    eta_at?: string | null;
                    received_at_server?: string | null;
                  }
                | undefined;
              return {
                referral_id: String(row.id),
                referral_code: String(row.referral_code ?? row.id),
                referral_status:
                  row.status as TransportHistoryItem["referral_status"],
                transport_status: (latest?.status ??
                  "SELESAI") as TransportHistoryItem["transport_status"],
                weather_code: (latest?.weather_code ??
                  row.weather_code ??
                  "NORMAL") as TransportHistoryItem["weather_code"],
                delay_category: (latest?.delay_category ??
                  "NONE") as TransportHistoryItem["delay_category"],
                operational_delay_minutes:
                  latest?.operational_delay_minutes ?? 0,
                departed_at: null,
                eta_at: latest?.eta_at ?? null,
                received_at_server: latest?.received_at_server ?? null,
                updated_at: String(row.updated_at ?? new Date().toISOString()),
              };
            }),
        );
      } else {
        setError(pesanGalat(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card
      title="Riwayat Transport"
      description="Perjalanan selesai/dibatalkan beserta cuaca & klasifikasi keterlambatan."
      action={
        <button
          type="button"
          onClick={() => void load()}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw aria-hidden size={16} />
          Muat ulang
        </button>
      }
    >
      <ErrorAlert message={error} />
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3">Rujukan</th>
              <th className="py-2 pr-3">Status perjalanan</th>
              <th className="py-2 pr-3">Cuaca</th>
              <th className="py-2 pr-3">Keterlambatan</th>
              <th className="py-2">Waktu server</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.referral_id}-${row.transport_status}`} className="border-b border-slate-100">
                <td className="py-2 pr-3 font-mono text-xs text-slate-700">
                  {row.referral_code}
                  <span className="block text-slate-400">
                    {STATUS_LABEL[row.referral_status]}
                  </span>
                </td>
                <td className="py-2 pr-3 text-xs">
                  {TRANSPORT_STATUS_LABEL[row.transport_status]}
                </td>
                <td className="py-2 pr-3 text-xs">
                  {WEATHER_LABEL[row.weather_code]}
                </td>
                <td className="py-2 pr-3 text-xs">
                  {DELAY_CATEGORY_LABEL[row.delay_category]}
                  {row.operational_delay_minutes > 0
                    ? ` (${row.operational_delay_minutes} menit)`
                    : ""}
                </td>
                <td className="py-2 text-xs text-slate-500">
                  {formatTanggalIndonesia(row.received_at_server)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && !loading ? (
        <div className="mt-3">
          <EmptyState message="Belum ada riwayat perjalanan transport." />
        </div>
      ) : null}
      {loading ? <LoadingLine /> : null}
      <p className="mt-3 flex items-center gap-1 text-xs text-slate-400">
        <History aria-hidden size={12} />
        Hanya data operasional; tidak ada nama pasien, NIK, diagnosis, atau tanda vital.
      </p>
    </Card>
  );
}
