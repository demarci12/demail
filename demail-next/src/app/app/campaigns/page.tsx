import { CAMPAIGN_ASSIGNMENT_FIELDS, campaignSenderHandoff, campaignSenderIssues } from "@/lib/send/provider-policy";
import { TIME_MARK } from "@/lib/time-mark";
import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { Suspense } from "react";
import { CircleCheck, FileText, Pause, Plus, Search, Sparkles, type LucideIcon } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { Alert, EmptyState } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { getLocale, getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { AdvisorFlag } from "../advisor-card";
import { placeholders } from "@/lib/copy-check";

const campaignStatuses = ["active", "paused", "draft", "completed"] as const;
type CampaignStatus = (typeof campaignStatuses)[number];

const statusStyle: Record<CampaignStatus, { text: string; icon: LucideIcon | null }> = {
  active: { text: "text-emerald-700", icon: null },
  paused: { text: "text-amber-700", icon: Pause },
  draft: { text: "text-slate-500", icon: FileText },
  completed: { text: "text-emerald-700", icon: CircleCheck },
};

// Sent and replied for one campaign, streamed per row; left out when it cannot be read.
async function CampaignFigures({ id }: { id: string }) {
  const { supabase } = await getOrgContext();
  const t = await getT();
  const { data, error } = await supabase.rpc("campaign_message_stats", { p_campaign: id });
  if (error || !data) return null;
  const sent = data.reduce((n, row) => n + Number(row.sent), 0);
  const replied = data.reduce((n, row) => n + Number(row.replied), 0);
  if (sent === 0) return null;
  return <span className="hidden shrink-0 text-[11px] text-slate-500 tabular-nums sm:inline">{t("cp.figures", { sent, replied })}</span>;
}

function href(status: string | undefined, q: string, senderOnly: boolean, page = 1) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  if (senderOnly) params.set("sender", "issues");
  if (page > 1) params.set("page", String(page));
  const s = params.toString();
  return s ? `/app/campaigns?${s}` : "/app/campaigns";
}

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string | string[]; sender?: string; page?: string }> }) {
  const { supabase, org, canWrite } = await getOrgContext();
  const t = await getT();
  const locale = await getLocale();
  const { status, q: rawQ, sender, page: rawPage } = await searchParams;
  const senderOnly = sender === "issues";
  const q = (typeof rawQ === "string" ? rawQ : "").trim().slice(0, 100);
  const selectedStatus = campaignStatuses.find((value) => value === status);
  const [{ data: campaigns, error, count: total }, security] = await Promise.all([
    supabase.from("campaigns").select("id, name, status, created_at", { count: "exact" })
      .eq("organization_id", org.id).order("created_at", { ascending: false }).order("id"),
    supabase.from("workspace_security").select("campaign_hold").eq("organization_id", org.id).maybeSingle(),
  ]);
  const all = campaigns ?? [];
  const counts = Object.fromEntries(campaignStatuses.map((s) => [s, all.filter((c) => c.status === s).length])) as Record<CampaignStatus, number>;
  const needle = q.toLowerCase();
  const matches = all.filter((c) => (!selectedStatus || c.status === selectedStatus) && (!needle || c.name.toLowerCase().includes(needle)));
  const issues = await campaignSenderIssues(matches.filter(c => c.status !== "completed").map(c => c.id),
    batch => supabase.from("campaign_mailboxes").select(CAMPAIGN_ASSIGNMENT_FIELDS, { count: "exact" })
      .eq("organization_id", org.id).in("campaign_id", batch).eq("mailboxes.status", "active"));
  const shown = senderOnly ? matches.filter(c => issues.has(c.id)) : matches;
  // Render row-level stats and inspect copy only for the current page. Keep filtering ahead of pagination.
  const pageSize = 50;
  const pages = Math.ceil(shown.length / pageSize);
  const page = typeof rawPage === "string" && /^[1-9]\d{0,5}$/.test(rawPage)
    ? Math.max(1, Math.min(Number(rawPage), pages)) : 1;
  const visible = shown.slice((page - 1) * pageSize, page * pageSize);
  const activeIds = visible.filter(c => c.status === "active").map(c => c.id);
  const idleIds = visible.filter(c => c.status === "draft" || c.status === "paused").map(c => c.id);
  const [waiting, copy] = await Promise.all([
    activeIds.length ? supabase.from("campaigns")
      .select("id, campaign_contacts!campaign_contacts_campaign_id_organization_id_fkey(id)")
      .eq("organization_id", org.id).eq("status", "active").in("id", activeIds)
      .eq("campaign_contacts.status", "active").limit(1, { referencedTable: "campaign_contacts" }) : null,
    idleIds.length ? supabase.from("campaign_steps")
      .select("campaign_id, subject, body_plain, campaign_step_variants(subject, body_plain, active)", { count: "exact" })
      .eq("organization_id", org.id).eq("type", "email").in("campaign_id", idleIds)
      .eq("campaign_step_variants.active", true) : null,
  ]);
  if (waiting?.error) console.error("campaign waiting check failed", waiting.error.code);
  const nothingLeft = new Set((waiting?.data ?? []).filter(c => c.campaign_contacts.length === 0).map(c => c.id));
  const copyIncomplete = copy && (copy.error || copy.count !== copy.data?.length);
  const blanked = new Set((copy?.data ?? []).filter(step =>
    placeholders(step.subject, step.body_plain).length ||
    step.campaign_step_variants.some(v => v.active && placeholders(v.subject, v.body_plain).length)
  ).map(step => step.campaign_id));
  const tiles = [
    { key: undefined, label: t("cp.all"), value: all.length, sub: t("cp.sub.all") },
    ...campaignStatuses.map((s) => ({ key: s, label: t(`st.${s}` as MessageKey), value: counts[s], sub: t(`cp.sub.${s}` as MessageKey) })),
  ];

  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <h1 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("nav.campaigns")}</h1>
          <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
          <span className="text-[13px] text-slate-700">{all.length === 1 ? t("cp.countOne") : t("cp.count", { n: all.length })}</span>
        </div>
        {canWrite && (
          <div className="flex items-center gap-2">
            <Link href="/app/campaigns/guided" className={buttonClass("secondary")}>
              <Sparkles aria-hidden="true" className="size-3.5" />
              {t("cp.guided")}
            </Link>
            <Link href="/app/campaigns/new" className={buttonClass("primary")}>
              <Plus aria-hidden="true" className="size-4" />
              {t("cp.new")}
            </Link>
          </div>
        )}
      </div>

      <nav aria-label={t("ub.status")} className="grid grid-cols-2 border-b border-slate-200 sm:grid-cols-5">
        {tiles.map((tile) => {
          const current = tile.key === selectedStatus;
          return (
            <Link
              key={tile.label}
              href={href(tile.key, q, senderOnly)}
              aria-current={current ? "page" : undefined}
              className={`flex flex-col gap-1 border-slate-200 px-4 py-4 transition-colors not-last:border-r max-sm:odd:border-r max-sm:not-last:border-b sm:px-5 ${current ? "bg-sky-50/60" : "hover:bg-slate-50"}`}
            >
              <span className={`flex items-center gap-1.5 text-[10px] font-medium tracking-[0.14em] uppercase ${current ? "text-sky-700" : "text-slate-500"}`}>
                {tile.label}
                {tile.key === "active" && tile.value > 0 && <span aria-hidden="true" className="size-1.5 rounded-full bg-sky-500" />}
              </span>
              <span className="text-2xl font-normal text-slate-900 tabular-nums">{tile.value}</span>
              <span className="font-mono text-[11px] text-slate-500">{tile.sub}</span>
            </Link>
          );
        })}
      </nav>

      <form method="get" role="search" className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2 sm:px-6 lg:px-8">
        {selectedStatus && <input type="hidden" name="status" value={selectedStatus} />}
        {senderOnly && <input type="hidden" name="sender" value="issues" />}
        <label className="relative w-full max-w-xs">
          <span className="sr-only">{t("cp.search")}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
          <input
            name="q"
            type="search"
            defaultValue={q}
            placeholder={t("cp.search")}
            className="h-8 w-full rounded-md border border-slate-200 bg-white pr-2.5 pl-8 text-[13px] shadow-xs placeholder:text-slate-500 hover:border-slate-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none"
          />
        </label>
        {!error && (senderOnly || issues.size > 0) && (
          <Link href={href(selectedStatus, q, !senderOnly)}
            className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100">
            {senderOnly ? t("cp.sender.clear") : t("cp.sender.filter", { n: issues.size })}
          </Link>
        )}
        <span className="hidden text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase sm:inline">
          {selectedStatus ? t(`st.${selectedStatus}` as MessageKey) : t("cp.all")} · {shown.length}
        </span>
      </form>

      {!error && (total === null || total > all.length) && (
        <Alert>{t("cp.sender.partial", { n: all.length })}</Alert>
      )}
      {(security.data?.campaign_hold || security.error) && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 sm:px-6 lg:px-8">
          <Link className="underline" href="/app/settings/security">{t(security.error ? "pc.error" : "pc.paused")}</Link>
        </div>
      )}
      {copyIncomplete && <Alert>{t("cp.copyIncomplete")}</Alert>}
      {error ? (
        <div className="p-4 sm:px-6 lg:px-8"><Alert>{t("cp.loadError")}</Alert></div>
      ) : shown.length === 0 ? (
        <EmptyState
          title={t(senderOnly ? "cp.sender.none" : q ? "cp.noneSearch" : selectedStatus ? "cp.noneFiltered" : "cp.none")}
          action={
            senderOnly || q || selectedStatus ? <Link href="/app/campaigns" className="text-sky-700 hover:underline">{t("ub.allStatuses")}</Link> :
            canWrite ? <Link href="/app/campaigns/guided" className={buttonClass("primary", "mt-1")}>{t("cp.first")}</Link> : undefined
          }
        >
          {!senderOnly && !q && !selectedStatus && t("cp.noneText")}
        </EmptyState>
      ) : (
        <ul>
          {visible.map((c) => {
            const style = statusStyle[c.status as CampaignStatus] ?? statusStyle.draft;
            const idle = nothingLeft.has(c.id);
            const issue = issues.get(c.id);
            const handoff = campaignSenderHandoff(org.id, c, issue);
            const Icon = idle ? CircleCheck : style.icon;
            return (
              <li key={c.id} className="border-b border-slate-100">
                <Link href={`/app/campaigns/${c.id}`} className="group flex min-h-11 items-center gap-3 px-4 py-2 transition-colors hover:bg-slate-50 sm:px-6 lg:px-8">
                  <span aria-hidden="true" className={`grid size-4 shrink-0 place-items-center ${style.text}`}>
                    {Icon ? <Icon className="size-4" strokeWidth={1.75} /> : <span className="size-2 animate-pulse rounded-full bg-emerald-500" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-slate-900">{c.name}</span>
                    {issue && <span className="block text-xs text-amber-800">{t(`cp.sender.${issue}`)}</span>}
                  </span>
                  {c.status === "active" && <Suspense fallback={null}><AdvisorFlag kind="campaign" id={c.id} /></Suspense>}
                  {blanked.has(c.id) && <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-px text-[11px] font-medium text-amber-800">{t("cp.blanks")}</span>}
                  {c.status !== "draft" && <Suspense fallback={null}><CampaignFigures id={c.id} /></Suspense>}
                  <span className="hidden font-mono text-[11px] text-slate-500 md:inline">{c.id.slice(0, 7)}</span>
                  <span className={`shrink-0 text-[10px] font-semibold tracking-[0.14em] uppercase ${idle ? "text-slate-600" : style.text}`}>{idle ? t("cp.nothingLeft") : t(`st.${c.status}` as MessageKey)}</span>
                  <span className="hidden w-14 shrink-0 text-right font-mono text-[11px] text-slate-500 sm:inline">
                    <LocalTime iso={c.created_at} locale={locale} style="md" hint={t("cp.created", { date: TIME_MARK })} />
                  </span>
                </Link>
                {handoff && (
                  <div className="pb-2 pl-11 pr-4 text-xs sm:pl-13 lg:pl-15">
                    <Link href={handoff.path} className="font-medium text-sky-800 underline underline-offset-2">
                      {t(`cp.sender.${handoff.action}`)}
                    </Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 && (
        <nav className="flex items-center justify-center gap-4 border-t border-slate-200 px-4 py-3 text-sm">
          {page > 1 && <Link className={buttonClass("secondary")} href={href(selectedStatus, q, senderOnly, page - 1)}>{t("contacts.prev")}</Link>}
          <span aria-current="page">{t("cp.page", { page, pages })}</span>
          {page < pages && <Link className={buttonClass("secondary")} href={href(selectedStatus, q, senderOnly, page + 1)}>{t("contacts.next")}</Link>}
        </nav>
      )}
    </div>
  );
}
