import { defineConfig, devices } from "@playwright/test";

/**
 * E2E Iterasi 1 terhadap PRODUCTION BUILD (vite preview + SW injectManifest),
 * bukan Vite dev server. DB memakai schema E2E terisolasi yang disiapkan
 * global-setup dan di-drop global-teardown.
 */
export default defineConfig({
  testDir: "./iteration-1",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  globalTeardown: "./global-teardown.ts",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    serviceWorkers: "allow",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "npx tsx scripts/prepare.ts && node scripts/start-server.mjs",
      url: "http://127.0.0.1:3200/api/v1/health",
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      command:
        "npm run build --workspace=@sehatkepulauan/client && npm run preview --workspace=@sehatkepulauan/client -- --port 4173",
      cwd: "../..",
      env: { E2E_API_TARGET: "http://localhost:3200" },
      url: "http://localhost:4173",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
