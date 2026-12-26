// A throwaway Postgres (pglite, in process) with the Supabase pieces the migrations lean on stubbed.
// No server, network or Docker: every test file gets its own database with all migrations applied.
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { expect } from "vitest";

export type Role = "anon" | "authenticated" | "service_role" | "postgres";
export type Db = PGlite;

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");

// Supabase ships these; the migrations assume them.
const STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon') $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('sub', auth.uid(), 'email', nullif(current_setting('request.jwt.claim.email', true), '')) $$;
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, owner uuid, metadata jsonb);
create schema vault;
create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text);
create schema cron;
create function cron.schedule(job text, schedule text, command text) returns bigint language sql as $$ select 1::bigint $$;
create function cron.unschedule(job text) returns boolean language sql as $$ select true $$;
create schema net;
create function net.http_post(url text, body jsonb default '{}', headers jsonb default '{}') returns bigint language sql as $$ select 1::bigint $$;
create publication supabase_realtime;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
grant select on auth.users to authenticated, service_role;
grant all on all tables in schema storage to service_role;
`;

export async function createDb(through?: string): Promise<Db> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec("create extension if not exists pgcrypto");
  await db.exec(STUBS);
  await migrateDb(db, undefined, through);
  return db;
}

export async function migrateDb(db: Db, after?: string, through?: string) {
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  for (const boundary of [after, through]) {
    if (boundary && !files.some(f => f.startsWith(boundary + "_"))) throw Error("Unknown migration " + boundary);
  }
  for (const f of files) {
    const version = f.split("_")[0];
    if ((after && version <= after) || (through && version > through)) continue;
    // pglite loads pgcrypto into the default schema; the migrations name the Supabase "extensions" schema.
    const sql = readFileSync(path.join(MIGRATIONS, f), "utf8").replace(/create extension[^;]*;/gi, "");
    try {
      await db.exec(sql);
    } catch (e) {
      throw new Error(`migration ${f} failed: ${(e as Error).message}`);
    }
  }
}

// Runs the callback's queries as the given role, acting as user `userId` (what auth.uid() returns). Always resets afterwards.
export async function asRole<T>(db: Db, role: Role, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)", [userId ?? "", role]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false)");
  }
}

// Sets who auth.uid() is for the rest of the session (a bare helper for tests that switch roles by hand).
export async function setUser(db: Db, userId: string | null, email = "") {
  await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.email', $2, false)", [userId ?? "", email]);
}

export async function createUser(db: Db, email = `${randomUUID()}@example.com`): Promise<string> {
  const id = randomUUID();
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email.toLowerCase()]);
  return id;
}

// Creates an organization through the real RPC, owned by `ownerId` (a new user when omitted).
export async function createOrg(db: Db, ownerId?: string, name = "Acme"): Promise<{ orgId: string; ownerId: string }> {
  const owner = ownerId ?? (await createUser(db));
  const orgId = await asRole(db, "authenticated", owner, async () => {
    const r = await db.query<{ id: string }>("select public.create_organization($1) as id", [name]);
    return r.rows[0].id;
  });
  return { orgId, ownerId: owner };
}

// Passes when the statement is refused (permission denied, RLS violation, raised exception); a row-filtering update/delete that touches 0 rows also counts.
export async function expectDenied(p: Promise<unknown>) {
  let result: unknown;
  try {
    result = await p;
  } catch {
    return;
  }
  const r = result as { affectedRows?: number; rows?: unknown[] };
  // Both counts matter: an update reports no rows, and a select reports no affected rows.
  expect((r?.affectedRows ?? 0) + (r?.rows?.length ?? 0), "statement was allowed").toBe(0);
}
