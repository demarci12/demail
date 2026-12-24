import { recipientBlock } from "@/lib/mail/recipient-block";
import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { escapeHtml } from "@/lib/merge";
import { linkifyPlain } from "@/lib/tracking/rewrite";
import { MailAuthError } from "@/lib/mail/credentials";
import { sendThrough } from "@/lib/mail/send";
import type { SendOutcome } from "@/lib/mail/types";
type Mailbox = Database["public"]["Tables"]["mailboxes"]["Row"];
// A test of a saved step: no tracking, no messages row, and unsubscribe links that verify for no contact.
export async function sendStepTest(
  admin: SupabaseClient<Database>,
  mailbox: Mailbox,
  input: { to: string; subject: string; text: string; testKey: string; baseUrl: string },
): Promise<SendOutcome> {
  if (mailbox.status !== "active") return { ok: false, retryable: false, message: "This mailbox is not active" };
  const to = input.to.trim().toLowerCase();
  const [health, block] = await Promise.all([
    admin.from("mailbox_health").select("band").eq("organization_id", mailbox.organization_id)
      .eq("mailbox_id", mailbox.id).maybeSingle(),
    recipientBlock(admin, mailbox.organization_id, to),
  ]);
  if (block) return block;
  if (health.error) return { ok: false, retryable: true, message: "Could not check sender health" };
  if (health.data?.band === "paused") return { ok: false, retryable: false, message: "Sending is paused for this mailbox. Check Deliverability" };
  const base = input.baseUrl.replace(/\/$/, "");
  const link = `${base}/unsubscribe/preview`;
  const sigPlain = mailbox.signature_plain ? `\n\n${mailbox.signature_plain}` : "";
  const name = mailbox.from_name.replace(/["<>\r\n]/g, "").trim();
  try {
    return await sendThrough(admin, mailbox, {
      campaign: true,
      from: name ? `${name} <${mailbox.email}>` : mailbox.email,
      to,
      replyTo: mailbox.reply_to,
      subject: `[Test] ${input.subject}`,
      text: `${input.text}${sigPlain}\n\n--\nTo stop receiving these emails: ${link}`,
      html: `${linkifyPlain(input.text + sigPlain, null)}<p style="font-size:12px;color:#64748b"><a href="${escapeHtml(link)}">Unsubscribe</a></p>`,
      unsubscribeUrl: link,
      oneClickUrl: `${base}/api/unsubscribe/preview`,
      idempotencyKey: `test:${input.testKey}:${contentHash(mailbox.id, input.subject, input.text)}:${Math.floor(Date.now() / 60000)}`,
    });
  } catch (e) {
    if (e instanceof MailAuthError) return { ok: false, retryable: false, message: "Reconnect this mailbox first" };
    return { ok: false, retryable: true, message: "Could not reach the mail provider" };
  }
}
function contentHash(mailboxId: string, subject: string, text: string): string {
  return createHash("sha256").update(`${mailboxId}\n${subject}\n${text}`).digest("hex").slice(0, 16);
}
