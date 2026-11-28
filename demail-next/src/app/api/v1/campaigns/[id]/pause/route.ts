import { transition } from "@/lib/api/campaign-state";
import { api } from "@/lib/api/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = api("campaigns:write", (ctx, params) => transition(ctx.db, params.id ?? "", "active", "paused"));
