import { reviewCopy, reviewFields, reviewMergeFields } from "@/lib/campaign-copy-review";
import { placeholders } from "@/lib/copy-check";
import { figures } from "@/lib/ai/claims";
import { ACTIVE_SENDER_FIELDS, launchSenderProblem, senderIssue } from "@/lib/send/provider-policy";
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
  if (!steps.data || !senders.data || !activeSenders.data) return null;
  const graph = steps.data as unknown as GraphStep[];
  if (steps.count !== graph.length || senders.count === null || activeSenders.count === null || activeSenders.count > senders.count || activeSenders.data.length !== activeSenders.count) return null;
  const problems = campaignLaunchProblems(graph, graph.filter((step) => step.type === "email").length, senders.count);
  const providerProblem = launchSenderProblem(activeSenders.data, activeSenders.count);
  if (policy.data) problems.push(policy.data === "workspace_paused" ? "Campaign sending is paused for this workspace." : "Check SPF, DKIM and DMARC for every active sender in Deliverability.");
  if (senders.count && providerProblem) problems.push(providerProblem);
  return { problems, sender_issue: senderIssue(providerProblem), assigned_senders: senders.count, active_assigned_senders: activeSenders.count };
}

// The caller first validates the campaign's ownership. Only aggregate counts go to MCP.
export async function readCampaignPersonalization(db: ScopedDb, id: string) {
  const { data, error, count } = await db.select(
    "campaign_steps",
    reviewFields,
    { count: "exact" },
  ).eq("campaign_id", id).eq("type", "email").order("position");
  if (error) dbFail(error);
  const steps = reviewCopy({ data, count, error });
  if (!steps) return null;
  function inspect(step_id: string, variant: string, subject: string | null, body: string | null, html: string | null = null) {
    return {
      step_id, variant, fields: requiredEmailFields(subject, body, html),
      figures: figures(subject, body), blanks: placeholders(subject, body).length,
    };
  }
  const checks = steps.flatMap(step => [
    inspect(step.id, "A", step.subject, step.body_plain, step.body_html),
    ...step.variants.map(v => inspect(step.id, v.label, v.subject, v.body_plain)),
  ]);
  const blanks = checks.filter(c => c.blanks).map(c => ({ step_id: c.step_id, variant: c.variant, placeholder_count: c.blanks }));
  const claims = checks.filter(c => c.figures.length).map(c => ({ step_id: c.step_id, variant: c.variant, figure_count: c.figures.length }));
  const results = await reviewMergeFields(checks, async fields => {
    const { data, error } = await db.campaignMissingMergeFields(id, fields);
    if (error) dbFail(error);
    return data as { total: number }[] | null;
  });
  if (!results) return null;
  const warnings = [];
  for (const { step_id, variant, rows } of results) {
    if (!rows.length) continue;
    const total = Number(rows[0].total);
    if (!Number.isSafeInteger(total) || total < rows.length) return null;
    warnings.push({ step_id, variant, enrollments_with_missing_fields: total });
  }
  return { warnings, claims, blanks };
}
