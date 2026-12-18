import { expect, test } from "@playwright/test";

test.describe("SehatKepulauan — smoke (stub)", () => {
  // Aktifkan saat layar Iterasi 1 (Rujukan Baru) sudah dapat diakses.
  test.fixme("memuat halaman utama berbahasa Indonesia", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("SehatKepulauan")).toBeVisible();
  });
});
