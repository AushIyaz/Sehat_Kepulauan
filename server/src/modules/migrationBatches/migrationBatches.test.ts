import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("migration-batches (stub Iterasi 3, BR-08)", () => {
  it("GET mengembalikan envelope daftar kosong (stub Iterasi 3)", async () => {
    const res = await request(createApp()).get("/api/v1/migration-batches");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination.nextCursor).toBeNull();
  });
});
