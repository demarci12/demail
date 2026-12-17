import "server-only";
import { randomBytes } from "node:crypto";
import { ANALYTICS_RANGES, loadWorkspaceAnalytics, type AnalyticsRange } from "@/lib/analytics";
import { displayName } from "@/lib/input";
import { createAdminClient } from "@/lib/supabase/admin";

export const REPORT_TOKEN_RE = /^[A-Za-z0-9_-]{32,64}$/;
export const REPORT_EXPIRY_DAYS = [0, 7, 30, 90] as const;
export const newReportToken = () => randomBytes(24).toString("base64url");
export const reportPath = (token: string) => `/r/${token}`;

export type ReportLink = { id: string; organization_id: string; campaign_id: string | null; title: string; expires_at: string | null };
export type ClientReport = {
  partial: boolean;
  sent: number;
  opened: number;
  trackingOn: boolean;
  replied: number;
  positive: number;
  meetings: number;
  daily: { date: string; sent: number; replies: number }[];
};

// A live link only: unknown, revoked and expired tokens all read as missing.
export async function loadReportLink(token: string): Promise<ReportLink | null> {
  if (!REPORT_TOKEN_RE.test(token)) return null;
  const { data } = await createAdminClient()
    .from("report_links")
    .select("id, organization_id, campaign_id, title, expires_at, revoked_at")
    .eq("token", token)
    .is("revoked_at", null)
    .maybeSingle();
  if (!data) return null;
  if (data.expires_at && new Date(data.expires_at).getTime() <= new Date().getTime()) return null;
  return { id: data.id, organization_id: data.organization_id, campaign_id: data.campaign_id, title: data.title, expires_at: data.expires_at };
}

export async function loadReportScope(link: ReportLink): Promise<{ workspace: string; campaign: string | null } | null> {
  const admin = createAdminClient();
  const [{ data: org }, { data: campaign }] = await Promise.all([
    admin.from("organizations").select("name").eq("id", link.organization_id).maybeSingle(),
    link.campaign_id
      ? admin.from("campaigns").select("name").eq("id", link.campaign_id).eq("organization_id", link.organization_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!org || (link.campaign_id && !campaign)) return null;
  return { workspace: displayName(org.name, "Workspace", 100), campaign: campaign ? displayName(campaign.name, "Campaign", 100) : null };
}

// Counts only: the shared figures never carry an address, name or message.
export async function loadClientReport(link: ReportLink, range: AnalyticsRange): Promise<ClientReport> {
  const admin = createAdminClient();
  const days = ANALYTICS_RANGES[range];
  const a = await loadWorkspaceAnalytics(admin, link.organization_id, days, link.campaign_id);
  const since = a.daily[0]?.date ? `${a.daily[0].date}T00:00:00.000Z` : new Date().toISOString();

  let positiveQ = admin.from("threads").select("id", { count: "exact", head: true })
    .eq("organization_id", link.organization_id).in("intent", ["interested", "meeting"]).gte("last_message_at", since);
  positiveQ = link.campaign_id ? positiveQ.eq("campaign_id", link.campaign_id) : positiveQ.not("campaign_id", "is", null);
  let meetingsQ = admin.from("meetings").select("id", { count: "exact", head: true })
    .eq("organization_id", link.organization_id).neq("status", "canceled").gte("created_at", since);
  meetingsQ = link.campaign_id ? meetingsQ.eq("campaign_id", link.campaign_id) : meetingsQ.not("campaign_id", "is", null);
  const [positive, meetings] = await Promise.all([positiveQ, meetingsQ]);

  return {
    partial: a.partial,
    sent: a.sent,
    opened: a.opened,
    trackingOn: a.trackingOn,
    replied: a.replied,
    positive: positive.count ?? 0,
    meetings: meetings.count ?? 0,
    daily: a.daily.map((p) => ({ date: p.date, sent: p.sent, replies: p.replies })),
  };
}

export type ReportLinkRow = { id: string; campaign_id: string | null; token: string; title: string; expires_at: string | null; state: "live" | "expired" | "revoked" };
type OrgClient = Parameters<typeof loadWorkspaceAnalytics>[0];
// This campaign's links plus the workspace-wide ones, newest first; a failed read lists none.
export async function listCampaignReportLinks(supabase: OrgClient, orgId: string, campaignId: string): Promise<ReportLinkRow[]> {
  const { data } = await supabase.from("report_links").select("id, campaign_id, token, title, expires_at, revoked_at")
    .eq("organization_id", orgId).or(`campaign_id.eq.${campaignId},campaign_id.is.null`).order("created_at", { ascending: false }).limit(50);
  const now = new Date().getTime();
  return (data ?? []).map((l) => ({
    id: l.id, campaign_id: l.campaign_id, token: l.token, title: l.title, expires_at: l.expires_at,
    state: l.revoked_at ? "revoked" : l.expires_at && new Date(l.expires_at).getTime() <= now ? "expired" : "live",
  }));
}
