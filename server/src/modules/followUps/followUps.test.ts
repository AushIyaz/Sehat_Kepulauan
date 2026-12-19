import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("follow-ups RBAC", () => {
  it("tanpa token ditolak 401 (bukan stub terbuka)", async () => {
    expect((await request(createApp()).get("/api/v1/follow-ups")).status).toBe(401);
    expect(
      (await request(createApp()).get("/api/v1/follow-ups/summary")).status,
    ).toBe(401);
    expect(
      (
        await request(createApp())
          .patch("/api/v1/follow-ups/11111111-1111-4111-8111-111111111111")
          .send({})
      ).status,
    ).toBe(401);
  });
});
