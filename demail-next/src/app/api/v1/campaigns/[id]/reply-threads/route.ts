import { listCampaignReplyThreads } from "@/lib/api/campaigns";
import { api, ok, parseQuery } from "@/lib/api/handler";
import { parseLimit } from "@/lib/api/pagination";
import { replyQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db, url }, params) => {
  const { limit, cursor, ...filters } = parseQuery(replyQuery, url);
  return ok(await listCampaignReplyThreads(db, params.id ?? "", parseLimit(limit ?? null), cursor, filters));
});
