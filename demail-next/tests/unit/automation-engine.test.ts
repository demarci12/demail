import { beforeEach, expect, test, vi } from "vitest";
import { runAutomations } from "@/lib/automations/engine";
import { id, other, workflowDb } from "./workflow-db";

const ai = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/run", () => ({ aiCall: ai, aiErrorMessage: () => "unavailable" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
let db: ReturnType<typeof workflowDb>;
const run = (nodes: unknown[]) => ({
  id: "run", organization_id: "org", automation_id: "flow", contact_id: id, current_node: "s0",
  attempts: 2, log: [], graph: { version: 1, trigger: { type: "contact_created" }, start: "s0", nodes },
});
const actions = (...items: unknown[]) => run(items.map((action,i) => ({
  id: "s" + i, kind: "action", action, next: i + 1 < items.length ? "s" + (i + 1) : null,
})));
const condition = (check: unknown) => run([
  { id: "s0", kind: "condition", test: check, yes: "wait", no: null },
  { id: "wait", kind: "wait", minutes: 5, next: "end" },
  { id: "end", kind: "wait", minutes: 1, next: null },
]);
const claim = (...jobs: unknown[]) => { db.rows["POST:automation_claim_runs"] = jobs; };
const saves = () => db.all("PATCH:automation_runs");
beforeEach(() => {
  ai.mockReset();
  db = workflowDb();
  db.rows["POST:automation_dispatch"] = 1;
  db.rows["GET:contacts"] = [{ id, email: "one@example.org", company: "Pilot", custom_fields: { keep: true } }];
  db.rows["PATCH:automation_runs"] = [{ id: "run" }];
});

test("scopes actions and saves a bounded audit log against the running attempt", async () => {
  const job = actions(
    { type: "add_label", label_id: other }, { type: "remove_label", label_id: other },
    { type: "update_field", field: "custom.plan", value: "paid" },
    { type: "update_field", field: "company", value: "New" },
    { type: "enroll_campaign", campaign_id: other }, { type: "stop_enrollment", campaign_id: other },
    { type: "suppress" }, { type: "outgoing_webhook" }, { type: "notify_members", message: "Ready" },
  );
  claim({ ...job, log: Array(80).fill({ node: "old" }) });
  db.rows["POST:enroll_contacts"] = 0;
  expect(await runAutomations()).toMatchObject({ started: 1, claimed: 1, done: 1 });
  expect(db.all("PATCH:contacts")[0].body).toEqual({ custom_fields: { keep: true, plan: "paid" } });
  expect(db.all("PATCH:campaign_contacts")[0].query.get("status")).toBe("eq.active");
  expect(db.all("POST:suppressed_recipients")[0].body).toMatchObject({ organization_id: "org", email: "one@example.org" });
  expect(db.all("POST:enqueue_webhook_event")[0].body).toMatchObject({ p_org: "org", p_payload: { run_id: "run", contact_id: id } });
  const save = saves()[0];
  expect(Object.fromEntries(save.query)).toMatchObject({ organization_id: "eq.org", status: "eq.running", attempts: "eq.2", current_node: "eq.s0", id: "eq.run" });
  expect(save.body).toMatchObject({ status: "done", lease_until: null, current_node: null });
  expect(save.body.log).toHaveLength(80);
  expect(JSON.stringify(save.body.log)).toContain("not enrolled");
});

test("branches on contact facts and labels, waits, then resumes at the stored node", async () => {
  const job = condition({ type: "field_compare", field: "company", op: "eq", value: "Pilot" });
  claim(job, condition({ type: "label_has", label_id: other }), { ...job, current_node: "end" });
  expect(await runAutomations()).toMatchObject({ waiting: 1, done: 2 });
  expect(saves()[0].body).toMatchObject({ current_node: "end", attempts: 0, status: "pending" });
  expect(saves()[1].body.log).toMatchObject([{ note: "label_has: no" }]);
});

test("a failed label lookup cannot take the negative branch", async () => {
  db.failures.add("GET:contact_labels");
  claim(condition({ type: "label_has", label_id: other }));
  expect(await runAutomations()).toMatchObject({ failed: 1 });
  expect(saves()[0].body.error).toBe("Label lookup failed");
});

test("keeps unavailable AI distinct from a negative answer", async () => {
  const job = condition({ type: "ai_yes_no", question: "Interested?" });
  ai.mockResolvedValueOnce("Yes.").mockRejectedValueOnce(Error("private"));
  claim(job, job);
  expect(await runAutomations()).toMatchObject({ waiting: 1, failed: 1 });
  expect(saves()[1].body.error).toBe("AI question not answered: unavailable");
});

test("yields long runs at the step budget", async () => {
  claim(actions(...Array(26).fill({ type: "notify_members", message: "Hi" })));
  expect(await runAutomations()).toMatchObject({ more: 1 });
  expect(db.all("POST:automation_notices")).toHaveLength(25);
  expect(saves()[0].body).toMatchObject({ status: "pending", current_node: "s25" });
});

test("isolates malformed jobs, failed actions and missing contacts", async () => {
  const job = actions({ type: "suppress" });
  db.failures.add("POST:suppressed_recipients");
  claim({ ...job, graph: {} }, { ...job, current_node: "gone" }, job,
    { ...job, contact_id: other }, { ...condition({ type: "ai_yes_no", question: "OK?" }), contact_id: other });
  expect(await runAutomations()).toMatchObject({ failed: 5 });
  expect(saves().map(c => c.body.error)).toEqual([
    "The automation graph is invalid.", "Step is missing", "Suppress failed", "Contact is gone", "Contact is gone",
  ]);
});

test.each(["lost claim", "database error"])("reports %s after processing other claims without double-saving", async mode => {
  const job = condition({ type: "random_split", percent: 50 });
  claim(job, { ...job, id: "second" });
  if (mode === "lost claim") db.rows["PATCH:automation_runs"] = [];
  else db.failures.add("PATCH:automation_runs");
  await expect(runAutomations()).rejects.toThrow("checkpoint was not saved");
  expect(saves().map(c => c.query.get("id"))).toEqual(["eq.run","eq.second"]);
});

test("reports dispatch and claim failures", async () => {
  db.failures.add("POST:automation_dispatch");
  await expect(runAutomations()).rejects.toThrow("dispatch failed");
  db.failures.clear();
  db.failures.add("POST:automation_claim_runs");
  await expect(runAutomations()).rejects.toThrow("claim failed");
});

test("an empty run requires a null checkpoint and a thrown write never becomes a second update", async () => {
  const empty = { ...run([]), current_node: null, graph: { version: 1, start: null, nodes: [], trigger: { type: "contact_created" } } };
  claim(empty);
  expect(await runAutomations()).toMatchObject({ done: 1 });
  expect(saves()[0].query.get("current_node")).toBe("is.null");
  const from = vi.spyOn(db.client, "from").mockImplementation(() => { throw Error("offline"); });
  await expect(runAutomations()).rejects.toThrow("checkpoint was not saved");
  expect(from).toHaveBeenCalledTimes(1);
  from.mockRestore();
});
