import { parseAddress } from "@/lib/mail/mime";
import { normalizeFailedRecipient, splitReferences, stripHtml, truncate, type Inbound } from "@/lib/sync/types";
import type { Fetched } from "./parse";
import { decodeWords, parseMessage } from "./message";

// IMAP has no thread ids, so the first Message-ID of the conversation stands in. It equals the id our own
// SMTP send stored as provider_thread_id, which is how a reply finds its thread.
export function toInbound(folder: string, uidValidity: number, f: Fetched): Inbound | null {
  if (!f.body || f.uid === null) return null;
  const { headers: h, text, html, deliveryStatus } = parseMessage(f.body);
  const from = parseAddress(decodeWords(h.get("from") ?? ""));
  const rfc = splitReferences(h.get("message-id"))[0] ?? null;
  const inReplyTo = splitReferences(h.get("in-reply-to"))[0] ?? null;
  const references = splitReferences(h.get("references"));
  const providerMessageId = `${folder}:${uidValidity}:${f.uid}`;
  const dated = new Date(h.get("date") ?? "");
  const internal = new Date(f.internalDate ?? "");
  const sentAt = !Number.isNaN(dated.getTime()) ? dated : !Number.isNaN(internal.getTime()) ? internal : new Date();
  return {
    providerMessageId,
    providerThreadId: references[0] ?? inReplyTo ?? rfc ?? providerMessageId,
    rfcMessageId: rfc,
    inReplyTo,
    references,
    fromEmail: from.address.toLowerCase(),
    fromName: from.name,
    to: (h.get("to") ?? "").split(",").map((v) => parseAddress(v.trim()).address.toLowerCase()).filter(Boolean),
    subject: decodeWords(h.get("subject") ?? ""),
    text: truncate(text ?? (html ? stripHtml(html) : "")),
    sentAt,
    contentType: h.get("content-type") ?? "",
    deliveryStatus,
    headers: {
      autoSubmitted: h.get("auto-submitted"),
      precedence: h.get("precedence"),
      failedRecipient: normalizeFailedRecipient(h.get("x-failed-recipients")),
      xAutoreply: h.get("x-autoreply"),
      xAutoResponseSuppress: h.get("x-auto-response-suppress"),
      ref: h.get("x-demail-ref"),
    },
    folder: folder === "INBOX" ? "inbox" : "spam",
  };
}
