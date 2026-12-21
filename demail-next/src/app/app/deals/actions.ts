"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { cleanText } from "@/lib/input";
import { recordAudit } from "@/lib/audit";
import { CURRENCIES, STAGE_COLORS } from "@/lib/crm";

const uuid = z.string().uuid();
const BOARD = "/app/deals";

function go(path: string, key: "error" | "msg", message: string): never {
  const sep = path.includes("?") ? "&" : "?";
  return redirect(`${path}${sep}${key}=${encodeURIComponent(message)}`);
}
function optId(v: FormDataEntryValue | null) {
  const s = String(v ?? "");
  return uuid.safeParse(s).success ? s : null;
}
async function writer(back: string) {
  const ctx = await getOrgContext();
  if (!ctx.canWrite) go(back, "error", "Viewers cannot change deals.");
  return ctx;
}

function readDeal(formData: FormData) {
  const name = cleanText(formData.get("name"), 160);
  if (!name) return { error: "Give the deal a name." } as const;
  const rawValue = String(formData.get("value") ?? "").replace(/\s/g, "").replace(",", ".");
  const value = rawValue === "" ? null : Number(rawValue);
  if (value !== null && (!Number.isFinite(value) || value < 0 || value >= 1e12)) return { error: "Enter the value as a positive number." } as const;
  const currency = String(formData.get("currency") ?? "EUR");
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { error: "Pick a currency from the list." } as const;
  const close = String(formData.get("expected_close_date") ?? "");
  if (close && !/^\d{4}-\d{2}-\d{2}$/.test(close)) return { error: "Pick a valid close date." } as const;
  const notes = String(formData.get("notes") ?? "").replace(/\r\n/g, "\n").trim().slice(0, 5000) || null;
  return {
    row: { name, value: value === null ? null : Math.round(value * 100) / 100, currency, expected_close_date: close || null, notes, campaign_id: optId(formData.get("campaign_id")) },
  } as const;
}

type Ctx = Awaited<ReturnType<typeof getOrgContext>>;
// The form names a contact by email; only a contact of this workspace is accepted.
async function resolveContact({ supabase, org }: Ctx, formData: FormData): Promise<{ id: string | null } | { error: string }> {
  const email = String(formData.get("contact_email") ?? "").trim().toLowerCase().slice(0, 320);
  if (!email) return { id: null };
  const { data } = await supabase.from("contacts").select("id").eq("organization_id", org.id).ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle();
  return data ? { id: data.id } : { error: "No contact with that email in this workspace. Add the contact first, or leave the field empty." };
}

export async function createDeal(formData: FormData) {
  const back = "/app/deals/new";
  const ctx = await writer(back);
  const { supabase, org, user } = ctx;
  const parsed = readDeal(formData);
  if ("error" in parsed) go(back, "error", parsed.error!);
  const contact = await resolveContact(ctx, formData);
  if ("error" in contact) go(back, "error", contact.error);
  const stageId = optId(formData.get("stage_id"));
  const { data: stage } = stageId
    ? await supabase.from("pipeline_stages").select("id, pipeline_id").eq("id", stageId).eq("organization_id", org.id).maybeSingle()
    : { data: null };
  if (!stage) go(back, "error", "Pick a stage for the deal.");
  const threadId = optId(formData.get("thread_id"));
  const { data, error } = await supabase
    .from("deals")
    .insert({ ...parsed.row!, contact_id: contact.id, organization_id: org.id, pipeline_id: stage.pipeline_id, stage_id: stage.id, thread_id: threadId, owner_id: user.id })
    .select("id")
    .single();
  if (error || !data) go(back, "error", error?.code === "23503" ? "That contact or campaign is not in this workspace." : "Could not create the deal.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "deal.created", targetType: "deal", targetId: data.id });
  revalidatePath(BOARD);
  go(`/app/deals/${data.id}`, "msg", "Deal created.");
}

export async function updateDeal(id: string, formData: FormData) {
  if (!uuid.safeParse(id).success) redirect(BOARD);
  const back = `/app/deals/${id}`;
  const ctx = await writer(back);
  const { supabase, org, user } = ctx;
  const parsed = readDeal(formData);
  if ("error" in parsed) go(back, "error", parsed.error!);
  const contact = await resolveContact(ctx, formData);
  if ("error" in contact) go(back, "error", contact.error);
  const { error } = await supabase.from("deals").update({ ...parsed.row!, contact_id: contact.id }).eq("id", id).eq("organization_id", org.id);
  if (error) go(back, "error", error.code === "23503" ? "That contact or campaign is not in this workspace." : "Could not save the deal.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "deal.updated", targetType: "deal", targetId: id });
  revalidatePath(BOARD);
  go(back, "msg", "Deal saved.");
}

// Called from the board's drag and drop and stage menu; answers instead of redirecting so the board can roll back.
export async function moveDeal(id: string, stageId: string): Promise<{ ok: boolean }> {
  if (!uuid.safeParse(id).success || !uuid.safeParse(stageId).success) return { ok: false };
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) return { ok: false };
  const [{ data: deal }, { data: stage }] = await Promise.all([
    supabase.from("deals").select("id, pipeline_id, stage_id").eq("id", id).eq("organization_id", org.id).maybeSingle(),
    supabase.from("pipeline_stages").select("id, pipeline_id").eq("id", stageId).eq("organization_id", org.id).maybeSingle(),
  ]);
  if (!deal || !stage || stage.pipeline_id !== deal.pipeline_id) return { ok: false };
  if (deal.stage_id === stage.id) return { ok: true };
  const { error } = await supabase.from("deals").update({ stage_id: stage.id }).eq("id", id).eq("organization_id", org.id);
  if (error) return { ok: false };
  await recordAudit({ orgId: org.id, actor: user.id, action: "deal.moved", targetType: "deal", targetId: id, metadata: { from: deal.stage_id, to: stage.id } });
  revalidatePath(BOARD);
  return { ok: true };
}

export async function moveDealForm(id: string, formData: FormData) {
  const back = `/app/deals/${id}`;
  const ok = await moveDeal(id, String(formData.get("stage_id") ?? ""));
  go(back, ok.ok ? "msg" : "error", ok.ok ? "Stage changed." : "Could not change the stage.");
}

export async function setDealOutcome(id: string, outcome: "won" | "lost" | "open", formData: FormData) {
  if (!uuid.safeParse(id).success) redirect(BOARD);
  const back = `/app/deals/${id}`;
  const { supabase, org, user } = await writer(back);
  const now = new Date().toISOString();
  const reason = outcome === "lost" ? cleanText(formData.get("lost_reason"), 500) || null : null;
  const patch =
    outcome === "won" ? { status: "won" as const, won_at: now, lost_at: null, lost_reason: null }
    : outcome === "lost" ? { status: "lost" as const, lost_at: now, won_at: null, lost_reason: reason }
    : { status: "open" as const, won_at: null, lost_at: null, lost_reason: null };
  const { error } = await supabase.from("deals").update(patch).eq("id", id).eq("organization_id", org.id);
  if (error) go(back, "error", "Could not update the deal.");
  await recordAudit({ orgId: org.id, actor: user.id, action: `deal.${outcome === "open" ? "reopened" : outcome}`, targetType: "deal", targetId: id });
  revalidatePath(BOARD);
  go(back, "msg", outcome === "won" ? "Marked as won." : outcome === "lost" ? "Marked as lost." : "Deal reopened.");
}

export async function deleteDeal(id: string) {
  if (!uuid.safeParse(id).success) redirect(BOARD);
  const { supabase, org, user } = await writer(`/app/deals/${id}`);
  const { error } = await supabase.from("deals").delete().eq("id", id).eq("organization_id", org.id);
  if (error) go(`/app/deals/${id}`, "error", "Could not delete the deal.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "deal.deleted", targetType: "deal", targetId: id });
  revalidatePath(BOARD);
  go(BOARD, "msg", "Deal deleted.");
}

export async function addTask(dealId: string, formData: FormData) {
  if (!uuid.safeParse(dealId).success) redirect(BOARD);
  const back = `/app/deals/${dealId}`;
  const { supabase, org, user } = await writer(back);
  const title = cleanText(formData.get("title"), 200);
  if (!title) go(back, "error", "Write what needs to be done.");
  const due = String(formData.get("due") ?? "");
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) go(back, "error", "Pick a valid due date.");
  // A task is due by the end of the chosen day.
  const dueAt = due ? `${due}T23:59:00Z` : null;
  const { error } = await supabase.from("deal_tasks").insert({ organization_id: org.id, deal_id: dealId, title, due_at: dueAt, assigned_to: user.id });
  if (error) go(back, "error", "Could not add the task.");
  revalidatePath(back);
  go(back, "msg", "Task added.");
}

export async function toggleTask(taskId: string, back: string) {
  const path = back.startsWith("/app/deals") ? back : BOARD;
  if (!uuid.safeParse(taskId).success) redirect(path);
  const { supabase, org } = await writer(path);
  const { data: task } = await supabase.from("deal_tasks").select("done_at").eq("id", taskId).eq("organization_id", org.id).maybeSingle();
  if (!task) go(path, "error", "That task no longer exists.");
  const { error } = await supabase.from("deal_tasks").update({ done_at: task.done_at ? null : new Date().toISOString() }).eq("id", taskId).eq("organization_id", org.id);
  if (error) go(path, "error", "Could not update the task.");
  revalidatePath(path);
  redirect(path);
}

export async function deleteTask(taskId: string, dealId: string) {
  const back = uuid.safeParse(dealId).success ? `/app/deals/${dealId}` : BOARD;
  if (!uuid.safeParse(taskId).success) redirect(back);
  const { supabase, org } = await writer(back);
  const { error } = await supabase.from("deal_tasks").delete().eq("id", taskId).eq("organization_id", org.id);
  if (error) go(back, "error", "Could not delete the task.");
  revalidatePath(back);
  redirect(back);
}

const STAGES = "/app/deals/stages";

export async function addStage(pipelineId: string, formData: FormData) {
  if (!uuid.safeParse(pipelineId).success) redirect(STAGES);
  const { supabase, org, user } = await writer(STAGES);
  const name = cleanText(formData.get("name"), 60);
  if (!name) go(STAGES, "error", "Give the stage a name.");
  const { data: last } = await supabase.from("pipeline_stages").select("position").eq("pipeline_id", pipelineId).eq("organization_id", org.id).order("position", { ascending: false }).limit(1).maybeSingle();
  const { count } = await supabase.from("pipeline_stages").select("id", { count: "exact", head: true }).eq("pipeline_id", pipelineId).eq("organization_id", org.id);
  if ((count ?? 0) >= 12) go(STAGES, "error", "A pipeline can have up to 12 stages.");
  const color = STAGE_COLORS[(count ?? 0) % STAGE_COLORS.length];
  const { error } = await supabase.from("pipeline_stages").insert({ organization_id: org.id, pipeline_id: pipelineId, name, color, position: (last?.position ?? 0) + 1 });
  if (error) go(STAGES, "error", "Could not add the stage.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "pipeline.stage_added", targetType: "pipeline", targetId: pipelineId });
  revalidatePath(BOARD);
  go(STAGES, "msg", "Stage added.");
}

export async function updateStage(stageId: string, formData: FormData) {
  if (!uuid.safeParse(stageId).success) redirect(STAGES);
  const { supabase, org } = await writer(STAGES);
  const name = cleanText(formData.get("name"), 60);
  const color = String(formData.get("color") ?? "");
  if (!name) go(STAGES, "error", "Give the stage a name.");
  if (!(STAGE_COLORS as readonly string[]).includes(color)) go(STAGES, "error", "Pick a colour from the list.");
  const { error } = await supabase.from("pipeline_stages").update({ name, color }).eq("id", stageId).eq("organization_id", org.id);
  if (error) go(STAGES, "error", "Could not save the stage.");
  revalidatePath(BOARD);
  go(STAGES, "msg", "Stage saved.");
}

export async function shiftStage(stageId: string, dir: -1 | 1) {
  if (!uuid.safeParse(stageId).success) redirect(STAGES);
  const { supabase, org } = await writer(STAGES);
  const { data: stage } = await supabase.from("pipeline_stages").select("pipeline_id").eq("id", stageId).eq("organization_id", org.id).maybeSingle();
  if (!stage) redirect(STAGES);
  const { data: all } = await supabase.from("pipeline_stages").select("id").eq("pipeline_id", stage.pipeline_id).eq("organization_id", org.id).order("position").order("created_at");
  const ids = (all ?? []).map((s) => s.id);
  const i = ids.indexOf(stageId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) redirect(STAGES);
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await Promise.all(ids.map((id, n) => supabase.from("pipeline_stages").update({ position: n + 1 }).eq("id", id).eq("organization_id", org.id)));
  revalidatePath(BOARD);
  redirect(STAGES);
}

// A stage with deals is removed only after they move to the stage the user picks.
export async function deleteStage(stageId: string, formData: FormData) {
  if (!uuid.safeParse(stageId).success) redirect(STAGES);
  const { supabase, org, user } = await writer(STAGES);
  const { data: stage } = await supabase.from("pipeline_stages").select("id, pipeline_id").eq("id", stageId).eq("organization_id", org.id).maybeSingle();
  if (!stage) redirect(STAGES);
  const { count: stageCount } = await supabase.from("pipeline_stages").select("id", { count: "exact", head: true }).eq("pipeline_id", stage.pipeline_id).eq("organization_id", org.id);
  if ((stageCount ?? 0) <= 1) go(STAGES, "error", "A pipeline needs at least one stage.");
  const { count: dealCount } = await supabase.from("deals").select("id", { count: "exact", head: true }).eq("stage_id", stageId).eq("organization_id", org.id);
  if ((dealCount ?? 0) > 0) {
    const target = optId(formData.get("move_to"));
    const { data: dest } = target ? await supabase.from("pipeline_stages").select("id, pipeline_id").eq("id", target).eq("organization_id", org.id).maybeSingle() : { data: null };
    if (!dest || dest.id === stageId || dest.pipeline_id !== stage.pipeline_id) go(STAGES, "error", "Pick a stage to move this stage's deals to.");
    const { error: moveError } = await supabase.from("deals").update({ stage_id: dest.id }).eq("stage_id", stageId).eq("organization_id", org.id);
    if (moveError) go(STAGES, "error", "Could not move the deals.");
  }
  const { error } = await supabase.from("pipeline_stages").delete().eq("id", stageId).eq("organization_id", org.id);
  if (error) go(STAGES, "error", "Could not delete the stage.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "pipeline.stage_deleted", targetType: "pipeline", targetId: stage.pipeline_id, metadata: { stage: stageId, moved: dealCount ?? 0 } });
  revalidatePath(BOARD);
  go(STAGES, "msg", "Stage deleted.");
}
