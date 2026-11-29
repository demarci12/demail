import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, expectDenied, type Db } from "./harness";

let db: Db;
let a: { orgId: string; ownerId: string };
let b: { orgId: string; ownerId: string };
let viewer: string;
let autoA: string;
let contactA: string;
const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const svc = <T>(fn: () => Promise<T>) => asRole(db, "service_role", null, fn);
const graph = (type = "contact_created", extra: Record<string, unknown> = {}) =>
  JSON.stringify({ version: 1, trigger: { type, ...extra }, start: "w", nodes: [{ id: "w", kind: "wait", minutes: 5, next: null }] });

beforeAll(async () => {
  db = await createDb();
  a = await createOrg(db, undefined, "Org A");
  b = await createOrg(db, undefined, "Org B");
  viewer = await createUser(db);
  await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'viewer')", [a.orgId, viewer]);
  autoA = (
    await asRole(db, "authenticated", a.ownerId, () =>
      db.query<{ id: string }>("insert into public.automations (organization_id, name, trigger_type, graph, enabled) values ($1, 'A1', 'contact_created', $2::jsonb, true) returning id", [a.orgId, graph()]),
    )
  ).rows[0].id;
  await asRole(db, "authenticated", b.ownerId, () =>
    db.query("insert into public.automations (organization_id, name, trigger_type, graph) values ($1, 'B1', 'contact_created', $2::jsonb)", [b.orgId, graph()]),
  );
});
afterAll(async () => {
  await db.close();
});

describe("tenant isolation", () => {
  test("org A cannot see org B automations, and the hook secret column is unreadable", async () => {
    const mine = await asRole(db, "authenticated", a.ownerId, () => rows<{ name: string }>("select name from public.automations"));
    expect(mine).toEqual([{ name: "A1" }]);
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select hook_secret_hash from public.automations")));
  });
  test("a viewer reads but cannot write; nobody writes into another org", async () => {
    const seen = await asRole(db, "authenticated", viewer, () => rows("select id from public.automations"));
    expect(seen).toHaveLength(1);
    await expectDenied(asRole(db, "authenticated", viewer, () => db.query("update public.automations set enabled = false")));
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("insert into public.automations (organization_id, name, trigger_type, graph) values ($1, 'x', 'contact_created', $2::jsonb)", [b.orgId, graph()])));
  });
  test("the version and trigger must match in the database too", async () => {
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query(`insert into public.automations (organization_id, name, trigger_type, graph) values ($1, 'v', 'contact_created', '{"version":2,"trigger":{"type":"contact_created"},"start":null,"nodes":[]}')`, [a.orgId])));
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("insert into public.automations (organization_id, name, trigger_type, graph) values ($1, 'v', 'label_added', $2::jsonb)", [a.orgId, graph()])));
  });
  test("events, runs and queue functions are closed to signed-in users", async () => {
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select * from public.automation_events")));
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select public.automation_dispatch(10)")));
    await expectDenied(asRole(db, "anon", null, () => db.query("select * from public.automation_claim_runs(10)")));
  });
});

describe("events, dispatch, guard and leases", () => {
  test("a new contact writes an event only for orgs with an enabled automation", async () => {
    await svc(() => db.query("insert into public.contacts (organization_id, email) values ($1, 'one@a.example'), ($2, 'one@b.example')", [a.orgId, b.orgId]));
    const ev = await svc(() => rows<{ organization_id: string }>("select organization_id from public.automation_events"));
    expect(ev).toEqual([{ organization_id: a.orgId }]);
  });
  test("dispatch starts one run; org B (automation off) gets none", async () => {
    const n = await svc(() => rows<{ n: number }>("select public.automation_dispatch(50) as n"));
    expect(n[0].n).toBe(1);
    const runs = await svc(() => rows<{ status: string; contact_id: string; organization_id: string }>("select status, contact_id, organization_id from public.automation_runs"));
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe("pending");
    expect(runs[0].organization_id).toBe(a.orgId);
    contactA = runs[0].contact_id;
  });
  test("the loop guard skips a second run for the same contact within a day", async () => {
    await svc(() => db.query("insert into public.automation_events (organization_id, type, contact_id) values ($1, 'contact_created', $2)", [a.orgId, contactA]));
    await svc(() => db.query("select public.automation_dispatch(50)"));
    const runs = await svc(() => rows<{ status: string; error: string | null }>("select status, error from public.automation_runs order by created_at, id"));
    expect(runs.filter((r) => r.status === "skipped").map((r) => r.error)).toEqual(["loop guard"]);
  });
  test("the daily cap skips runs once the workspace has reached it", async () => {
    await db.exec("create or replace function public.automation_daily_cap() returns integer language sql immutable as 'select 1'");
    await svc(() => db.query("insert into public.contacts (organization_id, email) values ($1, 'two@a.example')", [a.orgId]));
    await svc(() => db.query("select public.automation_dispatch(50)"));
    const skipped = await svc(() => rows<{ error: string }>("select error from public.automation_runs where error = 'daily cap'"));
    expect(skipped).toHaveLength(1);
    await db.exec("create or replace function public.automation_daily_cap() returns integer language sql immutable as 'select 2000'");
  });
  test("a claim leases a run so a second claim gets nothing; an expired lease is claimable again", async () => {
    const first = await svc(() => rows<{ id: string; attempts: number }>("select id, attempts from public.automation_claim_runs(10)"));
    expect(first).toHaveLength(1);
    expect(first[0].attempts).toBe(1);
    expect(await svc(() => rows("select id from public.automation_claim_runs(10)"))).toHaveLength(0);
    await svc(() => db.query("update public.automation_runs set lease_until = now() - interval '1 minute' where id = $1", [first[0].id]));
    const again = await svc(() => rows<{ attempts: number }>("select attempts from public.automation_claim_runs(10)"));
    expect(again[0].attempts).toBe(2);
  });
  test("a run of an automation that is off is skipped, and runs of org A stay invisible to org B", async () => {
    await svc(() => db.query("update public.automation_runs set status = 'pending', lease_until = null where status = 'running'"));
    await svc(() => db.query("update public.automations set enabled = false where id = $1", [autoA]));
    expect(await svc(() => rows("select id from public.automation_claim_runs(10)"))).toHaveLength(0);
    const off = await svc(() => rows("select id from public.automation_runs where error = 'automation off'"));
    expect(off).toHaveLength(1);
    expect(await asRole(db, "authenticated", b.ownerId, () => rows("select id from public.automation_runs"))).toEqual([]);
    expect((await asRole(db, "authenticated", a.ownerId, () => rows("select id from public.automation_runs"))).length).toBeGreaterThan(0);
  });
  test("reply intent filters only match a classified reply of that intent", async () => {
    await svc(() => db.query("update public.automations set enabled = true, trigger_type = 'reply_received', graph = $2::jsonb where id = $1", [autoA, graph("reply_received", { intent: "interested" })]));
    await svc(() => db.query("insert into public.automation_events (organization_id, type, contact_id, payload) values ($1, 'reply_received', $2, '{}'), ($1, 'reply_classified', $2, '{\"intent\":\"other\"}'), ($1, 'reply_classified', $2, '{\"intent\":\"interested\"}')", [a.orgId, contactA]));
    const before = (await svc(() => rows<{ n: string }>("select count(*) as n from public.automation_runs")))[0].n;
    await svc(() => db.query("select public.automation_dispatch(50)"));
    const after = (await svc(() => rows<{ n: string }>("select count(*) as n from public.automation_runs")))[0].n;
    expect(Number(after) - Number(before)).toBe(1);
  });
});
