import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("transport-updates (stub)", () => {
  it("GET mengembalikan envelope daftar kosong (data + pagination kursor)", async () => {
    const res = await request(createApp()).get("/api/v1/transport-updates");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination).toEqual({
      nextCursor: null,
      hasMore: false,
      limit: 20,
    });
  });
});
