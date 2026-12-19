import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, errorHandler } from "./errorHandler.js";

function fakeRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: unknown };
}

const req = {} as Request;
const next = vi.fn() as unknown as NextFunction;

describe("errorHandler", () => {
  it("ApiError dengan/ tanpa details memakai envelope baku", () => {
    const plain = fakeRes();
    errorHandler(new ApiError(403, "FORBIDDEN", "Tidak berhak"), req, plain, next);
    expect(plain.statusCode).toBe(403);
    expect(plain.body).toEqual({
      error: { code: "FORBIDDEN", message: "Tidak berhak" },
    });

    const detailed = fakeRes();
    errorHandler(
      new ApiError(422, "UNPROCESSABLE_ENTITY", "Aturan bisnis", { reason: "X" }),
      req,
      detailed,
      next,
    );
    expect(detailed.statusCode).toBe(422);
    expect(detailed.body).toEqual({
      error: {
        code: "UNPROCESSABLE_ENTITY",
        message: "Aturan bisnis",
        details: { reason: "X" },
      },
    });
  });

  it("ZodError -> 400 VALIDATION_ERROR per field", () => {
    const res = fakeRes();
    const error = z
      .object({ a: z.string().min(3) })
      .safeParse({ a: "x" }).error;
    errorHandler(error, req, res, next);
    expect(res.statusCode).toBe(400);
    expect((res.body as { error: { code: string; details: unknown[] } }).error.code).toBe(
      "VALIDATION_ERROR",
    );
    expect(
      (res.body as { error: { details: unknown[] } }).error.details,
    ).toHaveLength(1);
  });

  it("payload terlalu besar -> 413; JSON rusak -> 400; lain -> 500", () => {
    const tooLarge = fakeRes();
    errorHandler(
      Object.assign(new Error("too large"), { type: "entity.too.large" }),
      req,
      tooLarge,
      next,
    );
    expect(tooLarge.statusCode).toBe(413);

    const badJson = fakeRes();
    errorHandler(
      Object.assign(new SyntaxError("Unexpected token"), { body: "{" }),
      req,
      badJson,
      next,
    );
    expect(badJson.statusCode).toBe(400);

    const unknown = fakeRes();
    errorHandler(new Error("boom"), req, unknown, next);
    expect(unknown.statusCode).toBe(500);
    expect(unknown.body).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message: "Terjadi kesalahan pada server.",
      },
    });
  });
});
