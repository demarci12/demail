import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { saveServers, type SmtpImapInput } from "./config";

// Finds or inserts the mailbox by (organization_id, email) and stores servers and sealed credentials; throws on failure.
export async function storeSmtpMailbox(admin: SupabaseClient<Database>, orgId: string, input: SmtpImapInput, fromName: string, createdBy: string | null): Promise<string> {
  const { data: existing } = await admin.from("mailboxes").select("id, status, provider").eq("organization_id", orgId).eq("email", input.email).maybeSingle();
  if (existing && existing.provider !== "smtp") throw new Error("exists");
  let id = existing?.id;
  if (id) {
    // Reconnecting restores credentials only; a paused mailbox stays paused.
    const update = existing?.status === "paused" ? { last_error: null } : { status: "active" as const, last_error: null };
    const { error } = await admin.from("mailboxes").update(update).eq("id", id).eq("organization_id", orgId);
    if (error) throw new Error("update failed");
  } else {
    const { data, error } = await admin
      .from("mailboxes")
      .insert({ organization_id: orgId, email: input.email, provider: "smtp", status: "active", from_name: fromName, created_by: createdBy })
      .select("id")
      .single();
    if (error || !data) throw new Error("insert failed");
    id = data.id;
  }
  await saveServers(admin, { id, organization_id: orgId }, input);
  const { data: prior } = await admin.from("mailbox_sync_state").select("cursor").eq("mailbox_id", id).eq("organization_id", orgId).maybeSingle();
  const { error: syncError } = await admin
    .from("mailbox_sync_state")
    .upsert({ mailbox_id: id, organization_id: orgId, cursor: prior?.cursor ?? null, next_sync_at: new Date().toISOString(), consecutive_errors: 0 });
  if (syncError) throw new Error("sync state failed");
  return id;
}
