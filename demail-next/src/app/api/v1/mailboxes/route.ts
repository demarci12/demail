import { api, ok, parseQuery } from "@/lib/api/handler";
import { listMailboxes } from "@/lib/api/mailboxes";
import { parseLimit } from "@/lib/api/pagination";
import { listQuery } from "@/lib/api/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("mailboxes:read", async ({ db, url }) => {
  const q = parseQuery(listQuery, url);
  return ok(await listMailboxes(db, parseLimit(q.limit ?? null), q.cursor));
});
