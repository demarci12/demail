import { beforeEach, describe, expect, test, vi } from "vitest";
import { sendMail } from "@/lib/email/resend";
import { sendGmail } from "@/lib/mail/gmail";
import { sendGraph } from "@/lib/mail/graph";
import { buildMime, parseAddress } from "@/lib/mail/mime";
import { sendThrough } from "@/lib/mail/send";
import { sendSmtp } from "@/lib/mail/smtp/send";
import type { OutgoingMail } from "@/lib/mail/types";

vi.mock("@/lib/email/resend", () => ({ sendMail: vi.fn() }));
vi.mock("@/lib/mail/gmail", () => ({ sendGmail: vi.fn() }));
vi.mock("@/lib/mail/graph", () => ({ sendGraph: vi.fn() }));
vi.mock("@/lib/mail/smtp/send", () => ({ sendSmtp: vi.fn() }));

const mail = (over: Partial<OutgoingMail> = {}): OutgoingMail => ({
  from: "Ada Lovelace <ada@example.com>",
  to: "bo@example.org",
  subject: "Hello",
  text: "Plain body",
  unsubscribeUrl: "https://app.example.com/unsubscribe/t",
  oneClickUrl: "https://app.example.com/api/unsubscribe/t",
  idempotencyKey: "k",
  ...over,
});
const headerBlock = (raw: string) => raw.split("\r\n\r\n")[0];
const decodeBody = (raw: string, type: string) => {
  const m = new RegExp(`Content-Type: ${type}; charset="UTF-8"\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(raw);
  return m ? Buffer.from(m[1].replace(/\r\n/g, ""), "base64").toString("utf8") : null;
};

describe("parseAddress", () => {
  test("name and address", () => expect(parseAddress("Ada <ada@x.com>")).toEqual({ name: "Ada", address: "ada@x.com" }));
  test("bare address", () => expect(parseAddress("ada@x.com")).toEqual({ name: "", address: "ada@x.com" }));
  test("quotes and backslashes leave the name", () => {
    expect(parseAddress('"Ada \\"the\\" Countess" <ada@x.com>').name).toBe("Ada the Countess");
  });
  test("control characters never survive", () => {
    const p = parseAddress("Ada\r\nBcc: evil@x.com <ada@x.com>");
    expect(p.name).not.toMatch(/[\r\n]/);
  });
});

describe("buildMime", () => {
  test("has the required headers and a Message-ID on the sending domain", () => {
    const { raw, messageId } = buildMime(mail(), "mail.example.com");
    const h = headerBlock(raw);
    expect(messageId).toMatch(/^<[0-9a-f-]{36}@mail\.example\.com>$/);
    expect(h).toContain(`Message-ID: ${messageId}`);
    expect(h).toContain('From: "Ada Lovelace" <ada@example.com>');
    expect(h).toContain("To: bo@example.org");
    expect(h).toContain("MIME-Version: 1.0");
    expect(h).toMatch(/Date: [A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} \+0000/);
    expect(h).toMatch(/Content-Type: multipart\/alternative; boundary="demail_[0-9a-f]{24}"/);
  });
  test("every Message-ID is new", () => {
    expect(buildMime(mail(), "x.com").messageId).not.toBe(buildMime(mail(), "x.com").messageId);
  });
  test("one-click unsubscribe headers (RFC 8058) are on by default and can be left off", () => {
    const on = headerBlock(buildMime(mail(), "x.com").raw);
    expect(on).toContain("List-Unsubscribe: <https://app.example.com/api/unsubscribe/t>");
    expect(on).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
    expect(headerBlock(buildMime(mail(), "x.com", false).raw)).not.toContain("List-Unsubscribe");
  });
  test("plain text part is base64 UTF-8 and lines are at most 76 characters", () => {
    const text = "árvíztűrő ".repeat(60);
    const { raw } = buildMime(mail({ text }), "x.com");
    expect(decodeBody(raw, "text/plain")).toBe(text);
    const body = /base64\r\n\r\n([\s\S]*?)\r\n--/.exec(raw)![1].split("\r\n");
    for (const line of body) expect(line.length).toBeLessThanOrEqual(76);
  });
  test("an html part is added only when there is html, and it ends the message with a closing boundary", () => {
    expect(buildMime(mail(), "x.com").raw).not.toContain("text/html");
    const { raw } = buildMime(mail({ html: "<p>Hi</p>" }), "x.com");
    expect(decodeBody(raw, "text/html")).toBe("<p>Hi</p>");
    expect(raw).toMatch(/--demail_[0-9a-f]{24}--\r\n$/);
  });
  test("a non-ASCII subject becomes RFC 2047 encoded words of at most 42 bytes", () => {
    const { raw } = buildMime(mail({ subject: "Árvíztűrő tükörfúrógép és más hosszú tárgy" }), "x.com");
    const subject = /Subject: ([\s\S]*?)\r\nDate:/.exec(raw)![1];
    const words = subject.split("\r\n ");
    expect(words.length).toBeGreaterThan(1);
    for (const w of words) {
      const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(w);
      expect(m).not.toBeNull();
      expect(Buffer.from(m![1], "base64").length).toBeLessThanOrEqual(45);
    }
    expect(words.map((w) => Buffer.from(/\?B\?(.*)\?=/.exec(w)![1], "base64").toString("utf8")).join("")).toBe("Árvíztűrő tükörfúrógép és más hosszú tárgy");
  });
  test("an ASCII subject stays readable", () => {
    expect(buildMime(mail({ subject: "Quick question" }), "x.com").raw).toContain("Subject: Quick question\r\n");
  });
  test("a CR or LF in the subject cannot inject a header", () => {
    const { raw } = buildMime(mail({ subject: "Hi\r\nBcc: evil@x.com" }), "x.com");
    expect(headerBlock(raw)).not.toMatch(/\r\nBcc:/);
  });
  test("a CR or LF in an address cannot inject a header", () => {
    const { raw } = buildMime(mail({ to: "bo@example.org\r\nBcc: evil@x.com" }), "x.com");
    expect(headerBlock(raw)).not.toMatch(/\r\nBcc:/);
  });
  test("a CR or LF in the unsubscribe URL cannot inject a header", () => {
    const { raw } = buildMime(mail({ oneClickUrl: "https://x.com/u\r\nBcc: evil@x.com" }), "x.com");
    expect(headerBlock(raw)).not.toMatch(/\r\nBcc:/);
  });
  test("a follow-up carries In-Reply-To and References", () => {
    const h = headerBlock(buildMime(mail({ thread: { providerThreadId: "t", inReplyToRfcId: "<a@x.com>", references: ["<root@x.com>", "<a@x.com>"] } }), "x.com").raw);
    expect(h).toContain("In-Reply-To: <a@x.com>");
    expect(h).toContain("References: <root@x.com> <a@x.com>");
  });
  test("a first email carries neither", () => {
    const h = headerBlock(buildMime(mail(), "x.com").raw);
    expect(h).not.toContain("In-Reply-To");
    expect(h).not.toContain("References");
  });
  test("Reply-To appears only when set", () => {
    expect(headerBlock(buildMime(mail(), "x.com").raw)).not.toContain("Reply-To");
    expect(headerBlock(buildMime(mail({ replyTo: "Team <team@example.com>" }), "x.com").raw)).toContain('Reply-To: "Team" <team@example.com>');
  });
  test("a non-ASCII display name is encoded, not sent raw", () => {
    const h = headerBlock(buildMime(mail({ from: "Kovács Ádám <adam@example.com>" }), "x.com").raw);
    expect(h).toMatch(/From: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <adam@example\.com>/);
  });
});

test("only supported fields set From, To and Message-ID", () => {
  const decorated = { ...mail(), headers: { From: "other@example.com", To: "other@example.com", "Message-ID": "<other@example.com>" } };
  const { raw, messageId } = buildMime(decorated, "x.com");
  const headers = headerBlock(raw).split("\r\n");
  expect(headers.filter((header) => header.startsWith("From:"))).toEqual(['From: "Ada Lovelace" <ada@example.com>']);
  expect(headers.filter((header) => header.startsWith("To:"))).toEqual(["To: bo@example.org"]);
  expect(headers.filter((header) => header.startsWith("Message-ID:"))).toEqual([`Message-ID: ${messageId}`]);
});

describe("outgoing body limit", () => {
  const admin = {} as Parameters<typeof sendThrough>[0];
  const mailbox = (provider: Parameters<typeof sendThrough>[1]["provider"]) => ({ provider }) as Parameters<typeof sendThrough>[1];

  beforeEach(() => vi.clearAllMocks());

  test.each(["resend", "google", "microsoft", "smtp"] as const)("rejects excess combined UTF-8 bytes before calling %s", async (provider) => {
    const message = mail({ text: "é".repeat(150 * 1024), html: "a" });
    await expect(sendThrough(admin, mailbox(provider), message)).resolves.toEqual({ ok: false, retryable: false, message: "The email body exceeds 300 KiB" });
    for (const send of [sendMail, sendGmail, sendGraph, sendSmtp]) expect(send).not.toHaveBeenCalled();
  });

  test("accepts exactly 300 KiB of combined plain-text and HTML body", async () => {
    vi.mocked(sendMail).mockResolvedValueOnce({ ok: true, id: "sent" });
    const message = mail({ text: "é".repeat(100 * 1024), html: "a".repeat(100 * 1024) });
    await expect(sendThrough(admin, mailbox("resend"), message)).resolves.toEqual({ ok: true, id: "sent" });
    expect(sendMail).toHaveBeenCalledExactlyOnceWith(message);
  });
});
