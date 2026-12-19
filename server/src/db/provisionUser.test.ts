import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  assertNotProduction,
  parseProvisionArgs,
  resolvePasswordFromEnv,
  validatePassword,
  validateUsername,
} from "./provisionUser.js";

describe("provisioning akun uji (tanpa password hardcoded)", () => {
  it("menolak --password=<nilai> dan opsi tak dikenal", () => {
    expect(() => parseProvisionArgs(["--password=apapun"])).toThrow(/dilarang/);
    expect(() => parseProvisionArgs(["--tidak-ada"])).toThrow(/tidak dikenal/);
  });

  it("memvalidasi role & username dari argumen", () => {
    const options = parseProvisionArgs([
      "--username=Syn.RS01",
      "--role=rs",
      "--password-env=F8_USER_PASSWORD",
      "--facility-code=RSU-MLK-01",
    ]);
    expect(options.role).toBe("RS");
    expect(validateUsername(options.username ?? "")).toBe("syn.rs01");
    expect(() => parseProvisionArgs(["--role=PASIEN"])).toThrow(/Role tidak valid/);
  });

  it("menerima gaya --flag nilai maupun --flag=nilai", () => {
    const spaced = parseProvisionArgs([
      "--username",
      "uji.pkm",
      "--role",
      "PUSKESMAS",
      "--facility-code",
      "PKM-MLK-01",
      "--password-env",
      "UJI_PW",
    ]);
    expect(spaced.username).toBe("uji.pkm");
    expect(spaced.role).toBe("PUSKESMAS");
    expect(spaced.facilityCode).toBe("PKM-MLK-01");
    expect(spaced.passwordEnv).toBe("UJI_PW");
  });

  it("production ditolak; password wajib dari env dan >=12 karakter", () => {
    expect(() => assertNotProduction("production")).toThrow(/production/);
    expect(() => assertNotProduction("development")).not.toThrow();

    const generated = randomBytes(18).toString("hex");
    const source = { F8_USER_PASSWORD: generated } as NodeJS.ProcessEnv;
    expect(resolvePasswordFromEnv("F8_USER_PASSWORD", source)).toBe(generated);
    expect(() => resolvePasswordFromEnv("F8_KOSONG", source)).toThrow(/kosong/);
    expect(() => validatePassword("pendek")).toThrow(/12 karakter/);
    expect(() => validatePassword(generated)).not.toThrow();
  });
});
