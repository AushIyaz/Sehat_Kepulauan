import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthClient } from "./api";
import {
  clearLocalKeyFromMemory,
  decryptPayload,
  ensureLocalKey,
} from "./crypto";
import { db } from "./db";
import {
  backoffDelayMs,
  enqueueMutation,
  flushQueue,
  pullChanges,
} from "./sync-engine";

beforeEach(async () => {
  clearLocalKeyFromMemory();
  await db.syncQueue.clear();
  await db.syncMeta.clear();
  await ensureLocalKey();
});

function fakeClient(
  result: (item: { client_mutation_id: string; entity_id: string }) => Record<string, unknown>,
) {
  const request = vi.fn(async (_path: string, options: { body: unknown; idempotencyKey?: string }) => {
    const body = options.body as {
      items: { client_mutation_id: string; entity_id: string }[];
    };
    const item = body.items[0] as { client_mutation_id: string; entity_id: string };
    return {
      accepted_count: 1,
      conflict_count: 0,
      results: [result(item)],
      server_time: new Date().toISOString(),
    };
  });
  const client = {
    getAccessToken: () => "access-uji",
    hasSessionHint: () => true,
    getSession: async () => ({ wipe_required: false }),
    getDeviceId: () => "55555555-5555-4555-8555-555555555555",
    request,
  } as unknown as AuthClient;
  return { client, request };
}

describe("sync-engine (F7)", () => {
  it("menyimpan payload terenkripsi lalu flush menandai SYNCED", async () => {
    const id = await enqueueMutation({
      entityType: "PATIENT",
      entityId: "11111111-1111-4111-8111-111111111111",
      operation: "CREATE",
      payload: { full_name: "Nama Rahasia", nik: "3201010101900001" },
      decisionAtDevice: "2026-01-04T08:00:00+09:00",
    });
    const row = await db.syncQueue.get(id);
    expect(row?.encryptedPayload).not.toContain("Nama Rahasia");
    expect(row?.encryptedPayload).not.toContain("3201010101900001");
    expect(
      JSON.parse(await decryptPayload(row?.encryptedPayload ?? "")),
    ).toMatchObject({ full_name: "Nama Rahasia" });

    const { client, request } = fakeClient((item) => ({
      client_mutation_id: item.client_mutation_id,
      entity_id: item.entity_id,
      accepted: true,
      server_status: null,
      received_at_server: new Date().toISOString(),
      conflict_type: null,
      message: "ok",
    }));
    const result = await flushQueue({ client, online: () => true });
    expect(result.accepted).toBe(1);
    expect((await db.syncQueue.get(id))?.status).toBe("SYNCED");

    const sent = request.mock.calls[0]?.[1] as {
      body: { items: { payload: { full_name: string } }[] };
      idempotencyKey?: string;
    };
    expect(sent.body.items[0]?.payload.full_name).toBe("Nama Rahasia");
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it("hasil konflik server -> status CONFLICT (tidak dianggap sukses)", async () => {
    const id = await enqueueMutation({
      entityType: "REFERRAL",
      entityId: "22222222-2222-4222-8222-222222222222",
      operation: "UPDATE_STATUS",
      payload: { status: "CONFIRMED" },
      decisionAtDevice: "2026-01-04T08:00:00+09:00",
    });
    const { client } = fakeClient((item) => ({
      client_mutation_id: item.client_mutation_id,
      entity_id: item.entity_id,
      accepted: false,
      server_status: "SERVED",
      received_at_server: null,
      conflict_type: "STATUS_COLLISION",
      message: "Transisi ditolak",
    }));
    const result = await flushQueue({ client, online: () => true });
    expect(result.conflicts).toBe(1);
    const row = await db.syncQueue.get(id);
    expect(row?.status).toBe("CONFLICT");
    expect(row?.lastError).toContain("Transisi");
  });

  it("tidak flush saat terkunci atau offline", async () => {
    const { client, request } = fakeClient((item) => ({
      client_mutation_id: item.client_mutation_id,
      entity_id: item.entity_id,
      accepted: true,
      server_status: null,
      received_at_server: null,
      conflict_type: null,
      message: null,
    }));
    expect((await flushQueue({ client, locked: true })).skippedReason).toBe("locked");
    expect((await flushQueue({ client, online: () => false })).skippedReason).toBe(
      "offline",
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("pullChanges menyimpan rujukan terenkripsi dan kursor berikutnya", async () => {
    await db.referralsCache.clear();
    await db.syncMeta.clear();
    const item = {
      id: "33333333-3333-4333-8333-333333333333",
      referral_code: "REF-PULL-1",
      status: "SENT",
      urgency: "RUTIN",
      is_emergency_override: false,
      weather_code: "NORMAL",
      from_facility_code: "PKM-UJI-01",
      to_facility_code: "RSU-UJI-01",
      clinical_completeness_pct: 100,
      decision_at_device: "2026-01-04T08:00:00+09:00",
      received_at_server: "2026-01-04T00:00:00Z",
      updated_at: "2026-01-04T00:00:01Z",
      patient_id: "44444444-4444-4444-8444-444444444444",
      chief_complaint: null,
      working_diagnosis: null,
      icd10_code: null,
    };
    const client = {
      requestPage: vi.fn(async () => ({
        data: [item],
        pagination: { nextCursor: "kursor-1", hasMore: true, limit: 50 },
      })),
    } as unknown as AuthClient;

    expect(await pullChanges({ client })).toEqual({ pulled: 1 });
    const cached = await db.referralsCache.get(item.id);
    expect(cached?.encryptedPayload).not.toContain("REF-PULL-1");
    expect((await db.syncMeta.get("last_cursor"))?.value).toBe("kursor-1");
  });

  it("antrean >72 jam TIDAK dibuang otomatis; reconnect mengirim berurutan tanpa duplikasi", async () => {
    const t0 = Date.now();
    const first = await enqueueMutation({
      entityType: "REFERRAL",
      entityId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      operation: "CREATE",
      payload: { marker: "A" },
      decisionAtDevice: "2026-01-01T00:00:00+09:00",
    });
    const second = await enqueueMutation({
      entityType: "REFERRAL",
      entityId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      operation: "CREATE",
      payload: { marker: "B" },
      decisionAtDevice: "2026-01-01T00:05:00+09:00",
    });

    // Simulasikan 73 jam berlalu: expiresAt sudah lewat, tetapi tidak ada
    // proses yang boleh menghapus item.
    await db.syncQueue.toCollection().modify({
      createdAt: t0 - 73 * 3_600_000,
      expiresAt: t0 - 3_600_000,
      nextRetryAt: 0,
    });
    expect(await db.syncQueue.count()).toBe(2);

    const later = t0 + 73 * 3_600_000 + 1;
    const sent: {
      decision_at_device: string;
      payload: { marker: string };
    }[] = [];
    const client = {
      getAccessToken: () => "access-uji",
      hasSessionHint: () => true,
      getSession: async () => ({ wipe_required: false }),
      getDeviceId: () => "55555555-5555-4555-8555-555555555555",
      request: vi.fn(async (_path: string, options: { body: unknown }) => {
        const items = (
          options.body as {
            items: {
              client_mutation_id: string;
              entity_id: string;
              decision_at_device: string;
              payload: { marker: string };
            }[];
          }
        ).items;
        sent.push(...items);
        return {
          accepted_count: items.length,
          conflict_count: 0,
          results: items.map((item) => ({
            client_mutation_id: item.client_mutation_id,
            entity_id: item.entity_id,
            accepted: true,
            server_status: null,
            received_at_server: new Date(later).toISOString(),
            conflict_type: null,
            message: "ok",
          })),
          server_time: new Date(later).toISOString(),
        };
      }),
    } as unknown as AuthClient;

    const result = await flushQueue({ client, online: () => true, now: later });
    expect(result.accepted).toBe(2);
    expect(sent.map((item) => item.payload.marker)).toEqual(["A", "B"]);
    // Cap waktu perangkat asli dipertahankan; received_at_server milik server.
    expect(sent.map((item) => item.decision_at_device)).toEqual([
      "2026-01-01T00:00:00+09:00",
      "2026-01-01T00:05:00+09:00",
    ]);
    expect(await db.syncQueue.where("status").equals("SYNCED").count()).toBe(2);
    expect(await db.syncQueue.count()).toBe(2);
    expect((await db.syncQueue.get(first))?.decisionAtDevice).toBe(
      "2026-01-01T00:00:00+09:00",
    );
    expect((await db.syncQueue.get(second))?.status).toBe("SYNCED");
  });

  it("backoff eksponensial dengan jitter", () => {
    expect(backoffDelayMs(0, () => 0)).toBe(5_000);
    expect(backoffDelayMs(1, () => 0)).toBe(10_000);
    expect(backoffDelayMs(20, () => 0.999)).toBe(300_000 + 999);
  });
});
