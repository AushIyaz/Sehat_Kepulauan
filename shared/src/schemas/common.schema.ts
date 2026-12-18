import { z } from "zod";
import { ERROR_CODES } from "../enums.js";

/** Header wajib pada semua mutasi POST/PATCH (AGENTS.md §3). */
export const idempotencyKeySchema = z
  .string()
  .min(8)
  .max(128)
  .describe("Header Idempotency-Key pada mutasi POST/PATCH");

/**
 * Pasangan cap waktu BR-05: keputusan di perangkat TIDAK pernah
 * menimpa waktu penerimaan server dan sebaliknya.
 */
export const deviceDecisionSchema = z.object({
  /** Diisi klien saat keputusan dibuat di perangkat (ISO 8601). */
  decision_at_device: z.string().datetime({ offset: true }),
  /** Diisi server saja; klien tidak boleh mengirim nilai ini sebagai kebenaran. */
  received_at_server: z.string().datetime({ offset: true }).optional(),
});

/** Paginasi kursor (bukan offset): kursor opaque diteruskan apa adanya. */
export const cursorPageQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type CursorPageQuery = z.infer<typeof cursorPageQuerySchema>;

/** Blok paginasi kursor pada envelope sukses daftar. */
export const paginationSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  limit: z.number().int().min(1).max(50),
});
export type Pagination = z.infer<typeof paginationSchema>;

/** Envelope sukses tunggal: `{ data, meta? }`. */
export const successSingleSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: item,
    meta: z.record(z.string(), z.unknown()).optional(),
  });
export type SuccessSingle<T> = { data: T; meta?: Record<string, unknown> };

/** Envelope sukses daftar (paginasi kursor): `{ data: [], pagination }`. */
export const successListSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: z.array(item),
    pagination: paginationSchema,
  });
export type SuccessList<T> = { data: T[]; pagination: Pagination };

/** Alias historis scaffolding — bentuk barunya adalah envelope sukses daftar. */
export const cursorPageSchema = successListSchema;

/** Error envelope: `{ error: { code, message, details? } }`. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
