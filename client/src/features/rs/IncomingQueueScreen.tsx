import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, ShieldAlert, X } from "lucide-react";
import {
  REJECTION_REASON_CODES,
  type AuthUser,
  type ReferralDetail,
  type ReferralSummary,
} from "@sehatkepulauan/shared";
import { authClient, type AuthClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import { facilityLabel, REJECTION_LABEL } from "../../lib/referralLabels";
import {
  Card,
  EmptyState,
  ErrorAlert,
  LoadingLine,
  Modal,
  StatusBadge,
  UrgencyBadge,
} from "../../components/ui";

type ApiLike = Pick<AuthClient, "request" | "requestPage">;

/**
 * Antrean masuk RS: darurat selalu di atas, tombol tolak DINONAKTIFKAN
 * untuk kasus darurat (BR-03/US-RS-04), penolakan non-darurat wajib
 * alasan + faskes alternatif (BR-04/US-RS-03).
 */
export function IncomingQueueScreen({
  user,
  api = authClient,
}: {
  user: AuthUser;
  api?: ApiLike;
}) {
  const [rows, setRows] = useState<ReferralSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ReferralSummary | null>(null);
  const [reasonCode, setReasonCode] = useState<string>("");
  const [alternative, setAlternative] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (cursor?: string, append = false) => {
      setLoading(true);
      setError(null);
      try {
        const query = new URLSearchParams({ limit: "20", status: "SENT" });
        if (cursor) query.set("cursor", cursor);
        const page = await api.requestPage<ReferralSummary>(
          `/referrals?${query.toString()}`,
        );
        setRows((prev) => (append ? [...prev, ...page.data] : page.data));
        setNextCursor(page.pagination.nextCursor);
      } catch (err) {
        setError(pesanGalat(err));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmReferral(row: ReferralSummary) {
    setBusy(true);
    setError(null);
    try {
      await api.request<ReferralDetail>(`/referrals/${row.id}/status`, {
        method: "PATCH",
        body: {
          status: "CONFIRMED",
          decision_at_device: new Date().toISOString(),
        },
      });
      setActionMessage(`Rujukan ${row.referral_code} dikonfirmasi.`);
      await load();
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitRejection() {
    if (!rejecting) return;
    setBusy(true);
    setError(null);
    try {
      await api.request<ReferralDetail>(`/referrals/${rejecting.id}/status`, {
        method: "PATCH",
        body: {
          status: "REJECTED",
          rejection_reason_code: reasonCode,
          rejection_alternative: alternative.trim(),
          ...(note.trim() ? { rejection_note: note.trim() } : {}),
          decision_at_device: new Date().toISOString(),
        },
      });
      setActionMessage(`Rujukan ${rejecting.referral_code} ditolak.`);
      setRejecting(null);
      setReasonCode("");
      setAlternative("");
      setNote("");
      await load();
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setBusy(false);
    }
  }

  const rejectBlocked = (row: ReferralSummary) =>
    row.is_emergency_override || row.urgency === "GAWAT_DARURAT";

  return (
    <Card
      title="Antrean Rujukan Masuk"
      description={`RS ${facilityLabel(user)} · darurat selalu di atas, urut urgensi.`}
      action={
        <button
          type="button"
          onClick={() => void load()}
          className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          <RefreshCw aria-hidden size={16} />
          Muat ulang
        </button>
      }
    >
      <ErrorAlert message={error} />
      {actionMessage ? (
        <p className="mt-2 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
          {actionMessage}
        </p>
      ) : null}

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3">Prioritas</th>
              <th className="py-2 pr-3">Rujukan</th>
              <th className="py-2 pr-3">Asal</th>
              <th className="py-2 pr-3">Dikirim</th>
              <th className="py-2 pr-3">Data</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-100 align-top">
                <td className="py-2 pr-3">
                  <UrgencyBadge
                    urgency={row.urgency}
                    emergency={row.is_emergency_override}
                    completenessPct={row.clinical_completeness_pct}
                  />
                </td>
                <td className="py-2 pr-3">
                  <p className="font-medium text-slate-800">{row.referral_code}</p>
                  <StatusBadge status={row.status} />
                </td>
                <td className="py-2 pr-3 text-slate-700">{row.from_facility_code}</td>
                <td className="py-2 pr-3 text-xs text-slate-500">
                  {new Date(row.decision_at_device).toLocaleString("id-ID")}
                </td>
                <td className="py-2 pr-3 text-xs">
                  <span
                    className={
                      row.missing_fields_count > 0
                        ? "font-semibold text-rose-700"
                        : "text-teal-700"
                    }
                  >
                    {row.clinical_completeness_pct}%
                  </span>
                  {row.missing_fields_count > 0 ? (
                    <span className="block text-rose-600">
                      {row.missing_fields_count} elemen menyusul
                    </span>
                  ) : null}
                </td>
                <td className="py-2">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void confirmReferral(row)}
                      className="flex items-center gap-1 rounded-lg bg-teal-700 px-2 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      <Check aria-hidden size={14} />
                      Konfirmasi / Terima
                    </button>
                    <button
                      type="button"
                      disabled={busy || rejectBlocked(row)}
                      title={
                        rejectBlocked(row)
                          ? "Rujukan darurat tidak boleh ditolak (BR-03)."
                          : "Tolak dengan alasan dan alternatif."
                      }
                      onClick={() => setRejecting(row)}
                      className="flex items-center gap-1 rounded-lg border border-rose-300 px-2 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <X aria-hidden size={14} />
                      Tolak Rujukan
                    </button>
                  </div>
                  {rejectBlocked(row) ? (
                    <p className="mt-1 flex items-center gap-1 text-xs text-rose-600">
                      <ShieldAlert aria-hidden size={12} />
                      Darurat: penolakan diblokir.
                    </p>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length === 0 && !loading ? (
        <div className="mt-3">
          <EmptyState message="Tidak ada rujukan menunggu konfirmasi." />
        </div>
      ) : null}
      <div className="mt-3 flex items-center gap-3">
        {loading ? <LoadingLine /> : null}
        {nextCursor ? (
          <button
            type="button"
            onClick={() => void load(nextCursor, true)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            Muat berikutnya
          </button>
        ) : null}
      </div>

      {rejecting ? (
        <Modal title={`Tolak ${rejecting.referral_code}`} onClose={() => setRejecting(null)}>
          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-700">
              Kode alasan
              <select
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                value={reasonCode}
                onChange={(e) => setReasonCode(e.target.value)}
              >
                <option value="">Pilih alasan…</option>
                {REJECTION_REASON_CODES.map((code) => (
                  <option key={code} value={code}>
                    {REJECTION_LABEL[code]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Alternatif (faskes/jalur lain) — wajib
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                value={alternative}
                onChange={(e) => setAlternative(e.target.value)}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Catatan (wajib untuk alasan “lain”)
              <input
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejecting(null)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-600"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  !reasonCode ||
                  !alternative.trim() ||
                  (reasonCode === "OTHER_WITH_NOTE" && !note.trim())
                }
                onClick={() => void submitRejection()}
                className="rounded-lg bg-rose-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
              >
                {busy ? "Memproses…" : "Tolak Rujukan"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}
