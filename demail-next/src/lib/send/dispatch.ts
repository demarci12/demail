import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Global control from 006900. Call only after campaign authorization. The
// scheduler's locking check remains authoritative if a hold starts later.
export async function campaignDispatch(): Promise<"open" | "held" | "unavailable"> {
  try {
    const { data, error } = await createAdminClient().from("campaign_dispatch_control")
      .select("held").eq("singleton", true).single();
    if (!error && typeof data?.held === "boolean") return data.held ? "held" : "open";
  } catch {
    // Never return privileged configuration or client errors to the caller.
  }
  return "unavailable";
}

export const dispatchProblems = {
  held: "Demail has paused campaign sending across all workspaces. Check again after the operator lifts the hold.",
  unavailable: "Could not verify campaign sending availability. Retry before launch.",
};
