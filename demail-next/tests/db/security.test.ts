import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, expectDenied, type Db } from "./harness";

let db: Db;
let orgA: string;
let orgB: string;
let owner: string;
let viewer: string;
let member: string;
let ownerB: string;

const addMember = (org: string, user: string, role: string) =>
  db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, $3)", [org, user, role]);

beforeAll(async () => {
  db = await createDb();
  // The stub jwt has no assurance level; let tests set one.
  await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('sub', auth.uid(), 'email', nullif(current_setting('request.jwt.claim.email', true), ''), 'aal', nullif(current_setting('request.jwt.claim.aal', true), '')) $$`);
  ({ orgId: orgA, ownerId: owner } = await createOrg(db, undefined, "A"));
  ({ orgId: orgB, ownerId: ownerB } = await createOrg(db, undefined, "B"));
  viewer = await createUser(db);
  member = await createUser(db);
  await addMember(orgA, viewer, "viewer");
  await addMember(orgA, member, "member");
});
afterAll(async () => {
  await db.close();
});

describe("viewer role", () => {
  test("a viewer reads but cannot insert contacts, campaigns, mailboxes or labels", async () => {
    const c = await asRole(db, "authenticated", member, () =>
      db.query<{ id: string }>("insert into public.contacts (organization_id, email) values ($1, 'a@example.com') returning id", [orgA]),
    );
    await asRole(db, "authenticated", viewer, async () => {
      expect((await db.query("select id from public.contacts where organization_id = $1", [orgA])).rows).toHaveLength(1);
      await expectDenied(db.query("insert into public.contacts (organization_id, email) values ($1, 'b@example.com')", [orgA]));
      await expectDenied(db.query("insert into public.campaigns (organization_id, name) values ($1, 'x')", [orgA]));
      await expectDenied(db.query("insert into public.mailboxes (organization_id, email) values ($1, 'm@example.com')", [orgA]));
      await expectDenied(db.query("insert into public.labels (organization_id, name) values ($1, 'x')", [orgA]));
      await expectDenied(db.query("update public.contacts set email = 'z@example.com' where id = $1", [c.rows[0].id]));
      await expectDenied(db.query("delete from public.contacts where id = $1", [c.rows[0].id]));
    });
    const after = await db.query("select email from public.contacts where id = $1", [c.rows[0].id]);
    expect(after.rows).toEqual([{ email: "a@example.com" }]);
  });

  test("a member can still write, and no write policy is left open to viewers", async () => {
    await asRole(db, "authenticated", member, () => db.query("insert into public.labels (organization_id, name) values ($1, 'ok')", [orgA]));
    const left = await db.query(
      `select tablename, policyname from pg_policies where schemaname = 'public' and cmd <> 'SELECT' and (qual ~ 'is_org_member\\(' or with_check ~ 'is_org_member\\(')`,
    );
    expect(left.rows).toEqual([]);
  });

  test("requiring two-factor blocks writes from a session below aal2", async () => {
    await asRole(db, "authenticated", owner, () => db.query("insert into public.workspace_security (organization_id, require_two_factor) values ($1, true)", [orgA]));
    await asRole(db, "authenticated", member, () => expectDenied(db.query("insert into public.labels (organization_id, name) values ($1, 'blocked')", [orgA])));
    await db.query("select set_config('request.jwt.claim.aal', 'aal2', false)");
    await asRole(db, "authenticated", member, () => db.query("insert into public.labels (organization_id, name) values ($1, 'allowed')", [orgA]));
    await db.query("select set_config('request.jwt.claim.aal', '', false)");
  });

  test("with two-factor required, an owner without the second step cannot switch it off, invite people or create API keys", async () => {
    const tries: [string, unknown[]][] = [
      ["update public.workspace_security set require_two_factor = false where organization_id = $1", [orgA]],
      ["update public.organizations set name = 'Taken' where id = $1", [orgA]],
      ["select public.create_invitation($1, 'friend@example.com', 'admin')", [orgA]],
      ["select public.create_api_key($1, 'k', 'dk_12345678', $2, array['contacts:read'])", [orgA, "a".repeat(64)]],
      ["update public.organization_members set role = 'admin' where organization_id = $1 and role = 'viewer'", [orgA]],
    ];
    for (const [sql, args] of tries) await asRole(db, "authenticated", owner, () => expectDenied(db.query(sql, args)));
    // The gate page still has to see that the requirement is on.
    const seen = await asRole(db, "authenticated", owner, () => db.query("select require_two_factor from public.workspace_security where organization_id = $1", [orgA]));
    expect(seen.rows).toEqual([{ require_two_factor: true }]);
    // Another workspace without the requirement is not affected.
    expect((await asRole(db, "authenticated", ownerB, () => db.query("update public.organizations set name = 'B' where id = $1", [orgB]))).affectedRows).toBe(1);
    await db.query("select set_config('request.jwt.claim.aal', 'aal2', false)");
    for (const on of [false, true])
      expect((await asRole(db, "authenticated", owner, () => db.query("update public.workspace_security set require_two_factor = $2 where organization_id = $1", [orgA, on]))).affectedRows).toBe(1);
    await db.query("select set_config('request.jwt.claim.aal', '', false)");
  });

  test("only an owner can change workspace security settings", async () => {
    await asRole(db, "authenticated", member, () => expectDenied(db.query("update public.workspace_security set require_two_factor = false where organization_id = $1", [orgA])));
    const r = await db.query<{ require_two_factor: boolean }>("select require_two_factor from public.workspace_security where organization_id = $1", [orgA]);
    expect(r.rows[0].require_two_factor).toBe(true);
  });
});

describe("audit log", () => {
  let eventA: string;
  beforeAll(async () => {
    const r = await db.query<{ id: string }>(
      "insert into public.audit_events (organization_id, actor, action) values ($1, $2, 'member.invited'), ($3, $4, 'member.invited') returning id",
      [orgA, owner, orgB, ownerB],
    );
    eventA = r.rows[0].id;
  });

  test("owners read their own workspace's events only; members and viewers read none", async () => {
    // This workspace requires two-factor by now, so the owner needs the second step to read the log.
    await db.query("select set_config('request.jwt.claim.aal', 'aal2', false)");
    await asRole(db, "authenticated", owner, async () => {
      const r = await db.query<{ organization_id: string }>("select organization_id from public.audit_events");
      expect(r.rows.map((x) => x.organization_id)).toEqual([orgA]);
    });
    await db.query("select set_config('request.jwt.claim.aal', '', false)");
    for (const u of [member, viewer]) {
      await asRole(db, "authenticated", u, async () => {
        expect((await db.query("select id from public.audit_events")).rows).toHaveLength(0);
      });
    }
  });

  test("nobody but the service role can insert, update or delete events", async () => {
    for (const u of [owner, member, viewer]) {
      await asRole(db, "authenticated", u, async () => {
        await expectDenied(db.query("insert into public.audit_events (organization_id, action) values ($1, 'x')", [orgA]));
        await expectDenied(db.query("update public.audit_events set action = 'x' where id = $1", [eventA]));
        await expectDenied(db.query("delete from public.audit_events where id = $1", [eventA]));
      });
    }
    await asRole(db, "anon", null, () => expectDenied(db.query("select id from public.audit_events")));
    await asRole(db, "service_role", null, () => db.query("insert into public.audit_events (organization_id, action) values ($1, 'ok')", [orgA]));
  });

  test("the purge honours each workspace's retention and is not callable by users", async () => {
    await db.query("insert into public.audit_events (organization_id, action, created_at) values ($1, 'old', now() - interval '100 days'), ($2, 'old', now() - interval '100 days')", [orgA, orgB]);
    await db.query("update public.workspace_security set audit_retention_days = 30 where organization_id = $1", [orgA]);
    await asRole(db, "authenticated", owner, () => expectDenied(db.query("select public.purge_audit_events()")));
    await asRole(db, "service_role", null, () => db.query("select public.purge_audit_events()"));
    const left = await db.query<{ organization_id: string; action: string }>("select organization_id, action from public.audit_events where action = 'old'");
    expect(left.rows).toEqual([{ organization_id: orgB, action: "old" }]);
  });
});
