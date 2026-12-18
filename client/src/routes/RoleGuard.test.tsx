import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RoleGuard } from "./RoleGuard";
import { canAccessRoute } from "./routes";

describe("RoleGuard (default-deny)", () => {
  it("non-DINKES ditolak dari Audit Log dan Manajemen Perangkat", () => {
    for (const role of ["PUSKESMAS", "RS", "TRANSPORT"] as const) {
      for (const route of ["audit-log", "admin-devices"]) {
        const { unmount } = render(
          <RoleGuard role={role} route={route}>
            <div>konten rahasia</div>
          </RoleGuard>,
        );
        expect(screen.getByRole("alert")).toHaveTextContent(/Tidak berhak/);
        expect(screen.queryByText("konten rahasia")).not.toBeInTheDocument();
        unmount();
      }
    }
  });

  it("DINKES boleh membuka Audit Log dan Manajemen Perangkat", () => {
    for (const route of ["audit-log", "admin-devices"]) {
      const { unmount } = render(
        <RoleGuard role="DINKES" route={route}>
          <div>konten dinkes</div>
        </RoleGuard>,
      );
      expect(screen.getByText("konten dinkes")).toBeInTheDocument();
      unmount();
    }
  });

  it("Assignments hanya TRANSPORT", () => {
    const allowed = render(
      <RoleGuard role="TRANSPORT" route="tugas-transport">
        <div>tugas</div>
      </RoleGuard>,
    );
    expect(screen.getByText("tugas")).toBeInTheDocument();
    allowed.unmount();

    for (const role of ["PUSKESMAS", "RS", "DINKES"] as const) {
      const { unmount } = render(
        <RoleGuard role={role} route="tugas-transport">
          <div>tugas</div>
        </RoleGuard>,
      );
      expect(screen.getByRole("alert")).toBeInTheDocument();
      unmount();
    }
  });

  it("rute tak dikenal atau tanpa peran selalu ditolak", () => {
    expect(canAccessRoute("DINKES", "rute-tidak-ada")).toBe(false);
    expect(canAccessRoute(null, "audit-log")).toBe(false);
    expect(canAccessRoute("DINKES", "audit-log")).toBe(true);
  });
});
