"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { publicEnv } from "@/lib/env";
import { recordAudit } from "@/lib/audit";

export type InviteState = { link?: string; error?: string };

const inviteSchema = z.object({ email: z.string().trim().email(), role: z.enum(["member", "admin", "viewer"]) });

export async function createInvite(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const { supabase, org, user, canManage } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can invite." };
  const parsed = inviteSchema.safeParse({ email: formData.get("email"), role: formData.get("role") });
  if (!parsed.success) return { error: "Enter a valid email address." };
  const { data, error } = await supabase.rpc("create_invitation", {
    org: org.id,
    invitee_email: parsed.data.email,
    invitee_role: parsed.data.role,
  });
  if (error || !data) return { error: "Could not create the invitation." };
  await recordAudit({ orgId: org.id, actor: user.id, action: "member.invited", targetType: "invitation", metadata: { role: parsed.data.role } });
  revalidatePath("/app/settings/members");
  return { link: `${publicEnv().NEXT_PUBLIC_APP_URL}/invite/${data}` };
}

const roleSchema = z.object({ user_id: z.string().uuid(), role: z.enum(["member", "admin", "owner", "viewer"]) });

export async function changeRole(formData: FormData) {
  const { supabase, org, user, canManage } = await getOrgContext();
  if (!canManage) return;
  const parsed = roleSchema.safeParse({ user_id: formData.get("user_id"), role: formData.get("role") });
  if (!parsed.success) return;
  // RLS decides who may grant owner or touch an owner.
  const { data: changed } = await supabase.from("organization_members").update({ role: parsed.data.role }).eq("organization_id", org.id).eq("user_id", parsed.data.user_id).select("user_id");
  if (changed?.length) await recordAudit({ orgId: org.id, actor: user.id, action: "member.role_changed", targetType: "member", targetId: parsed.data.user_id, metadata: { role: parsed.data.role } });
  revalidatePath("/app/settings/members");
}
