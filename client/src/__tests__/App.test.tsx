import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../App";

describe("App (F8 1B)", () => {
  it("tanpa sesi menampilkan login 4 aktor, bukan layar berperan", async () => {
    render(<App />);
    expect(
      await screen.findByRole("heading", { name: "SehatKepulauan" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.queryByLabelText("Peran pengguna")).not.toBeInTheDocument();
    expect(screen.queryByText(/Rujukan Baru/)).not.toBeInTheDocument();
    expect(screen.getByText(/Puskesmas, Rumah Sakit, Transport/)).toBeInTheDocument();
  });
});
