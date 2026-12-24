import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { SendOutcome } from "./types";

// The case-insensitive address index and the exact domain index each admit one match.
export async function recipientBlock(
  db: SupabaseClient<Database>, orgId: string, address: string,
): Promise<Extract<SendOutcome, { ok: false }> | null> {
  const to = address.trim().toLowerCase();
  const [people, domains] = await Promise.all([
    db.from("suppressed_recipients").select("expires_at").eq("organization_id", orgId)
      .ilike("email", to.replace(/[\\%_]/g, "\\$&")),
    db.from("suppressed_domains").select("id").eq("organization_id", orgId)
      .eq("domain", to.slice(to.lastIndexOf("@") + 1)).limit(1),
  ]);
  if (people.error || domains.error || !people.data || !domains.data)
    return { ok: false, retryable: true, message: "Could not check the suppression list" };
  if (domains.data.length)
    return { ok: false, retryable: false, message: "That domain is on the suppression list" };
  if (people.data.some(row => !row.expires_at || !(Date.parse(row.expires_at) <= Date.now())))
    return { ok: false, retryable: false, message: "That address is on the suppression list" };
  return null;
}
