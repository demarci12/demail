import { z } from "zod";
import { campaignBrief, planCampaignSequence } from "@/lib/campaign-brief";
import { getCampaign } from "./campaigns";
import { dbFail } from "./handler";
import type { ScopedDb } from "./scope";

const savedStep = z.object({
  position: z.int().nonnegative(), type: z.string(),
  subject: z.string().nullable(), body_plain: z.string().nullable(), body_html: z.string().nullable(),
  wait_seconds: z.number().nullable(), branch_path: z.string().nullable(),
  campaign_step_variants: z.array(z.object({ id: z.string() })),
});

// Compare the caller's plan to the actual draft. Never return stored copy or
// suggest a blind retry when another writer changed the sequence.
export async function inspectSequencePlan(db: ScopedDb, request: z.infer<typeof campaignBrief>) {
  const plan = planCampaignSequence(request);
  if (!request.campaign_id) return plan;
  const id = request.campaign_id;
  const { data } = await getCampaign(db, id);
  const base = { ...plan, campaign_id: id, steps: [], next_step: null };
  if ((data as unknown as { status: string }).status !== "draft") {
    return { ...base, status: "not_draft", next_action: "inspect_campaign_launch" };
  }
  if (!plan.steps.length) return base;
  const result = await db.select("campaign_steps",
    "position, type, subject, body_plain, body_html, wait_seconds, branch_path, campaign_step_variants(id)",
    { count: "exact" }).eq("campaign_id", id).order("position").limit(plan.steps.length + 1);
  if (result.error) dbFail(result.error);
  const rows = z.array(savedStep).safeParse(result.data);
  if (!rows.success || result.count !== rows.data.length) {
    return { ...base, status: "incomplete", next_action: "list_campaign_steps" };
  }
  for (const [i, row] of rows.data.entries()) {
    const expected = plan.steps[i];
    const same = expected && row.position === i && row.type === expected.type &&
      row.body_html === null && row.branch_path === null && !row.campaign_step_variants.length &&
      (expected.type === "wait"
        ? row.wait_seconds === expected.step.amount * 86400 && row.subject === null && row.body_plain === null
        : row.wait_seconds === null && row.subject === expected.step.subject && row.body_plain === expected.step.body_plain);
    if (!same) return { ...base, status: "different_sequence", next_action: "list_campaign_steps", first_difference: i };
  }
  const position = rows.data.length;
  const next = plan.steps[position];
  if (!next) return { ...base, status: "sequence_complete", next_action: "inspect_campaign_launch", matched_steps: position };
  return {
    ...base, status: "next_step", matched_steps: position,
    next_action: "review_before_append", retry_tool: "plan_campaign_sequence",
    next_step: {
      tool: "append_campaign_step",
      required_scope: "campaigns:write",
      arguments: { id, idempotency_key: `sequence-v1-${id.toLowerCase()}-${position}`, ...next },
    },
  };
}
