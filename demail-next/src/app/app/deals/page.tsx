import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { Plus, Settings2 } from "lucide-react";
import { readRows } from "@/lib/read-rows";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { defaultPipeline, money, totalsText } from "@/lib/crm";
import { Alert, EmptyState, PageFrame } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { Board, type BoardDeal } from "./board";
import { DealTabs } from "./tabs";

type View = "open" | "won" | "lost";

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ view?: string; msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const view: View = sp.view === "won" || sp.view === "lost" ? sp.view : "open";
  const { supabase, org, canWrite } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);

  const first = await supabase.from("pipelines").select("id, name").eq("organization_id", org.id).order("position").order("created_at").limit(1).maybeSingle();
  const error = first.error;
  let pipeline = first.data;
  const missing = error?.code === "42P01" || error?.code === "PGRST205";
  if (!pipeline && !error && canWrite) {
    const d = defaultPipeline(locale);
    const { data: id } = await supabase.rpc("ensure_default_pipeline", { p_org: org.id, p_name: d.name, p_stages: d.stages });
    if (id) pipeline = { id, name: d.name };
  }

  if (missing || !pipeline) {
    return (
      <PageFrame label={t("dc.title")}>
        {missing ? <Alert tone="info">{t("dc.migration")}</Alert> : error ? <Alert>{t("dc.loadError")}</Alert> : <EmptyState title={t("dc.noPipeline")}>{t("dc.noPipelineBody")}</EmptyState>}
      </PageFrame>
    );
  }

  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
  const [{ data: stages }, { data: deals, count: dealTotal }, { data: closed }, { data: tasks }] = await Promise.all([
    supabase.from("pipeline_stages").select("id, name, color").eq("pipeline_id", pipeline.id).eq("organization_id", org.id).order("position").order("created_at"),
    supabase.from("deals").select("id, stage_id, name, value, currency, status, expected_close_date, won_at, lost_at, lost_reason, contact_id", { count: "exact" })
      .eq("organization_id", org.id).eq("pipeline_id", pipeline.id).eq("status", view).order(view === "open" ? "created_at" : view === "won" ? "won_at" : "lost_at", { ascending: view === "open" }).limit(1000),
    readRows((a, b, options) => supabase.from("deals").select("status, value, currency, won_at", options).eq("organization_id", org.id).in("status", ["won", "lost"]).order("id").range(a, b)),
    readRows((a, b, options) => supabase.from("deal_tasks").select("deal_id, due_at", options).eq("organization_id", org.id).is("done_at", null).order("id").range(a, b)),
  ]);

  if (!deals || !stages) {
    return <PageFrame label={t("dc.title")}><Alert>{t("dc.loadError")}</Alert></PageFrame>;
  }
  const partialBoard = dealTotal !== deals.length;
  const rows = deals;
  const contactIds = [...new Set(rows.map((d) => d.contact_id).filter((x): x is string => !!x))];
  const people = new Map<string, string>();
  for (let i = 0; i < contactIds.length; i += 200) {
    const { data } = await supabase.from("contacts").select("id, email, first_name, last_name").eq("organization_id", org.id).in("id", contactIds.slice(i, i + 200));
    for (const c of data ?? []) people.set(c.id, [c.first_name, c.last_name].filter(Boolean).join(" ") || c.email);
  }
  const contactName = (id: string | null) => (id ? people.get(id) ?? null : null);
  const openTasks = new Map<string, number>();
  for (const x of tasks ?? []) openTasks.set(x.deal_id, (openTasks.get(x.deal_id) ?? 0) + 1);
  const overdue = (tasks ?? []).filter((x) => x.due_at && x.due_at < new Date().toISOString()).length;

  const won = (closed ?? []).filter((d) => d.status === "won");
  const lost = (closed ?? []).filter((d) => d.status === "lost");
  const wonMonth = won.filter((d) => d.won_at && d.won_at >= monthStart);
  const winRate = won.length + lost.length > 0 ? Math.round((won.length / (won.length + lost.length)) * 100) : null;

  const boardDeals: BoardDeal[] = rows.map((d) => ({
    id: d.id, stage_id: d.stage_id, name: d.name, value: d.value == null ? null : Number(d.value), currency: d.currency,
    expected_close_date: d.expected_close_date, contact: contactName(d.contact_id), openTasks: openTasks.get(d.id) ?? 0,
  }));
  const kpi = (label: string, value: string, hint?: string) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-slate-200 bg-white px-3 py-2">
      <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{label}</span>
      <span className="truncate text-[15px] font-medium text-slate-900">{value}</span>
      {hint && <span className="truncate text-[11px] text-slate-500">{hint}</span>}
    </div>
  );

  return (
    <PageFrame
      label={t("dc.title")}
      meta={pipeline.name}
      actions={
        <div className="flex gap-2">
          {canWrite && <Link href="/app/deals/stages" className={buttonClass("secondary")}><Settings2 aria-hidden="true" className="size-3.5" />{t("dc.stages")}</Link>}
          {canWrite && <Link href="/app/deals/new" className={buttonClass("primary")}><Plus aria-hidden="true" className="size-3.5" />{t("dc.new")}</Link>}
        </div>
      }
    >
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      {sp.error && <Alert>{sp.error}</Alert>}
      {(partialBoard || !closed || !tasks) && <Alert>{t("report.incomplete")}</Alert>}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {kpi(t("dc.kpiOpen"), view === "open" && !partialBoard ? totalsText(boardDeals, locale) || "0" : "·", view === "open" && !partialBoard ? t(boardDeals.length === 1 ? "dc.deals1" : "dc.dealsN", { n: boardDeals.length }) : undefined)}
        {!closed ? kpi(t("dc.kpiWonMonth"), "—") : kpi(t("dc.kpiWonMonth"), totalsText(wonMonth.map((d) => ({ value: d.value == null ? null : Number(d.value), currency: d.currency })), locale) || "0", t(wonMonth.length === 1 ? "dc.deals1" : "dc.dealsN", { n: wonMonth.length }))}
        {!closed ? kpi(t("dc.kpiWinRate"), "—") : kpi(t("dc.kpiWinRate"), winRate == null ? t("dc.noRate") : `${winRate}%`, t("dc.kpiWinRateHint", { won: won.length, lost: lost.length }))}
        {!tasks ? kpi(t("dc.kpiTasks"), "—") : kpi(t("dc.kpiTasks"), String(tasks?.length ?? 0), overdue > 0 ? t("dc.overdue", { n: overdue }) : undefined)}
      </div>
      <DealTabs view={view} />

      {view === "open" ? (
        (stages ?? []).length === 0 ? (
          <EmptyState title={t("dc.noStages")}>{t("dc.noStagesBody")}</EmptyState>
        ) : (
          <>
            {rows.length === 0 && <p className="text-[12.5px] text-slate-600">{t("dc.emptyOpen")}</p>}
            <Board key={boardDeals.map((d) => d.id + d.stage_id).join()} stages={stages ?? []} deals={boardDeals} canWrite={canWrite} />
          </>
        )
      ) : rows.length === 0 ? (
        <EmptyState title={t(view === "won" ? "dc.emptyWon" : "dc.emptyLost")}>{t("dc.emptyClosedBody")}</EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 bg-white">
          {rows.map((d) => {
            const at = view === "won" ? d.won_at : d.lost_at;
            return (
              <li key={d.id}>
                <Link href={`/app/deals/${d.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-[12.5px] hover:bg-slate-50">
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-900">{d.name}</span>
                  {contactName(d.contact_id) && <span className="truncate text-slate-500">{contactName(d.contact_id)}</span>}
                  {view === "lost" && d.lost_reason && <span className="w-full truncate text-slate-500 sm:w-auto sm:max-w-64">{d.lost_reason}</span>}
                  {d.value != null && <span className="font-mono text-slate-700">{money(Number(d.value), d.currency, locale)}</span>}
                  {at && <span className="font-mono text-[11px] text-slate-500"><LocalTime iso={at} locale={locale} style="day" /></span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </PageFrame>
  );
}
