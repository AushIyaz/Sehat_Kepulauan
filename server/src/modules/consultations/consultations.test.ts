import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("consultations (stub Iterasi 2)", () => {
  it("GET mengembalikan envelope daftar kosong (stub Iterasi 2)", async () => {
    const res = await request(createApp()).get("/api/v1/consultations");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination.nextCursor).toBeNull();
  });
});
