import { LocalTime, LocalTimeIn } from "@/components/ui/local-time";
import { TIME_MARK } from "@/lib/time-mark";
import { getOrgContext } from "@/lib/org";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { displayName } from "@/lib/input";
import { changeRole } from "./actions";
import { InviteForm } from "./invite-form";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";

export default async function MembersPage() {
  const { supabase, org, user, role, canManage } = await getOrgContext();
  const t = await getT();
  const [{ data: members }, { data: invites }, { data: agencyRows }] = await Promise.all([
    supabase.from("organization_members").select("user_id, role, created_at").eq("organization_id", org.id).order("created_at"),
    supabase.from("invitations").select("id, email, role, expires_at").eq("organization_id", org.id).is("accepted_at", null).gt("expires_at", new Date().toISOString()),
    org.agency_id ? supabase.rpc("workspace_agency", { p_org: org.id }) : Promise.resolve({ data: null }),
  ]);
  const agencyName = agencyRows?.[0] ? displayName(agencyRows[0].agency_name, t("mem.yourAgency")) : null;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {agencyName && <p className="text-sm text-slate-600">{t("mem.agencyStaff", { name: agencyName })}</p>}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="pb-2">{t("mem.member")}</th>
                <th className="pb-2">{t("mem.role")}</th>
              </tr>
            </thead>
            <tbody>
              {(members ?? []).map((m) => (
                <tr key={m.user_id} className="border-t border-slate-100">
                  <td className="py-2 font-mono text-xs">{m.user_id === user.id ? t("mem.you", { email: user.email ?? "" }) : m.user_id}</td>
                  <td className="py-2">
                    {canManage && m.user_id !== user.id && (m.role !== "owner" || role === "owner") ? (
                      <form action={changeRole} className="flex gap-2">
                        <input type="hidden" name="user_id" value={m.user_id} />
                        <Select name="role" defaultValue={m.role} className="w-32">
                          <option value="member">{t("role.member")}</option>
                          <option value="admin">{t("role.admin")}</option>
                          <option value="viewer">{t("role.viewer")}</option>
                          {role === "owner" && <option value="owner">{t("role.owner")}</option>}
                        </Select>
                        <Button type="submit" variant="secondary">
                          {t("cd.save")}
                        </Button>
                      </form>
                    ) : (
                      tLabel(t, "role", m.role)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {canManage && (
        <Card className="flex flex-col gap-3">
          <h2 className="text-[13px] font-semibold text-slate-900">{t("mem.invite")}</h2>
          <InviteForm />
          {(invites ?? []).length > 0 && (
            <ul className="mt-2 text-sm text-slate-600">
              {(invites ?? []).map((i) => (
                <li key={i.id}>
                  <LocalTimeIn text={t("mem.inviteLine", { email: i.email, role: tLabel(t, "role", i.role), date: TIME_MARK })} iso={new Date(i.expires_at).toISOString()} style="day" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
