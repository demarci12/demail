import { createContact, listContacts } from "@/lib/api/contacts";
import { api, ok, parseQuery } from "@/lib/api/handler";
import { parseLimit } from "@/lib/api/pagination";
import { contactListQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("contacts:read", async ({ db, url }) => {
  const q = parseQuery(contactListQuery, url);
  return ok(await listContacts(db, parseLimit(q.limit ?? null), q.cursor, q.email));
});

export const POST = api("contacts:write", async ({ db, body }) => ok(await createContact(db, body), 201));
