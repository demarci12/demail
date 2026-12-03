import { api, ok, parseQuery } from "@/lib/api/handler";
import { parseLimit } from "@/lib/api/pagination";
import { listQuery } from "@/lib/api/schemas";

import { createCampaignDraft, listCampaigns } from "@/lib/api/campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  return ok(await listCampaigns(db, parseLimit(q.limit ?? null), q.cursor));
});

export const POST = api("campaigns:write", async ({ db, body }) => ok(await createCampaignDraft(db, body), 201));
