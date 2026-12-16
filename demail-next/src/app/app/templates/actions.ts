"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { cleanText } from "@/lib/input";
import { recordAudit } from "@/lib/audit";

const uuid = z.string().uuid();
const LIST = "/app/templates";

function go(path: string, key: "error" | "msg", message: string): never {
  const sep = path.includes("?") ? "&" : "?";
  return redirect(`${path}${sep}${key}=${encodeURIComponent(message)}`);
}
// The table ships in migration 20260101007500; until it runs the library explains itself instead of failing silently.
function missingTable(code: string | undefined) {
  return code === "42P01" || code === "PGRST205";
}

function read(formData: FormData) {
  const name = cleanText(formData.get("name"), 120);
  const category = cleanText(formData.get("category"), 40) || null;
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body_plain") ?? "").replace(/\r\n/g, "\n").trim();
  if (!name) return { error: "Give the template a name." } as const;
  if (!subject || subject.length > 500) return { error: "Write a subject of up to 500 characters." } as const;
  if (!body || body.length > 20000) return { error: "Write a body of up to 20,000 characters." } as const;
  return { row: { name, category, subject, body_plain: body } } as const;
}

export async function saveTemplate(id: string | null, formData: FormData) {
  const { supabase, org, user, canWrite } = await getOrgContext();
  const here = id ? `${LIST}/${id}` : `${LIST}/new`;
  if (!canWrite) go(LIST, "error", "Viewers cannot change templates.");
  if (id && !uuid.safeParse(id).success) redirect(LIST);
  const parsed = read(formData);
  if ("error" in parsed) go(here, "error", parsed.error!);
  const row = parsed.row!;
  if (id) {
    const { data, error } = await supabase.from("email_templates").update(row).eq("id", id).eq("organization_id", org.id).select("id").maybeSingle();
    if (error?.code === "23505") go(here, "error", "Another template already has this name.");
    if (error || !data) go(here, "error", missingTable(error?.code) ? "Templates need a database update first." : "Could not save the template.");
    await recordAudit({ orgId: org.id, actor: user.id, action: "template.updated", targetType: "email_template", targetId: id });
    revalidatePath(LIST);
    go(here, "msg", "Template saved.");
  }
  const { data, error } = await supabase.from("email_templates").insert({ ...row, organization_id: org.id }).select("id").single();
  if (error?.code === "23505") go(here, "error", "Another template already has this name.");
  if (error || !data) go(here, "error", missingTable(error?.code) ? "Templates need a database update first." : "Could not save the template.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "template.created", targetType: "email_template", targetId: data.id });
  revalidatePath(LIST);
  go(`${LIST}/${data.id}`, "msg", "Template created.");
}

export async function deleteTemplate(id: string) {
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) go(LIST, "error", "Viewers cannot change templates.");
  if (!uuid.safeParse(id).success) redirect(LIST);
  const { error } = await supabase.from("email_templates").delete().eq("id", id).eq("organization_id", org.id);
  if (error) go(`${LIST}/${id}`, "error", "Could not delete the template.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "template.deleted", targetType: "email_template", targetId: id });
  revalidatePath(LIST);
  go(LIST, "msg", "Template deleted.");
}
