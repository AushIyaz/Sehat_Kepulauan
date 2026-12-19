import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@sehatkepulauan/shared";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";

let h: TestAppHarness;
let patientId = "";
let villageId = "";
const facilityId: Record<"pkm" | "rs" | "rs2" | "dinkes", string> = {
  pkm: "",
  rs: "",
  rs2: "",
  dinkes: "",
};
const tokens: Record<"pkm" | "rs" | "rs2" | "dinkes" | "transport", string> = {
  pkm: "",
  rs: "",
  rs2: "",
  dinkes: "",
  transport: "",
};

async function makeUser(
  username: string,
  role: Role,
  fid: string | null,
): Promise<string> {
  const mfa = role === "RS";
  const [row] = await h.db("users")
    .insert({
      username,
      password_hash: "test-only-bukan-hash",
      role,
      name: `Uji ${username}`,
      facility_id: fid,
      mfa_enabled: mfa,
      mfa_status: mfa ? "ENABLED" : "DISABLED",
    })
    .returning(["id"]);
  return row.id as string;
}

beforeAll(async () => {
  h = await createTestApp("test_referrals");
  const facilities = await h.db("facilities")
    .insert([
      { code: "PKM-UJI-01", name: "Puskesmas Uji", facility_type: "PUSKESMAS" },
      { code: "RSU-UJI-01", name: "RS Uji 1", facility_type: "RS" },
      { code: "RSU-UJI-02", name: "RS Uji 2", facility_type: "RS" },
      { code: "DINKES-UJI-01", name: "Dinkes Uji", facility_type: "DINKES" },
    ])
    .returning(["id", "code"]);
  for (const f of facilities) {
    if (f.code === "PKM-UJI-01") facilityId.pkm = f.id;
    if (f.code === "RSU-UJI-01") facilityId.rs = f.id;
    if (f.code === "RSU-UJI-02") facilityId.rs2 = f.id;
    if (f.code === "DINKES-UJI-01") facilityId.dinkes = f.id;
  }
  const [village] = await h.db("villages")
    .insert({ code: "DESA-UJI-01", name: "Desa Uji", facility_id: facilityId.pkm })
    .returning(["id"]);
  villageId = village.id;
  await h.db("icd10_codes").insert([
    { code: "A09.9", description: "Diare uji" },
    { code: "J18.9", description: "Pneumonia uji" },
  ]);
  const [patient] = await h.db("patients")
    .insert({
      id: randomUUID(),
      synthetic_code: "SYN-UJI-0001",
      display_name: "Pasien Uji Rujukan",
      age_years: 35,
      sex: "L",
      village_id: villageId,
      origin_facility_id: facilityId.pkm,
    })
    .returning(["id"]);
  patientId = patient.id;

  const pkm = await makeUser("uji.pkm", "PUSKESMAS", facilityId.pkm);
  const rs = await makeUser("uji.rs", "RS", facilityId.rs);
  const rs2 = await makeUser("uji.rs2", "RS", facilityId.rs2);
  const dinkes = await makeUser("uji.dinkes", "DINKES", facilityId.dinkes);
  const transport = await makeUser("uji.transport", "TRANSPORT", null);
  const token = (id: string, role: Role) =>
    h.signToken({
      sub: id,
      role,
      purpose: "ACCESS",
      ttlMinutes: 15,
      mfaVerified: true,
      did: null,
      dv: 0,
      tv: 0,
    }).token;
  tokens.pkm = token(pkm, "PUSKESMAS");
  tokens.rs = token(rs, "RS");
  tokens.rs2 = token(rs2, "RS");
  tokens.dinkes = token(dinkes, "DINKES");
  tokens.transport = token(transport, "TRANSPORT");
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

function fullReferral(overrides: Record<string, unknown> = {}) {
  return {
    referral_id: randomUUID(),
    patient_id: patientId,
    from_facility_code: "PKM-UJI-01",
    to_facility_code: "RSU-UJI-01",
    urgency: "RUTIN",
    age_years: 35,
    sex: "L",
    chief_complaint: "Demam dan diare (sintetis)",
    working_diagnosis: "Gastroenteritis (sintetis)",
    icd10_code: "A09.9",
    vital_signs: "TD 110/70, suhu 38.2 (sintetis)",
    treatments_given: "Rehidrasi oral (sintetis)",
    referral_reason: "Perlu observasi RS (sintetis)",
    decision_at_device: "2026-01-03T08:00:00+09:00",
    ...overrides,
  };
}

function call(
  method: "get" | "post" | "patch",
  path: string,
  token: string,
  body?: unknown,
  key?: string | null,
) {
  let req = request(h.app)[method](path).set("Authorization", `Bearer ${token}`);
  if (key !== null) req = req.set("Idempotency-Key", key ?? randomUUID());
  if (body !== undefined) req = req.send(body as object);
  return req;
}

async function createReferral(
  overrides: Record<string, unknown> = {},
  token = tokens.pkm,
) {
  return call("post", "/api/v1/referrals", token, fullReferral(overrides));
}

describe("referrals F2/F3/F4", () => {
  it("create normal lengkap: 12 elemen, cap waktu terpisah, idempotensi", async () => {
    const payload = fullReferral();
    const key = randomUUID();
    const res = await call("post", "/api/v1/referrals", tokens.pkm, payload, key);
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe("SENT");
    expect(res.body.data.clinical_completeness_pct).toBe(100);
    expect(res.body.data.missing_fields_pending).toEqual([]);
    expect(res.body.data.is_emergency_override).toBe(false);
    expect(res.body.data.decision_at_device).toBe(
      new Date("2026-01-03T08:00:00+09:00").toISOString(),
    );
    expect(res.body.data.received_at_server).toBeTruthy();
    expect(res.body.data.status_history.length).toBeGreaterThan(0);
    expect(res.body.data.status_history[0].to_status).toBe("SENT");
    const referralBytes = Buffer.byteLength(JSON.stringify(res.body), "utf8");
    console.log(`  Referral detail payload: ${referralBytes} bytes`);
    expect(referralBytes).toBeLessThanOrEqual(50 * 1024);

    const replay = await call("post", "/api/v1/referrals", tokens.pkm, payload, key);
    expect(replay.status).toBe(201);
    expect(replay.body).toEqual(res.body);
    const conflict = await call(
      "post",
      "/api/v1/referrals",
      tokens.pkm,
      { ...payload, chief_complaint: "Berbeda" },
      key,
    );
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_CONFLICT");

    const noKey = await call("post", "/api/v1/referrals", tokens.pkm, fullReferral(), null);
    expect(noKey.status).toBe(400);

    const audit = await h.db("audit_logs")
      .where({ action: "REFERRAL_CREATED", entity_id: payload.referral_id })
      .first();
    expect(audit).toBeTruthy();
  }, 60_000);

  it("normal tanpa 12 elemen ditolak 400; override tanpa GAWAT_DARURAT ditolak", async () => {
    const incomplete = await createReferral({ chief_complaint: undefined });
    expect(incomplete.status).toBe(400);
    expect(incomplete.body.error.code).toBe("VALIDATION_ERROR");

    const wrongOverride = await createReferral({
      urgency: "RUTIN",
      is_emergency_override: true,
    });
    expect(wrongOverride.status).toBe(400);
  }, 60_000);

  it("F4 darurat menyimpan field kurang lalu supplement menaikkan kelengkapan", async () => {
    const emergency = await createReferral({
      urgency: "GAWAT_DARURAT",
      is_emergency_override: true,
      age_years: undefined,
      sex: undefined,
      chief_complaint: undefined,
      working_diagnosis: undefined,
      icd10_code: undefined,
      vital_signs: undefined,
      treatments_given: undefined,
      referral_reason: undefined,
    });
    expect(emergency.status).toBe(201);
    expect(emergency.body.data.is_emergency_override).toBe(true);
    expect(emergency.body.data.missing_fields_pending.length).toBeGreaterThan(0);
    expect(emergency.body.data.clinical_completeness_pct).toBeLessThan(100);

    const id = emergency.body.data.id as string;
    const supplement = await call(
      "patch",
      `/api/v1/referrals/${id}/supplement`,
      tokens.pkm,
      {
        chief_complaint: "Sesak berat (sintetis)",
        working_diagnosis: "Pneumonia (sintetis)",
        icd10_code: "J18.9",
        vital_signs: "SpO2 88% (sintetis)",
        treatments_given: "Oksigen (sintetis)",
        referral_reason: "Gagal napas (sintetis)",
        decision_at_device: "2026-01-03T09:00:00+09:00",
      },
    );
    expect(supplement.status).toBe(200);
    expect(supplement.body.data.clinical_completeness_pct).toBeGreaterThan(
      emergency.body.data.clinical_completeness_pct,
    );
    expect(supplement.body.data.clinical_completeness_pct).toBe(100);
    expect(supplement.body.data.missing_fields_pending).toEqual([]);

    const overwrite = await call(
      "patch",
      `/api/v1/referrals/${id}/supplement`,
      tokens.pkm,
      { age_years: 41, decision_at_device: "2026-01-03T09:30:00+09:00" },
    );
    expect(overwrite.status).toBe(409);
    expect(overwrite.body.error.details.fields_already_filled).toContain("age_years");

    const rsSupplement = await call(
      "patch",
      `/api/v1/referrals/${id}/supplement`,
      tokens.rs,
      { vital_signs: "SpO2 90% (sintetis)", decision_at_device: "2026-01-03T09:30:00+09:00" },
    );
    expect(rsSupplement.status).toBe(403);
  }, 60_000);

  it("alur status monotonik RS + waktu tunggu; transisi mundur ditolak", async () => {
    const created = await createReferral();
    const id = created.body.data.id as string;

    const confirm = await call("patch", `/api/v1/referrals/${id}/status`, tokens.rs, {
      status: "CONFIRMED",
      decision_at_device: "2026-01-03T08:30:00+09:00",
    });
    expect(confirm.status).toBe(200);
    expect(confirm.body.data.confirmed_at).toBeTruthy();

    for (const status of ["IN_TRANSIT", "ARRIVED", "SERVED"]) {
      const res = await call("patch", `/api/v1/referrals/${id}/status`, tokens.rs, {
        status,
        decision_at_device: "2026-01-03T10:00:00+09:00",
      });
      expect(res.status).toBe(200);
      if (status === "SERVED") {
        expect(res.body.data.served_at).toBeTruthy();
        expect(res.body.data.wait_time_minutes).toBeGreaterThanOrEqual(0);
      }
    }

    const backward = await call("patch", `/api/v1/referrals/${id}/status`, tokens.rs, {
      status: "CONFIRMED",
      decision_at_device: "2026-01-03T10:30:00+09:00",
    });
    expect(backward.status).toBe(409);

    const history = await h.db("referral_status_history").where({ referral_id: id });
    expect(history.map((row: { to_status: string }) => row.to_status)).toEqual([
      "SENT",
      "CONFIRMED",
      "IN_TRANSIT",
      "ARRIVED",
      "SERVED",
    ]);
  }, 60_000);

  it("RS tidak bisa menolak kasus darurat (422); non-darurat wajib alasan+alternatif & tercatat", async () => {
    const emergency = await createReferral({
      urgency: "GAWAT_DARURAT",
      is_emergency_override: true,
    });
    const emergencyId = emergency.body.data.id as string;
    const blocked = await call(
      "patch",
      `/api/v1/referrals/${emergencyId}/status`,
      tokens.rs,
      {
        status: "REJECTED",
        rejection_reason_code: "BED_FULL",
        rejection_alternative: "RSU-UJI-02",
        decision_at_device: "2026-01-03T08:45:00+09:00",
      },
    );
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.code).toBe("UNPROCESSABLE_ENTITY");
    expect(blocked.body.error.details.reason).toBe("EMERGENCY_OVERRIDE_ACTIVE");
    const stillSent = await h.db("referrals").where({ id: emergencyId }).first();
    expect(stillSent.status).toBe("SENT");
    expect(
      await h.db("audit_logs")
        .where({ action: "REFERRAL_REJECTED", entity_id: emergencyId })
        .first(),
    ).toBeFalsy();

    const normal = await createReferral();
    const normalId = normal.body.data.id as string;
    const missingReason = await call(
      "patch",
      `/api/v1/referrals/${normalId}/status`,
      tokens.rs,
      {
        status: "REJECTED",
        rejection_alternative: "RSU-UJI-02",
        decision_at_device: "2026-01-03T08:45:00+09:00",
      },
    );
    expect(missingReason.status).toBe(400);

    const rejected = await call(
      "patch",
      `/api/v1/referrals/${normalId}/status`,
      tokens.rs,
      {
        status: "REJECTED",
        rejection_reason_code: "BED_FULL",
        rejection_alternative: "RSU-UJI-02",
        rejection_note: "Kapasitas penuh (sintetis)",
        decision_at_device: "2026-01-03T08:45:00+09:00",
      },
    );
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.rejection_reason_code).toBe("BED_FULL");
    expect(
      await h.db("audit_logs")
        .where({ action: "REFERRAL_REJECTED", entity_id: normalId })
        .first(),
    ).toBeTruthy();
  }, 60_000);

  it("isolasi faskes: RS lain 403 + audit; TRANSPORT 403 di semua endpoint klinis", async () => {
    const created = await createReferral();
    const id = created.body.data.id as string;

    const cross = await call("patch", `/api/v1/referrals/${id}/status`, tokens.rs2, {
      status: "CONFIRMED",
      decision_at_device: "2026-01-03T08:30:00+09:00",
    });
    expect(cross.status).toBe(403);
    expect(cross.body.error.code).toBe("FORBIDDEN");
    expect(
      await h.db("audit_logs")
        .where({ action: "RBAC_FORBIDDEN", entity_id: id })
        .first(),
    ).toBeTruthy();

    expect(
      (await call("get", "/api/v1/referrals", tokens.transport, undefined, null)).status,
    ).toBe(403);
    expect(
      (await call("get", `/api/v1/referrals/${id}`, tokens.transport, undefined, null)).status,
    ).toBe(403);
  }, 60_000);

  it("daftar rujukan RS: darurat di atas, lalu urgensi, dengan paginasi kursor", async () => {
    await createReferral({ referral_id: randomUUID() });
    const emergency = await createReferral({
      referral_id: randomUUID(),
      urgency: "GAWAT_DARURAT",
      is_emergency_override: true,
    });
    const list = await call("get", "/api/v1/referrals?limit=50", tokens.rs, undefined, null);
    expect(list.status).toBe(200);
    const rows = list.body.data as { id: string; urgency: string; is_emergency_override: boolean }[];
    const firstNonEmergency = rows.findIndex(
      (r) => !r.is_emergency_override && r.urgency !== "GAWAT_DARURAT",
    );
    const lastEmergency = rows.reduce(
      (acc, r, i) => (r.is_emergency_override || r.urgency === "GAWAT_DARURAT" ? i : acc),
      -1,
    );
    if (firstNonEmergency !== -1 && lastEmergency !== -1) {
      expect(lastEmergency).toBeLessThan(firstNonEmergency);
    }
    expect(rows.some((r) => r.id === emergency.body.data.id)).toBe(true);

    // Paginasi kursor dengan urutan prioritas: halaman 2 tidak beririsan.
    const page1 = await call("get", "/api/v1/referrals?limit=2", tokens.rs, undefined, null);
    expect(page1.status).toBe(200);
    expect(page1.body.pagination.hasMore).toBe(true);
    const page2 = await call(
      "get",
      `/api/v1/referrals?limit=2&cursor=${page1.body.pagination.nextCursor}`,
      tokens.rs,
      undefined,
      null,
    );
    expect(page2.status).toBe(200);
    const ids1 = new Set(page1.body.data.map((r: { id: string }) => r.id));
    expect(
      page2.body.data.every((r: { id: string }) => !ids1.has(r.id)),
    ).toBe(true);
  }, 60_000);

  it("transport assignments hanya CONFIRMED dan tanpa field klinis", async () => {
    const created = await createReferral();
    const id = created.body.data.id as string;
    const before = await call(
      "get",
      "/api/v1/transport/assignments?limit=50",
      tokens.transport,
      undefined,
      null,
    );
    expect(before.status).toBe(200);
    expect(before.body.data.some((r: { referral_id: string }) => r.referral_id === id)).toBe(false);

    const confirm = await call("patch", `/api/v1/referrals/${id}/status`, tokens.rs, {
      status: "CONFIRMED",
      decision_at_device: "2026-01-03T08:30:00+09:00",
    });
    expect(confirm.status).toBe(200);

    const after = await call(
      "get",
      "/api/v1/transport/assignments?limit=50",
      tokens.transport,
      undefined,
      null,
    );
    const found = after.body.data.find(
      (r: { referral_id: string }) => r.referral_id === id,
    );
    expect(found).toBeTruthy();
    expect(Object.keys(found).sort()).toEqual(
      [
        "from_facility_code",
        "id",
        "referral_code",
        "referral_id",
        "scheduled_at",
        "status",
        "to_facility_code",
        "weather_code",
      ].sort(),
    );
    expect(found.status).toBe("CONFIRMED");
    expect(JSON.stringify(after.body)).not.toContain("Demam dan diare");
  }, 60_000);

  it("OperationsScreen RS hanya melihat faskesnya sendiri", async () => {
    const created = await createReferral();
    const id = created.body.data.id as string;
    await call("patch", `/api/v1/referrals/${id}/status`, tokens.rs, {
      status: "REJECTED",
      rejection_reason_code: "OUTSIDE_CAPABILITY",
      rejection_alternative: "RSU-UJI-02",
      decision_at_device: "2026-01-03T08:45:00+09:00",
    });

    const own = await call("get", "/api/v1/referrals/operations", tokens.rs, undefined, null);
    expect(own.status).toBe(200);
    const entry = own.body.data.find(
      (r: { referral_id: string }) => r.referral_id === id,
    );
    expect(entry).toBeTruthy();
    expect(entry.rejection_reason_code).toBe("OUTSIDE_CAPABILITY");
    expect(entry.events.length).toBeGreaterThan(0);

    const other = await call("get", "/api/v1/referrals/operations", tokens.rs2, undefined, null);
    expect(other.status).toBe(200);
    expect(
      other.body.data.some((r: { referral_id: string }) => r.referral_id === id),
    ).toBe(false);

    const pkm = await call("get", "/api/v1/referrals/operations", tokens.pkm, undefined, null);
    expect(pkm.status).toBe(403);
  }, 60_000);

  it("ringkasan beranda PUSKESMAS tersedia untuk perujuk saja", async () => {
    const res = await call("get", "/api/v1/referrals/summary", tokens.pkm, undefined, null);
    expect(res.status).toBe(200);
    expect(res.body.data.today_total).toBeGreaterThan(0);
    expect(res.body.data.by_status.SENT).toBeGreaterThan(0);
    const rs = await call("get", "/api/v1/referrals/summary", tokens.rs, undefined, null);
    expect(rs.status).toBe(403);
  }, 60_000);
});
