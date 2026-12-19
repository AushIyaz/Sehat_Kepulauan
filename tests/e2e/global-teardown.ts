import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Drop schema E2E dan hapus state rahasia lokal. */
export default async function globalTeardown(): Promise<void> {
  const e2eDir = fileURLToPath(new URL(".", import.meta.url));
  execFileSync("npx", ["tsx", "scripts/cleanup.ts"], {
    cwd: e2eDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}
