import type { CursorPageQuery, Facility, Icd10Code, Village } from "@sehatkepulauan/shared";
import { db } from "../../db/knex.js";

/** Kursor master sederhana: kode unik terakhir (urut naik). */
export function decodeCodeCursor(cursor: string | undefined): string | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      code?: unknown;
    };
    return typeof parsed.code === "string" ? parsed.code : undefined;
  } catch {
    return undefined;
  }
}

export function encodeCodeCursor(code: string): string {
  return Buffer.from(JSON.stringify({ code }), "utf8").toString("base64url");
}

async function paginate<T extends { code: string }>(
  query: CursorPageQuery,
  run: (cursor: string | undefined, limit: number) => Promise<T[]>,
): Promise<{ data: T[]; pagination: { nextCursor: string | null; hasMore: boolean; limit: number } }> {
  const rows = await run(decodeCodeCursor(query.cursor), query.limit);
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const last = page[page.length - 1];
  return {
    data: page,
    pagination: {
      nextCursor: hasMore && last ? encodeCodeCursor(last.code) : null,
      hasMore,
      limit: query.limit,
    },
  };
}

export function listFacilities(query: CursorPageQuery): Promise<{
  data: Facility[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  return paginate<Facility>(query, async (cursor, limit) => {
    const q = db("facilities")
      .select("id", "code", "name", "facility_type", "island", "is_active")
      .where({ is_active: true })
      .orderBy("code", "asc")
      .limit(limit + 1);
    if (cursor) q.where("code", ">", cursor);
    return (await q) as Facility[];
  });
}

export function listVillages(query: CursorPageQuery): Promise<{
  data: Village[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  return paginate<Village>(query, async (cursor, limit) => {
    const q = db("villages")
      .select("id", "code", "name", "district", "island", "facility_id")
      .orderBy("code", "asc")
      .limit(limit + 1);
    if (cursor) q.where("code", ">", cursor);
    return (await q) as Village[];
  });
}

export function listIcd10(query: CursorPageQuery): Promise<{
  data: Icd10Code[];
  pagination: { nextCursor: string | null; hasMore: boolean; limit: number };
}> {
  return paginate<Icd10Code>(query, async (cursor, limit) => {
    const q = db("icd10_codes")
      .select("code", "description")
      .orderBy("code", "asc")
      .limit(limit + 1);
    if (cursor) q.where("code", ">", cursor);
    return (await q) as Icd10Code[];
  });
}
