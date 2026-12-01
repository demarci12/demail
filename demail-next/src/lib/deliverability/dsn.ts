export type DsnCause = "" | "recipient_invalid" | "mailbox_full" | "reputation_block" | "transient";

const mailboxFullMarkers = [
  "mailbox full",
  "mailbox is full",
  "over quota",
  "quota exceeded",
  "exceeded storage",
  "insufficient storage",
  "out of storage",
  "quotaexceeded",
];

const recipientMarkers = [
  "user unknown",
  "unknown user",
  "no such user",
  "no such recipient",
  "no such mailbox",
  "user not found",
  "recipient not found",
  "recipient unknown",
  "unknown recipient",
  "invalid recipient",
  "invalid mailbox",
  "mailbox not found",
  "mailbox is disabled",
  "mailbox disabled",
  "account has been disabled",
  "account is disabled",
  "unrouteable address",
  "unroutable address",
  "no mailbox here",
  "not a valid mailbox",
  "user doesn't have an account",
  "user doesn't have a ",
  "address not found",
  "address couldn't be found",
];

const weakRecipientMarkers = [
  "recipient address rejected",
  "recipient rejected",
  "mailbox unavailable",
  "does not exist",
  "doesn't exist",
];

const transientMarkers = [
  "greylist",
  "grey-list",
  "try again",
  "temporarily",
  "rate limit",
  "too many",
];

const senderScopedMarkers = [
  "sender address",
  "sender domain",
  "sender's domain",
  "domain of sender",
  "envelope sender",
  "sender rejected",
  "sender verify failed",
  "sender not allowed",
  "mail from",
];

const sessionMarkers = [
  "helo",
  "ehlo",
  "fully-qualified",
  "fully qualified",
  "relay access denied",
  "relay denied",
  "relaying denied",
  "not permitted to relay",
  "unable to relay",
  "client host rejected",
  "client host blocked",
  "authentication required",
  "auth required",
  "not authenticated",
  "not authorized",
  "blacklist",
  "blocklist",
  "blocked using",
  "listed in",
  "spamhaus",
  "dnsbl",
  "listed at",
  "listed on",
  "listed by",
  "spam",
  "unsolicited",
  "reputation",
  "blocked",
  "banned",
  "spoof",
  "dmarc",
  "unauthenticated",
  "service unavailable",
  "connection refused",
  "policy",
];

const weakBlockMarkers = [
  "access denied",
  "message rejected",
  "rejected by",
  "not accepted",
];

export type EnhancedStatus = { class: 2 | 4 | 5; subject: number; detail: number };

// A specific permanent status takes precedence over quoted deferrals.
export function enhancedStatusIn(text: string): EnhancedStatus | undefined {
  let first: EnhancedStatus | undefined;
  let firstSpecific: EnhancedStatus | undefined;
  for (const [token] of text.matchAll(/[\p{Nd}.]+/gu)) {
    const code = /^\.*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.*$/.exec(token);
    if (!code) continue;
    const statusClass = Number(code[1]);
    if (statusClass !== 2 && statusClass !== 4 && statusClass !== 5) continue;
    const status: EnhancedStatus = { class: statusClass, subject: Number(code[2]), detail: Number(code[3]) };
    first ??= status;
    if (status.subject === 0 && status.detail === 0) continue;
    if (status.class === 5) return status;
    firstSpecific ??= status;
  }
  return firstSpecific ?? first;
}

export function addressIsFine(cause: DsnCause): boolean {
  return cause === "mailbox_full" || cause === "reputation_block" || cause === "transient";
}

export function namesAddress(cause: DsnCause): boolean {
  return cause === "recipient_invalid";
}

function statusCause(status: EnhancedStatus | undefined): DsnCause {
  if (status?.class !== 5) return "";
  switch (status.subject) {
    case 1:
      if ([1, 2, 3, 6, 10].includes(status.detail)) return "recipient_invalid";
      if (status.detail === 7 || status.detail === 8) return "reputation_block";
      break;
    case 2:
      if (status.detail === 1) return "recipient_invalid";
      if (status.detail === 3) return "reputation_block";
      break;
    case 3:
      return "transient";
    case 4:
      if (status.detail !== 1 && status.detail !== 4) return "transient";
      break;
    case 6:
    case 7:
      return "reputation_block";
  }
  return "";
}

// Classify diagnostic text from a delivery refusal.
export function classifyDsnCause(text: string): DsnCause {
  const lower = text.replaceAll("\u0130", "i").toLowerCase();
  const status = enhancedStatusIn(lower);
  const has = (markers: string[]) => markers.some((marker) => lower.includes(marker));

  if (status?.class === 4) return "transient";
  if (has(senderScopedMarkers)) return "reputation_block";
  if ((status?.class === 5 && status.subject === 2 && status.detail === 2) || has(mailboxFullMarkers)) return "mailbox_full";
  if (has(recipientMarkers)) return "recipient_invalid";
  if (has(transientMarkers)) return "transient";
  if (has(sessionMarkers)) return "reputation_block";

  const cause = statusCause(status);
  if (has(weakRecipientMarkers) && !addressIsFine(cause)) return "recipient_invalid";
  if (cause === "" && has(weakBlockMarkers)) return "reputation_block";
  return cause;
}

export function confidentRecipientFailure(reason: string): boolean {
  const status = enhancedStatusIn(reason);
  if (/^\s*4\d{2}[ -]/.test(reason)) return false;
  if (classifyDsnCause(reason) !== "recipient_invalid") return false;
  return statusCause(status) === "recipient_invalid" ||
    recipientMarkers.some((marker) => reason.toLowerCase().includes(marker));
}
