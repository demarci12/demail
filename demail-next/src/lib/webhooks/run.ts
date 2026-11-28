import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { openFor } from "@/lib/crypto/secretbox";
import { assertPublicDestination } from "./url";
import { backoffSeconds, signPayload } from "./sign";

type Claimed = { id: string; organization_id: string; endpoint_id: string; event_type: string; payload: unknown; attempts: number; created_at: string; url: string; secret_sealed: string };
const BATCH = 25;
const TIMEOUT_MS = 10_000;

async function deliver(d: Claimed): Promise<{ ok: boolean; status: number | null; error: string | null }> {
  try {
    await assertPublicDestination(d.url);
    const body = JSON.stringify({ id: d.id, type: d.event_type, created_at: d.created_at, organization_id: d.organization_id, data: d.payload });
    const t = Math.floor(Date.now() / 1000);
    const res = await fetch(d.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        "user-agent": "Demail-Webhooks/1",
        "demail-event": d.event_type,
        "demail-delivery": d.id,
        "demail-signature": signPayload(openFor("webhook-secret", d.secret_sealed), t, body),
      },
      body,
    });
    return res.status >= 200 && res.status < 300 ? { ok: true, status: res.status, error: null } : { ok: false, status: res.status, error: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, status: null, error: e instanceof Error ? e.message.slice(0, 200) : "delivery failed" };
  }
}

export async function runWebhooks() {
  const client = createAdminClient() as unknown as SupabaseClient;
  await client.rpc("purge_api_records");
  const { data, error } = await client.rpc("claim_webhook_deliveries", { p_limit: BATCH });
  if (error) throw new Error("claim failed");
  const rows = (data ?? []) as Claimed[];
  let delivered = 0;
  let retried = 0;
  let dead = 0;
  await Promise.all(
    rows.map(async (d) => {
      const r = await deliver(d);
      const wait = backoffSeconds(d.attempts);
      const patch = r.ok
        ? { status: "delivered", delivered_at: new Date().toISOString(), last_status: r.status, last_error: null }
        : wait === null
          ? { status: "dead", last_status: r.status, last_error: r.error }
          : { next_attempt_at: new Date(Date.now() + wait * 1000).toISOString(), last_status: r.status, last_error: r.error };
      await client.from("webhook_deliveries").update(patch).eq("id", d.id).eq("organization_id", d.organization_id);
      if (r.ok) delivered++;
      else if (wait === null) dead++;
      else retried++;
    }),
  );
  return { claimed: rows.length, delivered, retried, dead };
}
