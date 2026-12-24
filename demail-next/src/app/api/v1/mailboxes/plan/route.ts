import { api, ok, parseBody } from "@/lib/api/handler";
import { planInput, planMailboxes } from "@/lib/mail/plan";

export const runtime = "nodejs";
export const POST = api("mailboxes:read", async ({ orgId, body, db }) =>
  ok(await planMailboxes(orgId, parseBody(planInput, body), pattern => db.select("mailboxes", "id").ilike("email", pattern).limit(1))));
