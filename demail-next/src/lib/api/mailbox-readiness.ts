import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

// Configuration readiness uses stored mailbox state. It does not probe the provider.
export function mailboxReadiness(hasActive: boolean, hasMailbox: boolean) {
  const state = hasActive ? "active_mailbox_available" : hasMailbox ? "no_active_mailbox" : "no_mailboxes";
  const nextAction = hasActive ? null : hasMailbox ? "review_mailboxes" : "connect_mailbox";
  return { state, next_action: nextAction, basis: "stored_status" };
}

export async function readMailboxReadiness(db: ScopedDb) {
  const { data: active, error: activeError } = await db.select("mailboxes", "id").eq("status", "active").limit(1);
  if (activeError) dbFail(activeError);
  if (active?.length) return mailboxReadiness(true, true);

  const { data: existing, error: existingError } = await db.select("mailboxes", "id").limit(1);
  if (existingError) dbFail(existingError);
  return mailboxReadiness(false, Boolean(existing?.length));
}
