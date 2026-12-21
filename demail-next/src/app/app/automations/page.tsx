import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Bell, ChevronRight, Plus, Zap } from "lucide-react";
import { Alert, PageStrip, SectionLabel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { TRIGGER_KEYS } from "@/lib/automations/labels";
import { LocalTime } from "@/components/ui/local-time";
import { TRIGGER_TYPES } from "@/lib/automations/graph";
import { getLocale, getT } from "@/lib/i18n/server";
import { createAutomation } from "./actions";

export default async function AutomationsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const { supabase, org, canWrite } = await getOrgContext();
  const db = supabase as unknown as SupabaseClient;
  const [{ data: list }, { data: notices }] = await Promise.all([
    db.from("automations").select("id, name, enabled, trigger_type").eq("organization_id", org.id).order("created_at", { ascending: false }),
    db.from("automation_notices").select("id, message, created_at").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(10),
  ]);
  const rows = (list ?? []) as { id: string; name: string; enabled: boolean; trigger_type: keyof typeof TRIGGER_KEYS }[];
  const on = rows.filter((a) => a.enabled).length;
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("nav.automations")}>
        <span className="tabular-nums">{t("aup.count", { total: rows.length, on })}</span>
      </PageStrip>
      {error && <div className="px-4 pt-3 sm:px-6 lg:px-8"><Alert>{error}</Alert></div>}
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/60 px-4 py-4 sm:px-6 lg:px-8">
        <p className="max-w-3xl text-[12px] text-slate-500">{t("auto.intro")}</p>
        {canWrite ? (
          <form action={createAutomation} className="grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label={t("auto.name")}>
              <Input name="name" maxLength={100} required />
            </Field>
            <Field label={t("aup.when")}>
              <Select name="trigger" defaultValue="contact_created">
                {TRIGGER_TYPES.map((x) => <option key={x} value={x}>{t(TRIGGER_KEYS[x])}</option>)}
              </Select>
            </Field>
            <Button type="submit">
              <Plus aria-hidden="true" className="size-4" />
              {t("auto.create")}
            </Button>
          </form>
        ) : (
          <p className="text-[13px] text-slate-500">{t("aup.readOnly")}</p>
        )}
      </div>
      <ul>
        {rows.map((a) => (
          <li key={a.id} className="border-b border-slate-100">
            <Link href={`/app/automations/${a.id}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:px-6 lg:px-8">
              <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-md border ${a.enabled ? "border-sky-200 bg-sky-50 text-sky-700" : "border-slate-200 bg-white text-slate-400"}`}>
                <Zap className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-900 group-hover:text-sky-700">{a.name}</span>
                <span className="block truncate text-[12px] text-slate-500">{t("aup.whenRow", { trigger: t(TRIGGER_KEYS[a.trigger_type]) })}</span>
              </span>
              <span className={`inline-flex items-center gap-1.5 text-[10px] font-medium tracking-[0.1em] uppercase ${a.enabled ? "text-emerald-700" : "text-slate-500"}`}>
                <span aria-hidden="true" className={`size-1.5 rounded-full ${a.enabled ? "animate-pulse bg-emerald-500" : "bg-slate-300"}`} />
                {a.enabled ? t("aup.on") : t("aup.off")}
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-slate-300 group-hover:text-slate-500" />
            </Link>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-4 py-12 text-center sm:px-6 lg:px-8">
            <Zap aria-hidden="true" className="mx-auto mb-2 size-6 text-slate-300" />
            <p className="text-[13px] text-slate-500">{t("auto.empty")}</p>
            <p className="mt-1 text-[13px] text-slate-500">{t("auto.example")}</p>
          </li>
        )}
      </ul>
      {(notices ?? []).length > 0 && (
        <section className="flex flex-col gap-2 px-4 py-5 sm:px-6 lg:px-8">
          <SectionLabel>{t("aup.notices")}</SectionLabel>
          <ul className="flex max-w-3xl flex-col divide-y divide-slate-100 rounded-lg border border-slate-200">
            {(notices ?? []).map((n: { id: string; message: string; created_at: string }) => (
              <li key={n.id} className="flex items-start gap-3 px-3 py-2 text-[13px]">
                <Bell aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
                <span className="min-w-0 flex-1">{n.message}</span>
                <span className="shrink-0 font-mono text-[11px] text-slate-500"><LocalTime iso={n.created_at} locale={locale} /></span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
