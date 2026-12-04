import "server-only";
import { Resend } from "resend";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { parseAddress } from "@/lib/mail/mime";
import { classify } from "./classify";
import { ingest } from "./ingest";
import { collectInboundHeaders, splitReferences, stripHtml, truncate, type Inbound } from "./types";

export const resendReceivingAddress = () => process.env.RESEND_INBOUND_ADDRESS?.trim().toLowerCase();
const addressOf = (value: string) => parseAddress(value).address.toLowerCase();

export async function receiveResendReply(admin: SupabaseClient<Database>, emailId: string, address: string) {
  const key = process.env.RESEND_INBOUND_API_KEY?.trim();
  if (!key) throw new Error("Resend inbound API key is missing");
  const { data: email, error } = await new Resend(key).emails.receiving.get(emailId);
  if (error || !email) throw new Error("Could not retrieve Resend inbound message");
  if (email.id !== emailId || !email.received_for?.some((recipient) => addressOf(recipient) === address)) return;

  const headers = collectInboundHeaders(Object.entries(email.headers ?? {}).map(([name, value]) => ({ name, value })));
  const [inReplyTo] = splitReferences(headers.get("in-reply-to"));
  if (!inReplyTo || inReplyTo.length > 998) return;

  const { data: senders, error: senderError } = await admin.from("mailboxes")
    .select("id, email, reply_to, organization_id").eq("provider", "smtp").eq("email", address).limit(101);
  if (senderError) throw new Error("Could not verify Resend sender");
  if (!senders.length || senders.length > 100) return;

  const { data: matches, error: matchError } = await admin.from("messages")
    .select("id, organization_id, mailbox_id, contact_id, campaign_id")
    .in("mailbox_id", senders.map((sender) => sender.id)).eq("status", "sent").eq("rfc_message_id", inReplyTo).limit(2);
  if (matchError) throw new Error("Could not match Resend reply");
  if (matches.length !== 1 || !matches[0].mailbox_id) return;
  const sent = matches[0];
  const mailbox = senders.find((sender) => sender.id === sent.mailbox_id && sender.organization_id === sent.organization_id);
  if (!mailbox || addressOf(mailbox.reply_to || mailbox.email) !== address) return;
  const { data: contact, error: contactError } = await admin.from("contacts")
    .select("email").eq("organization_id", sent.organization_id).eq("id", sent.contact_id).maybeSingle();
  if (contactError) throw new Error("Could not verify Resend reply addresses");
  if (!contact || addressOf(email.from) !== addressOf(contact.email)) return;

  const sentAt = new Date(email.created_at);
  if (!Number.isFinite(sentAt.getTime())) return;
  const message: Inbound = {
    providerMessageId: `resend:${emailId}`,
    providerThreadId: `resend:${sent.campaign_id}:${sent.contact_id}`,
    rfcMessageId: splitReferences(email.message_id)[0] ?? null,
    inReplyTo,
    references: [],
    fromEmail: addressOf(email.from),
    fromName: parseAddress(email.from).name.slice(0, 200),
    to: [address],
    subject: email.subject.slice(0, 500),
    text: email.text ? truncate(email.text) : truncate(stripHtml(truncate(email.html ?? ""))),
    sentAt,
    contentType: headers.get("content-type") ?? "",
    headers: {
      autoSubmitted: headers.get("auto-submitted"),
      precedence: headers.get("precedence"),
      xAutoreply: headers.get("x-autoreply"),
      xAutoResponseSuppress: headers.get("x-auto-response-suppress"),
    },
  };
  if (classify(message) !== "bounce") await ingest(admin, mailbox, message);
}
