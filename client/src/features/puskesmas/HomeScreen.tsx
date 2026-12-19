import { useEffect, useState } from "react";
import {
  CalendarClock,
  ClipboardPlus,
  CloudOff,
  Inbox,
  ListChecks,
  TriangleAlert,
} from "lucide-react";
import type {
  AuthUser,
  FollowUpSummary,
  ReferralCounts,
} from "@sehatkepulauan/shared";
import type { AppRouteId } from "../../routes/routes";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import { localFollowUpSummary } from "../../lib/sync-engine";
import {
  isQueueAged,
  queueAgeLabel,
  refreshQueueCounts,
  useNetworkSync,
} from "../../lib/network.store";
import { requestTrackerTab } from "../../lib/uiIntent";
import { Card, ErrorAlert, LoadingLine } from "../../components/ui";

/**
 * Beranda PUSKESMAS: ringkasan rujukan hari ini, indikator perlu
 * dilengkapi, dan placeholder antrean sinkronisasi/tindak lanjut 14 hari.
 */
export function HomeScreen({
  user,
  onNavigate,
}: {
  user: AuthUser;
  onNavigate: (route: AppRouteId) => void;
}) {
  const [counts, setCounts] = useState<ReferralCounts | null>(null);
  const [followUps, setFollowUps] = useState<FollowUpSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const queue = useNetworkSync();

  useEffect(() => {
    void refreshQueueCounts().catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    authClient
      .request<ReferralCounts>("/referrals/summary")
      .then((data) => {
        if (!cancelled) setCounts(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(pesanGalat(err));
      });

    // Kartu 14 hari: server bila online, fallback cache terenkripsi offline.
    const loadFollowUps = async () => {
      if (navigator.onLine) {
        try {
          const data = await authClient.request<FollowUpSummary>(
            "/follow-ups/summary",
          );
          if (!cancelled) setFollowUps(data);
          return;
        } catch {
          // jatuh ke cache
        }
      }
      const local = await localFollowUpSummary().catch(() => null);
      if (!cancelled && local) setFollowUps(local);
    };
    void loadFollowUps();
    return () => {
      cancelled = true;
    };
  }, []);

  function openFollowUps() {
    requestTrackerTab("follow-up");
    onNavigate("puskesmas-tracker");
  }

  return (
    <div className="space-y-4">
      <Card
        title={`Selamat datang, ${user.username}`}
        description="Ringkasan rujukan dari fasilitas Anda hari ini."
      >
        <ErrorAlert message={error} />
        {counts ? (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-teal-50 p-4">
              <p className="text-xs text-teal-700">Rujukan hari ini</p>
              <p className="text-2xl font-bold text-teal-900">{counts.today_total}</p>
            </div>
            <div
              className={`rounded-xl p-4 ${
                counts.perlu_dilengkapi > 0 ? "bg-rose-50" : "bg-slate-50"
              }`}
            >
              <p className="flex items-center gap-1 text-xs text-rose-700">
                <TriangleAlert aria-hidden size={14} />
                Perlu dilengkapi
              </p>
              <p className="text-2xl font-bold text-rose-800">
                {counts.perlu_dilengkapi}
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <LoadingLine />
          </div>
        )}

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate("puskesmas-referral-form")}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white hover:bg-teal-800"
          >
            <ClipboardPlus aria-hidden size={18} />
            Buat Rujukan Baru
          </button>
          <button
            type="button"
            onClick={() => onNavigate("puskesmas-tracker")}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-teal-200 px-4 py-3 font-semibold text-teal-800 hover:bg-teal-50"
          >
            <ListChecks aria-hidden size={18} />
            Lihat Pelacak Rujukan
          </button>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card title="Antrean sinkronisasi" description="Antrean lokal terenkripsi">
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-sky-50 p-2">
              <p className="text-sky-700">PENDING</p>
              <p data-testid="queue-pending" className="text-lg font-bold text-sky-900">
                {queue.pending}
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 p-2">
              <p className="text-amber-700">FAILED</p>
              <p data-testid="queue-failed" className="text-lg font-bold text-amber-900">
                {queue.failed}
              </p>
            </div>
            <div className="rounded-lg bg-rose-50 p-2">
              <p className="text-rose-700">CONFLICT</p>
              <p data-testid="queue-conflict" className="text-lg font-bold text-rose-900">
                {queue.conflicts}
              </p>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Umur antrean tertua: <strong>{queueAgeLabel(queue.oldestQueuedAt)}</strong>
            {queue.syncing > 0 ? ` · ${queue.syncing} sedang dikirim` : ""}
          </p>
          {isQueueAged(queue.oldestQueuedAt) ? (
            <p role="alert" className="mt-2 rounded-lg bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-800">
              Antrean &ge; 72 jam. Jangan logout sebelum tersinkronisasi; item TIDAK
              dibuang otomatis dan akan dikirim ulang saat online.
            </p>
          ) : null}
          <p className="mt-2 flex items-start gap-2 text-xs text-slate-500">
            <CloudOff aria-hidden size={16} className="mt-0.5 shrink-0" />
            Sinkronisasi inti aktif; riwayat antrean &ge; 72 jam dan resolusi konflik
            tersedia di panel DINKES.
          </p>
        </Card>
        <Card title="Tindak lanjut 14 hari" description="Rujuk balik RS">
          {followUps ? (
            <>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-sky-50 p-2">
                  <p className="text-xs text-sky-700">Aktif</p>
                  <p data-testid="followup-aktif" className="text-xl font-bold text-sky-900">
                    {followUps.aktif}
                  </p>
                </div>
                <div className="rounded-lg bg-amber-50 p-2">
                  <p className="text-xs text-amber-700">Jatuh tempo</p>
                  <p
                    data-testid="followup-jatuh-tempo"
                    className="text-xl font-bold text-amber-900"
                  >
                    {followUps.jatuh_tempo}
                  </p>
                </div>
                <div className="rounded-lg bg-teal-50 p-2">
                  <p className="text-xs text-teal-700">Selesai</p>
                  <p data-testid="followup-selesai" className="text-xl font-bold text-teal-900">
                    {followUps.selesai}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={openFollowUps}
                className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-teal-200 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-50"
              >
                <CalendarClock aria-hidden size={16} />
                Lihat Tugas Tindak Lanjut
              </button>
            </>
          ) : (
            <p className="mt-3 flex items-start gap-2 text-sm text-slate-500">
              <CalendarClock aria-hidden size={18} className="mt-0.5 shrink-0" />
              Memuat tindak lanjut…
            </p>
          )}
        </Card>
      </div>

      <Card title="Status rujukan" description="Jumlah per status hari ini">
        {counts ? (
          <ul className="mt-3 flex flex-wrap gap-2 text-sm">
            {Object.entries(counts.by_status).map(([status, count]) => (
              <li key={status} className="rounded-full bg-slate-100 px-3 py-1">
                <Inbox aria-hidden size={12} className="mr-1 inline" />
                {status}: <strong>{count}</strong>
              </li>
            ))}
            {Object.keys(counts.by_status).length === 0 ? (
              <li className="text-slate-500">Belum ada rujukan hari ini.</li>
            ) : null}
          </ul>
        ) : null}
      </Card>
    </div>
  );
}
