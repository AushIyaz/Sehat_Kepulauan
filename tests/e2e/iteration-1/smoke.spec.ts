import { expect, test } from "@playwright/test";
import { PASSWORD } from "./helpers";

test("login PUSKESMAS menampilkan 3 layar utama + status sinkronisasi", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.pkm");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();

  await expect(page.getByRole("button", { name: "Beranda" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rujukan Baru" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pelacak Rujukan" })).toBeVisible();
  await expect(page.getByTestId("sync-status-label")).toBeVisible();
  // Default-deny: menu DINKES/RS tidak muncul untuk PUSKESMAS.
  await expect(page.getByRole("button", { name: "Audit Log" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Antrean Masuk" })).toHaveCount(0);
});
