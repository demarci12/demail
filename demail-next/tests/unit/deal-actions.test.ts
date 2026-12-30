import { beforeEach, expect, test, vi } from "vitest";
import { recordAudit } from "@/lib/audit";
import * as deals from "@/app/app/deals/actions";
import { form, id, other, workflowDb } from "./workflow-db";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/org", () => ({ getOrgContext: async () => db.ctx }));
let db: ReturnType<typeof workflowDb>;
const stage = { id: other, pipeline_id: "pipe", position: 4 };
const deal = { id, pipeline_id: "pipe", stage_id: id };
const input = { name: " Pilot ", value: "12,34", stage_id: other };
beforeEach(() => {
  vi.clearAllMocks();
  db = workflowDb();
  Object.assign(db.rows, {
    "GET:pipeline_stages": [stage], "GET:deals": [deal], "GET:contacts": [{ id }],
    "POST:deals": [deal], "GET:deal_tasks": [{ done_at: null }], "HEAD:pipeline_stages": [stage, deal],
  });
});

test("records a workspace deal, normalizes values and clears an optional contact", async () => {
  await expect(deals.createDeal(form({ ...input, contact_email: "A_B@example.org" }))).rejects.toThrow("Deal created");
  expect(db.all("GET:contacts")[0].query.get("email")).toBe("ilike.a\\_b@example.org");
  expect(db.all("POST:deals")[0].body).toMatchObject({
    organization_id: "org", owner_id: "actor", stage_id: other, value: 12.34, name: "Pilot", contact_id: id,
  });
  await expect(deals.updateDeal(id, form({ name: "New" }))).rejects.toThrow("msg=");
  expect(db.all("PATCH:deals")[0].body).toMatchObject({ contact_id: null, value: null });
  expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "deal.updated", actor: "actor" }));
});

test.each([{ name: "" }, { value: "-1" }, { currency: "bad" }, { expected_close_date: "today" }, { stage_id: "" }])(
  "invalid deal fields cannot be persisted %j", async fields => {
    await expect(deals.createDeal(form({ ...input, ...fields }))).rejects.toThrow("error=");
    expect(db.all("POST:deals")).toHaveLength(0);
  });

test("viewers, foreign pipelines and failed saves do not create audit events", async () => {
  db.ctx.canWrite = false;
  await expect(deals.createDeal(form(input))).rejects.toThrow("Viewers");
  expect(await deals.moveDeal(id, other)).toEqual({ ok: false });
  expect(db.calls).toHaveLength(0);
  db.ctx.canWrite = true;
  db.rows["GET:pipeline_stages"] = [{ ...stage, pipeline_id: "other" }];
  expect(await deals.moveDeal(id, other)).toEqual({ ok: false });
  db.rows["GET:pipeline_stages"] = [stage];
  db.failures.add("PATCH:deals");
  expect(await deals.moveDeal(id, other)).toEqual({ ok: false });
  db.failures.add("POST:deals");
  await expect(deals.createDeal(form(input))).rejects.toThrow("not in this workspace");
  expect(recordAudit).not.toHaveBeenCalled();
});

test("moves, closes, reopens and deletes only the selected workspace deal", async () => {
  await expect(deals.moveDealForm(id, form(input))).rejects.toThrow("Stage changed");
  for (const status of ["lost", "won", "open"] as const) {
    await expect(deals.setDealOutcome(id, status, form({ lost_reason: "cost" }))).rejects.toThrow("msg=");
  }
  expect(db.all("PATCH:deals").map(c => c.body)).toMatchObject([
    { stage_id: other }, { status: "lost", lost_reason: "cost", won_at: null },
    { status: "won", lost_reason: null, lost_at: null }, { status: "open", won_at: null, lost_at: null },
  ]);
  await expect(deals.deleteDeal(id)).rejects.toThrow("Deal deleted");
  for (const c of db.calls) expect(c.query.get("organization_id")).toBe("eq.org");
});

test("assigns tasks, toggles completion and rejects an external return URL", async () => {
  await expect(deals.addTask(id, form({ title: "Call", due: "2027-01-03" }))).rejects.toThrow("Task added");
  expect(db.all("POST:deal_tasks")[0].body).toMatchObject({ assigned_to: "actor", due_at: "2027-01-03T23:59:00Z" });
  await expect(deals.toggleTask(id, "https://example.org")).rejects.toThrow(/^\/app\/deals$/);
  db.rows["GET:deal_tasks"] = [{ done_at: "yesterday" }];
  await expect(deals.toggleTask(id, "/app/deals/tasks")).rejects.toThrow("/app/deals/tasks");
  expect(db.all("PATCH:deal_tasks").map(c => c.body.done_at)).toEqual([expect.any(String), null]);
  await expect(deals.deleteTask(id, other)).rejects.toThrow(other);
  expect(db.all("DELETE:deal_tasks")[0].query.get("id")).toBe("eq." + id);
});

test("appends, edits and reorders stages before moving affected deals on deletion", async () => {
  await expect(deals.addStage(id, form(input))).rejects.toThrow("msg=");
  expect(db.all("POST:pipeline_stages")[0].body.position).toBe(5);
  await expect(deals.updateStage(other, form({ name: "Offer", color: "#0284c7" }))).rejects.toThrow("msg=");
  db.rows["GET:pipeline_stages"] = [stage, deal];
  await expect(deals.shiftStage(other, 1)).rejects.toThrow("/app/deals/stages");
  expect(db.all("PATCH:pipeline_stages").slice(1).map(c => c.body.position)).toEqual([1, 2]);
  db.rows["HEAD:deals"] = [deal];
  await expect(deals.deleteStage(other, form())).rejects.toThrow("error=");
  expect(db.all("DELETE:pipeline_stages")).toHaveLength(0);
  await expect(deals.deleteStage(other, form({ move_to: id }))).rejects.toThrow("msg=");
  expect(db.all("PATCH:deals")[0].body).toMatchObject({ stage_id: id });
  expect(db.all("DELETE:pipeline_stages")).toHaveLength(1);
});
