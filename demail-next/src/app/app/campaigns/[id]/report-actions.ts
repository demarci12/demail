"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { REPORT_EXPIRY_DAYS, newReportToken } from "@/lib/client-reports";
import { getT } from "@/lib/i18n/server";
import { cleanText } from "@/lib/input";
import { getOrgContext } from "@/lib/org";

const uuid = z.string().uuid();
function back(id: string, key: "error" | "msg", message: string): never {
  return redirect(`/app/campaigns/${id}?${key}=${encodeURIComponent(message)}#campaign-reports`);
}

export async function createReportLink(campaignId: string, formData: FormData) {
  const t = await getT();
  if (!uuid.safeParse(campaignId).success) back(campaignId, "error", t("rp.err.create"));
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) back(campaignId, "error", t("rp.err.access"));
  const { data: campaign } = await supabase.from("campaigns").select("id, name").eq("id", campaignId).eq("organization_id", org.id).maybeSingle();
  if (!campaign) back(campaignId, "error", t("rp.err.create"));
  const everything = formData.get("scope") === "workspace";
  const title = cleanText(formData.get("title"), 120) || (everything ? t("rp.defaultWorkspaceTitle") : t("rp.defaultTitle", { name: cleanText(campaign.name, 100) }));
  const days = Number(formData.get("expires"));
  const expiry = (REPORT_EXPIRY_DAYS as readonly number[]).includes(days) && days > 0 ? new Date(new Date().getTime() + days * 86_400_000).toISOString() : null;
  const { data: link, error } = await supabase.from("report_links").insert({
    organization_id: org.id,
    campaign_id: everything ? null : campaignId,
    token: newReportToken(),
    title,
    created_by: user.id,
    expires_at: expiry,
  }).select("id").single();
  if (error || !link) back(campaignId, "error", t("rp.err.create"));
  await recordAudit({ orgId: org.id, actor: user.id, action: "report_link.created", targetType: "report_link", targetId: link.id, metadata: { campaign_id: everything ? null : campaignId, expires_at: expiry } });
  revalidatePath(`/app/campaigns/${campaignId}`);
  back(campaignId, "msg", t("rp.created"));
}

export async function revokeReportLink(campaignId: string, linkId: string) {
  const t = await getT();
  if (!uuid.safeParse(linkId).success) back(campaignId, "error", t("rp.err.revoke"));
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) back(campaignId, "error", t("rp.err.access"));
  const { data, error } = await supabase.from("report_links").update({ revoked_at: new Date().toISOString() })
    .eq("id", linkId).eq("organization_id", org.id).is("revoked_at", null).select("id").maybeSingle();
  if (error || !data) back(campaignId, "error", t("rp.err.revoke"));
  await recordAudit({ orgId: org.id, actor: user.id, action: "report_link.revoked", targetType: "report_link", targetId: linkId });
  revalidatePath(`/app/campaigns/${campaignId}`);
  back(campaignId, "msg", t("rp.revoked"));
}
