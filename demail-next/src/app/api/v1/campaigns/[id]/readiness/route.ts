import { inspectCampaignLaunch } from "@/lib/api/campaigns";
import { api, ok } from "@/lib/api/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db, orgId }, params) =>
  ok(await inspectCampaignLaunch(db, params.id ?? "", orgId)));
