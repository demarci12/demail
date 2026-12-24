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

export const ACTIVE_SENDER_FIELDS = "mailbox_id, mailboxes!inner(status, provider, mailbox_servers(smtp_host))";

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
