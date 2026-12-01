import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

export async function readActiveCampaignMailboxes(supabase: SupabaseClient<Database>, orgId: string, mailboxIds: string[]) {
  const active = new Set<string>();
  for (let offset = 0; offset < mailboxIds.length; offset += 200) {
    const { data, error } = await supabase.rpc("warmup_campaign_mailboxes", {
      p_org: orgId,
      p_mailbox_ids: mailboxIds.slice(offset, offset + 200),
    });
    if (error?.code === "PGRST202") return active;
    if (error) throw new Error("Could not read active campaign mailboxes");
    for (const row of data ?? []) active.add(row.mailbox_id);
  }
  return active;
}
