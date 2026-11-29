import { classifyDsnCause } from "@/lib/deliverability/dsn";
import type { Inbound } from "./types";

export type InboundKind = "reply" | "auto_reply" | "bounce";

export function classify(m: Inbound): InboundKind {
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
export function bounceEventDetail(text: string): string {
  const fallback = "Delivery failure";
  let status = "";
  let diagnostic = "";
  let reportEnded = false;
  let recipientSeen = false;
  for (const line of text.split("\n")) {
    const field = line.trim();
    if (/^(?:(?:-{2,}[ \t]*)?original message(?: headers)?\b|message\/rfc822\b)/i.test(field)) break;
    if (/^final-recipient:/i.test(field)) {
      if (recipientSeen || status || diagnostic) return fallback;
      recipientSeen = true;
    }
    const nextStatus = /^status:[ \t]*([245]\.\d{1,3}\.\d{1,3})$/i.exec(field)?.[1];
    const nextDiagnostic = /^diagnostic-code:[^;]*;[ \t]*(.+)$/i.exec(field)?.[1];
    if (nextStatus || nextDiagnostic) {
      if (reportEnded || (nextStatus && status) || (nextDiagnostic && diagnostic)) return fallback;
      status ||= nextStatus ?? "";
      diagnostic ||= nextDiagnostic ?? "";
    } else if ((status || diagnostic) && !/^[a-z][a-z0-9-]*:/i.test(field)) {
      reportEnded = true;
    }
  }
  return classifyDsnCause(`${status} ${diagnostic}`) || fallback;
}
