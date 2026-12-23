import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { publicEnv } from "@/lib/env";
import { signReportToken } from "@/lib/reports/token";
import { deleteReportLink } from "./actions";
import { CreateReportForm } from "./create-form";

type Link = { id: string; label: string | null; scope: Record<string, unknown>; schedule: string | null; schedule_to: string | null; created_at: string };
type Campaign = { id: string; name: string };

export default async function ReportsSettingsPage() {
  const { supabase, org, canManage } = await getOrgContext();
  const db = supabase as unknown as SupabaseClient;
  const [links, campaigns] = canManage
    ? await Promise.all([
        db.from("report_links").select("id, label, scope, schedule, schedule_to, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }),
        db.from("campaigns").select("id, name").eq("organization_id", org.id).order("name"),
      ])
    : [{ data: [] }, { data: [] }];

  const rows = (links.data ?? []) as Link[];
  const cps = (campaigns.data ?? []) as Campaign[];
  const base = publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Client reports" />
      <Card className="text-sm text-slate-600">
        A report link is a public, branded page anyone with the link can view. You can optionally have Demail email it on a weekly or monthly schedule.
        {!canManage && <p className="mt-2">Only owners and admins can manage report links.</p>}
      </Card>
      {canManage && (
        <>
          <Card className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Report links</h2>
            {rows.length === 0 && <p className="text-sm text-slate-500">No report links yet.</p>}
            <ul className="flex flex-col gap-2">
              {rows.map((r) => {
                const token = signReportToken(r.id);
                const url = `${base}/reports/${token}`;
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-3 py-2 text-sm">
                    <span className="font-medium">{r.label ?? "Report"}</span>
                    {r.scope && typeof r.scope === "object" && "campaign_id" in r.scope && (
                      <span className="text-slate-500">one campaign</span>
                    )}
                    {r.schedule && <span className="text-slate-500">{r.schedule}</span>}
                    <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-xs text-sky-600 underline">
                      {url}
                    </a>
                    <form action={deleteReportLink.bind(null, r.id)} className="ml-auto">
                      <Button type="submit" variant="danger">
                        Remove
                      </Button>
                    </form>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-slate-100 pt-3">
              <h3 className="mb-3 text-sm font-medium">New report link</h3>
              <CreateReportForm campaigns={cps} />
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
