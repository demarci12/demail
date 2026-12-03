import { mailEnv, oauthProviders } from "@/lib/env";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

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
    db.select("mailboxes", "id").eq("status", "active").in("provider", ["google", "microsoft", "smtp"]).limit(1),
  ]);
  const error = existing.error ?? active.error ?? connected.error;
  if (error) dbFail(error);

  const oauth = oauthProviders();
  const methods = [
    ...(oauth.google ? [{ provider: "google", user_action: "provider_consent" }] : []),
    ...(oauth.microsoft ? [{ provider: "microsoft", user_action: "provider_consent" }] : []),
    ...(mailEnv().MAILBOX_ENCRYPTION_KEY ? [{ provider: "smtp", user_action: "enter_credentials_in_dashboard" }] : []),
  ];
  const connectedMailboxAvailable = Boolean(connected.data?.length);
  return {
    ...mailboxReadiness(Boolean(active.data?.length), Boolean(existing.data?.length)),
    workspace_id: orgId,
    active_connected_mailbox_available: connectedMailboxAvailable,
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
