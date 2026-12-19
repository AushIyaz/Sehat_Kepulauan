import type {
  MatchCheckRequest,
  PatientSummary,
} from "@sehatkepulauan/shared";
import { readCachedPatients } from "./sync-engine";

/** Bentuk payload pasien yang dienkripsi di `patients_cache`. */
export interface CachedPatientPayload {
  id: string;
  synthetic_code: string;
  full_name: string;
  nik?: string;
  contact?: string;
  birth_date?: string;
  age_years?: number;
  sex?: "L" | "P";
  village_code?: string;
  is_temp_id: boolean;
  origin_facility_code?: string | null;
  created_at: string;
  updated_at: string;
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = prev[0] as number;
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = prev[j] as number;
      prev[j] = Math.min(
        (prev[j] as number) + 1,
        (prev[j - 1] as number) + 1,
        diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diagonal = temp;
    }
  }
  return prev[b.length] as number;
}

/** Kemiripan sederhana (token Jaccard + substring + Levenshtein) lokal. */
export function localNameSimilarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = new Set(na.split(" "));
  const tb = new Set(nb.split(" "));
  let intersection = 0;
  for (const token of ta) if (tb.has(token)) intersection += 1;
  const union = new Set([...ta, ...tb]).size;
  const jaccard = union === 0 ? 0 : intersection / union;
  const contains = na.includes(nb) || nb.includes(na) ? 0.9 : 0;
  const lev =
    1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
  return Math.max(jaccard, contains, lev);
}

function maskNik(nik: string): string {
  const clean = nik.replace(/\D/g, "");
  if (clean.length <= 6) return "*".repeat(clean.length);
  return `${clean.slice(0, 4)}${"*".repeat(clean.length - 6)}${clean.slice(-2)}`;
}

function maskContact(contact: string): string {
  if (contact.length <= 4) return "*".repeat(contact.length);
  return `${contact.slice(0, 4)}${"*".repeat(Math.max(2, contact.length - 6))}${contact.slice(-2)}`;
}

/**
 * Duplikat lokal terhadap `patients_cache` (terenkripsi) saat offline:
 * NIK sama ATAU nama mirip + tanggal lahir/usia cocok + desa kompatibel.
 * Hanya ringkasan tersamar yang dikembalikan.
 */
export async function localMatchPatients(
  input: MatchCheckRequest,
): Promise<PatientSummary[]> {
  const patients = await readCachedPatients<CachedPatientPayload>();
  const scored = patients
    .map((patient) => {
      const reasons: string[] = [];
      let score = 0;
      if (input.nik && patient.nik && input.nik === patient.nik) {
        score = 1;
        reasons.push("NIK sama");
      } else {
        const nameSim = localNameSimilarity(input.full_name, patient.full_name);
        const dobMatch =
          input.birth_date !== undefined &&
          patient.birth_date !== undefined &&
          input.birth_date === patient.birth_date;
        const ageMatch =
          input.age_years !== undefined &&
          patient.age_years !== undefined &&
          Math.abs(input.age_years - patient.age_years) <= 1;
        const villageCompatible =
          !input.village_code ||
          !patient.village_code ||
          input.village_code === patient.village_code;
        if (nameSim < 0.6 || !(dobMatch || ageMatch) || !villageCompatible) {
          return null;
        }
        score =
          0.6 * nameSim +
          0.3 * (dobMatch ? 1 : 0.7) +
          0.1 * (villageCompatible ? 1 : 0);
        reasons.push(`nama mirip (${Math.round(nameSim * 100)}%)`);
        if (dobMatch) reasons.push("tanggal lahir sama");
        else reasons.push("usia hampir sama");
        if (villageCompatible) reasons.push("desa cocok");
      }
      return { patient, score: Number(score.toFixed(4)), reasons };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);

  return scored.map(({ patient, score, reasons }) => ({
    id: patient.id,
    synthetic_code: patient.synthetic_code,
    full_name: patient.full_name,
    age_years: patient.age_years ?? null,
    birth_date: patient.birth_date ?? null,
    sex: patient.sex ?? null,
    village_code: patient.village_code ?? null,
    is_temp_id: patient.is_temp_id,
    nik_masked: patient.nik ? maskNik(patient.nik) : null,
    contact_masked: patient.contact ? maskContact(patient.contact) : null,
    match_score: score,
    match_reasons: reasons,
  }));
}
