import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { Card, EmptyState, PageHeader } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
export default async function CampaignsPage() {
  const { supabase, org, canWrite } = await getOrgContext();
  const t = await getT();
  const { data: campaigns } = await supabase.from("campaigns").select("id, name, status, created_at").eq("organization_id", org.id).order("created_at", { ascending: false });
  return (
    <div className="max-w-3xl">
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
      <Card className="p-0">
        <ul>
          {(campaigns ?? []).map((c) => (
            <li key={c.id} className="border-b border-slate-100 last:border-0">
              <Link href={`/app/campaigns/${c.id}`} className="flex items-center justify-between p-3 text-sm hover:bg-slate-50">
                <span>{c.name}</span>
                <span className="text-slate-500">{t(`st.${c.status}` as MessageKey)}</span>
              </Link>
            </li>
          ))}
          {(campaigns ?? []).length === 0 && (
            <li>
              <EmptyState
                title={t("cp.none")}
                action={
                  <Link href="/app/campaigns/new" className="text-sky-700">
                    {t("cp.first")}
                  </Link>
                }
              >
                {t("cp.noneText")}
              </EmptyState>
            </li>
          )}
        </ul>
      </Card>
    </div>
  );
}
