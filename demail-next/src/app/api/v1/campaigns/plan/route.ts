import { api, ok, parseBody } from "@/lib/api/handler";
import { inspectSequencePlan } from "@/lib/api/campaign-plan";
import { campaignBrief } from "@/lib/campaign-brief";

export const runtime = "nodejs";
export const POST = api("campaigns:read", async ({ db, body }) =>
  ok(await inspectSequencePlan(db, parseBody(campaignBrief, body))), { preview: true });
