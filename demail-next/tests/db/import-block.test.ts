import { afterAll, beforeAll, expect, test } from "vitest";
import { asRole, createDb, createOrg } from "./harness";

let db: Awaited<ReturnType<typeof createDb>>;
beforeAll(async () => { db = await createDb(); });
afterAll(() => db.close());

test("blocking people from an imported file unsubscribes the contacts already here, and only in that workspace", async () => {
  const a = await createOrg(db);
  const b = await createOrg(db);
  for (const { orgId } of [a, b]) await db.query("insert into public.contacts (organization_id, email) values ($1, 'gone@example.com'), ($1, 'stays@example.com')", [orgId]);
  await asRole(db, "authenticated", a.ownerId, () => db.query("insert into public.suppressed_recipients (organization_id, email, source, reason) values ($1, 'gone@example.com', 'import', 'x'), ($1, 'never-seen@example.com', 'import', 'x')", [a.orgId]));
  const { rows } = await db.query<{ own: boolean; email: string; subscribed: boolean }>("select organization_id = $1 as own, email, subscribed from public.contacts where organization_id in ($1, $2) order by own desc, email", [a.orgId, b.orgId]);
  expect(rows).toEqual([
    { own: true, email: "gone@example.com", subscribed: false }, { own: true, email: "stays@example.com", subscribed: true },
    { own: false, email: "gone@example.com", subscribed: true }, { own: false, email: "stays@example.com", subscribed: true },
  ]);
  // A second block of the same address is refused, whatever its case, which is why the import looks first.
  await expect(asRole(db, "authenticated", a.ownerId, () => db.query("insert into public.suppressed_recipients (organization_id, email) values ($1, 'GONE@example.com')", [a.orgId]))).rejects.toThrow(/duplicate key/);
});
