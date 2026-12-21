import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, expectDenied, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); });
afterAll(async () => { await db.close(); });

async function contacts(orgId: string, n: number, custom = "{}") {
  const { rows } = await db.query<{ id: string }>(
    "insert into public.contacts (organization_id, email, custom_fields) select $1, 'c' || i || '-' || gen_random_uuid() || '@acme.example', $3::jsonb from generate_series(1, $2::int) i returning id",
    [orgId, n, custom],
  );
  return rows.map((r) => r.id);
}
const queue = (user: string, org: string, ids: string[], again = false) =>
  asRole(db, "authenticated", user, async () => (await db.query("select * from public.queue_contact_research($1, $2, 'hu', $3)", [org, ids, again])).rows[0]);
const claim = (contact: string | null = null) =>
  asRole(db, "service_role", null, async () => (await db.query<{ contact_id: string; attempts: number; lease_token: string }>("select * from public.claim_contact_research(20, $1)", [contact])).rows);
const setLine = (user: string, org: string, id: string, line: string, expected: string) =>
  asRole(db, "authenticated", user, async () => (await db.query<{ ok: boolean }>("select public.set_contact_opening_line($1, $2, $3, $4) as ok", [org, id, line, expected])).rows[0].ok);
const custom = async (id: string) => (await db.query<{ custom_fields: Record<string, string> }>("select custom_fields from public.contacts where id = $1", [id])).rows[0].custom_fields;

test("queueing skips answered contacts unless asked again, and stops at 50 a day", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const [first, ...rest] = await contacts(orgId, 60);
  expect(await queue(ownerId, orgId, [first])).toEqual({ queued: 1, skipped: 0, over_limit: 0 });
  expect(await queue(ownerId, orgId, [first], true)).toEqual({ queued: 0, skipped: 1, over_limit: 0 });
  await db.query("update public.contact_research set status = 'done' where contact_id = $1", [first]);
  expect(await queue(ownerId, orgId, [first])).toEqual({ queued: 0, skipped: 1, over_limit: 0 });
  expect(await queue(ownerId, orgId, [first], true)).toEqual({ queued: 1, skipped: 0, over_limit: 0 });
  expect(await queue(ownerId, orgId, rest)).toEqual({ queued: 48, skipped: 0, over_limit: 11 });
  const { rows: [left] } = await db.query<{ id: string }>("select id from public.contacts c where organization_id = $1 and not exists (select 1 from public.contact_research r where r.contact_id = c.id) limit 1", [orgId]);
  expect(await queue(ownerId, orgId, [left.id])).toEqual({ queued: 0, skipped: 0, over_limit: 1 });
});

test("viewers, strangers and direct writes are refused, and another workspace's contacts are ignored", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const other = await createOrg(db);
  const [mine] = await contacts(orgId, 1);
  const [theirs] = await contacts(other.orgId, 1);
  const viewer = await createUser(db);
  await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'viewer')", [orgId, viewer]);
  await expectDenied(queue(viewer, orgId, [mine]));
  await expectDenied(queue(other.ownerId, orgId, [mine]));
  expect(await queue(ownerId, orgId, [theirs])).toEqual({ queued: 0, skipped: 1, over_limit: 0 });
  await queue(ownerId, orgId, [mine]);
  const as = (user: string, sql: string) => asRole(db, "authenticated", user, () => db.query(sql));
  expect((await as(viewer, "select contact_id from public.contact_research")).rows).toHaveLength(1);
  expect((await as(other.ownerId, "select contact_id from public.contact_research")).rows).toHaveLength(0);
  await expectDenied(as(ownerId, "update public.contact_research set opening_line = 'x'"));
  await expectDenied(as(ownerId, "select * from public.claim_contact_research(1)"));
  await expectDenied(as(ownerId, "update public.contact_research_usage set contacts = 0"));
  await expectDenied(asRole(db, "anon", null, () => db.query("select * from public.contact_research")));
  expect(await setLine(viewer, orgId, mine, "x", "")).toBe(false);
  expect(await setLine(other.ownerId, orgId, mine, "x", "")).toBe(false);
});

test("a row is leased once, comes back after a lost worker and ends as failed on the third loss", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const [id] = await contacts(orgId, 1);
  await queue(ownerId, orgId, [id]);
  expect(await claim(id)).toHaveLength(1);
  expect(await claim(id)).toHaveLength(0);
  for (const attempts of [2, 3]) {
    await db.query("update public.contact_research set lease_until = now() - interval '1 second' where contact_id = $1", [id]);
    expect((await claim(id))[0].attempts).toBe(attempts);
  }
  await db.query("update public.contact_research set lease_until = now() - interval '1 second' where contact_id = $1", [id]);
  expect(await claim(id)).toHaveLength(0);
  const { rows } = await db.query("select status, reason from public.contact_research where contact_id = $1", [id]);
  expect(rows[0]).toEqual({ status: "failed", reason: "error" });
});

test("a new suggestion never changes the line in use, and saving never replaces a line somebody else changed", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const [id] = await contacts(orgId, 1, '{"website": "acme.example"}');
  await queue(ownerId, orgId, [id]);
  await claim(id);
  const finish = (line: string) => db.query("update public.contact_research set status = 'done', opening_line = $2 where contact_id = $1", [id, line]);
  await finish("Suggested line");
  expect(await custom(id)).toEqual({ website: "acme.example" });
  expect(await setLine(ownerId, orgId, id, "My own words", "")).toBe(true);
  await queue(ownerId, orgId, [id], true);
  await claim(id);
  await finish("Another suggestion");
  expect(await custom(id)).toEqual({ website: "acme.example", opening_line: "My own words" });
  expect(await setLine(ownerId, orgId, id, "Another suggestion", "")).toBe(false);
  expect((await custom(id)).opening_line).toBe("My own words");
  expect(await setLine(ownerId, orgId, id, " ", "My own words")).toBe(true);
  expect(await custom(id)).toEqual({ website: "acme.example" });
});
