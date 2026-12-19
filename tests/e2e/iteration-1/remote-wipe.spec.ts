import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PASSWORD, apiLogin } from "./helpers";

test("remote wipe DINKES menghapus IndexedDB dan sesi lokal perangkat", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.pkm");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page.getByRole("button", { name: "Beranda" })).toBeVisible();

  const deviceId = await page.evaluate(() =>
    localStorage.getItem("sehatkepulauan.deviceId"),
  );
  expect(deviceId).toBeTruthy();

  const dinkesToken = await apiLogin(request, "e2e.dinkes");
  const wipe = await request.post(`/api/v1/admin/devices/${deviceId}/wipe`, {
    headers: {
      Authorization: `Bearer ${dinkesToken}`,
      "Idempotency-Key": randomUUID(),
    },
    data: {},
  });
  expect(wipe.status(), await wipe.text()).toBe(200);

  // Picu pemeriksaan sesi lewat event online (tanpa race klik tombol yang
  // bisa ter-detach saat layar wipe menggantikan AppShell).
  await page.evaluate(() => window.dispatchEvent(new Event("online")));

  await expect(page.getByText("Data perangkat telah dihapus")).toBeVisible({
    timeout: 60_000,
  });
  const databaseNames = await page.evaluate(async () =>
    (await indexedDB.databases()).map((entry) => entry.name),
  );
  expect(databaseNames).not.toContain("sehatkepulauan");
  expect(
    await page.evaluate(() => localStorage.getItem("sehatkepulauan.refreshToken")),
  ).toBeNull();
});
