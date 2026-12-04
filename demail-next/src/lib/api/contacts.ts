import { dbFail, notFound, parseBody } from "./handler";
import { afterCursorFilter, decodeCursor, isUuid, pageOf } from "./pagination";
import { CONTACT_COLUMNS, contactCreate, contactUpdate } from "./schemas";
import type { ScopedDb } from "./scope";
import { contactsToCsv, EXPORT_COLUMNS } from "@/lib/segments/csv";

async function contactPage(db: ScopedDb, columns: string, limit: number, cursor?: string, email?: string) {
  let query = db.select("contacts", columns).order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  if (email) query = query.eq("email", email.trim().toLowerCase());
  const { data, error } = await query;
  if (error) dbFail(error);
  return pageOf((data ?? []) as unknown as ({ created_at: string; id: string } & Record<string, unknown>)[], limit);
}

export async function listContacts(db: ScopedDb, limit: number, cursor?: string, email?: string) {
  return contactPage(db, CONTACT_COLUMNS, limit, cursor, email);
}

export async function exportContactsCsv(db: ScopedDb, limit: number, cursor?: string) {
  const { data, pagination } = await contactPage(db, `id, ${EXPORT_COLUMNS.join(", ")}`, limit, cursor);
  return { csv: contactsToCsv(data), row_count: data.length, pagination };
}

export async function getContact(db: ScopedDb, id: string) {
  const { data, error } = await db.select("contacts", CONTACT_COLUMNS).eq("id", id).maybeSingle();
  if (error) dbFail(error);
  if (!data) return notFound("Contact");
  return { data };
}

export async function createContact(db: ScopedDb, body: unknown) {
  const input = parseBody(contactCreate, body);
  const { data, error } = await db.insert("contacts", input).select(CONTACT_COLUMNS).single();
  if (error) dbFail(error, "A contact with this email already exists.");
  return { data };
}

export async function updateContact(db: ScopedDb, id: string, input: unknown) {
  const patch = parseBody(contactUpdate, input);
  if (!isUuid(id)) return notFound("Contact");
  const { data, error } = await db.update("contacts", patch).eq("id", id).select(CONTACT_COLUMNS).maybeSingle();
  if (error) dbFail(error, "A contact with this email already exists.");
  if (!data) return notFound("Contact");
  return { data };
}
