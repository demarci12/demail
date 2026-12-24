import { CAMPAIGN_PROVIDER_ERROR, isResendSender } from "@/lib/send/provider-policy";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import type { Database } from "@/lib/database.types";
import { MailAuthError } from "@/lib/mail/credentials";
import { buildMime } from "@/lib/mail/mime";
import type { OutgoingMail, SendOutcome } from "@/lib/mail/types";
import { loadServers } from "./config";
import { resolvePublicHost } from "./hosts";
import { classifySmtpError, envelopeOf, transportOptions } from "./transport";

type Mailbox = Database["public"]["Tables"]["mailboxes"]["Row"];

// Sends one message over SMTP. The raw MIME comes from buildMime so threading and unsubscribe headers match the other providers.
export async function sendSmtp(admin: SupabaseClient<Database>, mailbox: Mailbox, mail: OutgoingMail): Promise<SendOutcome> {
  const servers = await loadServers(admin, mailbox.id, mailbox.organization_id);
  if (mail.campaign && isResendSender("smtp", servers.smtp.host)) {
    return { ok: false, retryable: false, message: CAMPAIGN_PROVIDER_ERROR };
  }
  let ip: string;
  try {
    ip = await resolvePublicHost(servers.smtp.host);
  } catch {
    return { ok: false, retryable: false, message: "The SMTP server address is not allowed" };
  }
  const domain = mailbox.email.split("@")[1] ?? "localhost";
  const { raw, messageId } = buildMime(mail, domain, !mail.plain);
  const transporter = nodemailer.createTransport(transportOptions(servers.smtp, ip));
  try {
    await transporter.sendMail({ envelope: envelopeOf(mail), raw });
    return { ok: true, id: messageId, providerThreadId: mail.thread?.providerThreadId ?? messageId, rfcMessageId: messageId };
  } catch (e) {
    const verdict = classifySmtpError(e as { code?: string; responseCode?: number });
    if ("kind" in verdict) {
      await admin.from("mailboxes").update({ status: "disconnected", last_error: "The SMTP server refused the sign-in. Reconnect this mailbox." }).eq("id", mailbox.id).eq("organization_id", mailbox.organization_id);
      throw new MailAuthError();
    }
    return verdict;
  } finally {
    transporter.close();
  }
}
