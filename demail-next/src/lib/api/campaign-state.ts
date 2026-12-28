import { campaignDispatch, dispatchProblems } from "@/lib/send/dispatch";
import { readCampaignPersonalization, readCampaignStructure } from "./campaign-readiness";
import { ApiError } from "./errors";
import { dbFail, notFound, ok } from "./handler";
import { isUuid } from "./pagination";
import { CAMPAIGN_COLUMNS } from "./schemas";
import type { ScopedDb } from "./scope";
import { campaignWindowError } from "@/lib/campaign-settings";

// The database checks a partial window edit against the current bounds atomically.
export function campaignMetadataWriteFail(error: { code?: string }): never {
  if (error.code === "23514") throw new ApiError(400, "invalid_request", campaignWindowError);
  dbFail(error);
}

// Pause is allowed from active and resume from paused; the status check sits in the UPDATE so two callers cannot both win.
export async function transition(db: ScopedDb, id: string, from: "active" | "paused", to: "active" | "paused") {
  if (!isUuid(id)) throw new ApiError(404, "not_found", "Campaign not found.");
  if (to === "active") {
    const current = await db.select("campaigns", "status").eq("id", id).maybeSingle();
    if (current.error) dbFail(current.error);
    if (!current.data) return notFound("Campaign");
    if ((current.data as unknown as { status: string }).status !== "paused") {
      throw new ApiError(409, "conflict", "Only a paused campaign can be resumed.");
    }
    const [structure, copy] = await Promise.all([
      readCampaignStructure(db, id), readCampaignPersonalization(db, id),
    ]);
    if (!structure || !copy) throw new ApiError(409, "conflict", "Campaign inspection was incomplete.");
    if (structure.problems.length) throw new ApiError(409, "conflict", structure.problems[0]);
    if (copy.blanks.length) throw new ApiError(409, "conflict", "Fill in the blanks in every active email before sending.");
    const dispatch = await campaignDispatch();
    if (dispatch !== "open") throw new ApiError(409, "conflict", dispatchProblems[dispatch]);
  }
  const { data, error } = await db.update("campaigns", { status: to }).eq("id", id).eq("status", from).select(CAMPAIGN_COLUMNS).maybeSingle();
  if (error?.code === "PT409") throw new ApiError(409, "conflict", error.message);
  if (error) dbFail(error);
  if (data) return ok({ data });
  const { data: current, error: readError } = await db.select("campaigns", "status").eq("id", id).maybeSingle();
  if (readError) dbFail(readError);
  if (!current) return notFound("Campaign");
  throw new ApiError(409, "conflict", `The campaign is ${(current as unknown as { status: string }).status}; only a ${from} campaign can be ${to === "paused" ? "paused" : "resumed"}.`);
}
