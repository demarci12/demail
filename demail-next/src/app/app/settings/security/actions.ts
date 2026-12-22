"use server";
import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { recordAudit } from "@/lib/audit";

// Owners switch the workspace requirement on or off. Factors themselves are handled by Supabase Auth in the browser.
export async function saveRequireTwoFactor(formData: FormData) {
  const { supabase, org, user, role, canManage } = await getOrgContext();
  // canManage also needs the second step here, so a password alone cannot switch the requirement off.
  if (!canManage || role !== "owner") return;
  const on = formData.get("require") === "on";
  const { error } = await supabase
    .from("workspace_security")
    .upsert({ organization_id: org.id, require_two_factor: on, updated_at: new Date().toISOString() });
  if (error) return;
  await recordAudit({ orgId: org.id, actor: user.id, action: "security.settings_changed", targetType: "workspace", metadata: { require_two_factor: on } });
  revalidatePath("/app", "layout");
}
