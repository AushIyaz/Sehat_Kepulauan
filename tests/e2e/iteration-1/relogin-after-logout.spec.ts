import { expect, test, type Page } from "@playwright/test";
import { PASSWORD } from "./helpers";

async function login(page: Page): Promise<void> {
  await page.getByLabel("Username").fill("e2e.pkm");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
}

test("logout lalu login ulang tanpa reload: Rujukan Baru tidak DatabaseClosedError", async ({
  page,
}) => {
  await page.goto("/");
  await login(page);
  await expect(page.getByRole("button", { name: "Beranda" })).toBeVisible();

  // Logout manual menghapus Dexie (db.delete) di tab yang sama.
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();

  // Login ulang TANPA reload halaman.
  await login(page);
  await page
    .getByRole("button", { name: "Rujukan Baru", exact: true })
    .click();

  await expect(page.getByTestId("village-select")).toBeVisible();
  await expect
    .poll(async () =>
      page.getByTestId("village-select").locator("option").count(),
    )
    .toBeGreaterThan(1);
  await expect
    .poll(async () =>
      page.getByTestId("icd10-select").locator("option").count(),
    )
    .toBeGreaterThan(1);
  await expect(page.getByText(/Database has been closed/i)).toHaveCount(0);
});
