"use server";

import { campaignDispatch } from "@/lib/send/dispatch";
import { unsupportedFigures } from "@/lib/ai/claims";
import { ACTIVE_SENDER_FIELDS, assignmentProblem, launchSenderProblem, SENDER_PROVIDER_FIELDS, campaignSenderAvailable } from "@/lib/send/provider-policy";
import { parseStepFields, stepFields } from "@/lib/campaign-step-fields";
import { guidedAudience } from "@/lib/guided-audience";
import { placeholders } from "@/lib/copy-check";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { publicEnv } from "@/lib/env";
import { MERGE_FIELDS, SAMPLE_CONTACT, contactData, renderTemplate } from "@/lib/merge";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendStepTest } from "@/lib/send/test-send";
import { aiCall, aiErrorMessage } from "@/lib/ai/run";
import { sequenceDraftMessages, stepDraftMessages } from "@/lib/ai/prompts";
import { parseSequenceDraft, parseStepDraft, settleMergeFields } from "@/lib/ai/shared";
import { getLocale, getT } from "@/lib/i18n/server";
import { cleanPath, cleanText, isSafeCompany } from "@/lib/input";
import type { Database } from "@/lib/database.types";
import { RULE_INTENTS, RULE_TRIGGERS } from "@/lib/send/rules";
import { BRANCH_ACTIONS, BRANCH_CONDITIONS, graphProblems, type BranchAction, type BranchCondition } from "@/lib/send/branch";
import { recordAudit } from "@/lib/audit";
import { campaignSettings } from "@/lib/campaign-settings";
import { reviewCopy, reviewFields, reviewPlaceholders } from "@/lib/campaign-copy-review";
const uuid = z.string().uuid();
function back(id: string, key: "error" | "msg", message: string): never {
  return redirect(`/app/campaigns/${id}?${key}=${encodeURIComponent(message)}`);
}
function settings(formData: FormData) {
  const send_days = formData.getAll("day").reduce<number>((mask, v) => mask | (1 << Number(v)), 0);
  return campaignSettings.safeParse({
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    send_days,
    send_start: formData.get("send_start"),
    send_end: formData.get("send_end"),
    track_opens: formData.get("track_opens") === "on",
    track_clicks: formData.get("track_clicks") === "on",
    stop_on_reply: formData.get("stop_on_reply") === "on",
    skip_holidays: formData.get("skip_holidays") === "on",
    esp_matching: formData.get("esp_matching") === "on",
    lead_local_time: formData.get("lead_local_time") === "on",
  });
}
export async function createCampaign(formData: FormData) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/campaigns/new?error=" + encodeURIComponent("Your role can only view this workspace."));
  const parsed = settings(formData);
  if (!parsed.success) redirect("/app/campaigns/new?error=" + encodeURIComponent("Check the name, timezone and send window."));
  const { data, error } = await supabase.from("campaigns").insert({ ...parsed.data, organization_id: org.id }).select("id").single();
  if (error || !data) redirect("/app/campaigns/new?error=" + encodeURIComponent("Could not create the campaign."));
  // With exactly one active mailbox there is nothing to choose, so it starts as the sender.
  const { data: active } = await supabase.from("mailboxes").select("id, status, provider, mailbox_servers(smtp_host), mailbox_health(band)").eq("organization_id", org.id).eq("status", "active").limit(2);
  if (active?.length === 1 && campaignSenderAvailable(active[0])) {
    const { error: senderError } = await supabase.rpc("replace_campaign_senders", { p_org: org.id, p_campaign: data.id, p_mailbox_ids: [active[0].id] });
    if (senderError) console.error("default campaign sender failed", senderError.code);
  }
  revalidatePath("/app/campaigns");
  redirect(`/app/campaigns/${data.id}`);
}
const guidedSchema = z.object({
  name: z.string(),
  timezone: z.string(),
  mailboxes: z.array(uuid).min(1).max(100),
  audience: z.string().regex(/^(all|label:[0-9a-f-]{36}|segment:[0-9a-f-]{36})$/),
  emails: z.array(z.object({ subject: z.string(), body: z.string(), waitDays: z.coerce.number().int().min(0).max(60) })).min(1).max(10),
});
export async function previewGuidedAudience(selection: string) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite || typeof selection !== "string" || selection.length > 50) return { status: "invalid" as const };
  const result = await guidedAudience(supabase, org.id, selection);
  if (result.status !== "ready") return result;
  return { status: "ready" as const, count: result.ids.length, fingerprint: result.fingerprint };
}

// The guided first campaign: one submit creates a draft with senders, steps and contacts, then opens the launch review.
export async function createGuidedCampaign(formData: FormData) {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/campaigns");
  let emails: unknown = null;
  try { emails = JSON.parse(String(formData.get("emails") ?? "[]")); } catch { return "Check the emails."; }
  const input = guidedSchema.safeParse({
    name: formData.get("name"),
    timezone: formData.get("timezone"),
    mailboxes: formData.getAll("mailbox").map(String),
    audience: formData.get("audience"),
    emails,
  });
  if (!input.success) return "Pick a sender, an audience and fill in every email.";
  const g = input.data;
  const problem = await checkSenders(supabase, org.id, g.mailboxes);
  if (problem) return problem;
  const parsed = campaignSettings.safeParse({
    name: g.name, timezone: g.timezone, send_days: 62, send_start: "08:00", send_end: "18:00",
    track_opens: true, track_clicks: true, stop_on_reply: true, skip_holidays: false, esp_matching: false, lead_local_time: false,
  });
  if (!parsed.success) return "Give the campaign a name.";
  const steps = g.emails.map((e, i) => ({ email: parseStepFields("email", { subject: e.subject, body_plain: e.body }), wait: i > 0 ? Math.max(1, e.waitDays) : 0 }));
  if (steps.some((s) => !s.email)) return "Every email needs a subject and a body.";
  const blanks = placeholders(...g.emails.flatMap(e => [e.subject, e.body]));
  if (blanks.length) return (await getT())("gd.need.placeholders", { found: blanks.slice(0, 3).join(", ") });
  const selected = await guidedAudience(supabase, org.id, g.audience);
  if (selected.status !== "ready" || selected.fingerprint !== formData.get("audience_fingerprint")) {
    return (await getT())("gd.audienceChanged");
  }
  const ids = selected.ids;
  // The wizard suggests the goal as the name, so number a repeat to keep campaigns apart in lists.
  const base = parsed.data.name;
  const { data: taken } = await supabase.from("campaigns").select("name").eq("organization_id", org.id).ilike("name", `${base.replace(/[\\%_]/g, "\\$&")}%`).limit(200);
  const names = new Set((taken ?? []).map((c) => c.name.toLowerCase()));
  let name = base;
  for (let n = 2; names.has(name.toLowerCase()) && n < 200; n++) name = `${base.slice(0, 190)} (${n})`;
  const { data: camp, error } = await supabase.from("campaigns").insert({ ...parsed.data, name, organization_id: org.id }).select("id").single();
  if (error || !camp) return "Could not create the campaign.";
  const id = camp.id;
  // From here the draft exists, so problems are reported on the campaign page where they can be fixed.
  const { error: sendersError } = await supabase.rpc("replace_campaign_senders", { p_org: org.id, p_campaign: id, p_mailbox_ids: g.mailboxes });
  if (sendersError) back(id, "error", "The campaign was created, but the senders could not be saved.");
  for (const s of steps) {
    if (s.wait) {
      const waitError = await insertStep(supabase, org.id, id, { type: "wait", name: null, subject: null, body_plain: null, wait_seconds: s.wait * 86400 });
      if (waitError) back(id, "error", "The campaign was created, but not every step could be added.");
    }
    const stepError = await insertStep(supabase, org.id, id, s.email!);
    if (stepError) back(id, "error", "The campaign was created, but not every step could be added.");
  }
  let skipped = false;
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000);
    const { data: added, error: enrollError } = await supabase.rpc("enroll_contacts", { p_campaign: id, p_contact_ids: batch });
    if (enrollError || added === null || !Number.isInteger(added) || added < 0 || added > batch.length) {
      back(id, "error", (await getT())("gd.enrollFailed"));
    }
    if (added < batch.length) skipped = true;
  }
  revalidatePath("/app/campaigns");
  redirect(`/app/campaigns/${id}/review?created=1${skipped ? "&skipped=1" : ""}`);
}
async function editableCampaign(id: string) {
  const ctx = await getOrgContext();
  if (!uuid.safeParse(id).success) redirect("/app/campaigns");
  const { data } = await ctx.supabase.from("campaigns").select("id, status").eq("id", id).eq("organization_id", ctx.org.id).maybeSingle();
  if (!data) redirect("/app/campaigns");
  if (!ctx.canWrite) back(id, "error", "This action requires workspace write access.");
  return { ...ctx, campaign: data };
}
export async function updateCampaign(id: string, formData: FormData) {
  const { supabase, org } = await editableCampaign(id);
  const parsed = settings(formData);
  if (!parsed.success) back(id, "error", "Check the name, timezone and send window.");
  const { error } = await supabase.from("campaigns").update(parsed.data!).eq("id", id).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not save the settings.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Settings saved.");
}
function checkSenders(supabase: OrgSupabase, orgId: string, ids: string[]) {
  return assignmentProblem(ids, (batch) => supabase.from("mailboxes").select(SENDER_PROVIDER_FIELDS)
    .eq("organization_id", orgId).in("id", batch));
}

export async function saveSenders(id: string, formData: FormData) {
  const { supabase, org, campaign } = await editableCampaign(id);
  const t = await getT();
  if (campaign.status !== "draft" && campaign.status !== "paused") back(id, "error", t("cm.senderLocked"));
  const parsed = z.array(uuid).safeParse(formData.getAll("mailbox"));
  if (!parsed.success) back(id, "error", t("cm.senderReload"));
  const ids = [...new Set(parsed.data.map(value => value.toLowerCase()))];
  let previous: unknown;
  try {
    previous = JSON.parse(String(formData.get("previousSenders")));
  } catch {
    back(id, "error", t("cm.senderReload"));
  }
  const expected = z.array(uuid).safeParse(previous);
  if (!expected.success) back(id, "error", t("cm.senderReload"));
  if (!ids.length && expected.data.length && formData.get("confirmEmpty") !== "1") {
    back(id, "error", t("cm.confirmEmpty"));
  }
  const problem = await checkSenders(supabase, org.id, ids);
  if (problem) back(id, "error", problem);
  const { data, error } = await supabase.rpc("save_reviewed_senders", {
    p_org: org.id, p_campaign: id, p_mailbox_ids: ids, p_expected: expected.data,
  });
  if (error || data !== ids.length) back(id, "error", t("cm.senderReload"));
  revalidatePath(`/app/campaigns/${id}`);
  if (formData.get("review") === "1") redirect(`/app/campaigns/${id}/review`);
  back(id, "msg", t("cm.senderSaved"));
}
export async function launchCampaign(id: string) {
  const { supabase, org, user, campaign } = await editableCampaign(id);
  if (campaign.status === "active") back(id, "msg", "Campaign is already active.");
  if (campaign.status !== "draft" && campaign.status !== "paused") back(id, "error", (await getT())("rv.notLaunchable"));
  const policy = await supabase.rpc("campaign_policy_issue", { p_org: org.id, p_campaign: id });
  if (policy.error || policy.data) back(id, "error", "Check campaign controls and sender domains before launch.");
  const senders = await supabase.from("campaign_mailboxes").select(ACTIVE_SENDER_FIELDS, { count: "exact" })
    .eq("organization_id", org.id).eq("campaign_id", id).eq("mailboxes.status", "active");
  const problem = launchSenderProblem(senders.data, senders.count);
  if (problem) back(id, "error", problem);
  const copy = reviewCopy(await supabase.from("campaign_steps").select(reviewFields, { count: "exact" })
    .eq("organization_id", org.id).eq("campaign_id", id).eq("type", "email").order("position"));
  if (!copy?.length) back(id, "error", (await getT())("rv.loadFailed"));
  const blanks = reviewPlaceholders(copy);
  if (blanks.length) back(id, "error", `Fill in the blanks before starting: ${blanks.slice(0, 5).join(", ")}.`);
  const dispatch = await campaignDispatch();
  if (dispatch !== "open") back(id, "error", (await getT())(dispatch === "held" ? "rv.held" : "rv.unavailable"));
  const { data: started, error } = await supabase.from("campaigns").update({ status: "active" })
    .eq("id", id).eq("organization_id", org.id).eq("status", campaign.status).select("id").maybeSingle();
  if (error?.code === "PT409") back(id, "error", error.message);
  if (error || !started) back(id, "error", "Could not start the campaign.");

  await recordAudit({ orgId: org.id, actor: user.id, action: "campaign.launched", targetType: "campaign", targetId: id });
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Campaign is active.");
}
export async function pauseCampaign(id: string) {
  const { supabase, org, user } = await editableCampaign(id);
  const { data: paused, error } = await supabase.from("campaigns").update({ status: "paused" })
    .eq("id", id).eq("organization_id", org.id).eq("status", "active").select("id").maybeSingle();
  if (error || !paused) back(id, "error", "Could not pause the active campaign.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "campaign.paused", targetType: "campaign", targetId: id });
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Campaign paused.");
}
// Positions shift under in-flight enrollments, so steps only change while the campaign is not sending.
async function stepsEditable(id: string) {
  const ctx = await editableCampaign(id);
  if (ctx.campaign.status === "active") back(id, "error", "Pause the campaign before changing steps.");
  return ctx;
}
type OrgSupabase = Awaited<ReturnType<typeof getOrgContext>>["supabase"];
type StepInsert = Omit<Database["public"]["Tables"]["campaign_steps"]["Insert"], "campaign_id" | "organization_id" | "position">;
async function insertStep(supabase: OrgSupabase, orgId: string, id: string, fields: StepInsert) {
  const { error } = await supabase.rpc("append_campaign_step", {
    p_org: orgId,
    p_campaign: id,
    p_type: fields.type,
    p_name: fields.name ?? null,
    p_subject: fields.subject ?? null,
    p_body_plain: fields.body_plain ?? null,
    p_wait_seconds: fields.wait_seconds ?? null,
    p_branch_condition: fields.branch_condition,
    p_branch_tracker_id: fields.branch_tracker_id,
    p_branch_path: fields.branch_path,
    p_yes_action: fields.yes_action,
    p_no_action: fields.no_action,
  });
  return error;
}
export async function addStep(id: string, type: "email" | "wait", formData: FormData) {
  const { supabase, org } = await stepsEditable(id);
  const fields = stepFields(type, formData);
  if (!fields) back(id, "error", type === "email" ? "An email step needs a subject and a body." : "A wait step needs an amount and a unit.");
  const error = await insertStep(supabase, org.id, id, fields!);
  if (error) back(id, "error", "Could not add the step.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Step added.");
}
type BranchFields = {
  branch_condition: BranchCondition;
  branch_tracker_id: string | null;
  branch_path: string | null;
  yes_action: BranchAction;
  yes_step_id: string | null;
  no_action: BranchAction;
  no_step_id: string | null;
};
const isCondition = (v: string): v is BranchCondition => (BRANCH_CONDITIONS as readonly string[]).includes(v);
const isAction = (v: string): v is BranchAction => (BRANCH_ACTIONS as readonly string[]).includes(v);
// Parses a condition form; returns an error message instead of fields when the input is not usable.
async function branchInput(formData: FormData, supabase: OrgSupabase, orgId: string): Promise<BranchFields | string> {
  const condition = String(formData.get("condition") ?? "");
  if (!isCondition(condition)) return "Pick a condition.";
  let tracker: string | null = null;
  let path: string | null = null;
  if (condition === "visited_site") {
    const rawTracker = String(formData.get("tracker") ?? "");
    if (rawTracker) {
      if (!uuid.safeParse(rawTracker).success) return "Website tracker not found.";
      const { data } = await supabase.from("site_trackers").select("id").eq("id", rawTracker).eq("organization_id", orgId).maybeSingle();
      if (!data) return "Website tracker not found.";
      tracker = data.id;
    }
    const rawPath = String(formData.get("path") ?? "").trim();
    if (rawPath) {
      path = cleanPath(rawPath);
      if (!path) return "A path prefix starts with /, for example /pricing.";
    }
  }
  const target = (key: "yes" | "no") => {
    const action = String(formData.get(`${key}_action`) ?? "");
    if (!isAction(action)) return null;
    if (action !== "step") return { action, step: null };
    const step = String(formData.get(`${key}_step`) ?? "");
    return uuid.safeParse(step).success ? { action, step } : null;
  };
  const yes = target("yes");
  const no = condition === "always" ? { action: "end" as const, step: null } : target("no");
  if (!yes || !no) return "Pick where the contact goes after the condition.";
  return { branch_condition: condition, branch_tracker_id: tracker, branch_path: path, yes_action: yes.action, yes_step_id: yes.step, no_action: no.action, no_step_id: no.step };
}
export async function addBranch(id: string, kind: "condition" | "end", formData: FormData) {
  const { supabase, org } = await stepsEditable(id);
  let fields: StepInsert;
  if (kind === "end") {
    fields = { type: "branch", branch_condition: "always", yes_action: "end", no_action: "end" };
  } else {
    const input = await branchInput(formData, supabase, org.id);
    if (typeof input === "string") return back(id, "error", input);
    // The new step is last, so nothing later exists to go to yet.
    if (input.yes_action === "step" || input.no_action === "step") back(id, "error", "Add the condition first, then pick a later step as its target.");
    fields = { type: "branch", name: null, subject: null, body_plain: null, wait_seconds: null, ...input };
  }
  const error = await insertStep(supabase, org.id, id, fields);
  if (error) back(id, "error", "Could not add the step.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", kind === "end" ? "End of path added." : "Condition added.");
}
export async function updateBranch(id: string, stepId: string, formData: FormData) {
  const { supabase, org } = await stepsEditable(id);
  if (!uuid.safeParse(stepId).success) back(id, "error", "Step not found.");
  const { data: steps } = await supabase.from("campaign_steps").select("*").eq("campaign_id", id).eq("organization_id", org.id).order("position");
  const list = steps ?? [];
  const current = list.find((s) => s.id === stepId);
  if (!current || current.type !== "branch") back(id, "error", "Step not found.");
  const input = await branchInput(formData, supabase, org.id);
  if (typeof input === "string") return back(id, "error", input);
  const problems = graphProblems(list.map((s) => (s.id === stepId ? { ...s, ...input } : s)));
  if (problems.length) back(id, "error", problems[0]);
  const { error } = await supabase.from("campaign_steps").update(input).eq("id", stepId).eq("campaign_id", id).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not save the condition.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Condition saved.");
}
const sequenceSchema = z.object({
  offer: z.string().trim().min(3).max(500),
  audience: z.string().trim().min(3).max(500),
  result: z.string().trim().min(3).max(500),
  tone: z.enum(["friendly", "direct", "formal"]),
  waits: z.array(z.number().int().min(0).max(60)).min(1).max(10),
});
const FALLBACKS = {
  en: { first_name: "there", company: "your team" },
  hu: { first_name: "Hölgyem/Uram", company: "az Önök cége" },
} as const;
export type SequenceResult = { ok: true; emails: { subject: string; body: string }[] } | { ok: false; error: string };
// One AI call that writes the guided wizard's whole sequence; nothing is saved, the wizard shows it for editing.
export async function writeGuidedSequence(input: z.input<typeof sequenceSchema>): Promise<SequenceResult> {
  const { org, canWrite } = await getOrgContext();
  if (!canWrite) return { ok: false, error: "You cannot create campaigns in this workspace." };
  const parsed = sequenceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Fill in all three answers, 3 to 500 characters each." };
  const { offer, audience, result, tone, waits } = parsed.data;
  const language = (await getLocale()) === "hu" ? "hu" : "en";
  let text: string;
  try {
    text = await aiCall(createAdminClient(), org.id, sequenceDraftMessages({ workspace: org.name, offer, audience, result, tone, waits, mergeFields: [...MERGE_FIELDS], language }), {
      maxTokens: 400 + 300 * waits.length,
      temperature: 0.7,
    });
  } catch (e) {
    return { ok: false, error: aiErrorMessage(e) };
  }
  const draft = parseSequenceDraft(text, waits.length);
  if (!draft) return { ok: false, error: "The AI answer could not be read. Try again." };
  if (unsupportedFigures([offer, audience, result].join("\n"), draft).length) {
    return { ok: false, error: "The draft contains figures missing from your brief. Check the source and try again." };
  }
  const settle = (v: string) => settleMergeFields(v, MERGE_FIELDS, FALLBACKS[language]);
  return { ok: true, emails: draft.map((e) => ({ subject: settle(e.subject).slice(0, 200), body: settle(e.body) })) };
}
const draftSchema = z.object({
  brief: z.string().trim().min(10).max(2000),
  tone: z.enum(["friendly", "direct", "formal"]),
  position: z.enum(["first", "follow_up"]),
});
// One AI call per click; the draft is stored for review and never sent or added on its own.
export async function draftStepWithAi(id: string, formData: FormData) {
  const { org, user } = await stepsEditable(id);
  const parsed = draftSchema.safeParse({ brief: formData.get("brief"), tone: formData.get("tone"), position: formData.get("position") });
  if (!parsed.success) back(id, "error", "Write a brief of 10 to 2000 characters and pick a tone and position.");
  const { brief, tone, position } = parsed.data!;
  const admin = createAdminClient();
  let text: string;
  try {
    text = await aiCall(admin, org.id, stepDraftMessages({ workspace: org.name, brief, tone, position, mergeFields: [...MERGE_FIELDS] }), { maxTokens: 700, temperature: 0.7 });
  } catch (e) {
    return back(id, "error", aiErrorMessage(e));
  }
  const draft = parseStepDraft(text);
  if (!draft) back(id, "error", "The AI draft could not be read. Try again.");
  if (unsupportedFigures(brief, [draft!]).length) back(id, "error", "The draft contains figures missing from your brief. Check the source and try again.");
  const { error } = await admin.from("ai_drafts").insert({ organization_id: org.id, kind: "step", campaign_id: id, brief, subject: draft!.subject, body: draft!.body, created_by: user.id });
  if (error) back(id, "error", "Could not save the AI draft.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "AI draft ready. Review it below before adding it.");
}
export async function applyAiDraftAsStep(id: string, draftId: string, formData: FormData) {
  const { supabase, org, user } = await stepsEditable(id);
  if (!uuid.safeParse(draftId).success) back(id, "error", "AI draft not found.");
  const fields = stepFields("email", formData);
  if (!fields) back(id, "error", "An email step needs a subject and a body.");
  const admin = createAdminClient();
  // Claim the draft before inserting, so a double submit adds one step.
  const { data: claimed } = await admin
    .from("ai_drafts")
    .update({ status: "used", approved_by: user.id, approved_at: new Date().toISOString() })
    .eq("id", draftId)
    .eq("organization_id", org.id)
    .eq("campaign_id", id)
    .eq("kind", "step")
    .eq("status", "draft")
    .select("id");
  if (!claimed || claimed.length === 0) back(id, "error", "AI draft not found.");
  const error = await insertStep(supabase, org.id, id, fields!);
  if (error) {
    await admin.from("ai_drafts").update({ status: "draft", approved_by: null, approved_at: null }).eq("id", draftId).eq("organization_id", org.id).eq("status", "used");
    back(id, "error", "Could not add the step.");
  }
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Step added from the AI draft.");
}
export async function discardAiDraft(id: string, draftId: string) {
  const { org } = await editableCampaign(id);
  if (!uuid.safeParse(draftId).success) back(id, "error", "AI draft not found.");
  const { error } = await createAdminClient().from("ai_drafts").update({ status: "discarded" }).eq("id", draftId).eq("organization_id", org.id).eq("campaign_id", id).eq("status", "draft");
  if (error) back(id, "error", "Could not discard the AI draft.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "AI draft discarded.");
}
export async function updateStep(id: string, stepId: string, type: "email" | "wait", formData: FormData) {
  const { supabase, org } = await stepsEditable(id);
  const fields = stepFields(type, formData);
  if (!fields || !uuid.safeParse(stepId).success) back(id, "error", "Check the step fields.");
  const { error } = await supabase.from("campaign_steps").update(fields!).eq("id", stepId).eq("campaign_id", id).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not save the step.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Step saved.");
}
async function editStepOrder(id: string, stepId: string, action: "up" | "down" | "delete") {
  const { supabase, org } = await stepsEditable(id);
  if (!uuid.safeParse(stepId).success) back(id, "error", "Step not found.");
  const { data: changed, error } = await supabase.rpc("edit_campaign_step_order", {
    p_org: org.id, p_campaign: id, p_step: stepId, p_action: action,
  });
  if (error?.code === "PT409" || error?.code === "PT404") back(id, "error", error.message);
  if (error) back(id, "error", "Could not change the step order.");
  if (!changed) back(id, "msg", "Nothing to move.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", action === "delete" ? "Step deleted." : "Step moved.");
}
export async function deleteStep(id: string, stepId: string) {
  return editStepOrder(id, stepId, "delete");
}
export async function moveStep(id: string, stepId: string, direction: "up" | "down") {
  return editStepOrder(id, stepId, direction);
}
const variantSchema = z.object({
  subject: z.string().trim().min(1).max(500),
  body_plain: z.string().max(20000).refine((v) => v.trim().length > 0),
});
const LABELS = "BCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
function variantFields(formData: FormData) {
  const p = variantSchema.safeParse({ subject: formData.get("subject") ?? undefined, body_plain: formData.get("body_plain") ?? undefined });
  return p.success ? p.data : null;
}
// Loads a variant only when its step belongs to this campaign and organization.
async function campaignVariant(supabase: Awaited<ReturnType<typeof getOrgContext>>["supabase"], orgId: string, id: string, variantId: string) {
  if (!uuid.safeParse(variantId).success) return null;
  const { data: variant } = await supabase.from("campaign_step_variants").select("id, step_id").eq("id", variantId).eq("organization_id", orgId).maybeSingle();
  if (!variant) return null;
  const { data: step } = await supabase.from("campaign_steps").select("id").eq("id", variant.step_id).eq("campaign_id", id).eq("organization_id", orgId).maybeSingle();
  return step ? variant : null;
}
export async function addVariant(id: string, stepId: string, formData: FormData) {
  const { supabase, org } = await stepsEditable(id);
  const fields = variantFields(formData);
  if (!fields || !uuid.safeParse(stepId).success) back(id, "error", "A variant needs a subject and a body.");
  const { data: step } = await supabase.from("campaign_steps").select("id, type").eq("id", stepId).eq("campaign_id", id).eq("organization_id", org.id).maybeSingle();
  if (!step || step.type !== "email") back(id, "error", "Variants belong to email steps.");
  const { data: existing } = await supabase.from("campaign_step_variants").select("label").eq("step_id", stepId).eq("organization_id", org.id);
  const used = new Set((existing ?? []).map((v) => v.label));
  const label = LABELS.find((l) => !used.has(l));
  if (!label) back(id, "error", "A step can have at most 25 variants.");
  const { error } = await supabase.from("campaign_step_variants").insert({ ...fields!, step_id: stepId, organization_id: org.id, label: label! });
  if (error) back(id, "error", "Could not add the variant.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", `Variant ${label} added.`);
}
export async function updateVariant(id: string, variantId: string, formData: FormData) {
  const { supabase, org } = await stepsEditable(id);
  const fields = variantFields(formData);
  if (!fields) back(id, "error", "A variant needs a subject and a body.");
  const variant = await campaignVariant(supabase, org.id, id, variantId);
  if (!variant) back(id, "error", "Variant not found.");
  const { error } = await supabase.from("campaign_step_variants").update(fields!).eq("id", variantId).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not save the variant.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Variant saved.");
}
export async function deleteVariant(id: string, variantId: string) {
  const { supabase, org } = await stepsEditable(id);
  if (!uuid.safeParse(variantId).success) back(id, "error", "Variant not found.");
  const { data, error } = await supabase.rpc("remove_campaign_variant", {
    p_org: org.id, p_campaign: id, p_variant: variantId,
  });
  if (error || (data !== "archived" && data !== "deleted")) {
    back(id, "error", "Could not remove the variant. Reload the campaign and try again.");
  }
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", data === "archived" ? "Variant archived. Its results are kept." : "Variant deleted.");
}
const testSchema = z.object({ variant: z.union([z.literal("a"), uuid]), mailbox: uuid });
// A test changes no campaign state, so it is allowed while the campaign is active.
export async function sendTestStep(id: string, stepId: string, formData: FormData) {
  const { supabase, org, user } = await editableCampaign(id);
  const parsed = testSchema.safeParse({ variant: formData.get("variant") ?? "a", mailbox: formData.get("mailbox") });
  if (!parsed.success || !uuid.safeParse(stepId).success) back(id, "error", "Choose a mailbox to send the test from.");
  const { variant, mailbox: mailboxId } = parsed.data!;
  const to = user.email?.trim();
  if (!to) back(id, "error", "Your account has no email address to send the test to.");
  const { data: step } = await supabase.from("campaign_steps").select("id, type, subject, body_plain").eq("id", stepId).eq("campaign_id", id).eq("organization_id", org.id).maybeSingle();
  if (!step || step.type !== "email") back(id, "error", "Only email steps can be tested.");
  let subjectTemplate = step!.subject ?? "";
  let bodyTemplate = step!.body_plain ?? "";
  if (variant !== "a") {
    const { data: v } = await supabase.from("campaign_step_variants").select("subject, body_plain").eq("id", variant).eq("step_id", stepId).eq("organization_id", org.id).eq("active", true).maybeSingle();
    if (!v) back(id, "error", "Variant not found.");
    subjectTemplate = v!.subject;
    bodyTemplate = v!.body_plain;
  }
  const { data: mailbox } = await supabase.from("mailboxes").select("*").eq("id", mailboxId).eq("organization_id", org.id).maybeSingle();
  if (!mailbox) back(id, "error", "Mailbox not found.");
  const { data: sample } = await supabase.from("contacts").select("*").eq("organization_id", org.id).order("created_at").limit(1).maybeSingle();
  const data = sample ? contactData(sample) : SAMPLE_CONTACT;
  const subject = renderTemplate(subjectTemplate, data);
  const text = renderTemplate(bodyTemplate, data);
  if (!subject.ok || !text.ok) {
    const missing = [...new Set([...(subject.ok ? [] : subject.missing), ...(text.ok ? [] : text.missing)])];
    back(id, "error", `The sample contact has no value for: ${missing.join(", ")}. Add a fallback such as {{first_name|there}}.`);
  }
  const outcome = await sendStepTest(createAdminClient(), mailbox!, {
    to: to!,
    subject: subject.text,
    text: text.text,
    testKey: `${stepId}:${variant}`,
    baseUrl: publicEnv().NEXT_PUBLIC_APP_URL,
  });
  if (!outcome.ok) back(id, "error", outcome.message);
  back(id, "msg", `Test sent to ${to}.`);
}
export async function enrollContacts(id: string, formData: FormData) {
  const { supabase, org } = await editableCampaign(id);
  const labels = formData.getAll("label");
  const label = labels[0];
  if (labels.length !== 1 || typeof label !== "string") return back(id, "error", "Choose a valid label.");
  let ids: string[] = [];
  if (label === "all") {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("contacts").select("id").eq("organization_id", org.id).eq("subscribed", true).order("id").range(from, from + 999);
      if (error) back(id, "error", "Could not enroll contacts.");
      ids = ids.concat((data ?? []).map((c) => c.id));
      if (!data || data.length < 1000) break;
    }
  } else if (uuid.safeParse(label).success) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from("contact_labels").select("contact_id").eq("label_id", label).eq("organization_id", org.id).order("contact_id").range(from, from + 999);
      if (error) back(id, "error", "Could not enroll contacts.");
      ids = ids.concat((data ?? []).map((c) => c.contact_id));
      if (!data || data.length < 1000) break;
    }
  } else {
    back(id, "error", "Choose a valid label.");
  }
  let added = 0;
  for (let i = 0; i < ids.length; i += 1000) {
    const batch = ids.slice(i, i + 1000);
    const { data, error } = await supabase.rpc("enroll_contacts", { p_campaign: id, p_contact_ids: batch });
    if (error || data === null || !Number.isInteger(data) || data < 0 || data > batch.length) {
      return back(id, "error", "Could not confirm enrollment. Check the campaign audience before retrying.");
    }
    added += data;
  }
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", `Enrolled ${added} contacts. Unsubscribed and suppressed contacts are skipped.`);
}

const ruleSchema = z.object({
  name: z.string(),
  trigger: z.enum(RULE_TRIGGERS),
  intents: z.array(z.enum(RULE_INTENTS)).max(7),
  url_contains: z.string().max(300),
  target: z.string().regex(/^(campaign|step):[0-9a-f-]{36}$/),
});
// Rules never touch the step graph, so they can be added while the campaign sends. They start off.
export async function addRule(id: string, formData: FormData) {
  const { supabase, org } = await editableCampaign(id);
  const parsed = ruleSchema.safeParse({
    name: cleanText(formData.get("name"), 200),
    trigger: formData.get("trigger"),
    intents: formData.getAll("intent").map(String),
    url_contains: cleanText(formData.get("url_contains"), 300),
    target: String(formData.get("target") ?? ""),
  });
  if (!parsed.success || !parsed.data.name || !isSafeCompany(parsed.data.name)) back(id, "error", "Check the rule name, trigger and target.");
  const r = parsed.data!;
  const [kind, targetId] = r.target.split(":");
  if (!uuid.safeParse(targetId).success) back(id, "error", "Pick a target.");
  if (r.trigger === "reply_intent" && r.intents.length === 0) back(id, "error", "Pick at least one reply type.");
  const { error } = await supabase.from("campaign_rules").insert({
    organization_id: org.id,
    campaign_id: id,
    name: r.name,
    trigger: r.trigger,
    intents: r.trigger === "reply_intent" ? r.intents : [],
    url_contains: r.trigger === "link_click" && r.url_contains ? r.url_contains : null,
    target_campaign_id: kind === "campaign" ? targetId : null,
    target_step_id: kind === "step" ? targetId : null,
  });
  if (error) back(id, "error", "Could not add the rule. A campaign can have 20 rules, and the target must be another campaign of this workspace or a step of this one.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Rule added. It is off until you switch it on.");
}
export async function setRuleEnabled(id: string, ruleId: string, enabled: boolean) {
  const { supabase, org } = await editableCampaign(id);
  if (!uuid.safeParse(ruleId).success) back(id, "error", "Rule not found.");
  const { error } = await supabase.from("campaign_rules").update({ enabled }).eq("id", ruleId).eq("campaign_id", id).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not change the rule.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", enabled ? "Rule on. It acts on events from now on." : "Rule off.");
}
export async function deleteRule(id: string, ruleId: string) {
  const { supabase, org } = await editableCampaign(id);
  if (!uuid.safeParse(ruleId).success) back(id, "error", "Rule not found.");
  const { error } = await supabase.from("campaign_rules").delete().eq("id", ruleId).eq("campaign_id", id).eq("organization_id", org.id);
  if (error) back(id, "error", "Could not delete the rule.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", "Rule deleted.");
}
// Winner promotion is switched per email step and works while the campaign sends.
export async function setPromotion(id: string, stepId: string, formData: FormData) {
  const { supabase, org } = await editableCampaign(id);
  const min = z.coerce.number().int().min(30).max(100000).safeParse(formData.get("min_sample"));
  if (!min.success || !uuid.safeParse(stepId).success) back(id, "error", "The minimum sample is a whole number from 30 to 100000.");
  const on = formData.get("promote") === "on";
  const { error } = await supabase
    .from("campaign_steps")
    .update({ promote_winner: on, promote_min_sample: min.data! })
    .eq("id", stepId)
    .eq("campaign_id", id)
    .eq("organization_id", org.id)
    .eq("type", "email");
  if (error) back(id, "error", "Could not save winner promotion.");
  revalidatePath(`/app/campaigns/${id}`);
  back(id, "msg", on ? "Winner promotion is on for this step." : "Winner promotion is off for this step.");
}
export async function undoPromotion(id: string, stepId: string) {
  const { supabase, org } = await editableCampaign(id);
  if (!uuid.safeParse(stepId).success) back(id, "error", "Step not found.");
  const { data: step } = await supabase.from("campaign_steps").select("id")
    .eq("id", stepId).eq("campaign_id", id).eq("organization_id", org.id).eq("type", "email").maybeSingle();
  if (!step) back(id, "error", "Step not found.");
  const { data, error } = await supabase.rpc("undo_promotion", { p_step: stepId });
  if (error) back(id, "error", "Could not undo winner promotion.");
  revalidatePath(`/app/campaigns/${id}`);
  if (!data) back(id, "error", "Nothing to undo.");
  back(id, "msg", "Promotion undone. Every variant sends again and promotion is off for this step.");
}
