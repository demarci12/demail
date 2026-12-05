import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";

const campaignStatusStyle = {
  draft: "bg-slate-100 text-slate-700",
  active: "bg-emerald-100 text-emerald-800",
  paused: "bg-amber-100 text-amber-900",
  completed: "bg-sky-100 text-sky-800",
} as const;
const campaignStatuses = ["draft", "active", "paused", "completed"] as const;

export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { supabase, org, canWrite } = await getOrgContext();
  const t = await getT();
  const { status } = await searchParams;
  const selectedStatus = campaignStatuses.find((value) => value === status);
  let query = supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).order("created_at", { ascending: false });
  if (selectedStatus) query = query.eq("status", selectedStatus);
  const { data: campaigns, error } = await query;
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader
        title={t("nav.campaigns")}
        actions={
          canWrite ? (
            <Link href="/app/campaigns/new" className="rounded-md bg-sky-600 px-3 py-2 text-sm font-medium text-white hover:bg-sky-700">
              {t("cp.new")}
            </Link>
          ) : undefined
        }
      />
      <form className="flex flex-wrap items-center gap-2" method="get">
        <Select name="status" defaultValue={selectedStatus ?? ""} aria-label={t("ub.status")} className="w-44">
          <option value="">{t("ub.allStatuses")}</option>
          {campaignStatuses.map((value) => <option key={value} value={value}>{t(`st.${value}`)}</option>)}
        </Select>
        <Button type="submit" variant="secondary">{t("contacts.filter")}</Button>
      </form>
      {error ? <Alert>{t("cp.loadError")}</Alert> : <Card className="p-0">
        <ul>
          {(campaigns ?? []).map((c) => (
            <li key={c.id} className="border-b border-slate-100 last:border-0">
              <Link href={`/app/campaigns/${c.id}`} className="flex items-start justify-between gap-3 p-3 text-sm hover:bg-slate-50">
                <span className="min-w-0 break-words font-medium text-slate-900">{c.name}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${campaignStatusStyle[c.status]}`}>{t(`st.${c.status}` as MessageKey)}</span>
              </Link>
            </li>
          ))}
          {(campaigns ?? []).length === 0 && (
            <li>
              <EmptyState
                title={t(selectedStatus ? "cp.noneFiltered" : "cp.none")}
                action={
                  selectedStatus ? <Link href="/app/campaigns" className="text-sky-700">{t("ub.allStatuses")}</Link> :
                  canWrite ? <Link href="/app/campaigns/new" className="text-sky-700">
                    {t("cp.first")}
                  </Link> : undefined
                }
              >
                {!selectedStatus && t("cp.noneText")}
              </EmptyState>
            </li>
          )}
        </ul>
      </Card>}
    </div>
  );
}
