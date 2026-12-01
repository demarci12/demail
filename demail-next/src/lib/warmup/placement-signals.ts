import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { PlacementSignal } from "./plan";

export async function readPlacementSignals(supabase: SupabaseClient<Database>, orgId: string, mailboxIds: string[], now: Date) {
  const signals = new Map<string, PlacementSignal>();
  // Keep the RPC payload and response below the PostgREST row limit even in large workspaces.
  for (let offset = 0; offset < mailboxIds.length; offset += 200) {
    const { data, error } = await supabase.rpc("warmup_placement_signals", {
      p_org: orgId,
      p_now: now.toISOString(),
      p_mailbox_ids: mailboxIds.slice(offset, offset + 200),
    });
    if (error?.code === "PGRST202") return signals;
    if (error) throw new Error("Could not read warmup placement signals");
    for (const row of data ?? []) signals.set(row.mailbox_id, row);
  }
  return signals;
}
