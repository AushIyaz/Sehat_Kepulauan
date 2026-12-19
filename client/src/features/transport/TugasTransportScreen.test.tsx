import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthUser, TokenResponse } from "@sehatkepulauan/shared";
import { AuthProvider } from "../../lib/authStore";
import { TugasTransportScreen } from "./TugasTransportScreen";

const DEVICE_ID = "66666666-6666-4666-8666-666666666666";

const user: AuthUser = {
  id: "77777777-7777-4777-8777-777777777777",
  username: "uji.transport",
  role: "TRANSPORT",
  facility_id: null,
  facility_type: null,
  facility_code: null,
  mfa_enabled: false,
};

const tokens: TokenResponse = {
  access_token: "access-uji",
  refresh_token: "refresh-uji",
  token_type: "Bearer",
  expires_in_minutes: 15,
  mfa_required: false,
  token_purpose: "ACCESS",
  challenge_token: null,
  enrollment_token: null,
  mfa_challenge_id: null,
  user,
};

function json(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("TugasTransportScreen", () => {
  it("menampilkan referral_code manusiawi dan status Bahasa Indonesia", async () => {
    localStorage.setItem("sehatkepulauan.deviceId", DEVICE_ID);
    localStorage.setItem("sehatkepulauan.refreshToken", "refresh-uji");
    localStorage.setItem("sehatkepulauan.userProfile", JSON.stringify(user));

    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/refresh")) return json({ data: tokens });
      if (url.endsWith("/auth/session")) {
        return json({
          data: {
            user,
            device_id: DEVICE_ID,
            device_status: "ACTIVE",
            wipe_required: false,
          },
        });
      }
      if (url.includes("/transport/assignments")) {
        return json({
          data: [
            {
              id: "88888888-8888-4888-8888-888888888888",
              referral_id: "99999999-9999-4999-8999-999999999999",
              referral_code: "REF-TRANSPORT-0001",
              status: "CONFIRMED",
              from_facility_code: "PKM-UJI-01",
              to_facility_code: "RSU-UJI-01",
              weather_code: "NORMAL",
              scheduled_at: null,
            },
          ],
          pagination: { nextCursor: null, hasMore: false, limit: 20 },
        });
      }
      return json({ error: { code: "NOT_FOUND", message: "tidak ada" } }, 404);
    });
    vi.stubGlobal("fetch", fetchFn);

    render(
      <AuthProvider>
        <TugasTransportScreen />
      </AuthProvider>,
    );

    expect(await screen.findByText("REF-TRANSPORT-0001")).toBeInTheDocument();
    expect(screen.getByText("Dikonfirmasi RS")).toBeInTheDocument();
    expect(screen.queryByText(/99999999/)).not.toBeInTheDocument();
  });
});
