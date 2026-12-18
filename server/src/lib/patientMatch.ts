/**
 * Pencocokan duplikat pasien dua faktor (US-PKM-01):
 * 1. NIK → hash HMAC (deterministik, tanpa NIK mentah), atau
 * 2. kemiripan nama lengkap + tanggal lahir/perkiraan usia + desa.
 *
 * Implementasi murni (tanpa dependency) agar mudah diuji dengan dataset
 * sintetis berisiko tinggi (variasi ejaan, urutan nama, tanggal sama).
 */

const NAME_TITLES = new Set([
  "ny", "nyonya", "tn", "tuan", "bapak", "bpk", "ibu", "anak", "sdr",
  "sdri", "saudara", "saudari", "h", "hj", "mas", "mbak", "kak",
]);

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0 && !NAME_TITLES.has(token))
    .join(" ");
}

function sortedTokens(normalized: string): string {
  return normalized.split(" ").sort().join(" ");
}

function jaro(a: string, b: string): number {
  if (a === b) return 1;
  const aLen = a.length;
  const bLen = b.length;
  if (aLen === 0 || bLen === 0) return 0;

  const range = Math.max(0, Math.floor(Math.max(aLen, bLen) / 2) - 1);
  const aMatch = new Array<boolean>(aLen).fill(false);
  const bMatch = new Array<boolean>(bLen).fill(false);
  let matches = 0;

  for (let i = 0; i < aLen; i += 1) {
    const start = Math.max(0, i - range);
    const end = Math.min(i + range, bLen - 1);
    for (let j = start; j <= end; j += 1) {
      if (!bMatch[j] && a[i] === b[j]) {
        aMatch[i] = true;
        bMatch[j] = true;
        matches += 1;
        break;
      }
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < aLen; i += 1) {
    if (!aMatch[i]) continue;
    while (!bMatch[k]) k += 1;
    if (a[i] !== b[k]) transpositions += 1;
    k += 1;
  }
  const t = transpositions / 2;
  return (matches / aLen + matches / bLen + (matches - t) / matches) / 3;
}

export function jaroWinkler(a: string, b: string): number {
  const base = jaro(a, b);
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  return base + prefix * 0.1 * (1 - base);
}

/** Rata-rata kecocokan token terbaik + penalti panjang (nama hilang/lebih). */
function tokenSetSimilarity(a: string, b: string): number {
  const ta = a.split(" ");
  const tb = b.split(" ");
  if (ta.length === 0 || tb.length === 0) return 0;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  let sum = 0;
  for (const token of short) {
    let best = 0;
    for (const other of long) best = Math.max(best, jaroWinkler(token, other));
    sum += best;
  }
  const coverage = short.length / long.length;
  return (sum / short.length) * (0.9 + 0.1 * coverage);
}

/** Maksimum dari beberapa varian urutan token (nama terbalik/inisial/typo). */
export function nameSimilarity(a: string, b: string): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const sa = sortedTokens(na);
  const sb = sortedTokens(nb);
  return Math.max(
    jaroWinkler(na, nb),
    jaroWinkler(sa, sb),
    jaroWinkler(na, sb),
    jaroWinkler(sa, nb),
    tokenSetSimilarity(na, nb),
  );
}

export interface MatchInput {
  full_name: string;
  nik_hash?: string | undefined;
  birth_date?: string | undefined;
  age_years?: number | undefined;
  sex?: "L" | "P" | undefined;
  village_code?: string | undefined;
}

export interface MatchCandidateRecord {
  id: string;
  full_name: string | null;
  nik_hash: string | null;
  birth_date: string | null;
  age_years: number | null;
  sex: "L" | "P" | null;
  village_code: string | null;
}

export interface ScoredCandidate {
  id: string;
  score: number;
  reasons: string[];
}

/**
 * Ambang nama cukup longgar karena keputusan tetap dua faktor: tanggal
 * lahir/usia DAN desa harus cocok. Dataset sintetis berisiko tinggi
 * (typo ganda, nama hilang) diuji dengan target kegagalan < 1%.
 */
export const NAME_SIMILARITY_THRESHOLD = 0.8;

/**
 * Kandidat hanya lolos bila NIK sama ATAU (nama mirip & usia/tanggal lahir
 * cocok & desa kompatibel & jenis kelamin kompatibel).
 */
export function scoreCandidate(
  input: MatchInput,
  candidate: MatchCandidateRecord,
): ScoredCandidate | null {
  const reasons: string[] = [];

  if (input.nik_hash && candidate.nik_hash && input.nik_hash === candidate.nik_hash) {
    return { id: candidate.id, score: 1, reasons: ["NIK sama"] };
  }

  const nameSim = nameSimilarity(input.full_name, candidate.full_name ?? "");
  if (nameSim < NAME_SIMILARITY_THRESHOLD) return null;

  const dobMatch =
    input.birth_date !== undefined &&
    candidate.birth_date !== null &&
    input.birth_date === candidate.birth_date;
  const ageDiff =
    input.age_years !== undefined && candidate.age_years !== null
      ? Math.abs(input.age_years - candidate.age_years)
      : null;
  const ageMatch = dobMatch || (ageDiff !== null && ageDiff <= 1);
  if (!ageMatch) return null;

  const villageCompatible =
    !input.village_code ||
    !candidate.village_code ||
    input.village_code === candidate.village_code;
  if (!villageCompatible) return null;

  const sexCompatible =
    !input.sex || !candidate.sex || input.sex === candidate.sex;
  if (!sexCompatible) return null;

  const ageScore = dobMatch ? 1 : ageDiff === 0 ? 0.9 : 0.7;
  const score =
    0.55 * nameSim +
    0.25 * ageScore +
    0.15 * (villageCompatible ? 1 : 0) +
    0.05 * (sexCompatible ? 1 : 0);

  reasons.push(`nama mirip (${(nameSim * 100).toFixed(0)}%)`);
  if (dobMatch) reasons.push("tanggal lahir sama");
  else if (ageDiff !== null) reasons.push(`usia selisih ${ageDiff} tahun`);
  if (input.village_code && candidate.village_code) reasons.push("desa sama");
  if (sexCompatible && input.sex) reasons.push("jenis kelamin sama");

  return { id: candidate.id, score: Number(score.toFixed(4)), reasons };
}
