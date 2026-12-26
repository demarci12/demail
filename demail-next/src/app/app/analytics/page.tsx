import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { Suspense } from "react";
import { MailCheck, MousePointerClick, Reply, Send, TriangleAlert } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { analyticsRange, ANALYTICS_RANGES, loadWorkspaceAnalytics, type AnalyticsRange, type DailyPoint } from "@/lib/analytics";
import { Alert, Card, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";

const METRICS = ["sent", "opens", "clicks", "replies", "bounces"] as const;
type Metric = (typeof METRICS)[number];
const BAR: Record<Metric, string> = { sent: "fill-sky-500", opens: "fill-emerald-500", clicks: "fill-violet-500", replies: "fill-amber-500", bounces: "fill-rose-500" };
const DOT: Record<Metric, string> = { sent: "bg-sky-500", opens: "bg-emerald-500", clicks: "bg-violet-500", replies: "bg-amber-500", bounces: "bg-rose-500" };

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string; metric?: string; campaign?: string }> }) {
  const sp = await searchParams;
  const range = analyticsRange(sp.range);
  const metric: Metric = (METRICS as readonly string[]).includes(sp.metric ?? "") ? (sp.metric as Metric) : "sent";
  const { supabase, org } = await getOrgContext();
  const t = await getT();
  const { data: campaignList, error: campaignError } = await supabase.from("campaigns").select("id, name").eq("organization_id", org.id).neq("status", "draft").order("name");
  const campaign = campaignList?.find((c) => c.id === sp.campaign) ?? null;
  if (campaignError || (sp.campaign && !campaign)) {
    return <PageFrame label={t("an.title")}>
      <Alert>{t("an.scopeUnavailable")}</Alert>
      <Link href="/app/analytics" className={buttonClass("secondary")}>{t("an.allCampaigns")}</Link>
    </PageFrame>;
  }
  const href = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const next = { range, metric, campaign: campaign?.id ?? null, ...patch };
    for (const [k, v] of Object.entries(next)) if (v && !(k === "range" && v === "30d") && !(k === "metric" && v === "sent")) q.set(k, v);
    const s = q.toString();
    return s ? `/app/analytics?${s}` : "/app/analytics";
  };

  return (
    <PageFrame
      label={t("an.title")}
      meta={campaign ? campaign.name : t("an.workspace")}
      actions={
        <div className="flex items-center gap-1 rounded-md border border-slate-200 p-0.5" role="group" aria-label={t("an.range")}>
          {(Object.keys(ANALYTICS_RANGES) as AnalyticsRange[]).map((r) => (
            <Link key={r} href={href({ range: r })} aria-current={r === range ? "true" : undefined}
              className={`rounded px-2.5 py-1 text-[12px] ${r === range ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {t(`an.r.${r}`)}
            </Link>
          ))}
        </div>
      }
    >
      <form action="/app/analytics" className="flex flex-wrap items-center gap-2 text-[12.5px]">
        {range !== "30d" && <input type="hidden" name="range" value={range} />}
        {metric !== "sent" && <input type="hidden" name="metric" value={metric} />}
        <label htmlFor="an-campaign" className="text-slate-500">{t("an.scope")}</label>
        <select id="an-campaign" name="campaign" defaultValue={campaign?.id ?? ""}
          className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[12.5px] focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none">
          <option value="">{t("an.allCampaigns")}</option>
          {(campaignList ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="submit" className={buttonClass("secondary")}>{t("an.apply")}</button>
      </form>

      {/* The figures stream in under a skeleton, so the page and its controls show at once. */}
      <Suspense key={`${range}:${campaign?.id ?? ""}:${metric}`} fallback={<AnalyticsSkeleton />}>
        <AnalyticsBody range={range} metric={metric} campaignId={campaign?.id} href={href} />
      </Suspense>
    </PageFrame>
  );
}

async function AnalyticsBody({ range, metric, campaignId, href }: { range: AnalyticsRange; metric: Metric; campaignId?: string; href: (patch: Record<string, string | null>) => string }) {
  const { supabase, org } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const a = await loadWorkspaceAnalytics(supabase, org.id, ANALYTICS_RANGES[range], campaignId);
  const num = new Intl.NumberFormat(locale === "hu" ? "hu-HU" : "en-US");
  const pct = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");
  const kpis = [
    { label: t("an.sent"), value: num.format(a.sent), sub: t("an.emails") },
    { label: t("an.openRate"), value: a.trackingOn ? pct(a.opened, a.sent) : t("an.off"), sub: a.trackingOn ? t("an.uniqueOpens", { n: num.format(a.opened) }) : t("an.trackingOff") },
    { label: t("an.replyRate"), value: pct(a.replied, a.sent), sub: t("an.replySummary", { n: num.format(a.replied), positive: num.format(a.positive) }) },
    { label: t("an.bounceRate"), value: pct(a.bounced, a.sent), sub: t("an.bounces", { n: num.format(a.bounced) }) },
  ];
  const breakdown = [
    { key: "sent", icon: Send, label: t("an.m.sent"), value: a.sent, note: null },
    { key: "opens", icon: MailCheck, label: t("an.m.opens"), value: a.opened, note: a.autoOpens ? t("an.autoOpens", { n: num.format(a.autoOpens) }) : null },
    { key: "clicks", icon: MousePointerClick, label: t("an.m.clicks"), value: a.clicked, note: a.autoClicks ? t("an.autoClicks", { n: num.format(a.autoClicks) }) : null },
    { key: "replies", icon: Reply, label: t("an.m.replies"), value: a.replied, note: null },
    { key: "bounces", icon: TriangleAlert, label: t("an.m.bounces"), value: a.bounced, note: a.complaints ? t("an.complaints", { n: num.format(a.complaints) }) : null },
  ] as const;
  const empty = a.sent === 0 && a.replied === 0;
  return (
    <>
      {a.partial && <Alert tone="info">{t("an.partial")}</Alert>}

      <div className="grid grid-cols-2 overflow-hidden rounded-md border border-slate-200 bg-white md:grid-cols-4">
        {kpis.map((k, i) => (
          <div key={k.label} className={`flex flex-col gap-1 border-slate-200 px-4 py-4 ${i % 2 === 0 ? "border-r" : ""} ${i < 2 ? "max-md:border-b" : ""} ${i === 1 ? "md:border-r" : ""}`}>
            <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{k.label}</span>
            <span className="text-2xl text-slate-900 tabular-nums">{k.value}</span>
            <span className="font-mono text-[11px] text-slate-500">{k.sub}</span>
          </div>
        ))}
      </div>

      {empty ? (
        <EmptyState title={t("an.emptyTitle")} action={<Link href="/app/campaigns" className={buttonClass("primary")}>{t("an.toCampaigns")}</Link>}>
          {t("an.emptyBody")}
        </EmptyState>
      ) : (
        <>
          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionLabel>{t("an.performance")}</SectionLabel>
              <div className="flex flex-wrap gap-1" role="group" aria-label={t("an.metric")}>
                {METRICS.map((m) => (
                  <Link key={m} href={href({ metric: m })} aria-current={m === metric ? "true" : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] ${m === metric ? "border-slate-900 text-slate-900" : "border-slate-200 text-slate-500 hover:border-slate-300"}`}>
                    <span aria-hidden="true" className={`size-1.5 rounded-full ${DOT[m]}`} />
                    {t(`an.m.${m}`)}
                  </Link>
                ))}
              </div>
            </div>
            <DailyChart points={a.daily} metric={metric} label={t(`an.m.${metric}`)} locale={locale} />
            <details className="text-[12px] text-slate-600">
              <summary className="cursor-pointer text-slate-500 hover:text-slate-700">{t("an.showTable")}</summary>
              <div className="mt-2 max-h-72 overflow-auto rounded-md border border-slate-200">
                <div className="overflow-x-auto">
                  <table className="w-full text-left tabular-nums">
                    <thead className="sticky top-0 bg-slate-50 text-[11px] text-slate-500">
                      <tr>
                        <th scope="col" className="px-3 py-1.5 font-medium">{t("an.date")}</th>
                        {METRICS.map((m) => <th key={m} scope="col" className="px-3 py-1.5 text-right font-medium">{t(`an.m.${m}`)}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {[...a.daily].reverse().map((p) => (
                        <tr key={p.date} className="border-t border-slate-100">
                          <th scope="row" className="px-3 py-1 font-normal">{p.date}</th>
                          {METRICS.map((m) => <td key={m} className="px-3 py-1 text-right">{p[m]}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="flex flex-col gap-2">
              <SectionLabel>{t("an.breakdown")}</SectionLabel>
              <ul className="flex flex-col divide-y divide-slate-100">
                {breakdown.map((b) => (
                  <li key={b.key} className="flex h-9 items-center gap-2 text-[12.5px]">
                    <b.icon aria-hidden="true" className="size-3.5 text-slate-500" />
                    <span className="text-slate-700">{b.label}</span>
                    {b.note && <span className="text-[11px] text-slate-500">{b.note}</span>}
                    <span className="ml-auto text-slate-900 tabular-nums">{num.format(b.value)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <SectionLabel>{t("an.health")}</SectionLabel>
                <Link href="/app/deliverability" className="text-[12px] text-sky-700 hover:underline">{t("an.details")}</Link>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center">
                {(["healthy", "watch", "throttled", "paused"] as const).map((band) => (
                  <div key={band} className="rounded-md border border-slate-100 py-3">
                    <div className={`text-xl tabular-nums ${band === "healthy" ? "text-emerald-700" : band === "watch" ? "text-amber-700" : "text-rose-700"}`}>{a.health[band]}</div>
                    <div className="mt-1 text-[10px] tracking-[0.12em] text-slate-500 uppercase">{t(`an.band.${band}`)}</div>
                  </div>
                ))}
              </div>
              <p className="text-[11.5px] text-slate-500">{t("an.healthHint")}</p>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Card className="flex flex-col gap-2">
              <SectionLabel>{t("an.topCampaigns")}</SectionLabel>
              {a.campaigns.length === 0 ? (
                <p className="text-[12.5px] text-slate-500">{t("an.noCampaigns")}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-slate-100">
                  {a.campaigns.map((c) => (
                    <li key={c.id}>
                      <Link href={`/app/campaigns/${c.id}`} className="-mx-2 flex h-10 items-center gap-3 rounded-md px-2 text-[12.5px] hover:bg-slate-50">
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{c.name}</span>
                        <span className="text-slate-500 tabular-nums">{t("an.nSent", { n: num.format(c.sent) })}</span>
                        <span className="hidden text-emerald-700 tabular-nums sm:inline">{t("an.nOpen", { p: pct(c.opened, c.sent) })}</span>
                        <span className="text-amber-700 tabular-nums">{t("an.nReply", { p: pct(c.replied, c.sent) })}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="flex flex-col gap-2">
              <SectionLabel>{t("an.recent")}</SectionLabel>
              {a.recent.length === 0 ? (
                <p className="text-[12.5px] text-slate-500">{t("an.noReplies")}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-slate-100">
                  {a.recent.map((r) => (
                    <li key={r.threadId}>
                      <Link href={`/app/unibox/${r.threadId}${campaignId ? "?campaign=" + campaignId : ""}`} className="-mx-2 flex flex-col rounded-md px-2 py-2 text-[12.5px] hover:bg-slate-50">
                        <span className="flex items-center gap-2">
                          <Reply aria-hidden="true" className="size-3.5 text-amber-500" />
                          <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{r.from}</span>
                          <span className="font-mono text-[11px] text-slate-500"><LocalTime iso={r.at} style="day" /></span>
                        </span>
                        {r.subject && <span className="truncate pl-5.5 text-slate-500">{r.subject}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}

function AnalyticsSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-slate-200 bg-slate-200 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="flex h-[92px] flex-col gap-2 bg-white px-4 py-4"><div className="h-2.5 w-16 animate-pulse rounded bg-slate-100" /><div className="h-6 w-20 animate-pulse rounded bg-slate-100" /></div>)}
      </div>
      <div className="h-64 animate-pulse rounded-md border border-slate-200 bg-slate-50" />
      <div className="grid gap-4 lg:grid-cols-2"><div className="h-48 animate-pulse rounded-md bg-slate-50" /><div className="h-48 animate-pulse rounded-md bg-slate-50" /></div>
    </div>
  );
}

// Daily bars for one metric; the table under it carries the same numbers for keyboard and screen readers.
function DailyChart({ points, metric, label, locale }: { points: DailyPoint[]; metric: Metric; label: string; locale: string }) {
  const max = Math.max(1, ...points.map((p) => p[metric]));
  const w = 100 / points.length;
  const fmt = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const ticks = [0, Math.floor((points.length - 1) / 2), points.length - 1];
  return (
    <figure className="flex flex-col gap-1">
      <div className="flex gap-2">
        <div className="flex h-40 flex-col justify-between text-right font-mono text-[10px] text-slate-500 tabular-nums" aria-hidden="true">
          <span>{max}</span>
          <span>0</span>
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-40 w-full border-b border-l border-slate-200" aria-hidden="true">
          {points.map((p, i) => {
            const h = (p[metric] / max) * 96;
            return (
              <rect key={p.date} x={i * w + w * 0.15} y={100 - h} width={w * 0.7} height={h} className={BAR[metric]}>
                <title>{`${p.date}: ${p[metric]} ${label}`}</title>
              </rect>
            );
          })}
        </svg>
      </div>
      <div className="relative ml-6 h-4 font-mono text-[10px] text-slate-500" aria-hidden="true">
        {ticks.map((i) => (
          <span key={i} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(i + 0.5) * w}%` }}>{fmt.format(new Date(points[i].date))}</span>
        ))}
      </div>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}
