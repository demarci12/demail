import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { SyncError, type Inbound } from "@/lib/sync/types";
import { findByRef, findInRecipient, type Placement } from "@/lib/warmup/placement";
import { WATCH_MS } from "./plan";

type Admin = SupabaseClient<Database>;
type Mailbox = Pick<Database["public"]["Tables"]["mailboxes"]["Row"], "id" | "organization_id" | "provider">;

// Runs after each mailbox sync and stores where waiting placement test emails landed. Test mail never reaches the message store.
export async function recordPlacements(admin: Admin, mailbox: Mailbox, messages: Inbound[]): Promise<void> {
  const org = mailbox.organization_id;
  const { data: open, error } = await admin.from("placement_test_results").select("id, test_id, rfc_message_id, created_at")
    .eq("recipient_mailbox_id", mailbox.id).eq("organization_id", org).is("placement", null)
    .gte("created_at", new Date(Date.now() - WATCH_MS).toISOString());
  // A failed read, such as a missing table before the migration, must not stop the mailbox sync.
  if (error || !open?.length) return;
  const { data: tests } = await admin.from("placement_tests").select("id, token, sender_mailbox_id").eq("organization_id", org).in("id", open.map((r) => r.test_id));
  const { data: senders } = await admin.from("mailboxes").select("id, email").eq("organization_id", org).in("id", (tests ?? []).map((x) => x.sender_mailbox_id));
  for (const row of open) {
    const test = tests?.find((x) => x.id === row.test_id);
    if (!test) continue;
    let placement: Placement | null = null;
    if (mailbox.provider === "smtp") {
      placement = messages.find((m) => m.headers.ref?.trim() === test.token)?.folder ?? null;
    } else {
      try {
        const sender = senders?.find((s) => s.id === test.sender_mailbox_id)?.email;
        const found = (row.rfc_message_id ? await findInRecipient(admin, mailbox, row.rfc_message_id) : null)
          ?? (sender ? await findByRef(admin, mailbox, sender, test.token, new Date(new Date(row.created_at).getTime() - 5 * 60_000)) : null);
        placement = found?.placement ?? null;
      } catch (e) {
        // Looked up again on the next sync.
        console.error("placement lookup failed", { mailbox: mailbox.id, reason: e instanceof Error ? e.name : "unknown" });
        continue;
      }
    }
    if (!placement) continue;
    const { error: saveError } = await admin.from("placement_test_results").update({ placement, placed_at: new Date().toISOString() })
      .eq("id", row.id).eq("organization_id", org).is("placement", null);
    // IMAP reads a message once, so the sync is retried instead of moving the cursor past it.
    if (saveError) throw new SyncError("Could not store a placement test result");
  }
}
