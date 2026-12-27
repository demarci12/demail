import { api, ok, parseBody } from "@/lib/api/handler";
import { campaignBrief, planCampaignSequence } from "@/lib/campaign-brief";

export const runtime = "nodejs";
export const POST = api("campaigns:read", async ({ body }) =>
  ok(planCampaignSequence(parseBody(campaignBrief, body))), { preview: true });
