import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { allowEmails, blockUnsubscribed, createContact, importContacts } from "@/app/app/contacts/actions";
import { addSuppression, removeSuppression } from "@/app/app/suppression/actions";
import { bulkContacts } from "@/app/app/contacts/bulk-actions";
import { blockPerson } from "@/app/app/unibox/actions";
import { applyMapping, guessMapping, leaveOutUnsubscribed, parseCsvText } from "@/lib/csv";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { asRole, createDb, createOrg } from "./harness";
import { testClient } from "./supabase-client";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(to); } }));
vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key }));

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

describe("the import screen's own steps", () => {
  let org: Awaited<ReturnType<typeof createOrg>>;
  const contacts = async () => (await db.query<{ email: string; subscribed: boolean }>("select email, subscribed from public.contacts where organization_id = $1 order by email", [org.orgId])).rows.map((r) => [r.email, r.subscribed]);
  const blocks = async () => (await db.query<{ email: string; source: string; lasting: boolean }>("select email, source, expires_at is null as lasting from public.suppressed_recipients where organization_id = $1 order by email", [org.orgId])).rows.map((r) => [r.email, r.source, r.lasting]);
  const signIn = (canWrite = true, canManage = canWrite) => {
    const client = testClient(db, "authenticated", org.ownerId);
    const rpc = async (name: string, args: Record<string, unknown>) => {
      const list = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(", ");
      return { data: await asRole(db, "authenticated", org.ownerId, async () => (await db.query(`select * from public.${name}(${list})`, Object.values(args).map((v) => (typeof v === "object" ? JSON.stringify(v) : v)))).rows), error: null };
    };
    vi.mocked(getOrgContext).mockResolvedValue({ supabase: { ...client, rpc }, org: { id: org.orgId }, canWrite, canManage } as never);
    vi.mocked(createAdminClient).mockReturnValue(testClient(db, "service_role", null) as never);
  };
  beforeEach(async () => {
    org = await createOrg(db);
    signIn();
  });

  test("a file with subscribed and unsubscribed people: the second group is blocked, unsubscribed and never imported", async () => {
    await db.query("insert into public.contacts (organization_id, email) values ($1, 'old@example.com'), ($1, 'soft@example.com')", [org.orgId]);
    await db.query("insert into public.suppressed_recipients (organization_id, email, source, expires_at) values ($1, 'soft@example.com', 'bounce', now() + interval '1 day')", [org.orgId]);
    await db.query("update public.contacts set subscribed = true where organization_id = $1", [org.orgId]);

    const { headers, rows } = parseCsvText("E-mail;Név;Feliratkozott\nanna@example.com;Kovács Anna;igen\nOLD@example.com;Régi Réka;nem\nsoft@example.com;;nem\nnew@example.com;;nem\n");
    const mapping = guessMapping(headers, rows);
    const mailable = leaveOutUnsubscribed(rows, mapping);
    expect(await blockUnsubscribed(mailable.left)).toEqual({ blocked: 3 });
    expect(await importContacts(applyMapping(mailable.rows, mapping))).toMatchObject({ created: 1, updated: 0, invalid: 0 });
    expect(await contacts()).toEqual([["anna@example.com", true], ["old@example.com", false], ["soft@example.com", false]]);
    expect(await blocks()).toEqual([["new@example.com", "import", true], ["old@example.com", "import", true], ["soft@example.com", "bounce", true]]);
    // A later file that lists a blocked person as subscribed does not bring them back.
    expect(await importContacts([{ email: "new@example.com" }, { email: "old@example.com" }])).toMatchObject({ created: 0, skipped: 2 });
    expect(await contacts()).toHaveLength(3);
  });
  test("repeating it changes nothing, and an address blocked in other letter case does not stop the rest", async () => {
    await db.query("insert into public.suppressed_recipients (organization_id, email) values ($1, 'Mixed@Example.com')", [org.orgId]);
    for (let i = 0; i < 2; i++) expect(await blockUnsubscribed(["mixed@example.com", "one@example.com", "ONE@example.com", "not an address"])).toEqual({ blocked: 2 });
    expect((await blocks()).map(([email]) => email).sort()).toEqual(["Mixed@Example.com", "one@example.com"]);
  });
  test("a long list goes through in one call", async () => {
    expect(await blockUnsubscribed(Array.from({ length: 950 }, (_, i) => `p${i}@example.com`))).toEqual({ blocked: 950 });
    expect(await blocks()).toHaveLength(950);
  });
  test("a view-only member blocks and imports nobody", async () => {
    signIn(false);
    expect((await blockUnsubscribed(["a@example.com"])).error).toMatch(/only view/);
    expect((await importContacts([{ email: "a@example.com" }])).error).toMatch(/only view/);
    expect([await blocks(), await contacts()]).toEqual([[], []]);
  });

  describe("the Suppression page", () => {
    const add = async (list: string, reason = "") => {
      const form = new FormData();
      form.set("list", list);
      form.set("reason", reason);
      const to = await addSuppression(form).then(() => "", (e: Error) => e.message);
      return Object.fromEntries(new URL(to, "http://x").searchParams);
    };
    const domains = async () => (await db.query<{ domain: string }>("select domain from public.suppressed_domains where organization_id = $1 order by domain", [org.orgId])).rows.map((r) => r.domain);
    test("a pasted list blocks people and whole companies, now and for later imports", async () => {
      await db.query("insert into public.contacts (organization_id, email) values ($1, 'anna@ceg.hu'), ($1, 'bo@example.com'), ($1, 'ok@example.com')", [org.orgId]);
      expect(await add("Bo <bo@example.com>, @ceg.hu @gmail.com", "ügyfelünk")).toEqual({ emails: "1", domains: "1", skipped: "1" });
      expect(await contacts()).toEqual([["anna@ceg.hu", false], ["bo@example.com", false], ["ok@example.com", true]]);
      expect([await blocks(), await domains()]).toEqual([[["bo@example.com", "manual", true]], ["ceg.hu"]]);
      expect(await add("@ceg.hu")).toMatchObject({ domains: "1" });
      await importContacts([{ email: "new@ceg.hu" }]);
      expect((await contacts()).find(([email]) => email === "new@ceg.hu")?.[1] ?? false).toBe(false);
    });
    test("adding an address under a temporary block makes it lasting", async () => {
      await db.query("insert into public.suppressed_recipients (organization_id, email, source, expires_at) values ($1, 'soft@example.com', 'bounce', now() - interval '1 day')", [org.orgId]);
      await add("soft@example.com");
      expect(await blocks()).toEqual([["soft@example.com", "bounce", true]]);
    });
    test("roles: members cannot block a company, viewers cannot block anyone", async () => {
      signIn(true, false);
      expect((await add("a@example.com @ceg.hu")).error).toMatch(/owners and admins/);
      signIn(false);
      expect((await add("a@example.com")).error).toMatch(/only view/);
      expect([await blocks(), await domains()]).toEqual([[], []]);
    });
    const landing = (run: Promise<unknown>) => run.then(() => "", (e: Error) => e.message);
    const idOf = async (table: string, email: string) => (await db.query<{ id: string }>(`select id from public.${table} where organization_id = $1 and email = $2`, [org.orgId, email])).rows[0].id;
    test("a blocked person added by hand is a contact campaigns skip, from the start", async () => {
      await add("Gone@example.com @ceg.hu");
      for (const email of ["gone@example.com", "x@ceg.hu", "free@example.com"]) {
        const form = new FormData();
        form.set("email", email);
        expect(await landing(createContact(form))).toMatch(/^\/app\/contacts\/[0-9a-f-]{36}$/);
      }
      expect(await contacts()).toEqual([["free@example.com", true], ["gone@example.com", false], ["x@ceg.hu", false]]);
    });
    test("a mistaken block can be undone, only on purpose and never past a blocked company", async () => {
      await db.query("insert into public.contacts (organization_id, email) values ($1, 'oops@example.com'), ($1, 'two@example.com'), ($1, 'x@ceg.hu')", [org.orgId]);
      await add("oops@example.com two@example.com @ceg.hu");
      const [oops, two, x] = [await idOf("contacts", "oops@example.com"), await idOf("contacts", "two@example.com"), await idOf("contacts", "x@ceg.hu")];
      // Taking the address off the list points at the contact, who stays unsubscribed.
      expect(await landing(removeSuppression(await idOf("suppressed_recipients", "oops@example.com")))).toBe(`/app/suppression?contact=${oops}`);
      expect((await contacts())[0]).toEqual(["oops@example.com", false]);
      expect(await landing(allowEmails(oops))).toBe(`/app/contacts/${oops}?allowed=1`);
      expect(await landing(allowEmails(two))).toBe(`/app/contacts/${two}?allowed=1`);
      expect(decodeURIComponent(await landing(allowEmails(x)))).toMatch(/whole company is blocked/);
      expect([await contacts(), await blocks()]).toEqual([[["oops@example.com", true], ["two@example.com", true], ["x@ceg.hu", false]], []]);
      await add("two@example.com");
      signIn(true, false);
      expect(decodeURIComponent(await landing(allowEmails(two)))).toMatch(/owners and admins/);
      expect((await contacts())[1]).toEqual(["two@example.com", false]);
    });
    test("one click in a conversation blocks the contact and the other address they answered from, never our own mailbox", async () => {
      await db.query("insert into public.contacts (organization_id, email) values ($1, 'info@ceg.hu'), ($1, 'own@example.com')", [org.orgId]);
      const { rows: [box] } = await db.query<{ id: string }>("insert into public.mailboxes (organization_id, email, provider) values ($1, 'own@example.com', 'smtp') returning id", [org.orgId]);
      const thread = async (contact: string | null, intent: string | null, from: string[]) => {
        const { rows: [row] } = await db.query<{ id: string }>("insert into public.threads (organization_id, mailbox_id, contact_id, intent, provider_thread_id, subject, last_message_at) values ($1, $2, $3, $4, gen_random_uuid()::text, 'Hi', now()) returning id",
          [org.orgId, box.id, contact && await idOf("contacts", contact), intent]);
        for (const [n, email] of from.entries())
          await db.query("insert into public.thread_messages (organization_id, thread_id, direction, kind, provider_message_id, from_email, to_emails, subject, body_text, sent_at) values ($1, $2, 'in', 'reply', $3, $4, '{own@example.com}', 'Hi', 'x', now() + $5 * interval '1 minute')",
            [org.orgId, row.id, `${row.id}-${n}`, email, n]);
        return row.id;
      };
      expect(await landing(blockPerson(await thread("info@ceg.hu", "unsubscribe", ["info@ceg.hu", "Anna@ceg.hu"])))).toBe("");
      expect(await blocks()).toEqual([["anna@ceg.hu", "unsubscribe", true], ["info@ceg.hu", "unsubscribe", true]]);
      expect(await contacts()).toEqual([["info@ceg.hu", false], ["own@example.com", true]]);
      expect(decodeURIComponent(await landing(blockPerson(await thread(null, null, ["own@example.com"]))))).toMatch(/no address to block/);
      const other = await thread(null, null, ["bo@example.com"]);
      signIn(false);
      expect(decodeURIComponent(await landing(blockPerson(other)))).toMatch(/write access/);
      signIn();
      await blockPerson(other);
      expect(await blocks()).toHaveLength(3);
      expect((await blocks())[1]).toEqual(["bo@example.com", "manual", true]);
    });
    test("ticked contacts can be blocked together, and only in this workspace", async () => {
      const other = await createOrg(db);
      await db.query("insert into public.contacts (organization_id, email) values ($1, 'a@example.com'), ($1, 'b@example.com'), ($2, 'theirs@example.com')", [org.orgId, other.orgId]);
      const form = new FormData();
      form.set("op", "block");
      const { rows } = await db.query<{ id: string }>("select id from public.contacts where email in ('a@example.com', 'theirs@example.com') and organization_id in ($1, $2)", [org.orgId, other.orgId]);
      for (const r of rows) form.append("id", r.id);
      expect(await landing(bulkContacts(form))).toContain("msg=");
      expect([await contacts(), await blocks()]).toEqual([[["a@example.com", false], ["b@example.com", true]], [["a@example.com", "manual", true]]]);
    });
  });
});
