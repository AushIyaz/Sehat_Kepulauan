import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../App";

describe("App (stub Iterasi 1)", () => {
  it("menampilkan judul Bahasa Indonesia dan pemilih peran tanpa login pasien", () => {
    render(<App />);
    expect(screen.getByText("SehatKepulauan")).toBeInTheDocument();
    expect(screen.getByLabelText("Peran pengguna")).toBeInTheDocument();
    expect(screen.getByText(/Rujukan Baru/)).toBeInTheDocument();
  });
});
