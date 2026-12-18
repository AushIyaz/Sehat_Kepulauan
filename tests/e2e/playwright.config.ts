import { defineConfig, devices } from "@playwright/test";

/** Kerangka Playwright (stub Iterasi 1) — webServer menyusul saat alur UI jadi. */
export default defineConfig({
  testDir: ".",
  timeout: 30_000,
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
});
