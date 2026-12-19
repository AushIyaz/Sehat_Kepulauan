import { randomBytes } from "node:crypto";
import {
  REFERRAL_STATUSES,
  URGENCIES,
  WEATHER_CODES,
  type MigrationAnomaly,
  type MigrationCommitRequest,
  type MigrationDryRunResponse,
  type MigrationSampleRow,
} from "@sehatkepulauan/shared";
import { env } from "../../config/env.js";
import { ApiError } from "../../middleware/errorHandler.js";
import type { AuthContext } from "../../middleware/auth.js";
import { writeAudit } from "../audit/audit.service.js";
import {
  facilityCodes,
  icd10Codes,
  insertDryRunMetadata,
  listMigrationBatchRows,
} from "./migrationBatches.repository.js";

export async function listMigrationBatches() {
  return listMigrationBatchRows();
}

/**
 * BR-08: commit batch F10 diblokir bila dpia_approved = false.
 * Service Iterasi 3 wajib memeriksa flag ini (env / kolom batch) sebelum commit.
 */
export function assertDpiaApproved(): void {
  if (!env.DPIA_APPROVED) {
    throw new ApiError(
      403,
      "PRE_DPIA_BLOCKED",
      "Migrasi F10 terblokir: dpia_approved masih false (BR-08).",
    );
  }
}

/** Parser CSV RFC4180 ringan (quote, koma, newline di dalam quote). */
export function parseCsv(text: string): {
  headers: string[];
  rows: Record<string, string>[];
} {
  const clean = text.replace(/^\uFEFF/, "");
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i] as string;
    if (inQuotes) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      record.push(field);
      field = "";
    } else if (char === "\n") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }

  const nonEmpty = records.filter((cells) => cells.some((c) => c.trim() !== ""));
  const [headerRow, ...dataRows] = nonEmpty;
  if (!headerRow) return { headers: [], rows: [] };
  const headers = headerRow.map((header) => header.trim());
  return {
    headers,
    rows: dataRows.map((cells) =>
      Object.fromEntries(
        headers.map((header, index) => [header, (cells[index] ?? "").trim()]),
      ),
    ),
  };
}

const REQUIRED_HEADERS = [
  "from_facility_code",
  "to_facility_code",
  "urgency",
  "decision_at_device",
] as const;

const MAX_ANOMALIES = 200;

/**
 * Dry-run impor historis: validasi format + master, laporkan anomali dan
 * sampel audit aman. TIDAK menulis data pasien/rujukan.
 */
export async function runMigrationDryRun(
  csv: string,
  periodMonths: number,
): Promise<MigrationDryRunResponse> {
  const { headers, rows } = parseCsv(csv);
  const missingHeaders = REQUIRED_HEADERS.filter((header) => !headers.includes(header));
  if (missingHeaders.length > 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Header CSV wajib hilang: ${missingHeaders.join(", ")}.`,
    );
  }
  if (rows.length === 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "CSV tidak memiliki baris data.");
  }

  const [facilities, icd10] = await Promise.all([facilityCodes(), icd10Codes()]);
  const anomalies: MigrationAnomaly[] = [];
  const invalidRows = new Set<number>();

  const addAnomaly = (row: number, field: string, message: string) => {
    invalidRows.add(row);
    if (anomalies.length < MAX_ANOMALIES) {
      anomalies.push({ row, field, message });
    }
  };

  rows.forEach((row, index) => {
    const rowNumber = index + 1;
    for (const field of REQUIRED_HEADERS) {
      if (!row[field]) addAnomaly(rowNumber, field, "Field wajib kosong.");
    }
    if (row.from_facility_code && !facilities.has(row.from_facility_code)) {
      addAnomaly(rowNumber, "from_facility_code", "Kode fasilitas tidak ada di master.");
    }
    if (row.to_facility_code && !facilities.has(row.to_facility_code)) {
      addAnomaly(rowNumber, "to_facility_code", "Kode fasilitas tidak ada di master.");
    }
    if (row.icd10_code && !icd10.has(row.icd10_code)) {
      addAnomaly(rowNumber, "icd10_code", "Kode ICD-10 tidak ada di master.");
    }
    if (row.urgency && !(URGENCIES as readonly string[]).includes(row.urgency)) {
      addAnomaly(rowNumber, "urgency", "Urgensi tidak dikenal.");
    }
    if (row.status && !(REFERRAL_STATUSES as readonly string[]).includes(row.status)) {
      addAnomaly(rowNumber, "status", "Status rujukan tidak dikenal.");
    }
    if (
      row.weather_code &&
      !(WEATHER_CODES as readonly string[]).includes(row.weather_code)
    ) {
      addAnomaly(rowNumber, "weather_code", "Kode cuaca tidak dikenal.");
    }
    if (
      row.decision_at_device &&
      Number.isNaN(new Date(row.decision_at_device).getTime())
    ) {
      addAnomaly(rowNumber, "decision_at_device", "Tanggal tidak valid (ISO-8601).");
    }
  });

  const indexed = rows.map((row, index) => ({ row, rowNumber: index + 1 }));
  const shuffled = [...indexed].sort(() => Math.random() - 0.5);
  const sample: MigrationSampleRow[] = shuffled.slice(0, 100).map(
    ({ row, rowNumber }) => ({
      row: rowNumber,
      referral_code: row.referral_code ?? null,
      from_facility_code: row.from_facility_code ?? null,
      to_facility_code: row.to_facility_code ?? null,
      urgency: row.urgency ?? null,
      icd10_code: row.icd10_code ?? null,
      status: row.status ?? null,
    }),
  );

  const batchCode = `DRYRUN-${Date.now().toString(36).toUpperCase()}-${randomBytes(2)
    .toString("hex")
    .toUpperCase()}`;
  await insertDryRunMetadata({
    batchCode,
    period: `${periodMonths} bulan`,
    summary: {
      total_rows: rows.length,
      valid_rows: rows.length - invalidRows.size,
      anomaly_count: anomalies.length,
      sample_count: sample.length,
      dpia_approved: false,
    },
  });

  return {
    batch_code: batchCode,
    total_rows: rows.length,
    valid_rows: rows.length - invalidRows.size,
    anomalies,
    sample,
    dpia_approved: false,
  };
}

/**
 * Commit F10: selama DPIA belum disetujui WAJIB 403 dan dicatat audit.
 * Tidak pernah menyimpan PII dari payload.
 */
export async function commitMigration(
  auth: AuthContext,
  input: MigrationCommitRequest,
): Promise<never> {
  try {
    assertDpiaApproved();
  } catch (error) {
    await writeAudit({
      actorUserId: auth.userId,
      actorRole: auth.role,
      action: "MIGRATION_BLOCKED_PRE_DPIA",
      entityType: "MIGRATION_BATCH",
      entityId: input.batch_code ?? null,
      metadata: {
        endpoint: "/api/v1/migrations/commit",
        reason: "dpia_not_approved",
        had_csv: input.csv !== undefined,
      },
    });
    throw error;
  }
  // Tidak akan tercapai selama DPIA_APPROVED=false (BR-08).
  throw new ApiError(
    409,
    "CONFLICT",
    "Commit impor F10 belum diaktifkan pada iterasi ini.",
  );
}
