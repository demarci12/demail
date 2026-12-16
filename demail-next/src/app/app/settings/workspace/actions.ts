"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { validateDisplayName } from "@/lib/input";
import { recordAudit } from "@/lib/audit";

const PAGE = "/app/settings/workspace";

export async function renameWorkspace(formData: FormData) {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage || org.via_agency) redirect(`${PAGE}?error=notAllowed`);
  const name = validateDisplayName(formData.get("name"), "workspace");
  if (!name) redirect(`${PAGE}?error=badName`);
  if (name === org.name) redirect(PAGE);
  const { error } = await supabase.from("organizations").update({ name }).eq("id", org.id);
  if (error) redirect(`${PAGE}?error=${error.code === "23514" ? "badName" : "saveFailed"}`);
  await recordAudit({ orgId: org.id, actor: user.id, action: "workspace.renamed", targetType: "organization", targetId: org.id, metadata: { from: org.name, to: name } });
  revalidatePath("/app", "layout");
  redirect(`${PAGE}?msg=renamed`);
}

// The last owner cannot leave; the database refuses it, so the workspace is never left without one.
export async function leaveWorkspace(formData: FormData) {
  const { supabase, user, org } = await getOrgContext();
  if (org.via_agency) redirect(`${PAGE}?error=notAllowed`);
  if (String(formData.get("confirm") ?? "").trim() !== org.name) redirect(`${PAGE}?error=confirm`);
  const { data, error } = await supabase.from("organization_members").delete().eq("organization_id", org.id).eq("user_id", user.id).select("user_id");
  if (error) redirect(`${PAGE}?error=${/owner/i.test(error.message) ? "lastOwner" : "saveFailed"}`);
  if (!data?.length) redirect(`${PAGE}?error=saveFailed`);
  await recordAudit({ orgId: org.id, actor: user.id, action: "member.left", targetType: "user", targetId: user.id });
  revalidatePath("/app", "layout");
  redirect("/app");
}
