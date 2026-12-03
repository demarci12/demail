import { dbFail, notFound, parseBody } from "./handler";
import { afterCursorFilter, decodeCursor, isUuid, pageOf } from "./pagination";
import { LABEL_COLUMNS, labelCreate } from "./schemas";
import type { ScopedDb } from "./scope";

export async function listLabels(db: ScopedDb, limit: number, cursor?: string) {
  let query = db.select("labels", LABEL_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit);
}

export async function createLabel(db: ScopedDb, body: unknown) {
  const input = parseBody(labelCreate, body);
  const { data, error } = await db.insert("labels", input).select(LABEL_COLUMNS).single();
  if (error) dbFail(error, "A label with this name already exists.");
  return { data };
}

export async function changeContactLabel(db: ScopedDb, contact_id: string, label_id: string, assign: boolean) {
  if (!isUuid(contact_id ?? "") || !isUuid(label_id ?? "")) return notFound("Contact or label");

  const [contact, label] = await Promise.all([
    db.select("contacts", "id").eq("id", contact_id).maybeSingle(),
    db.select("labels", "id").eq("id", label_id).maybeSingle(),
  ]);
  if (contact.error || label.error) dbFail(contact.error ?? label.error);
  if (!contact.data || !label.data) return notFound("Contact or label");

  if (assign) {
    const { error } = await db.insert("contact_labels", { contact_id, label_id });
    if (error?.code === "23503") return notFound("Contact or label");
    if (error && error.code !== "23505") dbFail(error);
  } else {
    const { error } = await db.delete("contact_labels").eq("contact_id", contact_id).eq("label_id", label_id);
    if (error) dbFail(error);
  }
  return { status: 204 };
}
