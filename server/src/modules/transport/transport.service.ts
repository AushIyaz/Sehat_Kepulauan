import type {
  CreateTransportUpdateInput,
  CursorPageQuery,
  TransportAssignmentSummary,
} from "@sehatkepulauan/shared";
import {
  listTransportAssignmentRows,
  listTransportUpdatesStub,
} from "./transport.repository.js";

export async function listTransportUpdates() {
  return listTransportUpdatesStub();
}

function encodeAssignmentCursor(createdAt: Date | string, id: string): string {
  const iso =
    createdAt instanceof Date ? createdAt.toISOString() : new Date(createdAt).toISOString();
  return Buffer.from(JSON.stringify({ createdAt: iso, id }), "utf8").toString("base64url");
}

function decodeAssignmentCursor(
  cursor?: string,
): { createdAt: string; id: string } | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (typeof parsed.createdAt === "string" && typeof parsed.id === "string") {
      return { createdAt: parsed.createdAt, id: parsed.id };
    }
  } catch {
    // Kursor rusak: mulai dari halaman pertama.
  }
  return undefined;
}

/** Daftar penugasan TRANSPORT saja (routes menegakkan RBAC) — tanpa data klinis. */
export async function listTransportAssignments(query: CursorPageQuery): Promise<{
  data: TransportAssignmentSummary[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  const rows = await listTransportAssignmentRows({
    cursor: decodeAssignmentCursor(query.cursor),
    limit: query.limit,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page.map(({ created_at: _createdAt, ...assignment }) => assignment),
    pagination: {
      nextCursor: hasMore && last ? encodeAssignmentCursor(last.created_at, last.id) : null,
      hasMore,
      limit: query.limit,
    },
  };
}

export async function createTransportUpdate(_input: CreateTransportUpdateInput) {
  // TODO Iterasi 1: insert, received_at_server diisi server (BR-05).
  return { stub: true as const };
}
