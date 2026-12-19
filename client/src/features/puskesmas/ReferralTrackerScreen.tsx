import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronRight, RefreshCw, TriangleAlert } from "lucide-react";
import {
  MINIMUM_DATASET,
  type AuthUser,
  type Icd10Code,
  type ReferralDetail,
  type ReferralSummary,
} from "@sehatkepulauan/shared";
import { authClient } from "../../lib/api";
import { fetchMaster } from "../../lib/masterCache";
import { refreshQueueCounts } from "../../lib/network.store";
import { enqueueMutation } from "../../lib/sync-engine";
import { pesanGalat } from "../../lib/pesan";
import {
  Card,
  ErrorAlert,
  EmptyState,
  LoadingLine,
  StatusBadge,
  UrgencyBadge,
} from "../../components/ui";
import {
  facilityLabel,
  missingElementLabel,
  STATUS_LABEL,
} from "../../lib/referralLabels";

const SUPPLEMENTABLE = [
  "age_years",
  "sex",
  "chief_complaint",
  "working_diagnosis",
  "icd10_code",
  "vital_signs",
  "treatments_given",
  "referral_reason",
] as const;

const FIELD_LABEL: Record<(typeof SUPPLEMENTABLE)[number], string> = {
  age_years: "Usia (tahun)",
  sex: "Jenis kelamin (L/P)",
  chief_complaint: "Keluhan utama",
  working_diagnosis: "Diagnosis kerja",
  icd10_code: "Kode ICD-10",
  vital_signs: "Tanda vital",
  treatments_given: "Tindakan diberikan",
  referral_reason: "Alasan rujukan",
};

/** Input supplement per field; ICD-10 memakai dropdown master, bukan teks. */
export function SupplementInput({
  field,
  value,
  icd10Codes,
  onChange,
}: {
  field: (typeof SUPPLEMENTABLE)[number];
  value: string;
  icd10Codes: Icd10Code[];
  onChange: (value: string) => void;
}) {
  const className =
    "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm";
  if (field === "sex") {
    return (
      <select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Pilih…</option>
        <option value="L">Laki-laki</option>
        <option value="P">Perempuan</option>
      </select>
    );
  }
  if (field === "icd10_code") {
    return (
      <select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Pilih ICD-10…</option>
        {icd10Codes.map((code) => (
          <option key={code.code} value={code.code}>
            {code.code} — {code.description}
          </option>
        ))}
      </select>
    );
  }
  return (
    <input
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function missingFields(detail: ReferralDetail): (typeof SUPPLEMENTABLE)[number][] {
  const fields = new Set<string>();
  for (const kode of detail.missing_fields_pending) {
    const element = MINIMUM_DATASET.find((e) => e.kode === kode);
    for (const field of element?.fields ?? []) fields.add(field);
  }
  return SUPPLEMENTABLE.filter((field) => fields.has(field));
}

/** Daftar & detail rujukan PUSKESMAS + form supplement F4 (US-PKM-03). */
export function ReferralTrackerScreen({ user }: { user: AuthUser }) {
  const [rows, setRows] = useState<ReferralSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReferralDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [supplementValues, setSupplementValues] = useState<Record<string, string>>({});
  const [supplementMessage, setSupplementMessage] = useState<string | null>(null);
  const [icd10Codes, setIcd10Codes] = useState<Icd10Code[]>([]);

  const load = useCallback(async (cursor?: string, append = false) => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "20" });
      if (cursor) query.set("cursor", cursor);
      const page = await authClient.requestPage<ReferralSummary>(
        `/referrals?${query.toString()}`,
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

  useEffect(() => {
    // Dropdown ICD-10 dari master cache (sama seperti Rujukan Baru).
    void fetchMaster<Icd10Code>("icd10")
      .then(setIcd10Codes)
      .catch(() => undefined);
  }, []);

  async function openDetail(id: string) {
    setDetailError(null);
    setSupplementMessage(null);
    setSupplementValues({});
    try {
      setDetail(await authClient.request<ReferralDetail>(`/referrals/${id}`));
    } catch (err) {
      setDetailError(pesanGalat(err));
    }
  }

  async function submitSupplement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setDetailError(null);
    setSupplementMessage(null);
    const body: Record<string, unknown> = {
      decision_at_device: new Date().toISOString(),
    };
    for (const [key, value] of Object.entries(supplementValues)) {
      if (value.trim() === "") continue;
      body[key] = key === "age_years" ? Number(value) : value;
    }

    const queueLocally = async () => {
      await enqueueMutation({
        entityType: "REFERRAL",
        entityId: detail.id,
        operation: "SUPPLEMENT",
        payload: body,
        decisionAtDevice: String(body.decision_at_device),
      });
      await refreshQueueCounts();
      setSupplementValues({});
      setSupplementMessage(
        "Tersimpan lokal — menunggu jaringan. Data susulan dikirim otomatis saat online.",
      );
    };

    if (!navigator.onLine) {
      await queueLocally().catch((err: unknown) => setDetailError(pesanGalat(err)));
      return;
    }
    try {
      const updated = await authClient.request<ReferralDetail>(
        `/referrals/${detail.id}/supplement`,
        { method: "PATCH", body },
      );
      setDetail(updated);
      setSupplementValues({});
      setSupplementMessage("Data susulan tersimpan. Kelengkapan diperbarui.");
      await load();
    } catch (err) {
      if (err instanceof TypeError) {
        await queueLocally().catch((saveErr: unknown) =>
          setDetailError(pesanGalat(saveErr)),
        );
      } else {
        setDetailError(pesanGalat(err));
      }
    }
  }

  const fieldsToFill = detail ? missingFields(detail) : [];

  return (
    <div className="space-y-4">
      <Card
        title="Pelacak Rujukan"
        description={`Rujukan dari ${facilityLabel(user)} (PUSKESMAS) dengan paginasi kursor.`}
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
        <ul className="mt-3 divide-y divide-slate-100">
          {rows.map((row) => {
            const needsCompletion =
              row.missing_fields_count > 0 &&
              !["SERVED", "CANCELLED", "REJECTED"].includes(row.status);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => void openDetail(row.id)}
                  className="flex min-h-11 w-full flex-wrap items-center gap-2 py-3 text-left hover:bg-slate-50"
                >
                  <span className="mr-auto">
                    <span className="block font-medium text-slate-800">
                      {row.referral_code}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {row.from_facility_code} → {row.to_facility_code} ·{" "}
                      {new Date(row.decision_at_device).toLocaleString("id-ID")}
                    </span>
                  </span>
                  {needsCompletion ? (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
                      Perlu Dilengkapi
                    </span>
                  ) : null}
                  <UrgencyBadge
                    urgency={row.urgency}
                    emergency={row.is_emergency_override}
                    completenessPct={row.clinical_completeness_pct}
                  />
                  <StatusBadge status={row.status} />
                  <ChevronRight aria-hidden size={16} className="text-slate-400" />
                </button>
              </li>
            );
          })}
        </ul>
        {rows.length === 0 && !loading ? (
          <div className="mt-3">
            <EmptyState message="Belum ada rujukan dari fasilitas Anda." />
          </div>
        ) : null}
        <div className="mt-3 flex items-center gap-3">
          {loading ? <LoadingLine /> : null}
          {nextCursor ? (
            <button
              type="button"
              onClick={() => void load(nextCursor, true)}
              className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
            >
              Muat berikutnya
            </button>
          ) : null}
        </div>
      </Card>

      {detail ? (
        <Card
          title={`Detail ${detail.referral_code}`}
          description="Status, penolakan RS, kelengkapan, dan riwayat transisi."
        >
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={detail.status} />
            <UrgencyBadge
              urgency={detail.urgency}
              emergency={detail.is_emergency_override}
            />
            <span className="text-xs text-slate-500">
              Dikirim perangkat:{" "}
              {new Date(detail.decision_at_device).toLocaleString("id-ID")} · Diterima
              server:{" "}
              {detail.received_at_server
                ? new Date(detail.received_at_server).toLocaleString("id-ID")
                : "—"}
            </span>
          </div>

          <div className="mt-3">
            <p className="text-xs font-medium text-slate-500">
              Kelengkapan data: {detail.clinical_completeness_pct}%
            </p>
            <div className="mt-1 h-2 w-full rounded-full bg-slate-100">
              <div
                className="h-2 rounded-full bg-teal-600"
                style={{ width: `${detail.clinical_completeness_pct}%` }}
              />
            </div>
          </div>

          {detail.missing_fields_pending.length > 0 ? (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <TriangleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
              Perlu dilengkapi:{" "}
              {detail.missing_fields_pending.map(missingElementLabel).join(", ")}
            </p>
          ) : null}

          {detail.status === "REJECTED" ? (
            <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
              <p className="font-semibold">Ditolak RS</p>
              <p>Alasan: {detail.rejection_reason_code ?? "—"}</p>
              <p>Alternatif: {detail.rejection_alternative ?? "—"}</p>
              {detail.rejection_note ? <p>Catatan: {detail.rejection_note}</p> : null}
            </div>
          ) : null}

          {fieldsToFill.length > 0 ? (
            <form
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3"
              onSubmit={submitSupplement}
            >
              <p className="text-sm font-semibold text-amber-900">
                Lengkapi data susulan (F4)
              </p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {fieldsToFill.map((field) => (
                  <label key={field} className="text-xs font-medium text-slate-600">
                    {FIELD_LABEL[field]}
                    <SupplementInput
                      field={field}
                      value={supplementValues[field] ?? ""}
                      icd10Codes={icd10Codes}
                      onChange={(value) =>
                        setSupplementValues((prev) => ({
                          ...prev,
                          [field]: value,
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
              <button
                type="submit"
                className="mt-3 min-h-11 rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-800"
              >
                Simpan Data Susulan
              </button>
            </form>
          ) : null}

          {supplementMessage ? (
            <p className="mt-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800">
              {supplementMessage}
            </p>
          ) : null}
          <ErrorAlert message={detailError} />

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase text-slate-500">
              Riwayat status
            </p>
            <ol className="mt-1 space-y-1 text-sm">
              {detail.status_history.map((event) => (
                <li key={event.id} className="flex flex-wrap gap-2 text-slate-600">
                  <span className="font-mono text-xs">
                    {new Date(event.received_at_server).toLocaleString("id-ID")}
                  </span>
                  <span>
                    {event.from_status
                      ? STATUS_LABEL[event.from_status]
                      : "(baru)"}{" "}
                    → <strong>{STATUS_LABEL[event.to_status]}</strong>
                  </span>
                  {event.actor_role ? (
                    <span className="text-xs text-slate-400">{event.actor_role}</span>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>

          <div className="mt-4">
            <p className="text-xs font-semibold uppercase text-slate-500">
              Ringkasan klinis tersimpan
            </p>
            {detail.clinical_summaries.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada ringkasan klinis.</p>
            ) : (
              <ul className="mt-1 space-y-1 text-sm text-slate-700">
                {detail.clinical_summaries.map((summary) => (
                  <li key={summary.id}>
                    {summary.summary}
                    {summary.icd10_code ? ` (${summary.icd10_code})` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
