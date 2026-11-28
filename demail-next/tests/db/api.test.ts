import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, expectDenied, type Db } from "./harness";

let db: Db;
let a: { orgId: string; ownerId: string };
let b: { orgId: string; ownerId: string };
let memberA: string;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

beforeAll(async () => {
  db = await createDb();
  a = await createOrg(db, undefined, "Org A");
  b = await createOrg(db, undefined, "Org B");
  memberA = await createUser(db);
  await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [a.orgId, memberA]);
  await db.query("insert into public.contacts (organization_id, email) values ($1, 'a@a.example'), ($2, 'b@b.example')", [a.orgId, b.orgId]);
});
afterAll(async () => {
  await db.close();
});

const createKey = (user: string, org: string, prefix: string, secret: string) =>
  asRole(db, "authenticated", user, () => db.query("select public.create_api_key($1, 'k', $2, $3, array['contacts:read']) as id", [org, prefix, hash(secret)]));

describe("api keys", () => {
  test("an owner creates a key; a plain member cannot, and cannot see keys", async () => {
    await createKey(a.ownerId, a.orgId, "dml_aaaaaaaa", "secret-a");
    await expectDenied(createKey(memberA, a.orgId, "dml_bbbbbbbb", "x"));
    await expectDenied(createKey(b.ownerId, a.orgId, "dml_cccccccc", "x"));
    const seen = await asRole(db, "authenticated", memberA, () => rows("select id from public.api_keys"));
    expect(seen).toEqual([]);
  });
  test("nobody signed in can read the secret hash", async () => {
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select secret_hash from public.api_keys")));
    const own = await asRole(db, "authenticated", a.ownerId, () => rows("select prefix from public.api_keys"));
    expect(own).toEqual([{ prefix: "dml_aaaaaaaa" }]);
    const other = await asRole(db, "authenticated", b.ownerId, () => rows("select prefix from public.api_keys"));
    expect(other).toEqual([]);
  });
  test("a key of org A resolves to org A and its scoped reads never return org B rows", async () => {
    const key = await asRole(db, "service_role", null, () => rows<{ organization_id: string }>("select organization_id from public.api_keys where prefix = 'dml_aaaaaaaa' and secret_hash = $1", [hash("secret-a")]));
    expect(key).toHaveLength(1);
    const org = key[0].organization_id;
    expect(org).toBe(a.orgId);
    const contacts = await asRole(db, "service_role", null, () => rows<{ email: string }>("select email from public.contacts where organization_id = $1", [org]));
    expect(contacts).toEqual([{ email: "a@a.example" }]);
    const wrong = await asRole(db, "service_role", null, () => rows("select 1 from public.api_keys where prefix = 'dml_aaaaaaaa' and secret_hash = $1", [hash("nope")]));
    expect(wrong).toEqual([]);
  });
  test("rate buckets count per key and only the service role can call the function", async () => {
    const [{ id }] = await rows<{ id: string }>("select id from public.api_keys limit 1");
    const hit = () => asRole(db, "service_role", null, () => db.query<{ n: number }>("select public.api_rate_hit($1) as n", [id]));
    expect((await hit()).rows[0].n).toBe(1);
    expect((await hit()).rows[0].n).toBe(2);
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select public.api_rate_hit($1)", [id])));
    await expectDenied(asRole(db, "anon", null, () => db.query("select public.api_rate_hit($1)", [id])));
  });
});

describe("webhooks", () => {
  let endpointA: string;
  test("owner adds an endpoint; the sealed secret is unreadable and a member sees nothing", async () => {
    const r = await asRole(db, "authenticated", a.ownerId, () =>
      db.query<{ id: string }>("select public.create_webhook_endpoint($1, 'https://hooks.example.com/x', null, array['contact.created','unsubscribe'], 'sealed') as id", [a.orgId]),
    );
    endpointA = r.rows[0].id;
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select secret_sealed from public.webhook_endpoints")));
    expect(await asRole(db, "authenticated", memberA, () => rows("select id from public.webhook_endpoints"))).toEqual([]);
    await expectDenied(asRole(db, "authenticated", memberA, () => db.query("select public.create_webhook_endpoint($1, 'https://h.example.com/', null, array['unsubscribe'], 's')", [a.orgId])));
    await expect(db.query("insert into public.webhook_endpoints (organization_id, url, events, secret_sealed) values ($1, 'http://h.example.com', array['unsubscribe'], 's')", [a.orgId])).rejects.toThrow();
  });
  test("events enqueue only for the same workspace and subscribed types", async () => {
    await createOrgContact(a.orgId, "new@a.example");
    await createOrgContact(b.orgId, "new@b.example");
    await db.query("insert into public.suppressed_recipients (organization_id, email, source) values ($1, 'u@a.example', 'unsubscribe'), ($1, 'bounce@a.example', 'bounce')", [a.orgId]);
    const d = await rows<{ endpoint_id: string; organization_id: string; event_type: string }>("select endpoint_id, organization_id, event_type from public.webhook_deliveries order by event_type");
    expect(d.map((x) => x.event_type)).toEqual(["contact.created", "unsubscribe"]);
    expect(d.every((x) => x.endpoint_id === endpointA && x.organization_id === a.orgId)).toBe(true);
  });
  test("enqueue and claim are service-role only; claim leases the rows", async () => {
    await expectDenied(asRole(db, "authenticated", a.ownerId, () => db.query("select public.enqueue_webhook_event($1, 'unsubscribe', '{}')", [a.orgId])));
    const first = await asRole(db, "service_role", null, () => rows<{ attempts: number; url: string }>("select attempts, url from public.claim_webhook_deliveries(10)"));
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({ attempts: 1, url: "https://hooks.example.com/x" });
    expect(await asRole(db, "service_role", null, () => rows("select * from public.claim_webhook_deliveries(10)"))).toEqual([]);
  });
});

async function createOrgContact(org: string, email: string) {
  await db.query("insert into public.contacts (organization_id, email) values ($1, $2)", [org, email]);
}
void randomUUID;
