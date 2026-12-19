import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@sehatkepulauan/shared";
import { ReferralFormScreen } from "./ReferralFormScreen";

const FACILITY_ID = "11111111-1111-4111-8111-111111111111";

vi.mock("../../lib/masterCache", () => ({
  fetchMaster: vi.fn(async (key: string) => {
    if (key === "facilities") {
      return [
        {
          id: FACILITY_ID,
          code: "PKM-UJI-01",
          name: "Puskesmas Uji",
          facility_type: "PUSKESMAS",
          island: null,
          is_active: true,
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          code: "RSU-UJI-01",
          name: "RS Uji",
          facility_type: "RS",
          island: null,
          is_active: true,
        },
      ];
    }
    if (key === "villages") {
      return [
        {
          id: "33333333-3333-4333-8333-333333333333",
          code: "DESA-UJI-01",
          name: "Desa Uji",
          district: null,
          island: null,
          facility_id: FACILITY_ID,
        },
      ];
    }
    return [{ code: "A09.9", description: "Diare" }];
  }),
}));

const user: AuthUser = {
  id: "44444444-4444-4444-8444-444444444444",
  username: "uji.pkm",
  role: "PUSKESMAS",
  facility_id: FACILITY_ID,
  facility_type: "PUSKESMAS",
  facility_code: "PKM-UJI-01",
  mfa_enabled: false,
};

describe("ReferralFormScreen", () => {
  it("validasi inline merah tanpa mereset input lain yang sudah diketik", async () => {
    const api = { request: vi.fn() };
    render(
      <ReferralFormScreen
        user={user}
        onNavigate={() => undefined}
        api={api as never}
      />,
    );
    await screen.findByRole("option", { name: /RS Uji/ });

    fireEvent.change(screen.getByLabelText("Nama lengkap"), {
      target: { value: "Ahmad Fauzi" },
    });
    fireEvent.change(screen.getByLabelText("Keluhan utama"), {
      target: { value: "Demam tinggi" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Kirim Rujukan" }));

    expect(await screen.findByText(/Isi NIK, atau tanggal lahir/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Nama lengkap")).toHaveValue("Ahmad Fauzi");
    expect(screen.getByLabelText("Keluhan utama")).toHaveValue("Demam tinggi");
    expect(api.request).not.toHaveBeenCalled();
  });

  it("tombol Periksa Duplikat nonaktif sampai nama + NIK/tanggal lahir/usia terisi", async () => {
    render(
      <ReferralFormScreen
        user={user}
        onNavigate={() => undefined}
        api={{ request: vi.fn() } as never}
      />,
    );
    await screen.findByRole("option", { name: /RS Uji/ });
    const button = screen.getByRole("button", { name: "Periksa Duplikat" });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Nama lengkap"), {
      target: { value: "Ahmad Fauzi" },
    });
    expect(button).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^NIK \(opsional\)/), {
      target: { value: "3201010101900001" },
    });
    expect(button).toBeEnabled();
  });

  it("toggle darurat menampilkan mode merah dan tombol kirim darurat", async () => {
    render(
      <ReferralFormScreen
        user={user}
        onNavigate={() => undefined}
        api={{ request: vi.fn() } as never}
      />,
    );
    await screen.findByRole("option", { name: /RS Uji/ });
    const toggle = screen.getByRole("button", {
      name: /GAWAT DARURAT — KIRIM DULU, DATA MENYUSUL/,
    });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("button", { name: "Kirim Darurat Sekarang" }),
    ).toBeInTheDocument();
  });
});
