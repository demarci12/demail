import { deafMailboxes } from "@/lib/mail/reply-transport";
import { describe, expect, test } from "vitest";
import { detect, failingDomains, type Snapshot } from "@/lib/advisor/rules";

const now = new Date("2026-06-01T10:00:00Z");
const box = (id: string, over: Partial<Snapshot["mailboxes"][number]> = {}): Snapshot["mailboxes"][number] => ({
  id, email: `${id}@example.com`, provider: "google", status: "active", daily_limit: 20, ramp_enabled: false, ramp_start: 10, ramp_step: 5, created_at: "2026-01-01T00:00:00Z", warmup_enabled: false, ...over,
});
const found = (mailboxes: Snapshot["mailboxes"], campaigns: Record<string, number>, imap: string[] = []) =>
  detect({
    mailboxes, emails: [], imapIds: new Set(imap), deafIds: new Set(), campaigns: [], domains: [], listings: [],
    mailboxStats: mailboxes.map((m) => ({ mailbox_id: m.id, sent_30d: 7, sent_1d: 0, bounces_30d: 0, complaints_30d: 0, active_campaigns: campaigns[m.id] ?? 0 })),
  }, now).filter((f) => f.rule === "warmup_off");

test("a mailbox is deaf only when its replies land in no connected inbox", () => {
  const m = (id: string, provider: string, imap: string | null, reply_to: string | null = null, status = "active") =>
    ({ id, email: `${id}@example.com`, provider, status, reply_to, last_synced_at: null, mailbox_servers: provider === "smtp" ? { smtp_host: "smtp.example.com", imap_host: imap } : null });
  expect([...deafMailboxes([m("a", "smtp", null), m("b", "smtp", "imap.example.com"), m("c", "google", null), m("d", "smtp", null, "B@example.com"), m("e", "smtp", null, "x@else.com")])]).toEqual(["a", "e"]);
  expect([...deafMailboxes([m("a", "smtp", null, "b@example.com"), m("b", "smtp", "imap.example.com", null, "disconnected")])]).toEqual(["a"]);
});

describe("warmup finding", () => {
  test("names every sending mailbox with warmup off, once", () => {
    const [f, ...rest] = found([box("a"), box("b"), box("c", { warmup_enabled: true })], { a: 1, b: 2, c: 1 });
    expect(rest).toEqual([]);
    expect(f.mailboxIds).toEqual(["a", "b"]);
    expect(f.vars.sent).toBe(14);
  });
  test("stays quiet when nothing sends or no partner can warm", () => {
    expect(found([box("a"), box("b")], {})).toEqual([]);
    expect(found([box("a")], { a: 1 })).toEqual([]);
    expect(found([box("a"), box("b", { status: "paused" })], { a: 1 })).toEqual([]);
    expect(found([box("a"), box("b", { provider: "smtp" })], { a: 1 })).toEqual([]);
    expect(found([box("a"), box("b", { provider: "smtp" })], { a: 1 }, ["b"])).toHaveLength(1);
  });
});

test("only checked domains of the campaign's own senders are named, with their failed records", () => {
  const domain = (name: string, over: Partial<Snapshot["domains"][number]> = {}): Snapshot["domains"][number] =>
    ({ domain: name, spf_status: "missing", dkim_status: "unknown", dmarc_status: "missing", spf_record: null, last_checked_at: "2026-06-01T00:00:00Z", ...over });
  const all = [domain("a.example"), domain("b.example"), domain("c.example", { last_checked_at: null }), domain("gmail.com"), domain("d.example", { spf_status: "pass", dmarc_status: "pass" })];
  expect(failingDomains(all, ["x@A.example", "x@c.example", "x@gmail.com", "x@d.example"])).toEqual([{ domain: "a.example", records: "SPF, DMARC" }]);
});
