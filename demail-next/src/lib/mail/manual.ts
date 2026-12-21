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
  const [people, domains] = await Promise.all([
    admin.from("suppressed_recipients").select("expires_at").eq("organization_id", mailbox.organization_id).eq("email", to),
    admin.from("suppressed_domains").select("id").eq("organization_id", mailbox.organization_id).eq("domain", to.slice(to.lastIndexOf("@") + 1)).limit(1),
  ]);
  if (people.error || domains.error) return { ok: false, retryable: true, message: "Could not check the suppression list" };
  // A block with an end date stops counting once it has passed, as in campaigns.
  if (people.data.some((r) => !r.expires_at || new Date(r.expires_at) > new Date())) return { ok: false, retryable: false, message: "That address is on the suppression list" };
  if (domains.data.length > 0) return { ok: false, retryable: false, message: "That domain is on the suppression list" };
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
