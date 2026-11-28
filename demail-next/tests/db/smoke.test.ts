import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg, createUser, expectDenied, type Db } from "./harness";

let db: Db;
beforeAll(async () => { db = await createDb(); });
afterAll(async () => { await db.close(); });

test("a member sees their organization and a stranger does not", async () => {
  const { orgId, ownerId } = await createOrg(db);
  const stranger = await createUser(db);
  const own = await asRole(db, "authenticated", ownerId, () => db.query("select id from public.organizations"));
  expect(own.rows).toEqual([{ id: orgId }]);
  await asRole(db, "authenticated", stranger, async () => {
    expect((await db.query("select id from public.organizations")).rows).toEqual([]);
    await expectDenied(db.query("update public.organizations set name = 'x' where id = $1", [orgId]));
  });
});
