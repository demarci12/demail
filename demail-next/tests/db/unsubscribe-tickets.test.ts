import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, expectDenied, type Db } from "./harness";

let db: Db;
let org: string;
let owner: string;
let otherOrg: string;
let contact: string;
let campaign: string;

const digest = "a".repeat(64);
const expired = "b".repeat(64);
const issue = (value: string, workspace: string, target: string, when = "now()") =>
  db.query<{ ready: boolean }>(`select public.ensure_unsubscribe_ticket($1, $2, $3, ${when}) as ready`, [value, workspace, target]);
const apply = (value: string) => db.query<{ applied: boolean }>("select public.apply_unsubscribe_ticket($1) as applied", [value]);

beforeAll(async () => {
  db = await createDb();
  ({ orgId: org, ownerId: owner } = await createOrg(db));
  ({ orgId: otherOrg } = await createOrg(db));
  contact = (await db.query<{ id: string }>(
    "insert into public.contacts (organization_id, email) values ($1, 'user@example.org') returning id", [org],
  )).rows[0].id;
  campaign = (await db.query<{ id: string }>(
    "insert into public.campaigns (organization_id, name) values ($1, 'Draft') returning id", [org],
  )).rows[0].id;
});

afterAll(async () => {
  await db.close();
});

test("ticket storage and RPCs are private, with a tenant-bound contact", async () => {
  for (const role of ["anon", "authenticated"] as const) {
    await asRole(db, role, role === "authenticated" ? owner : null, async () => {
      await expectDenied(db.query("select digest from public.unsubscribe_tickets"));
      await expectDenied(issue(digest, org, contact));
      await expectDenied(apply(digest));
      await expectDenied(db.query("select public.purge_unsubscribe_tickets()"));
    });
  }
  await asRole(db, "service_role", null, async () => {
    await expect(issue(digest, otherOrg, contact)).rejects.toMatchObject({ code: "23503" });
    expect((await issue(digest, org, contact)).rows).toEqual([{ ready: true }]);
    expect((await issue(digest, otherOrg, contact)).rows).toEqual([{ ready: false }]);
  });
});

test("issuer retries and indefinite response retries preserve the original expiry and converge", async () => {
  await db.query(
    "insert into public.campaign_contacts (organization_id, contact_id, campaign_id, next_send_at) values ($1, $2, $3, now())",
    [org, contact, campaign],
  );
  const readExpiry = () => db.query("select expires_at::text from public.unsubscribe_tickets where digest = $1", [digest]);
  const first = await readExpiry();
  await asRole(db, "service_role", null, async () => {
    expect((await issue(digest, org, contact)).rows).toEqual([{ ready: true }]);
    expect((await apply(digest)).rows).toEqual([{ applied: true }]);
    expect((await apply(digest)).rows).toEqual([{ applied: true }]);
  });
  expect((await readExpiry()).rows).toEqual(first.rows);
  expect((await db.query("select email, source from public.suppressed_recipients where organization_id = $1", [org])).rows)
    .toEqual([{ email: "user@example.org", source: "unsubscribe" }]);
  expect((await db.query("select subscribed from public.contacts where id = $1", [contact])).rows)
    .toEqual([{ subscribed: false }]);
  expect((await db.query("select status, next_send_at from public.campaign_contacts where contact_id = $1", [contact])).rows)
    .toEqual([{ status: "stopped", next_send_at: null }]);
});

test("expiry excludes redemption and purge does not let an old delivery reissue a ticket", async () => {
  await db.query(
    "insert into public.unsubscribe_tickets (digest, organization_id, contact_id, expires_at) values ($1, $2, $3, now())",
    [expired, org, contact],
  );
  await asRole(db, "service_role", null, async () => {
    expect((await apply(expired)).rows).toEqual([{ applied: false }]);
    await db.query("select public.purge_unsubscribe_tickets()");
    expect((await issue(expired, org, contact, "now() - interval '366 days'")).rows).toEqual([{ ready: false }]);
    expect((await db.query("select digest from public.unsubscribe_tickets where digest = $1", [expired])).rows).toEqual([]);
  });
});
