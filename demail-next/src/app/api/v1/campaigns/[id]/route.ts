import { getCampaign, updateCampaignSettings } from "@/lib/api/campaigns";
import { api, ok } from "@/lib/api/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db }, params) => ok(await getCampaign(db, params.id ?? "")));

export const PATCH = api("campaigns:write", async ({ db, body }, params) =>
  ok(await updateCampaignSettings(db, params.id ?? "", body)));
