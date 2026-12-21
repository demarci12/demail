"use server";
import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { getOrgContext } from "@/lib/org";
import { cleanText } from "@/lib/input";
import { createAdminClient } from "@/lib/supabase/admin";
import { emptyGraph, parseGraph, TRIGGER_TYPES, type Graph } from "@/lib/automations/graph";
import { insertNode, removeNode, replaceNode, specFromFields, type Slot } from "@/lib/automations/edit";

const LIST = "/app/automations";
const uuid = z.string().uuid();
const flat = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const back = (id: string, key: "error" | "msg", message: string): never => redirect(`${LIST}/${id}?${key}=${encodeURIComponent(message)}`);

async function ctx() {
  const c = await getOrgContext();
  return { ...c, db: c.supabase as unknown as SupabaseClient };
}
async function load(id: string) {
  if (!uuid.safeParse(id).success) redirect(LIST);
  const c = await ctx();
  if (!c.canWrite) back(id, "error", "Your role can only view automations.");
  const { data } = await c.db.from("automations").select("id, graph, enabled").eq("id", id).eq("organization_id", c.org.id).maybeSingle();
  if (!data) redirect(LIST);
  const parsed = parseGraph(data.graph);
  if (!parsed.ok) back(id, "error", "The saved graph could not be read.");
  return { ...c, row: data as { id: string; enabled: boolean }, graph: (parsed as { ok: true; graph: Graph }).graph };
}
async function saveGraph(id: string, graph: Graph, extra: Record<string, unknown> = {}) {
  const { db, org } = await ctx();
  const { error } = await db.from("automations").update({ graph, trigger_type: graph.trigger.type, ...extra }).eq("id", id).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not save the automation.");
  revalidatePath(`${LIST}/${id}`);
}

export async function createAutomation(formData: FormData) {
  const { db, org, canWrite, user } = await ctx();
  if (!canWrite) redirect(`${LIST}?error=${encodeURIComponent("Your role can only view automations.")}`);
  const type = String(formData.get("trigger") ?? "");
  const name = cleanText(formData.get("name"), 100);
  if (!name || !(TRIGGER_TYPES as readonly string[]).includes(type)) redirect(`${LIST}?error=${encodeURIComponent("Give it a name and pick a trigger.")}`);
  const { data, error } = await db.from("automations").insert({ organization_id: org.id, name, trigger_type: type, graph: emptyGraph(type as (typeof TRIGGER_TYPES)[number]) }).select("id").single();
  if (error || !data) redirect(`${LIST}?error=${encodeURIComponent("Could not create the automation.")}`);
  await recordAudit({ orgId: org.id, actor: user.id, action: "automation.created", targetType: "automation", targetId: data.id });
  redirect(`${LIST}/${data.id}`);
}

export async function saveSettings(id: string, formData: FormData) {
  const { graph } = await load(id);
  const f = flat(formData);
  const optional = (k: string) => (uuid.safeParse(f[k]).success ? { [k]: f[k] } : {});
  const trigger = { type: graph.trigger.type, ...optional("label_id"), ...optional("form_id"), ...optional("campaign_id"), ...(f.intent ? { intent: f.intent } : {}) };
  const next = parseGraph({ ...graph, trigger });
  if (!next.ok) return back(id, "error", next.message);
  const max = Math.min(50, Math.max(1, Math.round(Number(f.max_runs) || 1)));
  await saveGraph(id, next.graph, { name: cleanText(f.name, 100) || "Automation", max_runs_per_contact_per_day: max });
  return back(id, "msg", "Saved.");
}

export async function toggleAutomation(id: string, enabled: boolean) {
  const { db, org, user, graph } = await load(id);
  if (enabled && graph.start === null) return back(id, "error", "Add at least one step before turning it on.");
  const { error } = await db.from("automations").update({ enabled }).eq("id", id).eq("organization_id", org.id);
  if (error) return back(id, "error", "Could not change the automation.");
  await recordAudit({ orgId: org.id, actor: user.id, action: enabled ? "automation.enabled" : "automation.disabled", targetType: "automation", targetId: id });
  revalidatePath(LIST);
  return back(id, "msg", enabled ? "Automation is on." : "Automation is off.");
}

export async function deleteAutomation(id: string) {
  const { db, org, user } = await load(id);
  const { error } = await db.from("automations").delete().eq("id", id).eq("organization_id", org.id);
  if (error) return back(id, "error", "Could not delete the automation.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "automation.deleted", targetType: "automation", targetId: id });
  redirect(LIST);
}

export async function addStep(id: string, slot: Slot, formData: FormData) {
  const { graph } = await load(id);
  const spec = specFromFields(flat(formData));
  if (!spec) return back(id, "error", "That step is not complete.");
  const r = insertNode(graph, slot, spec);
  if (!r.ok) return back(id, "error", r.message);
  await saveGraph(id, r.graph);
  return back(id, "msg", "Step added.");
}

export async function editStep(id: string, nodeId: string, formData: FormData) {
  const { graph } = await load(id);
  const spec = specFromFields(flat(formData));
  if (!spec) return back(id, "error", "That step is not complete.");
  const r = replaceNode(graph, nodeId, spec);
  if (!r.ok) return back(id, "error", r.message);
  await saveGraph(id, r.graph);
  return back(id, "msg", "Step saved.");
}

export async function deleteStep(id: string, nodeId: string) {
  const { graph } = await load(id);
  const r = removeNode(graph, nodeId);
  if (!r.ok) return back(id, "error", r.message);
  await saveGraph(id, r.graph);
  return back(id, "msg", "Step removed.");
}

export type HookState = { error?: string; path?: string } | null;
// Makes a new secret URL for an inbound webhook automation. Only the SHA-256 is stored, so the path is shown once.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function rotateHook(id: string, _prev: HookState): Promise<HookState> {
  const { org, user, canWrite, db } = await ctx();
  if (!canWrite || !uuid.safeParse(id).success) return { error: "Not allowed." };
  const { data } = await db.from("automations").select("trigger_type").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (data?.trigger_type !== "inbound_webhook") return { error: "This automation does not use an inbound webhook." };
  const secret = randomBytes(24).toString("base64url");
  const { error } = await (createAdminClient() as unknown as SupabaseClient)
    .from("automations")
    .update({ hook_secret_hash: createHash("sha256").update(secret).digest("hex") })
    .eq("id", id)
    .eq("organization_id", org.id);
  if (error) return { error: "Could not create the URL." };
  await recordAudit({ orgId: org.id, actor: user.id, action: "automation.hook_rotated", targetType: "automation", targetId: id });
  return { path: `/api/automations/hook/${id}/${secret}` };
}
