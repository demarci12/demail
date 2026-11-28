import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SCOPES } from "@/lib/api/keys";
import { CreateKeyForm } from "./create-form";
import { revokeApiKey } from "./actions";

type Row = { id: string; name: string; prefix: string; scopes: string[]; created_at: string; last_used_at: string | null; revoked_at: string | null };

export default async function ApiSettingsPage() {
  const { supabase, org, canManage } = await getOrgContext();
  const { data } = canManage
    ? await (supabase as unknown as SupabaseClient).from("api_keys").select("id, name, prefix, scopes, created_at, last_used_at, revoked_at").eq("organization_id", org.id).order("created_at", { ascending: false })
    : { data: [] };
  const rows = (data ?? []) as Row[];
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title="API" />
      <Card className="flex flex-col gap-2 text-sm">
        <p>
          Send a key as <code>Authorization: Bearer &lt;key&gt;</code> to <code>/api/v1</code>. The OpenAPI document is at <code>/api/v1/openapi.json</code>. Each key reaches only this workspace.
        </p>
        {!canManage && <p className="text-slate-600">Only owners and admins can manage API keys.</p>}
      </Card>
      {canManage && (
        <Card className="flex flex-col gap-3 text-sm">
          <h2 className="font-medium">Keys</h2>
          {rows.length === 0 && <p className="text-slate-500">No keys yet.</p>}
          <ul className="flex flex-col gap-2">
            {rows.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-2 rounded border border-slate-200 px-3 py-2">
                <span className="font-medium">{k.name}</span>
                <code className="text-slate-500">{k.prefix}_…</code>
                <span className="text-slate-500">{k.scopes.join(", ")}</span>
                <span className="text-slate-500">{k.last_used_at ? `last used ${new Date(k.last_used_at).toISOString().slice(0, 16).replace("T", " ")} UTC` : "never used"}</span>
                {k.revoked_at ? (
                  <span className="ml-auto text-amber-700">revoked</span>
                ) : (
                  <form action={revokeApiKey.bind(null, k.id)} className="ml-auto">
                    <Button type="submit" variant="danger">
                      Revoke
                    </Button>
                  </form>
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
