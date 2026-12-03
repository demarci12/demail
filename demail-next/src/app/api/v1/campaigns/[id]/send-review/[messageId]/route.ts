import { ApiError } from "@/lib/api/errors";
import { api, dbFail, ok, parseBody } from "@/lib/api/handler";
import { isUuid } from "@/lib/api/pagination";
import { campaignSendResolution } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = api("campaigns:write", async (ctx, params) => {
  const { id, messageId } = params;
  if (!isUuid(id) || !isUuid(messageId)) throw new ApiError(404, "not_found", "Campaign or send attempt not found.");
  const evidence = parseBody(campaignSendResolution, ctx.body);
  const { error } = await ctx.db.resolveCampaignSend(ctx.keyId, id, messageId, evidence);
  if (error?.code === "PT400") throw new ApiError(400, "invalid_request", "Valid provider evidence is required.");
  if (error?.code === "PT403") throw new ApiError(403, "forbidden", "A current workspace owner or administrator must resolve this send.");
  if (error?.code === "PT404") throw new ApiError(404, "not_found", "Campaign or send attempt not found.");
  if (error?.code === "PT409") throw new ApiError(409, "conflict", "Pause the campaign and verify that the attempt and evidence are eligible for resolution.");
  if (error) dbFail(error);
  return ok({ data: { message_id: messageId, outcome: evidence.outcome } });
});
