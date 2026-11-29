import Link from "next/link";
import { notFound } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { INTENT_VALUES, parseGraph, type Graph, type Node } from "@/lib/automations/graph";
import { describeNode, nodeInitial, TRIGGER_LABELS } from "@/lib/automations/labels";
import type { Slot } from "@/lib/automations/edit";
import { addStep, deleteAutomation, deleteStep, editStep, saveSettings, toggleAutomation } from "../actions";
import { HookBox } from "../hook-box";
import { StepForm } from "../step-form";

type Opt = { id: string; name: string };
type Run = { id: string; contact_id: string; status: string; error: string | null; created_at: string; log: { node: string; note: string }[] };

export default async function AutomationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { id } = await params;
  const { error, msg } = await searchParams;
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
  if (!parsed.ok) return <Alert>The saved graph could not be read.</Alert>;
  const graph: Graph = parsed.graph;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const names = new Map<string, string>([...L, ...C].map((o) => [o.id, o.name]));
  const nameOf = (_k: "label" | "campaign", i: string) => names.get(i) ?? "(deleted)";
  const bound = (slot: Slot) => addStep.bind(null, id, slot);
  const t = graph.trigger;
  const filterOptions = (list: Opt[]) => list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>);

  function AddSlot({ slot, label }: { slot: Slot; label: string }) {
    if (!canWrite) return null;
    return (
      <details className="ml-1">
        <summary className="cursor-pointer text-xs text-sky-700">+ {label}</summary>
        <div className="mt-2 rounded border border-slate-200 p-3">
          <StepForm action={bound(slot)} labels={L} campaigns={C} submitLabel="Add step" />
        </div>
      </details>
    );
  }

  function Flow({ nodeId, from, depth }: { nodeId: string | null; from: Slot; depth: number }) {
    const n: Node | undefined = nodeId ? byId.get(nodeId) : undefined;
    if (!n || depth > 40) return <AddSlot slot={from} label="Add a step" />;
    const slotNext: Slot = { from: n.id, branch: "next" };
    return (
      <div className="flex flex-col gap-2">
        <div className="rounded-md border border-slate-200 bg-white p-3">
          <div className="flex items-start justify-between gap-3 text-sm">
            <span>{describeNode(n, nameOf)}</span>
            {canWrite && (
              <form action={deleteStep.bind(null, id, n.id)}>
                <button className="text-xs text-red-600 hover:underline" type="submit">
                  Remove
                </button>
              </form>
            )}
          </div>
          {canWrite && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-sky-700">Edit</summary>
              <div className="mt-2">
                <StepForm action={editStep.bind(null, id, n.id)} labels={L} campaigns={C} initial={nodeInitial(n)} submitLabel="Save step" />
              </div>
            </details>
          )}
        </div>
        {n.kind === "condition" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 border-l-2 border-emerald-300 pl-3">
              <span className="text-xs font-medium text-emerald-700">Yes</span>
              <Flow nodeId={n.yes} from={{ from: n.id, branch: "yes" }} depth={depth + 1} />
            </div>
            <div className="flex flex-col gap-2 border-l-2 border-slate-300 pl-3">
              <span className="text-xs font-medium text-slate-600">No</span>
              <Flow nodeId={n.no} from={{ from: n.id, branch: "no" }} depth={depth + 1} />
            </div>
          </div>
        ) : (
          <Flow nodeId={n.next} from={slotNext} depth={depth + 1} />
        )}
      </div>
    );
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        title={a.name}
        actions={
          <>
            <Link href="/app/automations" className="text-sm text-slate-600 hover:underline">
              All automations
            </Link>
            {canWrite && (
              <form action={toggleAutomation.bind(null, id, !a.enabled)}>
                <Button type="submit" variant={a.enabled ? "secondary" : "primary"}>
                  {a.enabled ? "Turn off" : "Turn on"}
                </Button>
              </form>
            )}
          </>
        }
      />
      {error && <Alert>{error}</Alert>}
      {msg && <Alert tone="info">{msg}</Alert>}
      <Card className="flex flex-col gap-3 text-sm">
        <p>
          <span className="font-medium">{a.enabled ? "On" : "Off"}.</span> Starts when: {TRIGGER_LABELS[t.type]}.
        </p>
        {canWrite && (
          <form action={saveSettings.bind(null, id)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="Name">
              <Input name="name" defaultValue={a.name} maxLength={100} required />
            </Field>
            <Field label="Runs per contact per day (loop guard)">
              <Input name="max_runs" type="number" min={1} max={50} defaultValue={a.max_runs_per_contact_per_day} />
            </Field>
            {t.type === "label_added" && (
              <Field label="Only this label">
                <Select name="label_id" defaultValue={t.label_id ?? ""}>
                  <option value="">Any label</option>
                  {filterOptions(L)}
                </Select>
              </Field>
            )}
            {t.type === "form_submitted" && (
              <Field label="Only this form">
                <Select name="form_id" defaultValue={t.form_id ?? ""}>
                  <option value="">Any form</option>
                  {filterOptions(F)}
                </Select>
              </Field>
            )}
            {(t.type === "reply_received" || t.type === "email_opened" || t.type === "link_clicked" || t.type === "campaign_completed") && (
              <Field label="Only this campaign">
                <Select name="campaign_id" defaultValue={t.campaign_id ?? ""}>
                  <option value="">Any campaign</option>
                  {filterOptions(C)}
                </Select>
              </Field>
            )}
            {t.type === "reply_received" && (
              <Field label="Only this reply intent (needs AI reply classification)">
                <Select name="intent" defaultValue={t.intent ?? ""}>
                  <option value="">Any reply</option>
                  {INTENT_VALUES.map((i) => (
                    <option key={i} value={i}>
                      {i.replace("_", " ")}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <div className="sm:col-span-2">
              <Button type="submit" variant="secondary">
                Save settings
              </Button>
            </div>
          </form>
        )}
        {canWrite && t.type === "inbound_webhook" && <HookBox id={id} />}
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="text-sm font-medium">Steps</h2>
        <Flow nodeId={graph.start} from={{ from: "start" }} depth={0} />
      </Card>
      <Card className="flex flex-col gap-2 text-sm">
        <h2 className="font-medium">Run history</h2>
        {R.length === 0 && <p className="text-slate-500">No runs yet.</p>}
        <ul className="flex flex-col gap-2">
          {R.map((r) => (
            <li key={r.id} className="rounded border border-slate-200 px-3 py-2">
              <div className="flex flex-wrap justify-between gap-2">
                <span>{email.get(r.contact_id) ?? "(contact removed)"}</span>
                <span className="text-slate-500">
                  {r.status}
                  {r.error ? `: ${r.error}` : ""} · {new Date(r.created_at).toLocaleString()}
                </span>
              </div>
              {r.log.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-xs text-sky-700">Steps</summary>
                  <ul className="mt-1 text-xs text-slate-600">
                    {r.log.map((l, i) => (
                      <li key={i}>{l.note}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {canWrite && (
        <form action={deleteAutomation.bind(null, id)}>
          <Button type="submit" variant="danger">
            Delete automation
          </Button>
        </form>
      )}
    </div>
  );
}
