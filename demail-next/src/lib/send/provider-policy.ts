import { z } from "zod";

// Resend's acceptable use policy excludes cold outreach, including via SMTP.
// Demail campaigns do not distinguish opt-in marketing from cold outreach.
export const CAMPAIGN_PROVIDER_ERROR =
  "Remove Resend from campaign senders and connect a mailbox whose provider permits your intended use.";

export function isResendSender(provider: string, host?: string | null) {
  const name = host?.trim().toLowerCase().replace(/\.+$/, "");
  return provider === "resend" || (provider === "smtp" && (name === "resend.com" || !!name?.endsWith(".resend.com")));
}

const smtpServer = z.object({ smtp_host: z.string().trim().min(1) });
const assignments = z.array(z.object({
  mailboxes: z.object({
    provider: z.enum(["google", "microsoft", "smtp", "resend"]),
    mailbox_servers: z.union([smtpServer, z.array(smtpServer).max(1)]).nullable(),
  }),
}));

export const ACTIVE_SENDER_FIELDS = "mailbox_id, mailboxes!inner(status, provider, mailbox_servers(smtp_host), mailbox_health(band))";

export function campaignProviderProblem(rows: unknown, count: number | null) {
  const incomplete = "Could not verify all campaign senders. Check mailbox settings before launching.";
  const parsed = assignments.safeParse(rows);
  if (!parsed.success || parsed.data.length !== count) return incomplete;
  for (const { mailboxes: mailbox } of parsed.data) {
    const servers = mailbox.mailbox_servers;
    const server = Array.isArray(servers) ? servers[0] : servers;
    if (mailbox.provider === "smtp" && !server?.smtp_host) return incomplete;
    if (isResendSender(mailbox.provider, server?.smtp_host)) return CAMPAIGN_PROVIDER_ERROR;
  }
  return null;
}

export const SENDER_PROVIDER_FIELDS = "id, provider, mailbox_servers(smtp_host)";

export function supportsCampaigns(mailbox: unknown) {
  return campaignProviderProblem([{ mailboxes: mailbox }], 1) === null;
}

// Bound PostgREST URL length even when an agent replaces 1,000 assignments.
export async function assignmentProblem(ids: string[], read: (batch: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const unique = [...new Set(ids)];
  for (let offset = 0; offset < unique.length; offset += 100) {
    const batch = unique.slice(offset, offset + 100);
    const { data, error } = await read(batch);
    if (error || !data || data.length !== batch.length) return "Could not verify every selected mailbox in this workspace.";
    const problem = campaignProviderProblem(data.map((mailboxes) => ({ mailboxes })), batch.length);
    if (problem) return problem;
  }
  return null;
}

export function healthBand(health: unknown): string | null {
  const row = Array.isArray(health) ? health[0] : health;
  return row && typeof row === "object" && typeof row.band === "string" ? row.band : null;
}

export function healthPaused(health: unknown) {
  return healthBand(health) === "paused";
}

export const NO_ACTIVE_SENDER = "Activate at least one assigned sender before sending.";
const PAUSED_SENDERS = "All active campaign senders are paused. Review Deliverability before launch.";

// Draft assignments may be preserved while a mailbox recovers. Never recommend it during a pause.
export function campaignSenderAvailable(mailbox: { status: string; mailbox_health: unknown; mailbox_servers: unknown }) {
  return mailbox.status === "active" && !healthPaused(mailbox.mailbox_health) && supportsCampaigns(mailbox);
}

export function launchSenderProblem(rows: unknown, count: number | null) {
  const problem = campaignProviderProblem(rows, count);
  if (problem) return problem;
  if (count === 0) return NO_ACTIVE_SENDER;
  if (Array.isArray(rows) && rows.length && rows.every((r) => healthPaused(r.mailboxes.mailbox_health))) {
    return PAUSED_SENDERS;
  }
  return null;
}

export const CAMPAIGN_ASSIGNMENT_FIELDS = `campaign_id, ${ACTIVE_SENDER_FIELDS}`;
type SenderIssue = "no_active_sender" | "replace_provider" | "health_paused" | "check_settings";

export function senderIssue(problem: string | null): SenderIssue | null {
  if (!problem) return null;
  if (problem === NO_ACTIVE_SENDER) return "no_active_sender";
  if (problem === CAMPAIGN_PROVIDER_ERROR) return "replace_provider";
  return problem === PAUSED_SENDERS ? "health_paused" : "check_settings";
}

// Include only the reason in campaign reads. Server details stay in the workspace.
export async function campaignSenderIssues(
  ids: string[],
  read: (batch: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown; count: number | null }>,
) {
  const issues = new Map<string, SenderIssue>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    const { data, error, count } = await read(batch);
    const rows = z.array(z.looseObject({ campaign_id: z.string() })).safeParse(data);
    if (error || !rows.success || rows.data.length !== count || rows.data.some(r => !batch.includes(r.campaign_id))) {
      for (const id of batch) issues.set(id, "check_settings");
      continue;
    }
    for (const id of batch) {
      const links = rows.data.filter(r => r.campaign_id === id);
      const issue = senderIssue(launchSenderProblem(links, links.length));
      if (issue) issues.set(id, issue);
    }
  }
  return issues;
}

// An informational handoff only. Never propose changing an active sender in place.
export function campaignSenderHandoff(
  workspaceId: string, campaign: { id: string; status: string }, issue?: SenderIssue,
) {
  if (!issue || campaign.status === "completed") return null;
  const target = issue === "check_settings"
    ? { action: "check_mailbox_settings", path: "/app/mailboxes" } as const
    : issue === "health_paused"
      ? { action: "review_sender_health", path: "/app/deliverability" } as const
      : campaign.status === "active"
        ? { action: "review_before_pause", path: `/app/campaigns/${campaign.id}` } as const
        : { action: "review_assignments", path: `/app/campaigns/${campaign.id}#campaign-senders` } as const;
  return { ...target, select_workspace_id: workspaceId, resume_with: "list_campaigns" };
}
