import { resolveCampaignSend } from "@/lib/api/campaigns";
import { api, ok } from "@/lib/api/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = api("campaigns:write", async (ctx, { id, messageId }) =>
  ok(await resolveCampaignSend(ctx.db, ctx.keyId, id, messageId, ctx.body)));
