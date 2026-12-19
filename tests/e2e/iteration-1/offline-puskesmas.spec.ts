import { expect, test } from "@playwright/test";
import { PASSWORD, apiLogin } from "./helpers";

async function referralCount(
  request: Parameters<typeof apiLogin>[0],
  token: string,
): Promise<number> {
  const res = await request.get("/api/v1/referrals?limit=50", {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { data: unknown[] };
  return body.data.length;
}

test("PUSKESMAS offline: simpan lokal terenkripsi, reload offline, lalu sync tanpa duplikasi", async ({
  page,
  context,
  request,
}) => {
  const apiToken = await apiLogin(request, "e2e.pkm");
  const before = await referralCount(request, apiToken);

  await page.goto("/");
  await page.getByLabel("Username").fill("e2e.pkm");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Masuk" }).click();
  await page
    .getByRole("button", { name: "Rujukan Baru", exact: true })
    .click();
  await expect(page.getByRole("option", { name: /RS Umum Contoh/ })).toBeAttached();

  await page.getByLabel("Nama lengkap").fill("Pasien Offline E2E");
  await page.getByLabel("Tanggal lahir").fill("1990-05-12");
  await page.getByLabel("Perkiraan usia (tahun)").fill("35");
  await page.getByLabel("Jenis kelamin").selectOption("L");
  await page.getByTestId("village-select").selectOption("DESA-MLK-01");

  await page.getByTestId("rs-select").selectOption("RSU-MLK-01");
  await page.getByLabel("Keluhan utama").fill("Demam offline (sintetis)");
  await page.getByLabel("Diagnosis kerja").fill("Observasi offline (sintetis)");
  await page.getByTestId("icd10-select").selectOption("A09.9");
  await page.getByLabel("Tanda vital").fill("Suhu 38 (sintetis)");
  await page.getByLabel("Tindakan diberikan").fill("Rehidrasi (sintetis)");
  await page.getByLabel("Alasan rujukan").fill("Observasi (sintetis)");

  // Pastikan service worker aktif sebelum memutus jaringan.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.getByTestId("referral-submit").click();
  await expect(page.getByText("Tersimpan Lokal", { exact: false }).first()).toBeVisible();

  // Reload saat offline: app shell + data lokal harus tetap terbuka.
  await page.reload();
  await expect(page.getByRole("button", { name: "Beranda" })).toBeVisible();
  await expect(page.getByTestId("sync-status-label")).toContainText("Menunggu Jaringan");

  // Inspeksi IndexedDB: payload antrean ciphertext, bukan plaintext.
  const queueDump = await page.evaluate(async () => {
    const open = indexedDB.open("sehatkepulauan");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = database.transaction("syncQueue", "readonly");
    const rows = await new Promise<unknown[]>((resolve, reject) => {
      const req = tx.objectStore("syncQueue").getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return JSON.stringify(rows);
  });
  expect(queueDump).not.toContain("Pasien Offline E2E");
  expect(queueDump).not.toContain("Demam offline");

  await context.setOffline(false);
  const syncButton = page.getByRole("button", { name: "Sinkronkan Sekarang" });
  if (await syncButton.isEnabled()) await syncButton.click();
  await expect(page.getByTestId("sync-status-label")).toHaveText("Tersinkronisasi", {
    timeout: 60_000,
  });

  // 0 data hilang & 0 duplikasi: tepat satu rujukan baru di server,
  // dan antrean lokal tidak lagi PENDING.
  // Tunggu flush selesai (label bisa sempat "Tersinkronisasi" sebelum runSync).
  await expect
    .poll(async () => referralCount(request, apiToken), { timeout: 60_000 })
    .toBe(before + 1);
  const statuses = await page.evaluate(async () => {
    const open = indexedDB.open("sehatkepulauan");
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = database.transaction("syncQueue", "readonly");
    const rows = await new Promise<{ status: string }[]>((resolve, reject) => {
      const req = tx.objectStore("syncQueue").getAll();
      req.onsuccess = () => resolve(req.result as { status: string }[]);
      req.onerror = () => reject(req.error);
    });
    return rows.map((row) => row.status);
  });
  expect(statuses.filter((status) => status === "PENDING")).toHaveLength(0);
});
