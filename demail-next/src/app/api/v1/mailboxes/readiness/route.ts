import { api, ok } from "@/lib/api/handler";
import { readMailboxReadiness } from "@/lib/api/mailbox-readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("mailboxes:read", async ({ db, orgId }) => ok(await readMailboxReadiness(db, orgId)));
