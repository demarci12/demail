import { describe, expect, test } from "vitest";
import { confirmsDsnRecipient, dsnReason, isPermanentRecipientFailure, parseDsnReport, readRecipientDeliveryStatus } from "@/lib/deliverability/dsn-report";
import { parseMessage } from "@/lib/mail/imap/message";
import { parseGmailMessage } from "@/lib/sync/gmail";

describe("delivery status reports", () => {
  test("IMAP and Gmail expose the MIME report separately from the visible body", () => {
    const report = "Reporting-MTA: dns; example.com\r\n\r\nFinal-Recipient: rfc822; full@example.com\r\nAction: failed\r\nStatus: 5.2.2\r\n\r\nFinal-Recipient: rfc822; invalid@example.com\r\nAction: failed\r\nStatus: 5.1.1";
    const visible = "Delivery incomplete --report";
    const raw = ["Content-Type: multipart/report; boundary=report", "", "--report", "Content-Type: text/plain", "", visible,
      "--report", "Content-Type: message/delivery-status", "", report, "--report--", ""].join("\r\n");
    const imap = parseMessage(Buffer.from(raw));
    const gmail = parseGmailMessage({ id: "report", payload: { mimeType: "multipart/report", parts: [
      { mimeType: "text/plain", body: { data: Buffer.from(visible).toString("base64url") } },
      { mimeType: "message/delivery-status", body: { data: Buffer.from(report).toString("base64url") } },
    ] } });
    expect(imap.text?.trim()).toBe(visible);
    expect(gmail.text).toBe(visible);
    for (const part of [imap.deliveryStatus, gmail.deliveryStatus]) {
      expect(part?.trim()).toBe(report);
      expect(isPermanentRecipientFailure(readRecipientDeliveryStatus(part!, "invalid@example.com")!)).toBe(true);
      expect(isPermanentRecipientFailure(readRecipientDeliveryStatus(part!, "full@example.com")!)).toBe(false);
      expect(readRecipientDeliveryStatus(part!, "unrelated@example.com")).toBeUndefined();
    }
  });
  test("suppression requires a permanent recipient-specific failure", () => {
    const email = "nobody@example.com";
    const report = (status: string, diagnostic: string) =>
      `Final-Recipient: rfc822; ${email}\nAction: failed\nStatus: ${status}\nDiagnostic-Code: smtp; ${diagnostic}`;
    const invalid = report("5.1.1", "550 5.1.1 user unknown");
    const confirms = (body: string, header?: string) => confirmsDsnRecipient(body, "Delivery failure", header, email);
    expect(confirms(invalid)).toBe(true);
    expect(confirms(invalid, "other@example.com")).toBe(false);
    expect(confirms(invalid + "\n\nFinal-Recipient: rfc822; other@example.com\nStatus: 5.1.1")).toBe(false);
    expect(confirms(report("5.2.2", "552 mailbox full"))).toBe(false);
    expect(confirms(report("5.1.1", "550 sender address rejected"))).toBe(false);
    expect(confirms(report("5.0.0", "550 mailbox unavailable"))).toBe(false);
    expect(confirms(report("4.1.1", "450 user unknown"))).toBe(false);
    expect(confirms("550 5.1.1 user unknown")).toBe(false);
    expect(confirms("550 5.1.1 user unknown", email)).toBe(true);
  });
  test("reads machine fields and the returned message id", () => {
    const body = [
      "Delivery failed.",
      "",
      "Final-Recipient: rfc822; nobody@example.com",
      "Action: FAILED",
      "Status: 5.1.1",
      "Diagnostic-Code: smtp; 550 5.1.1 user unknown",
      "",
      "--- Original message headers ---",
      "Message-ID: <campaign@example.org>",
      "Status: 4.7.1",
    ].join("\r\n");
    const report = parseDsnReport(body);
    expect(report).toMatchObject({
      isBounce: true,
      permanent: true,
      failedRecipient: "nobody@example.com",
      originalMessageId: "campaign@example.org",
      status: "5.1.1",
      action: "failed",
    });
    expect(dsnReason(report)).toBe("550 5.1.1 user unknown");
  });

  test.each([
    ["Status: 5.1.1", true],
    ["Diagnostic-Code: smtp; 550 user unknown", true],
    ["Action: failed", true],
    ["Action: failed\nStatus: 4.4.1", false],
    ["Action: failed\nDiagnostic-Code: smtp; 451 try again", false],
    ["Action: delayed\nStatus: 4.4.1", false],
    ["Action: failed\nStatus: 4.4.1\nDiagnostic-Code: smtp; 550 refused", false],
  ])("determines permanence from %j", (body, permanent) => {
    expect(parseDsnReport(body)).toMatchObject({ isBounce: true, permanent });
  });

  test.each([
    "Ordinary mail about a permanent failure.",
    "550 failure",
    "Status: 5.1.1extra",
    "--- Original message headers ---\nStatus: 5.1.1",
  ])("does not treat %j as a machine field", (body) => {
    expect(parseDsnReport(body)).toMatchObject({ isBounce: false, permanent: false });
  });

  test("selects one permanent recipient group without borrowing diagnostic fields", () => {
    const body = [
      "Final-Recipient: rfc822; first@example.com",
      "Action: delayed",
      "Status: 4.2.2",
      "Diagnostic-Code: smtp; 452 over quota",
      "",
      "Final-Recipient: rfc822; second@example.com",
      "Status: 5.1.1",
    ].join("\n");
    const report = parseDsnReport(body);
    expect(report).toMatchObject({ failedRecipient: "second@example.com", permanent: true });
    expect(report.diagnostic).toBeUndefined();
    expect(dsnReason(report)).toBe("5.1.1");
  });

  test("reads a statusless failed-recipient header and the remote reply", () => {
    const body = "The response from the remote server was:\n550 user unknown\n\n----- Original message -----\nSubject: Temporary notice\nMessage-ID: <id@example.org>";
    const report = parseDsnReport(body, "Delivery Status Notification (Failure)", "<info@example.org>, other@example.org");
    expect(report).toMatchObject({
      isBounce: true,
      permanent: true,
      failedRecipient: "info@example.org",
      originalMessageId: "id@example.org",
    });
    expect(dsnReason(report)).toBe("550 user unknown");
  });

  test.each([
    ["", "Delivery Status Notification (Delay)", "info@example.org"],
    ["Delivery is delayed and will retry.", "Delivery status", "info@example.org"],
    ["Status: 4.4.1", "Delivery status", "info@example.org"],
    ["Mail delivery", "Delivery status", "bad address"],
  ])("keeps a failed-recipient hint from making %j permanent", (body, subject, recipients) => {
    expect(parseDsnReport(body, subject, recipients).permanent).toBe(false);
  });

  test("reads an inline remote reply on one line", () => {
    const body = "SMTP error from remote mail server after RCPT TO: recipient; host mx.example.org: 552 5.2.2 Mailbox full";
    expect(dsnReason(parseDsnReport(body, "Undeliverable", "user@example.org"))).toBe("552 5.2.2 Mailbox full");
  });

  test("continues after long malformed delimiter and remote-reply lines", () => {
    const report = parseDsnReport(
      `${"-".repeat(40_000)} malformed delimiter\n${"remote mail server ".repeat(2_500)} no reply\nSMTP error from remote server: 552 5.2.2 Mailbox full\n----- Original message -----\nMessage-ID: <id@example.org>`,
      "Undeliverable",
      "user@example.org",
    );
    expect(report.originalMessageId).toBe("id@example.org");
    expect(dsnReason(report)).toBe("552 5.2.2 Mailbox full");
  });

  test("collapses folded text and caps diagnostic and reason at 500 code points", () => {
    const body = `Status: 5.1.1\nDiagnostic-Code: smtp; 550 first\n\tsecond\x07 \u{1f642}${"🙂".repeat(900)}\nRemote-MTA: dns; example.org`;
    const report = parseDsnReport(body);
    expect(report.diagnostic?.startsWith("550 first second 🙂")).toBe(true);
    expect(Array.from(report.diagnostic ?? "")).toHaveLength(500);
    const reason = dsnReason(report);
    expect(Array.from(reason)).toHaveLength(500);
    expect(reason.startsWith("5.1.1 550 first second 🙂")).toBe(true);
    expect(reason).not.toContain("\x07");
  });
});
