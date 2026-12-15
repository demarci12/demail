import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { ChevronRight, Filter, Plus } from "lucide-react";
import { PageStrip } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { describeRules, readRules } from "@/lib/segments/rules";
import { getT } from "@/lib/i18n/server";

export default async function SegmentsPage() {
  const { supabase, org, canManage } = await getOrgContext();
  const t = await getT();
  const [{ data: segments }, { data: labels }, { data: campaigns }] = await Promise.all([
    supabase.from("segments").select("id, name, rules, campaign_id, live").eq("organization_id", org.id).order("name"),
    supabase.from("labels").select("id, name").eq("organization_id", org.id),
    supabase.from("campaigns").select("id, name").eq("organization_id", org.id),
  ]);
  const labelNames = new Map((labels ?? []).map((l) => [l.id, l.name]));
  const campaignNames = new Map((campaigns ?? []).map((c) => [c.id, c.name]));
  const list = segments ?? [];
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip
        label={t("nav.segments")}
        actions={canManage ? (
          <Link href="/app/segments/new" className={buttonClass("primary")}>
            <Plus aria-hidden="true" className="size-4" />
            {t("sg.new")}
          </Link>
        ) : undefined}
      >
        <span className="tabular-nums">{list.length === 1 ? t("sg.countOne") : t("sg.count", { n: list.length })}</span>
      </PageStrip>
      <ul>
        {list.map((s) => (
          <li key={s.id} className="border-b border-slate-100">
            <Link href={`/app/segments/${s.id}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:px-6 lg:px-8">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md border border-slate-200 bg-white text-slate-500 group-hover:text-sky-700">
                <Filter className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-900 group-hover:text-sky-700">{s.name}</span>
                <span className="block truncate text-[12px] text-slate-500">{describeRules(readRules(s.rules), labelNames, t)}</span>
              </span>
              {s.campaign_id && (
                <span className="hidden max-w-64 items-center gap-1.5 truncate rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 sm:inline-flex">
                  <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${s.live ? "animate-pulse bg-emerald-500" : "bg-slate-300"}`} />
                  <span className="truncate">{s.live ? t("sg.liveTo", { name: campaignNames.get(s.campaign_id) ?? t("sg.acampaign") }) : t("sg.linkedTo", { name: campaignNames.get(s.campaign_id) ?? t("sg.acampaign") })}</span>
                </span>
              )}
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-slate-300 group-hover:text-slate-500" />
            </Link>
          </li>
        ))}
        {list.length === 0 && (
          <li className="px-4 py-12 text-center sm:px-6 lg:px-8">
            <Filter aria-hidden="true" className="mx-auto mb-2 size-6 text-slate-300" />
            <p className="text-[13px] text-slate-500">{t("sg.empty")}</p>
          </li>
        )}
      </ul>
    </div>
  );
}
