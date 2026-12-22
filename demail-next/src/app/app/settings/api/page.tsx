import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Card } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button } from "@/components/ui/button";
import { SCOPES } from "@/lib/api/keys";
import { CreateKeyForm } from "./create-form";
import { revokeApiKey } from "./actions";
import { getLocale, getT } from "@/lib/i18n/server";
import { LocalTime } from "@/components/ui/local-time";

type Row = { id: string; name: string; prefix: string; scopes: string[]; created_at: string; last_used_at: string | null; revoked_at: string | null };

export default async function ApiSettingsPage() {
  const { supabase, org, canManage } = await getOrgContext();
  const { data } = canManage
    ? await (supabase as unknown as SupabaseClient).from("api_keys").select("id, name, prefix, scopes, created_at, last_used_at, revoked_at").eq("organization_id", org.id).order("created_at", { ascending: false })
    : { data: [] };
  const rows = (data ?? []) as Row[];
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card className="flex flex-col gap-2 text-sm">
        <p className="font-medium text-slate-900">{t("ak.forDevs")}</p>
        <p>
          {t("ak.intro1")} <code>Authorization: Bearer &lt;key&gt;</code> {t("ak.intro2")} <code>/api/v1</code>. {t("ak.intro3")} <code>/api/v1/openapi.json</code>. {t("ak.intro4")}
        </p>
        {!canManage && <p className="text-slate-600">{t("ak.role")}</p>}
      </Card>
      {canManage && (
        <Card className="flex flex-col gap-3 text-sm">
          <h2 className="text-[13px] font-semibold text-slate-900">{t("ak.keys")}</h2>
          {rows.length === 0 && <p className="text-slate-500">{t("ak.none")}</p>}
          <ul className="flex flex-col gap-2">
            {rows.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-3 py-2">
                <span className="font-medium">{k.name}</span>
                <code className="text-slate-500">{k.prefix}_…</code>
                <span className="text-slate-500">{k.scopes.join(", ")}</span>
                <span className="text-slate-500">{k.last_used_at ? <>{t("ak.lastUsed")} <LocalTime iso={k.last_used_at} locale={locale} /></> : t("ak.never")}</span>
                {k.revoked_at ? (
                  <span className="ml-auto text-amber-700">{t("ak.revoked")}</span>
                ) : (
                  <ConfirmRemove action={revokeApiKey.bind(null, k.id)} className="ml-auto" label={t("ak.revoke")} warning={t("ak.revokeSure")} confirm={t("ak.revokeYes")} />
                )}
              </li>
            ))}
          </ul>
          <CreateKeyForm scopes={SCOPES} />
        </Card>
      )}
    </div>
  );
}
