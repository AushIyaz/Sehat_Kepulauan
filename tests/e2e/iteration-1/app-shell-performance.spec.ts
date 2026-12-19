import { expect, test } from "@playwright/test";
import { apiLogin } from "./helpers";

test("app-shell dari cache offline tampil < 3 detik; payload API <= 50 KB", async ({
  page,
  context,
  request,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  const started = Date.now();
  await page.reload();
  await expect(page.getByRole("heading", { name: "SehatKepulauan" })).toBeVisible();
  const elapsed = Date.now() - started;
  await context.setOffline(false);
  expect(elapsed).toBeLessThan(3000);

  const token = await apiLogin(request, "e2e.pkm");
  const pull = await request.get("/api/v1/sync/pull?limit=50", {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(pull.status()).toBe(200);
  const text = await pull.text();
  expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(50 * 1024);
});

test("throttling 3G (CDP): app-shell dari cache tetap tampil < 3 detik", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 400,
    downloadThroughput: Math.round((400 * 1024) / 8),
    uploadThroughput: Math.round((400 * 1024) / 8),
    connectionType: "cellular3g",
  });

  const started = Date.now();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "SehatKepulauan" }),
  ).toBeVisible();
  const elapsed = Date.now() - started;

  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
    connectionType: "none",
  });
  expect(elapsed).toBeLessThan(3000);
});
