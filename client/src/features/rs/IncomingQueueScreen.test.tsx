import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser, ReferralSummary } from "@sehatkepulauan/shared";
import { IncomingQueueScreen } from "./IncomingQueueScreen";

const user: AuthUser = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "uji.rs",
  role: "RS",
  facility_id: "22222222-2222-4222-8222-222222222222",
  facility_type: "RS",
  facility_code: "RSU-UJI-01",
  mfa_enabled: true,
};

function row(overrides: Partial<ReferralSummary> = {}): ReferralSummary {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    referral_code: "REF-UJI-0001",
    patient_id: "44444444-4444-4444-8444-444444444444",
    from_facility_code: "PKM-UJI-01",
    to_facility_code: "RSU-UJI-01",
    status: "SENT",
    urgency: "RUTIN",
    is_emergency_override: false,
    weather_code: "NORMAL",
    chief_complaint: "Keluhan uji",
    working_diagnosis: "Diagnosis uji",
    icd10_code: "A09.9",
    clinical_completeness_pct: 100,
    missing_fields_count: 0,
    decision_at_device: "2026-01-03T08:00:00+09:00",
    received_at_server: "2026-01-03T00:00:00Z",
    ...overrides,
  };
}

function apiWith(rows: ReferralSummary[]) {
  return {
    requestPage: vi.fn(async () => ({
      data: rows,
      pagination: { nextCursor: null, hasMore: false, limit: 20 },
    })),
    request: vi.fn(),
  };
}

describe("IncomingQueueScreen", () => {
  it("tombol Tolak DINONAKTIFKAN untuk kasus darurat, konfirmasi tetap aktif", async () => {
    const api = apiWith([
      row({
        is_emergency_override: true,
        urgency: "GAWAT_DARURAT",
        clinical_completeness_pct: 50,
        missing_fields_count: 6,
      }),
    ]);
    render(<IncomingQueueScreen user={user} api={api as never} />);

    await screen.findByText("REF-UJI-0001");
    expect(screen.getByRole("button", { name: /Tolak Rujukan/ })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Konfirmasi \/ Terima/ }),
    ).toBeEnabled();
    expect(screen.getByText(/Darurat: penolakan diblokir/)).toBeInTheDocument();
  });

  it("badge darurat DATA LENGKAP saat kelengkapan 100%, tolak tetap disabled", async () => {
    const api = apiWith([
      row({
        is_emergency_override: true,
        urgency: "GAWAT_DARURAT",
        clinical_completeness_pct: 100,
        missing_fields_count: 0,
      }),
    ]);
    render(<IncomingQueueScreen user={user} api={api as never} />);
    await screen.findByText("REF-UJI-0001");
    expect(screen.getByText("GAWAT DARURAT — DATA LENGKAP")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tolak Rujukan/ })).toBeDisabled();
  });

  it("kasus non-darurat boleh membuka modal penolakan", async () => {
    const api = apiWith([row()]);
    render(<IncomingQueueScreen user={user} api={api as never} />);
    await screen.findByText("REF-UJI-0001");
    expect(screen.getByRole("button", { name: /Tolak Rujukan/ })).toBeEnabled();
  });
});
