import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test } from "vitest";
import type { Database } from "@/lib/database.types";
import { ImapClient, ImapError } from "@/lib/mail/imap/client";
import { ingest } from "@/lib/sync/ingest";
import type { Inbound } from "@/lib/sync/types";
import { locateMessage, moveToInbox } from "@/lib/warmup/imap-placement";
import { hungarianGivenName } from "@/lib/warmup/names";
import { warmupReason } from "@/lib/warmup/status";

type Rows = Record<string, Record<string, unknown>[]>;
// Just enough of the query builder for ingest: equality and in-list filters over fixed rows, recording every write.
function fakeAdmin(rows: Rows) {
  const writes: string[] = [];
  const from = (table: string) => {
    let hits = rows[table] ?? [];
    const answer = (data: unknown) => Promise.resolve({ data, error: null });
    const q: Record<string, unknown> = {
      select: () => q,
      limit: () => q,
      eq: (c: string, v: unknown) => ((hits = hits.filter((r) => r[c] === v)), q),
      in: (c: string, v: unknown[]) => ((hits = hits.filter((r) => v.includes(r[c]))), q),
      maybeSingle: () => answer(hits[0] ?? null),
      single: () => answer(hits[0] ?? { id: "new" }),
      upsert: () => (writes.push(table), q),
      insert: () => (writes.push(table), answer(null)),
      then: (ok: (v: unknown) => unknown) => answer(hits).then(ok),
    };
    return q;
  };
  return { admin: { from } as unknown as SupabaseClient<Database>, writes };
}

describe("warmup mail over IMAP stays out of Unibox", () => {
  const box = { id: "box", email: "ann@example.com", organization_id: "org" };
  const WARM_ID = "0b7e6a52-6a3e-4c0e-9a53-0f3c5f1d2a11";
  const inbound = (over: Partial<Inbound>): Inbound => ({
    providerMessageId: "INBOX:1:7", providerThreadId: "<campaign@example.com>", rfcMessageId: "<in@example.org>", inReplyTo: null, references: [],
    fromEmail: "bo@example.org", fromName: "Bo", to: [box.email], subject: "Hello", text: "Hi", sentAt: new Date("2026-03-06T08:00:00Z"), contentType: "text/plain", headers: {}, folder: "inbox", ...over,
  });
  const rows: Rows = {
    // A campaign thread that the inbound message matches, so only the warmup check can keep it out.
    messages: [{ mailbox_id: "box", organization_id: "org", provider_thread_id: "<campaign@example.com>", rfc_message_id: "<campaign@example.com>", contact_id: "c", campaign_id: "k" }],
    warmup_messages: [{ id: WARM_ID, organization_id: "org", rfc_message_id: "<warm@example.com>" }],
  };
  test("unrelated and warmup-only mail is ignored without a write", async () => {
    const { admin, writes } = fakeAdmin(rows);
    expect(await ingest(admin, box, inbound({ providerThreadId: "<warm@example.com>", rfcMessageId: "<warm@example.com>" }))).toBeNull();
    expect(writes).toEqual([]);
  });
  test.each([
    ["its own Message-ID", { rfcMessageId: "<warm@example.com>" }],
    ["In-Reply-To", { inReplyTo: "<warm@example.com>" }],
    ["References", { references: ["<campaign@example.com>", "<warm@example.com>"] }],
    ["X-Demail-Ref", { headers: { ref: WARM_ID } }],
  ])("a matching message is still kept out by %s", async (_name, over) => {
    const { admin, writes } = fakeAdmin(rows);
    expect(await ingest(admin, box, inbound(over))).toBeNull();
    expect(writes).toEqual([]);
  });
  test("a real reply is stored, also when another workspace warmed with the same id", async () => {
    const { admin, writes } = fakeAdmin({ ...rows, warmup_messages: [{ id: WARM_ID, organization_id: "other", rfc_message_id: "<warm@example.com>" }] });
    expect(await ingest(admin, box, inbound({ inReplyTo: "<warm@example.com>", headers: { ref: WARM_ID } }))).toBe("reply");
    expect(writes).toEqual(["threads", "thread_messages"]);
  });
});

type Stored = { uid: number; messageId: string | null; ref: string | null };
function reader(folders: Record<string, Stored[]>, refuses: (form: string) => boolean = () => false) {
  let open = "";
  const asked: string[] = [];
  return {
    asked,
    list: async () => [{ name: "INBOX", attrs: [] }, { name: "Junk", attrs: ["\\junk"] }] as unknown as Awaited<ReturnType<ImapClient["list"]>>,
    select: async (f: string) => ((open = f), { exists: folders[f]?.length ?? 0, uidValidity: 9, uidNext: 100 }) as unknown as Awaited<ReturnType<ImapClient["select"]>>,
    searchUids: async (form: string) => {
      asked.push(form);
      if (refuses(form)) throw new ImapError("refused", "protocol");
      return folders[open].map((m) => m.uid);
    },
    fetchIds: async (uids: number[]) => folders[open].filter((m) => uids.includes(m.uid)).map((m) => ({ ...m, references: null })),
  };
}
const query = { rfcMessageId: "<a@x>", ref: "r-1", sender: "bo@example.org", since: new Date("2026-03-05T10:00:00Z") };

describe("finding and rescuing over IMAP", () => {
  test("finds by Message-ID in the inbox and by reference in spam", async () => {
    const inbox = reader({ INBOX: [{ uid: 3, messageId: "<a@x>", ref: null }], Junk: [] });
    expect(await locateMessage(inbox, null, query)).toMatchObject({ providerMessageId: "INBOX:9:3", placement: "inbox" });
    const spam = reader({ INBOX: [{ uid: 1, messageId: "<other@x>", ref: null }], Junk: [{ uid: 4, messageId: "<rewritten@x>", ref: "r-1" }] });
    expect(await locateMessage(spam, null, query)).toMatchObject({ providerMessageId: "Junk:9:4", placement: "spam", rfcMessageId: "<rewritten@x>" });
  });
  test("a server that refuses header search is read by date, and a loose match is not trusted", async () => {
    const box = reader({ INBOX: [{ uid: 3, messageId: "<a@x>", ref: null }] }, (f) => f.startsWith("HEADER"));
    expect(await locateMessage(box, null, query)).toMatchObject({ placement: "inbox" });
    expect(box.asked.at(-1)).toBe('SINCE 5-Mar-2026 FROM "bo@example.org"');
    expect(await locateMessage(reader({ INBOX: [{ uid: 3, messageId: "<b@x>", ref: "r-2" }] }), null, query)).toBeNull();
  });
  test("a move is skipped when the folder was rebuilt, and reports the new id otherwise", async () => {
    const moved: number[] = [];
    const mover = (uidValidity: number) => ({
      capability: async () => {},
      selectForChange: async () => ({ exists: 1, uidValidity, uidNext: 5 }) as unknown as Awaited<ReturnType<ImapClient["selectForChange"]>>,
      moveUid: async (uid: number) => (moved.push(uid), { uidValidity: 2, uid: 77 }),
    });
    expect(await moveToInbox(mover(8), "Junk:9:4")).toBeNull();
    expect(moved).toEqual([]);
    expect(await moveToInbox(mover(9), "Junk:9:4")).toBe("INBOX:2:77");
    expect(moved).toEqual([4]);
  });
  test.each([
    [["MOVE", "UIDPLUS"], ['UID MOVE 4 "INBOX"']],
    [["UIDPLUS"], ['UID COPY 4 "INBOX"', "UID STORE 4 +FLAGS.SILENT (\\Deleted)", "UID EXPUNGE 4"]],
    [[], ['UID COPY 4 "INBOX"', "UID STORE 4 +FLAGS.SILENT (\\Deleted)"]],
  ])("with %j the message leaves by %j", async (caps, expected) => {
    const sent: string[] = [];
    const client = Object.assign(Object.create(ImapClient.prototype), { caps, run: async (c: string) => (sent.push(c), []) }) as ImapClient;
    await client.moveUid(4, "INBOX");
    expect(sent).toEqual(expected);
  });
});

test.each([
  ["Kovács Anna", "Anna"], ["Anna Kovács", "Anna"], ["Dr. Nagy Anna Mária", "Anna"], ["Balázs Péter", "Péter"], ["Kovacs Peter", "Péter"], ["Kovács és Társa Kft.", ""],
])("greets %s as %s", (from_name, name) => {
  expect(hungarianGivenName({ from_name, email: "info@example.com" })).toBe(name);
});
test("falls back to the address when there is no name", () => {
  expect(hungarianGivenName({ from_name: "", email: "kovacs.anna@example.com" })).toBe("Anna");
});

test("the reason shown is the first thing that stops warmup", () => {
  const box = (id: string, over = {}) => ({ id, provider: "smtp", status: "active", warmup_enabled: true, timezone: "UTC", warmup_start: "09:00", warmup_end: "17:00", ...over });
  const now = new Date("2026-03-06T10:00:00Z");
  const healthy = () => "healthy" as const;
  const a = box("a");
  const b = box("b");
  expect(warmupReason(a, [b], healthy, now)).toBe("no_imap");
  expect(warmupReason(box("a", { provider: "resend" }), [b], healthy, now)).toBeNull();
  expect(warmupReason(a, [a], healthy, now)).toBe("alone");
  expect(warmupReason(a, [a, box("b", { warmup_enabled: false })], healthy, now)).toBe("alone");
  expect(warmupReason(a, [a, b], (id) => (id === "a" ? "paused" : "healthy"), now)).toBe("health");
  expect(warmupReason(a, [a, b], healthy, now)).toBe("running");
  expect(warmupReason(a, [a, b], healthy, new Date("2026-03-07T10:00:00Z"))).toBe("outside_hours");
});
