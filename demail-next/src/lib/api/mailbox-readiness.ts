import { mailEnv, oauthProviders } from "@/lib/env";
import { describeReplyTransport } from "@/lib/mail/reply-transport";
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
  const reply = connectedMailbox ? describeReplyTransport(connectedMailbox) : null;
  const connectedMailboxAvailable = Boolean(connectedMailbox);
  return {
    ...mailboxReadiness(Boolean(active.data?.length), Boolean(existing.data?.length)),
    workspace_id: orgId,
    active_connected_mailbox_available: connectedMailboxAvailable,
    reply_sync_evidence: connectedMailbox && reply ? {
      mailbox_id: connectedMailbox.id,
      provider: connectedMailbox.provider,
      transport: reply.transport,
      last_successful_sync_at: connectedMailbox.last_synced_at,
      next_action: reply.nextAction,
      ...(reply.resendSetupIssue ? { resend_setup_issue: reply.resendSetupIssue } : {}),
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
