import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("migration-batches RBAC (BR-08)", () => {
  it("tanpa token ditolak 401 (bukan stub terbuka)", async () => {
    const app = createApp();
    expect((await request(app).get("/api/v1/migration-batches")).status).toBe(401);
    expect(
      (await request(app).post("/api/v1/migrations/commit").send({})).status,
    ).toBe(401);
    expect(
      (await request(app).post("/api/v1/migrations/dry-run").send({ csv: "x" }))
        .status,
    ).toBe(401);
  });
});
