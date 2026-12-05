import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { Card, PageHeader } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { HEARTBEAT_JOBS, jobState } from "@/lib/health/jobs";

type Step = { key: string; title: string; text: string; href: string; cta: string; done: boolean };

export default async function WorkspaceHome() {
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  const t = await getT();
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const since = weekAgo.toISOString();
  const [mailboxes, contacts, campaigns, launched, activeCampaigns, sent, replies, beat] = await Promise.all([
    supabase.from("mailboxes").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "active").in("provider", ["google", "microsoft", "smtp"]),
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("organization_id", org.id),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("organization_id", org.id).in("status", ["active", "paused", "completed"]),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "active"),
    supabase.from("messages").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "sent").gte("sent_at", since),
    supabase.from("thread_messages").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("direction", "in").eq("kind", "reply").gte("sent_at", since),
    canManage ? createAdminClient().from("cron_heartbeats").select("job, last_run_at, last_ok").in("job", ["send", "sync"]) : Promise.resolve({ data: null }),
  ]);
  const schedulerReady = HEARTBEAT_JOBS.filter(({ job }) => job === "send" || job === "sync")
    .every(({ job, everySeconds }) => jobState(beat.data?.find((row) => row.job === job), everySeconds) === "ok");

  const steps: Step[] = [
    {
      key: "mailbox",
      title: t("home.mailbox.title"),
      text: t(canManage ? "home.mailbox.text" : "home.mailbox.memberText"),
      href: "/app/mailboxes",
      cta: t(canManage ? "home.mailbox.cta" : "nav.mailboxes"),
      done: (mailboxes.count ?? 0) > 0,
    },
    { key: "contacts", title: t("home.contacts.title"), text: t("home.contacts.text"), href: "/app/contacts/import", cta: t("home.contacts.cta"), done: (contacts.count ?? 0) > 0 },
    { key: "campaign", title: t("home.campaign.title"), text: t("home.campaign.text"), href: "/app/campaigns/new", cta: t("home.campaign.cta"), done: (campaigns.count ?? 0) > 0 },
    ...(canManage
      ? [{ key: "scheduler", title: t("home.scheduler.title"), text: t("home.scheduler.text"), href: "/app/settings/health", cta: t("home.scheduler.cta"), done: schedulerReady } satisfies Step]
      : []),
    { key: "launch", title: t("home.launch.title"), text: t("home.launch.text"), href: "/app/campaigns", cta: t("home.launch.cta"), done: (launched.count ?? 0) > 0 },
  ];
  const remaining = steps.filter((s) => !s.done);
  const next = remaining[0];
  const stats = [
    { label: t("home.stat.contacts"), value: contacts.count, href: "/app/contacts" },
    { label: t("home.stat.active"), value: activeCampaigns.count, href: "/app/campaigns" },
    { label: t("home.stat.sent"), value: sent.count, href: "/app/campaigns" },
    { label: t("home.stat.replies"), value: replies.count, href: "/app/unibox" },
  ];

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader title={org.name} />
      {canWrite && (next ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Card className="flex flex-col items-start gap-3 border-teal-200 bg-teal-50/60">
            <h2 className="text-sm font-medium text-teal-900">{t("home.nextStep")}</h2>
            <p className="text-xl font-semibold text-slate-950">{next.title}</p>
            <p className="text-sm text-slate-700">{next.text}</p>
            <Link href={next.href} className="mt-1 rounded-lg bg-teal-800 px-3 py-2 text-sm font-medium text-white hover:bg-teal-900">{next.cta}</Link>
          </Card>
          <Card className="flex flex-col gap-4">
            <div>
              <h2 className="font-medium">{t("home.started")}</h2>
              <p className="text-sm text-slate-600">
                {t("home.checklistProgress", { done: steps.length - remaining.length, total: steps.length })}
              </p>
              <progress aria-label={t("home.started")} max={steps.length} value={steps.length - remaining.length}
                className="mt-3 block h-2 w-full accent-teal-700" />
            </div>
            <ol className="flex flex-col gap-3">
              {steps.map((s) => (
                <li key={s.key} aria-current={s.key === next.key ? "step" : undefined} className="flex items-center gap-3 text-sm">
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${s.done ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 text-transparent"}`}
                  >
                    ✓
                  </span>
                  <span className="flex flex-col gap-0.5">
                    {s.done || s.key === next.key ? (
                      <span className={s.done ? "text-slate-600" : "font-semibold text-teal-950"}>{s.title}</span>
                    ) : <Link href={s.href} className="text-slate-700 underline decoration-slate-300 underline-offset-2">{s.title}</Link>}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      ) : (
        <p className="flex flex-wrap gap-x-3 text-sm text-slate-600">
          <span>{t("home.complete")}</span>
          <Link href="/app/unibox" className="text-sky-700">
            {t("nav.unibox")}
          </Link>
          <Link href="/app/deliverability" className="text-sky-700">
            {t("nav.deliverability")}
          </Link>
        </p>
      ))}
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3 sm:p-4">
            <dt className="text-xs text-slate-600">
              <Link href={s.href} className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700">
                {s.label}
              </Link>
            </dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{s.value ?? "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
