import { expect, test } from "@playwright/test";
import { PASSWORD, e2eState } from "../iteration-1/helpers";

test("TRANSPORT: posisi & cuaca HIGH_WAVE_BMKG online, lalu antrean offline tersinkronisasi", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.transport");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();

  await page.getByRole("button", { name: "Pembaruan Posisi", exact: true }).click();
  await page
    .getByTestId("transport-referral")
    .selectOption(e2eState.fixtures.referralId);
  await page.getByLabel("Status armada").selectOption("TIBA_DI_RS");
  await page.getByTestId("transport-weather").selectOption("HIGH_WAVE_BMKG");
  await page.getByRole("button", { name: "Kirim Pembaruan" }).click();
  await expect(page.getByText(/keterlambatan cuaca/)).toBeVisible();

  // Offline: simpan ke sync_queue terenkripsi, jangan hilang.
  await context.setOffline(true);
  await page.getByTestId("transport-weather").selectOption("NORMAL");
  await page.getByRole("button", { name: "Kirim Pembaruan" }).click();
  await expect(page.getByText("Tersimpan lokal — menunggu jaringan.")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByTestId("sync-status-label")).toHaveText(
    "Tersinkronisasi",
    { timeout: 60_000 },
  );

  await page.getByRole("button", { name: "Riwayat Transport", exact: true }).click();
  await expect(
    page.getByText(e2eState.fixtures.referralCode).first(),
  ).toBeVisible();
  await expect(page.getByText("Gelombang tinggi (BMKG)").first()).toBeVisible();
});
