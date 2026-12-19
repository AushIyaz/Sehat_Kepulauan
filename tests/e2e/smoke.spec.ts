import { expect, test } from "@playwright/test";

test.describe("SehatKepulauan — smoke", () => {
  test("memuat halaman login berbahasa Indonesia", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "SehatKepulauan" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Masuk" })).toBeVisible();
  });
});
