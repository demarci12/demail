"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { blockAddresses } from "@/lib/suppress";
import { EMAIL_PATTERN, importEmail } from "@/lib/csv";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendManual } from "@/lib/mail/manual";
import { runSyncTick } from "@/lib/sync/run";
import { aiCall, aiErrorMessage } from "@/lib/ai/run";
import { replyDraftMessages } from "@/lib/ai/prompts";
import { cleanReplyDraft } from "@/lib/ai/shared";
const body = z.string().trim().min(1).max(20000);
const subject = z.string().trim().min(1).max(300);
const to = z.string().trim().toLowerCase().regex(EMAIL_PATTERN).max(320);
const fail = (path: string, message: string): never => redirect(`${path}?error=${encodeURIComponent(message)}`);
const SYNC_MIN_AGE_MS = 30_000;
export async function replyToThread(threadId: string, formData: FormData) {
  const path = `/app/unibox/${threadId}`;
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) return fail(path, "This action requires workspace write access.");
  const text = body.safeParse(formData.get("body"));
  if (!text.success) return fail(path, "Write a message of up to 20000 characters.");
  const { data: thread } = await supabase.from("threads").select("*").eq("id", threadId).eq("organization_id", org.id).maybeSingle();
  if (!thread) return fail("/app/unibox", "Thread not found.");
  const { data: mailbox } = await supabase.from("mailboxes").select("*").eq("id", thread.mailbox_id).eq("organization_id", org.id).maybeSingle();
  if (!mailbox) return fail(path, "The mailbox for this thread no longer exists.");
  // The provider must never receive a reply addressed from a truncated history.
  const { data: all, count, error: historyError } = await supabase.from("thread_messages")
    .select("id, sent_at, direction, kind, from_email, to_emails, rfc_message_id", { count: "exact" })
    .eq("thread_id", thread.id).eq("organization_id", org.id).order("sent_at").order("id");
  if (historyError || !all || count !== all.length) return fail(path, (await getT())("ub.incompleteReply"));
  const latest = all.at(-1);
  if (!latest || String(count) !== formData.get("message_count") || latest.id !== formData.get("latest_message_id") || latest.sent_at !== thread.last_message_at) {
    return fail(path, (await getT())("ub.changedReply"));
  }
  const lastIn = all.findLast((m) => m.direction === "in" && m.kind === "reply");
  const recipient = lastIn ? lastIn.from_email : all.find((m) => m.direction === "out")?.to_emails[0];
  if (!recipient) return fail(path, "There is no one to reply to in this thread.");
  const base = (thread.subject ?? "").replace(/^(re:\s*)+/i, "");
  const refs = all.map((m) => m.rfc_message_id).filter((v): v is string => !!v);
  const admin = createAdminClient();
  const outcome = await sendManual(admin, mailbox, {
    to: recipient,
    subject: `Re: ${base}`,
    text: text.data,
    thread: { providerThreadId: thread.provider_thread_id, inReplyToRfcId: lastIn?.rfc_message_id ?? refs[refs.length - 1] ?? null, references: refs },
  });
  if (!outcome.ok) return fail(path, outcome.message);
  const sentAt = new Date().toISOString();
  const { error: storeError } = await admin.from("thread_messages").insert({
    organization_id: org.id,
    thread_id: thread.id,
    direction: "out",
    kind: "sent",
    provider_message_id: outcome.id,
    rfc_message_id: outcome.rfcMessageId ?? null,
    from_email: mailbox.email,
    from_name: mailbox.from_name,
    to_emails: [recipient],
    subject: `Re: ${base}`,
    body_text: text.data,
    sent_at: sentAt,
  });
  if (storeError) return fail("/app/unibox", "The message was sent but could not be saved to the unibox.");
  // Only a viewed conversation clears unread. Do not overwrite a newer incoming preview.
  await admin.from("threads").update({ last_message_at: sentAt, snippet: text.data.replace(/\s+/g, " ").slice(0, 200) })
    .eq("id", thread.id).eq("organization_id", org.id).lt("last_message_at", sentAt);
  // The member's click on Send reply is the approval of the AI draft the textarea started from.
  const draftId = formData.get("draft_id");
  if (typeof draftId === "string" && z.string().uuid().safeParse(draftId).success) {
    await admin.from("ai_drafts").update({ status: "sent", approved_by: user.id, approved_at: sentAt }).eq("id", draftId).eq("organization_id", org.id).eq("thread_id", thread.id).eq("kind", "reply").eq("status", "draft");
  }
  revalidatePath("/app/unibox");
  redirect(path);
}
const instructionSchema = z.string().trim().max(1000).optional();
// Stores one open reply draft per thread for the member to edit; nothing is sent here.
export async function draftReplyWithAi(threadId: string, formData: FormData) {
  const path = `/app/unibox/${threadId}`;
  const { supabase, org, user, canWrite } = await getOrgContext();
  if (!canWrite) return fail(path, "This action requires workspace write access.");
  if (!z.string().uuid().safeParse(threadId).success) return fail("/app/unibox", "Thread not found.");
  const instruction = instructionSchema.safeParse(formData.get("instruction") ?? undefined);
  if (!instruction.success) return fail(path, "Keep the note to 1000 characters.");
  const { data: thread } = await supabase.from("threads").select("id, mailbox_id").eq("id", threadId).eq("organization_id", org.id).maybeSingle();
  if (!thread) return fail("/app/unibox", "Thread not found.");
  const [{ data: mailbox }, { data: msgs }] = await Promise.all([
    supabase.from("mailboxes").select("email").eq("id", thread.mailbox_id).eq("organization_id", org.id).maybeSingle(),
    supabase.from("thread_messages").select("direction, from_email, from_name, sent_at, body_text").eq("thread_id", thread.id).eq("organization_id", org.id).order("sent_at", { ascending: false }).order("id", { ascending: false }).limit(8),
  ]);
  if (!mailbox) return fail(path, "The mailbox for this thread no longer exists.");
  const messages = (msgs ?? []).reverse().map((m) => ({ fromName: m.from_name, fromEmail: m.from_email, direction: m.direction, sentAt: m.sent_at, body: m.body_text }));
  if (messages.length === 0) return fail(path, "There is nothing to reply to in this thread.");
  const note = instruction.data || null;
  const admin = createAdminClient();
  let text: string;
  try {
    text = await aiCall(admin, org.id, replyDraftMessages({ workspace: org.name, mailboxEmail: mailbox.email, messages, instruction: note }), { maxTokens: 600, temperature: 0.5 });
  } catch (e) {
    return fail(path, aiErrorMessage(e));
  }
  const draft = cleanReplyDraft(text);
  if (!draft) return fail(path, "The AI draft could not be read. Try again.");
  await admin.from("ai_drafts").update({ status: "discarded" }).eq("organization_id", org.id).eq("thread_id", thread.id).eq("kind", "reply").eq("status", "draft");
  const { error } = await admin.from("ai_drafts").insert({ organization_id: org.id, kind: "reply", thread_id: thread.id, brief: note, body: draft, created_by: user.id });
  if (error) return fail(path, "Could not save the AI draft.");
  revalidatePath(path);
  redirect(`${path}?drafted=1`);
}
export async function discardReplyDraft(threadId: string, draftId: string) {
  const path = `/app/unibox/${threadId}`;
  const { org, canWrite } = await getOrgContext();
  if (!canWrite) return fail(path, "This action requires workspace write access.");
  if (!z.string().uuid().safeParse(threadId).success) return fail("/app/unibox", "Thread not found.");
  if (!z.string().uuid().safeParse(draftId).success) return fail(path, "AI draft not found.");
  const { error } = await createAdminClient().from("ai_drafts").update({ status: "discarded" }).eq("id", draftId).eq("organization_id", org.id).eq("thread_id", threadId).eq("kind", "reply").eq("status", "draft");
  if (error) return fail(path, "Could not discard the AI draft.");
  revalidatePath(path);
  redirect(path);
}
export async function composeMessage(formData: FormData) {
  const path = "/app/unibox/compose";
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return fail(path, "This action requires workspace write access.");
  const parsed = z.object({ mailbox: z.string().uuid(), to, subject, body }).safeParse({
    mailbox: formData.get("mailbox"),
    to: formData.get("to"),
    subject: formData.get("subject"),
    body: formData.get("body"),
  });
  if (!parsed.success) return fail(path, "Check the mailbox, recipient, subject and message.");
  const { data: mailbox } = await supabase.from("mailboxes").select("*").eq("id", parsed.data.mailbox).eq("organization_id", org.id).maybeSingle();
  if (!mailbox || mailbox.status !== "active" || mailbox.provider === "resend") return fail(path, "Choose an active mailbox.");
  const admin = createAdminClient();
  const outcome = await sendManual(admin, mailbox, { to: parsed.data.to, subject: parsed.data.subject, text: parsed.data.body });
  if (!outcome.ok) return fail(path, outcome.message);
  const sentAt = new Date().toISOString();
  const { data: contact } = await admin.from("contacts").select("id").eq("organization_id", org.id).eq("email", parsed.data.to).maybeSingle();
  const { data: thread } = await admin
    .from("threads")
    .upsert(
      {
        organization_id: org.id,
        mailbox_id: mailbox.id,
        provider_thread_id: outcome.providerThreadId ?? outcome.id,
        subject: parsed.data.subject,
        contact_id: contact?.id ?? null,
        snippet: parsed.data.body.replace(/\s+/g, " ").slice(0, 200),
        last_message_at: sentAt,
        is_unread: false,
      },
      { onConflict: "mailbox_id,provider_thread_id" },
    )
    .select("id")
    .single();
  if (!thread) return fail("/app/unibox", "The message was sent but could not be saved to the unibox.");
  const { error: storeError } = await admin.from("thread_messages").insert({
    organization_id: org.id,
    thread_id: thread.id,
    direction: "out",
    kind: "sent",
    provider_message_id: outcome.id,
    rfc_message_id: outcome.rfcMessageId ?? null,
    from_email: mailbox.email,
    from_name: mailbox.from_name,
    to_emails: [parsed.data.to],
    subject: parsed.data.subject,
    body_text: parsed.data.body,
    sent_at: sentAt,
  });
  if (storeError) return fail("/app/unibox", "The message was sent but could not be saved to the unibox.");
  revalidatePath("/app/unibox");
  redirect(`/app/unibox/${thread.id}`);
}
// Blocks the person in a conversation: the address the campaign wrote to, and the one they answered from when it differs.
export async function blockPerson(threadId: string) {
  const path = `/app/unibox/${threadId}`;
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return fail(path, "This action requires workspace write access.");
  const { data: thread } = await supabase.from("threads").select("id, contact_id, intent").eq("id", threadId).eq("organization_id", org.id).maybeSingle();
  if (!thread) return fail("/app/unibox", "Thread not found.");
  const [{ data: contact }, { data: replies }, { data: boxes }] = await Promise.all([
    thread.contact_id ? supabase.from("contacts").select("email").eq("id", thread.contact_id).eq("organization_id", org.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("thread_messages").select("from_email").eq("thread_id", thread.id).eq("organization_id", org.id).eq("direction", "in").eq("kind", "reply").order("sent_at", { ascending: false }).limit(1),
    supabase.from("mailboxes").select("email").eq("organization_id", org.id),
  ]);
  const own = new Set((boxes ?? []).map((b) => b.email.toLowerCase()));
  const emails = [...new Set([contact?.email, replies?.[0]?.from_email].map((e) => importEmail(e ?? undefined)))].filter((e) => e && !own.has(e));
  if (!emails.length) return fail(path, "This conversation has no address to block.");
  const t = await getT();
  const asked = thread.intent === "unsubscribe";
  const { failed } = await blockAddresses(supabase, org.id, emails, { source: asked ? "unsubscribe" : "manual", reason: t(asked ? "ub.blockReasonAsked" : "ub.blockReason") });
  if (failed) return fail(path, "Could not block this person. Try again.");
  revalidatePath("/app/unibox");
  revalidatePath(path);
}
export async function setThreadStatus(threadId: string, status: "open" | "archived") {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return fail(`/app/unibox/${threadId}`, "This action requires workspace write access.");
  const { error } = await supabase.from("threads").update({ status }).eq("id", threadId).eq("organization_id", org.id);
  if (error) return fail(`/app/unibox/${threadId}`, "Could not change the conversation.");
  revalidatePath("/app/unibox");
  revalidatePath(`/app/unibox/${threadId}`);
}
export async function markThreadRead(threadId: string, lastMessageAt: string) {
  if (!z.uuid().safeParse(threadId).success || !z.iso.datetime({ offset: true }).safeParse(lastMessageAt).success) return;
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return;
  await supabase.from("threads").update({ is_unread: false }).eq("id", threadId).eq("organization_id", org.id)
    .eq("last_message_at", lastMessageAt).eq("is_unread", true);
}
// Syncs this workspace's mailboxes now, at most once every 30 seconds.
export async function syncNow() {
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) return fail("/app/unibox", "This action requires workspace write access.");
  const [{ data: boxes }, { data: servers }] = await Promise.all([
    supabase.from("mailboxes").select("id, provider, last_synced_at").eq("organization_id", org.id).eq("status", "active").in("provider", ["google", "microsoft", "smtp"]),
    supabase.from("mailbox_servers").select("mailbox_id").eq("organization_id", org.id).not("imap_host", "is", null),
  ]);
  const withInbox = new Set((servers ?? []).map((s) => s.mailbox_id));
  const list = (boxes ?? []).filter((b) => b.provider !== "smtp" || withInbox.has(b.id));
  if (list.length === 0) return fail("/app/unibox", "Connect a mailbox that can receive email first.");
  const oldest = Math.min(...list.map((b) => (b.last_synced_at ? new Date(b.last_synced_at).getTime() : 0)));
  if (Date.now() - oldest < SYNC_MIN_AGE_MS) return fail("/app/unibox", "Synced a moment ago. Try again in 30 seconds.");
  const admin = createAdminClient();
  await admin.from("mailbox_sync_state").update({ next_sync_at: new Date().toISOString() }).in("mailbox_id", list.map((b) => b.id)).eq("organization_id", org.id);
  await runSyncTick({ organizationId: org.id });
  revalidatePath("/app/unibox");
  redirect("/app/unibox");
}
