import { mailEnv, oauthProviders, webhookEnv } from "@/lib/env";
import { parseAddress } from "@/lib/mail/mime";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

type MailboxServers = { smtp_host: string; imap_host: string | null };

// Configuration readiness uses stored mailbox state. It does not probe the provider.
export function mailboxReadiness(hasActive: boolean, hasMailbox: boolean) {
  const state = hasActive ? "active_mailbox_available" : hasMailbox ? "no_active_mailbox" : "no_mailboxes";
  const nextAction = hasActive ? null : hasMailbox ? "review_mailboxes" : "connect_mailbox";
  return { state, next_action: nextAction, basis: "stored_status" };
}

export async function readMailboxReadiness(db: ScopedDb, orgId: string) {
  const [existing, active, connected] = await Promise.all([
    db.select("mailboxes", "id").limit(1),
    db.select("mailboxes", "id").eq("status", "active").limit(1),
    db.select("mailboxes", "id, email, reply_to, provider, last_synced_at, mailbox_servers(smtp_host, imap_host)").eq("status", "active").in("provider", ["google", "microsoft", "smtp"])
      .order("last_synced_at", { ascending: false, nullsFirst: false }).order("id").limit(1),
  ]);
  const error = existing.error ?? active.error ?? connected.error;
  if (error) dbFail(error);

  const oauth = oauthProviders();
  const methods = [
    ...(oauth.google ? [{ provider: "google", user_action: "provider_consent" }] : []),
    ...(oauth.microsoft ? [{ provider: "microsoft", user_action: "provider_consent" }] : []),
    ...(mailEnv().MAILBOX_ENCRYPTION_KEY ? [{ provider: "smtp", user_action: "enter_credentials_in_dashboard" }] : []),
  ];
  const [connectedMailbox] = (connected.data ?? []) as unknown as {
    id: string;
    provider: "google" | "microsoft" | "smtp";
    last_synced_at: string | null;
    email: string;
    reply_to: string | null;
    mailbox_servers: MailboxServers | MailboxServers[] | null;
  }[];
  const isSmtp = connectedMailbox?.provider === "smtp";
  const joined = connectedMailbox?.mailbox_servers;
  const servers = Array.isArray(joined) ? joined[0] : joined;
  const isResend = isSmtp && servers?.smtp_host === "smtp.resend.com";
  const receivingAddress = process.env.RESEND_INBOUND_ADDRESS?.trim().toLowerCase();
  const webhookConfigured = Boolean(isResend && receivingAddress &&
    connectedMailbox.email.toLowerCase() === receivingAddress &&
    parseAddress(connectedMailbox.reply_to || connectedMailbox.email).address.toLowerCase() === receivingAddress &&
    process.env.RESEND_INBOUND_API_KEY?.trim() && webhookEnv().RESEND_WEBHOOK_SECRET);
  const replyTransport = !connectedMailbox ? null : !isSmtp ? "provider_sync" : servers?.imap_host ? "imap"
    : webhookConfigured ? "resend_webhook" : "none";
  const replyAction = replyTransport === "none"
    ? isResend ? "configure_resend_inbound" : "connect_imap"
    : replyTransport === "resend_webhook" || connectedMailbox?.last_synced_at
      ? "verify_reply_with_controlled_inbox" : "check_mailbox_sync";
  const connectedMailboxAvailable = Boolean(connectedMailbox);
  return {
    ...mailboxReadiness(Boolean(active.data?.length), Boolean(existing.data?.length)),
    workspace_id: orgId,
    active_connected_mailbox_available: connectedMailboxAvailable,
    reply_sync_evidence: connectedMailbox ? {
      mailbox_id: connectedMailbox.id,
      provider: connectedMailbox.provider,
      transport: replyTransport,
      last_successful_sync_at: connectedMailbox.last_synced_at,
      next_action: replyAction,
    } : null,
    connection_methods: methods,
    connection_handoff: connectedMailboxAvailable ? null : {
      action: methods.length ? "open_mailbox_settings_in_workspace" : "ask_instance_operator_to_enable_mailbox_connections",
      path: methods.length ? "/app/mailboxes" : null,
      required_workspace_role: "owner_or_admin",
      select_workspace_id: orgId,
      resume_with: "mailbox_readiness",
    },
  };
}
