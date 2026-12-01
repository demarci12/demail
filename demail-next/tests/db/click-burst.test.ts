import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, expectDenied, type Db } from "./harness";

let db: Db;
let orgId: string;
let ownerId: string;
let campaignId: string;
let contactId: string;
const source = "a".repeat(64);
const otherSource = "b".repeat(64);
const first = "https://example.test/a";
const second = "https://example.test/b";

const svc = <T>(fn: () => Promise<T>) => asRole(db, "service_role", null, fn);
const queue = async (id: string, url: string, key = source, reason: string | null = null) =>
  Boolean((await svc(() => db.query<{ queued: string | null }>(
    "select public.queue_tracking_click($1, $2, $3, $4, null) as queued", [id, url, key, reason],
  ))).rows[0].queued);
const finalize = async (limit = 200) =>
  (await svc(() => db.query<{ n: number }>("select public.finalize_tracking_clicks($1) as n", [limit]))).rows[0].n;
const clicks = async (id: string) =>
  (await db.query<{ url: string; counted: boolean; filter_reason: string | null }>(
    "select url, counted, filter_reason from public.tracking_events where message_id = $1 order by created_at, id", [id],
  )).rows;

async function message(status = "sent", campaign = campaignId) {
  const id = randomUUID();
  await db.query(
    "insert into public.messages (id, organization_id, campaign_id, contact_id, status, idempotency_key) values ($1,$2,$3,$4,$5,$6)",
    [id, orgId, campaign, contactId, status, id],
  );
  return id;
}

async function age(id: string) {
  await db.query("update app_private.pending_tracking_clicks set received_at = received_at - interval '6 seconds' where message_id = $1", [id]);
}

beforeAll(async () => {
  db = await createDb();
  ({ orgId, ownerId } = await createOrg(db));
  campaignId = (await db.query<{ id: string }>(
    "insert into public.campaigns (organization_id, name) values ($1, 'Campaign') returning id", [orgId],
  )).rows[0].id;
  contactId = (await db.query<{ id: string }>(
    "insert into public.contacts (organization_id, email) values ($1, 'person@example.test') returning id", [orgId],
  )).rows[0].id;
  const graph = JSON.stringify({
    version: 1, trigger: { type: "link_clicked" }, start: "wait",
    nodes: [{ id: "wait", kind: "wait", minutes: 5, next: null }],
  });
  await db.query(
    "insert into public.automations (organization_id, name, trigger_type, graph, enabled) values ($1, 'On click', 'link_clicked', $2::jsonb, true)",
    [orgId, graph],
  );
});
afterAll(async () => db?.close());

test("holds candidate events, then inserts only filtered events for a same-source burst", async () => {
  const id = await message();
  expect(await queue(id, first)).toBe(true);
  expect(await finalize()).toBe(0);
  expect(await clicks(id)).toEqual([]);
  expect(await queue(id, second)).toBe(true);
  await age(id);
  expect(await finalize()).toBe(2);
  expect(await clicks(id)).toEqual(expect.arrayContaining([
    { url: first, counted: false, filter_reason: "burst" },
    { url: second, counted: false, filter_reason: "burst" },
  ]));
  expect((await db.query("select id from public.automation_events where type = 'link_clicked'")).rows).toEqual([]);
  expect(await finalize()).toBe(0);
});

test("repeats and isolated sources finalize once through the existing automation trigger", async () => {
  const id = await message();
  const isolated = await message();
  for (const [messageId, url, key] of [[id, first, source], [id, first, source], [id, second, otherSource], [isolated, second, source]]) {
    expect(await queue(messageId, url, key)).toBe(true);
  }
  await age(id);
  await age(isolated);
  expect(await finalize(1)).toBe(1);
  expect(await finalize()).toBe(3);
  expect(await finalize()).toBe(0);
  expect((await clicks(id)).map((row) => row.counted)).toEqual([true, true, true]);
  expect((await clicks(isolated)).map((row) => row.counted)).toEqual([true]);
  expect((await db.query("select id from public.automation_events where type = 'link_clicked'")).rows).toHaveLength(4);
});

test("keeps earlier prefiltered signals and disregards clicks outside the five second window", async () => {
  const id = await message();
  expect(await queue(id, first, source, "prefetch")).toBe(true);
  expect(await queue(id, second)).toBe(true);
  await age(id);
  expect(await queue(id, first)).toBe(true);
  expect(await finalize()).toBe(2);
  expect(await clicks(id)).toEqual(expect.arrayContaining([
    { url: first, counted: false, filter_reason: "prefetch" },
    { url: second, counted: false, filter_reason: "burst" },
  ]));
  await age(id);
  expect(await finalize()).toBe(1);
  expect((await clicks(id)).filter((row) => row.counted)).toEqual([{ url: first, counted: true, filter_reason: null }]);

  expect(await queue(id, second)).toBe(true);
  await db.query("update app_private.pending_tracking_clicks set received_at = now() - interval '25 hours' where message_id = $1", [id]);
  expect(await finalize()).toBe(0);
  expect((await clicks(id)).filter((row) => row.counted)).toEqual([{ url: first, counted: true, filter_reason: null }]);
  expect((await db.query("select id from app_private.pending_tracking_clicks where message_id = $1", [id])).rows).toEqual([]);
});

test("shares the event cap with the compatible immediate RPC", async () => {
  const id = await message();
  await db.query(
    "insert into public.tracking_events (organization_id, message_id, type, counted) select $1, $2, 'open', false from generate_series(1, 198)",
    [orgId, id],
  );
  expect(await queue(id, first)).toBe(true);
  const immediate = async () => (await svc(() => db.query<{ ok: boolean }>(
    "select public.record_tracking_event($1, 'open', null, false, 'bot', null) as ok", [id],
  ))).rows[0].ok;
  expect(await immediate()).toBe(true);
  expect(await immediate()).toBe(false);
  expect(await queue(id, second)).toBe(false);
  await age(id);
  expect(await finalize()).toBe(1);
  expect(await immediate()).toBe(false);
});

test("only service RPCs can stage or finalize, and source keys never land in tracking history", async () => {
  const id = await message();
  const unsent = await message("queued");
  expect(await queue(unsent, first)).toBe(false);
  expect(await queue(id, first, "127.0.0.1")).toBe(false);
  await expectDenied(asRole(db, "authenticated", ownerId, () => db.query("select * from app_private.pending_tracking_clicks")));
  await expectDenied(svc(() => db.query("select * from app_private.pending_tracking_clicks")));
  await expectDenied(asRole(db, "authenticated", ownerId, () => db.query("select public.queue_tracking_click($1, $2, $3, null, null)", [id, first, source])));
  await expectDenied(asRole(db, "anon", null, () => db.query("select public.finalize_tracking_clicks(10)")));
  expect(await queue(id, first)).toBe(true);
  await age(id);
  expect(await finalize()).toBe(1);
  expect((await db.query("select source_key from app_private.pending_tracking_clicks where message_id = $1", [id])).rows).toEqual([]);
  const history = (await db.query<{ event: string }>("select row_to_json(t)::text as event from public.tracking_events t where message_id = $1", [id])).rows[0];
  expect(history.event).not.toContain(source);
});

test.each(["opened", "clicked"])("a campaign %s condition waits for a pending click", async (condition) => {
  const campaign = (await db.query<{ id: string }>(
    "insert into public.campaigns (organization_id, name) values ($1, $2) returning id", [orgId, condition],
  )).rows[0].id;
  const enrollment = (await db.query<{ id: string }>(
    "insert into public.campaign_contacts (organization_id, campaign_id, contact_id, created_at) values ($1, $2, $3, now() - interval '1 minute') returning id",
    [orgId, campaign, contactId],
  )).rows[0].id;
  const step = (await db.query<{ id: string }>(
    "insert into public.campaign_steps (organization_id, campaign_id, position, type, branch_condition, yes_action, no_action) values ($1, $2, 0, 'branch', $3, 'end', 'next') returning id",
    [orgId, campaign, condition],
  )).rows[0].id;
  const decide = async () => (await svc(() => db.query<{ result: boolean | null }>(
    "select public.decide_branch($1, $2) as result", [enrollment, step],
  ))).rows[0].result;
  const id = await message("sent", campaign);
  expect(await queue(id, first)).toBe(true);
  expect(await decide()).toBeNull();
  if (condition === "clicked") expect(await queue(id, second)).toBe(true);
  await age(id);
  expect(await finalize()).toBe(condition === "clicked" ? 2 : 1);
  expect(await decide()).toBe(condition === "opened");
});

test.each([false, true])("a visit stays anonymous until its click is classified (burst %s)", async (burst) => {
  const { public_key: tracker } = (await db.query<{ public_key: string }>(
    "insert into public.site_trackers (organization_id, name, domains) values ($1, 'Site', array['example.test']) returning public_key",
    [orgId],
  )).rows[0];
  const visitor = randomUUID();
  const id = await message();
  const click = (await svc(() => db.query<{ id: string }>(
    "select public.queue_tracking_click($1, $2, $3, null, null) as id", [id, first, source],
  ))).rows[0].id;
  const record = (key: string) => svc(() => db.query<{ result: string }>(
    "select public.record_site_view_for_click($1, 'bucket', $2, 'example.test', '/a', null, true, $3, $4) as result",
    [tracker, key, id, click],
  ));
  const contactFor = async (key: string) => (await db.query<{ contact_id: string | null }>(
    "select contact_id from public.site_visitors where visitor_key = $1", [key],
  )).rows[0].contact_id;
  expect((await record(visitor)).rows).toEqual([{ result: "ok" }]);
  expect(await contactFor(visitor)).toBeNull();
  expect((await db.query("select pv.id from public.site_page_views pv join public.site_visitors v on v.id = pv.visitor_id where v.visitor_key = $1", [visitor])).rows).toHaveLength(1);
  if (burst) expect(await queue(id, second)).toBe(true);
  await age(id);
  expect(await finalize()).toBe(burst ? 2 : 1);
  expect(await contactFor(visitor)).toBe(burst ? null : contactId);
  const laterVisitor = randomUUID();
  expect((await record(laterVisitor)).rows).toEqual([{ result: "ok" }]);
  expect(await contactFor(laterVisitor)).toBe(burst ? null : contactId);
});
