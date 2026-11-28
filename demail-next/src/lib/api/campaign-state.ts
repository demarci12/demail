import { ApiError } from "./errors";
import { dbFail, notFound, ok } from "./handler";
import { isUuid } from "./pagination";
import { CAMPAIGN_COLUMNS } from "./schemas";
import type { ScopedDb } from "./scope";

// Pause is allowed from active and resume from paused; the status check sits in the UPDATE so two callers cannot both win.
export async function transition(db: ScopedDb, id: string, from: "active" | "paused", to: "active" | "paused") {
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Campaign not found.");
  const { data, error } = await db.update("campaigns", { status: to }).eq("id", id).eq("status", from).select(CAMPAIGN_COLUMNS).maybeSingle();
  if (error) dbFail(error);
  if (data) return ok({ data });
  const { data: current } = await db.select("campaigns", "status").eq("id", id).maybeSingle();
  if (!current) return notFound("Campaign");
  throw new ApiError(409, "conflict", `The campaign is ${(current as unknown as { status: string }).status}; only a ${from} campaign can be ${to === "paused" ? "paused" : "resumed"}.`);
}
