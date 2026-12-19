import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  apiCreatePatient,
  apiCreateReferral,
  apiLogin,
  totp,
} from "./helpers";

test("RS: MFA TOTP, badge darurat DATA LENGKAP, tombol tolak diblokir", async ({
  page,
  request,
}) => {
  const pkmToken = await apiLogin(request, "e2e.pkm");
  const patient = await apiCreatePatient(request, pkmToken);
  const referral = await apiCreateReferral(request, pkmToken, patient.id, {
    urgency: "GAWAT_DARURAT",
    is_emergency_override: true,
  });

  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.rs");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();

  // Enrollment pertama (akun E2E baru, bukan demo.rs).
  const secret = (await page.getByTestId("totp-secret").textContent()) ?? "";
  expect(secret.length).toBeGreaterThan(10);
  await page.getByLabel("Kode 6 digit").fill(totp(secret));
  await page.getByRole("button", { name: "Verifikasi dan aktifkan" }).click();

  await expect(page.getByTestId("recovery-codes")).toBeVisible();
  await page.getByRole("button", { name: "Sudah saya simpan" }).click();

  await page.getByRole("button", { name: "Antrean Masuk" }).click();
  const row = page.locator("tr", { hasText: referral.referral_code });
  await expect(row).toBeVisible();
  await expect(row.getByText(/GAWAT DARURAT — DATA LENGKAP/)).toBeVisible();
  await expect(row.getByRole("button", { name: /Tolak Rujukan/ })).toBeDisabled();
  await expect(
    row.getByRole("button", { name: /Konfirmasi \/ Terima/ }),
  ).toBeEnabled();
});
