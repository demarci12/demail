import { createLabel, listLabels } from "@/lib/api/labels";
import { api, ok, parseQuery } from "@/lib/api/handler";
import { parseLimit } from "@/lib/api/pagination";
import { listQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("labels:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  return ok(await listLabels(db, parseLimit(q.limit ?? null), q.cursor));
});

export const POST = api("labels:write", async ({ db, body }) => ok(await createLabel(db, body), 201));
