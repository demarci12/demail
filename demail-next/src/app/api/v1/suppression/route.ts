import { api, dbFail, ok, parseBody, parseQuery } from "@/lib/api/handler";
import { afterCursorFilter, decodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { listQuery, SUPPRESSION_COLUMNS, suppressionCreate } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("suppression:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  const limit = parseLimit(q.limit ?? null);
  let query = db.select("suppressed_recipients", SUPPRESSION_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (q.cursor) query = query.or(afterCursorFilter(decodeCursor(q.cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return ok(pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit));
});

export const POST = api("suppression:write", async ({ db, body }) => {
  const input = parseBody(suppressionCreate, body);
  const { data, error } = await db.insert("suppressed_recipients", { email: input.email, reason: input.reason ?? null, source: "manual" }).select(SUPPRESSION_COLUMNS).single();
  if (error) dbFail(error, "This address is already suppressed.");
  return ok({ data }, 201);
});
