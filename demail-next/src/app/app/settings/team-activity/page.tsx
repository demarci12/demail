import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { createAdminClient } from "@/lib/supabase/admin";
import { getLeaderboardData } from "@/lib/reports/data";
import { setLeaderboardAll } from "./actions";

export default async function TeamActivityPage() {
  const { org, canManage, role } = await getOrgContext();
  const admin = createAdminClient();

  const { data: settings } = await (admin as unknown as SupabaseClient)
    .from("workspace_reports_settings")
    .select("leaderboard_all")
    .eq("organization_id", org.id)
    .maybeSingle();

  const leaderboardAll = settings?.leaderboard_all ?? false;
  const canSee = canManage || leaderboardAll;

  const members = canSee ? await getLeaderboardData(admin, org.id) : [];

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="Team activity" />

      {canManage && (
        <Card className="flex items-center justify-between gap-3 text-sm">
          <div>
            <p className="font-medium">Visible to all members</p>
            <p className="text-slate-500">Off by default; only owners and admins can see it.</p>
          </div>
          <form action={setLeaderboardAll.bind(null, !leaderboardAll)}>
            <Button type="submit" variant="secondary">
              {leaderboardAll ? "Turn off" : "Turn on"}
            </Button>
          </form>
        </Card>
      )}

      {!canSee && (
        <Card className="text-sm text-slate-600">Only owners and admins can see team activity.</Card>
      )}

      {canSee && (
        <Card className="flex flex-col gap-3">
          <p className="text-xs text-slate-500">Past 30 days. Sent counts mailbox sends; replies counts threads with an inbound reply.</p>
          {members.length === 0 ? (
            <p className="text-sm text-slate-500">No data yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="pb-2">Member</th>
                  <th className="pb-2 text-right">Sent</th>
                  <th className="pb-2 text-right">Reply threads</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.userId} className="border-t border-slate-100">
                    <td className="py-2 font-mono text-xs">{m.email}</td>
                    <td className="py-2 text-right">{m.sent30.toLocaleString()}</td>
                    <td className="py-2 text-right">{m.replied30.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}
