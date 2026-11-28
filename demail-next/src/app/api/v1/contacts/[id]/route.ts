import { ApiError } from "@/lib/api/errors";
import { api, dbFail, notFound, ok, parseBody } from "@/lib/api/handler";
import { isUuid } from "@/lib/api/pagination";
import { CONTACT_COLUMNS, contactUpdate } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function id(params: Record<string, string>) {
  if (!isUuid(params.id ?? "")) throw new ApiError(404, "not_found", "Contact not found.");
  return params.id;
}

export const GET = api("contacts:read", async ({ db }, params) => {
  const { data, error } = await db.select("contacts", CONTACT_COLUMNS).eq("id", id(params)).maybeSingle();
  if (error) dbFail(error);
  return data ? ok({ data }) : notFound("Contact");
});

export const PATCH = api("contacts:write", async ({ db, body }, params) => {
  const patch = parseBody(contactUpdate, body);
  const { data, error } = await db.update("contacts", patch).eq("id", id(params)).select(CONTACT_COLUMNS).maybeSingle();
  if (error) dbFail(error, "A contact with this email already exists.");
  return data ? ok({ data }) : notFound("Contact");
});

export const DELETE = api("contacts:write", async ({ db }, params) => {
  const { data, error } = await db.delete("contacts").eq("id", id(params)).select("id");
  if (error) dbFail(error);
  return data && data.length > 0 ? { status: 204 } : notFound("Contact");
});
