import { afterEach, describe, expect, test, vi } from "vitest";
import { toInbound } from "@/lib/mail/imap/inbound";
import { bounceEventDetail, classify } from "@/lib/sync/classify";
import { syncGmail } from "@/lib/sync/gmail";
import { syncGraph } from "@/lib/sync/graph";
import { normalizeFailedRecipient } from "@/lib/sync/types";

vi.mock("@/lib/mail/credentials", () => ({ getAccessToken: vi.fn().mockResolvedValue("test-token") }));
afterEach(() => vi.unstubAllGlobals());

const mailbox = { id: "mailbox", organization_id: "workspace", created_at: "2026-01-01T00:00:00Z" };
const admin = {} as Parameters<typeof syncGmail>[0];
const failedHeader = { name: "X-FaIlEd-ReCiPiEnTs", value: " \r\n\t<USER@example.org> " };
const bounced = "Delivery Status Notification (Failure)";
const notice = "Your message could not be delivered.\n\n550 5.1.1 user unknown";

describe("failed recipient headers in mailbox sync", () => {
  test("normalizes a folded single address", () => {
    expect(normalizeFailedRecipient(failedHeader.value)).toBe("user@example.org");
  });

  test.each([
    "user@example.org, other@example.org",
    "user@example.org\nOther: text",
    "user\u0000@example.org",
    "somebody",
    "a".repeat(513),
    `${"a".repeat(310)}@example.org`,
  ])("ignores unusable header %j", (value) => {
    expect(normalizeFailedRecipient(value)).toBeUndefined();
  });

  test("Gmail sync captures one top-level failed-recipient header", async () => {
    const fetch = vi.fn(async (target: URL | string) => {
      const url = new URL(target);
      if (url.pathname.endsWith("/history")) {
        return Response.json({ history: [{ id: "2", messagesAdded: [{ message: { id: "message" } }] }], historyId: "2" });
      }
      expect(url.pathname.endsWith("/messages/message")).toBe(true);
      expect(url.searchParams.get("format")).toBe("full");
      return Response.json({ id: "message", payload: { headers: [failedHeader] } });
    });
    vi.stubGlobal("fetch", fetch);
    const result = await syncGmail(admin, mailbox, "1", 10);
    expect(result.messages[0]?.headers.failedRecipient).toBe("user@example.org");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test("Graph sync requests internet headers and ignores duplicates", async () => {
    vi.stubGlobal("fetch", vi.fn(async (target: URL | string) => {
      expect(new URL(target).searchParams.get("$select")).toContain("internetMessageHeaders");
      return Response.json({
        "@odata.deltaLink": "https://graph.microsoft.com/v1.0/next",
        value: [
          { id: "first", internetMessageHeaders: [failedHeader] },
          { id: "second", internetMessageHeaders: [failedHeader, { name: "x-failed-recipients", value: "other@example.org" }] },
          { id: "third" },
        ],
      });
    }));
    const result = await syncGraph(admin, mailbox, null, 10);
    expect(result.messages.map((message) => message.headers.failedRecipient)).toEqual(["user@example.org", undefined, undefined]);
  });

  test("IMAP unfolds the top-level header and ignores duplicates", () => {
    const read = (headers: string) => toInbound("INBOX", 1, {
      seq: 1, uid: 2, flags: [], internalDate: null,
      body: Buffer.from(`Subject: ${bounced}\r\n${headers}\r\n\r\n${notice}`),
    });
    const first = `${failedHeader.name}: ${failedHeader.value}`;
    const inbound = read(first);
    expect(inbound?.headers.failedRecipient).toBe("user@example.org");
    expect(read(`${first}\r\nX-Failed-Recipients: other@example.org`)?.headers.failedRecipient).toBeUndefined();
    expect(classify(inbound!)).toBe("bounce");
    expect(classify({ ...inbound!, subject: "Re: your email" })).toBe("reply");
  });

  test("uses only a stable cause for a matched report recipient", () => {
    const context = { subject: bounced, failedRecipient: "user@example.org", contactEmail: "User@Example.ORG" };
    expect(bounceEventDetail(notice, context)).toBe("recipient_invalid");
    expect(bounceEventDetail(notice, { ...context, contactEmail: "other@example.org" })).toBe("Delivery failure");
    expect(bounceEventDetail(notice, { ...context, contactEmail: undefined })).toBe("Delivery failure");
    expect(bounceEventDetail(notice, { ...context, subject: "Delivery Status Notification (Delay)" })).toBe("Delivery failure");
    expect(bounceEventDetail(`Status: 5.2.2\n\n${notice}`, context)).toBe("mailbox_full");
  });
});
