import { describe, expect, it } from "vitest";
import {
  facilityLabel,
  FOLLOW_UP_STATUS_LABEL,
  formatTanggalIndonesia,
  STATUS_LABEL,
} from "./referralLabels";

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

  it("status rujuk balik diterjemahkan", () => {
    expect(FOLLOW_UP_STATUS_LABEL.DIPESAN).toBe("Menunggu");
    expect(FOLLOW_UP_STATUS_LABEL.DILAKSANAKAN).toBe("Dilaksanakan");
    expect(FOLLOW_UP_STATUS_LABEL.TIDAK_DILAKSANAKAN).toBe(
      "Tidak dilaksanakan",
    );
  });

  it("tanggal Indonesia DD/MM/YYYY tanpa pergeseran zona waktu", () => {
    expect(formatTanggalIndonesia("2026-01-19")).toBe("19/01/2026");
    expect(formatTanggalIndonesia(null)).toBe("—");
    expect(formatTanggalIndonesia("bukan-tanggal")).toBe("—");
  });
});
