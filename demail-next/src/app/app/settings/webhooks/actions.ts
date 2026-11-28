"use server";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { getOrgContext } from "@/lib/org";
import { canSeal, sealFor } from "@/lib/crypto/secretbox";
import { checkWebhookUrl } from "@/lib/webhooks/url";
import { newWebhookSecret, WEBHOOK_EVENTS } from "@/lib/webhooks/sign";

export type EndpointState = { error?: string; secret?: string } | null;
const uuid = z.string().uuid();

export async function createWebhookEndpoint(_prev: EndpointState, formData: FormData): Promise<EndpointState> {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can add webhooks." };
  if (!canSeal()) return { error: "Set MAILBOX_ENCRYPTION_KEY on the server to store a webhook secret." };
  const url = checkWebhookUrl(String(formData.get("url") ?? ""));
  if (!url.ok) return { error: url.message };
  const events = [...new Set(formData.getAll("event").map(String).filter((e): e is (typeof WEBHOOK_EVENTS)[number] => (WEBHOOK_EVENTS as readonly string[]).includes(e)))];
  if (events.length === 0) return { error: "Pick at least one event." };
  const description = String(formData.get("description") ?? "").trim().slice(0, 120) || null;
  const secret = newWebhookSecret();
  const { error } = await (supabase as unknown as SupabaseClient).rpc("create_webhook_endpoint", {
    p_org: org.id,
    p_url: url.url,
    p_description: description,
    p_events: events,
    p_secret_sealed: sealFor("webhook-secret", secret),
  });
  if (error) return { error: error.code === "54000" ? "This workspace has 20 endpoints. Remove one first." : "Could not add the webhook." };
  await recordAudit({ orgId: org.id, actor: user.id, action: "webhook.created", targetType: "webhook", metadata: { events: events.join(" ") } });
  revalidatePath("/app/settings/webhooks");
  return { secret };
}

export async function toggleWebhookEndpoint(id: string, enabled: boolean) {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage || !uuid.safeParse(id).success) return;
  await (supabase as unknown as SupabaseClient).from("webhook_endpoints").update({ enabled }).eq("id", id).eq("organization_id", org.id);
  await recordAudit({ orgId: org.id, actor: user.id, action: enabled ? "webhook.enabled" : "webhook.disabled", targetType: "webhook", targetId: id });
  revalidatePath("/app/settings/webhooks");
}

export async function deleteWebhookEndpoint(id: string) {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage || !uuid.safeParse(id).success) return;
  await (supabase as unknown as SupabaseClient).from("webhook_endpoints").delete().eq("id", id).eq("organization_id", org.id);
  await recordAudit({ orgId: org.id, actor: user.id, action: "webhook.deleted", targetType: "webhook", targetId: id });
  revalidatePath("/app/settings/webhooks");
}
