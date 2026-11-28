import { ApiError } from "@/lib/api/errors";
import { api, dbFail, notFound, ok } from "@/lib/api/handler";
import { isUuid } from "@/lib/api/pagination";
import { CAMPAIGN_COLUMNS } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db }, params) => {
  if (!isUuid(params.id ?? "")) throw new ApiError(404, "not_found", "Campaign not found.");
  const { data, error } = await db.select("campaigns", CAMPAIGN_COLUMNS).eq("id", params.id).maybeSingle();
  if (error) dbFail(error);
  return data ? ok({ data }) : notFound("Campaign");
});
