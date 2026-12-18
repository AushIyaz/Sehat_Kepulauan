import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../app.js";

describe("sync (stub)", () => {
  it("GET konflik mengembalikan envelope daftar kosong (data + pagination kursor)", async () => {
    const res = await request(createApp()).get("/api/v1/sync/conflicts");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination.nextCursor).toBeNull();
  });
});
