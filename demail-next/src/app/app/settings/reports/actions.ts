"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrgContext } from "@/lib/org";
import { signReportToken } from "@/lib/reports/token";
import { publicEnv } from "@/lib/env";

const uuid = z.string().uuid();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type CreateReportState = { error?: string; url?: string } | null;

export async function createReportLink(_prev: CreateReportState, formData: FormData): Promise<CreateReportState> {
  const { org, canManage, user } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can create report links." };

  const label = String(formData.get("label") ?? "").trim().slice(0, 80) || null;
  const campaignId = String(formData.get("campaign_id") ?? "").trim() || null;
  if (campaignId && !uuid.safeParse(campaignId).success) return { error: "Invalid campaign." };

  const schedule = String(formData.get("schedule") ?? "").trim() || null;
  if (schedule && !["weekly", "monthly"].includes(schedule)) return { error: "Invalid schedule." };

  const scheduleTo = String(formData.get("schedule_to") ?? "").trim() || null;
  if (schedule && scheduleTo && !EMAIL_RE.test(scheduleTo)) return { error: "Enter a valid email for the scheduled recipient." };
  if (schedule && !scheduleTo) return { error: "Enter an email address to receive scheduled reports." };

  const admin = createAdminClient();
  const scope = campaignId ? { campaign_id: campaignId } : {};

  const { data, error } = await admin
    .from("report_links")
    .insert({ organization_id: org.id, created_by: user.id, token: "pending", label, scope, schedule, schedule_to: scheduleTo })
    .select("id")
    .single();

  if (error || !data) return { error: "Could not create the report link." };

  const token = signReportToken(data.id);
  await admin.from("report_links").update({ token }).eq("id", data.id);

  const url = `${publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/reports/${token}`;
  revalidatePath("/app/settings/reports");
  return { url };
}

export async function deleteReportLink(id: string) {
  const { canManage, org } = await getOrgContext();
  if (!canManage || !uuid.safeParse(id).success) return;
  const admin = createAdminClient();
  await admin.from("report_links").delete().eq("id", id).eq("organization_id", org.id);
  revalidatePath("/app/settings/reports");
}
