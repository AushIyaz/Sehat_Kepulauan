import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SupplementInput } from "./ReferralTrackerScreen";

describe("SupplementInput", () => {
  it("ICD-10 memakai dropdown master, bukan input teks bebas", () => {
    const onChange = vi.fn();
    render(
      <SupplementInput
        field="icd10_code"
        value=""
        icd10Codes={[{ code: "A09.9", description: "Diare" }]}
        onChange={onChange}
      />,
    );
    const select = screen.getByRole("combobox");
    expect(select).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /A09.9/ })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: "A09.9" } });
    expect(onChange).toHaveBeenCalledWith("A09.9");
  });

  it("field biasa tetap input teks", () => {
    render(
      <SupplementInput
        field="vital_signs"
        value=""
        icd10Codes={[]}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });
});
