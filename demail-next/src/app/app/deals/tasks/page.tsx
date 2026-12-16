import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { Alert, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { DealTabs } from "../tabs";
import { toggleTask } from "../actions";

// Every open follow-up across the workspace's deals, overdue first; done tasks from the last two weeks stay below.
export default async function DealTasks({ searchParams }: { searchParams: Promise<{ msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - 14);
  const since = cutoff.toISOString();
  const [{ data: open, error }, { data: done }] = await Promise.all([
    supabase.from("deal_tasks").select("id, title, due_at, done_at, deal_id").eq("organization_id", org.id).is("done_at", null)
      .order("due_at", { ascending: true, nullsFirst: false }).order("created_at").limit(500),
    supabase.from("deal_tasks").select("id, title, due_at, done_at, deal_id").eq("organization_id", org.id).gte("done_at", since)
      .order("done_at", { ascending: false }).limit(50),
  ]);
  const dealIds = [...new Set([...(open ?? []), ...(done ?? [])].map((x) => x.deal_id))];
  const dealNames = new Map<string, string>();
  for (let i = 0; i < dealIds.length; i += 200) {
    const { data } = await supabase.from("deals").select("id, name").eq("organization_id", org.id).in("id", dealIds.slice(i, i + 200));
    for (const d of data ?? []) dealNames.set(d.id, d.name);
  }
  const missing = error?.code === "42P01" || error?.code === "PGRST205";
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const dateFmt = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const groups = [
    { key: "overdue", label: t("dc.groupOverdue"), rows: (open ?? []).filter((x) => x.due_at && x.due_at < now && x.due_at.slice(0, 10) < today) },
    { key: "today", label: t("dc.groupToday"), rows: (open ?? []).filter((x) => x.due_at && x.due_at.slice(0, 10) === today) },
    { key: "later", label: t("dc.groupLater"), rows: (open ?? []).filter((x) => x.due_at && x.due_at.slice(0, 10) > today) },
    { key: "none", label: t("dc.groupNoDate"), rows: (open ?? []).filter((x) => !x.due_at) },
    { key: "done", label: t("dc.groupDone"), rows: done ?? [] },
  ].filter((g) => g.rows.length > 0);

  return (
    <PageFrame label={t("dc.title")} meta={t("dc.tabTasks")}>
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      {sp.error && <Alert>{sp.error}</Alert>}
      {missing && <Alert tone="info">{t("dc.migration")}</Alert>}
      <DealTabs view="tasks" />
      {!missing && groups.length === 0 && <EmptyState title={t("dc.noTasksAll")}>{t("dc.noTasksAllBody")}</EmptyState>}
      {groups.map((g) => (
        <section key={g.key} className="flex flex-col gap-2">
          <SectionLabel>{g.label} · {g.rows.length}</SectionLabel>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 bg-white">
            {g.rows.map((x) => (
              <li key={x.id} className="flex items-center gap-2 px-2 py-1.5 text-[12.5px]">
                <form action={toggleTask.bind(null, x.id, "/app/deals/tasks")}>
                  <button type="submit" disabled={!canWrite} title={x.done_at ? t("dc.taskReopen") : t("dc.taskDone")} className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-emerald-600 disabled:pointer-events-none">
                    {x.done_at ? <CheckCircle2 aria-hidden="true" className="size-4 text-emerald-600" /> : <Circle aria-hidden="true" className="size-4" />}
                    <span className="sr-only">{x.done_at ? t("dc.taskReopen") : t("dc.taskDone")}</span>
                  </button>
                </form>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`[overflow-wrap:anywhere] ${x.done_at ? "text-slate-400 line-through" : "text-slate-800"}`}>{x.title}</span>
                  <Link href={`/app/deals/${x.deal_id}`} className="truncate text-[11.5px] text-sky-700 hover:underline">{dealNames.get(x.deal_id)}</Link>
                </span>
                {x.due_at && <time dateTime={x.due_at} className={`font-mono text-[11px] ${g.key === "overdue" ? "text-red-700" : "text-slate-500"}`}>{dateFmt.format(new Date(x.due_at))}</time>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </PageFrame>
  );
}
