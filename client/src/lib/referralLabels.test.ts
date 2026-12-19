import { describe, expect, it } from "vitest";
import { facilityLabel, STATUS_LABEL } from "./referralLabels";

describe("label UI rujukan", () => {
  it("subjudul faskes memakai kode faskes, bukan username", () => {
    expect(
      facilityLabel({
        facility_code: "RSU-MLK-01",
        facility_type: "RS",
        username: "demo.rs",
      }),
    ).toBe("RSU-MLK-01");
    expect(
      facilityLabel({
        facility_code: null,
        facility_type: "RS",
        username: "demo.rs",
      }),
    ).toBe("RS");
  });

  it("status CONFIRMED berlabel Bahasa Indonesia", () => {
    expect(STATUS_LABEL.CONFIRMED).toBe("Dikonfirmasi RS");
  });
});
