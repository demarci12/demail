import { placeholders } from "@/lib/copy-check";
import { figures } from "@/lib/ai/claims";
import { ACTIVE_SENDER_FIELDS, launchSenderProblem } from "@/lib/send/provider-policy";
import { campaignLaunchProblems, type GraphStep } from "@/lib/send/branch";
import { requiredEmailFields } from "@/lib/merge";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

export async function readCampaignStructure(db: ScopedDb, id: string) {
  const [steps, senders, activeSenders, policy] = await Promise.all([
    db.select("campaign_steps", "id, position, type, branch_condition, yes_action, yes_step_id, no_action, no_step_id", { count: "exact" })
      .eq("campaign_id", id).order("position"),
    db.select("campaign_mailboxes", "mailbox_id", { count: "exact" }).eq("campaign_id", id).limit(1),
    db.select("campaign_mailboxes", ACTIVE_SENDER_FIELDS, { count: "exact" })
      .eq("campaign_id", id).eq("mailboxes.status", "active"),
    db.campaignPolicyIssue(id),
  ]);
  const error = steps.error ?? senders.error ?? activeSenders.error ?? policy.error;
  if (error) dbFail(error);
  const graph = (steps.data ?? []) as unknown as GraphStep[];
  if (steps.count !== graph.length || senders.count === null || activeSenders.count === null) return null;
  const problems = campaignLaunchProblems(graph, graph.filter((step) => step.type === "email").length, senders.count);
  const providerProblem = senders.count ? launchSenderProblem(activeSenders.data, activeSenders.count) : null;
  if (policy.data) problems.push(policy.data === "workspace_paused" ? "Campaign sending is paused for this workspace." : "Check SPF, DKIM and DMARC for every active sender in Deliverability.");
  if (providerProblem) problems.push(providerProblem);
  return { problems, assigned_senders: senders.count, active_assigned_senders: activeSenders.count };
}

type ReviewStep = {
  id: string;
  subject: string | null;
  body_plain: string | null;
  body_html: string | null;
  campaign_step_variants: { id: string; label: string; subject: string; body_plain: string; active: boolean }[];
};

// The caller first validates the campaign's ownership. Only aggregate counts go to MCP.
export async function readCampaignPersonalization(db: ScopedDb, id: string) {
  const { data, error, count } = await db.select(
    "campaign_steps",
    "id, subject, body_plain, body_html, campaign_step_variants(id, label, subject, body_plain, active)",
    { count: "exact" },
  ).eq("campaign_id", id).eq("type", "email").order("position");
  if (error) dbFail(error);
  const steps = (data ?? []) as unknown as ReviewStep[];
  if (count !== steps.length) return null;
  function inspect(step_id: string, variant: string, subject: string | null, body: string | null, html: string | null = null) {
    return {
      step_id, variant, fields: requiredEmailFields(subject, body, html),
      figures: figures(subject, body), blanks: placeholders(subject, body).length,
    };
  }
  const checks = steps.flatMap(step => [
    inspect(step.id, "A", step.subject, step.body_plain, step.body_html),
    ...step.campaign_step_variants.filter(v => v.active).map(v => inspect(step.id, v.label, v.subject, v.body_plain)),
  ]);
  const blanks = checks.filter(c => c.blanks).map(c => ({ step_id: c.step_id, variant: c.variant, placeholder_count: c.blanks }));
  const claims = checks.filter(c => c.figures.length).map(c => ({ step_id: c.step_id, variant: c.variant, figure_count: c.figures.length }));
  const mergeChecks = checks.filter(c => c.fields.length);

  const warnings: { step_id: string; variant: string; enrollments_with_missing_fields: number }[] = [];
  for (let offset = 0; offset < mergeChecks.length; offset += 5) {
    const batch = await Promise.all(mergeChecks.slice(offset, offset + 5).map(async ({ step_id, variant, fields }) => {
      const { data, error } = await db.campaignMissingMergeFields(id, fields);
      if (error) dbFail(error);
      return { step_id, variant, enrollments_with_missing_fields: Number(data?.[0]?.total ?? 0) };
    }));
    warnings.push(...batch.filter((item) => item.enrollments_with_missing_fields > 0));
  }
  return { warnings, claims, blanks };
}
