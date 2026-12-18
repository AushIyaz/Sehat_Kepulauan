import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  loadEnvFileFrom,
  resolveServerEnvPath,
} from "./loadEnvFile.js";

describe("auto-load server/.env (loadEnvFile)", () => {
  const keys = ["F8_TEST_BARU", "F8_TEST_EXPORT", "F8_TEST_QUOTED", "F8_TEST_EXISTING"];
  afterEach(() => {
    for (const key of keys) delete process.env[key];
  });

  it("memuat file ephemeral, tidak menimpa env yang sudah ter-set", () => {
    const dir = mkdtempSync(join(tmpdir(), "f8-env-"));
    try {
      const filePath = join(dir, ".env");
      writeFileSync(
        filePath,
        [
          "# komentar",
          "",
          "F8_TEST_BARU=nilai-baru",
          "export F8_TEST_EXPORT=dari-export",
          'F8_TEST_QUOTED="dengan spasi"',
          "F8_TEST_EXISTING=dari-file",
        ].join("\n"),
      );
      process.env.F8_TEST_EXISTING = "dari-shell";

      expect(loadEnvFileFrom(filePath)).toBe(true);
      expect(process.env.F8_TEST_BARU).toBe("nilai-baru");
      expect(process.env.F8_TEST_EXPORT).toBe("dari-export");
      expect(process.env.F8_TEST_QUOTED).toBe("dengan spasi");
      expect(process.env.F8_TEST_EXISTING).toBe("dari-shell");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("no-op bila file tidak ada", () => {
    expect(loadEnvFileFrom(join(tmpdir(), "f8-tidak-ada-xyz.env"))).toBe(false);
  });

  it("path .env dihitung dari modul (src/config maupun dist/config)", () => {
    const fromSrc = resolveServerEnvPath(
      pathToFileURL(join(process.cwd(), "server", "src", "config", "loadEnvFile.ts")).href,
    );
    const fromDist = resolveServerEnvPath(
      pathToFileURL(join(process.cwd(), "server", "dist", "config", "loadEnvFile.js")).href,
    );
    expect(fromSrc.endsWith(`server${sep}.env`)).toBe(true);
    expect(fromDist.endsWith(`server${sep}.env`)).toBe(true);
  });
});
