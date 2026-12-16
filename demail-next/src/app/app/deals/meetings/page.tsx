import Link from "next/link";
import { CalendarPlus, Video } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { STATUS_KEY, STATUS_TONE, isOpen } from "@/lib/meetings";
import type { MeetingStatus } from "@/lib/database.types";
import { Alert, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { DealTabs } from "../tabs";
import { setMeetingStatus } from "./actions";

type Row = { id: string; title: string; starts_at: string; status: MeetingStatus; invitee_email: string | null; invitee_name: string | null; join_url: string | null; deal_id: string | null };

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const now = new Date();
  const since = new Date(now); since.setUTCDate(since.getUTCDate() - 30);
  const until = new Date(now); until.setUTCDate(until.getUTCDate() + 90);
  const { data, error } = await supabase.from("meetings")
    .select("id, title, starts_at, status, invitee_email, invitee_name, join_url, deal_id")
    .eq("organization_id", org.id).gte("starts_at", since.toISOString()).lte("starts_at", until.toISOString())
    .order("starts_at", { ascending: true }).limit(500);
  const missing = error?.code === "42P01" || error?.code === "PGRST205";
  const rows = (data ?? []) as Row[];
  const iso = now.toISOString();
  const weekAhead = new Date(now); weekAhead.setUTCDate(weekAhead.getUTCDate() + 7);
  const upcoming = rows.filter((m) => isOpen(m.status) && m.starts_at >= iso);
  const needsOutcome = rows.filter((m) => isOpen(m.status) && m.starts_at < iso).reverse();
  const past = rows.filter((m) => !isOpen(m.status)).reverse();
  const held = past.filter((m) => m.status === "completed").length;
  const noShow = past.filter((m) => m.status === "no_show").length;
  const thisWeek = upcoming.filter((m) => m.starts_at < weekAhead.toISOString()).length;
  const kpi = "flex flex-col gap-0.5 rounded-md border border-slate-200 bg-white px-3 py-2";

  const list = (items: Row[], outcome = false) => (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 bg-white">
      {items.map((m) => (
        <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[12.5px]">
          <span className="w-32 shrink-0 font-mono text-[11.5px] text-slate-500"><LocalTime iso={m.starts_at} locale={locale} /></span>
          <Link href={`/app/deals/meetings/${m.id}`} className="min-w-0 flex-1 truncate font-medium text-slate-900 hover:underline">
            {m.title}
            {(m.invitee_name || m.invitee_email) && <span className="font-normal text-slate-500"> · {m.invitee_name || m.invitee_email}</span>}
          </Link>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_TONE[m.status]}`}>{t(STATUS_KEY[m.status])}</span>
          {m.join_url && isOpen(m.status) && (
            <a href={m.join_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-700 hover:underline"><Video aria-hidden="true" className="size-3.5" />{t("mt.join")}</a>
          )}
          {outcome && canWrite && (
            <span className="flex gap-1">
              <form action={setMeetingStatus.bind(null, m.id, "completed")}><input type="hidden" name="next" value="list" /><button type="submit" className="rounded border border-emerald-200 px-2 py-0.5 text-[11.5px] text-emerald-700 hover:bg-emerald-50">{t("mt.markHeld")}</button></form>
              <form action={setMeetingStatus.bind(null, m.id, "no_show")}><input type="hidden" name="next" value="list" /><button type="submit" className="rounded border border-rose-200 px-2 py-0.5 text-[11.5px] text-rose-700 hover:bg-rose-50">{t("mt.markNoShow")}</button></form>
            </span>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <PageFrame
      label={t("dc.title")}
      actions={canWrite && !missing ? <Link href="/app/deals/meetings/new" className={buttonClass("primary")}><CalendarPlus aria-hidden="true" className="size-3.5" />{t("mt.new")}</Link> : undefined}
      className="max-w-5xl"
    >
      <DealTabs view="meetings" />
      {sp.msg === "deleted" && <Alert tone="info">{t("mt.deleted")}</Alert>}
      {missing ? <Alert tone="info">{t("mt.migration")}</Alert> : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className={kpi}><span className="text-[11px] text-slate-500">{t("mt.kpiWeek")}</span><span className="font-mono text-lg text-slate-900">{thisWeek}</span></div>
            <div className={kpi}><span className="text-[11px] text-slate-500">{t("mt.kpiUpcoming")}</span><span className="font-mono text-lg text-slate-900">{upcoming.length}</span></div>
            <div className={kpi}><span className="text-[11px] text-slate-500">{t("mt.kpiHeld")}</span><span className="font-mono text-lg text-slate-900">{held}</span></div>
            <div className={kpi}><span className="text-[11px] text-slate-500">{t("mt.kpiShowRate")}</span><span className="font-mono text-lg text-slate-900">{held + noShow > 0 ? `${Math.round((held / (held + noShow)) * 100)}%` : "–"}</span></div>
          </div>
          {needsOutcome.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionLabel>{t("mt.needsOutcome")}</SectionLabel>
              <p className="text-[12px] text-slate-500">{t("mt.needsOutcomeHint")}</p>
              {list(needsOutcome, true)}
            </section>
          )}
          <section className="flex flex-col gap-2">
            <SectionLabel>{t("mt.upcoming")}</SectionLabel>
            {upcoming.length ? list(upcoming) : <EmptyState title={t("mt.emptyUpcoming")}>{t("mt.emptyUpcomingBody")}</EmptyState>}
          </section>
          {past.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionLabel>{t("mt.past")}</SectionLabel>
              {list(past)}
            </section>
          )}
        </>
      )}
    </PageFrame>
  );
}
