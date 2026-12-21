import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { confirmsDsnRecipient, dsnReason, isPermanentRecipientFailure, readRecipientDeliveryStatus } from "@/lib/deliverability/dsn-report";
import { classifyDsnCause } from "@/lib/deliverability/dsn";
import { bounceEventDetail, classify } from "./classify";
import { matchInbound } from "./match";
import { SyncError, type Inbound } from "./types";

type Admin = SupabaseClient<Database>;
type Mailbox = Database["public"]["Tables"]["mailboxes"]["Row"];

function snippetOf(text: string) {
  return text.replace(/\s+/g, " ").trim().slice(0, 200);
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// Warmup mail and answers to it belong to warmup alone: never to Unibox, reply handling, analytics or automations.
async function isWarmup(admin: Admin, org: string, m: Inbound) {
  const ids = [...new Set([m.rfcMessageId, m.inReplyTo, ...m.references].filter((id): id is string => !!id))].slice(0, 50);
  const lookups = [];
  if (ids.length > 0) lookups.push(admin.from("warmup_messages").select("id").eq("organization_id", org).in("rfc_message_id", ids).limit(1));
  if (m.headers.ref && UUID.test(m.headers.ref)) lookups.push(admin.from("warmup_messages").select("id").eq("organization_id", org).eq("id", m.headers.ref).limit(1));
  const found = await Promise.all(lookups);
  if (found.some((r) => r.error)) throw new SyncError("Could not check for warmup mail");
  return found.some((r) => (r.data ?? []).length > 0);
}

// Stores one matched inbound message and applies its effect; returns the kind stored or null when ignored.
export async function ingest(admin: Admin, mailbox: Pick<Mailbox, "id" | "email" | "organization_id">, m: Inbound) {
  if (m.fromEmail === mailbox.email.toLowerCase()) return null;
  const match = await matchInbound(admin, mailbox, m);
  if (!match) return null;
  const org = mailbox.organization_id;
  if (await isWarmup(admin, org, m)) return null;
  if (match.thread) {
    const { data: dupe, error } = await admin.from("thread_messages").select("id")
      .eq("organization_id", org).eq("thread_id", match.thread.id).eq("provider_message_id", m.providerMessageId).maybeSingle();
    if (error) throw new SyncError("Could not check for a duplicate message");
    if (dupe) return null;
  }
  const providerThreadId = match.providerThreadId ?? m.providerThreadId ?? m.providerMessageId;
  const sentAt = m.sentAt.toISOString();
  const lastAt = match.thread && match.thread.last_message_at > sentAt ? match.thread.last_message_at : sentAt;
  const { data: thread, error: threadError } = await admin
    .from("threads")
    .upsert(
      {
        organization_id: org,
        mailbox_id: mailbox.id,
        provider_thread_id: providerThreadId,
        subject: match.thread?.subject ?? m.subject,
        contact_id: match.contactId,
        campaign_id: match.campaignId,
        snippet: snippetOf(m.text),
        last_message_at: lastAt,
        is_unread: true,
        status: "open",
      },
      { onConflict: "mailbox_id,provider_thread_id" },
    )
    .select("id")
    .single();
  if (threadError || !thread) throw new SyncError("Could not store thread");
  const kind = classify(m);
  const message = {
    provider_message_id: m.providerMessageId,
    rfc_message_id: m.rfcMessageId,
    in_reply_to: m.inReplyTo,
    from_email: m.fromEmail,
    from_name: m.fromName,
    to_emails: m.to,
    subject: m.subject,
    body_text: m.text,
    sent_at: sentAt,
  };
  if (kind === "bounce") {
    const { data: contact, error: contactError } = match.contactId
      ? await admin.from("contacts").select("email").eq("id", match.contactId).eq("organization_id", org).maybeSingle()
      : { data: null, error: null };
    if (contactError) throw new SyncError("Could not check the bounced address");
    const report = contact && m.deliveryStatus ? readRecipientDeliveryStatus(m.deliveryStatus, contact.email) : undefined;
    const detail = m.deliveryStatus
      ? (report && classifyDsnCause(dsnReason(report))) || "Delivery failure"
      : bounceEventDetail(m.text, { subject: m.subject, failedRecipient: m.headers.failedRecipient, contactEmail: contact?.email });
    const confirmed = m.deliveryStatus
      ? report && isPermanentRecipientFailure(report) && (!m.headers.failedRecipient || m.headers.failedRecipient === contact?.email.toLowerCase())
      : contact && confirmsDsnRecipient(m.text, m.subject, m.headers.failedRecipient, contact.email);
    const { data: stored, error } = await admin.rpc("commit_inbound_bounce", {
      p_org: org, p_thread: thread.id, p_message: message, p_detail: detail,
      p_confirmed_email: contact && confirmed ? contact.email : null,
    });
    if (error) throw new SyncError("Could not commit the bounce");
    return stored ? kind : null;
  }

  const { error: insertError } = await admin.from("thread_messages").insert({
    ...message,
    organization_id: org,
    thread_id: thread.id,
    direction: "in",
    kind,
  });
  if (insertError?.code === "23505") return null;
  if (insertError) throw new SyncError("Could not store message");
  return kind;
}
