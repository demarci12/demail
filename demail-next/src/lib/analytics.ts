import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

type Client = SupabaseClient<Database>;
export const ANALYTICS_RANGES = { "7d": 7, "30d": 30, "90d": 90 } as const;
export type AnalyticsRange = keyof typeof ANALYTICS_RANGES;
const PAGE = 1000;
// Per-source row cap; a workspace past it gets totals marked partial instead of a slow page.
const ROW_CAP = 25_000;

export type DailyPoint = { date: string; sent: number; opens: number; clicks: number; replies: number; bounces: number };
export type CampaignRow = { id: string; name: string; status: string; sent: number; opened: number; replied: number; bounced: number };
export type RecentReply = { threadId: string; from: string; subject: string | null; at: string };
export type WorkspaceAnalytics = {
  days: number;
  partial: boolean;
  sent: number;
  opened: number;
  clicked: number;
  autoOpens: number;
  autoClicks: number;
  replied: number;
  bounced: number;
  complaints: number;
  trackingOn: boolean;
  daily: DailyPoint[];
  campaigns: CampaignRow[];
  health: { healthy: number; watch: number; throttled: number; paused: number };
  recent: RecentReply[];
};

// Reads every page of a ranged query up to the cap; reports whether the cap cut it short.
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<{ rows: T[]; partial: boolean }> {
  const rows: T[] = [];
  for (let from = 0; from < ROW_CAP; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error("Could not load analytics.");
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return { rows, partial: false };
  }
  return { rows, partial: true };
}

const day = (iso: string) => iso.slice(0, 10);

// Workspace engagement over the last N UTC days, scoped by RLS and an explicit organization filter.
export async function loadWorkspaceAnalytics(supabase: Client, orgId: string, days: number, campaignId?: string | null): Promise<WorkspaceAnalytics> {
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (days - 1)));
  const since = start.toISOString();

  const [messages, events, replies, bounces, campaignList, health] = await Promise.all([
    readAll((a, b) => {
      let q = supabase.from("messages").select("id, campaign_id, sent_at").eq("organization_id", orgId).eq("status", "sent").gte("sent_at", since);
      if (campaignId) q = q.eq("campaign_id", campaignId);
      return q.order("sent_at").range(a, b);
    }),
    readAll((a, b) => {
      let q = supabase.from("tracking_events").select("message_id, campaign_id, type, counted, created_at").eq("organization_id", orgId).gte("created_at", since);
      if (campaignId) q = q.eq("campaign_id", campaignId);
      return q.order("created_at").range(a, b);
    }),
    readAll((a, b) =>
      supabase.from("thread_messages").select("thread_id, from_email, from_name, subject, sent_at").eq("organization_id", orgId)
        .eq("direction", "in").eq("kind", "reply").gte("sent_at", since).order("sent_at", { ascending: false }).range(a, b)),
    readAll((a, b) => {
      let q = supabase.from("delivery_events").select("campaign_id, type, occurred_at").eq("organization_id", orgId).gte("occurred_at", since);
      if (campaignId) q = q.eq("campaign_id", campaignId);
      return q.order("occurred_at").range(a, b);
    }),
    supabase.from("campaigns").select("id, name, status, track_opens, track_clicks").eq("organization_id", orgId),
    supabase.from("mailbox_health").select("band").eq("organization_id", orgId),
  ]);
  if (campaignList.error || health.error) throw new Error("Could not load analytics.");

  // Replies carry their campaign on the thread.
  const threadIds = [...new Set(replies.rows.map((r) => r.thread_id))];
  const threadCampaign = new Map<string, string | null>();
  for (let i = 0; i < threadIds.length; i += 300) {
    const { data, error } = await supabase.from("threads").select("id, campaign_id").eq("organization_id", orgId).in("id", threadIds.slice(i, i + 300));
    if (error) throw new Error("Could not load analytics.");
    for (const t of data ?? []) threadCampaign.set(t.id, t.campaign_id);
  }
  const replyRows = replies.rows
    .map((r) => ({ ...r, campaign_id: threadCampaign.get(r.thread_id) ?? null }))
    .filter((r) => r.campaign_id && (!campaignId || r.campaign_id === campaignId));

  const daily = new Map<string, DailyPoint>();
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    daily.set(d, { date: d, sent: 0, opens: 0, clicks: 0, replies: 0, bounces: 0 });
  }
  const per = new Map<string, { sent: number; opened: Set<string>; replied: Set<string>; bounced: number }>();
  const camp = (id: string) => {
    let c = per.get(id);
    if (!c) per.set(id, (c = { sent: 0, opened: new Set(), replied: new Set(), bounced: 0 }));
    return c;
  };

  for (const m of messages.rows) {
    if (!m.sent_at) continue;
    const p = daily.get(day(m.sent_at));
    if (p) p.sent++;
    camp(m.campaign_id).sent++;
  }
  // Opens and clicks count once per message; machine events are reported separately and never counted.
  const openedMsgs = new Set<string>();
  const clickedMsgs = new Set<string>();
  let autoOpens = 0;
  let autoClicks = 0;
  for (const e of events.rows) {
    if (!e.counted) {
      if (e.type === "open") autoOpens++;
      else autoClicks++;
      continue;
    }
    const seen = e.type === "open" ? openedMsgs : clickedMsgs;
    if (seen.has(e.message_id)) continue;
    seen.add(e.message_id);
    const p = daily.get(day(e.created_at));
    if (p) p[e.type === "open" ? "opens" : "clicks"]++;
    if (e.type === "open" && e.campaign_id) camp(e.campaign_id).opened.add(e.message_id);
  }
  // A thread counts as one reply however many messages it holds.
  const repliedThreads = new Set<string>();
  for (const r of replyRows) {
    if (repliedThreads.has(r.thread_id)) continue;
    repliedThreads.add(r.thread_id);
    const p = daily.get(day(r.sent_at));
    if (p) p.replies++;
    camp(r.campaign_id!).replied.add(r.thread_id);
  }
  let bounced = 0;
  let complaints = 0;
  for (const b of bounces.rows) {
    if (b.type === "complaint") {
      complaints++;
      continue;
    }
    bounced++;
    const p = daily.get(day(b.occurred_at));
    if (p) p.bounces++;
    if (b.campaign_id) camp(b.campaign_id).bounced++;
  }

  const names = new Map((campaignList.data ?? []).map((c) => [c.id, c]));
  const campaigns: CampaignRow[] = [...per.entries()]
    .filter(([id, c]) => names.has(id) && c.sent > 0)
    .map(([id, c]) => ({ id, name: names.get(id)!.name, status: names.get(id)!.status, sent: c.sent, opened: c.opened.size, replied: c.replied.size, bounced: c.bounced }))
    .sort((a, b) => b.replied / b.sent - a.replied / a.sent || b.sent - a.sent)
    .slice(0, 8);

  const bands = { healthy: 0, watch: 0, throttled: 0, paused: 0 };
  for (const h of health.data ?? []) bands[h.band]++;

  const scoped = campaignId ? (campaignList.data ?? []).filter((c) => c.id === campaignId) : campaignList.data ?? [];
  const recentSeen = new Set<string>();
  const recent: RecentReply[] = [];
  for (const r of replyRows) {
    if (recentSeen.has(r.thread_id)) continue;
    recentSeen.add(r.thread_id);
    recent.push({ threadId: r.thread_id, from: r.from_name?.trim() || r.from_email || "?", subject: r.subject, at: r.sent_at });
    if (recent.length === 8) break;
  }

  return {
    days,
    partial: messages.partial || events.partial || replies.partial || bounces.partial,
    sent: messages.rows.length,
    opened: openedMsgs.size,
    clicked: clickedMsgs.size,
    autoOpens,
    autoClicks,
    replied: repliedThreads.size,
    bounced,
    complaints,
    trackingOn: scoped.some((c) => c.track_opens),
    daily: [...daily.values()],
    campaigns,
    health: bands,
    recent,
  };
}
