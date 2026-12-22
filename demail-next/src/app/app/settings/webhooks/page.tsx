import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/sign";
import { CreateEndpointForm } from "./create-form";
import { deleteWebhookEndpoint, toggleWebhookEndpoint } from "./actions";
import { getT } from "@/lib/i18n/server";

type Endpoint = { id: string; url: string; description: string | null; events: string[]; enabled: boolean };
type Delivery = { id: string; event_type: string; status: string; attempts: number; last_status: number | null; last_error: string | null; created_at: string };

export default async function WebhooksSettingsPage() {
  const { supabase, org, canManage } = await getOrgContext();
  const db = supabase as unknown as SupabaseClient;
  const [endpoints, deliveries] = canManage
    ? await Promise.all([
        db.from("webhook_endpoints").select("id, url, description, events, enabled").eq("organization_id", org.id).order("created_at"),
        db.from("webhook_deliveries").select("id, event_type, status, attempts, last_status, last_error, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(20),
      ])
    : [{ data: [] }, { data: [] }];
  const eps = (endpoints.data ?? []) as Endpoint[];
  const dels = (deliveries.data ?? []) as Delivery[];
  const t = await getT();
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card className="flex flex-col gap-2 text-sm">
        <p className="font-medium text-slate-900">{t("whk.forDevs")}</p>
        <p>
          {t("whk.intro1")} <code>Demail-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>{t("whk.intro2")} <code>&lt;t&gt;.&lt;raw body&gt;</code> {t("whk.intro3")}
        </p>
        {!canManage && <p className="text-slate-600">{t("whk.role")}</p>}
      </Card>
      {canManage && (
        <>
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="text-[13px] font-semibold text-slate-900">{t("whk.endpoints")}</h2>
            {eps.length === 0 && <p className="text-slate-500">{t("whk.none")}</p>}
            <ul className="flex flex-col gap-2">
              {eps.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-3 py-2">
                  <span className="break-all font-medium">{e.url}</span>
                  <span className="text-slate-500">{e.events.join(", ")}</span>
                  {!e.enabled && <span className="text-amber-700">{t("whk.off")}</span>}
                  <span className="ml-auto flex flex-wrap gap-1">
                    <form action={toggleWebhookEndpoint.bind(null, e.id, !e.enabled)}>
                      <Button type="submit" variant="secondary">
                        {e.enabled ? t("whk.turnOff") : t("whk.turnOn")}
                      </Button>
                    </form>
                    <ConfirmRemove action={deleteWebhookEndpoint.bind(null, e.id)} label={t("whk.remove")} warning={t(e.enabled ? "whk.removeSureOn" : "whk.removeSure")} confirm={t("whk.removeYes")} />
                  </span>
                </li>
              ))}
            </ul>
            <CreateEndpointForm events={WEBHOOK_EVENTS} />
          </Card>
          <Card className="flex flex-col gap-2 text-sm">
            <h2 className="text-[13px] font-semibold text-slate-900">{t("whk.recent")}</h2>
            {dels.length === 0 && <p className="text-slate-500">{t("whk.nothing")}</p>}
            <ul className="flex flex-col gap-1">
              {dels.map((d) => (
                <li key={d.id} className="flex flex-wrap gap-2">
                  <span>{d.event_type}</span>
                  <span className="text-slate-500">{t("whk.attempt", { status: d.status, n: d.attempts })}</span>
                  {d.last_error && <span className="text-amber-700">{d.last_error}</span>}
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}
