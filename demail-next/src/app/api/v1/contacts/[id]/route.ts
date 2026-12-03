import { getContact, updateContact } from "@/lib/api/contacts";
import { ApiError } from "@/lib/api/errors";
import { api, dbFail, notFound, ok } from "@/lib/api/handler";
import { isUuid } from "@/lib/api/pagination";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function id(params: Record<string, string>) {
  if (!isUuid(params.id ?? "")) throw new ApiError(404, "not_found", "Contact not found.");
  return params.id;
}

export const GET = api("contacts:read", async ({ db }, params) => ok(await getContact(db, id(params))));

export const PATCH = api("contacts:write", async ({ db, body }, params) => ok(await updateContact(db, params.id ?? "", body)));

export const DELETE = api("contacts:write", async ({ db }, params) => {
  const { data, error } = await db.delete("contacts").eq("id", id(params)).select("id");
  if (error) dbFail(error);
  return data && data.length > 0 ? { status: 204 } : notFound("Contact");
});
