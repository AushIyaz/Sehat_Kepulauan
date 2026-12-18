import { brotliCompress, gzip, type ZlibOptions } from "node:zlib";
import type { NextFunction, Request, Response } from "express";

type Chunk = string | Uint8Array | Buffer;
type WriteCallback = (error?: Error | null) => void;

function toBuffer(chunk: Chunk, encoding?: BufferEncoding): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === "string") return Buffer.from(chunk, encoding);
  return Buffer.from(chunk);
}

/**
 * Kompresi response Brotli/Gzip (AGENTS.md §3), dipilih dari
 * Accept-Encoding klien. Payload proyek dibatasi ≤ 50 KB sehingga
 * buffering body untuk kompresi dapat diterima pada kerangka ini.
 */
export function compressionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (req.method === "HEAD" || res.statusCode === 204 || res.statusCode === 304) {
    next();
    return;
  }

  const accepted = (req.header("Accept-Encoding") ?? "").toLowerCase();
  const encoding = accepted.includes("br")
    ? "br"
    : accepted.includes("gzip")
      ? "gzip"
      : null;
  if (!encoding) {
    next();
    return;
  }

  const chunks: Buffer[] = [];
  const originalWrite = res.write.bind(res);
  const originalEnd = res.end.bind(res);
  let headerFlushed = false;

  res.write = ((chunk: Chunk, enc?: BufferEncoding | WriteCallback, cb?: WriteCallback) => {
    const callback = typeof enc === "function" ? enc : cb;
    if (res.headersSent) return originalWrite(chunk, enc as never, cb);
    chunks.push(toBuffer(chunk, typeof enc === "string" ? enc : undefined));
    callback?.();
    return true;
  }) as Response["write"];

  res.end = ((chunk?: Chunk, enc?: BufferEncoding | WriteCallback, cb?: WriteCallback) => {
    const callback = (typeof enc === "function" ? enc : cb) as WriteCallback | undefined;
    if (chunk !== undefined && chunk !== null) {
      chunks.push(toBuffer(chunk, typeof enc === "string" ? enc : undefined));
    }
    if (res.headersSent || headerFlushed) {
      return originalEnd(Buffer.concat(chunks) as never, callback);
    }
    headerFlushed = true;
    const body = Buffer.concat(chunks);
    const flush = (out: Buffer, applied?: string) => {
      res.removeHeader("content-length");
      res.setHeader("Vary", "Accept-Encoding");
      if (applied) res.setHeader("Content-Encoding", applied);
      originalEnd(out, callback);
    };
    if (body.length === 0) {
      flush(body);
      return res;
    }
    const options: ZlibOptions = { level: 6 };
    const done = (error: Error | null, out: Buffer) => {
      if (error) flush(body);
      else flush(out, encoding);
    };
    if (encoding === "br") brotliCompress(body, options, done);
    else gzip(body, options, done);
    return res;
  }) as Response["end"];

  next();
}
