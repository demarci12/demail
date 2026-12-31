import { beforeEach, expect, test, vi } from "vitest";
import * as campaign from "@/app/app/campaigns/actions";
import { form, id, other, workflowDb } from "./workflow-db";

const api = vi.hoisted(() => ({ ai: vi.fn(), send: vi.fn(), audit: vi.fn(), dispatch: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("@/lib/org", () => ({ getOrgContext: async () => ({ ...db.ctx, user: { id: "actor", email: account } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/ai/run", () => ({ aiCall: api.ai, aiErrorMessage: () => "AI unavailable" }));
vi.mock("@/lib/send/test-send", () => ({ sendStepTest: api.send }));
vi.mock("@/lib/send/dispatch", () => ({ campaignDispatch: api.dispatch }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: () => "en", getT: async () => (key: string) => key }));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://example.org" }) }));
vi.mock("@/lib/audit", () => ({ recordAudit: api.audit }));

let db: ReturnType<typeof workflowDb>;
let account: string;
const sender = { id: other, provider: "google", status: "active", mailbox_servers: null, mailbox_health: null };
const settings = { name: "Pilot", timezone: "UTC", day: "1", send_start: "08:00", send_end: "16:00", stop_on_reply: "on" };
const copy = { subject: "Hello", body_plain: "Interested?" };
const step = { id: other, name: null, type: "email", ...copy, body_html: null, campaign_step_variants: [] };
const variant = { id, step_id: other, label: "B", subject: "Welcome", body_plain: "Thanks" };
const scope = { organization_id: "eq.org", campaign_id: "eq." + id };
const query = (key: string) => Object.fromEntries(db.all(key)[0].query);
beforeEach(() => {
  vi.resetAllMocks();
  account = "actor@example.org";
  api.dispatch.mockResolvedValue("open");
  api.send.mockResolvedValue({ ok: true });
  db = workflowDb();
  Object.assign(db.rows, {
    "GET:campaigns": [{ id, status: "draft" }], "POST:campaigns": [{ id }], "PATCH:campaigns": [{ id }],
    "GET:mailboxes": [sender], "GET:campaign_steps": [step], "GET:campaign_step_variants": [variant],
    "GET:campaign_mailboxes": [{ mailboxes: sender }], "POST:campaign_policy_issue": false,
  });
});

test("creates a scoped draft and preselects only a healthy campaign sender", async () => {
  const values = form(settings);
  values.append("day", "3");
  await expect(campaign.createCampaign(values)).rejects.toThrow(id);
  expect(db.all("POST:campaigns")[0].body).toMatchObject({ organization_id: "org", send_days: 10, stop_on_reply: true });
  expect(db.all("POST:replace_campaign_senders")[0].body).toEqual({ p_org: "org", p_campaign: id, p_mailbox_ids: [other] });
  db.rows["GET:mailboxes"] = [{ ...sender, provider: "smtp", mailbox_servers: { smtp_host: "smtp.resend.com" } }];
  await expect(campaign.createCampaign(values)).rejects.toThrow(id);
  expect(db.all("POST:replace_campaign_senders")).toHaveLength(1);
  await expect(campaign.updateCampaign(id, values)).rejects.toThrow("Settings saved");
  expect(query("PATCH:campaigns")).toMatchObject({ id: "eq." + id, organization_id: "eq.org" });
});

test("rejects malformed or unavailable campaigns and view-only edits before writing", async () => {
  await expect(campaign.updateCampaign("bad", form())).rejects.toThrow(/^\/app\/campaigns$/);
  await expect(campaign.updateCampaign(other, form())).rejects.toThrow(/^\/app\/campaigns$/);
  await expect(campaign.createCampaign(form())).rejects.toThrow("Check the name");
  db.ctx.canWrite = false;
  await expect(campaign.createCampaign(form(settings))).rejects.toThrow("only view");
  await expect(campaign.pauseCampaign(id)).rejects.toThrow("write access");
  expect(db.calls.every(c => c.key.startsWith("GET:"))).toBe(true);
});

test("launch and pause audit only successful status transitions", async () => {
  await expect(campaign.launchCampaign(id)).rejects.toThrow("Campaign is active");
  await expect(campaign.pauseCampaign(id)).rejects.toThrow("Campaign paused");
  const writes = db.all("PATCH:campaigns");
  expect(writes.map(c => c.query.get("status"))).toEqual(["eq.draft", "eq.active"]);
  expect(writes.map(c => c.body.status)).toEqual(["active", "paused"]);
  expect(api.audit.mock.calls.map(([entry]) => entry.action)).toEqual(["campaign.launched","campaign.paused"]);
  db.rows["PATCH:campaigns"] = [];
  await expect(campaign.pauseCampaign(id)).rejects.toThrow("Could not pause");
  await expect(campaign.launchCampaign(id)).rejects.toThrow("Could not start");
  expect(api.audit).toHaveBeenCalledTimes(2);
});

test("launch stops on policy, mailbox, empty copy, dispatch hold and unavailable dispatch", async () => {
  db.rows["POST:campaign_policy_issue"] = "policy";
  await expect(campaign.launchCampaign(id)).rejects.toThrow("campaign controls");
  db.rows["POST:campaign_policy_issue"] = false;
  db.rows["GET:campaign_mailboxes"] = [];
  await expect(campaign.launchCampaign(id)).rejects.toThrow("Activate at least one");
  db.rows["GET:campaign_mailboxes"] = [{ mailboxes: sender }];
  db.rows["GET:campaign_steps"] = [];
  await expect(campaign.launchCampaign(id)).rejects.toThrow("rv.loadFailed");
  db.rows["GET:campaign_steps"] = [step];
  api.dispatch.mockResolvedValueOnce("held").mockResolvedValueOnce("unknown");
  await expect(campaign.launchCampaign(id)).rejects.toThrow("rv.held");
  await expect(campaign.launchCampaign(id)).rejects.toThrow("rv.unavailable");
  expect(db.all("PATCH:campaigns")).toHaveLength(0);
});

test("locks active steps and persists wait lengths and step ordering through scoped RPCs", async () => {
  db.rows["GET:campaigns"] = [{ id, status: "active" }];
  await expect(campaign.addStep(id, "email", form(copy))).rejects.toThrow("Pause");
  db.rows["GET:campaigns"] = [{ id, status: "paused" }];
  await expect(campaign.addStep(id, "wait", form({ amount: "3", unit: "hours" }))).rejects.toThrow("Step added");
  expect(db.all("POST:append_campaign_step")[0].body).toMatchObject({ p_org: "org", p_campaign: id, p_wait_seconds: 10800 });
  await expect(campaign.updateStep(id, other, "email", form(copy))).rejects.toThrow("Step saved");
  expect(query("PATCH:campaign_steps")).toMatchObject(scope);
  db.rows["POST:edit_campaign_step_order"] = false;
  await expect(campaign.moveStep(id, other, "up")).rejects.toThrow("Nothing to move");
  db.rows["POST:edit_campaign_step_order"] = true;
  await expect(campaign.moveStep(id, other, "down")).rejects.toThrow("Step moved");
  await expect(campaign.deleteStep(id, other)).rejects.toThrow("Step deleted");
  expect(db.all("POST:edit_campaign_step_order").map(c => c.body.p_action)).toEqual(["up","down","delete"]);
});

test("validates website branches, rejects missing targets and saves forward paths", async () => {
  const branch = { condition: "visited_site", tracker: other, path: "/pricing", yes_action: "next", no_action: "end" };
  const add = (input: Record<string,string>) => campaign.addBranch(id,"condition",form(input));
  await expect(add({})).rejects.toThrow("Pick a condition");
  await expect(add(branch)).rejects.toThrow("tracker not found");
  db.rows["GET:site_trackers"] = [{ id: other }];
  await expect(add({ ...branch, path: "bad" })).rejects.toThrow("path prefix");
  await expect(add({ ...branch, yes_action: "step" })).rejects.toThrow("Pick where");
  await expect(add({ ...branch, yes_action: "step", yes_step: id })).rejects.toThrow("later step");
  await expect(add(branch)).rejects.toThrow("Condition added");
  await expect(campaign.addBranch(id, "end", form())).rejects.toThrow("End of path");
  expect(db.all("POST:append_campaign_step")[0].body).toMatchObject({ p_branch_tracker_id: other, p_branch_path: "/pricing" });
  db.rows["GET:campaign_steps"] = [{ id, type: "branch", position: 1 }, { ...step, position: 2 }];
  await expect(campaign.updateBranch(id, id, form({ ...branch, yes_action: "step", yes_step: other }))).rejects.toThrow("msg=");
  expect(db.all("PATCH:campaign_steps")[0].body).toMatchObject({ yes_step_id: other, no_action: "end" });
  expect(query("PATCH:campaign_steps")).toMatchObject(scope);
});

test("uses the next free variant label and verifies step ownership on edit", async () => {
  await expect(campaign.addVariant(id, other, form(copy))).rejects.toThrow("Variant C added");
  expect(db.all("POST:campaign_step_variants")[0].body).toMatchObject({ label: "C", step_id: other, organization_id: "org" });
  await expect(campaign.updateVariant(id, id, form(copy))).rejects.toThrow("Variant saved");
  expect(query("PATCH:campaign_step_variants")).toMatchObject({ id: "eq." + id, organization_id: "eq.org" });
  db.rows["GET:campaign_steps"] = [];
  await expect(campaign.updateVariant(id, id, form(copy))).rejects.toThrow("Variant not found");
  await expect(campaign.addVariant(id, other, form(copy))).rejects.toThrow("email steps");
});

test("delegates variant history and removal to one transaction and rejects unknown results", async () => {
  const rpc = "POST:remove_campaign_variant";
  for (const result of ["archived","deleted","unknown"]) {
    db.rows[rpc] = result;
    await expect(campaign.deleteVariant(id, other)).rejects.toThrow(result === "unknown" ? "Could not remove" : "Variant " + result);
  }
  db.failures.add(rpc);
  await expect(campaign.deleteVariant(id, other)).rejects.toThrow("Could not remove");
  expect(db.all(rpc)[0].body).toEqual({ p_campaign: id, p_org: "org", p_variant: other });
  expect(db.all("DELETE:campaign_step_variants")).toHaveLength(0);
});

test("requires a single explicit audience and verifies all enrollment counts", async () => {
  const ambiguous = form({ label: "all" });
  ambiguous.append("label", other);
  for (const values of [ambiguous, form(), form({ label: "bad" })]) {
    await expect(campaign.enrollContacts(id, values)).rejects.toThrow("Choose a valid label");
  }
  expect(db.all("GET:contacts")).toHaveLength(0);
  expect(db.all("POST:enroll_contacts")).toHaveLength(0);
  db.rows["GET:contacts"] = [{ id: other }];
  db.rows["GET:contact_labels"] = [{ contact_id: other }];
  db.rows["POST:enroll_contacts"] = 1;
  await expect(campaign.enrollContacts(id, form({ label: "all" }))).rejects.toThrow("Enrolled 1");
  expect(query("GET:contacts")).toMatchObject({ subscribed: "eq.true", organization_id: "eq.org" });
  db.rows["POST:enroll_contacts"] = 0;
  await expect(campaign.enrollContacts(id, form({ label: id }))).rejects.toThrow("Enrolled 0");
  expect(query("GET:contact_labels")).toMatchObject({ label_id: "eq." + id, organization_id: "eq.org" });
  expect(db.all("POST:enroll_contacts")[1].body).toEqual({ p_campaign: id, p_contact_ids: [other] });
  for (const result of [-1, 0.5, 2, "1"]) {
    db.rows["POST:enroll_contacts"] = result;
    await expect(campaign.enrollContacts(id, form({ label: id }))).rejects.toThrow("Could not confirm");
  }
});

test("ensures only the authenticated user receives a rendered step test", async () => {
  const values = form({ mailbox: other, to: "stranger@example.org" });
  await expect(campaign.sendTestStep(id, other, values)).rejects.toThrow("Test sent to " + account);
  expect(api.send.mock.calls[0][2]).toMatchObject({ to: account, testKey: other + ":a", subject: copy.subject });
  values.set("variant", id);
  api.send.mockResolvedValueOnce({ ok: false, message: "provider unavailable" });
  await expect(campaign.sendTestStep(id, other, values)).rejects.toThrow("provider unavailable");
  expect(api.send.mock.calls[1][2]).toMatchObject({ to: account, testKey: other + ":" + id, subject: variant.subject });
  expect(query("GET:campaign_step_variants")).toMatchObject({ active: "eq.true", step_id: "eq." + other });
  db.rows["GET:campaign_step_variants"] = [{ ...variant, body_plain: "{{custom.missing}}" }];
  await expect(campaign.sendTestStep(id, other, values)).rejects.toThrow("sample contact");
  account = "";
  await expect(campaign.sendTestStep(id, other, values)).rejects.toThrow("no email address");
  expect(api.send).toHaveBeenCalledTimes(2);
});

test("campaign rules distinguish reply intents from link filters", async () => {
  const rule = { name: "Pilot", trigger: "reply_intent", target: "campaign:" + other };
  await expect(campaign.addRule(id, form(rule))).rejects.toThrow("reply type");
  await expect(campaign.addRule(id, form({ ...rule, intent: "interested" }))).rejects.toThrow("off until");
  await expect(campaign.addRule(id, form({ ...rule, trigger: "link_click", target: "step:" + other, url_contains: "pricing" }))).rejects.toThrow("off until");
  expect(db.all("POST:campaign_rules").map(c => c.body)).toMatchObject([
    { target_campaign_id: other, target_step_id: null, intents: ["interested"] },
    { target_campaign_id: null, target_step_id: other, intents: [], url_contains: "pricing" },
  ]);
  await expect(campaign.setRuleEnabled(id, other, true)).rejects.toThrow("msg=");
  await expect(campaign.deleteRule(id, other)).rejects.toThrow("Rule deleted");
  for (const method of ["PATCH", "DELETE"]) expect(query(method + ":campaign_rules")).toMatchObject(scope);
});

test("enforces minimum samples and checks the selected campaign before undoing promotion", async () => {
  await expect(campaign.setPromotion(id, other, form({ min_sample: "29" }))).rejects.toThrow("minimum sample");
  await expect(campaign.setPromotion(id, other, form({ min_sample: "30", promote: "on" }))).rejects.toThrow("promotion is on");
  expect(db.all("PATCH:campaign_steps")[0].body).toEqual({ promote_winner: true, promote_min_sample: 30 });
  await expect(campaign.undoPromotion(id, id)).rejects.toThrow("Step not found");
  expect(db.all("POST:undo_promotion")).toHaveLength(0);
  expect(query("GET:campaign_steps")).toMatchObject({ ...scope, type: "eq.email" });
  db.rows["POST:undo_promotion"] = true;
  await expect(campaign.undoPromotion(id, other)).rejects.toThrow("Promotion undone");
  db.failures.add("POST:undo_promotion");
  await expect(campaign.undoPromotion(id, other)).rejects.toThrow("Could not undo");
});

test("guided AI sequences reject invented figures and produce editable copy without writing", async () => {
  const input = { offer: "A pilot", audience: "Teams", result: "Save time", tone: "direct" as const, waits: [0] };
  const draft = (body: string) => JSON.stringify({ emails: [{ subject: "Hello", body }] });
  api.ai.mockRejectedValueOnce(Error()).mockResolvedValueOnce("bad").mockResolvedValueOnce(draft("Save 90%"))
    .mockResolvedValueOnce(draft("Hi {{first_name}}"));
  for (const error of [/unavailable/, /could not be read/, /figures/]) {
    expect(await campaign.writeGuidedSequence(input)).toMatchObject({ ok: false, error: expect.stringMatching(error) });
  }
  expect(await campaign.writeGuidedSequence(input)).toMatchObject({ ok: true, emails: [{ body: expect.stringContaining("there") }] });
  expect(db.calls).toHaveLength(0);
});

test("AI steps require approval, release failed claims and cannot reuse a taken draft", async () => {
  const input = form({ brief: "Introduce the pilot", tone: "direct", position: "first" });
  api.ai.mockResolvedValue(JSON.stringify({ subject: "Hello", body: "Welcome" }));
  await expect(campaign.draftStepWithAi(id, input)).rejects.toThrow("AI draft ready");
  expect(db.all("POST:ai_drafts")[0].body).toMatchObject({ organization_id: "org", created_by: "actor", campaign_id: id });
  await expect(campaign.applyAiDraftAsStep(id, other, form(copy))).rejects.toThrow("not found");
  expect(db.all("POST:append_campaign_step")).toHaveLength(0);
  db.rows["PATCH:ai_drafts"] = [{ id: other }];
  db.failures.add("POST:append_campaign_step");
  await expect(campaign.applyAiDraftAsStep(id, other, form(copy))).rejects.toThrow("Could not add");
  expect(db.all("PATCH:ai_drafts").at(-1)?.body).toEqual({ status: "draft", approved_at: null, approved_by: null });
  db.failures.clear();
  await expect(campaign.applyAiDraftAsStep(id, other, form(copy))).rejects.toThrow("Step added");
  expect(query("PATCH:ai_drafts")).toMatchObject({ ...scope, status: "eq.draft", kind: "eq.step" });
  await expect(campaign.discardAiDraft(id, other)).rejects.toThrow("discarded");
});

test("guided drafts disambiguate existing names and report a failed enrollment on the saved draft", async () => {
  db.rows["GET:campaigns"] = [{ name: "Pilot" }, { name: "Pilot (2)" }];
  db.rows["GET:contacts"] = [{ id, email: "one@example.org" }];
  const audience = await campaign.previewGuidedAudience("all");
  if (audience.status !== "ready") throw Error("Missing preview");
  const values = form({ ...settings, mailbox: other, audience: "all", audience_fingerprint: audience.fingerprint,
    emails: JSON.stringify([{ subject: "Hello", body: "Welcome", waitDays: 0 }]) });
  db.failures.add("POST:enroll_contacts");
  await expect(campaign.createGuidedCampaign(values)).rejects.toThrow(id + "?error=gd.enrollFailed");
  expect(db.all("POST:campaigns")[0].body.name).toBe("Pilot (3)");
  expect(db.all("PATCH:campaigns")).toHaveLength(0);
});

test("sender saves check the previous selection and AI outages do not persist a draft", async () => {
  db.rows["POST:save_reviewed_senders"] = 1;
  await expect(campaign.saveSenders(id, form({ previousSenders: "[]", mailbox: other }))).rejects.toThrow("cm.senderSaved");
  expect(db.all("POST:save_reviewed_senders")[0].body).toMatchObject({ p_expected: [], p_mailbox_ids: [other] });
  api.ai.mockRejectedValueOnce(Error("offline"));
  await expect(campaign.draftStepWithAi(id, form({ brief: "A new offer for teams", tone: "formal", position: "first" }))).rejects.toThrow("AI unavailable");
  expect(db.all("POST:ai_drafts")).toHaveLength(0);
});
