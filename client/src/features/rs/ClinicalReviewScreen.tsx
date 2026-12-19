import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Clock, RefreshCw, Sparkles } from "lucide-react";
import type {
  AuthUser,
  ClinicalSummary,
  ClinicalSummaryPrefill,
  FollowUp,
  Icd10Code,
  PatientDetail,
  ReferralDetail,
  ReferralSummary,
  ReferralStatus,
} from "@sehatkepulauan/shared";
import { authClient, secureRandomId } from "../../lib/api";
import { fetchMaster } from "../../lib/masterCache";
import {
  cacheClinicalSummary,
  cacheFollowUp,
  enqueueMutation,
  readCachedClinicalSummary,
  readCachedPatients,
  readCachedReferrals,
} from "../../lib/sync-engine";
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
  FOLLOW_UP_STATUS_LABEL,
  missingElementLabel,
  STATUS_LABEL,
} from "../../lib/referralLabels";

const NEXT_ACTION: Partial<Record<ReferralStatus, { status: ReferralStatus; label: string }>> = {
  SENT: { status: "CONFIRMED", label: "Konfirmasi / Terima" },
  CONFIRMED: { status: "IN_TRANSIT", label: "Mulai Transport (IN_TRANSIT)" },
  IN_TRANSIT: { status: "ARRIVED", label: "Tiba di RS (ARRIVED)" },
  ARRIVED: { status: "SERVED", label: "Selesai Dilayani (SERVED)" },
};

/** Bentuk ringkas dari cache terenkripsi saat offline (tanpa PII tambahan). */
function cachedSummary(item: Record<string, unknown>): ReferralSummary | null {
  if (typeof item.id !== "string" || typeof item.referral_code !== "string") {
    return null;
  }
  return {
    id: item.id,
    referral_code: item.referral_code,
    patient_id: String(item.patient_id ?? ""),
    from_facility_code: String(item.from_facility_code ?? "?"),
    to_facility_code: String(item.to_facility_code ?? "?"),
    status: (item.status ?? "SENT") as ReferralSummary["status"],
    urgency: (item.urgency ?? "RUTIN") as ReferralSummary["urgency"],
    is_emergency_override: Boolean(item.is_emergency_override),
    weather_code: (item.weather_code ?? "NORMAL") as ReferralSummary["weather_code"],
    chief_complaint: (item.chief_complaint as string | null) ?? null,
    working_diagnosis: (item.working_diagnosis as string | null) ?? null,
    icd10_code: (item.icd10_code as string | null) ?? null,
    clinical_completeness_pct: Number(item.clinical_completeness_pct ?? 0),
    missing_fields_count: Number(item.missing_fields_count ?? 0),
    decision_at_device: String(
      item.decision_at_device ?? new Date().toISOString(),
    ),
    received_at_server: (item.received_at_server as string | null) ?? null,
  };
}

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
  const [icd10Codes, setIcd10Codes] = useState<Icd10Code[]>([]);
  const [summary, setSummary] = useState<ClinicalSummary | null>(null);
  const [prefill, setPrefill] = useState<ClinicalSummaryPrefill | null>(null);
  const [summaryForm, setSummaryForm] = useState({
    summary: "",
    icd10_code: "",
    chief_complaint: "",
    working_diagnosis: "",
    vital_signs: "",
    treatments_given: "",
  });
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryMessage, setSummaryMessage] = useState<string | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [followUpForm, setFollowUpForm] = useState({
    instructions: "",
    medication_plan: "",
    control_date: "",
  });
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [followUpMessage, setFollowUpMessage] = useState<string | null>(null);
  const [followUpBusy, setFollowUpBusy] = useState(false);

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
      // Offline: daftar dari cache terenkripsi agar tetap bisa dibuka.
      if (err instanceof TypeError || !navigator.onLine) {
        const cached = await readCachedReferrals<Record<string, unknown>>().catch(
          () => [],
        );
        setRows(
          cached
            .map(cachedSummary)
            .filter((row): row is ReferralSummary => row !== null)
            .filter(
              (row) => !["REJECTED", "CANCELLED", "SERVED"].includes(row.status),
            ),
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
    void fetchMaster<Icd10Code>("icd10")
      .then(setIcd10Codes)
      .catch(() => undefined);
  }, [load]);

  function fillSummaryForm(data: ReferralDetail, existing: ClinicalSummary | null) {
    setSummary(existing);
    setSummaryForm({
      summary: existing?.summary ?? "",
      icd10_code: existing?.icd10_code ?? data.icd10_code ?? "",
      chief_complaint:
        existing?.structured?.chief_complaint ?? data.chief_complaint ?? "",
      working_diagnosis:
        existing?.structured?.working_diagnosis ?? data.working_diagnosis ?? "",
      vital_signs: existing?.structured?.vital_signs ?? data.vital_signs ?? "",
      treatments_given:
        existing?.structured?.treatments_given ?? data.treatments_given ?? "",
    });
  }

  async function open(id: string) {
    setError(null);
    setPatient(null);
    setPrefill(null);
    setSummaryMessage(null);
    setFollowUpMessage(null);
    try {
      const data = await authClient.request<ReferralDetail>(`/referrals/${id}`);
      setDetail(data);
      const existing = await authClient
        .request<ClinicalSummary | null>(`/referrals/${id}/clinical-summary`)
        .catch(() => null);
      fillSummaryForm(data, existing);
      try {
        setPatient(
          await authClient.request<PatientDetail>(`/patients/${data.patient_id}`),
        );
      } catch {
        // Ringkasan pasien opsional; rujukan tetap tampil.
      }
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        // Mode offline: pakai cache rujukan/pasien/ringkasan terenkripsi.
        const cached = await readCachedReferrals<Record<string, unknown>>().catch(
          () => [],
        );
        const found = cached.find((row) => row.id === id);
        if (!found) {
          setError("Data rujukan tidak tersedia offline di perangkat ini.");
          return;
        }
        const data = found as unknown as ReferralDetail;
        setDetail(data);
        const existing = await readCachedClinicalSummary(id).catch(() => null);
        fillSummaryForm(data, existing);
        const patients = await readCachedPatients<Record<string, unknown>>().catch(
          () => [],
        );
        const cachedPatient = patients.find((row) => row.id === data.patient_id);
        if (cachedPatient) {
          setPatient(cachedPatient as unknown as PatientDetail);
        }
      } else {
        setError(pesanGalat(err));
      }
    }
  }

  function applyPrefill(data: ClinicalSummaryPrefill) {
    setSummaryForm((prev) => ({
      ...prev,
      // Isi hanya field kosong: jangan menimpa ketikan pengguna.
      summary: prev.summary.trim() ? prev.summary : data.summary,
      icd10_code: prev.icd10_code || (data.icd10_code ?? ""),
      chief_complaint: prev.chief_complaint.trim()
        ? prev.chief_complaint
        : (data.structured.chief_complaint ?? ""),
      working_diagnosis: prev.working_diagnosis.trim()
        ? prev.working_diagnosis
        : (data.structured.working_diagnosis ?? ""),
      vital_signs: prev.vital_signs.trim()
        ? prev.vital_signs
        : (data.structured.vital_signs ?? ""),
      treatments_given: prev.treatments_given.trim()
        ? prev.treatments_given
        : (data.structured.treatments_given ?? ""),
    }));
  }

  async function runPrefill() {
    if (!detail) return;
    setSummaryError(null);
    const localPrefill = (): ClinicalSummaryPrefill => {
      const structured = {
        ...(detail.chief_complaint
          ? { chief_complaint: detail.chief_complaint }
          : {}),
        ...(detail.working_diagnosis
          ? { working_diagnosis: detail.working_diagnosis }
          : {}),
        ...(detail.vital_signs ? { vital_signs: detail.vital_signs } : {}),
        ...(detail.treatments_given
          ? { treatments_given: detail.treatments_given }
          : {}),
      };
      const parts = [
        patient?.age_years != null || patient?.sex
          ? `Demografi: ${patient?.age_years ?? "?"} tahun, ${patient?.sex ?? "?"}.`
          : null,
        detail.chief_complaint ? `Keluhan utama: ${detail.chief_complaint}.` : null,
        detail.working_diagnosis
          ? `Diagnosis kerja: ${detail.working_diagnosis}.`
          : null,
        detail.icd10_code ? `ICD-10: ${detail.icd10_code}.` : null,
        detail.vital_signs ? `Tanda vital: ${detail.vital_signs}.` : null,
        detail.treatments_given ? `Tindakan awal: ${detail.treatments_given}.` : null,
        detail.referral_reason ? `Alasan rujukan: ${detail.referral_reason}.` : null,
      ].filter((part): part is string => part !== null);
      return {
        summary: parts.join("\n"),
        icd10_code: detail.icd10_code,
        structured,
        sources: [
          "data_rujukan_lokal",
          ...(patient ? ["demografi_pasien_lokal"] : []),
        ],
        prefill_at: new Date().toISOString(),
      };
    };

    try {
      if (!navigator.onLine) throw new TypeError("offline");
      const data = await authClient.request<ClinicalSummaryPrefill>(
        `/referrals/${detail.id}/clinical-summary/prefill`,
      );
      setPrefill(data);
      applyPrefill(data);
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        const data = localPrefill();
        setPrefill(data);
        applyPrefill(data);
      } else {
        setSummaryError(pesanGalat(err));
      }
    }
  }

  async function saveSummary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    setSummaryBusy(true);
    setSummaryError(null);
    setSummaryMessage(null);
    const structured = {
      ...(summaryForm.chief_complaint.trim()
        ? { chief_complaint: summaryForm.chief_complaint.trim() }
        : {}),
      ...(summaryForm.working_diagnosis.trim()
        ? { working_diagnosis: summaryForm.working_diagnosis.trim() }
        : {}),
      ...(summaryForm.vital_signs.trim()
        ? { vital_signs: summaryForm.vital_signs.trim() }
        : {}),
      ...(summaryForm.treatments_given.trim()
        ? { treatments_given: summaryForm.treatments_given.trim() }
        : {}),
    };
    const body = {
      summary: summaryForm.summary.trim(),
      ...(summaryForm.icd10_code ? { icd10_code: summaryForm.icd10_code } : {}),
      ...(Object.keys(structured).length > 0 ? { structured } : {}),
      ...(summary ? { base_version: summary.version } : {}),
      decision_at_device: new Date().toISOString(),
    };
    if (!body.summary) {
      setSummaryError("Ringkasan klinis wajib diisi.");
      setSummaryBusy(false);
      return;
    }
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      const saved = await authClient.request<ClinicalSummary>(
        `/referrals/${detail.id}/clinical-summary`,
        { method: "PUT", body },
      );
      setSummary(saved);
      setSummaryMessage(`Ringkasan tersimpan (versi ${saved.version}).`);
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        await enqueueMutation({
          entityType: "CLINICAL_SUMMARY",
          entityId: detail.id,
          operation: summary ? "UPDATE" : "CREATE",
          payload: body,
          decisionAtDevice: body.decision_at_device,
        });
        const optimistic: ClinicalSummary = {
          id: summary?.id ?? secureRandomId(),
          referral_id: detail.id,
          author_user_id: user.id,
          summary: body.summary,
          icd10_code: body.icd10_code ?? summary?.icd10_code ?? null,
          structured: body.structured ?? summary?.structured ?? null,
          version: (summary?.version ?? 0) + 1,
          decision_at_device: body.decision_at_device,
          received_at_server: null,
          created_at: summary?.created_at ?? new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        setSummary(optimistic);
        await cacheClinicalSummary(detail.id, optimistic).catch(() => undefined);
        setSummaryMessage("Tersimpan lokal — menunggu jaringan.");
      } else {
        setSummaryError(pesanGalat(err));
      }
    } finally {
      setSummaryBusy(false);
    }
  }

  async function saveFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || detail.status !== "SERVED") return;
    setFollowUpBusy(true);
    setFollowUpError(null);
    setFollowUpMessage(null);
    const followUpId = secureRandomId();
    const body = {
      follow_up_id: followUpId,
      instructions: followUpForm.instructions.trim(),
      ...(followUpForm.medication_plan.trim()
        ? { medication_plan: followUpForm.medication_plan.trim() }
        : {}),
      ...(followUpForm.control_date
        ? { control_date: followUpForm.control_date }
        : {}),
      decision_at_device: new Date().toISOString(),
    };
    if (!body.instructions) {
      setFollowUpError("Instruksi pasca-rawat wajib diisi.");
      setFollowUpBusy(false);
      return;
    }
    try {
      if (!navigator.onLine) throw new TypeError("offline");
      await authClient.request<FollowUp>(`/referrals/${detail.id}/follow-ups`, {
        method: "POST",
        body,
      });
      setFollowUpForm({ instructions: "", medication_plan: "", control_date: "" });
      setFollowUpMessage("Rujuk balik tersimpan; tugas 14 hari dikirim ke Puskesmas asal.");
      setDetail(await authClient.request<ReferralDetail>(`/referrals/${detail.id}`));
    } catch (err) {
      if (err instanceof TypeError || !navigator.onLine) {
        await enqueueMutation({
          entityType: "FOLLOW_UP",
          entityId: detail.id,
          operation: "CREATE",
          payload: body,
          decisionAtDevice: body.decision_at_device,
        });
        const now = new Date().toISOString();
        const optimistic: FollowUp = {
          id: followUpId,
          referral_id: detail.id,
          referral_code: detail.referral_code,
          facility_id: detail.from_facility_id,
          facility_code: detail.from_facility_code,
          status: "DIPESAN",
          due_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          scheduled_date: null,
          control_date: body.control_date ?? null,
          instructions: body.instructions,
          medication_plan: body.medication_plan ?? null,
          notes: null,
          source: "SERVED",
          decision_at_device: body.decision_at_device,
          received_at_server: null,
          completed_at: null,
          completed_decision_at_device: null,
          created_at: now,
          updated_at: now,
        };
        await cacheFollowUp(optimistic).catch(() => undefined);
        setDetail((prev) =>
          prev ? { ...prev, follow_ups: [...prev.follow_ups, optimistic] } : prev,
        );
        setFollowUpMessage("Tersimpan lokal — menunggu jaringan.");
      } else {
        setFollowUpError(pesanGalat(err));
      }
    } finally {
      setFollowUpBusy(false);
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

          <section className="mt-4 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-sm font-semibold text-teal-900">
                Ringkasan Klinis RS (F5)
              </p>
              <button
                type="button"
                onClick={() => void runPrefill()}
                className="flex min-h-11 items-center gap-2 rounded-lg border border-teal-300 px-3 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100"
              >
                <Sparkles aria-hidden size={16} />
                Prefill Otomatis
              </button>
            </div>
            {prefill ? (
              <p className="mt-1 text-xs text-teal-700">
                Prefill dari: {prefill.sources.join(", ")} ·{" "}
                {new Date(prefill.prefill_at).toLocaleString("id-ID")}
              </p>
            ) : null}
            <form className="mt-2 space-y-2" onSubmit={saveSummary}>
              <label className="block text-sm font-medium text-slate-700">
                Ringkasan klinis
                <textarea
                  data-testid="summary-text"
                  className="mt-1 block min-h-20 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  value={summaryForm.summary}
                  onChange={(e) =>
                    setSummaryForm((prev) => ({ ...prev, summary: e.target.value }))
                  }
                />
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">
                  ICD-10
                  <select
                    className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                    value={summaryForm.icd10_code}
                    onChange={(e) =>
                      setSummaryForm((prev) => ({
                        ...prev,
                        icd10_code: e.target.value,
                      }))
                    }
                  >
                    <option value="">Pilih ICD-10…</option>
                    {icd10Codes.map((code) => (
                      <option key={code.code} value={code.code}>
                        {code.code} — {code.description}
                      </option>
                    ))}
                  </select>
                </label>
                {(
                  [
                    ["chief_complaint", "Keluhan utama"],
                    ["working_diagnosis", "Diagnosis kerja"],
                    ["vital_signs", "Tanda vital"],
                    ["treatments_given", "Tindakan"],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field} className="text-sm font-medium text-slate-700">
                    {label}
                    {field === "chief_complaint" ? (
                      <textarea
                        rows={3}
                        className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                        value={summaryForm[field]}
                        onChange={(e) =>
                          setSummaryForm((prev) => ({
                            ...prev,
                            [field]: e.target.value,
                          }))
                        }
                      />
                    ) : (
                      <input
                        className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                        value={summaryForm[field]}
                        onChange={(e) =>
                          setSummaryForm((prev) => ({
                            ...prev,
                            [field]: e.target.value,
                          }))
                        }
                      />
                    )}
                  </label>
                ))}
              </div>
              <ErrorAlert message={summaryError} />
              {summaryMessage ? (
                <p className="rounded-lg bg-teal-100 px-3 py-2 text-sm text-teal-800">
                  {summaryMessage}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto text-xs text-slate-500">
                  Versi tersimpan: {summary?.version ?? "belum ada"}
                  {summary ? ` · ${new Date(summary.updated_at).toLocaleString("id-ID")}` : ""}
                </p>
                <button
                  type="submit"
                  disabled={summaryBusy}
                  className="min-h-11 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {summaryBusy ? "Menyimpan…" : "Simpan Ringkasan"}
                </button>
              </div>
            </form>
          </section>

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

          <section className="mt-4 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
            <p className="text-sm font-semibold text-amber-900">
              Rujuk Balik &amp; Tindak Lanjut 14 Hari (F6)
            </p>
            {detail.follow_ups.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm text-amber-900">
                {detail.follow_ups.map((row) => (
                  <li key={row.id} className="rounded-lg bg-white p-2">
                    <span className="font-medium">
                      {row.referral_code ?? row.referral_id.slice(0, 8)}
                    </span>{" "}
                    · {FOLLOW_UP_STATUS_LABEL[row.status] ?? row.status} · jatuh
                    tempo {new Date(row.due_at).toLocaleDateString("id-ID")}
                    <p className="text-xs text-slate-600">{row.instructions}</p>
                    {row.medication_plan ? (
                      <p className="text-xs text-slate-500">Obat: {row.medication_plan}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-amber-800">Belum ada rujuk balik.</p>
            )}
            {detail.status === "SERVED" ? (
              <form className="mt-2 space-y-2" onSubmit={saveFollowUp}>
                <label className="block text-sm font-medium text-slate-700">
                  Instruksi pasca-rawat
                  <input
                    data-testid="followup-instructions"
                    className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    value={followUpForm.instructions}
                    onChange={(e) =>
                      setFollowUpForm((prev) => ({
                        ...prev,
                        instructions: e.target.value,
                      }))
                    }
                  />
                </label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="text-sm font-medium text-slate-700">
                    Obat / rencana
                    <input
                      className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      value={followUpForm.medication_plan}
                      onChange={(e) =>
                        setFollowUpForm((prev) => ({
                          ...prev,
                          medication_plan: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="text-sm font-medium text-slate-700">
                    Tanggal kontrol (opsional)
                    <input
                      type="date"
                      className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      value={followUpForm.control_date}
                      onChange={(e) =>
                        setFollowUpForm((prev) => ({
                          ...prev,
                          control_date: e.target.value,
                        }))
                      }
                    />
                  </label>
                </div>
                <ErrorAlert message={followUpError} />
                {followUpMessage ? (
                  <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
                    {followUpMessage}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={followUpBusy}
                  className="min-h-11 rounded-lg bg-amber-700 px-3 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  {followUpBusy ? "Menyimpan…" : "Simpan Rujuk Balik"}
                </button>
              </form>
            ) : (
              <p className="mt-2 text-sm text-amber-800">
                Selesaikan layanan (SERVED) untuk membuat rujuk balik.
              </p>
            )}
          </section>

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
