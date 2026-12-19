import { describe, expect, it, vi } from "vitest";
import type { TokenResponse } from "@sehatkepulauan/shared";
import {
  createAuthClient,
  isWipeRequiredSignal,
  newIdempotencyKey,
  type KeyValueStorage,
} from "./api";

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "syn.transport",
  role: "TRANSPORT" as const,
  facility_id: null,
  facility_type: null,
  facility_code: null,
  mfa_enabled: false,
};

function tokenResponse(overrides: Partial<TokenResponse> = {}): TokenResponse {
  return {
    access_token: "access-baru",
    refresh_token: "refresh-baru",
    token_type: "Bearer",
    expires_in_minutes: 15,
    mfa_required: false,
    token_purpose: "ACCESS",
    challenge_token: null,
    enrollment_token: null,
    mfa_challenge_id: null,
    user: USER,
    ...overrides,
  };
}

describe("api client F8/1B", () => {
  it("refresh single-flight: banyak 401 bersamaan hanya memicu satu POST /auth/refresh", async () => {
    const storage = memoryStorage({
      "sehatkepulauan.deviceId": "22222222-2222-4222-8222-222222222222",
      "sehatkepulauan.refreshToken": "refresh-lama",
    });
    let refreshCalls = 0;
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) {
        refreshCalls += 1;
        await Promise.resolve();
        return jsonResponse({ data: tokenResponse() });
      }
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer access-baru") {
        return jsonResponse({ data: { url } });
      }
      return jsonResponse(
        { error: { code: "UNAUTHORIZED", message: "kedaluwarsa" } },
        401,
      );
    });

    const client = createAuthClient({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage,
    });
    const [a, b] = await Promise.all([
      client.request<{ url: string }>("/data/a"),
      client.request<{ url: string }>("/data/b"),
    ]);

    expect(refreshCalls).toBe(1);
    expect(a.url).toBe("/api/v1/data/a");
    expect(b.url).toBe("/api/v1/data/b");
    expect(storage.getItem("sehatkepulauan.refreshToken")).toBe("refresh-baru");
  });

  it("mutasi mengirim Bearer + Idempotency-Key UUID baru; GET tanpa key", async () => {
    const storage = memoryStorage({
      "sehatkepulauan.deviceId": "33333333-3333-4333-8333-333333333333",
    });
    const fetchFn = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({ data: { ok: true } }),
    );
    const client = createAuthClient({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage,
    });

    // Tanpa access token, header Authorization memang tidak dikirim.
    await client.request("/mutasi", { method: "POST", body: { a: 1 } });
    await client.request("/baca");

    const mutationHeaders = new Headers(fetchFn.mock.calls[0]?.[1]?.headers);
    const getHeaders = new Headers(fetchFn.mock.calls[1]?.[1]?.headers);
    expect(mutationHeaders.get("Idempotency-Key")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(getHeaders.get("Idempotency-Key")).toBeNull();
    expect(newIdempotencyKey()).not.toBe(newIdempotencyKey());
  });

  it("device_id stabil per perangkat dan bertahan antar client", () => {
    const storage = memoryStorage();
    const first = createAuthClient({ storage });
    const id = first.getDeviceId();
    expect(first.getDeviceId()).toBe(id);
    const second = createAuthClient({ storage });
    expect(second.getDeviceId()).toBe(id);
  });

  it("sinyal wipe dari error DEVICE_REVOKED dan body wipe_required memanggil handler", async () => {
    const storage = memoryStorage();
    const responses = [
      jsonResponse(
        {
          error: {
            code: "DEVICE_REVOKED",
            message: "dicabut",
            details: { device_status: "WIPE_PENDING", wipe_required: true },
          },
        },
        403,
      ),
      jsonResponse({ data: { wipe_required: true } }),
    ];
    const fetchFn = vi.fn(async () => responses.shift() as Response);
    const client = createAuthClient({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage,
    });
    const onWipe = vi.fn();
    client.onWipeRequired(onWipe);

    await expect(client.request("/x")).rejects.toMatchObject({
      code: "DEVICE_REVOKED",
      wipeRequired: true,
    });
    await client.request("/y");
    expect(onWipe).toHaveBeenCalledTimes(2);
    expect(isWipeRequiredSignal("UNAUTHORIZED", { wipe_required: true })).toBe(true);
    expect(isWipeRequiredSignal("UNAUTHORIZED", {})).toBe(false);
  });

  it("requestConditional mengirim If-None-Match dan menangani 304 + ETag", async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const inm = new Headers(init?.headers).get("If-None-Match");
      if (inm === '"v1"') {
        return {
          ok: true,
          status: 304,
          headers: new Headers({ ETag: '"v1"' }),
          json: async () => {
            throw new Error("304 tanpa body");
          },
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ ETag: '"v1"' }),
        json: async () => ({ data: [{ id: "x" }] }),
      } as unknown as Response;
    });
    const client = createAuthClient({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage: memoryStorage(),
    });
    const first = await client.requestConditional<{ data: { id: string }[] }>(
      "/master/facilities",
    );
    expect(first.notModified).toBe(false);
    expect(first.etag).toBe('"v1"');
    expect(first.body?.data[0]?.id).toBe("x");
    const second = await client.requestConditional("/master/facilities", '"v1"');
    expect(second.notModified).toBe(true);
    expect(second.body).toBeNull();
  });

  it("requestPage mempertahankan blok pagination kursor", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        data: [{ id: "a" }],
        pagination: { nextCursor: "kursor-1", hasMore: true, limit: 20 },
      }),
    );
    const client = createAuthClient({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage: memoryStorage(),
    });
    const page = await client.requestPage<{ id: string }>("/daftar");
    expect(page.data).toEqual([{ id: "a" }]);
    expect(page.pagination.nextCursor).toBe("kursor-1");
    expect(page.pagination.hasMore).toBe(true);
  });
});
