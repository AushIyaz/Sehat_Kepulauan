import { expect, test } from "@playwright/test";
import { PASSWORD, e2eState } from "../iteration-1/helpers";

test("DINKES meninjau & menyelesaikan konflik sinkronisasi tanpa payload mentah", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.dinkes");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();

  await page.getByRole("button", { name: "Audit Log", exact: true }).click();
  await page.getByRole("tab", { name: "Konflik Sinkronisasi" }).click();

  // UI menampilkan potongan entity_id (rujukan), bukan id konflik.
  const row = page.locator("li", {
    hasText: e2eState.fixtures.referralId.slice(0, 8),
  });
  await expect(row).toBeVisible();
  await expect(row.getByText("weather_code")).toBeVisible();
  await row.getByRole("button", { name: "Tinjau & Selesaikan" }).click();

  await page.getByLabel("Strategi").selectOption("KEEP_SERVER");
  await page.getByRole("button", { name: "Simpan Keputusan" }).click();
  await expect(page.getByText(/Konflik diselesaikan/)).toBeVisible();
  await expect(
    page
      .locator("li", { hasText: e2eState.fixtures.referralId.slice(0, 8) })
      .getByText(/DISELESAIKAN/),
  ).toBeVisible();
});
