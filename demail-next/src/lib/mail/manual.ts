import { recipientBlock } from "./recipient-block";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { MailAuthError } from "./credentials";
import { sendThrough } from "./send";
import type { MailThread, SendOutcome } from "./types";
type Mailbox = Database["public"]["Tables"]["mailboxes"]["Row"];
// One-to-one mail from the unibox: no unsubscribe footer or headers, any mailbox but the shared Resend sender, blocked people and domains refused.
export async function sendManual(
  admin: SupabaseClient<Database>,
  mailbox: Mailbox,
  input: { to: string; subject: string; text: string; thread?: MailThread },
): Promise<SendOutcome> {
  if (mailbox.provider !== "google" && mailbox.provider !== "microsoft" && mailbox.provider !== "smtp") return { ok: false, retryable: false, message: "Only Google, Microsoft and SMTP mailboxes can send from the unibox" };
  if (mailbox.status !== "active") return { ok: false, retryable: false, message: "This mailbox is not active" };
  const to = input.to.trim().toLowerCase();
  const block = await recipientBlock(admin, mailbox.organization_id, to);
  if (block) return block;
  const mail = {
    from: mailbox.from_name ? `${mailbox.from_name} <${mailbox.email}>` : mailbox.email,
    to,
    subject: input.subject,
    text: input.text,
    unsubscribeUrl: "",
    oneClickUrl: "",
    idempotencyKey: crypto.randomUUID(),
    thread: input.thread,
    plain: true,
  };
  try {
    return await sendThrough(admin, mailbox, mail);
  } catch (e) {
    if (e instanceof MailAuthError) return { ok: false, retryable: false, message: "Reconnect this mailbox first" };
    return { ok: false, retryable: true, message: "Could not reach the mail provider" };
  }
}
