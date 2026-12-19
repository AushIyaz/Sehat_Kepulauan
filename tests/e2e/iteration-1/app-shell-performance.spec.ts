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
