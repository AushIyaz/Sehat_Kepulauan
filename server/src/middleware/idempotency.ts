import type { NextFunction, Request, Response } from "express";
import { idempotencyKeySchema } from "@sehatkepulauan/shared";
import { db } from "../db/knex.js";
import { sha256Hex } from "../modules/auth/crypto.js";
import { ApiError } from "./errorHandler.js";

/**
 * Wajib untuk mutasi POST/PATCH (AGENTS.md §3): tanpa header yang valid,
 * mutasi ditolak dengan envelope error baku Gate 0.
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

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(",")}}`;
}

function requestHash(req: Request, endpoint: string): string {
  return sha256Hex(
    `${req.method} ${endpoint} ${stableStringify(req.body ?? {})}`,
  );
}

/**
 * Hardening 1B: respons endpoint penerbit kredensial TIDAK disimpan
 * mentah di `idempotency_keys.response_body`. Field sensitif diganti
 * null dan baris ditandai `__sehat_credentials_redacted`; replay key
 * yang sama pada respons demikian ditolak 409 (klien wajib memakai
 * Idempotency-Key baru — konsisten dengan aturan "key baru saat
 * mengulang login"). Respons non-kredensial tetap bisa di-replay.
 */
const SENSITIVE_RESPONSE_KEYS = new Set([
  "access_token",
  "refresh_token",
  "challenge_token",
  "enrollment_token",
  "secret",
  "otpauth_url",
  "otpauth_uri",
  "recovery_codes",
]);

export const REDACTED_MARKER = "__sehat_credentials_redacted";

function redactSensitiveResponse(
  value: unknown,
  state: { redacted: boolean },
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveResponse(item, state));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (SENSITIVE_RESPONSE_KEYS.has(key.toLowerCase())) {
        if (entry !== null && entry !== undefined) state.redacted = true;
        out[key] = null;
      } else {
        out[key] = redactSensitiveResponse(entry, state);
      }
    }
    return out;
  }
  return value;
}

export function prepareStoredBody(body: unknown): Record<string, unknown> {
  const state = { redacted: false };
  const redacted = redactSensitiveResponse(body, state);
  const base =
    redacted !== null && typeof redacted === "object" && !Array.isArray(redacted)
      ? (redacted as Record<string, unknown>)
      : { value: redacted };
  return state.redacted ? { ...base, [REDACTED_MARKER]: true } : base;
}

/**
 * Idempotensi berbasis DB untuk mutasi F8 (tabel `idempotency_keys`):
 * - header hilang/tidak valid -> 400 VALIDATION_ERROR (sebelum handler);
 * - key+endpoint sama & payload sama -> replay respons tersimpan;
 * - key+endpoint sama & payload berbeda -> 409 IDEMPOTENCY_CONFLICT;
 * - DB tidak tersedia -> fail-closed 500 (mutasi tidak dieksekusi).
 */
export function idempotency(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const parsedKey = idempotencyKeySchema.safeParse(
    req.header("Idempotency-Key"),
  );
  if (!parsedKey.success) {
    requireIdempotencyKey(req, res, () => undefined);
    return;
  }
  const key = parsedKey.data;
  const endpoint = (req.originalUrl ?? req.url).split("?")[0] ?? req.path;
  const hash = requestHash(req, endpoint);
  const userId = req.authUser?.userId ?? null;

  void (async () => {
    let rowId: string | null = null;
    try {
      const [inserted] = await db("idempotency_keys")
        .insert({
          key,
          user_id: userId,
          endpoint,
          request_hash: hash,
        })
        .returning("id");
      rowId = (inserted as { id: string }).id;
    } catch (error) {
      const pgCode = (error as { code?: string }).code;
      if (pgCode !== "23505") throw error;
      const existing = await db("idempotency_keys")
        .where({ key, endpoint })
        .first();
      if (!existing) throw error;
      if (existing.request_hash && existing.request_hash !== hash) {
        next(
          new ApiError(
            409,
            "IDEMPOTENCY_CONFLICT",
            "Idempotency-Key telah dipakai dengan payload yang berbeda.",
          ),
        );
        return;
      }
      if (
        existing.response_body !== null &&
        existing.response_body !== undefined &&
        existing.response_status !== null &&
        existing.response_status !== undefined
      ) {
        if (
          (existing.response_body as Record<string, unknown>)[
            REDACTED_MARKER
          ] === true
        ) {
          next(
            new ApiError(
              409,
              "IDEMPOTENCY_CONFLICT",
              "Respons berisi kredensial tidak disimpan dan tidak dapat diulang; ulangi permintaan dengan Idempotency-Key baru.",
            ),
          );
          return;
        }
        res.status(existing.response_status).json(existing.response_body);
        return;
      }
      next(
        new ApiError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Permintaan dengan Idempotency-Key ini masih diproses.",
        ),
      );
      return;
    }

    const id = rowId;
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const status = res.statusCode;
      const bodyUserId =
        (body as { data?: { user?: { id?: string } } })?.data?.user?.id ??
        userId;
      void db("idempotency_keys")
        .where({ id })
        .update({
          response_status: status,
          response_body: prepareStoredBody(body),
          ...(bodyUserId ? { user_id: bodyUserId } : {}),
        })
        .catch(() => undefined)
        .then(() => {
          originalJson(body);
        });
      return res;
    }) as typeof res.json;
    next();
  })().catch((error: unknown) => {
    if (error instanceof ApiError) {
      next(error);
    } else {
      next(
        new ApiError(
          500,
          "INTERNAL_ERROR",
          "Penyimpanan idempotensi tidak tersedia.",
        ),
      );
    }
  });
}
