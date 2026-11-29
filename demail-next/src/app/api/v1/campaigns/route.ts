import { api, dbFail, ok, parseBody, parseQuery } from "@/lib/api/handler";
import { campaignMetadataWriteFail } from "@/lib/api/campaign-state";
import { afterCursorFilter, decodeCursor, pageOf, parseLimit } from "@/lib/api/pagination";
import { CAMPAIGN_COLUMNS, CAMPAIGN_METADATA_COLUMNS, campaignCreate, listQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("campaigns:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  const limit = parseLimit(q.limit ?? null);
  let query = db.select("campaigns", CAMPAIGN_COLUMNS).order("created_at").order("id").limit(limit + 1);
  if (q.cursor) query = query.or(afterCursorFilter(decodeCursor(q.cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  return ok(pageOf((data ?? []) as unknown as { created_at: string; id: string }[], limit));
});

export const POST = api("campaigns:write", async ({ db, body }) => {
  const metadata = parseBody(campaignCreate, body);
  const { data, error } = await db.insert("campaigns", metadata).select(CAMPAIGN_METADATA_COLUMNS).single();
  if (error) campaignMetadataWriteFail(error);
  return ok({ data }, 201);
});
