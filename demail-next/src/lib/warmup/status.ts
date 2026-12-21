import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { localDayStart } from "@/lib/send/schedule";
import { inWorkday, type Band } from "./plan";

export type WarmupReason = "no_imap" | "off" | "off_alone" | "inactive" | "health" | "alone" | "outside_hours" | "running";
type Box = {
  id: string;
  provider: string;
  status: string;
  warmup_enabled: boolean;
  timezone: string;
  warmup_start: string;
  warmup_end: string;
};

// Google, Microsoft, and SMTP with an IMAP server: without IMAP an arrival cannot be checked.
export function canWarm(provider: string, hasImap: boolean): boolean {
  return provider === "google" || provider === "microsoft" || (provider === "smtp" && hasImap);
}

// Why a mailbox is or is not sending warmup right now, most important reason first. `warmable` holds the workspace's mailboxes that can warm.
export function warmupReason(m: Box, warmable: Box[], bandOf: (id: string) => Band, now: Date): WarmupReason | null {
  if (!warmable.some((w) => w.id === m.id)) return m.provider === "smtp" ? "no_imap" : null;
  const others = warmable.filter((w) => w.id !== m.id && w.status === "active");
  if (!m.warmup_enabled) return others.length === 0 ? "off_alone" : "off";
  if (m.status !== "active") return "inactive";
  if (bandOf(m.id) === "paused") return "health";
  if (!others.some((w) => w.warmup_enabled && bandOf(w.id) !== "paused")) return "alone";
  return inWorkday(now, m) ? "running" : "outside_hours";
}

// The active mailboxes of a workspace that could warm each other, and those of them still off. Fewer than two means there is nobody to write to.
export function warmupSetup<M extends { status: string; warmup_enabled: boolean }>(warmable: M[]): { ready: M[]; off: M[] } {
  const ready = warmable.filter((m) => m.status === "active");
  return { ready, off: ready.length < 2 ? [] : ready.filter((m) => !m.warmup_enabled) };
}

export type WarmupStats = { sentToday: number; checked: number; inbox: number };

export async function readWarmupStats(supabase: SupabaseClient<Database>, orgId: string, mailboxes: { id: string; timezone: string }[], now: Date) {
  const stats = new Map<string, WarmupStats>();
  if (mailboxes.length === 0) return stats;
  const { data, error } = await supabase.rpc("warmup_mailbox_stats", { p_org: orgId, p_now: now.toISOString() });
  if (!error) {
    for (const r of data ?? []) stats.set(r.mailbox_id, { sentToday: r.sent_today, checked: r.checked_7d, inbox: r.inbox_7d });
    return stats;
  }
  if (error.code !== "PGRST202") throw new Error("Could not read warmup numbers");
  // Until the function exists only today's count is shown.
  const { data: recent } = await supabase
    .from("warmup_messages")
    .select("sender_mailbox_id, sent_at")
    .eq("organization_id", orgId)
    .gte("sent_at", new Date(now.getTime() - 36 * 3_600_000).toISOString())
    .limit(2000);
  for (const m of mailboxes) {
    const dayStart = localDayStart(now, m.timezone).getTime();
    const sentToday = (recent ?? []).filter((x) => x.sender_mailbox_id === m.id && new Date(x.sent_at).getTime() >= dayStart).length;
    stats.set(m.id, { sentToday, checked: 0, inbox: 0 });
  }
  return stats;
}
