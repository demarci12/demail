import type { Database } from "@/lib/database.types";
import { brokenCodes, placeholders } from "@/lib/copy-check";
import { FREE_PROVIDERS } from "@/lib/verify/lists";
import { canWarm, warmupSetup } from "@/lib/warmup/status";

type Tables = Database["public"]["Tables"];
type Functions = Database["public"]["Functions"];

// Thresholds and sample floors follow Warmbly (internal/app/advisor/thresholds.go). Rates are percentages.
export const LIMITS = {
  complaintMinSends: 100,
  complaintWarn: 0.03,
  complaintCritical: 0.1,
  bounceMinSends: 50,
  bounceWarn: 3,
  bounceCritical: 5,
  newMailboxDays: 30,
  newMailboxSafe: 20,
  minDailyLimit: 5,
  rampStart: 10,
  rampStep: 5,
  // A blocklist answer older than this no longer describes today.
  blocklistMaxAgeDays: 3,
} as const;

export const RULES = ["complaint_rate", "bounce_rate", "domain_auth", "blocklist", "campaign_no_sender", "mailbox_disconnected", "new_mailbox_fast", "campaign_no_contacts", "replies_unseen", "warmup_off", "broken_code"] as const;
export type Rule = (typeof RULES)[number];
export type Severity = "critical" | "high" | "medium";
export const SEVERITY_RANK: Record<Severity, number> = { critical: 3, high: 2, medium: 1 };

export type SettingChange = { field: "daily_limit" | "ramp_enabled" | "ramp_start" | "ramp_step"; before: number | boolean; after: number | boolean };
export type Finding = {
  rule: Rule;
  severity: Severity;
  // Mailbox id, campaign id or domain, or "warmup" for the one finding about the whole workspace.
  subject: string;
  name: string;
  // Measured values shown under the sentence.
  vars: Record<string, string | number>;
  mailboxIds: string[];
  // Where the fix lives; a finding with changes applies them instead.
  href: string;
  changes: SettingChange[];
  // Set when only owners and admins can make the fix.
  manageOnly: boolean;
};

export type Snapshot = {
  mailboxes: Pick<Tables["mailboxes"]["Row"], "id" | "email" | "provider" | "status" | "daily_limit" | "ramp_enabled" | "ramp_start" | "ramp_step" | "created_at" | "warmup_enabled">[];
  // Mailboxes with an IMAP server, which SMTP needs for warmup.
  imapIds: ReadonlySet<string>;
  // Mailboxes whose replies cannot reach Demail.
  deafIds: ReadonlySet<string>;
  mailboxStats: Functions["advisor_mailbox_stats"]["Returns"];
  campaigns: Functions["advisor_campaign_stats"]["Returns"];
  // Every text the running campaigns send, alternative versions included.
  emails: { campaign_id: string; subject: string | null; body_plain: string | null }[];
  domains: Pick<Tables["sending_domains"]["Row"], "domain" | "spf_status" | "dkim_status" | "dmarc_status" | "spf_record" | "last_checked_at">[];
  listings: Pick<Tables["dnsbl_results"]["Row"], "domain" | "list" | "checked_at">[];
};

const DAY_MS = 86_400_000;
const failing = (status: string) => status === "missing" || status === "fail";
const domainOf = (email: string) => email.split("@").at(-1)!.toLowerCase();

type DomainCheck = Snapshot["domains"][number];
// The failed DNS records of a domain. One that was never checked is not failing, and a redirected SPF record is valid but not read by the check.
function failingRecords(d: DomainCheck) {
  const spf = !!d.last_checked_at && failing(d.spf_status) && ((d.spf_record ?? "").includes("\n") || !/\sredirect=/i.test(d.spf_record ?? ""));
  // DKIM selectors cannot be looked up, so an unfound key stays "unknown" and is never reported.
  const dkim = !!d.last_checked_at && failing(d.dkim_status);
  const dmarc = !!d.last_checked_at && failing(d.dmarc_status);
  return { spf, dkim, records: [spf && "SPF", dkim && "DKIM", dmarc && "DMARC"].filter(Boolean).join(", ") };
}
// Domains of the given senders with a failed record; nobody can edit the DNS of a free provider.
export function failingDomains(domains: DomainCheck[], emails: string[]) {
  const used = new Set(emails.map(domainOf).filter((d) => !FREE_PROVIDERS.has(d)));
  return domains.filter((d) => used.has(d.domain.toLowerCase())).map((d) => ({ domain: d.domain, records: failingRecords(d).records })).filter((d) => d.records);
}

export function detect(s: Snapshot, now: Date): Finding[] {
  const out: Finding[] = [];
  const stats = new Map(s.mailboxStats.map((row) => [row.mailbox_id, row]));
  // Active mailboxes per own domain; nobody can edit the DNS of a free provider.
  const senders = new Map<string, { ids: string[]; live: boolean }>();

  for (const m of s.mailboxes) {
    const stat = stats.get(m.id);
    if (!stat) continue;
    const live = stat.active_campaigns > 0;
    const base = { subject: m.id, name: m.email, mailboxIds: [m.id], manageOnly: true };
    const anchor = `/app/mailboxes#mailbox-${m.id}`;

    if (m.status === "active") {
      const domain = domainOf(m.email);
      if (!FREE_PROVIDERS.has(domain)) {
        const group = senders.get(domain) ?? { ids: [], live: false };
        senders.set(domain, { ids: [...group.ids, m.id], live: group.live || live });
      }
    }

    if (m.status === "disconnected") {
      out.push({
        ...base, rule: "mailbox_disconnected", severity: live ? "high" : "medium", changes: [],
        vars: { campaigns: stat.active_campaigns, sent: stat.sent_30d },
        href: m.provider === "resend" ? anchor : `/app/mailboxes/connect/${m.provider}`,
      });
    }

    if (live && m.status === "active" && s.deafIds.has(m.id)) {
      out.push({
        ...base, rule: "replies_unseen", severity: "high", changes: [],
        vars: { campaigns: stat.active_campaigns, sent: stat.sent_30d },
        href: m.provider === "smtp" ? `/app/mailboxes/inbox/${m.id}` : "/app/mailboxes/connect/smtp",
      });
    }

    const complaintRate = (stat.complaints_30d / Math.max(1, stat.sent_30d)) * 100;
    if (stat.sent_30d >= LIMITS.complaintMinSends && complaintRate >= LIMITS.complaintWarn) {
      const target = Math.max(LIMITS.minDailyLimit, Math.floor(m.daily_limit / 2));
      out.push({
        ...base, rule: "complaint_rate", severity: complaintRate >= LIMITS.complaintCritical ? "critical" : "high", href: anchor,
        vars: { complaints: stat.complaints_30d, sent: stat.sent_30d, rate: complaintRate, limit: LIMITS.complaintCritical },
        changes: target < m.daily_limit ? [{ field: "daily_limit", before: m.daily_limit, after: target }] : [],
      });
    }

    const bounceRate = (stat.bounces_30d / Math.max(1, stat.sent_30d)) * 100;
    if (stat.sent_30d >= LIMITS.bounceMinSends && bounceRate >= LIMITS.bounceWarn) {
      out.push({
        ...base, rule: "bounce_rate", severity: bounceRate >= LIMITS.bounceCritical ? "critical" : "high", changes: [], manageOnly: false,
        vars: { bounces: stat.bounces_30d, sent: stat.sent_30d, rate: bounceRate, limit: LIMITS.bounceCritical },
        href: "/app/contacts?verify=unverified",
      });
    }

    // A high cap alone is not volume: the mailbox must really have sent above the safe start.
    const ageDays = Math.floor((now.getTime() - new Date(m.created_at).getTime()) / DAY_MS);
    const ramped = m.ramp_enabled && m.ramp_start <= LIMITS.newMailboxSafe && m.ramp_step <= LIMITS.newMailboxSafe;
    if (live && m.status === "active" && ageDays < LIMITS.newMailboxDays && m.daily_limit > LIMITS.newMailboxSafe && stat.sent_1d > LIMITS.newMailboxSafe && !ramped) {
      const start = Math.min(m.ramp_start, LIMITS.rampStart);
      const step = m.ramp_step >= 1 && m.ramp_step <= LIMITS.rampStep ? m.ramp_step : LIMITS.rampStep;
      const changes: SettingChange[] = [
        { field: "ramp_enabled", before: m.ramp_enabled, after: true },
        { field: "ramp_start", before: m.ramp_start, after: start },
        { field: "ramp_step", before: m.ramp_step, after: step },
      ];
      out.push({
        ...base, rule: "new_mailbox_fast", severity: "high", href: anchor, changes: changes.filter((c) => c.before !== c.after),
        vars: { days: ageDays, sent: stat.sent_1d, safe: LIMITS.newMailboxSafe },
      });
    }
  }

  for (const d of s.domains) {
    const group = senders.get(d.domain.toLowerCase());
    const { spf, dkim, records } = failingRecords(d);
    if (!group || !d.last_checked_at || !records) continue;
    out.push({
      rule: "domain_auth", severity: !group.live ? "medium" : spf || dkim ? "critical" : "high", subject: d.domain.toLowerCase(), name: d.domain,
      vars: { records, spf: d.spf_status, dkim: d.dkim_status, dmarc: d.dmarc_status, checked: d.last_checked_at, mailboxes: group.ids.length },
      mailboxIds: group.ids, href: `/app/deliverability#domain-${d.domain}`, changes: [], manageOnly: false,
    });
  }

  const listed = new Map<string, { lists: string[]; checked: string }>();
  for (const r of s.listings) {
    if (now.getTime() - new Date(r.checked_at).getTime() > LIMITS.blocklistMaxAgeDays * DAY_MS) continue;
    const cur = listed.get(r.domain.toLowerCase());
    listed.set(r.domain.toLowerCase(), { lists: [...(cur?.lists ?? []), r.list], checked: cur && cur.checked > r.checked_at ? cur.checked : r.checked_at });
  }
  for (const [domain, l] of listed) {
    const group = senders.get(domain);
    if (!group) continue;
    out.push({
      rule: "blocklist", severity: group.live ? "critical" : "high", subject: domain, name: domain,
      vars: { lists: l.lists.join(", "), checked: l.checked, mailboxes: group.ids.length },
      mailboxIds: group.ids, href: `/app/deliverability#listed-${domain}`, changes: [], manageOnly: false,
    });
  }

  for (const c of s.campaigns) {
    const base = { subject: c.campaign_id, name: c.name, mailboxIds: [], changes: [], manageOnly: false };
    if (c.waiting === 0 && !c.fed) {
      out.push({ ...base, rule: "campaign_no_contacts", severity: "medium", vars: { enrolled: c.enrolled }, href: `/app/campaigns/${c.campaign_id}#campaign-contacts` });
    } else if (c.sendable === 0) {
      out.push({ ...base, rule: "campaign_no_sender", severity: "critical", vars: { senders: c.senders, waiting: c.waiting }, href: `/app/campaigns/${c.campaign_id}#campaign-senders` });
    }
  }
  // Nobody left to email and no segment feeding it: worth fixing before the next contacts, not urgent.
  for (const c of s.campaigns) {
    const codes = [...new Set(s.emails.filter((e) => e.campaign_id === c.campaign_id).flatMap((e) => [...brokenCodes(e.subject, e.body_plain), ...placeholders(e.subject, e.body_plain)]))];
    if (codes.length > 0) {
      out.push({
        rule: "broken_code", severity: c.waiting > 0 || c.fed ? "high" : "medium", subject: c.campaign_id, name: c.name, vars: { codes: codes.slice(0, 3).join(", "), waiting: c.waiting },
        mailboxIds: [], href: `/app/campaigns/${c.campaign_id}#campaign-steps`, changes: [], manageOnly: false,
      });
    }
  }
  // Cold email from mailboxes that could be warming each other but are not. One finding, because one button turns them all on.
  const cold = warmupSetup(s.mailboxes.filter((m) => canWarm(m.provider, s.imapIds.has(m.id)))).off.filter((m) => (stats.get(m.id)?.active_campaigns ?? 0) > 0);
  if (cold.length > 0) {
    out.push({
      rule: "warmup_off", severity: "medium", subject: "warmup", name: cold.map((m) => m.email).join(", "),
      vars: { mailboxes: cold.length, sent: cold.reduce((n, m) => n + (stats.get(m.id)?.sent_30d ?? 0), 0) },
      mailboxIds: cold.map((m) => m.id), href: "/app/mailboxes#warmup", changes: [], manageOnly: true,
    });
  }
  return out.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || RULES.indexOf(a.rule) - RULES.indexOf(b.rule) || a.name.localeCompare(b.name));
}

type Dismissal = Pick<Tables["advisor_dismissals"]["Row"], "id" | "rule" | "subject" | "severity" | "hidden_until">;

// Splits findings into shown and hidden, and names the dismissals that no longer hide anything.
export function applyDismissals(findings: Finding[], dismissals: Dismissal[], now: Date) {
  const byKey = new Map(dismissals.map((d) => [`${d.rule}|${d.subject}`, d]));
  const open: Finding[] = [];
  const hidden: Finding[] = [];
  const present = new Set<string>();
  for (const f of findings) {
    const key = `${f.rule}|${f.subject}`;
    present.add(key);
    const d = byKey.get(key);
    const mutes = d && (d.hidden_until ? new Date(d.hidden_until) > now : SEVERITY_RANK[f.severity] <= SEVERITY_RANK[d.severity]);
    (mutes ? hidden : open).push(f);
  }
  // A snooze runs its full term; a dismissal ends when its problem is gone, so a later recurrence is shown.
  const stale = dismissals.filter((d) => (d.hidden_until ? new Date(d.hidden_until) <= now : !present.has(`${d.rule}|${d.subject}`))).map((d) => d.id);
  return { open, hidden, stale };
}
