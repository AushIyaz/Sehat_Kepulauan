import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Build lalu jalankan API terhadap schema E2E terisolasi (port 3200). */
const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
execFileSync(
  "npm",
  ["run", "build", "--workspace=@sehatkepulauan/shared"],
  { cwd: repoRoot, stdio: "inherit", shell: process.platform === "win32" },
);
execFileSync(
  "npm",
  ["run", "build", "--workspace=@sehatkepulauan/server"],
  { cwd: repoRoot, stdio: "inherit", shell: process.platform === "win32" },
);

const state = JSON.parse(
  readFileSync(new URL("../.e2e-state.json", import.meta.url), "utf8"),
);
Object.assign(process.env, {
  DATABASE_URL: state.databaseUrl,
  NODE_ENV: "test",
  PORT: "3200",
  HOST: "127.0.0.1",
  ...state.secrets,
  MFA_REQUIRED_FOR_PUSKESMAS: "false",
  MFA_REQUIRED_FOR_DINKES: "false",
  DPIA_APPROVED: "false",
});
await import("../../../server/dist/index.js");
