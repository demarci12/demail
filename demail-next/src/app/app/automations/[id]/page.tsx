import { notFound } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { GitBranch, Play, Plus, Power, Trash2, Zap } from "lucide-react";
import { Alert, PageStrip, SectionLabel } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { INTENT_VALUES, parseGraph, type Graph, type Node } from "@/lib/automations/graph";
import { describeNode, nodeInitial, TRIGGER_KEYS } from "@/lib/automations/labels";
import { getLocale, getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { LocalTime } from "@/components/ui/local-time";
import type { Slot } from "@/lib/automations/edit";
import { addStep, deleteAutomation, deleteStep, editStep, saveSettings, toggleAutomation } from "../actions";
import { HookBox } from "../hook-box";
import { StepForm } from "../step-form";

type Opt = { id: string; name: string };
type Run = { id: string; contact_id: string; status: string; error: string | null; created_at: string; log: { node: string; note: string }[] };

export default async function AutomationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { id } = await params;
  const { error, msg } = await searchParams;
  const [tr, locale] = await Promise.all([getT(), getLocale()]);
  const { supabase, org, canWrite } = await getOrgContext();
  const db = supabase as unknown as SupabaseClient;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: a } = await db.from("automations").select("id, name, enabled, trigger_type, graph, max_runs_per_contact_per_day").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!a) notFound();
  const [labels, campaigns, forms, runs] = await Promise.all([
    db.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    db.from("campaigns").select("id, name").eq("organization_id", org.id).order("name"),
    db.from("forms").select("id, name").eq("organization_id", org.id).order("name"),
    db.from("automation_runs").select("id, contact_id, status, error, created_at, log").eq("automation_id", id).eq("organization_id", org.id).order("created_at", { ascending: false }).limit(30),
  ]);
  const L = (labels.data ?? []) as Opt[];
  const C = (campaigns.data ?? []) as Opt[];
  const F = (forms.data ?? []) as Opt[];
  const R = (runs.data ?? []) as Run[];
  const { data: contacts } = R.length ? await db.from("contacts").select("id, email").eq("organization_id", org.id).in("id", [...new Set(R.map((r) => r.contact_id))]) : { data: [] };
  const email = new Map(((contacts ?? []) as { id: string; email: string }[]).map((c) => [c.id, c.email]));
  const parsed = parseGraph(a.graph);
  if (!parsed.ok) return <Alert>{tr("aup.badGraph")}</Alert>;
  const graph: Graph = parsed.graph;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const names = new Map<string, string>([...L, ...C].map((o) => [o.id, o.name]));
  const nameOf = (_k: "label" | "campaign", i: string) => names.get(i) ?? tr("aup.deleted");
  const bound = (slot: Slot) => addStep.bind(null, id, slot);
  const t = graph.trigger;
  const filterOptions = (list: Opt[]) => list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>);

  function AddSlot({ slot, label }: { slot: Slot; label: string }) {
    if (!canWrite) return null;
    return (
      <details className="group/add">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-white px-2.5 py-1.5 text-[12px] text-slate-600 hover:border-sky-300 hover:text-sky-700 [&::-webkit-details-marker]:hidden">
          <Plus aria-hidden="true" className="size-3.5" />
          {label}
        </summary>
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
          <StepForm action={bound(slot)} labels={L} campaigns={C} submitLabel={tr("aup.addStep")} />
        </div>
      </details>
    );
  }

  function Flow({ nodeId, from, depth }: { nodeId: string | null; from: Slot; depth: number }) {
    const n: Node | undefined = nodeId ? byId.get(nodeId) : undefined;
    if (!n || depth > 40) return <AddSlot slot={from} label={tr("aup.addAStep")} />;
    const slotNext: Slot = { from: n.id, branch: "next" };
    return (
      <div className="flex flex-col gap-2 border-l-2 border-slate-200 pl-3">
        <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
          <div className="flex items-start justify-between gap-3 text-[13px]">
            <span className="flex min-w-0 items-start gap-2.5">
              <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-md ${n.kind === "condition" ? "bg-amber-50 text-amber-700" : "bg-sky-50 text-sky-700"}`}>
                {n.kind === "condition" ? <GitBranch className="size-3.5" /> : <Zap className="size-3.5" />}
              </span>
              <span className="min-w-0 pt-1 text-slate-900">{describeNode(n, nameOf, tr)}</span>
            </span>
            {canWrite && n.kind === "condition" && (n.yes || n.no) ? (
              <ConfirmRemove floating variant="ghost" action={deleteStep.bind(null, id, n.id)}
                label={<><Trash2 aria-hidden="true" className="size-3.5" /><span className="sr-only">{tr("aup.remove")}</span></>}
                warning={tr("aup.conditionSure")} confirm={tr("aup.conditionYes")} />
            ) : canWrite && (
              <form action={deleteStep.bind(null, id, n.id)}>
                <button className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" type="submit" title={tr("aup.remove")}>
                  <Trash2 aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">{tr("aup.remove")}</span>
                </button>
              </form>
            )}
          </div>
          {canWrite && (
            <details className="mt-2 pl-9.5">
              <summary className="cursor-pointer text-[12px] text-sky-700">{tr("aup.edit")}</summary>
              <div className="mt-2">
                <StepForm action={editStep.bind(null, id, n.id)} labels={L} campaigns={C} initial={nodeInitial(n)} submitLabel={tr("aup.saveStep")} />
              </div>
            </details>
          )}
        </div>
        {n.kind === "condition" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 border-l-2 border-emerald-300 pl-3">
              <span className="text-[10px] font-medium tracking-[0.14em] text-emerald-700 uppercase">{tr("aup.yes")}</span>
              <Flow nodeId={n.yes} from={{ from: n.id, branch: "yes" }} depth={depth + 1} />
            </div>
            <div className="flex flex-col gap-2 border-l-2 border-slate-300 pl-3">
              <span className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{tr("aup.no")}</span>
              <Flow nodeId={n.no} from={{ from: n.id, branch: "no" }} depth={depth + 1} />
            </div>
          </div>
        ) : (
          <Flow nodeId={n.next} from={slotNext} depth={depth + 1} />
        )}
      </div>
    );
  }

  const box = "flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4";
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip
        label={tr("aup.one")}
        back={{ href: "/app/automations", text: tr("nav.automations") }}
        actions={canWrite ? (
          <>
            <form action={toggleAutomation.bind(null, id, !a.enabled)}>
              <Button type="submit" variant={a.enabled ? "secondary" : "primary"}>
                <Power aria-hidden="true" className="size-3.5" />
                {a.enabled ? tr("whk.turnOff") : tr("whk.turnOn")}
              </Button>
            </form>
            <ConfirmRemove floating variant="ghost" action={deleteAutomation.bind(null, id)} label={<><Trash2 aria-hidden="true" className="size-3.5" />{tr("aup.delete")}</>}
              warning={tr("aup.deleteSure")} confirm={tr("aup.deleteYes")} />
          </>
        ) : undefined}
      >
        <span className="inline-flex items-center gap-2">
          <span className="font-medium text-slate-900">{a.name}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-px text-[10px] font-medium tracking-[0.1em] uppercase ${a.enabled ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
            <span aria-hidden="true" className={`size-1.5 rounded-full ${a.enabled ? "bg-emerald-500" : "bg-slate-300"}`} />
            {a.enabled ? tr("aup.on") : tr("aup.off")}
          </span>
        </span>
      </PageStrip>
      {(error || msg) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {error && <Alert>{error}</Alert>}
          {msg && <Alert tone="info">{msg}</Alert>}
        </div>
      )}
      <div className="grid gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-8">
        <div className="flex min-w-0 flex-col gap-3">
          <SectionLabel>{tr("aup.flow")}</SectionLabel>
          <div className="rounded-xl border border-slate-200 bg-[var(--sidebar)] bg-[radial-gradient(circle,#e2e8f0_1px,transparent_1px)] bg-[size:16px_16px] p-4">
            <div className="mb-2 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-white p-3 text-[13px] shadow-xs">
              <span aria-hidden="true" className="grid size-7 place-items-center rounded-md bg-emerald-50 text-emerald-700"><Play className="size-3.5" /></span>
              <span><span className="text-slate-500">{tr("aup.when")}</span> <span className="font-medium text-slate-900">{tr(TRIGGER_KEYS[t.type])}</span></span>
            </div>
            <Flow nodeId={graph.start} from={{ from: "start" }} depth={0} />
          </div>
        </div>
        <aside className="flex flex-col gap-4">
          <div className={`${box} text-[13px]`}>
            <SectionLabel>{tr("aup.settings")}</SectionLabel>
        {canWrite && (
          <form action={saveSettings.bind(null, id)} className="flex flex-col gap-2">
            <Field label={tr("auto.name")}>
              <Input name="name" defaultValue={a.name} maxLength={100} required />
            </Field>
            <Field label={tr("aup.maxRuns")}>
              <Input name="max_runs" type="number" min={1} max={50} defaultValue={a.max_runs_per_contact_per_day} />
            </Field>
            {t.type === "label_added" && (
              <Field label={tr("aup.onlyLabel")}>
                <Select name="label_id" defaultValue={t.label_id ?? ""}>
                  <option value="">{tr("aup.anyLabel")}</option>
                  {filterOptions(L)}
                </Select>
              </Field>
            )}
            {t.type === "form_submitted" && (
              <Field label={tr("aup.onlyForm")}>
                <Select name="form_id" defaultValue={t.form_id ?? ""}>
                  <option value="">{tr("aup.anyForm")}</option>
                  {filterOptions(F)}
                </Select>
              </Field>
            )}
            {(t.type === "reply_received" || t.type === "email_opened" || t.type === "link_clicked" || t.type === "campaign_completed") && (
              <Field label={tr("aup.onlyCampaign")}>
                <Select name="campaign_id" defaultValue={t.campaign_id ?? ""}>
                  <option value="">{tr("af.anyCampaign")}</option>
                  {filterOptions(C)}
                </Select>
              </Field>
            )}
            {t.type === "reply_received" && (
              <Field label={tr("aup.onlyIntent")}>
                <Select name="intent" defaultValue={t.intent ?? ""}>
                  <option value="">{tr("aup.anyReply")}</option>
                  {INTENT_VALUES.map((i) => (
                    <option key={i} value={i}>
                      {tLabel(tr, "ru.intent", i)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <div>
              <Button type="submit" variant="secondary">
                {tr("aup.saveSettings")}
              </Button>
            </div>
          </form>
        )}
        {canWrite && t.type === "inbound_webhook" && <HookBox id={id} />}
          </div>
          <div className={`${box} text-[13px]`}>
            <SectionLabel>{tr("aup.history")}</SectionLabel>
        {R.length === 0 && <p className="text-[12px] text-slate-500">{tr("aup.noRuns")}</p>}
        <ul className="-mx-1 flex flex-col">
          {R.map((r) => (
            <li key={r.id} className="border-b border-slate-100 px-1 py-2 last:border-0">
              <div className="flex items-start gap-2">
                <span aria-hidden="true" className={`mt-1.5 size-1.5 shrink-0 rounded-full ${r.status === "failed" || r.error ? "bg-red-500" : r.status === "done" || r.status === "completed" ? "bg-emerald-500" : "bg-slate-300"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{email.get(r.contact_id) ?? tr("aup.contactGone")}</span>
                  <span className="block text-[11px] text-slate-500">{tLabel(tr, "aup.st", r.status)}{r.error ? `: ${r.error}` : ""} · <LocalTime iso={r.created_at} locale={locale} /></span>
                </span>
              </div>
              {r.log.length > 0 && (
                <details>
                  <summary className="ml-3.5 cursor-pointer text-[11px] text-sky-700">{tr("aup.steps")}</summary>
                  <ul className="mt-1 ml-3.5 text-[11px] text-slate-600">
                    {r.log.map((l, i) => (
                      <li key={i}>{l.note}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
