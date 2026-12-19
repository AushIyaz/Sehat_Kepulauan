import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type APIRequestContext } from "@playwright/test";

interface E2EState {
  schema: string;
  databaseUrl: string;
  password: string;
  accounts: Record<string, { username: string; role: string; facility: string }>;
  fixtures: {
    referralId: string;
    referralCode: string;
    conflictId: string;
    patientId: string;
  };
}

export const e2eState = JSON.parse(
  readFileSync(new URL("../.e2e-state.json", import.meta.url), "utf8"),
) as E2EState;

export const PASSWORD = e2eState.password;

function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of input.replace(/\s/g, "").toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** TOTP RFC 6238 (SHA-1, 6 digit, 30 detik) untuk MFA RS E2E. */
export function totp(secretBase32: string, at: number = Date.now()): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(at / 1000 / 30);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", key).update(buffer).digest();
  const offset = (digest[digest.length - 1] as number) & 0x0f;
  const code =
    ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000)
      .toString()
      .padStart(6, "0");
  return code;
}

/** Login API akun non-MFA (PKM/DINKES/TRANSPORT) untuk menyiapkan data uji. */
export async function apiLogin(
  request: APIRequestContext,
  username: string,
): Promise<string> {
  const res = await request.post("/api/v1/auth/login", {
    headers: { "Idempotency-Key": randomUUID() },
    data: { username, password: PASSWORD, device_id: randomUUID() },
  });
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as { data: { access_token: string | null } };
  expect(body.data.access_token).toBeTruthy();
  return body.data.access_token as string;
}

function uniqueNik(): string {
  const digits = randomUUID().replace(/\D/g, "").padEnd(14, "7");
  return `32${digits.slice(0, 14)}`;
}

export async function apiCreatePatient(
  request: APIRequestContext,
  token: string,
): Promise<{ id: string }> {
  const res = await request.post("/api/v1/patients", {
    headers: {
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": randomUUID(),
    },
    data: {
      patient_id: randomUUID(),
      full_name: "Pasien E2E Sintetis",
      nik: uniqueNik(),
      birth_date: "1990-05-12",
      age_years: 35,
      sex: "L",
      village_code: "DESA-MLK-01",
      temp_id_flag: false,
      decision_at_device: new Date().toISOString(),
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).data as { id: string };
}

export async function apiCreateReferral(
  request: APIRequestContext,
  token: string,
  patientId: string,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; referral_code: string }> {
  const res = await request.post("/api/v1/referrals", {
    headers: {
      Authorization: `Bearer ${token}`,
      "Idempotency-Key": randomUUID(),
    },
    data: {
      referral_id: randomUUID(),
      patient_id: patientId,
      from_facility_code: "PKM-MLK-01",
      to_facility_code: "RSU-MLK-01",
      urgency: "RUTIN",
      age_years: 35,
      sex: "L",
      chief_complaint: "Keluhan E2E (sintetis)",
      working_diagnosis: "Diagnosis E2E (sintetis)",
      icd10_code: "A09.9",
      vital_signs: "TD 120/80 (sintetis)",
      treatments_given: "Rehidrasi (sintetis)",
      referral_reason: "Observasi E2E (sintetis)",
      decision_at_device: new Date().toISOString(),
      ...overrides,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).data as { id: string; referral_code: string };
}
