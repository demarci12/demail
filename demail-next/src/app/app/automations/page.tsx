import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { TRIGGER_LABELS } from "@/lib/automations/labels";
import { TRIGGER_TYPES } from "@/lib/automations/graph";
import { getT } from "@/lib/i18n/server";
import { createAutomation } from "./actions";

export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  const db = supabase as unknown as SupabaseClient;
  const [{ data: list }, { data: notices }] = await Promise.all([
    db.from("automations").select("id, name, enabled, trigger_type").eq("organization_id", org.id).order("created_at", { ascending: false }),
    db.from("automation_notices").select("id, message, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(10),
  ]);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("nav.automations")} />
      {error && <Alert>{error}</Alert>}
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-slate-600">{t("auto.intro")}</p>
        {canWrite ? (
          <form action={createAutomation} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label={t("auto.name")}>
              <Input name="name" maxLength={100} required />
            </Field>
            <Field label="When">
              <Select name="trigger" defaultValue="contact_created">
                {TRIGGER_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {TRIGGER_LABELS[x]}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit">{t("auto.create")}</Button>
          </form>
        ) : (
          <p className="text-sm text-slate-500">Your role can view automations but not change them.</p>
        )}
      </Card>
      <Card className="p-0">
        {(list ?? []).length === 0 ? (
          <EmptyState title={t("auto.empty")} />
        ) : (
          <ul>
            {(list ?? []).map((a: { id: string; name: string; enabled: boolean; trigger_type: keyof typeof TRIGGER_LABELS }) => (
              <li key={a.id} className="border-b border-slate-100 last:border-0">
                <Link href={`/app/automations/${a.id}`} className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-slate-50">
                  <span className="truncate">{a.name}</span>
                  <span className="flex shrink-0 items-center gap-3 text-slate-500">
                    <span>{TRIGGER_LABELS[a.trigger_type]}</span>
                    <span className={a.enabled ? "text-emerald-700" : "text-slate-400"}>{a.enabled ? "On" : "Off"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {(notices ?? []).length > 0 && (
        <Card className="flex flex-col gap-2 text-sm">
          <h2 className="font-medium">Notices from automations</h2>
          <ul className="flex flex-col gap-1">
            {(notices ?? []).map((n: { id: string; message: string; created_at: string }) => (
              <li key={n.id} className="flex justify-between gap-3">
                <span>{n.message}</span>
                <span className="shrink-0 text-slate-400">{new Date(n.created_at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
