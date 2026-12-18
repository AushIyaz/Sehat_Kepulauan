import { describe, expect, it } from "vitest";
import { ApiClientError } from "./api";
import { pesanGalat } from "./pesan";

describe("pesanGalat", () => {
  it("401 verifikasi MFA tidak menyebut username/password", () => {
    const error = new ApiClientError(401, "UNAUTHORIZED", "Kode MFA tidak valid");
    const message = pesanGalat(error, "mfa");
    expect(message).toMatch(/MFA/);
    expect(message).not.toMatch(/Username atau password/);
  });

  it("401 login menyebut kredensial", () => {
    const error = new ApiClientError(401, "UNAUTHORIZED", "tidak valid");
    expect(pesanGalat(error, "login")).toMatch(/Username atau password/);
  });

  it("401 umum berarti sesi berakhir", () => {
    const error = new ApiClientError(401, "UNAUTHORIZED", "tidak valid");
    const message = pesanGalat(error);
    expect(message).toMatch(/Sesi tidak valid/);
    expect(message).not.toMatch(/Username atau password/);
  });

  it("422 menampilkan pesan aturan bisnis server", () => {
    const error = new ApiClientError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Rujukan gawat darurat tidak boleh ditolak",
    );
    expect(pesanGalat(error)).toMatch(/tidak boleh ditolak/);
  });
});
