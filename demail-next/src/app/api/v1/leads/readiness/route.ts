import { api, ok } from "@/lib/api/handler";
import { readLeadProviderReadiness } from "@/lib/api/lead-readiness";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = api("leads:read", async ({ db }) => ok(await readLeadProviderReadiness(db)));
