import { api, dbFail, ok, parseBody, parseQuery } from "@/lib/api/handler";
import { afterCursorFilter, decodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { CONTACT_COLUMNS, contactCreate, contactListQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("contacts:read", async ({ db, url }) => {
  const q = parseQuery(contactListQuery, url);
  const limit = parseLimit(q.limit ?? null);
  let query = db.select("contacts", CONTACT_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (q.cursor) query = query.or(afterCursorFilter(decodeCursor(q.cursor)));
  if (q.email) query = query.eq("email", q.email.trim().toLowerCase());
  const { data, error } = await query;
  if (error) dbFail(error);
  return ok(pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit));
});

export const POST = api("contacts:write", async ({ db, body }) => {
  const input = parseBody(contactCreate, body);
  const { data, error } = await db.insert("contacts", input).select(CONTACT_COLUMNS).single();
  if (error) dbFail(error, "A contact with this email already exists.");
  return ok({ data }, 201);
});
