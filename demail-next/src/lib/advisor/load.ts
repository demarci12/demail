import "server-only";
import { cache } from "react";
import { getOrgContext } from "@/lib/org";
import { applyDismissals, detect } from "./rules";

// Reads the workspace once per request; the card and every row flag share it. Null means a read failed, never that all is well.
export const getAdvisor = cache(async () => {
  const { supabase, org } = await getOrgContext();
  const now = new Date();
  const [mailboxes, mailboxStats, campaigns, domains, listings, dismissals] = await Promise.all([
    supabase.from("mailboxes").select("id, email, provider, status, daily_limit, ramp_enabled, ramp_start, ramp_step, created_at").eq("organization_id", org.id),
    supabase.rpc("advisor_mailbox_stats", { p_org: org.id }),
    supabase.rpc("advisor_campaign_stats", { p_org: org.id }),
    supabase.from("sending_domains").select("domain, spf_status, dkim_status, dmarc_status, spf_record, last_checked_at").eq("organization_id", org.id),
    supabase.from("dnsbl_results").select("domain, list, checked_at").eq("organization_id", org.id).eq("kind", "sending").eq("status", "listed"),
    supabase.from("advisor_dismissals").select("id, rule, subject, severity, hidden_until").eq("organization_id", org.id),
  ]);
  if (!mailboxes.data || !mailboxStats.data || !campaigns.data || !domains.data || !listings.data || !dismissals.data) {
    console.error("advisor read failed", [mailboxes, mailboxStats, campaigns, domains, listings, dismissals].map((r) => r.error?.code).filter(Boolean));
    return null;
  }
  const findings = detect({ mailboxes: mailboxes.data, mailboxStats: mailboxStats.data, campaigns: campaigns.data, domains: domains.data, listings: listings.data }, now);
  return { ...applyDismissals(findings, dismissals.data, now), readAt: now.toISOString() };
});
