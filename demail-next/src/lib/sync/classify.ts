import { dsnReason, parseDsnReport } from "@/lib/deliverability/dsn-report";
import { classifyDsnCause } from "@/lib/deliverability/dsn";
import type { Inbound } from "./types";

export type InboundKind = "reply" | "auto_reply" | "bounce";

export function classify(m: Inbound): InboundKind {
  if (m.deliveryStatus) {
    const report = parseDsnReport(m.deliveryStatus);
    if (report.isBounce) {
      if (report.permanent && (!report.action || report.action === "failed")) return "bounce";
      if (report.action !== "failed") return "auto_reply";
    }
  }
  const local = m.fromEmail.split("@")[0]?.toLowerCase() ?? "";
  const type = m.contentType.toLowerCase();
  // Delay and warning notices are not failures, so they never suppress.
  const delay = /\(delay\)|\bdelay(ed)?\b|\bwarning\b|still trying/i.test(m.subject);
  const dsn = local === "mailer-daemon" || local === "postmaster" || type.includes("delivery-status") || /^\s*(undeliverable|delivery status notification|mail delivery failed|returned mail)/i.test(m.subject);
  if (dsn && delay) return "auto_reply";
  if (dsn) return "bounce";
  const h = m.headers;
  const autoSubmitted = h.autoSubmitted?.trim().toLowerCase();
  const precedence = h.precedence?.trim().toLowerCase();
  if (
    (autoSubmitted && autoSubmitted !== "no") ||
    (precedence && ["bulk", "auto_reply", "junk"].includes(precedence)) ||
    h.xAutoreply !== undefined ||
    /\b(oof|autoreply)\b/i.test(h.xAutoResponseSuppress ?? "") ||
    /^\s*(automatic reply|out of office)/i.test(m.subject)
  ) {
    return "auto_reply";
  }
  return "reply";
}

// Use one set of plain-text report fields before the returned message.
export function bounceEventDetail(text: string, notice?: { subject: string; failedRecipient?: string; contactEmail?: string }): string {
  const fallback = "Delivery failure";
  const report: string[] = [];
  let status = false;
  let diagnostic = false;
  let diagnosticContinuation = false;
  let reportEnded = false;
  let recipientSeen = false;
  for (const line of text.split("\n")) {
    const field = line.trim();
    if (/^(?:(?:-{2,}[ \t]*)?original message(?: headers)?\b|message\/rfc822\b)/i.test(field)) break;
    if (/^final-recipient:/i.test(field)) {
      if (recipientSeen || status || diagnostic) return fallback;
      recipientSeen = true;
    }
    const nextStatus = /^status:[ \t]*[245]\.\d{1,3}\.\d{1,3}$/i.test(field);
    const nextDiagnostic = /^diagnostic-code:[^;]*;[ \t]*.+$/i.test(field);
    if (nextStatus || nextDiagnostic) {
      if (reportEnded || (nextStatus && status) || (nextDiagnostic && diagnostic)) return fallback;
      report.push(field);
      status ||= nextStatus;
      diagnostic ||= nextDiagnostic;
      diagnosticContinuation = nextDiagnostic;
    } else if (diagnosticContinuation && field && /^[ \t]/u.test(line) && !/^[a-z][a-z0-9-]*:/i.test(field)) {
      report.push(line);
    } else if ((status || diagnostic) && !/^[a-z][a-z0-9-]*:/i.test(field)) {
      reportEnded = true;
      diagnosticContinuation = false;
    } else {
      diagnosticContinuation = false;
    }
  }
  if (report.length > 0) return classifyDsnCause(dsnReason(parseDsnReport(report.join("\n")))) || fallback;
  if (!notice?.failedRecipient || notice.failedRecipient !== notice.contactEmail?.toLowerCase()) return fallback;
  const parsed = parseDsnReport(text, notice.subject, notice.failedRecipient);
  if (!parsed.permanent || parsed.failedRecipient?.toLowerCase() !== notice.failedRecipient) return fallback;
  return classifyDsnCause(dsnReason(parsed)) || fallback;
}
