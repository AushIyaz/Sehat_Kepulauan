import { createHash } from "node:crypto";
import type { Request, Response } from "express";

/** ETag kuat dari isi JSON (deterministik untuk payload yang sama). */
export function etagFor(payload: unknown): string {
  const hash = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("base64url");
  return `"${hash}"`;
}

function normalizeTag(tag: string): string {
  return tag.trim().replace(/^W\//, "");
}

/** Dukung `If-None-Match: *` dan daftar ETag dipisah koma. */
export function ifNoneMatchMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .map(normalizeTag)
    .some((tag) => tag === "*" || tag === normalizeTag(etag));
}

/**
 * Kirim JSON dengan ETag + Cache-Control; 304 tanpa body bila klien
 * sudah punya versi yang sama. Dipakai modul master (cache PWA).
 */
export function sendWithEtag(
  req: Request,
  res: Response,
  payload: unknown,
  cacheControl = "private, max-age=300",
): void {
  const etag = etagFor(payload);
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", cacheControl);
  if (ifNoneMatchMatches(req.header("If-None-Match"), etag)) {
    res.status(304).end();
    return;
  }
  res.json(payload);
}
