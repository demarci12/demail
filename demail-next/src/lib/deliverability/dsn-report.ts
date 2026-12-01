import { addressIsFine, classifyDsnCause, confidentRecipientFailure, enhancedStatusIn } from "./dsn";

const REASON_LIMIT = 500;
const RETURNED_MESSAGE = /^[ \t]*(?:-{2,}[ \t]*original message\b|original message headers\b|message\/rfc822\b)/im;
const TRANSIENT_NOTICE = /\b(?:delay|delayed|will retry|will be retried|temporar(?:y|ily)|still trying)\b/i;
const FIELD_NAME = /^[a-z][a-z0-9-]*:/i;
const REPLY_LINE = /^[ \t]*[45]\d{2}[ -]\S/u;

export type DsnReport = {
  isBounce: boolean;
  permanent: boolean;
  failedRecipient?: string;
  originalMessageId?: string;
  status?: string;
  action?: string;
  diagnostic?: string;
};

function boundReason(value: string): string {
  const clean = value.replace(/[\p{White_Space}\p{Cc}]+/gu, " ").trim();
  return Array.from(clean).slice(0, REASON_LIMIT).join("");
}

function recipientAddress(value: string): string | undefined {
  const trimmed = value.trim();
  const address = trimmed.startsWith("<") && trimmed.endsWith(">") ? trimmed.slice(1, -1) : trimmed;
  return /^[^\s<>@,]+@[^\s<>@,]+$/u.test(address) ? address : undefined;
}

function readGroup(group: string): DsnReport {
  let finalRecipient: string | undefined;
  let originalRecipient: string | undefined;
  let status: string | undefined;
  let action: string | undefined;
  let diagnostic: string | undefined;
  const lines = group.split(/\r?\n/u);
  for (const [index, raw] of lines.entries()) {
    const field = raw.trim();
    const final = /^final-recipient:[^;]*;[ \t]*(.+)$/iu.exec(field);
    if (final) finalRecipient ??= recipientAddress(final[1]);
    const original = /^original-recipient:[^;]*;[ \t]*(.+)$/iu.exec(field);
    if (original) originalRecipient ??= recipientAddress(original[1]);
    status ??= /^status:[ \t]*([245]\.\d{1,3}\.\d{1,3})$/iu.exec(field)?.[1];
    action ??= /^action:[ \t]*(failed|delayed|delivered|relayed|expanded)$/iu.exec(field)?.[1].toLowerCase();
    const reply = /^diagnostic-code:[^;]*;[ \t]*(.+)$/iu.exec(field);
    if (diagnostic === undefined && reply) {
      const parts = [reply[1]];
      for (let next = index + 1; next < lines.length; next++) {
        const continuation = lines[next].trim();
        if (!/^[ \t]/u.test(lines[next]) || !continuation || FIELD_NAME.test(continuation)) break;
        parts.push(continuation);
      }
      diagnostic = boundReason(parts.join(" "));
    }
  }

  const smtpClass = /^[245]\d{2}(?=$|[ \t-])/u.exec(diagnostic ?? "")?.[0][0];
  const decision = status?.[0] ?? smtpClass;
  return {
    isBounce: status !== undefined || action !== undefined || smtpClass !== undefined,
    permanent: decision === "5" || (decision === undefined && action === "failed"),
    failedRecipient: finalRecipient ?? originalRecipient,
    status,
    action,
    diagnostic,
  };
}

export function readRecipientDeliveryStatus(part: string, email: string): DsnReport | undefined {
  const expected = email.toLowerCase();
  const matches = part.split(/\r?\n[ \t]*\r?\n/u).filter((group) =>
    [...group.matchAll(/^[ \t]*(?:final|original)-recipient:[^;]*;[ \t]*(.+)$/gimu)]
      .some((field) => recipientAddress(field[1])?.toLowerCase() === expected),
  );
  if (matches.length !== 1) return undefined;
  const group = matches[0];
  if (["final-recipient", "original-recipient", "status", "action", "diagnostic-code"]
    .some((field) => (group.match(new RegExp(`^[ \\t]*${field}:`, "gim"))?.length ?? 0) > 1)) return undefined;
  const report = readGroup(group);
  return report.failedRecipient?.toLowerCase() === expected ? report : undefined;
}

export function isPermanentRecipientFailure(report: DsnReport): boolean {
  const diagnostic = report.diagnostic ?? "";
  return report.permanent && (report.action === undefined || report.action === "failed") &&
    !TRANSIENT_NOTICE.test(diagnostic) && !/^4\d{2}[ -]/.test(diagnostic) &&
    !addressIsFine(classifyDsnCause(diagnostic)) && confidentRecipientFailure(dsnReason(report));
}

function quotedReply(notice: string): string {
  const lines = notice.split(/\r?\n/u);
  const start = lines.findIndex((line) => REPLY_LINE.test(line));
  if (start < 0) {
    for (const line of lines) {
      const remote = line.search(/remote (?:mail )?server/iu);
      if (remote < 0) continue;
      const reply = /:[ \t]+([45]\d{2}[ -]\S.*)/u.exec(line.slice(remote));
      if (reply) return boundReason(reply[1]);
    }
    return "";
  }
  const parts = [lines[start]];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim() || (!REPLY_LINE.test(line) && !/^[ \t]/u.test(line))) break;
    parts.push(line);
  }
  return boundReason(parts.join(" "));
}

// Parse machine fields from a notice body before the returned message.
export function parseDsnReport(body: string, subject = "", failedRecipients = ""): DsnReport {
  const returnedAt = body.search(RETURNED_MESSAGE);
  const notice = returnedAt < 0 ? body : body.slice(0, returnedAt);
  const returned = returnedAt < 0 ? body : body.slice(returnedAt);
  let report: DsnReport = { isBounce: false, permanent: false };
  for (const group of notice.split(/\r?\n[ \t]*\r?\n/u)) {
    const candidate = readGroup(group);
    if (candidate.permanent) {
      report = candidate;
      break;
    }
    if (!report.isBounce && (candidate.isBounce || (!report.diagnostic && candidate.diagnostic))) report = candidate;
  }
  const headerRecipient = recipientAddress(failedRecipients.split(",", 1)[0]);
  if (!report.isBounce && headerRecipient && !TRANSIENT_NOTICE.test(subject) && !TRANSIENT_NOTICE.test(notice)) {
    report = { isBounce: true, permanent: true, failedRecipient: headerRecipient, diagnostic: report.diagnostic ?? quotedReply(notice) };
  }
  for (const match of returned.matchAll(/^[ \t]*message-id:[ \t]*<([^\s<>]+)>/gimu)) {
    report.originalMessageId = match[1];
  }
  return report;
}

// Require a single recipient's evidence before changing the contact's send eligibility.
export function confirmsDsnRecipient(body: string, subject: string, failedRecipient: string | undefined, email: string): boolean {
  const returnedAt = body.search(RETURNED_MESSAGE);
  const notice = returnedAt < 0 ? body : body.slice(0, returnedAt);
  if (TRANSIENT_NOTICE.test(subject)) return false;
  const expected = email.toLowerCase();
  if (failedRecipient && failedRecipient.toLowerCase() !== expected) return false;
  const groups = notice.split(/\r?\n[ \t]*\r?\n/u);
  const reports = groups.map(readGroup).filter((report) => report.isBounce || report.failedRecipient || report.diagnostic);
  if (reports.length > 1 || (notice.match(/^[ \t]*final-recipient:/gimu)?.length ?? 0) > 1 ||
    (notice.match(/^[ \t]*original-recipient:/gimu)?.length ?? 0) > 1) return false;
  const report = reports[0] ?? parseDsnReport(notice, subject, failedRecipient);
  const recipient = report.failedRecipient?.toLowerCase() ?? failedRecipient?.toLowerCase();
  return recipient === expected && isPermanentRecipientFailure(report);
}

// The reason can contain private mail text. Keep it out of delivery history.
export function dsnReason(report: DsnReport, fallback = ""): string {
  const { status, diagnostic } = report;
  if (!diagnostic) return status ?? boundReason(fallback);
  if (!status) return diagnostic;
  const fromStatus = enhancedStatusIn(status);
  const fromDiagnostic = enhancedStatusIn(diagnostic);
  if (fromStatus && fromDiagnostic && fromStatus.class === fromDiagnostic.class &&
    fromStatus.subject === fromDiagnostic.subject && fromStatus.detail === fromDiagnostic.detail) return diagnostic;
  return boundReason(`${status} ${diagnostic}`);
}
