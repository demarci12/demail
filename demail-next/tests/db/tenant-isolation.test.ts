import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, type Db } from "./harness";

let db: Db;
let org: string;
let owner: string;
let contact: string;
let stranger: string;
let campaign: string;
let step: string;

beforeAll(async () => {
  db = await createDb();
  ({ orgId: org, ownerId: owner } = await createOrg(db));
  // Someone who runs a workspace of their own.
  stranger = (await createOrg(db, undefined, "Other")).ownerId;
  const id = async (sql: string, args: unknown[]) => (await db.query<{ id: string }>(sql, args)).rows[0].id;
  contact = await id("insert into public.contacts (organization_id, email) values ($1, 'secret@example.com') returning id", [org]);
  campaign = await id("insert into public.campaigns (organization_id, name, status) values ($1, 'Secret', 'draft') returning id", [org]);
  step = await id("insert into public.campaign_steps (organization_id, campaign_id, position, type, subject, body_plain) values ($1, $2, 0, 'email', 's', 'b') returning id", [org, campaign]);
});
afterAll(async () => { await db.close(); });

describe("access rules", () => {
  test("every table has row security and every rule checks the member or the workspace", async () => {
    const open = await db.query("select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity");
    expect(open.rows).toEqual([]);
    const rules = (await db.query<{ tablename: string; policyname: string; roles: string; cmd: string; qual: string | null; with_check: string | null }>(
      "select tablename, policyname, roles::text, cmd, qual, with_check from pg_policies where schemaname = 'public'")).rows;
    expect(rules.length).toBeGreaterThan(100);
    const guarded = /is_org_member\(|has_org_role\(|can_write_org\(|user_id = auth\.uid\(\)|FROM my_workspaces\(\)|SELECT readable_org_ids\(\)/;
    const loose = rules.filter((r) => r.roles !== "{authenticated}" || (r.cmd !== "INSERT" && !guarded.test(r.qual ?? "")) || (r.cmd === "INSERT" && !guarded.test(r.with_check ?? "")) || (r.with_check !== null && !guarded.test(r.with_check)));
    expect(loose).toEqual([]);
  });

  test("a stranger can neither read nor change another workspace's rows in any table", async () => {
    const tables = (await db.query<{ t: string }>(
      "select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' where n.nspname = 'public' and c.relkind = 'r' order by 1")).rows.map((r) => r.t);
    const filled: string[] = [];
    for (const t of tables) {
      if ((await db.query(`select 1 from public.${t} where organization_id = $1 limit 1`, [org])).rows.length) filled.push(t);
      for (const sql of [`select * from public.${t} where organization_id = $1`, `delete from public.${t} where organization_id = $1`]) {
        const r = await asRole(db, "authenticated", stranger, () => db.query(sql, [org])).catch(() => null);
        expect((r?.rows.length ?? 0) + (r?.affectedRows ?? 0), sql).toBe(0);
      }
    }
    expect(filled).toEqual(expect.arrayContaining(["campaign_steps", "campaigns", "contacts", "organization_members"]));
  });
});

// How a stranger might call each function that runs with raised rights. A new one has to be added here.
const calls: Record<string, () => [string, unknown[]] | null> = {
  accept_agency_attach: () => ["$1, $2", ["x".repeat(43), org]],
  accept_invitation: () => ["$1", ["x".repeat(43)]],
  advisor_campaign_stats: () => ["$1", [org]],
  advisor_mailbox_stats: () => ["$1", [org]],
  agency_attach_preview: () => ["$1", ["x".repeat(43)]],
  can_write_org: () => ["$1", [org]],
  create_agency_attach_invite: () => ["$1", [org]],
  create_api_key: () => ["$1, 'k', 'dk_12345678', $2, array['contacts:read']", [org, "a".repeat(64)]],
  create_client_workspace: () => ["$1, 'Client'", [org]],
  create_connect_link: () => ["$1, 'l', 7, 1", [org]],
  create_invitation: () => ["$1, 'me@example.com', 'admin'", [org]],
  create_organization: () => null, // Makes the caller's own workspace.
  create_webhook_endpoint: () => ["$1, 'https://example.com/hook', null, array['reply.received'], 'sealed'", [org]],
  detach_client_workspace: () => ["$1", [org]],
  edit_campaign_step_order: () => ["$1, $2, $3, 'delete'", [org, campaign, step]],
  has_org_role: () => ["$1, array['owner']::public.member_role[]", [org]],
  is_org_member: () => ["$1", [org]],
  my_workspaces: () => ["", []],
  readable_org_ids: () => ["", []],
  queue_contact_research: () => ["$1, $2::uuid[], 'en', true", [org, `{${contact}}`]],
  save_pilot_feedback: () => ["$1, $2, null, 'continue'", [org, randomUUID()]],
  set_agency_mode: () => ["$1, true", [org]],
  undo_promotion: () => ["$1", [step]],
  workspace_agency: () => ["$1", [org]],
  workspace_branding: () => ["$1", [org]],
  workspace_pool_usage: () => ["$1", [org]],
};

describe("functions with raised rights", () => {
  test("each one members can call is listed here", async () => {
    const found = (await db.query<{ f: string }>(
      "select distinct p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute')")).rows.map((r) => r.f);
    expect(found.sort()).toEqual(Object.keys(calls).sort());
    const visitors = await db.query("select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype and has_function_privilege('anon', p.oid, 'execute')");
    expect(visitors.rows).toEqual([]);
  });

  test("none tells a stranger anything about another workspace or changes it", async () => {
    for (const [name, make] of Object.entries(calls)) {
      const call = make();
      if (!call) continue;
      const r = await asRole(db, "authenticated", stranger, () => db.query<Record<string, unknown>>(`select * from public.${name}(${call[0]})`, call[1])).catch((e: Error) => e.message);
      const text = typeof r === "string" ? "" : JSON.stringify(r.rows);
      expect(text, name).not.toMatch(/true|secret|Acme/i);
      expect(text, name).not.toContain(org);
    }
    const left = async (t: string) => Number((await db.query<{ n: number }>(`select count(*) as n from public.${t} where organization_id = $1`, [org])).rows[0].n);
    expect(await left("campaign_steps")).toBe(1);
    for (const t of ["api_keys", "webhook_endpoints", "contact_research", "invitations"]) expect(await left(t), t).toBe(0);
    const members = await db.query("select user_id from public.organization_members where organization_id = $1", [org]);
    expect(members.rows).toEqual([{ user_id: owner }]);
  });

  test("a signed-in person without any workspace sees nothing", async () => {
    const nobody = await createUser(db, `${randomUUID()}@example.com`);
    expect((await asRole(db, "authenticated", nobody, () => db.query("select * from public.my_workspaces()"))).rows).toEqual([]);
    expect((await asRole(db, "authenticated", nobody, () => db.query("select id from public.organizations"))).rows).toEqual([]);
  });
});

test("where two-step sign-in is required, a password alone opens nothing but the requirement itself", async () => {
  await db.exec(`create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('sub', auth.uid(), 'aal', nullif(current_setting('request.jwt.claim.aal', true), '')) $$`);
  await db.query("insert into public.workspace_security (organization_id, require_two_factor) values ($1, true)", [org]);
  const tables = (await db.query<{ t: string }>(
    "select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' where n.nspname = 'public' and c.relkind = 'r' order by 1")).rows.map((r) => r.t);
  const readable = async () => {
    const found: string[] = [];
    for (const t of tables) {
      const r = await asRole(db, "authenticated", owner, () => db.query(`select * from public.${t} where organization_id = $1`, [org])).catch(() => null);
      if (r?.rows.length) found.push(t);
    }
    return found;
  };
  expect(await readable()).toEqual(["workspace_security"]);
  // The workspace list still loads, so the app can show the page that asks for the second step.
  expect((await asRole(db, "authenticated", owner, () => db.query("select id from public.my_workspaces()"))).rows).toEqual([{ id: org }]);
  await db.query("select set_config('request.jwt.claim.aal', 'aal2', false)");
  expect(await readable()).toEqual(expect.arrayContaining(["campaign_steps", "campaigns", "contacts", "organization_members", "workspace_security"]));
  await db.query("select set_config('request.jwt.claim.aal', '', false)");
});
