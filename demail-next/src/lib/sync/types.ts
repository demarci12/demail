export type InboundHeaders = {
  failedRecipient?: string;
  autoSubmitted?: string;
  precedence?: string;
  xAutoreply?: string;
  xAutoResponseSuppress?: string;
  ref?: string;
};
export type Inbound = {
  providerMessageId: string;
  providerThreadId: string | null;
  rfcMessageId: string | null;
  inReplyTo: string | null;
  references: string[];
  fromEmail: string;
  fromName: string;
  to: string[];
  subject: string;
  text: string;
  sentAt: Date;
  contentType: string;
  deliveryStatus?: string;
  headers: InboundHeaders;
  // Set by IMAP, which reads the inbox and the spam folder; the Google and Microsoft syncs read the inbox only.
  folder?: "inbox" | "spam";
};
export type SyncResult = { messages: Inbound[]; cursor: string };
export type SyncMailbox = { id: string; organization_id: string; created_at: string };
// Messages are safe to store and show in last_error: they never carry provider response bodies.
export class SyncError extends Error {}
export const MAX_BODY_BYTES = 100 * 1024;
export const MAX_DELIVERY_STATUS_BYTES = 16 * 1024;
export function truncate(text: string) {
  const buf = Buffer.from(text, "utf8");
  return buf.length <= MAX_BODY_BYTES ? text : buf.subarray(0, MAX_BODY_BYTES).toString("utf8");
}
export function stripHtml(html: string) {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}
export function splitReferences(value: string | undefined | null) {
  return (value ?? "").match(/<[^<>\s]+>/g) ?? [];
}

export function collectInboundHeaders(fields: { name: string; value: string }[] = []) {
  const headers = new Map<string, string>();
  for (const { name, value } of fields) {
    const key = name.toLowerCase();
    if (!headers.has(key)) headers.set(key, value);
    else if (key === "x-failed-recipients") headers.set(key, "");
  }
  return headers;
}

// Multi-recipient and oversized headers cannot safely supply a contact-specific diagnostic.
export function normalizeFailedRecipient(value: string | undefined): string | undefined {
  if (!value || value.length > 512) return undefined;
  const unfolded = value.replace(/\r?\n[ \t]+/g, " ").trim();
  const address = unfolded.startsWith("<") && unfolded.endsWith(">") ? unfolded.slice(1, -1) : unfolded;
  if (address.length > 320 || !/^[^\s\p{Cc}<>@,]+@[^\s\p{Cc}<>@,]+$/u.test(address)) return undefined;
  return address.toLowerCase();
}
