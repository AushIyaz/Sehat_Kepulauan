import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import {
  MINIMUM_DATASET,
  checkMinimumDataset,
  createPatientSchema,
  createReferralSchema,
  type AuthUser,
  type Facility,
  type Icd10Code,
  type MatchCheckRequest,
  type MatchCheckResponse,
  type PatientDetail,
  type PatientSummary,
  type ReferralDetail,
  type Village,
} from "@sehatkepulauan/shared";
import {
  authClient,
  secureRandomId,
  type AuthClient,
} from "../../lib/api";
import { fetchMaster } from "../../lib/masterCache";
import { localMatchPatients } from "../../lib/localMatch";
import { refreshQueueCounts } from "../../lib/network.store";
import {
  cachePatient,
  cacheReferral,
  enqueueMutation,
} from "../../lib/sync-engine";
import { pesanGalat } from "../../lib/pesan";
import type { AppRouteId } from "../../routes/routes";
import { Card, ErrorAlert, Field } from "../../components/ui";

type ApiLike = Pick<AuthClient, "request">;

interface FormValues {
  full_name: string;
  nik: string;
  contact: string;
  birth_date: string;
  age_years: string;
  sex: "" | "L" | "P";
  village_code: string;
  to_facility_code: string;
  urgency: "RUTIN" | "MENDESAK";
  chief_complaint: string;
  working_diagnosis: string;
  icd10_code: string;
  vital_signs: string;
  treatments_given: string;
  referral_reason: string;
}

const INITIAL_VALUES: FormValues = {
  full_name: "",
  nik: "",
  contact: "",
  birth_date: "",
  age_years: "",
  sex: "",
  village_code: "",
  to_facility_code: "",
  urgency: "RUTIN",
  chief_complaint: "",
  working_diagnosis: "",
  icd10_code: "",
  vital_signs: "",
  treatments_given: "",
  referral_reason: "",
};

const INPUT_CLASS =
  "mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

function issueMap(error: {
  issues: { path: (string | number)[]; message: string }[];
}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

function text(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Registrasi pasien + deteksi duplikat + form rujukan 12 elemen.
 * Validasi inline TIDAK mereset field lain; darurat F4 hanya mengosongkan
 * elemen non-vital yang memang boleh menyusul.
 */
export function ReferralFormScreen({
  user,
  onNavigate,
  api = authClient,
}: {
  user: AuthUser;
  onNavigate: (route: AppRouteId) => void;
  api?: ApiLike;
}) {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [emergency, setEmergency] = useState(false);
  const [tempId, setTempId] = useState(false);
  const [master, setMaster] = useState<{
    facilities: Facility[];
    villages: Village[];
    icd10: Icd10Code[];
  }>({ facilities: [], villages: [], icd10: [] });
  const [masterError, setMasterError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<PatientSummary[] | null>(null);
  const [selectedPatient, setSelectedPatient] = useState<PatientSummary | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<ReferralDetail | null>(null);
  const [offlineSaved, setOfflineSaved] = useState<{ referralId: string } | null>(
    null,
  );

  const patientIdRef = useRef(secureRandomId());
  const referralIdRef = useRef(secureRandomId());
  const patientKeyRef = useRef<string | null>(null);
  const referralKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetchMaster<Facility>("facilities"),
      fetchMaster<Village>("villages"),
      fetchMaster<Icd10Code>("icd10"),
    ])
      .then(([facilities, villages, icd10]) => {
        if (!cancelled) setMaster({ facilities, villages, icd10 });
      })
      .catch((err: unknown) => {
        if (!cancelled) setMasterError(pesanGalat(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const fromFacility = master.facilities.find((f) => f.id === user.facility_id);
  const rsFacilities = master.facilities.filter(
    (f) => f.facility_type === "RS" && f.is_active,
  );

  function setValue<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function identityPayload() {
    const age = values.age_years.trim() ? Number(values.age_years) : undefined;
    return {
      full_name: values.full_name.trim(),
      ...(text(values.nik) ? { nik: values.nik.trim() } : {}),
      ...(values.birth_date ? { birth_date: values.birth_date } : {}),
      ...(age !== undefined && !Number.isNaN(age) ? { age_years: age } : {}),
      ...(values.sex ? { sex: values.sex } : {}),
      ...(values.village_code ? { village_code: values.village_code } : {}),
    };
  }

  async function checkDuplicates(): Promise<void> {
    if (values.full_name.trim().length < 2) return;
    if (!values.nik && !values.birth_date && !values.age_years) return;
    setChecking(true);
    setError(null);
    try {
      const payload = identityPayload() as MatchCheckRequest;
      const candidates = navigator.onLine
        ? (
            await api.request<MatchCheckResponse>("/patients/match-check", {
              method: "POST",
              body: payload,
            })
          ).candidates
        : await localMatchPatients(payload);
      setCandidates(candidates);
    } catch (err) {
      // Jaringan putus di tengah jalan: fallback ke cache pasien terenkripsi.
      if (err instanceof TypeError) {
        try {
          setCandidates(await localMatchPatients(identityPayload() as MatchCheckRequest));
          return;
        } catch {
          // lanjut ke pesan galat di bawah
        }
      }
      setError(pesanGalat(err));
    } finally {
      setChecking(false);
    }
  }

  function useCandidate(candidate: PatientSummary) {
    setSelectedPatient(candidate);
    setValues((prev) => ({
      ...prev,
      full_name: candidate.full_name ?? prev.full_name,
      age_years:
        candidate.age_years !== null ? String(candidate.age_years) : prev.age_years,
      sex: candidate.sex ?? prev.sex,
      village_code: candidate.village_code ?? prev.village_code,
    }));
    setCandidates(null);
  }

  function toggleEmergency() {
    const next = !emergency;
    setEmergency(next);
    if (next) setValues((prev) => ({ ...prev, urgency: "RUTIN" }));
  }

  function cachedPatientPayload(patientId: string, age: number | undefined) {
    const now = new Date().toISOString();
    return {
      id: patientId,
      synthetic_code: `SYN-LOKAL-${patientId.slice(0, 8).toUpperCase()}`,
      full_name: values.full_name.trim(),
      ...(text(values.nik) ? { nik: values.nik.trim() } : {}),
      ...(text(values.contact) ? { contact: values.contact.trim() } : {}),
      ...(values.birth_date ? { birth_date: values.birth_date } : {}),
      ...(age !== undefined && !Number.isNaN(age) ? { age_years: age } : {}),
      ...(values.sex ? { sex: values.sex } : {}),
      ...(values.village_code ? { village_code: values.village_code } : {}),
      is_temp_id: tempId,
      origin_facility_code: fromFacility?.code ?? null,
      created_at: now,
      updated_at: now,
    };
  }

  /**
   * Fallback offline/koneksi putus: simpan pasien + rujukan TERENKRIPSI ke
   * IndexedDB dan masukkan ke `sync_queue` dengan UUID klien yang sama.
   */
  async function saveOfflineFromState(): Promise<void> {
    try {
      const age = values.age_years.trim() ? Number(values.age_years) : undefined;
      const patientId = selectedPatient?.id ?? patientIdRef.current;

      if (!selectedPatient) {
        const patientPayload = {
          patient_id: patientId,
          full_name: values.full_name.trim(),
          ...(text(values.nik) ? { nik: values.nik.trim() } : {}),
          ...(text(values.contact) ? { contact: values.contact.trim() } : {}),
          ...(values.birth_date ? { birth_date: values.birth_date } : {}),
          ...(age !== undefined && !Number.isNaN(age) ? { age_years: age } : {}),
          ...(values.sex ? { sex: values.sex } : {}),
          ...(values.village_code ? { village_code: values.village_code } : {}),
          temp_id_flag: tempId,
          decision_at_device: new Date().toISOString(),
        };
        const parsed = createPatientSchema.safeParse(patientPayload);
        if (!parsed.success) {
          setErrors(issueMap(parsed.error));
          return;
        }
        patientKeyRef.current ??= secureRandomId();
        await cachePatient(
          patientId,
          cachedPatientPayload(patientId, age) as unknown as Record<string, unknown>,
        );
        await enqueueMutation({
          entityType: "PATIENT",
          entityId: patientId,
          operation: "CREATE",
          payload: parsed.data as Record<string, unknown>,
          decisionAtDevice: parsed.data.decision_at_device,
          idempotencyKey: patientKeyRef.current,
        });
      }

      const referralPayload = {
        referral_id: referralIdRef.current,
        patient_id: patientId,
        from_facility_code: fromFacility?.code,
        to_facility_code: values.to_facility_code,
        urgency: emergency ? "GAWAT_DARURAT" : values.urgency,
        is_emergency_override: emergency,
        ...(age !== undefined && !Number.isNaN(age) ? { age_years: age } : {}),
        ...(values.sex ? { sex: values.sex } : {}),
        ...(text(values.chief_complaint)
          ? { chief_complaint: values.chief_complaint.trim() }
          : {}),
        ...(text(values.working_diagnosis)
          ? { working_diagnosis: values.working_diagnosis.trim() }
          : {}),
        ...(text(values.icd10_code) ? { icd10_code: values.icd10_code } : {}),
        ...(text(values.vital_signs) ? { vital_signs: values.vital_signs.trim() } : {}),
        ...(text(values.treatments_given)
          ? { treatments_given: values.treatments_given.trim() }
          : {}),
        ...(text(values.referral_reason)
          ? { referral_reason: values.referral_reason.trim() }
          : {}),
        decision_at_device: new Date().toISOString(),
      };
      const parsedReferral = createReferralSchema.safeParse(referralPayload);
      if (!parsedReferral.success) {
        setErrors(issueMap(parsedReferral.error));
        return;
      }
      referralKeyRef.current ??= secureRandomId();
      await cacheReferral(
        referralIdRef.current,
        {
          referralCode: `LOKAL-${referralIdRef.current.slice(0, 8).toUpperCase()}`,
          status: "PENDING_SYNC",
          urgency: parsedReferral.data.urgency,
        },
        parsedReferral.data as unknown as Record<string, unknown>,
      );
      await enqueueMutation({
        entityType: "REFERRAL",
        entityId: referralIdRef.current,
        operation: "CREATE",
        payload: parsedReferral.data as unknown as Record<string, unknown>,
        decisionAtDevice: parsedReferral.data.decision_at_device,
        idempotencyKey: referralKeyRef.current,
      });
      await refreshQueueCounts();
      setOfflineSaved({ referralId: referralIdRef.current });
    } catch (err) {
      setError(`Gagal menyimpan lokal: ${pesanGalat(err)}`);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setErrors({});
    if (!fromFacility) {
      setError("Akun belum terhubung ke fasilitas; hubungi DINKES.");
      return;
    }
    setSubmitting(true);
    try {
      let patientId = selectedPatient?.id ?? null;
      const age = values.age_years.trim() ? Number(values.age_years) : undefined;

      if (!patientId) {
        const patientPayload = {
          patient_id: patientIdRef.current,
          full_name: values.full_name.trim(),
          ...(text(values.nik) ? { nik: values.nik.trim() } : {}),
          ...(text(values.contact) ? { contact: values.contact.trim() } : {}),
          ...(values.birth_date ? { birth_date: values.birth_date } : {}),
          ...(age !== undefined && !Number.isNaN(age) ? { age_years: age } : {}),
          ...(values.sex ? { sex: values.sex } : {}),
          ...(values.village_code ? { village_code: values.village_code } : {}),
          temp_id_flag: tempId,
          decision_at_device: new Date().toISOString(),
        };
        const parsed = createPatientSchema.safeParse(patientPayload);
        if (!parsed.success) {
          setErrors(issueMap(parsed.error));
          return;
        }
        patientKeyRef.current ??= secureRandomId();
        const patient = await api.request<PatientDetail>("/patients", {
          method: "POST",
          body: parsed.data,
          idempotencyKey: patientKeyRef.current,
        });
        patientId = patient.id;
        setSelectedPatient(patient);
      }

      const referralPayload = {
        referral_id: referralIdRef.current,
        patient_id: patientId,
        from_facility_code: fromFacility.code,
        to_facility_code: values.to_facility_code,
        urgency: emergency ? "GAWAT_DARURAT" : values.urgency,
        is_emergency_override: emergency,
        ...(age !== undefined && !Number.isNaN(age) ? { age_years: age } : {}),
        ...(values.sex ? { sex: values.sex } : {}),
        ...(text(values.chief_complaint)
          ? { chief_complaint: values.chief_complaint.trim() }
          : {}),
        ...(text(values.working_diagnosis)
          ? { working_diagnosis: values.working_diagnosis.trim() }
          : {}),
        ...(text(values.icd10_code) ? { icd10_code: values.icd10_code } : {}),
        ...(text(values.vital_signs) ? { vital_signs: values.vital_signs.trim() } : {}),
        ...(text(values.treatments_given)
          ? { treatments_given: values.treatments_given.trim() }
          : {}),
        ...(text(values.referral_reason)
          ? { referral_reason: values.referral_reason.trim() }
          : {}),
        decision_at_device: new Date().toISOString(),
      };

      // Validasi 12 elemen inline: petakan elemen kurang ke field pertama.
      const missing = checkMinimumDataset(
        referralPayload as unknown as Record<string, unknown>,
        emergency ? "GAWAT_DARURAT" : "RUTIN",
      );
      if (missing.length > 0 && !emergency) {
        const mapped: Record<string, string> = {};
        for (const issue of missing) {
          const element = MINIMUM_DATASET.find((e) => e.kode === issue.kode);
          const field = element?.fields[0];
          if (field) mapped[field] ??= issue.message;
        }
        setErrors(mapped);
        return;
      }

      const parsed = createReferralSchema.safeParse(referralPayload);
      if (!parsed.success) {
        setErrors(issueMap(parsed.error));
        return;
      }
      referralKeyRef.current ??= secureRandomId();
      const referral = await api.request<ReferralDetail>("/referrals", {
        method: "POST",
        body: parsed.data,
        idempotencyKey: referralKeyRef.current,
      });
      setCreated(referral);
      patientKeyRef.current = null;
      referralKeyRef.current = null;
    } catch (err) {
      // Offline atau koneksi putus: simpan ke antrean lokal, jangan buang input.
      if (err instanceof TypeError) {
        await saveOfflineFromState();
      } else {
        setError(pesanGalat(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setCreated(null);
    setOfflineSaved(null);
    setValues(INITIAL_VALUES);
    setErrors({});
    setSelectedPatient(null);
    setCandidates(null);
    setEmergency(false);
    setTempId(false);
    patientIdRef.current = secureRandomId();
    referralIdRef.current = secureRandomId();
    patientKeyRef.current = null;
    referralKeyRef.current = null;
  }

  const canCheckDuplicates =
    values.full_name.trim().length >= 2 &&
    Boolean(values.nik || values.birth_date || values.age_years);

  if (offlineSaved) {
    return (
      <Card
        title="Tersimpan Lokal"
        description="Data terenkripsi di perangkat dan menunggu jaringan."
      >
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-amber-900">
          <CheckCircle2 aria-hidden size={22} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">
              Tersimpan Lokal — Menunggu Jaringan
            </p>
            <p className="text-sm">
              Rujukan lokal {offlineSaved.referralId.slice(0, 8).toUpperCase()} masuk
              antrean sinkronisasi. Data akan dikirim otomatis saat online dan tidak
              hilang bila halaman dimuat ulang.
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={resetForm}
            className="min-h-11 rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white hover:bg-teal-800"
          >
            Buat Rujukan Lain
          </button>
          <button
            type="button"
            onClick={() => onNavigate("puskesmas-home")}
            className="min-h-11 rounded-xl border border-slate-300 px-4 py-3 font-semibold text-slate-700 hover:bg-slate-50"
          >
            Kembali ke Beranda
          </button>
        </div>
      </Card>
    );
  }

  if (created) {
    return (
      <Card
        title="Rujukan berhasil dibuat"
        description="Rujukan terkirim ke antrean RS tujuan."
      >
        <div className="mt-4 flex items-start gap-3 rounded-xl bg-teal-50 p-4 text-teal-800">
          <CheckCircle2 aria-hidden size={22} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">{created.referral_code}</p>
            <p className="text-sm">
              Status: {created.status}.{" "}
              {created.is_emergency_override
                ? "Mode darurat aktif — lengkapi data susulan di pelacak."
                : "Data 12 elemen lengkap."}
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate("puskesmas-tracker")}
            className="min-h-11 rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white hover:bg-teal-800"
          >
            Lihat di Pelacak
          </button>
          <button
            type="button"
            onClick={resetForm}
            className="min-h-11 rounded-xl border border-slate-300 px-4 py-3 font-semibold text-slate-700 hover:bg-slate-50"
          >
            Buat Rujukan Lain
          </button>
        </div>
      </Card>
    );
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      <Card
        title="Identitas Pasien"
        description="Deteksi duplikat otomatis sebelum membuat rekam baru."
      >
        <ErrorAlert message={masterError} />
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Nama lengkap" error={errors.full_name}>
            <input
              data-testid="patient-name"
              className={`${INPUT_CLASS} ${errors.full_name ? "border-rose-500" : ""}`}
              value={values.full_name}
              onChange={(e) => setValue("full_name", e.target.value)}
              onBlur={() => void checkDuplicates()}
              required
            />
          </Field>
          <Field
            label="NIK (opsional)"
            error={errors.nik}
            hint={tempId ? "Dinonaktifkan untuk ID sementara." : "16 digit, disimpan terenkripsi."}
          >
            <input
              className={`${INPUT_CLASS} ${errors.nik ? "border-rose-500" : ""}`}
              value={values.nik}
              inputMode="numeric"
              maxLength={16}
              disabled={tempId}
              onChange={(e) => setValue("nik", e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Field label="Kontak (opsional)" error={errors.contact}>
            <input
              className={INPUT_CLASS}
              value={values.contact}
              onChange={(e) => setValue("contact", e.target.value)}
            />
          </Field>
          <Field label="Tanggal lahir" error={errors.birth_date}>
            <input
              type="date"
              className={INPUT_CLASS}
              value={values.birth_date}
              onChange={(e) => setValue("birth_date", e.target.value)}
            />
          </Field>
          <Field label="Perkiraan usia (tahun)" error={errors.age_years}>
            <input
              type="number"
              min={0}
              max={130}
              className={INPUT_CLASS}
              value={values.age_years}
              onChange={(e) => setValue("age_years", e.target.value)}
            />
          </Field>
          <Field label="Jenis kelamin" error={errors.sex}>
            <select
              className={INPUT_CLASS}
              value={values.sex}
              onChange={(e) => setValue("sex", e.target.value as FormValues["sex"])}
            >
              <option value="">Pilih…</option>
              <option value="L">Laki-laki</option>
              <option value="P">Perempuan</option>
            </select>
          </Field>
          <Field label="Desa" error={errors.village_code}>
            <select
              data-testid="village-select"
              className={INPUT_CLASS}
              value={values.village_code}
              onChange={(e) => setValue("village_code", e.target.value)}
            >
              <option value="">Pilih desa…</option>
              {master.villages.map((v) => (
                <option key={v.id} value={v.code}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
          <label className="mt-6 flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={tempId}
              onChange={(e) => {
                setTempId(e.target.checked);
                if (e.target.checked) setValue("nik", "");
              }}
            />
            ID sementara (tanpa NIK) — untuk kasus gawat darurat
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void checkDuplicates()}
            disabled={checking || !canCheckDuplicates}
            title={
              canCheckDuplicates
                ? "Periksa kandidat pasien mirip"
                : "Isi nama lengkap + NIK atau tanggal lahir/usia terlebih dahulu."
            }
            className="min-h-11 rounded-lg border border-amber-300 px-3 py-2 text-sm text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Search aria-hidden size={16} className="mr-1 inline" />
            {checking ? "Memeriksa…" : "Periksa Duplikat"}
          </button>
          {!canCheckDuplicates ? (
            <p className="text-xs text-slate-500">
              Isi nama lengkap + NIK atau tanggal lahir/usia untuk memeriksa duplikat.
            </p>
          ) : null}
          {selectedPatient ? (
            <span className="inline-flex items-center gap-2 rounded-full bg-teal-50 px-3 py-1 text-sm text-teal-800">
              <UserCheck aria-hidden size={14} />
              Memakai pasien {selectedPatient.synthetic_code}
              <button
                type="button"
                aria-label="Lepas pilihan pasien"
                onClick={() => setSelectedPatient(null)}
              >
                <X aria-hidden size={14} />
              </button>
            </span>
          ) : null}
        </div>

        {candidates ? (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-center gap-2">
              <p className="mr-auto text-sm font-semibold text-amber-900">
                Kandidat mirip ({candidates.length})
              </p>
              <button type="button" onClick={() => setCandidates(null)} aria-label="Tutup kandidat">
                <X aria-hidden size={16} />
              </button>
            </div>
            {candidates.length === 0 ? (
              <p className="mt-2 text-sm text-amber-800">
                Tidak ada kandidat mirip. Lanjutkan membuat pasien baru.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {candidates.map((candidate) => (
                  <li
                    key={candidate.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-2 text-sm"
                  >
                    <div className="mr-auto">
                      <p className="font-medium text-slate-800">
                        {candidate.full_name ?? "(tanpa nama)"}
                      </p>
                      <p className="text-xs text-slate-500">
                        {candidate.age_years ?? "?"} th · {candidate.sex ?? "?"} ·{" "}
                        {candidate.village_code ?? "desa ?"} · NIK{" "}
                        {candidate.nik_masked ?? "—"} · skor{" "}
                        {candidate.match_score !== undefined
                          ? `${Math.round(candidate.match_score * 100)}%`
                          : "?"}
                      </p>
                      {candidate.match_reasons?.length ? (
                        <p className="text-xs text-amber-700">
                          {candidate.match_reasons.join(", ")}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => useCandidate(candidate)}
                      className="min-h-11 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      Gunakan pasien ini
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => {
                setCandidates(null);
                setSelectedPatient(null);
              }}
              className="mt-2 text-sm font-medium text-amber-900 underline"
            >
              Tetap buat pasien baru
            </button>
          </div>
        ) : null}
      </Card>

      <Card
        title="Data Rujukan"
        description="12 elemen minimum; mode darurat boleh menyusul."
      >
        <button
          type="button"
          data-testid="emergency-toggle"
          aria-pressed={emergency}
          onClick={toggleEmergency}
          className={`mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-sm font-bold ${
            emergency
              ? "border-rose-700 bg-rose-600 text-white"
              : "border-rose-300 bg-rose-50 text-rose-700"
          }`}
        >
          <AlertTriangle aria-hidden size={18} />
          GAWAT DARURAT — KIRIM DULU, DATA MENYUSUL
        </button>
        {emergency ? (
          <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
            Mode darurat aktif: elemen non-vital boleh kosong dan WAJIB
            dilengkapi lewat Pelacak. RS tidak dapat menolak rujukan darurat.
          </p>
        ) : null}

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="RS tujuan" error={errors.to_facility_code}>
            <select
              data-testid="rs-select"
              className={INPUT_CLASS}
              value={values.to_facility_code}
              onChange={(e) => setValue("to_facility_code", e.target.value)}
            >
              <option value="">Pilih RS…</option>
              {rsFacilities.map((f) => (
                <option key={f.id} value={f.code}>
                  {f.name} ({f.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Urgensi" error={errors.urgency}>
            <select
              className={INPUT_CLASS}
              value={emergency ? "GAWAT_DARURAT" : values.urgency}
              disabled={emergency}
              onChange={(e) =>
                setValue("urgency", e.target.value as FormValues["urgency"])
              }
            >
              {emergency ? <option value="GAWAT_DARURAT">Gawat darurat</option> : null}
              <option value="RUTIN">Rutin</option>
              <option value="MENDESAK">Mendesak</option>
            </select>
          </Field>
          <Field label="Keluhan utama" error={errors.chief_complaint}>
            <textarea
              className={`${INPUT_CLASS} min-h-20`}
              value={values.chief_complaint}
              onChange={(e) => setValue("chief_complaint", e.target.value)}
            />
          </Field>
          <Field label="Diagnosis kerja" error={errors.working_diagnosis}>
            <input
              className={INPUT_CLASS}
              value={values.working_diagnosis}
              onChange={(e) => setValue("working_diagnosis", e.target.value)}
            />
          </Field>
          <Field label="Kode ICD-10" error={errors.icd10_code}>
            <select
              data-testid="icd10-select"
              className={INPUT_CLASS}
              value={values.icd10_code}
              onChange={(e) => setValue("icd10_code", e.target.value)}
            >
              <option value="">Pilih ICD-10…</option>
              {master.icd10.map((code) => (
                <option key={code.code} value={code.code}>
                  {code.code} — {code.description}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tanda vital" error={errors.vital_signs}>
            <input
              className={INPUT_CLASS}
              value={values.vital_signs}
              onChange={(e) => setValue("vital_signs", e.target.value)}
            />
          </Field>
          <Field label="Tindakan diberikan" error={errors.treatments_given}>
            <input
              className={INPUT_CLASS}
              value={values.treatments_given}
              onChange={(e) => setValue("treatments_given", e.target.value)}
            />
          </Field>
          <Field label="Alasan rujukan" error={errors.referral_reason}>
            <input
              className={INPUT_CLASS}
              value={values.referral_reason}
              onChange={(e) => setValue("referral_reason", e.target.value)}
            />
          </Field>
        </div>
        {errors.form ? (
          <p role="alert" className="mt-3 text-sm text-rose-600">
            {errors.form}
          </p>
        ) : null}
      </Card>

      <ErrorAlert message={error} />
      <button
        type="submit"
        data-testid="referral-submit"
        disabled={submitting}
        className="min-h-12 w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
      >
        {submitting ? "Mengirim…" : emergency ? "Kirim Darurat Sekarang" : "Kirim Rujukan"}
      </button>
    </form>
  );
}
