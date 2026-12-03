import { campaignLaunchProblems, type GraphStep } from "@/lib/send/branch";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

export async function readCampaignStructure(db: ScopedDb, id: string) {
  const [steps, senders, activeSenders] = await Promise.all([
    db.select("campaign_steps", "id, position, type, branch_condition, yes_action, yes_step_id, no_action, no_step_id", { count: "exact" })
      .eq("campaign_id", id).order("position"),
    db.select("campaign_mailboxes", "mailbox_id", { count: "exact" }).eq("campaign_id", id).limit(1),
    db.select("campaign_mailboxes", "mailbox_id, mailboxes!inner(status)", { count: "exact" })
      .eq("campaign_id", id).eq("mailboxes.status", "active").limit(1),
  ]);
  const error = steps.error ?? senders.error ?? activeSenders.error;
  if (error) dbFail(error);
  const graph = (steps.data ?? []) as unknown as GraphStep[];
  if (steps.count !== graph.length || senders.count === null || activeSenders.count === null) return null;
  const problems = campaignLaunchProblems(graph, graph.filter((step) => step.type === "email").length, senders.count);
  if (senders.count > 0 && activeSenders.count === 0) problems.push("Activate at least one assigned sender before sending.");
  return { problems, assigned_senders: senders.count, active_assigned_senders: activeSenders.count };
}
