import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, type Db } from "./harness";

const MIGRATION = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20260101008300_realtime_publication.sql"), "utf8");
const LIVE = ["notifications", "thread_messages", "threads"];

let db: Db;
beforeAll(async () => {
  db = await createDb();
});
afterAll(async () => {
  await db.close();
});

const published = async () =>
  (await db.query<{ tablename: string }>("select tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' order by 1")).rows.map((r) => r.tablename);

test("the live tables are published, and the migration can run again or fill in a missing table", async () => {
  expect(await published()).toEqual(expect.arrayContaining(LIVE));
  const before = await published();
  await db.exec(MIGRATION);
  expect(await published()).toEqual(before);
  await db.exec("alter publication supabase_realtime drop table public.threads");
  await db.exec(MIGRATION);
  expect(await published()).toEqual(before);
});

test("the migration is a no-op without the publication or when it covers all tables", async () => {
  await db.exec("begin; drop publication supabase_realtime");
  await db.exec(MIGRATION);
  await db.exec("create publication supabase_realtime for all tables");
  await db.exec(MIGRATION);
  await db.exec("rollback");
});

// Realtime applies the select policies to every subscriber, so these reads are what a socket may receive.
test("a member sees only their own notifications, and only while in the workspace", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const other = await createUser(db);
  await db.query("insert into public.organization_members (organization_id, user_id, role) values ($1, $2, 'member')", [orgId, other]);
  await db.query("insert into public.notifications (user_id, organization_id, category, link) values ($1, $2, 'reply', '/app/unibox')", [ownerId, orgId]);
  const seen = (user: string) => asRole(db, "authenticated", user, async () => (await db.query("select id from public.notifications")).rows.length);
  expect(await seen(ownerId)).toBe(1);
  expect(await seen(other)).toBe(0);
  const outsider = await createUser(db);
  await db.query("insert into public.notifications (user_id, organization_id, category, link) values ($1, $2, 'reply', '/app/unibox')", [outsider, orgId]);
  expect(await seen(outsider)).toBe(0);
});
