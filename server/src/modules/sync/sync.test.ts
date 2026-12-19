import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@sehatkepulauan/shared";
import { createTestApp, type TestAppHarness } from "../../test/appHarness.js";

let h: TestAppHarness;
let villageId = "";
const facilityId: Record<"pkm" | "rs" | "dinkes", string> = {
  pkm: "",
  rs: "",
  dinkes: "",
};
const tokens: Record<"pkm" | "rs" | "dinkes" | "transport", string> = {
  pkm: "",
  rs: "",
  dinkes: "",
  transport: "",
};

async function makeUser(username: string, role: Role, fid: string | null): Promise<string> {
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
  h = await createTestApp("test_sync");
  const facilities = await h.db("facilities")
    .insert([
      { code: "PKM-SYNC-01", name: "Puskesmas Sync", facility_type: "PUSKESMAS" },
      { code: "RSU-SYNC-01", name: "RS Sync", facility_type: "RS" },
      { code: "DINKES-SYNC-01", name: "Dinkes Sync", facility_type: "DINKES" },
    ])
    .returning(["id", "code"]);
  for (const f of facilities) {
    if (f.code === "PKM-SYNC-01") facilityId.pkm = f.id;
    if (f.code === "RSU-SYNC-01") facilityId.rs = f.id;
    if (f.code === "DINKES-SYNC-01") facilityId.dinkes = f.id;
  }
  const [village] = await h.db("villages")
    .insert({ code: "DESA-SYNC-01", name: "Desa Sync", facility_id: facilityId.pkm })
    .returning(["id"]);
  villageId = village.id;
  await h.db("icd10_codes").insert([{ code: "A09.9", description: "Diare sync" }]);

  const pkm = await makeUser("sync.pkm", "PUSKESMAS", facilityId.pkm);
  const rs = await makeUser("sync.rs", "RS", facilityId.rs);
  const dinkes = await makeUser("sync.dinkes", "DINKES", facilityId.dinkes);
  const transport = await makeUser("sync.transport", "TRANSPORT", null);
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
  tokens.dinkes = token(dinkes, "DINKES");
  tokens.transport = token(transport, "TRANSPORT");
}, 120_000);

afterAll(async () => {
  await h?.cleanup();
});

function uniqueNik(): string {
  const digits = randomUUID().replace(/\D/g, "").padEnd(14, "7");
  return `32${digits.slice(0, 14)}`;
}

function patientItem(patientId: string) {
  return {
    client_mutation_id: randomUUID(),
    idempotency_key: randomUUID(),
    entity_type: "PATIENT",
    operation: "CREATE",
    entity_id: patientId,
    decision_at_device: "2026-01-04T08:00:00+09:00",
    payload: {
      full_name: "Pasien Sync Uji",
      nik: uniqueNik(),
      contact: "081200000001",
      birth_date: "1990-05-12",
      age_years: 35,
      sex: "L",
      village_code: "DESA-SYNC-01",
      temp_id_flag: false,
      decision_at_device: "2026-01-04T08:00:00+09:00",
    },
  };
}

function referralItem(patientId: string, referralId: string, overrides: Record<string, unknown> = {}) {
  return {
    client_mutation_id: randomUUID(),
    idempotency_key: randomUUID(),
    entity_type: "REFERRAL",
    operation: "CREATE",
    entity_id: referralId,
    decision_at_device: "2026-01-04T08:10:00+09:00",
    payload: {
      patient_id: patientId,
      from_facility_code: "PKM-SYNC-01",
      to_facility_code: "RSU-SYNC-01",
      urgency: "RUTIN",
      age_years: 35,
      sex: "L",
      chief_complaint: "Demam (sintetis)",
      working_diagnosis: "Diare (sintetis)",
      icd10_code: "A09.9",
      vital_signs: "Suhu 38 (sintetis)",
      treatments_given: "Rehidrasi (sintetis)",
      referral_reason: "Observasi (sintetis)",
      decision_at_device: "2026-01-04T08:10:00+09:00",
      ...overrides,
    },
  };
}

function push(
  token: string,
  items: unknown[],
  key: string | null = randomUUID(),
  deviceId: string = randomUUID(),
) {
  let req = request(h.app)
    .post("/api/v1/sync/push")
    .set("Authorization", `Bearer ${token}`)
    .send({ device_id: deviceId, items });
  if (key !== null) req = req.set("Idempotency-Key", key);
  return req;
}

describe("sync F7", () => {
  it("batch push memproses patient sebelum referral (urutan input dibalik), idempoten", async () => {
    const patientId = randomUUID();
    const referralId = randomUUID();
    const items = [referralItem(patientId, referralId), patientItem(patientId)];
    const batchKey = randomUUID();
    const deviceId = randomUUID();

    const res = await push(tokens.pkm, items, batchKey, deviceId);
    expect(res.status).toBe(200);
    expect(res.body.data.accepted_count).toBe(2);
    expect(res.body.data.results.every((r: { accepted: boolean }) => r.accepted)).toBe(true);

    const patient = await h.db("patients").where({ id: patientId }).first();
    const referral = await h.db("referrals").where({ id: referralId }).first();
    expect(patient).toBeTruthy();
    expect(referral.patient_id).toBe(patientId);
    // BR-05: cap waktu klien dipertahankan, received_at_server diisi server.
    expect(new Date(referral.decision_at_device).toISOString()).toBe(
      new Date("2026-01-04T08:10:00+09:00").toISOString(),
    );
    expect(new Date(referral.received_at_server).getTime()).toBeGreaterThan(
      new Date(referral.decision_at_device).getTime(),
    );

    // Replay batch key sama -> respons tersimpan identik.
    const replay = await push(tokens.pkm, items, batchKey, deviceId);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(res.body);

    // Batch key baru, item key sama -> tidak menduplikasi baris.
    const retry = await push(tokens.pkm, items, randomUUID());
    expect(retry.status).toBe(200);
    expect(retry.body.data.accepted_count).toBe(2);
    expect(await h.db("patients").where({ id: patientId }).count()).toEqual([
      { count: "1" },
    ]);
    expect(await h.db("referrals").where({ id: referralId }).count()).toEqual([
      { count: "1" },
    ]);

    const audit = await h.db("audit_logs").where({ action: "SYNC_PUSH" });
    expect(audit.length).toBeGreaterThan(0);

    // Tanpa Idempotency-Key -> 400.
    expect((await push(tokens.pkm, items, null)).status).toBe(400);
  }, 120_000);

  it("konflik state dicatat tersanitasi (tanpa NIK/kontak) dan tidak menimpa data", async () => {
    const patientId = randomUUID();
    const referralId = randomUUID();
    const first = await push(tokens.pkm, [
      patientItem(patientId),
      referralItem(patientId, referralId, {
        urgency: "GAWAT_DARURAT",
        is_emergency_override: true,
        vital_signs: undefined,
        treatments_given: undefined,
      }),
    ]);
    expect(first.body.data.accepted_count).toBe(2);

    const supplementPayload = {
      vital_signs: "SpO2 90% (sintetis)",
      nik: "3201010101900099",
      contact: "081299999999",
      decision_at_device: "2026-01-04T09:00:00+09:00",
    };
    const ok = await push(tokens.pkm, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "REFERRAL",
        operation: "SUPPLEMENT",
        entity_id: referralId,
        decision_at_device: "2026-01-04T09:00:00+09:00",
        payload: supplementPayload,
      },
    ]);
    expect(ok.body.data.accepted_count).toBe(1);

    const conflict = await push(tokens.pkm, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "REFERRAL",
        operation: "SUPPLEMENT",
        entity_id: referralId,
        decision_at_device: "2026-01-04T09:30:00+09:00",
        payload: {
          vital_signs: "Timpa (sintetis)",
          nik: "3201010101900099",
          contact: "081299999999",
          decision_at_device: "2026-01-04T09:30:00+09:00",
        },
      },
    ]);
    expect(conflict.status).toBe(200);
    expect(conflict.body.data.conflict_count).toBe(1);
    const result = conflict.body.data.results[0];
    expect(result.accepted).toBe(false);
    expect(result.conflict_type).toBe("FIELD_MISMATCH");

    const stored = await h.db("sync_conflicts")
      .where({ entity_id: referralId })
      .first();
    expect(stored).toBeTruthy();
    const storedText = JSON.stringify(stored);
    expect(storedText).not.toContain("3201010101900099");
    expect(storedText).not.toContain("081299999999");
    expect(storedText).not.toContain("Pasien Sync Uji");

    const row = await h.db("referrals").where({ id: referralId }).first();
    expect(row.vital_signs).toBe("SpO2 90% (sintetis)");
  }, 120_000);

  it("pull: scoped per faskes, TRANSPORT hanya CONFIRMED non-klinis + referral_code, kursor & audit", async () => {
    const patientId = randomUUID();
    const referralId = randomUUID();
    await push(tokens.pkm, [patientItem(patientId), referralItem(patientId, referralId)]);
    const confirm = await request(h.app)
      .patch(`/api/v1/referrals/${referralId}/status`)
      .set("Authorization", `Bearer ${tokens.rs}`)
      .set("Idempotency-Key", randomUUID())
      .send({
        status: "CONFIRMED",
        decision_at_device: "2026-01-04T10:00:00+09:00",
      });
    expect(confirm.status).toBe(200);

    const transport = await request(h.app)
      .get("/api/v1/sync/pull?limit=50")
      .set("Authorization", `Bearer ${tokens.transport}`);
    expect(transport.status).toBe(200);
    expect(transport.body.data.length).toBeGreaterThan(0);
    for (const item of transport.body.data as Record<string, unknown>[]) {
      // Tugas CONFIRMED maupun IN_TRANSIT boleh tampil; status lain tidak.
      expect(["CONFIRMED", "IN_TRANSIT"]).toContain(item.status);
      expect(item.referral_code).toBeTruthy();
      expect(item).not.toHaveProperty("patient_id");
      expect(item).not.toHaveProperty("chief_complaint");
      expect(item).not.toHaveProperty("working_diagnosis");
      expect(item).not.toHaveProperty("icd10_code");
      expect(item).not.toHaveProperty("clinical_summary");
      expect(item).not.toHaveProperty("follow_ups");
    }
    expect(JSON.stringify(transport.body)).not.toContain("Demam (sintetis)");

    const rs = await request(h.app)
      .get("/api/v1/sync/pull?limit=50")
      .set("Authorization", `Bearer ${tokens.rs}`);
    const rsItem = (rs.body.data as { id: string; patient_id?: string; chief_complaint?: string }[]).find(
      (item) => item.id === referralId,
    );
    expect(rsItem?.patient_id).toBe(patientId);
    expect(rsItem?.chief_complaint).toBe("Demam (sintetis)");

    const pkmPage1 = await request(h.app)
      .get("/api/v1/sync/pull?limit=1")
      .set("Authorization", `Bearer ${tokens.pkm}`);
    expect(pkmPage1.status).toBe(200);
    expect(pkmPage1.body.pagination.hasMore).toBe(true);
    const pkmPage2 = await request(h.app)
      .get(`/api/v1/sync/pull?limit=1&cursor=${pkmPage1.body.pagination.nextCursor}`)
      .set("Authorization", `Bearer ${tokens.pkm}`);
    expect(pkmPage2.status).toBe(200);
    expect(pkmPage2.body.data[0].id).not.toBe(pkmPage1.body.data[0].id);

    const pullBytes = Buffer.byteLength(JSON.stringify(rs.body), "utf8");
    console.log(`  Sync pull payload: ${pullBytes} bytes`);
    expect(pullBytes).toBeLessThanOrEqual(50 * 1024);
    const audit = await h.db("audit_logs").where({ action: "SYNC_PULL" });
    expect(audit.length).toBeGreaterThan(0);
  }, 120_000);

  it("RBAC per item: peran di luar hak mutasi ditolak tanpa menyentuh data", async () => {
    const patientId = randomUUID();
    const byDinkes = await push(tokens.dinkes, [patientItem(patientId)]);
    expect(byDinkes.status).toBe(200);
    expect(byDinkes.body.data.results[0].accepted).toBe(false);
    expect(
      await h.db("patients").where({ id: patientId }).first(),
    ).toBeFalsy();

    const byTransport = await push(tokens.transport, [
      referralItem(randomUUID(), randomUUID()),
    ]);
    expect(byTransport.status).toBe(200);
    expect(byTransport.body.data.results[0].accepted).toBe(false);
  }, 60_000);

  it("GET /sync/conflicts hanya DINKES dan mengembalikan ringkasan tersanitasi", async () => {
    const dinkes = await request(h.app)
      .get("/api/v1/sync/conflicts")
      .set("Authorization", `Bearer ${tokens.dinkes}`);
    expect(dinkes.status).toBe(200);
    expect(Array.isArray(dinkes.body.data)).toBe(true);
    if (dinkes.body.data.length > 0) {
      const row = dinkes.body.data[0];
      expect(row).not.toHaveProperty("client_payload");
      expect(row).not.toHaveProperty("server_payload");
    }
    expect(
      (
        await request(h.app)
          .get("/api/v1/sync/conflicts")
          .set("Authorization", `Bearer ${tokens.pkm}`)
      ).status,
    ).toBe(403);
    expect((await request(h.app).get("/api/v1/sync/conflicts")).status).toBe(401);
  }, 60_000);

  it("F5/F6: push ringkasan (base_version conflict) & tindak lanjut, lalu pull menyertakannya", async () => {
    const patientId = randomUUID();
    const referralId = randomUUID();
    const created = await push(tokens.pkm, [
      patientItem(patientId),
      referralItem(patientId, referralId),
    ]);
    expect(created.body.data.accepted_count).toBe(2);

    const summaryItem = (summary: string, baseVersion?: number) => ({
      client_mutation_id: randomUUID(),
      idempotency_key: randomUUID(),
      entity_type: "CLINICAL_SUMMARY",
      operation: baseVersion ? "UPDATE" : "CREATE",
      entity_id: referralId,
      decision_at_device: "2026-01-05T08:00:00+09:00",
      payload: {
        summary,
        icd10_code: "A09.9",
        ...(baseVersion ? { base_version: baseVersion } : {}),
      },
    });
    const first = await push(tokens.rs, [summaryItem("Ringkasan v1 (sintetis)")]);
    expect(first.body.data.accepted_count).toBe(1);
    const second = await push(tokens.rs, [
      summaryItem("Ringkasan v2 (sintetis)", 1),
    ]);
    expect(second.body.data.accepted_count).toBe(1);
    const stale = await push(tokens.rs, [
      summaryItem("Ringkasan basi (sintetis)", 1),
    ]);
    expect(stale.body.data.conflict_count).toBe(1);
    expect(stale.body.data.results[0].conflict_type).toBe("VERSION_MISMATCH");
    const conflictRow = await h.db("sync_conflicts")
      .where({ entity_id: referralId, conflict_type: "VERSION_MISMATCH" })
      .first();
    expect(conflictRow).toBeTruthy();
    expect(JSON.stringify(conflictRow)).not.toContain("Ringkasan v");

    // Selesaikan layanan via sync (RS), lalu buat rujuk balik.
    for (const status of ["CONFIRMED", "IN_TRANSIT", "ARRIVED", "SERVED"]) {
      const res = await push(tokens.rs, [
        {
          client_mutation_id: randomUUID(),
          idempotency_key: randomUUID(),
          entity_type: "REFERRAL",
          operation: "UPDATE_STATUS",
          entity_id: referralId,
          decision_at_device: "2026-01-05T09:00:00+09:00",
          payload: { status },
        },
      ]);
      expect(res.body.data.accepted_count, JSON.stringify(res.body)).toBe(1);
    }

    const followUpId = randomUUID();
    const followUp = await push(tokens.rs, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "FOLLOW_UP",
        operation: "CREATE",
        entity_id: referralId,
        decision_at_device: "2026-01-05T10:00:00+09:00",
        payload: {
          follow_up_id: followUpId,
          instructions: "Kontrol 14 hari (sintetis)",
          medication_plan: "Obat uji (sintetis)",
        },
      },
    ]);
    expect(followUp.body.data.accepted_count, JSON.stringify(followUp.body)).toBe(1);

    const complete = await push(tokens.pkm, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "FOLLOW_UP",
        operation: "UPDATE",
        entity_id: followUpId,
        decision_at_device: "2026-01-06T10:00:00+09:00",
        payload: { status: "DILAKSANAKAN", notes: "Selesai (sintetis)" },
      },
    ]);
    expect(complete.body.data.accepted_count, JSON.stringify(complete.body)).toBe(1);

    const finalConflict = await push(tokens.pkm, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "FOLLOW_UP",
        operation: "UPDATE",
        entity_id: followUpId,
        decision_at_device: "2026-01-06T11:00:00+09:00",
        payload: { status: "TIDAK_DILAKSANAKAN" },
      },
    ]);
    expect(finalConflict.body.data.conflict_count).toBe(1);
    expect(finalConflict.body.data.results[0].conflict_type).toBe("STATUS_COLLISION");

    const rsPull = await request(h.app)
      .get("/api/v1/sync/pull?limit=50")
      .set("Authorization", `Bearer ${tokens.rs}`);
    expect(rsPull.status).toBe(200);
    const rsItem = (rsPull.body.data as {
      id: string;
      clinical_summary?: { version: number } | null;
      follow_ups?: { id: string; status: string }[];
    }[]).find((item) => item.id === referralId);
    expect(rsItem?.clinical_summary?.version).toBe(2);
    expect(
      rsItem?.follow_ups?.some(
        (row) => row.id === followUpId && row.status === "DILAKSANAKAN",
      ),
    ).toBe(true);
    const f5f6PullBytes = Buffer.byteLength(JSON.stringify(rsPull.body), "utf8");
    console.log(`  Sync pull F5/F6 payload: ${f5f6PullBytes} bytes`);
    expect(f5f6PullBytes).toBeLessThanOrEqual(50 * 1024);

    // TRANSPORT: tidak pernah menerima field klinis/follow-up.
    const transportPull = await request(h.app)
      .get("/api/v1/sync/pull?limit=50")
      .set("Authorization", `Bearer ${tokens.transport}`);
    expect(transportPull.status).toBe(200);
    for (const item of transportPull.body.data as Record<string, unknown>[]) {
      expect(item.status).toBe("CONFIRMED");
      expect(item).not.toHaveProperty("clinical_summary");
      expect(item).not.toHaveProperty("follow_ups");
      expect(item).not.toHaveProperty("patient_id");
    }

    const audits = await h.db("audit_logs").whereIn("action", [
      "CLINICAL_SUMMARY_CREATED",
      "CLINICAL_SUMMARY_UPDATED",
      "FOLLOW_UP_CREATED",
      "FOLLOW_UP_COMPLETED",
    ]);
    expect(new Set(audits.map((row: { action: string }) => row.action)).size).toBe(4);
  }, 180_000);

  it("TRANSPORT_UPDATE via sync/push (BR-07) dan mutasi klinis TRANSPORT/PUSKESMAS ditolak", async () => {
    const patientId = randomUUID();
    const referralId = randomUUID();
    await push(tokens.pkm, [patientItem(patientId), referralItem(patientId, referralId)]);
    const confirmed = await push(tokens.rs, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "REFERRAL",
        operation: "UPDATE_STATUS",
        entity_id: referralId,
        decision_at_device: "2026-01-06T09:00:00+09:00",
        payload: { status: "CONFIRMED" },
      },
    ]);
    expect(confirmed.body.data.accepted_count).toBe(1);

    const clientMutationId = randomUUID();
    const transportItem = {
      client_mutation_id: randomUUID(),
      idempotency_key: randomUUID(),
      entity_type: "TRANSPORT_UPDATE",
      operation: "CREATE",
      entity_id: referralId,
      decision_at_device: "2026-01-06T10:00:00+09:00",
      payload: {
        client_mutation_id: clientMutationId,
        referral_id: referralId,
        status: "MENUJU_RS",
        weather_code: "HIGH_WAVE_BMKG",
        eta_at: "2026-01-06T12:00:00+09:00",
      },
    };
    const sent = await push(tokens.transport, [transportItem]);
    expect(sent.body.data.accepted_count, JSON.stringify(sent.body)).toBe(1);
    const replay = await push(tokens.transport, [transportItem]);
    expect(replay.body.data.accepted_count).toBe(1);
    const rows = await h.db("transport_updates").where({
      client_mutation_id: clientMutationId,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].delay_category).toBe("WEATHER");
    expect(rows[0].operational_delay_minutes).toBe(0);
    expect(rows[0].decision_at_device).toBeTruthy();
    expect(rows[0].received_at_server).toBeTruthy();

    const byPkm = await push(tokens.pkm, [
      { ...transportItem, idempotency_key: randomUUID(), client_mutation_id: randomUUID() },
    ]);
    expect(byPkm.body.data.results[0].accepted).toBe(false);

    const summaryByPkm = await push(tokens.pkm, [
      {
        client_mutation_id: randomUUID(),
        idempotency_key: randomUUID(),
        entity_type: "CLINICAL_SUMMARY",
        operation: "CREATE",
        entity_id: referralId,
        decision_at_device: "2026-01-06T10:10:00+09:00",
        payload: { summary: "Tidak boleh" },
      },
    ]);
    expect(summaryByPkm.body.data.results[0].accepted).toBe(false);

    const pull = await request(h.app)
      .get("/api/v1/sync/pull?limit=50")
      .set("Authorization", `Bearer ${tokens.transport}`);
    const item = (pull.body.data as Record<string, unknown>[]).find(
      (row) => row.id === referralId,
    );
    expect(item?.transport_latest).toMatchObject({
      weather_code: "HIGH_WAVE_BMKG",
      delay_category: "WEATHER",
    });
    expect(item).not.toHaveProperty("patient_id");
    expect(item).not.toHaveProperty("chief_complaint");
    expect(item).not.toHaveProperty("clinical_summary");
    expect(item).not.toHaveProperty("follow_ups");
    console.log(
      `  Sync pull TRANSPORT payload: ${Buffer.byteLength(JSON.stringify(pull.body), "utf8")} bytes`,
    );
  }, 120_000);

  it("resolusi konflik DINKES: strategi aman, field ter-redaksi 422, RBAC & audit", async () => {
    const referral = await h.db("referrals")
      .orderBy("created_at", "asc")
      .first("id", "weather_code", "updated_at");
    const insertConflict = async (
      clientPayload: Record<string, unknown>,
      serverPayload: Record<string, unknown>,
    ): Promise<string> => {
      const [row] = await h.db("sync_conflicts")
        .insert({
          entity_id: referral.id,
          entity_type: "REFERRAL",
          conflict_type: "FIELD_MISMATCH",
          client_payload: JSON.stringify(clientPayload),
          server_payload: JSON.stringify(serverPayload),
          resolution_status: "TERBUKA",
          decision_at_device: new Date(),
          received_at_server: new Date(),
          client_mutation_key: randomUUID(),
        })
        .returning(["id"]);
      return row.id as string;
    };
    const resolve = (
      id: string,
      strategy: string,
      token: string,
      fields?: string[],
    ) =>
      request(h.app)
        .post(`/api/v1/sync/conflicts/${id}/resolve`)
        .set("Authorization", `Bearer ${token}`)
        .set("Idempotency-Key", randomUUID())
        .send({
          strategy,
          ...(fields ? { fields } : {}),
          decision_at_device: new Date().toISOString(),
        });

    const unsafeId = await insertConflict({ status: "SENT" }, { status: "SERVED" });
    const unsafe = await resolve(unsafeId, "ACCEPT_CLIENT", tokens.dinkes);
    expect(unsafe.status).toBe(422);
    expect(unsafe.body.error.details.reason).toBe("FIELD_NOT_SAFE");
    expect(
      (await h.db("sync_conflicts").where({ id: unsafeId }).first())
        .resolution_status,
    ).toBe("TERBUKA");

    const mergeId = await insertConflict(
      { weather_code: "HIGH_WAVE_BMKG" },
      { weather_code: "NORMAL" },
    );
    const merge = await resolve(mergeId, "FIELD_MERGE", tokens.dinkes, [
      "weather_code",
    ]);
    expect(merge.status, merge.text).toBe(200);
    const afterMerge = await h.db("referrals").where({ id: referral.id }).first();
    expect(afterMerge.weather_code).toBe("HIGH_WAVE_BMKG");
    expect(new Date(afterMerge.updated_at).getTime()).toBeGreaterThanOrEqual(
      new Date(referral.updated_at).getTime(),
    );

    expect((await resolve(mergeId, "FIELD_MERGE", tokens.dinkes, ["weather_code"])).status).toBe(200);
    expect((await resolve(mergeId, "KEEP_SERVER", tokens.dinkes)).status).toBe(409);

    const keepId = await insertConflict(
      { weather_code: "EXTREME_WEATHER" },
      { weather_code: "NORMAL" },
    );
    expect((await resolve(keepId, "KEEP_SERVER", tokens.dinkes)).status).toBe(200);
    expect(
      (await h.db("referrals").where({ id: referral.id }).first()).weather_code,
    ).toBe("HIGH_WAVE_BMKG");

    const acceptId = await insertConflict(
      { weather_code: "EXTREME_WEATHER" },
      { weather_code: "NORMAL" },
    );
    expect((await resolve(acceptId, "ACCEPT_CLIENT", tokens.dinkes)).status).toBe(200);
    expect(
      (await h.db("referrals").where({ id: referral.id }).first()).weather_code,
    ).toBe("EXTREME_WEATHER");

    expect((await resolve(keepId, "KEEP_SERVER", tokens.pkm)).status).toBe(403);

    const audits = await h.db("audit_logs").where({
      action: "SYNC_CONFLICT_RESOLVED",
    });
    expect(audits.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(audits)).not.toContain("HIGH_WAVE_BMKG");
  }, 120_000);

  it("payload batch > 50 KB ditolak 413", async () => {
    const res = await push(tokens.pkm, [
      {
        ...patientItem(randomUUID()),
        payload: { full_name: "x".repeat(60 * 1024) },
      },
    ]);
    expect(res.status).toBe(413);
  }, 60_000);
});
