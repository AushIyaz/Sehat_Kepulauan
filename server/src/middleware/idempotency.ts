import type { NextFunction, Request, Response } from "express";
import { idempotencyKeySchema } from "@sehatkepulauan/shared";

/**
 * Wajib untuk mutasi POST/PATCH (AGENTS.md §3): tanpa header yang valid,
 * mutasi ditolak dengan envelope error baku Gate 0. Penyimpanan kunci
 * per (key, endpoint) ada di tabel `idempotency_keys` — dipakai service
 * Iterasi 1 untuk membuat retry offline aman (duplikat payload sama
 * dikembalikan apa adanya; payload berbeda -> IDEMPOTENCY_CONFLICT).
 */
export function requireIdempotencyKey(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const parsed = idempotencyKeySchema.safeParse(req.header("Idempotency-Key"));
  if (!parsed.success) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message:
          "Header Idempotency-Key wajib diisi untuk mutasi POST/PATCH.",
        details: [
          {
            path: "Idempotency-Key",
            message: "Header Idempotency-Key wajib diisi (8-128 karakter).",
          },
        ],
      },
    });
    return;
  }
  next();
}
