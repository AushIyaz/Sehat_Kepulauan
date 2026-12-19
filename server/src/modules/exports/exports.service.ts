import { createHash } from "node:crypto";
import type { ExportRow } from "./exports.repository.js";

/** ID pseudonim tak dapat dibalik (tanpa menyimpan NIK/nama). */
export function patientPseudonym(patientId: string): string {
  return `PSN-${createHash("sha256").update(patientId).digest("hex").slice(0, 12)}`;
}

function iso(value: Date | string | null): string {
  if (value === null) return "";
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Cegah formula injection CSV: sel yang diawali = + - @ tab CR diberi
 * prefix apostrof, lalu di-quote bila mengandung delimiter/quote/newline.
 */
export function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const CSV_HEADERS = [
  "referral_code",
  "patient_pseudonym",
  "from_facility_code",
  "to_facility_code",
  "status",
  "urgency",
  "emergency_override",
  "icd10_code",
  "weather_code",
  "delay_category",
  "operational_delay_minutes",
  "decision_at_device",
  "received_at_server",
  "confirmed_at",
  "served_at",
  "wait_time_minutes",
] as const;

export function toReferralsCsv(rows: ExportRow[]): string {
  const lines = [
    CSV_HEADERS.join(","),
    ...rows.map((row) =>
      [
        row.referral_code,
        patientPseudonym(row.patient_id),
        row.from_facility_code,
        row.to_facility_code,
        row.status,
        row.urgency,
        row.is_emergency_override,
        row.icd10_code,
        row.weather_code,
        row.transport_delay_category ?? "NONE",
        row.transport_operational_delay ?? 0,
        iso(row.decision_at_device),
        iso(row.received_at_server),
        iso(row.confirmed_at),
        iso(row.served_at),
        row.wait_time_minutes,
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export interface FhirBundle {
  resourceType: "Bundle";
  type: "collection";
  timestamp: string;
  entry: { resource: Record<string, unknown> }[];
}

/** FHIR Bundle minimal (Patient pseudonim, ServiceRequest, Condition,
 * Observation, Encounter) tanpa PII mentah. */
export function buildFhirBundle(rows: ExportRow[]): FhirBundle {
  const resources: Record<string, unknown>[] = [];
  for (const row of rows) {
    const pseudo = patientPseudonym(row.patient_id);
    const subject = { reference: `Patient/${pseudo}` };
    resources.push({
      resourceType: "Patient",
      id: pseudo,
      identifier: [
        { system: "urn:sehatkepulauan:pseudonym", value: pseudo },
      ],
    });
    resources.push({
      resourceType: "ServiceRequest",
      id: `sr-${row.referral_id}`,
      status: row.status === "SERVED" ? "completed" : "active",
      intent: "order",
      subject,
      authoredOn: iso(row.decision_at_device),
      code: { text: "Rujukan antar fasilitas kesehatan" },
    });
    if (row.icd10_code) {
      resources.push({
        resourceType: "Condition",
        id: `cond-${row.referral_id}`,
        subject,
        code: {
          coding: [
            {
              system: "http://hl7.org/fhir/sid/icd-10",
              code: row.icd10_code,
            },
          ],
        },
      });
    }
    resources.push({
      resourceType: "Observation",
      id: `obs-weather-${row.referral_id}`,
      status: "final",
      subject,
      code: { text: "Kode cuaca perjalanan" },
      valueString: row.transport_weather_code ?? row.weather_code,
    });
    resources.push({
      resourceType: "Observation",
      id: `obs-delay-${row.referral_id}`,
      status: "final",
      subject,
      code: { text: "Kategori keterlambatan" },
      valueString: row.transport_delay_category ?? "NONE",
    });
    resources.push({
      resourceType: "Encounter",
      id: `enc-${row.referral_id}`,
      status: row.status === "SERVED" ? "finished" : "in-progress",
      subject,
      period: {
        start: iso(row.decision_at_device),
        ...(row.served_at ? { end: iso(row.served_at) } : {}),
      },
    });
  }
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: new Date().toISOString(),
    entry: resources.map((resource) => ({ resource })),
  };
}
