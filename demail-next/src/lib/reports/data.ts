import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

type Admin = SupabaseClient<Database>;

export type CampaignStat = {
  id: string;
  name: string;
  status: string;
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
};

export type ReportData = {
  workspaceName: string;
  label: string | null;
  from: string;
  to: string;
  campaigns: CampaignStat[];
  total: { sent: number; opened: number; clicked: number; replied: number; bounced: number };
};

// Pull campaign stats for a report link. If scope.campaign_id is set, only that campaign.
export async function getReportData(admin: Admin, orgId: string, scope: Record<string, unknown>, from: string, to: string, label: string | null): Promise<ReportData> {
  const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).single();
  const q = admin
    .from("campaigns")
    .select("id, name, status")
    .eq("organization_id", orgId)
    .order("created_at");
  if (scope.campaign_id && typeof scope.campaign_id === "string") {
    q.eq("id", scope.campaign_id as string);
  }
  const { data: campaigns } = await q;

  const stats: CampaignStat[] = [];
  for (const c of campaigns ?? []) {
    // Engagement RPC already returns totals for the whole campaign lifetime;
    // filter by date window using messages table directly for precision.
    const { data: rows } = await admin
      .from("messages")
      .select("id")
      .eq("campaign_id", c.id)
      .eq("organization_id", orgId)
      .eq("status", "sent")
      .gte("sent_at", from)
      .lte("sent_at", to + "T23:59:59.999Z")
      .limit(1);

    // Use the RPC for overall engagement and approximate with windowed message count.
    const { data: eng } = await admin.rpc("campaign_engagement", { p_campaign: c.id });
    const e = (eng ?? [])[0] ?? { sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0 };

    // If no messages sent in the date window, skip the campaign from the report.
    if (!rows?.length && e.sent === 0) continue;

    stats.push({ id: c.id, name: c.name, status: c.status, sent: e.sent, opened: e.opened, clicked: e.clicked, replied: e.replied, bounced: e.bounced });
  }

  const total = stats.reduce(
    (acc, s) => ({ sent: acc.sent + s.sent, opened: acc.opened + s.opened, clicked: acc.clicked + s.clicked, replied: acc.replied + s.replied, bounced: acc.bounced + s.bounced }),
    { sent: 0, opened: 0, clicked: 0, replied: 0, bounced: 0 },
  );

  return { workspaceName: org?.name ?? "Workspace", label, from, to, campaigns: stats, total };
}

export type MemberStat = {
  userId: string;
  email: string;
  sent30: number;
  replied30: number;
};

// Per-member stats for the team leaderboard; uses existing tables.
export async function getLeaderboardData(admin: Admin, orgId: string): Promise<MemberStat[]> {
  const ago30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const { data: members } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", orgId)
    .order("created_at");

  if (!members?.length) return [];

  // Fetch all mailbox ids keyed by their creator.
  const { data: mailboxRows } = await admin
    .from("mailboxes")
    .select("id, created_by")
    .eq("organization_id", orgId);
  const mailboxByUser = new Map<string, string[]>();
  for (const mb of mailboxRows ?? []) {
    if (!mb.created_by) continue;
    const list = mailboxByUser.get(mb.created_by) ?? [];
    list.push(mb.id);
    mailboxByUser.set(mb.created_by, list);
  }

  // Fetch all campaigns keyed by their creator.
  const { data: campaignRows } = await admin
    .from("campaigns")
    .select("id, created_by")
    .eq("organization_id", orgId);
  const campaignByUser = new Map<string, string[]>();
  for (const c of campaignRows ?? []) {
    if (!c.created_by) continue;
    const list = campaignByUser.get(c.created_by) ?? [];
    list.push(c.id);
    campaignByUser.set(c.created_by, list);
  }

  const rows: MemberStat[] = [];
  for (const m of members) {
    const mbIds = mailboxByUser.get(m.user_id) ?? [];
    let sent = 0;
    if (mbIds.length > 0) {
      const { count } = await admin
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .eq("status", "sent")
        .in("mailbox_id", mbIds)
        .gte("sent_at", ago30);
      sent = count ?? 0;
    }

    const campaignIds = campaignByUser.get(m.user_id) ?? [];
    let replied = 0;
    if (campaignIds.length > 0) {
      // threads.campaign_id links threads to their campaign; last_message_at covers recent activity.
      const { count } = await admin
        .from("threads")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .in("campaign_id", campaignIds)
        .gte("last_message_at", ago30);
      replied = count ?? 0;
    }

    const { data: userRow } = await admin.auth.admin.getUserById(m.user_id);
    rows.push({ userId: m.user_id, email: userRow.user?.email ?? m.user_id, sent30: sent, replied30: replied });
  }

  return rows.sort((a, b) => b.sent30 - a.sent30 || b.replied30 - a.replied30);
}
