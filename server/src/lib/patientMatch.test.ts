import { describe, expect, it } from "vitest";
import { nameSimilarity, scoreCandidate } from "./patientMatch.js";

/** PRNG deterministik agar metrik dapat diulang persis. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE_NAMES = [
  "Ahmad Fauzi",
  "Siti Aminah",
  "Budi Santoso",
  "Maria Lestari",
  "Yusuf Tanjung",
  "Nur Aisyah",
  "Petrus Manurung",
  "Dewi Kartika",
];

function typo(token: string, rand: () => number): string {
  if (token.length < 3) return token;
  const idx = 1 + Math.floor(rand() * (token.length - 2));
  const chars = token.split("");
  chars[idx] = chars[idx] === "a" ? "e" : "a";
  return chars.join("");
}

/** Variasi ejaan berisiko tinggi: urutan, typo, spasi, gelar, token hilang. */
function variantOf(name: string, variant: number, rand: () => number): string {
  const tokens = name.split(" ");
  switch (variant % 5) {
    case 0:
      return [...tokens].reverse().join(" ");
    case 1:
      return tokens.map((t, i) => (i === 1 ? typo(t, rand) : t)).join(" ");
    case 2:
      return `  ${name.toUpperCase()}  `;
    case 3:
      return `${variant % 2 === 0 ? "Bpk." : "Ibu"} ${name}`;
    case 4:
      return tokens.length > 2
        ? [tokens[0], tokens[tokens.length - 1]].join(" ")
        : tokens.map((t) => typo(t, rand)).join(" ");
    default:
      return name;
  }
}

describe("deteksi duplikat pasien (N5/US-PKM-01)", () => {
  it("dataset sintetis berisiko tinggi: kegagalan deteksi < 1%", () => {
    const rand = mulberry32(20260103);
    const total = 200;
    let missed = 0;

    for (let i = 0; i < total; i += 1) {
      const base = BASE_NAMES[i % BASE_NAMES.length] as string;
      const inputName = base;
      const candidateName = variantOf(base, i, rand);
      const scored = scoreCandidate(
        {
          full_name: inputName,
          birth_date: "1990-05-12",
          village_code: "DESA-UJI-01",
          sex: i % 2 === 0 ? "P" : "L",
        },
        {
          id: `pasien-${i}`,
          full_name: candidateName,
          nik_hash: null,
          birth_date: "1990-05-12",
          age_years: null,
          sex: i % 2 === 0 ? "P" : "L",
          village_code: "DESA-UJI-01",
        },
      );
      if (!scored) {
        missed += 1;
        // eslint-disable-next-line no-console
        console.log(`  [miss] ${inputName} <> ${candidateName}`);
      }
    }

    const failureRate = missed / total;
    // eslint-disable-next-line no-console
    console.log(
      `  Metrik dedup: ${total - missed}/${total} terdeteksi, gagal ${missed} (${(failureRate * 100).toFixed(2)}%)`,
    );
    expect(failureRate).toBeLessThan(0.01);
  });

  it("NIK sama selalu kandidat walau nama berbeda jauh", () => {
    const scored = scoreCandidate(
      { full_name: "Nama Satu", nik_hash: "hash-sama" },
      {
        id: "p1",
        full_name: "Sebutan Berbeda",
        nik_hash: "hash-sama",
        birth_date: null,
        age_years: null,
        sex: null,
        village_code: null,
      },
    );
    expect(scored?.score).toBe(1);
    expect(scored?.reasons).toContain("NIK sama");
  });

  it("nama sangat berbeda tanpa NIK bukan kandidat", () => {
    expect(
      scoreCandidate(
        { full_name: "Ahmad Fauzi", birth_date: "1990-05-12" },
        {
          id: "p2",
          full_name: "Maria Lestari",
          nik_hash: null,
          birth_date: "1990-05-12",
          age_years: null,
          sex: null,
          village_code: null,
        },
      ),
    ).toBeNull();
    expect(nameSimilarity("", "Ahmad")).toBe(0);
  });
});
