import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  apiCreatePatient,
  apiCreateReferral,
  apiLogin,
  totp,
} from "../iteration-1/helpers";

test("F5/F6 lintas peran: RS prefill+ringkasan+rujuk balik, Puskesmas menindaklanjuti, TRANSPORT ditolak", async ({
  page,
  request,
}) => {
  const pkmToken = await apiLogin(request, "e2e.pkm");
  const patient = await apiCreatePatient(request, pkmToken);
  const referral = await apiCreateReferral(request, pkmToken, patient.id);

  // --- RS2: enrollment MFA pertama, lalu prefill & ringkasan klinis ---
  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.rs2");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent()) ?? "";
  await page.getByLabel("Kode 6 digit").fill(totp(secret));
  await page.getByRole("button", { name: "Verifikasi dan aktifkan" }).click();
  await expect(page.getByTestId("recovery-codes")).toBeVisible();
  await page.getByRole("button", { name: "Sudah saya simpan" }).click();

  await page.getByRole("button", { name: "Telaah Klinis" }).click();
  await page.getByText(referral.referral_code).first().click();
  await expect(page.getByText("Ringkasan Klinis RS (F5)")).toBeVisible();
  await page.getByRole("button", { name: "Prefill Otomatis" }).click();
  await expect(page.getByTestId("summary-text")).toHaveValue(
    /Keluhan utama: Keluhan E2E/,
  );
  await page.getByRole("button", { name: "Simpan Ringkasan" }).click();
  await expect(page.getByText(/Ringkasan tersimpan \(versi 1\)/)).toBeVisible();

  // --- Selesaikan layanan lalu buat rujuk balik F6 ---
  for (const label of [
    "Konfirmasi / Terima",
    "Mulai Transport (IN_TRANSIT)",
    "Tiba di RS (ARRIVED)",
    "Selesai Dilayani (SERVED)",
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
  }
  await page.getByTestId("followup-instructions").fill("Kontrol luka 14 hari");
  await page.getByRole("button", { name: "Simpan Rujuk Balik" }).click();
  await expect(page.getByText(/Rujuk balik tersimpan/)).toBeVisible();

  // --- Puskesmas: kartu 14 hari, baca instruksi, tandai selesai ---
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await page.getByLabel("Username").fill("e2e.pkm");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();

  await expect(page.getByTestId("followup-aktif")).toHaveText("1");
  await page.getByRole("button", { name: "Lihat Tugas Tindak Lanjut" }).click();
  await expect(page.getByText("Kontrol luka 14 hari")).toBeVisible();
  await page.getByRole("button", { name: "Tandai Selesai" }).click();
  await page.getByRole("button", { name: "Simpan", exact: true }).click();
  await expect(page.getByText("Tindak lanjut ditandai selesai.")).toBeVisible();

  await page.getByRole("button", { name: "Beranda", exact: true }).click();
  await expect(page.getByTestId("followup-selesai")).toHaveText("1");

  // --- TRANSPORT: 403 di data klinis dan pull tanpa PII/follow-up ---
  const transportToken = await apiLogin(request, "e2e.transport");
  const forbidden = await request.get(`/api/v1/referrals/${referral.id}`, {
    headers: { Authorization: `Bearer ${transportToken}` },
  });
  expect(forbidden.status()).toBe(403);
  const forbiddenFollowUps = await request.get("/api/v1/follow-ups", {
    headers: { Authorization: `Bearer ${transportToken}` },
  });
  expect(forbiddenFollowUps.status()).toBe(403);
  const pull = await request.get("/api/v1/sync/pull?limit=50", {
    headers: { Authorization: `Bearer ${transportToken}` },
  });
  expect(pull.status()).toBe(200);
  for (const item of (await pull.json()).data as Record<string, unknown>[]) {
    expect(item).not.toHaveProperty("clinical_summary");
    expect(item).not.toHaveProperty("follow_ups");
    expect(item).not.toHaveProperty("patient_id");
  }
});
