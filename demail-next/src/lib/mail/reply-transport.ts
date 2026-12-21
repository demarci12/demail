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
  const resendSetupIssue = isResend && !servers?.imap_host
    ? !address || !process.env.RESEND_INBOUND_API_KEY?.trim() || !webhookEnv().RESEND_WEBHOOK_SECRET
      ? "operator_configuration_required"
      : mailbox.email.toLowerCase() !== address ||
          parseAddress(mailbox.reply_to || mailbox.email).address.toLowerCase() !== address
        ? "mailbox_address_mismatch"
        : null
    : null;
  const transport = mailbox.provider === "resend" ? "none" : !isSmtp ? "provider_sync"
    : servers?.imap_host ? "imap" : isResend && !resendSetupIssue ? "resend_webhook" : "none";
  const nextAction = transport === "none"
    ? isResend ? "configure_resend_inbound" : "connect_imap"
    : transport === "resend_webhook" || mailbox.last_synced_at
      ? "verify_reply_with_controlled_inbox" : "check_mailbox_sync";
  return { transport, nextAction, resendSetupIssue };
}

// Mailboxes whose replies never reach Demail. One whose replies go to another connected inbox is fine.
export function deafMailboxes(mailboxes: (ReplyMailbox & { id: string; status: string })[]): Set<string> {
  const hears = new Map(mailboxes.map((m) => [m.id, describeReplyTransport(m).transport !== "none"]));
  const inboxes = new Set(mailboxes.filter((m) => m.status === "active" && hears.get(m.id)).map((m) => m.email.toLowerCase()));
  return new Set(mailboxes.filter((m) => !hears.get(m.id) && !(m.reply_to && inboxes.has(parseAddress(m.reply_to).address.toLowerCase()))).map((m) => m.id));
}
