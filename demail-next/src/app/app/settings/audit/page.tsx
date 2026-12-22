import { LocalTime } from "@/components/ui/local-time";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { saveRetention } from "./actions";

const PAGE = 50;
const ACTIONS = [
  "member.invited", "member.role_changed", "mailbox.added", "mailbox.removed", "campaign.launched", "campaign.paused",
  "ai_key.set", "ai_key.removed", "domain.added", "domain.checked", "domain.removed", "placement_test.started", "portal_domain.added",
  "portal_domain.removed", "crm.connected", "crm.disconnected", "security.settings_changed", "workspace.exported", "workspace.imported",
  "migration.connected", "migration.started", "migration.canceled",
  "slack.connected", "slack.changed", "slack.disconnected",
];

// The cursor is the created_at and id of the last row shown; an invalid one is ignored and starts from the newest.
function parseCursor(raw: string | undefined) {
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})?)_([0-9a-f-]{36})$/i.exec(raw ?? "");
  return m && !Number.isNaN(Date.parse(m[1])) ? { at: m[1], id: m[2] } : null;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; before?: string }> }) {
  const { supabase, org, role, canManage } = await getOrgContext();
  if (!canManage) redirect("/app");
  const t = await getT();
  const q = await searchParams;
  const action = ACTIONS.includes(q.action ?? "") ? q.action : undefined;
  const cursor = parseCursor(q.before);
  let query = supabase
    .from("audit_events")
    .select("id, actor, action, target_type, target_id, metadata, ip_prefix, created_at")
    .eq("organization_id", org.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE + 1);
  if (action) query = query.eq("action", action);
  if (cursor) query = query.or(`created_at.lt.${cursor.at},and(created_at.eq.${cursor.at},id.lt.${cursor.id})`);
  const [{ data }, { data: settings }] = await Promise.all([
    query,
    supabase.from("workspace_security").select("audit_retention_days").eq("organization_id", org.id).maybeSingle(),
  ]);
  const rows = (data ?? []).slice(0, PAGE);
  const last = rows[rows.length - 1];
  const next = (data ?? []).length > PAGE && last ? `${last.created_at}_${last.id}` : null;
  const href = (before: string) => `/app/settings/audit?${new URLSearchParams({ ...(action ? { action } : {}), before }).toString()}`;
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <p className="text-sm text-slate-600">{t("au.intro")}</p>
      <form className="flex items-end gap-2">
        <Field label={t("au.filter")}>
          <Select name="action" defaultValue={action ?? ""}>
            <option value="">{t("au.all")}</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {tLabel(t, "aa", a)}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" variant="secondary">
          {t("au.apply")}
        </Button>
      </form>
      <Card>
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">{t("au.empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="pb-2">{t("au.when")}</th>
                  <th className="pb-2">{t("au.actor")}</th>
                  <th className="pb-2">{t("au.filter")}</th>
                  <th className="pb-2">{t("au.target")}</th>
                  <th className="pb-2">{t("au.network")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-slate-100 align-top">
                    <td className="py-2 whitespace-nowrap"><LocalTime iso={new Date(r.created_at).toISOString()} /></td>
                    <td className="py-2 font-mono text-xs">{r.actor ?? t("au.system")}</td>
                    <td className="py-2">{tLabel(t, "aa", r.action)}</td>
                    <td className="py-2 text-xs text-slate-600">
                      {[r.target_type, r.target_id, ...Object.entries((r.metadata ?? {}) as Record<string, unknown>).map(([k, v]) => `${k}: ${String(v)}`)].filter(Boolean).join(", ")}
                    </td>
                    <td className="py-2 font-mono text-xs">{r.ip_prefix ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {next && (
          <a href={href(next)} className="mt-3 inline-block text-sm text-sky-700 hover:underline">
            {t("au.older")}
          </a>
        )}
      </Card>
      {role === "owner" && (
        <Card>
          <form action={saveRetention} className="flex items-end gap-2">
            <Field label={t("au.retention")}>
              <Input name="days" type="number" min={30} max={3650} defaultValue={settings?.audit_retention_days ?? 365} required />
            </Field>
            <Button type="submit" variant="secondary">
              {t("au.save")}
            </Button>
          </form>
          <p className="mt-2 text-xs text-slate-500">{t("au.retentionHelp")}</p>
        </Card>
      )}
    </div>
  );
}
