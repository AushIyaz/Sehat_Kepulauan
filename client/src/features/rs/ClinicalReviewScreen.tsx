import { useCallback, useEffect, useState } from "react";
import { ArrowRight, Clock, RefreshCw } from "lucide-react";
import type {
  AuthUser,
  PatientDetail,
  ReferralDetail,
  ReferralSummary,
  ReferralStatus,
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
  missingElementLabel,
  STATUS_LABEL,
} from "../../lib/referralLabels";

const NEXT_ACTION: Partial<Record<ReferralStatus, { status: ReferralStatus; label: string }>> = {
  SENT: { status: "CONFIRMED", label: "Konfirmasi / Terima" },
  CONFIRMED: { status: "IN_TRANSIT", label: "Mulai Transport (IN_TRANSIT)" },
  IN_TRANSIT: { status: "ARRIVED", label: "Tiba di RS (ARRIVED)" },
  ARRIVED: { status: "SERVED", label: "Selesai Dilayani (SERVED)" },
};

function waitMinutes(detail: ReferralDetail): number {
  if (detail.wait_time_minutes !== null) return detail.wait_time_minutes;
  const decision = new Date(detail.decision_at_device).getTime();
  const received = detail.received_at_server
    ? new Date(detail.received_at_server).getTime()
    : null;
  const now = Date.now();
  const base = decision <= now ? decision : (received ?? now);
  return Math.max(0, Math.round((now - base) / 60000));
}

/** Telaah klinis RS + tombol status berurutan dan penampil waktu tunggu. */
export function ClinicalReviewScreen({ user }: { user: AuthUser }) {
  const [rows, setRows] = useState<ReferralSummary[]>([]);
  const [detail, setDetail] = useState<ReferralDetail | null>(null);
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await authClient.requestPage<ReferralSummary>(
        "/referrals?limit=50",
      );
      setRows(
        page.data.filter(
          (row) => !["REJECTED", "CANCELLED", "SERVED"].includes(row.status),
        ),
      );
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function open(id: string) {
    setError(null);
    setPatient(null);
    try {
      const data = await authClient.request<ReferralDetail>(`/referrals/${id}`);
      setDetail(data);
      try {
        setPatient(
          await authClient.request<PatientDetail>(`/patients/${data.patient_id}`),
        );
      } catch {
        // Ringkasan pasien opsional; rujukan tetap tampil.
      }
    } catch (err) {
      setError(pesanGalat(err));
    }
  }

  async function advance() {
    if (!detail) return;
    const next = NEXT_ACTION[detail.status];
    if (!next) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await authClient.request<ReferralDetail>(
        `/referrals/${detail.id}/status`,
        {
          method: "PATCH",
          body: {
            status: next.status,
            decision_at_device: new Date().toISOString(),
          },
        },
      );
      setDetail(updated);
      await load();
    } catch (err) {
      setError(pesanGalat(err));
    } finally {
      setBusy(false);
    }
  }

  const next = detail ? NEXT_ACTION[detail.status] : undefined;

  return (
    <div className="space-y-4">
      <Card
        title="Telaah Klinis"
        description={`RS ${facilityLabel(user)} · rujukan menuju faskes Anda.`}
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
        <ul className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => void open(row.id)}
                className={`flex w-full flex-wrap items-center gap-2 py-2 text-left hover:bg-slate-50 ${
                  detail?.id === row.id ? "bg-teal-50" : ""
                }`}
              >
                <span className="mr-auto">
                  <span className="block font-medium text-slate-800">
                    {row.referral_code}
                  </span>
                  <span className="block text-xs text-slate-500">
                    {row.from_facility_code} ·{" "}
                    {new Date(row.decision_at_device).toLocaleString("id-ID")}
                  </span>
                </span>
                <UrgencyBadge
                  urgency={row.urgency}
                  emergency={row.is_emergency_override}
                  completenessPct={row.clinical_completeness_pct}
                />
                <StatusBadge status={row.status} />
              </button>
            </li>
          ))}
        </ul>
        {rows.length === 0 && !loading ? (
          <div className="mt-3">
            <EmptyState message="Tidak ada rujukan aktif untuk ditelaah." />
          </div>
        ) : null}
        {loading ? <LoadingLine /> : null}
      </Card>

      {detail ? (
        <Card title={`Detail ${detail.referral_code}`} description="Ringkasan klinis tersimpan.">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={detail.status} />
            <UrgencyBadge
              urgency={detail.urgency}
              emergency={detail.is_emergency_override}
              completenessPct={detail.clinical_completeness_pct}
            />
            <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
              <Clock aria-hidden size={12} />
              Waktu tunggu: {waitMinutes(detail)} menit
            </span>
          </div>

          {patient ? (
            <p className="mt-2 text-sm text-slate-600">
              Pasien: {patient.full_name ?? "(tanpa nama)"} · {patient.age_years ?? "?"} th
              · {patient.sex ?? "?"} · {patient.village_code ?? "desa ?"} · NIK{" "}
              {patient.nik_masked ?? "—"}
            </p>
          ) : null}

          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {[
              ["Keluhan utama", detail.chief_complaint],
              ["Diagnosis kerja", detail.working_diagnosis],
              ["ICD-10", detail.icd10_code],
              ["Tanda vital", detail.vital_signs],
              ["Tindakan", detail.treatments_given],
              ["Alasan rujukan", detail.referral_reason],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-2">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-slate-800">{value ?? "—"}</dd>
              </div>
            ))}
          </dl>

          <p className="mt-3 text-xs text-slate-500">
            Kelengkapan data: {detail.clinical_completeness_pct}%
            {detail.missing_fields_pending.length > 0
              ? ` · menyusul: ${detail.missing_fields_pending
                  .map(missingElementLabel)
                  .join(", ")}`
              : " · lengkap"}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {next ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void advance()}
                className="flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {next.label}
                <ArrowRight aria-hidden size={16} />
              </button>
            ) : (
              <p className="text-sm text-slate-500">
                Tidak ada aksi status berikutnya untuk {STATUS_LABEL[detail.status]}.
              </p>
            )}
          </div>

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase text-slate-500">
              Riwayat status
            </p>
            <ol className="mt-1 space-y-1 text-sm text-slate-600">
              {detail.status_history.map((event) => (
                <li key={event.id}>
                  <span className="font-mono text-xs">
                    {new Date(event.received_at_server).toLocaleString("id-ID")}
                  </span>{" "}
                  {event.from_status ? STATUS_LABEL[event.from_status] : "(baru)"} →{" "}
                  <strong>{STATUS_LABEL[event.to_status]}</strong>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
