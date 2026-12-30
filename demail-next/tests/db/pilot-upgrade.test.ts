import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { assertProductionSchema } from "../../scripts/production-schema";
import { asRole, createDb, createOrg, migrateDb, type Db } from "./harness";

let db: Db;
let org: string, owner: string, outsider: string, order: string, contact: string;
const version = (n: number) => "2026010100" + n + "00";

// Model the PostgREST column checks against the real privileges in each migration.
async function probe(ready: boolean) {
  const missing: string[] = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_local");
  vi.stubGlobal("fetch", async (input: URL) => {
    const table = input.pathname.split("/").at(-1)!;
    const columns = input.searchParams.get("select")!;
    if (!/^[a-z_]+$/.test(table) || !/^[a-z_0-9,]+$/.test(columns)) throw Error("Unexpected projection");
    try {
      await db.query("select " + columns + " from public." + table + " limit 0");
      return new Response(null, { headers: { "content-range": "*/0" } });
    } catch {
      missing.push(table);
      return new Response(null, { status: 400 });
    }
  });
  try {
    await asRole(db, "service_role", null, async () => {
      if (ready) await assertProductionSchema();
      else await expect(assertProductionSchema()).rejects.toThrow("Production schema verification failed");
    });
    return missing.sort();
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
}

beforeAll(async () => {
  const source = await createDb(version(95));
  let archive: Blob;
  try {
    ({ orgId: org, ownerId: owner } = await createOrg(source));
    outsider = (await createOrg(source)).ownerId;
    await source.exec("update public.campaign_dispatch_control set held=true");
    await source.query("insert into public.workspace_security(organization_id) values ($1)", [org]);
    contact = (await source.query<{id:string}>(
      "insert into public.contacts(organization_id,email) values ($1,'legacy@example.test') returning id", [org])).rows[0].id;
    await source.query(`with sender as (
      insert into public.mailboxes(organization_id,email,from_name,provider,status)
      values ($1,'sender@example.test','Example','google','active') returning id
    ) insert into public.mailbox_health(organization_id,mailbox_id,band) select $1,id,'paused' from sender`, [org]);
    await source.query("insert into public.delivery_events(organization_id,type,source) values ($1,'bounce','sync')", [org]);
    order = (await source.query<{id:string}>(`insert into public.outreach_orders
      (organization_id,requested_by,status,paid_at) values ($1,$2,'paid',now()) returning id`, [org, owner])).rows[0].id;
    archive = await source.dumpDataDir("none");
  } finally {
    await source.close();
  }
  db = new PGlite({ loadDataDir: archive, extensions: { pgcrypto } });
  const expected = ["contacts","contact_permission_events","delivery_events","mailbox_health","pilot_feedback","workspace_security"];
  const remaining = [expected, expected.filter(t => !["delivery_events","mailbox_health"].includes(t)),
    ["contact_permission_events","pilot_feedback","workspace_security"], ["pilot_feedback"], []];
  for (let n = 95; n <= 99; n++) {
    if (n > 95) await migrateDb(db, version(n - 1), version(n));
    expect(await probe(false), "schema at " + version(n)).toEqual([
      ...remaining[n - 95], "contact_import_checkpoints", "crm_connections",
    ].sort());
    expect((await db.query("select held from public.campaign_dispatch_control where singleton")).rows).toEqual([{ held: true }]);
  }
  await migrateDb(db, version(99), "20261229124239");
  expect(await probe(false)).toEqual(["contact_import_checkpoints", "crm_connections"]);
  await migrateDb(db, "20261229124239", "20261229130855");
  expect(await probe(false)).toEqual(["crm_connections"]);
  await migrateDb(db, "20261229130855", "20261229203312");
  expect(await probe(true)).toEqual([]);
  expect((await db.query("select held from public.campaign_dispatch_control where singleton")).rows).toEqual([{ held: true }]);
});
afterAll(async () => { await db?.close(); });

test("preserves sender pauses without inventing evidence for historical records", async () => {
  expect((await db.query("select band,hard_bounces_7d from public.mailbox_health")).rows)
    .toEqual([{ band: "paused", hard_bounces_7d: null }]);
  expect((await db.query("select confirmed_hard_bounce from public.delivery_events")).rows)
    .toEqual([{ confirmed_hard_bounce: null }]);
  expect((await db.query("select import_origin from public.contacts where id=$1", [contact])).rows)
    .toEqual([{ import_origin: null }]);
  expect((await db.query("select campaign_hold,campaign_countries,require_campaign_dns from public.workspace_security where organization_id=$1", [org])).rows)
    .toEqual([{ campaign_hold: false, campaign_countries: [], require_campaign_dns: false }]);
});

test("records feedback once on a restored paid order and rejects stale or unrelated decisions", async () => {
  const decide = (user: string, answer: string) => asRole(db, "authenticated", user, async () =>
    (await db.query("select public.save_pilot_feedback($1,$2,null,$3) as ok", [org, order, answer])).rows);
  expect(await decide(outsider, "continue")).toEqual([{ ok: false }]);
  expect(await decide(owner, "continue")).toEqual([{ ok: true }]);
  expect(await decide(owner, "continue")).toEqual([{ ok: true }]);
  expect(await decide(owner, "price")).toEqual([{ ok: false }]);
  expect((await db.query("select answer from public.pilot_feedback")).rows).toEqual([{ answer: "continue" }]);
  expect((await db.query("select status,amount_usd from public.outreach_orders")).rows).toEqual([{ status: "paid", amount_usd: 99 }]);
  await asRole(db, "authenticated", outsider, async () => {
    expect((await db.query("select * from public.pilot_feedback")).rows).toEqual([]);
    expect((await db.query("select * from public.pilot_results($1,$2)", [org, order])).rows).toEqual([]);
  });
});

test("owner permission follows the reviewed address and withdrawals survive address changes", async () => {
  await db.query("update public.workspace_security set campaign_countries='{HU}' where organization_id=$1", [org]);
  const issue = async () => (await db.query("select public.campaign_permission_issue($1,$2) as issue", [org, contact])).rows[0];
  const decide = (user: string, decision: string) => asRole(db, "authenticated", user, () =>
    db.query(`insert into public.contact_permission_events(organization_id,contact_id,decision,country,evidence)
      values ($1,$2,$3,'HU','fixture')`, [org, contact, decision]));
  expect(await issue()).toEqual({ issue: "permission_required" });
  await expect(decide(outsider, "allow")).rejects.toThrow();
  await decide(owner, "allow");
  expect(await issue()).toEqual({ issue: null });
  await db.query("update public.contacts set email='second@example.test' where id=$1", [contact]);
  expect(await issue()).toEqual({ issue: "permission_required" });
  await decide(owner, "withdraw");
  await db.query("update public.contacts set email='third@example.test' where id=$1", [contact]);
  expect(await issue()).toEqual({ issue: "permission_withdrawn" });
  await db.query("update public.workspace_security set campaign_hold=true where organization_id=$1", [org]);
  expect(await issue()).toEqual({ issue: "workspace_paused" });
});
