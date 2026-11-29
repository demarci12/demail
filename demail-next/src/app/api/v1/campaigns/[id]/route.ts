import { ApiError } from "@/lib/api/errors";
import { api, dbFail, notFound, ok, parseBody } from "@/lib/api/handler";
import { campaignMetadataWriteFail } from "@/lib/api/campaign-state";
import { isUuid } from "@/lib/api/pagination";
import { CAMPAIGN_COLUMNS, CAMPAIGN_METADATA_COLUMNS, campaignUpdate } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db }, params) => {
  if (!isUuid(params.id ?? "")) throw new ApiError(404, "not_found", "Campaign not found.");
  const { data, error } = await db.select("campaigns", CAMPAIGN_COLUMNS).eq("id", params.id).maybeSingle();
  if (error) dbFail(error);
  return data ? ok({ data }) : notFound("Campaign");
});

export const PATCH = api("campaigns:write", async ({ db, body }, params) => {
  if (!isUuid(params.id ?? "")) return notFound("Campaign");
  const metadata = parseBody(campaignUpdate, body);
  const { data, error } = await db.update("campaigns", metadata).eq("id", params.id).select(CAMPAIGN_METADATA_COLUMNS).maybeSingle();
  if (error) campaignMetadataWriteFail(error);
  return data ? ok({ data }) : notFound("Campaign");
});
