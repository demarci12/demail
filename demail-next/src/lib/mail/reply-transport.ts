import "server-only";
import { webhookEnv } from "@/lib/env";
import { parseAddress } from "./mime";

type MailboxServers = { smtp_host: string; imap_host: string | null };
type ReplyMailbox = {
  email: string;
  reply_to: string | null;
  provider: string;
  last_synced_at: string | null;
  mailbox_servers: MailboxServers | MailboxServers[] | null;
};

export function describeReplyTransport(mailbox: ReplyMailbox) {
  const joined = mailbox.mailbox_servers;
  const servers = Array.isArray(joined) ? joined[0] : joined;
  const isSmtp = mailbox.provider === "smtp";
  const isResend = isSmtp && servers?.smtp_host === "smtp.resend.com";
  const address = process.env.RESEND_INBOUND_ADDRESS?.trim().toLowerCase();
  const webhookConfigured = Boolean(isResend && address &&
    mailbox.email.toLowerCase() === address &&
    parseAddress(mailbox.reply_to || mailbox.email).address.toLowerCase() === address &&
    process.env.RESEND_INBOUND_API_KEY?.trim() && webhookEnv().RESEND_WEBHOOK_SECRET);
  const transport = mailbox.provider === "resend" ? "none" : !isSmtp ? "provider_sync"
    : servers?.imap_host ? "imap" : webhookConfigured ? "resend_webhook" : "none";
  const nextAction = transport === "none"
    ? isResend ? "configure_resend_inbound" : "connect_imap"
    : transport === "resend_webhook" || mailbox.last_synced_at
      ? "verify_reply_with_controlled_inbox" : "check_mailbox_sync";
  return { transport, nextAction };
}
