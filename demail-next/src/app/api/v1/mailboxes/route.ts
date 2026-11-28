import { api, dbFail, ok, parseQuery } from "@/lib/api/handler";
import { afterCursorFilter, decodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { listQuery, MAILBOX_COLUMNS } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("mailboxes:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  const limit = parseLimit(q.limit ?? null);
  let query = db.select("mailboxes", MAILBOX_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (q.cursor) query = query.or(afterCursorFilter(decodeCursor(q.cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return ok(pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit));
});
