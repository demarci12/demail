import { dbFail, parseBody } from "./handler";
import { afterCursorFilter, decodeCursor, pageOf } from "./pagination";
import { SUPPRESSION_COLUMNS, suppressionCreate } from "./schemas";
import type { ScopedDb } from "./scope";

export async function listSuppression(db: ScopedDb, limit: number, cursor?: string) {
  let query = db.select("suppressed_recipients", SUPPRESSION_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit);
}

export async function suppressRecipient(db: ScopedDb, body: unknown) {
  const input = parseBody(suppressionCreate, body);
  const { data, error } = await db.insert("suppressed_recipients", {
    email: input.email,
    reason: input.reason ?? null,
    source: "manual",
  }).select(SUPPRESSION_COLUMNS).single();
  if (error) dbFail(error, "This address is already suppressed.");
  return { data };
}
