import { describe, expect, test } from "vitest";
import { bounceEventDetail, classify } from "@/lib/sync/classify";
import { classifyHit, BOT_AGENTS, MIN_CLICK_MS, MIN_OPEN_MS, type Hit } from "@/lib/tracking/classify";
import type { Inbound } from "@/lib/sync/types";

const inbound = (over: Partial<Inbound> & { headers?: Inbound["headers"] } = {}): Inbound =>
  ({
    providerMessageId: "m",
    providerThreadId: null,
    rfcMessageId: null,
    inReplyTo: null,
    references: [],
    fromEmail: "bo@example.org",
    fromName: "Bo",
    to: ["ada@example.com"],
    subject: "Re: hello",
    contentType: "text/plain",
    headers: {},
    ...over,
  }) as Inbound;

// Ported from dsn.Detect, dsn.IsTransientNotice and the auto-reply rules in replyclassify.
describe("inbound classification", () => {
  test("a person's reply is a reply", () => expect(classify(inbound())).toBe("reply"));
  test("TestParseOrdinaryBody: a Re: reply from a person is never a bounce", () => {
    expect(classify(inbound({ subject: "Re: Undeliverable? no, just thanks" }))).toBe("reply");
  });
  test.each(["mailer-daemon", "MAILER-DAEMON", "postmaster"])("TestDetect: sender %s is a bounce", (local) => {
    expect(classify(inbound({ fromEmail: `${local}@mail.example.org` }))).toBe("bounce");
  });
  test("TestDetect: a delivery-status content type is a bounce", () => {
    expect(classify(inbound({ contentType: "multipart/report; report-type=delivery-status" }))).toBe("bounce");
  });
  test.each(["Undeliverable: hello", "Delivery Status Notification (Failure)", "Mail delivery failed: returning message", "Returned mail: see transcript"])(
    "TestDetect: subject %s is a bounce",
    (subject) => expect(classify(inbound({ subject }))).toBe("bounce"),
  );
  test.each(["Delivery Status Notification (Delay)", "Warning: could not send message for past 4 hours", "Mail delivery delayed: still trying"])(
    "TestParseTransientNotPermanent: %s never suppresses",
    (subject) => expect(classify(inbound({ fromEmail: "mailer-daemon@x.org", subject }))).toBe("auto_reply"),
  );
  test.each([
    ["Auto-Submitted: auto-replied", { autoSubmitted: "auto-replied" }],
    ["Precedence: bulk", { precedence: "Bulk" }],
    ["Precedence: junk", { precedence: "junk" }],
    ["X-Autoreply present", { xAutoreply: "yes" }],
    ["X-Auto-Response-Suppress: OOF", { xAutoResponseSuppress: "DR, OOF, AutoReply" }],
  ])("%s is an auto reply", (_n, headers) => expect(classify(inbound({ headers }))).toBe("auto_reply"));
  test("Auto-Submitted: no is a normal reply", () => expect(classify(inbound({ headers: { autoSubmitted: "no" } }))).toBe("reply"));
  test.each(["Automatic reply: away", "Out of office until Monday"])("subject %s is an auto reply", (subject) => {
    expect(classify(inbound({ subject }))).toBe("auto_reply");
  });
  test("a person writing 'out of office' later in the subject is a reply", () => {
    expect(classify(inbound({ subject: "Re: I was out of office" }))).toBe("reply");
  });
});

const hit = (over: Partial<Hit> = {}): Hit => ({
  type: "open",
  method: "GET",
  userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/605",
  ip: "203.0.113.9",
  headers: {},
  msSinceSent: 60_000,
  ownReader: false,
  ...over,
});

// Ported from the engagement rules (event_tracking.go): machine opens and clicks are logged, never counted.
describe("classifyHit", () => {
  test("a human open counts", () => expect(classifyHit(hit())).toEqual({ counted: true, reason: null }));
  test("the owner's own read never counts, whatever else it looks like", () => {
    expect(classifyHit(hit({ ownReader: true, userAgent: "curl/8" }))).toEqual({ counted: false, reason: "own_read" });
  });
  test("HEAD requests and prefetch headers are prefetch", () => {
    expect(classifyHit(hit({ method: "head" })).reason).toBe("prefetch");
    expect(classifyHit(hit({ headers: { purpose: "prefetch" } })).reason).toBe("prefetch");
    expect(classifyHit(hit({ headers: { "sec-purpose": "prefetch;prerender" } })).reason).toBe("prefetch");
    expect(classifyHit(hit({ headers: { "x-moz": "prefetch" } })).reason).toBe("prefetch");
  });
  test.each(["Googlebot/2.1", "curl/8.1", "python-requests/2.31", "Slackbot-LinkExpanding", "Mozilla/5.0 HeadlessChrome/120", "Barracuda Sentinel", "Mozilla/5.0 (compatible; Proofpoint)", "Microsoft Office Protocol Discovery", "SomeCrawler"])(
    "scanner agent %s is a bot",
    (userAgent) => expect(classifyHit(hit({ userAgent })).reason).toBe("bot"),
  );
  test("a missing or blank user agent is a bot", () => {
    expect(classifyHit(hit({ userAgent: null })).reason).toBe("bot");
    expect(classifyHit(hit({ userAgent: "  " })).reason).toBe("bot");
  });
  test("Gmail's image proxy is a real open", () => {
    expect(BOT_AGENTS.some((r) => r.test("Mozilla/5.0 (Windows NT 5.1) GoogleImageProxy"))).toBe(false);
    expect(classifyHit(hit({ userAgent: "Mozilla/5.0 (Windows NT 5.1) GoogleImageProxy" })).counted).toBe(true);
  });
  test("Apple Mail Privacy Protection (17.x.x.x), plain or IPv4-mapped, is a privacy proxy", () => {
    expect(classifyHit(hit({ ip: "17.58.1.2" })).reason).toBe("privacy_proxy");
    expect(classifyHit(hit({ ip: "::ffff:17.58.1.2" })).reason).toBe("privacy_proxy");
    expect(classifyHit(hit({ ip: "117.1.2.3" })).counted).toBe(true);
    expect(classifyHit(hit({ ip: "2001:db8::1" })).counted).toBe(true);
  });
  test("an open under 3 seconds after sending is too early, at 3 seconds it counts", () => {
    expect(MIN_OPEN_MS).toBe(3_000);
    expect(classifyHit(hit({ msSinceSent: 2_999 })).reason).toBe("too_early");
    expect(classifyHit(hit({ msSinceSent: 3_000 })).counted).toBe(true);
  });
  test("a click under 10 seconds after sending is too early, at 10 seconds it counts", () => {
    expect(MIN_CLICK_MS).toBe(10_000);
    expect(classifyHit(hit({ type: "click", msSinceSent: 9_999 })).reason).toBe("too_early");
    expect(classifyHit(hit({ type: "click", msSinceSent: 10_000 })).counted).toBe(true);
  });
  test("an unknown send time is not too early", () => {
    expect(classifyHit(hit({ msSinceSent: null })).counted).toBe(true);
  });
});

describe("bounce event detail", () => {
  test("uses only a stable cause label from status and diagnostic fields", () => {
    expect(bounceEventDetail("Delivery failed.\r\nStatus: 5.2.2\r\nDiagnostic-Code: smtp; Mailbox full\r\n")).toBe("mailbox_full");
  });

  test("ignores diagnostic fields in the returned original message", () => {
    expect(bounceEventDetail("Status: 5.0.0\n-----Original Message-----\nDiagnostic-Code: smtp; User unknown")).toBe("Delivery failure");
  });

  test("keeps generic detail for unstructured text", () => {
    expect(bounceEventDetail("550 User unknown")).toBe("Delivery failure");
  });

  test("keeps generic detail for separate recipient report blocks", () => {
    const text = "Final-Recipient: rfc822; first@example.com\nStatus: 5.2.2\n\nFinal-Recipient: rfc822; second@example.com\nDiagnostic-Code: smtp; User unknown";
    expect(bounceEventDetail(text)).toBe("Delivery failure");
  });

  test("does not combine fields across a blank line", () => {
    expect(bounceEventDetail("Status: 5.2.2\n\nDiagnostic-Code: smtp; User unknown")).toBe("Delivery failure");
  });
});

// Go cases demail-next does not implement; see docs/port-map/TEST_GAPS.md.
describe("gaps: bounce parsing and engagement", () => {
  test.todo("TestParsePermanent: Permanent only from Status 5.x.x, Diagnostic-Code 5xx or Action failed without a 4.x.x status; a 4.x.x status overrides failed");
  test.todo("TestWithFailedRecipientsReadsAStatuslessNotice: X-Failed-Recipients header gives permanent with recipient info@example.org");
  test.todo("TestReasonIsBounded: the bounce diagnostic is cut at 500 characters");
  test.todo("Burst rule: a click from the same source on another link of the same message within the burst window makes the click a machine click");
});
