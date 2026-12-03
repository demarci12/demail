import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyUnsubscribeTicket, isUnsubscribeTicket } from "@/lib/unsubscribe-tickets";
import { verifyUnsubscribe } from "@/lib/unsubscribe";
// Suppresses the contact's address, unsubscribes the contact and stops its active enrollments.
export async function applyUnsubscribe(token: string): Promise<boolean> {
  if (isUnsubscribeTicket(token)) return applyUnsubscribeTicket(token);
  const parsed = verifyUnsubscribe(token);
  if (!parsed) return false;
  const { data, error } = await createAdminClient().rpc("apply_contact_unsubscribe", {
    p_org: parsed.orgId,
    p_contact: parsed.contactId,
  });
  if (error) throw new Error("Could not apply unsubscribe");
  return data === true;
}
