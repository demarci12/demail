import { campaignSenderAvailable, healthPaused, supportsCampaigns } from "@/lib/send/provider-policy";
import { canOrder } from "@/lib/sales";
import { billingPath } from "@/lib/outreach-plan";
import Link from "next/link";
import { Suspense } from "react";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { ArrowRight, Circle, CircleCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { getLocale, getT } from "@/lib/i18n/server";
import { LocalTime } from "@/components/ui/local-time";
import { deafMailboxes } from "@/lib/mail/reply-transport";
import { AdvisorCard } from "./advisor-card";
import { HEARTBEAT_JOBS, jobState } from "@/lib/health/jobs";
import { canWarm, warmupSetup } from "@/lib/warmup/status";

type Step = { key: string; title: string; text: string; href: string; cta: string; done: boolean };

export default async function WorkspaceHome({ searchParams }: { searchParams: Promise<{ advisor?: string }> }) {
  const { org, canWrite } = await getOrgContext();
  const t = await getT();
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <div className="flex min-h-12 flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-6 lg:px-8">
        <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("nav.overview")}</span>
        <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
        <h1 className="min-w-0 truncate text-[13px] font-medium text-slate-900">{org.name}</h1>
        {await canOrder() && <Link href={billingPath} className="ml-auto font-medium text-sky-700 hover:underline">{t("sale.title")} →</Link>}
      </div>

      {/* Figures and the checklist stream in on their own, so the page frame shows at once. */}
      {canWrite && <Suspense fallback={<ChecklistSkeleton />}><HomeChecklist /></Suspense>}
      <Suspense fallback={<StatsSkeleton />}><HomeStats /></Suspense>
      <Suspense fallback={null}><UpNext /></Suspense>
      <Suspense fallback={null}><AdvisorCard searchParams={searchParams} /></Suspense>

    </div>
  );
}

async function HomeStats() {
  const { supabase, org } = await getOrgContext();
  const t = await getT();
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const since = weekAgo.toISOString();
  const [contacts, activeCampaigns, sent, replies] = await Promise.all([
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "active"),
    supabase.from("messages").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "sent").gte("sent_at", since),
    supabase.from("thread_messages").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("direction", "in").eq("kind", "reply").gte("sent_at", since),
  ]);
  const stats = [
    { label: t("home.stat.contacts"), value: contacts.count, href: "/app/contacts", sub: t("home.all") },
    { label: t("home.stat.active"), value: activeCampaigns.count, href: "/app/campaigns?status=active", sub: t("cp.sub.active") },
    { label: t("home.stat.sentShort"), value: sent.count, href: "/app/campaigns", sub: t("home.last7") },
    { label: t("home.stat.repliesShort"), value: replies.count, href: "/app/unibox", sub: t("home.last7") },
  ];
  return (
      <div className="grid grid-cols-2 border-b border-slate-200 md:grid-cols-4">
        {stats.map((s, i) => (
          <Link key={s.label} href={s.href}
            className={`flex flex-col gap-1 border-slate-200 px-4 py-4 transition-colors hover:bg-slate-50 sm:px-5 ${i % 2 === 0 ? "border-r" : ""} ${i < 2 ? "max-md:border-b" : ""} ${i === 1 ? "md:border-r" : ""}`}>
            <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{s.label}</span>
            <span className="text-2xl text-slate-900 tabular-nums">{s.value ?? "–"}</span>
            <span className="font-mono text-[11px] text-slate-500">{s.sub}</span>
          </Link>
        ))}
      </div>
  );
}

// What the active campaigns will send over the next day. Shown only while a campaign is active, and left out when it cannot be read.
async function UpNext() {
  const { supabase, org } = await getOrgContext();
  const t = await getT();
  const locale = await getLocale();
  const { data: active, error } = await supabase.from("campaigns").select("id").eq("organization_id", org.id).eq("status", "active");
  if (error || !active?.length) return null;
  const ids = active.map((c) => c.id);
  const until = new Date();
  until.setDate(until.getDate() + 1);
  const [day, first] = await Promise.all([
    supabase.from("campaign_contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "active").in("campaign_id", ids)
      .lte("next_send_at", until.toISOString()),
    supabase.from("campaign_contacts").select("next_send_at").eq("organization_id", org.id).eq("status", "active").in("campaign_id", ids)
      .not("next_send_at", "is", null).order("next_send_at").limit(1).maybeSingle(),
  ]);
  if (day.error || first.error) return null;
  const n = day.count ?? 0;
  const next = first.data?.next_send_at ?? null;
  const overdue = next !== null && new Date(next) <= new Date();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-200 px-4 py-3 text-[13px] text-slate-700 sm:px-6 lg:px-8">
      <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("home.up.title")}</span>
      {next ? (
        <span>
          {n === 1 ? t("home.up.one") : t("home.up.many", { n })}{" "}
          {overdue ? t("home.up.window") : <>{t("home.up.first")} <LocalTime iso={next} locale={locale} />.</>}{" "}
          <span className="text-slate-500">{t("home.up.note")}</span>
        </span>
      ) : (
        <span>{t("home.up.none")}{" "}<Link href="/app/campaigns" className="text-sky-700 hover:underline">{t("home.up.add")}</Link></span>
      )}
    </div>
  );
}

async function HomeChecklist() {
  const { supabase, org, canManage } = await getOrgContext();
  const t = await getT();
  const [mailboxes, servers, contacts, campaigns, launched, beat] = await Promise.all([
    supabase.from("mailboxes").select("id, email, provider, status, warmup_enabled, reply_to, last_synced_at, mailbox_health(band)").eq("organization_id", org.id).eq("status", "active").in("provider", ["google", "microsoft", "smtp"]),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host").eq("organization_id", org.id),
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("organization_id", org.id).in("status", ["active", "paused", "completed"]),
    canManage ? createAdminClient().from("cron_heartbeats").select("job, last_run_at, last_ok").in("job", ["send", "sync"]) : Promise.resolve({ data: null }),
  ]);
  const schedulerReady = HEARTBEAT_JOBS.filter(({ job }) => job === "send" || job === "sync")
    .every(({ job, everySeconds }) => jobState(beat.data?.find((row) => row.job === job), everySeconds) === "ok");
  // Asked only once two mailboxes can write to each other, so nobody is stuck on it.
  const imap = new Set((servers.data ?? []).filter((s) => s.imap_host).map((s) => s.mailbox_id));
  const serverOf = new Map((servers.data ?? []).map((x) => [x.mailbox_id, x]));
  const deaf = deafMailboxes((mailboxes.data ?? []).map((m) => ({ ...m, mailbox_servers: serverOf.get(m.id) ?? null })));
  // Shown only while a sending mailbox cannot be read, so replies are never silently missed.
  const unread = (mailboxes.data ?? []).find((m) => m.provider === "smtp" && deaf.has(m.id));
  const warmup = warmupSetup((mailboxes.data ?? []).filter((m) => canWarm(m.provider, imap.has(m.id))));
  const senders = (mailboxes.data ?? []).map(m => ({ ...m, mailbox_servers: serverOf.get(m.id) ?? null }));
  const ready = senders.some(campaignSenderAvailable);
  const reviewHealth = !ready && senders.some(m => supportsCampaigns(m) && healthPaused(m.mailbox_health));
  const steps: Step[] = [
    {
      key: "mailbox",
      title: t("home.mailbox.title"),
      text: t(reviewHealth ? "rv.healthPaused" : canManage ? "home.mailbox.text" : "home.mailbox.memberText"),
      href: reviewHealth ? "/app/deliverability" : "/app/mailboxes",
      cta: t(reviewHealth ? "nav.deliverability" : canManage ? "home.mailbox.cta" : "nav.mailboxes"),
      done: ready,
    },
    ...(canManage && unread
      ? [{ key: "inbox", title: t("home.inbox.title"), text: t(serverOf.get(unread.id)?.smtp_host === "smtp.resend.com" ? "home.inbox.textResend" : "home.inbox.text", { email: unread.email }), href: `/app/mailboxes/inbox/${unread.id}`, cta: t("home.inbox.cta"), done: false } satisfies Step]
      : []),
    ...(canManage && warmup.ready.length >= 2
      ? [{ key: "warmup", title: t("home.warmup.title"), text: t("home.warmup.text"), href: "/app/mailboxes#warmup", cta: t("home.warmup.cta"), done: warmup.off.length === 0 } satisfies Step]
      : []),
    { key: "contacts", title: t("home.contacts.title"), text: t("home.contacts.text"), href: "/app/contacts/import", cta: t("home.contacts.cta"), done: (contacts.count ?? 0) > 0 },
    { key: "campaign", title: t("home.campaign.title"), text: t("home.campaign.text"), href: "/app/campaigns/guided", cta: t("home.campaign.cta"), done: (campaigns.count ?? 0) > 0 },
    ...(canManage
      ? [{ key: "scheduler", title: t("home.scheduler.title"), text: t("home.scheduler.text"), href: "/app/settings/health", cta: t("home.scheduler.cta"), done: schedulerReady } satisfies Step]
      : []),
    { key: "launch", title: t("home.launch.title"), text: t("home.launch.text"), href: "/app/campaigns", cta: t("home.launch.cta"), done: (launched.count ?? 0) > 0 },
  ];
  const remaining = steps.filter((s) => !s.done);
  const next = remaining[0];
  const done = steps.length - remaining.length;
  return (
      <div className="px-4 py-6 sm:px-6 lg:px-8">
        {next ? (
          <div className="grid max-w-5xl gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <Card className="flex flex-col items-start gap-2">
              <h2 className="text-[10px] font-medium tracking-[0.14em] text-sky-700 uppercase">{t("home.nextStep")}</h2>
              <p className="text-lg font-semibold tracking-tight text-slate-900">{next.title}</p>
              <p className="max-w-prose text-[13px] text-slate-600">{next.text}</p>
              <Link href={next.href} className={buttonClass("primary", "mt-2")}>
                {next.cta}
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Link>
            </Card>
            <Card className="flex flex-col gap-4">
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[13px] font-medium text-slate-900">{t("home.started")}</h2>
                  <p className="text-[12px] text-slate-500 tabular-nums">{t("home.checklistProgress", { done, total: steps.length })}</p>
                </div>
                <div role="progressbar" aria-label={t("home.started")} aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}
                  className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-sky-500" style={{ width: `${(done / steps.length) * 100}%` }} />
                </div>
              </div>
              <ol className="flex flex-col">
                {steps.map((s) => {
                  const current = s.key === next.key;
                  return (
                    <li key={s.key} aria-current={current ? "step" : undefined}>
                      <Link href={s.href}
                        className={`-mx-2 flex h-9 items-center gap-3 rounded-md px-2 text-[13px] transition-colors hover:bg-slate-50 ${current ? "bg-sky-50/70" : ""}`}>
                        {s.done ? (
                          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-emerald-500" />
                        ) : (
                          <Circle aria-hidden="true" className={`size-4 shrink-0 ${current ? "text-sky-500" : "text-slate-300"}`} />
                        )}
                        <span className={`min-w-0 flex-1 truncate ${s.done ? "text-slate-500 line-through decoration-slate-300" : current ? "font-medium text-slate-900" : "text-slate-600"}`}>{s.title}</span>
                        {current && <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 text-sky-600" />}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </Card>
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
            <CircleCheck aria-hidden="true" className="size-4 text-emerald-500" />
            <span>{t("home.complete")}</span>
            <Link href="/app/unibox" className="text-sky-700 hover:underline">{t("nav.unibox")}</Link>
            <Link href="/app/deliverability" className="text-sky-700 hover:underline">{t("nav.deliverability")}</Link>
          </p>
        )}
      </div>
  );
}

function StatsSkeleton() {
  return (
    <div aria-busy="true" className="grid grid-cols-2 gap-px border-b border-slate-200 bg-slate-200 md:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <div key={i} className="flex h-[92px] flex-col gap-2 bg-white px-4 py-4 sm:px-5"><div className="h-2.5 w-16 animate-pulse rounded bg-slate-100" /><div className="h-6 w-12 animate-pulse rounded bg-slate-100" /></div>)}
    </div>
  );
}

function ChecklistSkeleton() {
  return (
    <div aria-busy="true" className="grid max-w-5xl gap-4 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:px-8">
      <div className="h-44 animate-pulse rounded-lg border border-slate-200 bg-slate-50" />
      <div className="h-60 animate-pulse rounded-lg border border-slate-200 bg-slate-50" />
    </div>
  );
}
