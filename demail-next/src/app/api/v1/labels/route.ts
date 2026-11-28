import { api, dbFail, ok, parseBody, parseQuery } from "@/lib/api/handler";
import { afterCursorFilter, decodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { LABEL_COLUMNS, labelCreate, listQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("labels:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  const limit = parseLimit(q.limit ?? null);
  let query = db.select("labels", LABEL_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (q.cursor) query = query.or(afterCursorFilter(decodeCursor(q.cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return ok(pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit));
});

export const POST = api("labels:write", async ({ db, body }) => {
  const input = parseBody(labelCreate, body);
  const { data, error } = await db.insert("labels", input).select(LABEL_COLUMNS).single();
  if (error) dbFail(error, "A label with this name already exists.");
  return ok({ data }, 201);
});
