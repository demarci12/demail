// Exports one workspace through the real download route and imports the file into others through the real server action.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { readArchive, type Archive } from "@/lib/import/archive";
import { importedId } from "@/lib/import/apply";
import { contactsAllowed, GROUPS, kindsFor, prepare, runImport, type Group, type SendBatch } from "@/lib/import/plan";
import { asRole, createDb, createOrg, createUser, type Db } from "./harness";
import { testClient } from "./supabase-client";

type Session = { org: string; user: string; canManage: boolean };
const state = vi.hoisted(() => ({ session: null as unknown, db: null as unknown, hook: undefined as undefined | ((verb: string, table: string) => void) }));
vi.mock("@/lib/org", () => ({
  getOrgContext: async () => {
    const s = state.session as Session;
    return { supabase: testClient(state.db as Db, "authenticated", s.user, state.hook), user: { id: s.user }, org: { id: s.org, name: "Org" }, canManage: s.canManage };
  },
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => testClient(state.db as Db, "service_role", null, state.hook) }));
vi.mock("@/lib/audit", () => ({ recordAudit: async () => {} }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key }));

import { importBatch, startImport } from "@/app/app/settings/data/actions";
import { GET } from "@/app/app/settings/data/export/route";

let db: Db;
let a: { orgId: string; ownerId: string };
let archive: Archive;
const ids: Record<string, string> = {};
const FUTURE = "2099-01-01T00:00:00+00:00";

const q = async <T>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;
const add = async (org: string, table: string, values: Record<string, unknown>) => {
  const keys = Object.keys(values);
  const [row] = await q<{ id: string }>(`insert into public.${table} (organization_id, ${keys.join(", ")}) values ($1, ${keys.map((_, i) => `$${i + 2}`).join(", ")}) returning *`, [org, ...Object.values(values)]);
  return row.id;
};
const login = (org: { orgId: string; ownerId: string }, canManage = true) => { state.session = { org: org.orgId, user: org.ownerId, canManage } satisfies Session; };
async function download() {
  const response = await GET();
  return new Blob([await response.arrayBuffer()]);
}
const send = (workspace: string, check = false): SendBatch => (batch) => importBatch({ workspace, kind: batch.kind, rows: batch.rows, check });
const load = (org: string, file = archive, groups: readonly Group[] = GROUPS, check = false) => runImport(prepare(file, Date.now()), kindsFor(groups, file), send(org, check));
const TABLES = ["contacts", "labels", "contact_labels", "suppressed_recipients", "suppressed_domains", "email_templates", "campaigns", "campaign_steps", "campaign_step_variants", "segments", "pipelines", "pipeline_stages", "deals", "deal_tasks"];
const snapshot = async (org: string) => {
  const out: Record<string, unknown> = {};
  for (const table of TABLES) out[table] = (await q<{ j: string }>(`select to_jsonb(x)::text as j from public.${table} x where organization_id = $1 order by 1`, [org])).map((r) => r.j);
  return out;
};
const contact = async (org: string, email: string) => (await q<Record<string, unknown>>("select * from public.contacts where organization_id = $1 and email = $2", [org, email]))[0];
const block = async (org: string, email: string) => (await q<{ source: string; expires_at: Date | null }>("select source, expires_at from public.suppressed_recipients where organization_id = $1 and email = $2", [org, email]))[0];

beforeAll(async () => {
  db = await createDb();
  state.db = db;
  a = await createOrg(db, undefined, "Source");
  const o = a.orgId;
  ids.label = await add(o, "labels", { name: "VIP", color: "#112233" });
  ids.ann = await add(o, "contacts", { email: "ann@good.com", first_name: "Ann", phone: "+36 1 234", company: "=cmd", custom_fields: { city: "Pécs", n: 3 }, timezone: "Europe/Budapest" });
  await add(o, "contacts", { email: "gone@good.com", subscribed: false });
  await add(o, "contacts", { email: "blocked@good.com" });
  await add(o, "contacts", { email: "temp@good.com" });
  await add(o, "contacts", { email: "someone@bad.com" });
  await add(o, "contacts", { email: "bounce@good.com", verify_status: "invalid" });
  await db.query("insert into public.contact_labels (contact_id, label_id, organization_id) values ($1, $2, $3)", [ids.ann, ids.label, o]);
  await add(o, "suppressed_recipients", { email: "blocked@good.com", source: "unsubscribe", reason: "- asked\nus to stop" });
  await add(o, "suppressed_recipients", { email: "temp@good.com", source: "manual", expires_at: FUTURE });
  await add(o, "suppressed_recipients", { email: "old@good.com", source: "manual", expires_at: "2020-01-01T00:00:00Z" });
  await add(o, "suppressed_domains", { domain: "bad.com" });
  await add(o, "email_templates", { name: "Hello", subject: "Hi {{first_name}}", body_plain: "- one\n- two\n\n'quoted', \"text\"" });
  const mailbox = await add(o, "mailboxes", { email: "me@source.com", from_name: "Me", provider: "google", status: "active" });
  ids.campaign = await add(o, "campaigns", { name: "Spring", daily_limit: 40, send_days: 62, timezone: "Europe/Budapest" });
  const step = (position: number, v: Record<string, unknown>) => add(o, "campaign_steps", { campaign_id: ids.campaign, position, ...v });
  ids.first = await step(0, { type: "email", subject: "Hi", body_plain: "First" });
  await step(1, { type: "wait", wait_seconds: 86400 });
  ids.last = await step(3, { type: "email", subject: "Bye", body_plain: "Last" });
  await step(2, { type: "branch", branch_condition: "opened", yes_action: "step", yes_step_id: ids.last, no_action: "end" });
  await add(o, "campaign_step_variants", { step_id: ids.first, label: "B", subject: "Hey", body_plain: "Second try" });
  await db.query("insert into public.campaign_mailboxes (campaign_id, mailbox_id, organization_id) values ($1, $2, $3)", [ids.campaign, mailbox, o]);
  await add(o, "campaign_contacts", { campaign_id: ids.campaign, contact_id: ids.ann, next_send_at: "2026-01-01T00:00:00Z" });
  await db.query("update public.campaigns set status = 'active' where id = $1", [ids.campaign]);
  await add(o, "segments", { name: "VIPs", rules: { match: "all", conditions: [{ field: "label", op: "has", value: ids.label }] }, campaign_id: ids.campaign, live: true });
  ids.pipeline = await add(o, "pipelines", { name: "Sales" });
  ids.stage = await add(o, "pipeline_stages", { pipeline_id: ids.pipeline, name: "Talking", position: 1 });
  ids.deal = await add(o, "deals", { pipeline_id: ids.pipeline, stage_id: ids.stage, contact_id: ids.ann, campaign_id: ids.campaign, name: "Big one", value: 1200.5, currency: "HUF", owner_id: a.ownerId });
  await add(o, "deal_tasks", { deal_id: ids.deal, title: "Call", due_at: FUTURE, assigned_to: a.ownerId });
  login(a);
  archive = await readArchive(await download());
});
beforeEach(() => { state.hook = undefined; });
afterAll(() => db.close());

test("the export reads back complete and unchanged", () => {
  expect(Object.values(archive.tables).every((t) => t.complete)).toBe(true);
  expect(archive.tables.email_templates.rows[0].body_plain).toBe("- one\n- two\n\n'quoted', \"text\"");
  const ann = archive.tables.contacts.rows.find((r) => r.email === "ann@good.com");
  expect(ann).toMatchObject({ phone: "+36 1 234", company: "=cmd" });
});

describe("into another workspace, twice", () => {
  let b: { orgId: string; ownerId: string };
  let first: Awaited<ReturnType<typeof load>>;
  beforeAll(async () => {
    state.hook = undefined;
    b = await createOrg(db, undefined, "Target");
    // Already here: one plain contact, one the file unsubscribed, one with a shorter block and one that is blocked only here.
    await add(b.orgId, "contacts", { email: "ann@good.com", first_name: "Mine" });
    await add(b.orgId, "contacts", { email: "gone@good.com", first_name: "Mine" });
    await add(b.orgId, "suppressed_recipients", { email: "blocked@good.com", source: "manual", expires_at: "2020-01-01T00:00:00Z" });
    await add(b.orgId, "contacts", { email: "blocked@good.com" });
    await add(b.orgId, "suppressed_recipients", { email: "bounce@good.com", source: "complaint" });
    await add(b.orgId, "suppressed_recipients", { email: "temp@good.com", source: "manual" });
    login(b);
  });

  test("checking first writes nothing and predicts the result", async () => {
    const before = await snapshot(b.orgId);
    const check = await load(b.orgId, archive, GROUPS, true);
    expect(check.error).toBeNull();
    expect(await snapshot(b.orgId)).toEqual(before);
    first = await load(b.orgId);
    expect(first.error).toBeNull();
    expect(first.totals).toEqual(check.totals);
  });

  test("blocks and unsubscribes win over what is here, and the longer block stays", async () => {
    expect(await block(b.orgId, "blocked@good.com")).toMatchObject({ expires_at: null });
    expect(await block(b.orgId, "temp@good.com")).toMatchObject({ expires_at: null });
    expect(await block(b.orgId, "bounce@good.com")).toMatchObject({ source: "complaint", expires_at: null });
    expect(await block(b.orgId, "gone@good.com")).toMatchObject({ source: "unsubscribe", expires_at: null });
    expect(await block(b.orgId, "old@good.com")).toBeUndefined();
    const subscribed = await q<{ email: string }>("select email from public.contacts where organization_id = $1 and subscribed", [b.orgId]);
    expect(subscribed.map((r) => r.email)).toEqual(["ann@good.com"]);
    expect(await contact(b.orgId, "someone@bad.com")).toMatchObject({ subscribed: false });
    expect(await contact(b.orgId, "bounce@good.com")).toMatchObject({ verify_status: "invalid", subscribed: false });
  });

  test("an existing contact keeps its own data and labels", async () => {
    const ann = await contact(b.orgId, "ann@good.com");
    expect(ann).toMatchObject({ first_name: "Mine", company: null, custom_fields: {} });
    expect(await q("select 1 from public.contact_labels where contact_id = $1", [ann.id])).toEqual([]);
  });

  test("campaigns are drafts with steps, variants and remapped conditions, and nobody in them", async () => {
    const [c] = await q<{ id: string; status: string; daily_limit: number }>("select * from public.campaigns where organization_id = $1", [b.orgId]);
    expect(c).toMatchObject({ id: importedId(b.orgId, "campaigns", ids.campaign), status: "draft", daily_limit: 40 });
    const steps = await q<{ id: string; type: string; yes_step_id: string | null }>("select id, type, yes_step_id from public.campaign_steps where campaign_id = $1 order by position", [c.id]);
    expect(steps.map((s) => s.type)).toEqual(["email", "wait", "branch", "email"]);
    expect(steps[2].yes_step_id).toBe(steps[3].id);
    expect(await q("select label, subject from public.campaign_step_variants where step_id = $1", [steps[0].id])).toEqual([{ label: "B", subject: "Hey" }]);
    for (const table of ["campaign_mailboxes", "campaign_contacts", "mailboxes", "messages"]) expect(await q(`select 1 from public.${table} where organization_id = $1`, [b.orgId])).toEqual([]);
    expect(await q("select 1 from public.organization_members where organization_id = $1", [b.orgId])).toHaveLength(1);
  });

  test("segments and deals point at this workspace's own rows", async () => {
    const [label] = await q<{ id: string }>("select id from public.labels where organization_id = $1", [b.orgId]);
    const [segment] = await q<{ rules: { conditions: { value: string }[] }; live: boolean; campaign_id: null }>("select * from public.segments where organization_id = $1", [b.orgId]);
    expect(segment).toMatchObject({ live: false, campaign_id: null });
    expect(segment.rules.conditions[0].value).toBe(label.id);
    const [deal] = await q<Record<string, unknown>>("select * from public.deals where organization_id = $1", [b.orgId]);
    expect(deal).toMatchObject({ contact_id: (await contact(b.orgId, "ann@good.com")).id, campaign_id: importedId(b.orgId, "campaigns", ids.campaign), owner_id: null, currency: "HUF", value: "1200.50" });
    expect(await q("select title, assigned_to from public.deal_tasks where organization_id = $1", [b.orgId])).toEqual([{ title: "Call", assigned_to: null }]);
  });

  test("the second run changes nothing at all", async () => {
    const before = await snapshot(b.orgId);
    const again = await load(b.orgId);
    expect(again.error).toBeNull();
    expect(Object.values(again.totals).map((c) => c.added)).toEqual(Object.values(again.totals).map(() => 0));
    expect(await snapshot(b.orgId)).toEqual(before);
  });

  test("the source workspace is untouched", async () => {
    const [c] = await q<{ status: string }>("select status from public.campaigns where organization_id = $1", [a.orgId]);
    expect(c.status).toBe("active");
    expect(await q("select 1 from public.contacts where organization_id = $1", [a.orgId])).toHaveLength(6);
  });
});

test("importing a file into the workspace it came from adds nothing", async () => {
  login(a);
  const before = await snapshot(a.orgId);
  const { totals, error } = await load(a.orgId);
  expect(error).toBeNull();
  expect(Object.values(totals).reduce((n, c) => n + c.added, 0)).toBe(0);
  expect(await snapshot(a.orgId)).toEqual(before);
});

test("new contacts arrive with their data and labels, and an interrupted import continues where it stopped", async () => {
  const c = await createOrg(db);
  login(c);
  for (const table of ["contact_labels", "campaign_steps", "deals"]) {
    state.hook = (verb, name) => { if (verb === "insert" && name === table) throw Object.assign(new Error("lost"), { code: "08006" }); };
    const stopped = await load(c.orgId);
    expect(stopped.error, table).toBe("im.errServer");
    // At every point where it can stop, nobody blocked in the file is mailable.
    const subscribed = await q<{ email: string }>("select email from public.contacts where organization_id = $1 and subscribed", [c.orgId]);
    expect(subscribed.every((r) => ["ann@good.com", "bounce@good.com"].includes(r.email))).toBe(true);
    expect(await q("select 1 from public.campaigns x where organization_id = $1 and not exists (select 1 from public.campaign_steps s where s.campaign_id = x.id)", [c.orgId])).toEqual([]);
  }
  state.hook = undefined;
  expect((await load(c.orgId)).error).toBeNull();
  const ann = await contact(c.orgId, "ann@good.com");
  expect(ann).toMatchObject({ first_name: "Ann", company: "=cmd", phone: "+36 1 234", timezone: "Europe/Budapest", custom_fields: { city: "Pécs", n: 3 }, subscribed: true, created_by: c.ownerId });
  expect(await q("select l.name from public.contact_labels cl join public.labels l on l.id = cl.label_id where cl.contact_id = $1", [ann.id])).toEqual([{ name: "VIP" }]);
  for (const table of ["contacts", "campaigns", "deals", "deal_tasks"]) {
    const count = async (org: string) => (await q(`select 1 from public.${table} where organization_id = $1`, [org])).length;
    expect(await count(c.orgId), table).toBe(await count(a.orgId));
  }
});

test("deals join a pipeline of the same name, which only gains the missing stage", async () => {
  const c = await createOrg(db);
  login(c);
  const pipeline = await add(c.orgId, "pipelines", { name: "sales" });
  await add(c.orgId, "pipeline_stages", { pipeline_id: pipeline, name: "New", position: 4 });
  await load(c.orgId, archive, ["deals"]);
  expect(await q("select name, position from public.pipeline_stages where organization_id = $1 order by position", [c.orgId])).toEqual([{ name: "New", position: 4 }, { name: "Talking", position: 5 }]);
  expect(await q("select pipeline_id, contact_id, campaign_id from public.deals where organization_id = $1", [c.orgId])).toEqual([{ pipeline_id: pipeline, contact_id: null, campaign_id: null }]);
});

test("without whole block lists contacts are never brought in, even when asked for", async () => {
  const c = await createOrg(db);
  login(c);
  for (const table of ["suppressed_recipients", "suppressed_domains"] as const) {
    const partial: Archive = { ...archive, tables: { ...archive.tables, [table]: { ...archive.tables[table], complete: false } } };
    expect(contactsAllowed(partial)).toBe(false);
    const { totals } = await load(c.orgId, partial);
    expect(totals.contacts).toBeUndefined();
  }
  expect(await q("select 1 from public.contacts where organization_id = $1", [c.orgId])).toEqual([]);
});

test("a wildcard in a blocked address touches only that address", async () => {
  const c = await createOrg(db);
  login(c);
  await add(c.orgId, "contacts", { email: "axb@good.com" });
  await add(c.orgId, "suppressed_recipients", { email: "a_b@good.com", source: "manual", expires_at: "2020-01-01T00:00:00Z" });
  await add(c.orgId, "suppressed_recipients", { email: "ayb@good.com", source: "manual", expires_at: "2020-01-01T00:00:00Z" });
  expect(await importBatch({ workspace: c.orgId, kind: "blocked", check: false, rows: [{ email: "a_b@good.com", expires_at: null }] })).toEqual({ counts: { added: 1, existing: 0, skipped: 0 } });
  expect(await block(c.orgId, "a_b@good.com")).toMatchObject({ expires_at: null });
  expect((await block(c.orgId, "ayb@good.com")).expires_at).not.toBeNull();
  expect(await contact(c.orgId, "axb@good.com")).toMatchObject({ subscribed: true });
});

describe("who may import", () => {
  const rows = [{ email: "x@y.com" }];
  test("members, viewers and outsiders are refused", async () => {
    const c = await createOrg(db);
    const member = await createUser(db);
    await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [c.orgId, member]);
    state.session = { org: c.orgId, user: member, canManage: false };
    expect(await importBatch({ workspace: c.orgId, kind: "blocked", rows, check: false })).toEqual({ error: "im.errRole" });
    expect(await startImport(c.orgId, ["contacts"])).toEqual({ error: "im.errRole" });
    state.session = { org: c.orgId, user: await createUser(db), canManage: true };
    expect(await importBatch({ workspace: c.orgId, kind: "blocked", rows, check: false })).toEqual({ error: "im.errRole" });
    expect(await block(c.orgId, "x@y.com")).toBeUndefined();
  });
  test("two-step sign-in is required when the workspace asks for it", async () => {
    const c = await createOrg(db);
    await asRole(db, "postgres", null, () => db.query("insert into public.workspace_security (organization_id, require_two_factor) values ($1, true)", [c.orgId]));
    login(c);
    expect(await importBatch({ workspace: c.orgId, kind: "blocked", rows, check: false })).toEqual({ error: "im.errRole" });
  });
  test("a batch meant for another workspace, an unknown kind, extra rows and bad rows are refused", async () => {
    const c = await createOrg(db);
    login(c);
    expect(await importBatch({ workspace: a.orgId, kind: "blocked", rows, check: false })).toEqual({ error: "im.errWorkspace" });
    for (const bad of [
      { kind: "mailboxes", rows }, { kind: "blocked", rows: Array(201).fill(rows[0]) }, { kind: "blocked", rows: [{ email: "nope" }] }, { kind: "blocked", rows: [] },
      { kind: "contacts", rows: [{ id: "1", email: "x@y.com", custom_fields: {} }] },
    ]) expect(await importBatch({ workspace: c.orgId, check: false, ...bad })).toEqual({ error: "im.errBatch" });
  });
  test("ids, workspace and status smuggled into a row are ignored", async () => {
    const c = await createOrg(db);
    login(c);
    const id = randomUUID();
    const answer = await importBatch({ workspace: c.orgId, kind: "contacts", check: false, rows: [{ id, organization_id: a.orgId, email: "new@y.com", custom_fields: {}, subscribed: true, created_by: a.ownerId, verify_status: "valid" }] });
    expect(answer).toEqual({ counts: { added: 1, existing: 0, skipped: 0 } });
    expect(await contact(c.orgId, "new@y.com")).toMatchObject({ id: importedId(c.orgId, "contacts", id), verify_status: null, created_by: c.ownerId });
    expect(await contact(a.orgId, "new@y.com")).toBeUndefined();
  });
});
