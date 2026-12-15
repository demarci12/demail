import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/sign";
import { CreateEndpointForm } from "./create-form";
import { deleteWebhookEndpoint, toggleWebhookEndpoint } from "./actions";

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
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card className="flex flex-col gap-2 text-sm">
        <p>
          Demail posts a JSON event to your https URL. Each request carries <code>Demail-Signature: t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>, an HMAC-SHA256 of <code>&lt;t&gt;.&lt;raw body&gt;</code> with your signing secret. Failed deliveries retry up to 8 times over about 2 days.
        </p>
        {!canManage && <p className="text-slate-600">Only owners and admins can manage webhooks.</p>}
      </Card>
      {canManage && (
        <>
          <Card className="flex flex-col gap-3 text-sm">
            <h2 className="text-[13px] font-semibold text-slate-900">Endpoints</h2>
            {eps.length === 0 && <p className="text-slate-500">No endpoints yet.</p>}
            <ul className="flex flex-col gap-2">
              {eps.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-3 py-2">
                  <span className="break-all font-medium">{e.url}</span>
                  <span className="text-slate-500">{e.events.join(", ")}</span>
                  {!e.enabled && <span className="text-amber-700">off</span>}
                  <span className="ml-auto flex gap-1">
                    <form action={toggleWebhookEndpoint.bind(null, e.id, !e.enabled)}>
                      <Button type="submit" variant="secondary">
                        {e.enabled ? "Turn off" : "Turn on"}
                      </Button>
                    </form>
                    <form action={deleteWebhookEndpoint.bind(null, e.id)}>
                      <Button type="submit" variant="danger">
                        Remove
                      </Button>
                    </form>
                  </span>
                </li>
              ))}
            </ul>
            <CreateEndpointForm events={WEBHOOK_EVENTS} />
          </Card>
          <Card className="flex flex-col gap-2 text-sm">
            <h2 className="text-[13px] font-semibold text-slate-900">Recent deliveries</h2>
            {dels.length === 0 && <p className="text-slate-500">Nothing sent yet.</p>}
            <ul className="flex flex-col gap-1">
              {dels.map((d) => (
                <li key={d.id} className="flex flex-wrap gap-2">
                  <span>{d.event_type}</span>
                  <span className="text-slate-500">{d.status}, attempt {d.attempts}</span>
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
