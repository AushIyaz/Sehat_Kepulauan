import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type {
  AuthUser,
  ReferralOperationsEntry,
} from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { pesanGalat } from "../../lib/pesan";
import {
  Card,
  EmptyState,
  ErrorAlert,
  LoadingLine,
  StatusBadge,
  UrgencyBadge,
} from "../../components/ui";
import {
  facilityLabel,
  REJECTION_LABEL,
  STATUS_LABEL,
} from "../../lib/referralLabels";

/**
 * OperationsScreen RS: log penolakan dan riwayat status MILIK FASKESNYA
 * (endpoint /referrals/operations tersaring), bukan audit global DINKES.
 */
export function OperationsScreen({ user }: { user: AuthUser }) {
  const [rows, setRows] = useState<ReferralOperationsEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cursor?: string, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "20" });
      if (cursor) query.set("cursor", cursor);
      const page = await authClient.requestPage<ReferralOperationsEntry>(
        `/referrals/operations?${query.toString()}`,
      );
      setRows((prev) => (append ? [...prev, ...page.data] : page.data));
      setNextCursor(page.pagination.nextCursor);
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card
      title="Operasional RS"
      description={`Log penolakan & riwayat status faskes ${facilityLabel(user)} (bukan audit global DINKES).`}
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
      <ul className="mt-3 space-y-3">
        {rows.map((row) => (
          <li key={row.referral_id} className="rounded-xl border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto font-medium text-slate-800">{row.referral_code}</p>
              <UrgencyBadge
                urgency={row.urgency}
                emergency={row.is_emergency_override}
              />
              <StatusBadge status={row.status} />
            </div>
            {row.status === "REJECTED" ? (
              <p className="mt-1 text-sm text-rose-700">
                Ditolak:{" "}
                {row.rejection_reason_code
                  ? REJECTION_LABEL[row.rejection_reason_code]
                  : "—"}{" "}
                · Alternatif: {row.rejection_alternative ?? "—"}
                {row.rejection_note ? ` · Catatan: ${row.rejection_note}` : ""}
              </p>
            ) : null}
            <ol className="mt-2 space-y-1 text-xs text-slate-500">
              {row.events.map((event) => (
                <li key={event.id}>
                  {new Date(event.received_at_server).toLocaleString("id-ID")} ·{" "}
                  {event.from_status ? STATUS_LABEL[event.from_status] : "(baru)"} →{" "}
                  <strong>{STATUS_LABEL[event.to_status]}</strong>
                  {event.actor_role ? ` · ${event.actor_role}` : ""}
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
      {rows.length === 0 && !loading ? (
        <div className="mt-3">
          <EmptyState message="Belum ada aktivitas operasional untuk faskes ini." />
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
    </Card>
  );
}
