import { api, dbFail, ok, parseQuery } from "@/lib/api/handler";
import { afterCursorFilter, decodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { CAMPAIGN_COLUMNS, listQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  const limit = parseLimit(q.limit ?? null);
  let query = db.select("campaigns", CAMPAIGN_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (q.cursor) query = query.or(afterCursorFilter(decodeCursor(q.cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return ok(pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit));
});
