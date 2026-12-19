import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TokenResponse } from "@sehatkepulauan/shared";
import { AuthProvider } from "./authStore";
import { createAuthClient, type KeyValueStorage } from "./api";
import { executeLocalWipe } from "./wipe";

vi.mock("./wipe", () => ({
  executeLocalWipe: vi.fn(async () => ({
    deviceId: "55555555-5555-4555-8555-555555555555",
    acknowledged: "sent" as const,
    localDataDeleted: true,
  })),
}));

const DEVICE_ID = "55555555-5555-4555-8555-555555555555";

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "syn.dinkes",
  role: "DINKES" as const,
  facility_id: null,
  facility_type: null,
  facility_code: null,
  mfa_enabled: false,
};

const TOKENS: TokenResponse = {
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
};

describe("AuthProvider + wipe", () => {
  it("wipe_required dari GET /auth/session memicu executeLocalWipe dan ack memakai Idempotency-Key", async () => {
    const storage = memoryStorage({
      "sehatkepulauan.deviceId": DEVICE_ID,
      "sehatkepulauan.refreshToken": "refresh-lama",
    });
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const json = (body: unknown, status = 200) =>
        ({
          ok: status >= 200 && status < 300,
          status,
          json: async () => body,
        }) as unknown as Response;

      if (url.endsWith("/auth/refresh")) return json({ data: TOKENS });
      if (url.includes("/wipe-ack")) {
        return json({
          data: {
            device_id: DEVICE_ID,
            status: "WIPED",
            wipe_acked_at: new Date().toISOString(),
          },
        });
      }
      if (url.endsWith("/auth/session")) {
        return json({
          data: {
            user: USER,
            device_id: DEVICE_ID,
            device_status: "WIPE_PENDING",
            wipe_required: true,
          },
        });
      }
      void init;
      return json({ error: { code: "NOT_FOUND", message: "tidak ada" } }, 404);
    });

    const client = createAuthClient({
      fetchFn: fetchFn as unknown as typeof fetch,
      storage,
    });

    render(
      <AuthProvider client={client}>
        <div>isi</div>
      </AuthProvider>,
    );

    await waitFor(() => expect(executeLocalWipe).toHaveBeenCalledTimes(1));
    const options = vi.mocked(executeLocalWipe).mock.calls[0]?.[0];
    expect(options?.deviceId).toBe(DEVICE_ID);
    expect(options?.accessToken).toBe("access-baru");
    expect(options?.acknowledge).toBeTypeOf("function");

    await options?.acknowledge?.(DEVICE_ID, "access-baru");

    const ackCall = fetchFn.mock.calls.find(([input]) =>
      String(input).includes("/wipe-ack"),
    );
    expect(ackCall).toBeTruthy();
    const headers = new Headers(ackCall?.[1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer access-baru");
    expect(headers.get("Idempotency-Key")).toMatch(/[0-9a-f-]{36}/i);
  });
});
