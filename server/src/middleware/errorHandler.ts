import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import type { ApiErrorBody, ErrorCode } from "@sehatkepulauan/shared";

/**
 * Error aplikasi dengan kode baku envelope Gate 0
 * (`{ error: { code, message, details? } }`, lihat `enums.ts` shared).
 * Service Iterasi 1 melempar ApiError untuk CONFLICT/MFA_REQUIRED/
 * DEVICE_REVOKED/PRE_DPIA_BLOCKED dan sejenisnya.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/** Handler error terpusat — pesan dalam Bahasa Indonesia, kode baku Gate 0. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    const body: ApiErrorBody = {
      error:
        err.details !== undefined
          ? { code: err.code, message: err.message, details: err.details }
          : { code: err.code, message: err.message },
    };
    res.status(err.status).json(body);
    return;
  }
  if ((err as { type?: string }).type === "entity.too.large") {
    res.status(413).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Payload melebihi batas 50 KB.",
      },
    });
    return;
  }
  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({
      error: { code: "VALIDATION_ERROR", message: "Body JSON tidak valid." },
    });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Data yang dikirim tidak valid.",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
    });
    return;
  }
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Terjadi kesalahan pada server." },
  });
}
