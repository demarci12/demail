import { createClient } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { translator } from "@/lib/i18n";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendManual } from "@/lib/mail/manual";
import { markThreadRead, replyToThread } from "@/app/app/unibox/actions";
import { threadHistory } from "@/lib/thread-history";
import { decodeCursor } from "@/lib/api/pagination";

vi.mock("@/lib/org", () => ({ getOrgContext: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getT: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/mail/manual", () => ({ sendManual: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(decodeURIComponent(url)); } }));

const org = "11111111-1111-4111-8111-111111111111";
const thread = "22222222-2222-4222-8222-222222222222";
const stamp = "2026-01-03T11:00:00.123456+00:00";
const rows = Array.from({ length: 51 }, (_, n) => ({
  id: "33333333-3333-4333-8333-" + String(51 - n).padStart(12, "0"), sent_at: stamp,
  direction: "in", kind: "reply", from_email: "sender@example.test", body_text: "Message " + n,
}));
function fixture(truncated = false, canWrite = true, saved?: unknown[]) {
  const reads: URLSearchParams[] = [];
  const writes: URLSearchParams[] = [];
  const updates: unknown[] = [];
  const supabase = createClient("https://db.example.test", "mock", {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === "PATCH") {
        writes.push(url.searchParams);
        updates.push(JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      if (init?.method === "POST") return new Response(null, { status: 201 });
      switch (url.pathname.split("/").pop()) {
        case "threads": return Response.json([{ id: thread, mailbox_id: org, last_message_at: stamp }]);
        case "mailboxes": return Response.json([{ id: org }]);
        case "thread_messages": {
          reads.push(url.searchParams);
          const messages = saved ?? (url.searchParams.has("or") ? rows.slice(50) : rows);
          return Response.json(messages.slice(0, truncated ? 1 : 50), { headers: { "content-range": "*/" + messages.length } });
        }
        default: throw Error("Unexpected request");
      }
    } },
  });
  const ctx = { supabase, org: { id: org }, canWrite } as unknown as Awaited<ReturnType<typeof getOrgContext>>;
  vi.mocked(getOrgContext).mockResolvedValue(ctx);
  vi.mocked(getT).mockResolvedValue(translator("en"));
  return { db: ctx.supabase, reads, writes, updates };
}

test("newest messages render chronologically with a stable tie breaker and scoped older page", async () => {
  const { db, reads } = fixture();
  const recent = await threadHistory(db, org, thread);
  expect(recent?.count).toBe(51);
  expect(recent?.list.map(m => m.id)).toEqual(rows.slice(0, 50).reverse().map(m => m.id));
  expect(decodeCursor(recent!.older!)).toEqual({ t: stamp, id: rows[49].id });
  const older = await threadHistory(db, org, thread, recent!.older!);
  expect(older?.list).toEqual(rows.slice(50));
  expect(older?.older).toBeNull();
  expect(reads[1].get("or")).toContain("id.lt." + rows[49].id);
  for (const query of reads) {
    expect(Object.fromEntries(query)).toMatchObject({ organization_id: "eq." + org, thread_id: "eq." + thread,
      order: "sent_at.desc,id.desc", limit: "50" });
    expect(query.get("select")).not.toContain("provider_message_id");
  }
  expect(await threadHistory(db, org, thread, "invalid")).toBeNull();
  expect(reads).toHaveLength(2);
});

test("incomplete conversation cannot drive a reply or select a stale recipient", async () => {
  const { db } = fixture(true);
  expect(await threadHistory(db, org, thread)).toBeNull();
  const form = new FormData();
  form.set("body", "Hello");
  await expect(replyToThread(thread, form)).rejects.toThrow("could not verify the full conversation");
  expect(createAdminClient).not.toHaveBeenCalled();
  expect(sendManual).not.toHaveBeenCalled();
});

test("mark read only updates the observed thread timestamp for a workspace writer", async () => {
  const { writes } = fixture();
  await markThreadRead(thread, "invalid");
  expect(writes).toHaveLength(0);
  await markThreadRead(thread, stamp);
  expect(writes).toHaveLength(1);
  expect(Object.fromEntries(writes[0])).toMatchObject({ last_message_at: "eq." + stamp, is_unread: "eq.true",
    id: "eq." + thread, organization_id: "eq." + org });
  const viewer = fixture(false, false);
  await markThreadRead(thread, stamp);
  expect(viewer.writes).toHaveLength(0);
});

test("stale views and missing sender addresses never fall back to an old recipient", async () => {
  const prior = { ...rows[1], direction: "out", kind: "sent", to_emails: ["old@example.test"] };
  fixture(false, true, [prior, { ...rows[0], from_email: null }]);
  const form = new FormData();
  form.set("body", "Test");
  form.set("message_count", "2");
  form.set("latest_message_id", prior.id);
  await expect(replyToThread(thread, form)).rejects.toThrow("conversation changed");
  form.set("latest_message_id", rows[0].id);
  await expect(replyToThread(thread, form)).rejects.toThrow("no one to reply to");
  expect(sendManual).not.toHaveBeenCalled();
});

test("late inbound mail that leaves the newest message unchanged still invalidates approval", async () => {
  const latest = { ...rows[0], direction: "out", kind: "sent", to_emails: ["old@example.test"] };
  fixture(false, true, [rows[1], latest]);
  const form = new FormData();
  form.set("body", "Test");
  form.set("latest_message_id", latest.id);
  form.set("message_count", "1");
  await expect(replyToThread(thread, form)).rejects.toThrow("conversation changed");
  expect(sendManual).not.toHaveBeenCalled();
});

test("simulated successful reply preserves concurrent unread state and newer previews", async () => {
  const { db, writes, updates } = fixture(false, true, [rows[0]]);
  vi.mocked(createAdminClient).mockReturnValue(db as unknown as ReturnType<typeof createAdminClient>);
  vi.mocked(sendManual).mockResolvedValue({ ok: true, id: "fake", rfcMessageId: "fake@example.test" });
  const form = new FormData();
  form.set("body", "Simulated reply");
  form.set("message_count", "1");
  form.set("latest_message_id", rows[0].id);
  await expect(replyToThread(thread, form)).rejects.toThrow("/app/unibox/" + thread);
  expect(sendManual).toHaveBeenCalledWith(db, expect.anything(), expect.objectContaining({ to: rows[0].from_email }));
  expect(writes).toHaveLength(1);
  expect(writes[0].get("last_message_at")).toMatch(/^lt\./);
  expect(updates[0]).not.toHaveProperty("is_unread");
});
