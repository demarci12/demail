import { listSuppression, suppressRecipient } from "@/lib/api/suppression";
import { api, ok, parseQuery } from "@/lib/api/handler";
import { parseLimit } from "@/lib/api/pagination";
import { listQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("suppression:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  return ok(await listSuppression(db, parseLimit(q.limit ?? null), q.cursor));
});

export const POST = api("suppression:write", async ({ db, body }) => ok(await suppressRecipient(db, body), 201));
