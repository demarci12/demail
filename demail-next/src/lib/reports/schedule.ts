import "server-only";
import { Resend } from "resend";
import { publicEnv, serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { getReportData } from "@/lib/reports/data";
import { signReportToken } from "@/lib/reports/token";

export type ReportsTickResult = { checked: number; sent: number; skipped: number };

function weekStart(d: Date): string {
  const copy = new Date(d);
  copy.setUTCDate(copy.getUTCDate() - copy.getUTCDay());
  return copy.toISOString().slice(0, 10);
}

function monthStart(d: Date): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString().slice(0, 10);
}

function periodStart(schedule: string, now: Date): string {
  return schedule === "monthly" ? monthStart(now) : weekStart(now);
}

function isDue(schedule: string, lastSentAt: string | null, now: Date): boolean {
  const start = periodStart(schedule, now);
  if (!lastSentAt) return true;
  return lastSentAt.slice(0, 10) < start;
}

function formatPct(num: number, denom: number): string {
  if (denom === 0) return "0%";
  return `${Math.round((num / denom) * 100)}%`;
}

function buildText(data: Awaited<ReturnType<typeof getReportData>>, url: string): string {
  const lines: string[] = [
    `${data.label ?? data.workspaceName} report: ${data.from} to ${data.to}`,
    "",
    `Sent: ${data.total.sent} | Opens: ${formatPct(data.total.opened, data.total.sent)} | Clicks: ${formatPct(data.total.clicked, data.total.sent)} | Replies: ${formatPct(data.total.replied, data.total.sent)}`,
    "",
    "Campaigns:",
  ];
  for (const c of data.campaigns) {
    lines.push(`  ${c.name}: ${c.sent} sent, ${formatPct(c.opened, c.sent)} opened, ${formatPct(c.replied, c.sent)} replied`);
  }
  lines.push("", `View full report: ${url}`);
  return lines.join("\n");
}

// One cron tick: send scheduled report emails that are due.
export async function runReportsTick(): Promise<ReportsTickResult> {
  const admin = createAdminClient();
  const result: ReportsTickResult = { checked: 0, sent: 0, skipped: 0 };

  const { data: links } = await admin
    .from("report_links")
    .select("*")
    .in("schedule", ["weekly", "monthly"])
    .not("schedule_to", "is", null);

  if (!links?.length) return result;

  const now = new Date();
  const resend = new Resend(serverEnv().RESEND_API_KEY);
  const base = publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

  for (const link of links) {
    result.checked++;
    if (!isDue(link.schedule!, link.last_sent_at, now)) { result.skipped++; continue; }
    if (!link.schedule_to) { result.skipped++; continue; }

    try {
      const from_date = periodStart(link.schedule!, now);
      const to_date = now.toISOString().slice(0, 10);
      const data = await getReportData(admin, link.organization_id, (link.scope as Record<string, unknown>) ?? {}, from_date, to_date, link.label);
      const token = signReportToken(link.id);
      const url = `${base}/reports/${token}`;
      const subject = `${data.label ?? data.workspaceName} report: ${from_date} to ${to_date}`;

      await resend.emails.send({
        from: `Demail <noreply@${new URL(base).hostname}>`,
        to: [link.schedule_to],
        subject,
        text: buildText(data, url),
      });

      await admin.from("report_links").update({ last_sent_at: now.toISOString() }).eq("id", link.id);
      result.sent++;
    } catch {
      result.skipped++;
    }
  }

  return result;
}
