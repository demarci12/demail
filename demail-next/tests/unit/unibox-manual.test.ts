import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Database } from "@/lib/database.types";

const sendThrough = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mail/send", () => ({ sendThrough }));
import { sendManual } from "@/lib/mail/manual";
import { matchInbound } from "@/lib/sync/match";
import type { Inbound } from "@/lib/sync/types";

type Row = Record<string, unknown>;
// Answers eq, escaped literal ilike and in filters from plain rows, which is all these two functions ask for.
function fake(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    let rows = tables[table] ?? [];
    const query = {
      select: () => query,
      limit: () => query,
      eq: (column: string, value: unknown) => { rows = rows.filter((r) => r[column] === value); return query; },
      ilike: (column: string, value: string) => {
        const literal = value.replace(/\\([\\%_])/g, "$1").toLowerCase();
        rows = rows.filter(r => String(r[column]).toLowerCase() === literal);
        return query;
      },
      in: (column: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[column])); return query; },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (done: (r: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(done),
    };
    return query;
  };
  return { from } as unknown as SupabaseClient<Database>;
}

describe("answers to mail written in Unibox", () => {
  const thread = { id: "t1", subject: "Hello", last_message_at: "2026-01-01", contact_id: "c1", campaign_id: null, provider_thread_id: "<first@x>", mailbox_id: "m1", organization_id: "o1" };
  const written = { thread_id: "t1", direction: "out", rfc_message_id: "<second@x>", organization_id: "o1" };
  const inbound = (over: Partial<Inbound>) => ({ providerThreadId: "<second@x>", inReplyTo: "<second@x>", references: [], ...over }) as Inbound;
  test("reach their thread when the app leaves out the first message", async () => {
    const match = await matchInbound(fake({ threads: [thread], thread_messages: [written] }), { id: "m1", organization_id: "o1" }, inbound({}));
    expect(match).toMatchObject({ thread: { id: "t1" }, contactId: "c1", providerThreadId: "<first@x>" });
  });
  test("never match another mailbox, another workspace or unknown mail", async () => {
    const db = fake({ threads: [thread], thread_messages: [written] });
    expect(await matchInbound(db, { id: "m2", organization_id: "o1" }, inbound({}))).toBeNull();
    expect(await matchInbound(db, { id: "m1", organization_id: "o2" }, inbound({}))).toBeNull();
    expect(await matchInbound(db, { id: "m1", organization_id: "o1" }, inbound({ providerThreadId: "<z@x>", inReplyTo: "<z@x>" }))).toBeNull();
  });
});

describe("mail written by hand", () => {
  const mailbox = { id: "m1", organization_id: "o1", provider: "smtp", status: "active", email: "me@x.example", from_name: "" } as unknown as Database["public"]["Tables"]["mailboxes"]["Row"];
  const send = (tables: Record<string, Row[]>) => sendManual(fake(tables), mailbox, { to: "Ann@Acme.example", subject: "Hi", text: "Hi" });
  beforeEach(() => { sendThrough.mockReset().mockResolvedValue({ ok: true, id: "1" }); });
  test("is refused for a blocked person or domain", async () => {
    expect((await send({ suppressed_recipients: [{ organization_id: "o1", email: "ann@acme.example", expires_at: null }] })).ok).toBe(false);
    expect((await send({ suppressed_domains: [{ organization_id: "o1", domain: "acme.example" }] })).ok).toBe(false);
    expect(sendThrough).not.toHaveBeenCalled();
  });
  test("goes out from an SMTP mailbox, also when a block has ended", async () => {
    expect((await send({ suppressed_recipients: [{ organization_id: "o1", email: "ann@acme.example", expires_at: "2020-01-01T00:00:00Z" }] })).ok).toBe(true);
    expect(sendThrough).toHaveBeenCalledOnce();
  });
});
