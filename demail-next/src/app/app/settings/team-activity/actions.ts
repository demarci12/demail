"use server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrgContext } from "@/lib/org";

export async function setLeaderboardAll(enabled: boolean) {
  const { org, canManage } = await getOrgContext();
  if (!canManage) return;
  const admin = createAdminClient();
  await admin
    .from("workspace_reports_settings")
    .upsert({ organization_id: org.id, leaderboard_all: enabled }, { onConflict: "organization_id" });
  revalidatePath("/app/settings/team-activity");
}
