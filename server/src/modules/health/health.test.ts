import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("GET /api/v1/health", () => {
  it("mengembalikan status OK", async () => {
    const res = await request(createApp()).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("OK");
  });

  it("menjawab Brotli bila klien meminta br (AGENTS.md §3)", async () => {
    const res = await request(createApp())
      .get("/api/v1/health")
      .set("Accept-Encoding", "br");
    expect(res.status).toBe(200);
    expect(res.headers["content-encoding"]).toBe("br");
  });
});
