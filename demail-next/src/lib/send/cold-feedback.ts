import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { coldCeiling } from "./ramp";

type Mailbox = Pick<Database["public"]["Tables"]["mailboxes"]["Row"], "id" | "daily_limit" | "warmup_enabled" | "warmup_started_at">;

export async function readColdCeilings(supabase: SupabaseClient<Database>, orgId: string, mailboxes: Mailbox[], now: Date) {
  const warming = mailboxes.filter((mailbox) => mailbox.warmup_enabled && mailbox.warmup_started_at);
  const ceilings = new Map(warming.map((mailbox) => [mailbox.id, coldCeiling(mailbox.daily_limit, 0, 0)]));
  for (let offset = 0; offset < warming.length; offset += 200) {
    const batch = warming.slice(offset, offset + 200);
    const { data, error } = await supabase.rpc("cold_ramp_feedback", {
      p_org: orgId, p_now: now.toISOString(), p_mailbox_ids: batch.map((mailbox) => mailbox.id),
    });
    if (error || !data) break;
    const feedback = new Map(data.map((row) => [row.mailbox_id, row]));
    for (const mailbox of batch) {
      const state = feedback.get(mailbox.id);
      if (state) ceilings.set(mailbox.id, coldCeiling(mailbox.daily_limit, state.clean_days, state.confirmed_replies));
    }
  }
  return ceilings;
}
