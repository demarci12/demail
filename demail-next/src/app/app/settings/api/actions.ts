"use server";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { getOrgContext } from "@/lib/org";
import { generateKey, isScope } from "@/lib/api/keys";

export type KeyState = { error?: string; secret?: string } | null;

export async function createApiKey(_prev: KeyState, formData: FormData): Promise<KeyState> {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can create API keys." };
  const name = z.string().trim().min(1).max(80).safeParse(formData.get("name"));
  if (!name.success) return { error: "Give the key a name of 1 to 80 characters." };
  const scopes = [...new Set(formData.getAll("scope").map(String).filter(isScope))];
  if (scopes.length === 0) return { error: "Pick at least one scope." };
  const key = generateKey();
  const { error } = await (supabase as unknown as SupabaseClient).rpc("create_api_key", { p_org: org.id, p_name: name.data, p_prefix: key.prefix, p_hash: key.hash, p_scopes: scopes });
  if (error) return { error: error.code === "54000" ? "This workspace has 50 active keys. Revoke one first." : "Could not create the key." };
  await recordAudit({ orgId: org.id, actor: user.id, action: "api_key.created", targetType: "api_key", metadata: { prefix: key.prefix, scopes: scopes.join(" ") } });
  revalidatePath("/app/settings/api");
  return { secret: key.token };
}

export async function revokeApiKey(id: string) {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage || !z.string().uuid().safeParse(id).success) return;
  await (supabase as unknown as SupabaseClient).from("api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("organization_id", org.id).is("revoked_at", null);
  await recordAudit({ orgId: org.id, actor: user.id, action: "api_key.revoked", targetType: "api_key", targetId: id });
  revalidatePath("/app/settings/api");
}
