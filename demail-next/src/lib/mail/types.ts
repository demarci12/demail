export type MailThread = {
  providerThreadId: string;
  inReplyToRfcId: string | null;
  references: string[];
};

export type OutgoingMail = {
  campaign?: boolean;
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  text: string;
  html?: string;
  unsubscribeUrl: string;
  oneClickUrl: string;
  idempotencyKey: string;
  messageId?: string;
  thread?: MailThread;
  plain?: boolean;
  // Sent as X-Demail-Ref so a placement test is recognised in the recipient mailbox.
  ref?: string;
};

export type SendOutcome =
  | { ok: true; id: string; providerThreadId?: string; rfcMessageId?: string }
  | { ok: false; retryable: boolean; message: string; retryAfterMs?: number; rejected?: boolean };

// Maps a provider HTTP status to an outcome without echoing the response body.
export function failFromStatus(service: string, status: number, retryAfterMs?: number): Extract<SendOutcome, { ok: false }> {
  const retryable = status === 408 || status === 429 || status >= 500;
  return { ok: false, retryable, rejected: status === 429, message: `${service} returned HTTP ${status}`, retryAfterMs };
}
