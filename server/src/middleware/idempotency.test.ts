import { describe, expect, it } from "vitest";
import { prepareStoredBody, REDACTED_MARKER } from "./idempotency.js";

describe("redaksi respons kredensial untuk idempotency_keys (1B)", () => {
  it("mengganti token/secret/recovery codes dan menandai baris", () => {
    const stored = prepareStoredBody({
      data: {
        access_token: "access-rahasia",
        refresh_token: "refresh-rahasia",
        challenge_token: null,
        recovery_codes: ["AAAA-BBBB"],
        user: { id: "u1", username: "syn.rs01" },
      },
    });
    const text = JSON.stringify(stored);
    expect(text).not.toContain("access-rahasia");
    expect(text).not.toContain("refresh-rahasia");
    expect(text).not.toContain("AAAA-BBBB");
    expect(stored[REDACTED_MARKER]).toBe(true);
    expect((stored.data as { user: { username: string } }).user.username).toBe(
      "syn.rs01",
    );
  });

  it("respons non-kredensial tidak ditandai (tetap bisa direplay)", () => {
    const stored = prepareStoredBody({
      data: { device_id: "dev-1", status: "WIPE_PENDING", wipe_required: true },
    });
    expect(stored[REDACTED_MARKER]).toBeUndefined();
    expect(stored.data).toEqual({
      device_id: "dev-1",
      status: "WIPE_PENDING",
      wipe_required: true,
    });
  });

  it("secret enrollment TOTP tidak lolos", () => {
    const stored = prepareStoredBody({
      data: {
        secret: "JBSWY3DPEHPK3PXP",
        otpauth_url: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP",
        mfa_status: "PENDING_VERIFICATION",
      },
    });
    const text = JSON.stringify(stored);
    expect(text).not.toContain("JBSWY3DPEHPK3PXP");
    expect(text).not.toContain("otpauth://");
    expect(stored[REDACTED_MARKER]).toBe(true);
  });
});
