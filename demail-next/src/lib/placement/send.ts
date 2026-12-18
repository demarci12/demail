import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { MailAuthError } from "@/lib/mail/credentials";
import { sendThrough } from "@/lib/mail/send";
import { render, type LibraryThread } from "@/lib/warmup/library";
import { firstName, senderAddress } from "@/lib/warmup/run";

type Mailbox = Database["public"]["Tables"]["mailboxes"]["Row"];
const BUDGET_MS = 35_000;

// Sends one ordinary email per recipient, one at a time, and records each outcome.
export async function sendPlacementTest(
  admin: SupabaseClient<Database>,
  sender: Mailbox,
  test: { id: string; token: string; subject: string },
  content: LibraryThread,
  recipients: { resultId: string; mailbox: Mailbox }[],
): Promise<void> {
  const started = Date.now();
  let stopped: string | null = null;
  for (const { resultId, mailbox } of recipients) {
    if (!stopped && Date.now() - started > BUDGET_MS) stopped = "Not sent: sending took too long";
    let patch: Database["public"]["Tables"]["placement_test_results"]["Update"];
    if (stopped) patch = { status: "failed", error: stopped };
    else {
      try {
        const outcome = await sendThrough(admin, sender, {
          from: senderAddress(sender),
          to: mailbox.email,
          subject: test.subject,
          text: render(content.turns[0], { to_first: firstName(mailbox), from_first: firstName(sender) }),
          unsubscribeUrl: "",
          oneClickUrl: "",
          idempotencyKey: `placement:${resultId}`,
          plain: true,
          ref: test.token,
        });
        patch = outcome.ok
          ? { status: "sent", sent_at: new Date().toISOString(), rfc_message_id: outcome.rfcMessageId ?? null }
          : { status: "failed", error: outcome.message.slice(0, 300) };
      } catch (e) {
        const message = e instanceof MailAuthError ? "Reconnect the sending mailbox first" : "Could not reach the mail provider";
        if (e instanceof MailAuthError) stopped = message;
        patch = { status: "failed", error: message };
      }
    }
    const { error } = await admin.from("placement_test_results").update(patch).eq("id", resultId).eq("organization_id", sender.organization_id);
    if (error) console.error("placement test result not saved", error.code);
  }
}
