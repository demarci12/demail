import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, type Db } from "./harness";

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
afterAll(async () => {
  await db.close();
});

const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

test("every public table has row level security enabled", async () => {
  const bad = await rows<{ relname: string }>(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1`,
  );
  expect(bad.map((r) => r.relname)).toEqual([]);
});

test("no trigger function can be executed by anon or authenticated", async () => {
  const fns = await rows<{ proname: string; args: string }>(
    `select p.proname, pg_get_function_identity_arguments(p.oid) as args from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
     order by 1`,
  );
  expect(fns.map((f) => `${f.proname}(${f.args})`)).toEqual([]);
});

type Col = { column_name: string; data_type: string; udt_name: string; is_nullable: string; column_default: string | null };

// A value for a NOT NULL column that has no default; enough for a row to exist, not a realistic one.
function fake(c: Col, orgId: string): unknown {
  if (c.column_name === "organization_id") return orgId;
  switch (c.data_type) {
    case "uuid": return randomUUID();
    case "integer": case "bigint": case "smallint": case "numeric": case "double precision": return 1;
    case "boolean": return false;
    case "jsonb": case "json": return "{}";
    case "timestamp with time zone": case "timestamp without time zone": return new Date().toISOString();
    case "date": return "2026-01-01";
    case "time without time zone": return "09:00";
    case "ARRAY": return "{}";
    case "USER-DEFINED": return `__enum:${c.udt_name}`;
    default: return "x";
  }
}

describe("org-owned tables deny cross-org reads", async () => {
  const probe = await createDb();
  const tables = (
    await probe.query<{ table_name: string }>(
      `select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and c.column_name = 'organization_id' and t.table_type = 'BASE TABLE' order by 1`,
    )
  ).rows.map((r) => r.table_name);
  await probe.close();

  test("there are org-owned tables to check", () => expect(tables.length).toBeGreaterThan(20));

  test.each(tables)("%s", async (table) => {
    const { orgId } = await createOrg(db);
    const { ownerId: otherUser } = await createOrg(db);
    const cols = await rows<Col>(
      `select column_name, data_type, udt_name, is_nullable, column_default from information_schema.columns
       where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' order by ordinal_position`,
      [table],
    );
    const need = cols.filter((c) => c.is_nullable === "NO" && c.column_default === null && c.column_name !== "organization_id");
    const names = ["organization_id", ...need.map((c) => c.column_name)];
    const values = [orgId, ...need.map((c) => fake(c, orgId))];
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (typeof v === "string" && v.startsWith("__enum:")) values[i] = (await rows<{ l: string }>("select enumlabel as l from pg_enum where enumtypid = $1::regtype order by enumsortorder limit 1", [v.slice(7)]))[0].l;
    }
    const sql = `insert into public."${table}" (${names.map((n) => `"${n}"`).join(", ")}) values (${names.map((_, i) => `$${i + 1}`).join(", ")})`;
    // The seed row is not realistic, so check constraints, FKs and triggers are switched off inside a transaction that is rolled back.
    await db.exec("begin");
    try {
      await db.exec("set local session_replication_role = replica");
      const checks = await rows<{ conname: string }>(
        "select conname from pg_constraint where conrelid = format('public.%I', $1::text)::regclass and contype = 'c'",
        [table],
      );
      for (const c of checks) await db.exec(`alter table public."${table}" drop constraint "${c.conname}"`);
      await db.query(sql, values);
      const q = `select count(*)::int as n from public."${table}" where organization_id = $1`;
      expect((await rows<{ n: number }>(q, [orgId]))[0].n, `could not seed ${table} to prove the check`).toBeGreaterThan(0);
      for (const [role, user] of [["authenticated", otherUser], ["authenticated", await createUser(db)], ["anon", null]] as const) {
        const n = await asRole(db, role, user, async () => {
          await db.exec("savepoint s");
          try {
            return (await db.query<{ n: number }>(q, [orgId])).rows[0].n;
          } catch {
            await db.exec("rollback to savepoint s");
            return 0; // no select privilege at all is also a denial
          }
        });
        expect(n, `${role} read ${table} rows of another organization`).toBe(0);
      }
    } finally {
      await db.exec("rollback");
    }
  });
});
