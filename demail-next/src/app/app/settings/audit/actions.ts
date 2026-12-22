"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { recordAudit } from "@/lib/audit";

const schema = z.coerce.number().int().min(30).max(3650);

export async function saveRetention(formData: FormData) {
  const { supabase, org, user, role, canManage } = await getOrgContext();
  if (!canManage || role !== "owner") return;
  const days = schema.safeParse(formData.get("days"));
  if (!days.success) return;
  const { error } = await supabase
    .from("workspace_security")
    .upsert({ organization_id: org.id, audit_retention_days: days.data, updated_at: new Date().toISOString() });
  if (error) return;
  await recordAudit({ orgId: org.id, actor: user.id, action: "security.settings_changed", targetType: "workspace", metadata: { audit_retention_days: days.data } });
  revalidatePath("/app/settings/audit");
}
