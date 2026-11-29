import { api, dbFail, notFound, type ApiCtx } from "@/lib/api/handler";
import { isUuid } from "@/lib/api/pagination";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function changeLabel({ db }: ApiCtx, params: Record<string, string>, assign: boolean) {
  const { id: contact_id, labelId: label_id } = params;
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

export const POST = api("contacts:write", (ctx, params) => changeLabel(ctx, params, true));
export const DELETE = api("contacts:write", (ctx, params) => changeLabel(ctx, params, false));
