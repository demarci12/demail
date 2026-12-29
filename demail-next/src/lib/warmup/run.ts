import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mailEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/database.types";
import { MailAuthError } from "@/lib/mail/credentials";
import { sendThrough } from "@/lib/mail/send";
import type { MailThread, OutgoingMail } from "@/lib/mail/types";
import { localDayStart } from "@/lib/send/schedule";
import { findThread, libraryFor, pickThread, render, type LibraryThread } from "./library";
import { findGeneratedThread, readContentBank } from "./content-bank";
import { findByRef, findInRecipient, rescueFromSpam } from "./placement";
import { hungarianGivenName } from "./names";
import { readPlacementSignals } from "./placement-signals";
import { readActiveCampaignMailboxes } from "./campaign-mailboxes";
import { MIN_GAP_MS, WARMUP_START_SHARE, dailyTarget, inWorkday, intoWorkday, type Band } from "./plan";
import type { Language } from "./types";
import { validateWarmupWording } from "./wording";
type Admin = SupabaseClient<Database>;
type Row<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];
type Mailbox = Row<"mailboxes">;
type Job = Row<"warmup_jobs">;
type Thread = Row<"warmup_threads">;
export type WarmupTickResult = { claimed: number; started: number; replied: number; checked: number; skipped: number; failed: number };
type Result =
  | { kind: "done"; did?: "start" | "reply" | "check" }
  | { kind: "defer"; at: Date }
  | { kind: "skip"; reason: string }
  | { kind: "retry"; message: string; retryAfterMs?: number }
  | { kind: "fail"; message: string };
type Ctx = { dispatching: boolean; admin: Admin; mailboxes: Map<string, Mailbox | null>; bands: Map<string, { band: Band; changedAt: string | null }>; bank: Map<string, LibraryThread[]>; imapBoxes: Map<string, Set<string>>; imap: { spentMs: number; failed: Set<string> }; elapsed: () => number };
const BUDGET_MS = 45_000;
const MAX_ATTEMPTS = 3;
const BACKOFF_MS = 10 * 60_000;
const CHECK_RETRY_MS = 5 * 60_000;
const MAX_CHECKS = 5;
const RECENT_PARTNERS = 5;
const SEEN_WINDOW_MS = 60 * 86_400_000;
const PROVIDERS = ["google", "microsoft", "smtp"];
// SMTP and IMAP servers can be slow, so their jobs start early enough in a tick to end inside the route's 60 seconds.
const SLOW_START_MS = 20_000;
const IMAP_BUDGET_MS = 20_000;
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const after = (from: Date, ms: number) => new Date(from.getTime() + ms);
const skip = (reason: string): Result => ({ kind: "skip", reason });
export function senderAddress(m: Mailbox) {
  const name = m.from_name.replace(/["<>\r\n]/g, "").trim();
  return name ? `${name} <${m.email}>` : m.email;
}
export function firstName(m: Mailbox) {
  const keep = (s: string) => s.replace(/[^\p{L}'-]/gu, "");
  const named = keep(m.from_name.trim().split(/\s+/)[0] ?? "");
  const word = named || keep((m.email.split("@")[0] ?? "").split(/[._+-]/)[0] ?? "");
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "there";
}
// A Hungarian mailbox is greeted by its given name whichever way round the name is written.
function greetingNames(from: Mailbox, to: Mailbox, language: Language) {
  const name = (m: Mailbox) => (language === "hu" ? hungarianGivenName(m) : m.warmup_language === "hu" ? hungarianGivenName(m) || firstName(m) : firstName(m));
  return { to_first: name(to), from_first: name(from) };
}
// The recipient's own filter tag goes on the last line, only when they turned it on.
function withTag(text: string, recipient: Mailbox) {
  return recipient.warmup_filter_tag_enabled && recipient.warmup_filter_tag ? `${text}\n\n${recipient.warmup_filter_tag}` : text;
}
async function mailboxOf(ctx: Ctx, id: string, orgId: string): Promise<Mailbox | null> {
  const key = orgId + ":" + id;
  if (ctx.mailboxes.has(key)) return ctx.mailboxes.get(key) ?? null;
  const { data, error } = await ctx.admin.from("mailboxes").select("*").eq("id", id).eq("organization_id", orgId).maybeSingle();
  if (error) throw new Error("Could not read warmup mailbox");
  ctx.mailboxes.set(key, data);
  return data;
}
async function bandOf(ctx: Ctx, id: string, orgId: string) {
  const key = orgId + ":" + id;
  const known = ctx.bands.get(key);
  if (known) return known;
  const { data, error } = await ctx.admin.from("mailbox_health").select("band, band_changed_at").eq("mailbox_id", id).eq("organization_id", orgId).maybeSingle();
  if (error) throw new Error("Could not read mailbox health");
  const value = { band: (data?.band ?? "healthy") as Band, changedAt: data?.band_changed_at ?? null };
  ctx.bands.set(key, value);
  return value;
}
// SMTP mailboxes of the workspace that have an IMAP server, without which arrivals cannot be checked.
async function imapBoxes(ctx: Ctx, orgId: string) {
  const known = ctx.imapBoxes.get(orgId);
  if (known) return known;
  const { data, error } = await ctx.admin.from("mailbox_servers").select("mailbox_id").eq("organization_id", orgId).not("imap_host", "is", null);
  if (error) throw new Error("Could not read mailbox servers");
  const value = new Set((data ?? []).map((s) => s.mailbox_id));
  ctx.imapBoxes.set(orgId, value);
  return value;
}
async function eligible(ctx: Ctx, m: Mailbox) {
  if (m.status !== "active" || !m.warmup_enabled || !PROVIDERS.includes(m.provider)) return false;
  return m.provider !== "smtp" || (await imapBoxes(ctx, m.organization_id)).has(m.id);
}
const soon = (now: Date): Result => ({ kind: "defer", at: after(now, rand(60_000, 120_000)) });
// Shared guards for 'start' and 'reply': enabled, band, workday, daily target and minimum gap. Null means go ahead.
async function guard(ctx: Ctx, m: Mailbox, now: Date, kind: "start" | "reply", startSlot?: number | null): Promise<Result | null> {
  if (!(await eligible(ctx, m))) return skip("Warmup is off for this mailbox");
  if (m.provider === "smtp" && ctx.elapsed() > SLOW_START_MS) return soon(now);
  const { band, changedAt } = await bandOf(ctx, m.id, m.organization_id);
  if (band === "paused") return skip("Mailbox is paused by its health band");
  if (!inWorkday(now, m)) {
    const next = intoWorkday(now, m);
    return next ? { kind: "defer", at: after(next, rand(0, 10 * 60_000)) } : skip("No workday configured");
  }
  const [{ count, error: countError }, signals, campaignMailboxes] = await Promise.all([
    ctx.admin
      .from("warmup_messages")
      .select("id", { count: "exact", head: true })
      .eq("sender_mailbox_id", m.id)
      .eq("organization_id", m.organization_id)
      .gte("sent_at", localDayStart(now, m.timezone).toISOString()),
    readPlacementSignals(ctx.admin, m.organization_id, [m.id], now),
    readActiveCampaignMailboxes(ctx.admin, m.organization_id, [m.id]),
  ]);
  if (countError || count === null) throw new Error("Could not read warmup send count");
  const placement = signals.get(m.id);
  const inCampaign = campaignMailboxes.has(m.id);
  const target = dailyTarget(m.warmup_started_at, now, m.timezone, band, changedAt, placement, inCampaign);
  if ((inCampaign || placement?.latest_at) && startSlot != null && startSlot > Math.round(target * WARMUP_START_SHARE)) {
    return skip("Daily warmup start share reached");
  }
  if (count >= target) {
    if (kind === "start") return skip("Daily warmup target reached");
    const next = intoWorkday(after(localDayStart(now, m.timezone), 25 * 3_600_000), m);
    return next ? { kind: "defer", at: after(next, rand(0, 10 * 60_000)) } : skip("No workday configured");
  }
  const { data: last, error: lastError } = await ctx.admin
    .from("warmup_messages")
    .select("sent_at")
    .eq("sender_mailbox_id", m.id)
    .eq("organization_id", m.organization_id)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastError) throw new Error("Could not read warmup state");
  if (last && now.getTime() - new Date(last.sent_at).getTime() < MIN_GAP_MS) {
    return { kind: "defer", at: after(new Date(last.sent_at), MIN_GAP_MS + rand(0, 60_000)) };
  }
  return null;
}
// Only pending jobs can be reclaimed. Hold the exact lease before contacting a
// provider so a crash or an unconfirmed final write cannot replay a send.
const UNCERTAIN = "Warmup delivery unconfirmed. Check the sending mailbox before retrying.";
async function holdDelivery(ctx: Ctx, job: Job) {
  const { data, error } = await ctx.admin.from("warmup_jobs")
    .update({ status: "failed", error: UNCERTAIN })
    .eq("organization_id", job.organization_id).eq("id", job.id)
    .eq("run_at", job.run_at).eq("status", "pending").select("id").maybeSingle();
  if (error || !data) throw new Error("Warmup lease unavailable");
  ctx.dispatching = true;
}

function outcomeToResult(outcome: Extract<Awaited<ReturnType<typeof sendThrough>>, { ok: false }>): Result {
  if (outcome.retryable && !outcome.rejected) return { kind: "fail", message: UNCERTAIN };
  return outcome.retryable ? { kind: "retry", message: outcome.message, retryAfterMs: outcome.retryAfterMs } : { kind: "fail", message: outcome.message };
}
// The message's own id travels as X-Demail-Ref when an SMTP server is involved, since such a server may rewrite the Message-ID.
const refFor = (from: Mailbox, to: Mailbox, messageId: string) => (from.provider === "smtp" || to.provider === "smtp" ? { ref: messageId } : {});
// Finds a sent message at its recipient; a slow or failing IMAP server is asked once per tick and within the shared budget.
async function findSent(ctx: Ctx, recipient: Mailbox, msg: Row<"warmup_messages">, rfcMessageId: string) {
  const sender = await mailboxOf(ctx, msg.sender_mailbox_id, msg.organization_id);
  const since = after(new Date(msg.sent_at), -86_400_000);
  if (recipient.provider !== "smtp") {
    const found = await findInRecipient(ctx.admin, recipient, rfcMessageId);
    return found || sender?.provider !== "smtp" ? found : findByRef(ctx.admin, recipient, sender.email, msg.id, since);
  }
  const began = Date.now();
  try {
    return await findInRecipient(ctx.admin, recipient, rfcMessageId, { ref: msg.id, sender: sender?.email ?? "", since });
  } catch (e) {
    ctx.imap.failed.add(recipient.id);
    throw e;
  } finally {
    ctx.imap.spentMs += Date.now() - began;
  }
}
async function scheduleCheck(ctx: Ctx, org: string, recipientId: string, messageId: string, threadId: string, now: Date) {
  const { error } = await ctx.admin.from("warmup_jobs").insert({
    organization_id: org,
    mailbox_id: recipientId,
    kind: "check",
    thread_id: threadId,
    message_id: messageId,
    run_at: after(now, rand(3 * 60_000, 6 * 60_000)).toISOString(),
  });
  return !error;
}
async function doStart(ctx: Ctx, job: Job, now: Date): Promise<Result> {
  const { admin } = ctx;
  const mb = await mailboxOf(ctx, job.mailbox_id, job.organization_id);
  if (!mb) return skip("Mailbox no longer exists");
  const blocked = await guard(ctx, mb, now, "start", job.slot);
  if (blocked) return blocked;
  const { data: others, error: othersError } = await admin
    .from("mailboxes")
    .select("*")
    .eq("organization_id", mb.organization_id)
    .eq("warmup_enabled", true)
    .eq("status", "active")
    .in("provider", PROVIDERS as Mailbox["provider"][])
    .neq("id", mb.id);
  if (othersError) throw new Error("Could not read warmup state");
  const candidates: Mailbox[] = [];
  for (const o of others ?? []) {
    ctx.mailboxes.set(o.organization_id + ":" + o.id, o);
    if ((await eligible(ctx, o)) && (await bandOf(ctx, o.id, o.organization_id)).band !== "paused") candidates.push(o);
  }
  if (candidates.length === 0) return skip("No partner mailbox available");
  const { data: recent, error: recentError } = await admin
    .from("warmup_messages")
    .select("recipient_mailbox_id")
    .eq("sender_mailbox_id", mb.id)
    .eq("organization_id", mb.organization_id)
    .order("sent_at", { ascending: false })
    .limit(RECENT_PARTNERS);
  if (recentError) throw new Error("Could not read warmup state");
  const avoid = new Set((recent ?? []).map((r) => r.recipient_mailbox_id));
  const fresh = candidates.filter((c) => !avoid.has(c.id));
  const pool = fresh.length > 0 ? fresh : candidates;
  const partner = pool[Math.floor(Math.random() * pool.length)];
  const orgId = mb.organization_id;
  const language: Language = mb.warmup_language === "hu" && partner.warmup_language === "hu" ? "hu" : "en";
  if (language === "en" && process.env.WARMUP_GENERATED_CONTENT === "true" && !ctx.bank.has(orgId)) {
    ctx.bank.set(orgId, await readContentBank(admin, orgId).catch(() => []));
  }
  const generated = language === "en" ? (ctx.bank.get(orgId) ?? []) : [];
  const mailboxIds = [mb.id, partner.id];
  const keys = [...libraryFor(language), ...generated].flatMap((thread) => [thread.key, ...(thread.previousKeys ?? [])]);
  let { data: seen, error: historyError } = await admin.rpc("warmup_content_recency", {
    p_org: orgId, p_mailbox_ids: mailboxIds, p_keys: keys,
  });
  if (historyError?.code === "PGRST202") {
    const pair = mailboxIds.join(",");
    ({ data: seen, error: historyError } = await admin.from("warmup_threads").select("library_key, created_at")
      .eq("organization_id", orgId).or(`initiator_mailbox_id.in.(${pair}),partner_mailbox_id.in.(${pair})`)
      .order("created_at", { ascending: false }).limit(500));
  }
  if (historyError) throw new Error("Could not read warmup content history");
  const seenRecently = new Set<string>();
  const seenEver = new Map<string, number>();
  for (const t of seen ?? []) {
    const at = new Date(t.created_at).getTime();
    if (at > (seenEver.get(t.library_key) ?? 0)) seenEver.set(t.library_key, at);
    if (now.getTime() - at < SEEN_WINDOW_MS) seenRecently.add(t.library_key);
  }
  const picked = pickThread({ seenRecently, seenEver, generated, language });
  if (!picked) return { kind: "fail", message: "The warmup library is empty" };
  const vars = greetingNames(mb, partner, language);
  const subject = render(picked.subject, vars);
  const body = render(picked.turns[0], vars);
  if (!validateWarmupWording(subject).ok || !validateWarmupWording(body).ok) return { kind: "fail", message: "Content refused by the wording check" };
  const text = withTag(body, partner);
  const messageId = randomUUID();
  const mail: OutgoingMail = { from: senderAddress(mb), to: partner.email, subject, text, unsubscribeUrl: "", oneClickUrl: "", idempotencyKey: job.id, plain: true, ...refFor(mb, partner, messageId) };
  await holdDelivery(ctx, job);
  const outcome = await sendThrough(admin, mb, mail);
  if (!outcome.ok) return outcomeToResult(outcome);
  const threadId = randomUUID();
  const { error: tErr } = await admin.from("warmup_threads").insert({
    id: threadId,
    organization_id: mb.organization_id,
    library_key: picked.key,
    initiator_mailbox_id: mb.id,
    partner_mailbox_id: partner.id,
    turns_total: picked.turns.length,
    turns_sent: 1,
    last_turn_at: now.toISOString(),
  });
  const { error: mErr } = tErr
    ? { error: tErr }
    : await admin.from("warmup_messages").insert({
        id: messageId,
        organization_id: mb.organization_id,
        thread_id: threadId,
        turn: 1,
        sender_mailbox_id: mb.id,
        recipient_mailbox_id: partner.id,
        rfc_message_id: outcome.rfcMessageId ?? null,
        provider_message_id: outcome.id,
        provider_thread_id: outcome.providerThreadId ?? null,
        subject,
        sent_at: now.toISOString(),
      });
  if (mErr || !(await scheduleCheck(ctx, mb.organization_id, partner.id, messageId, threadId, now))) {
    return { kind: "fail", message: "Sent, but the result could not be recorded" };
  }
  return { kind: "done", did: "start" };
}
async function closeThread(ctx: Ctx, thread: Thread) {
  await ctx.admin.from("warmup_threads").update({ status: "closed" }).eq("id", thread.id).eq("organization_id", thread.organization_id);
}
async function doReply(ctx: Ctx, job: Job, now: Date): Promise<Result> {
  const { admin } = ctx;
  if (!job.message_id) return skip("Reply job has no message");
  const mb = await mailboxOf(ctx, job.mailbox_id, job.organization_id);
  if (!mb) return skip("Mailbox no longer exists");
  const { data: prev, error: prevError } = await admin.from("warmup_messages").select("*").eq("id", job.message_id).eq("organization_id", job.organization_id).maybeSingle();
  if (prevError) throw new Error("Could not read warmup state");
  if (!prev || prev.recipient_mailbox_id !== mb.id) return skip("Message to reply to is gone");
  const { data: thread, error: threadError } = await admin.from("warmup_threads").select("*").eq("id", prev.thread_id).eq("organization_id", job.organization_id).maybeSingle();
  if (threadError) throw new Error("Could not read warmup state");
  if (!thread || thread.status !== "open") return skip("Thread is closed");
  if (thread.turns_sent !== prev.turn || prev.turn >= thread.turns_total) return skip("Reply turn is stale");
  const blocked = await guard(ctx, mb, now, "reply");
  if (blocked) return blocked;
  const partner = await mailboxOf(ctx, prev.sender_mailbox_id, job.organization_id);
  const entry = findThread(thread.library_key) ?? await findGeneratedThread(admin, job.organization_id, thread.library_key);
  if (!partner || !(await eligible(ctx, partner)) || !entry || prev.turn >= entry.turns.length || !prev.rfc_message_id) {
    await closeThread(ctx, thread);
    return skip("Thread cannot continue");
  }
  if (mb.provider === "google" && !prev.recipient_provider_thread_id) return skip("Thread not located in the mailbox");
  const { data: earlier, error: earlierError } = await admin.from("warmup_messages").select("rfc_message_id").eq("thread_id", thread.id).eq("organization_id", job.organization_id).order("turn");
  if (earlierError) throw new Error("Could not read warmup state");
  const references = (earlier ?? []).map((m) => m.rfc_message_id).filter((v): v is string => !!v);
  const vars = greetingNames(mb, partner, entry.language ?? "en");
  const subject = `Re: ${prev.subject.replace(/^(re:\s*)+/i, "")}`;
  const body = render(entry.turns[prev.turn], vars);
  if (!validateWarmupWording(subject).ok || !validateWarmupWording(body).ok) return { kind: "fail", message: "Content refused by the wording check" };
  const text = withTag(body, partner);
  const threadRef: MailThread = { providerThreadId: prev.recipient_provider_thread_id ?? "", inReplyToRfcId: prev.rfc_message_id, references };
  const messageId = randomUUID();
  await holdDelivery(ctx, job);
  const outcome = await sendThrough(admin, mb, {
    from: senderAddress(mb),
    to: partner.email,
    subject,
    text,
    unsubscribeUrl: "",
    oneClickUrl: "",
    idempotencyKey: job.id,
    thread: threadRef,
    plain: true,
    ...refFor(mb, partner, messageId),
  });
  if (!outcome.ok) return outcomeToResult(outcome);
  const turn = prev.turn + 1;
  const { error: mErr } = await admin.from("warmup_messages").insert({
    id: messageId,
    organization_id: job.organization_id,
    thread_id: thread.id,
    turn,
    sender_mailbox_id: mb.id,
    recipient_mailbox_id: partner.id,
    rfc_message_id: outcome.rfcMessageId ?? null,
    provider_message_id: outcome.id,
    provider_thread_id: outcome.providerThreadId ?? null,
    subject,
    sent_at: now.toISOString(),
  });
  const { error: turnError } = await admin
    .from("warmup_threads")
    .update({ turns_sent: turn, last_turn_at: now.toISOString(), status: turn >= thread.turns_total ? "closed" : "open" })
    .eq("id", thread.id)
    .eq("organization_id", job.organization_id);
  if (mErr || turnError || !(await scheduleCheck(ctx, job.organization_id, partner.id, messageId, thread.id, now))) {
    return { kind: "fail", message: "Sent, but the result could not be recorded" };
  }
  return { kind: "done", did: "reply" };
}
async function doCheck(ctx: Ctx, job: Job, now: Date): Promise<Result> {
  const { admin } = ctx;
  if (!job.message_id) return skip("Check job has no message");
  const recipient = await mailboxOf(ctx, job.mailbox_id, job.organization_id);
  const { data: msg, error: msgError } = await admin.from("warmup_messages").select("*").eq("id", job.message_id).eq("organization_id", job.organization_id).maybeSingle();
  if (msgError) throw new Error("Could not read warmup state");
  if (!recipient || !msg || msg.recipient_mailbox_id !== recipient.id) return skip("Message or mailbox is gone");
  if (recipient.status === "disconnected") return skip("Mailbox needs reconnecting");
  if (recipient.provider === "smtp") {
    if (!(await imapBoxes(ctx, recipient.organization_id)).has(recipient.id)) return skip("Mailbox has no IMAP server");
    if (ctx.imap.failed.has(recipient.id) || ctx.imap.spentMs > IMAP_BUDGET_MS || ctx.elapsed() > SLOW_START_MS) return soon(now);
  }
  const patch = async (values: Database["public"]["Tables"]["warmup_messages"]["Update"]) => {
    const { error } = await admin.from("warmup_messages").update(values).eq("id", msg.id).eq("organization_id", msg.organization_id);
    if (error) throw new Error("Could not save warmup placement");
  };
  const { data: thread, error: threadError } = await admin.from("warmup_threads").select("*").eq("id", msg.thread_id).eq("organization_id", msg.organization_id).maybeSingle();
  if (threadError) throw new Error("Could not read warmup state");
  const { count, error: replyError } = thread?.status === "open" ? await admin.from("warmup_jobs").select("id", { count: "exact", head: true }).eq("organization_id", msg.organization_id).eq("kind", "reply").eq("message_id", msg.id) : { count: 0, error: null };
  if (replyError || count === null) throw new Error("Could not read warmup replies");
  // A retry after moving spam must retain the original placement.
  let placement = msg.placement;
  if (!placement) {
    const found = msg.rfc_message_id ? await findSent(ctx, recipient, msg, msg.rfc_message_id) : null;
    if (!found) {
      const attempts = msg.check_attempts + 1;
      if (msg.rfc_message_id && attempts < MAX_CHECKS) {
        await patch({ check_attempts: attempts });
        return { kind: "defer", at: after(now, CHECK_RETRY_MS) };
      }
      await patch({ check_attempts: attempts, placement: "missing", placement_checked_at: now.toISOString() });
      if (thread) await closeThread(ctx, thread);
      return { kind: "done", did: "check" };
    }
    placement = found.placement;
    await patch({
      placement,
      placement_checked_at: now.toISOString(),
      check_attempts: msg.check_attempts + 1,
      recipient_provider_message_id: found.providerMessageId,
      recipient_provider_thread_id: found.providerThreadId,
      // A reply answers the id the recipient really holds.
      ...(found.rfcMessageId ? { rfc_message_id: found.rfcMessageId } : {}),
    });
    if (found.placement === "spam" && recipient.provider !== "google") {
      const began = Date.now();
      try {
        const moved = await rescueFromSpam(admin, recipient, found.providerMessageId);
        if (moved) await patch({ rescued: true, recipient_provider_message_id: moved });
      } catch (e) {
        if (e instanceof MailAuthError) throw e;
      }
      if (recipient.provider === "smtp") ctx.imap.spentMs += Date.now() - began;
    }
  }
  if (placement === "missing") {
    if (thread) await closeThread(ctx, thread);
    return { kind: "done", did: "check" };
  }
  if (!thread || thread.status !== "open") return { kind: "done", did: "check" };
  const turnsLeft = thread.turns_sent < thread.turns_total;
  const chance = msg.turn === 1 ? 0.7 : 0.5;
  if (count === 0 && turnsLeft && placement !== "other" && Math.random() < chance) {
    const at = after(now, rand(45 * 60_000, 5 * 3_600_000));
    const { error } = await admin.from("warmup_jobs").insert({
      organization_id: msg.organization_id,
      mailbox_id: recipient.id,
      kind: "reply",
      thread_id: thread.id,
      message_id: msg.id,
      run_at: (intoWorkday(at, recipient) ?? at).toISOString(),
    });
    if (error) throw new Error("Could not schedule warmup reply");
  } else if (count === 0) {
    await closeThread(ctx, thread);
  }
  return { kind: "done", did: "check" };
}
async function finish(ctx: Ctx, job: Job, r: Result, now: Date) {
  const where = (values: Database["public"]["Tables"]["warmup_jobs"]["Update"]) =>
    ctx.admin.from("warmup_jobs").update(values).eq("id", job.id).eq("organization_id", job.organization_id)
      .eq("run_at", job.run_at).eq("status", ctx.dispatching ? "failed" : "pending").select("id").single();
  if (r.kind === "done") return where({ status: "done", error: null });
  if (r.kind === "defer") return where({ status: "pending", run_at: r.at.toISOString() });
  if (r.kind === "skip") return where({ status: "skipped", error: r.reason });
  if (r.kind === "fail") return where({ status: "failed", error: r.message.slice(0, 300) });
  const attempts = job.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) return where({ status: "failed", attempts, error: r.message.slice(0, 300) });
  return where({ status: "pending", attempts, run_at: after(now, Math.max(BACKOFF_MS, r.retryAfterMs ?? 0)).toISOString(), error: r.message.slice(0, 300) });
}
// Claims due jobs and runs them one by one; the unfinished rest is released when the time budget ends.
export async function runWarmupTick(now = new Date()): Promise<WarmupTickResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_due_warmup_jobs", { batch: mailEnv().WARMUP_BATCH_SIZE });
  if (error) throw new Error("Could not claim warmup jobs");
  const jobs = data ?? [];
  const began = Date.now();
  const ctx: Ctx = { dispatching: false, admin, mailboxes: new Map(), bands: new Map(), bank: new Map(), imapBoxes: new Map(), imap: { spentMs: 0, failed: new Set() }, elapsed: () => Date.now() - began };
  const out: WarmupTickResult = { claimed: jobs.length, started: 0, replied: 0, checked: 0, skipped: 0, failed: 0 };
  for (let i = 0; i < jobs.length; i++) {
    if (Date.now() - began > BUDGET_MS) {
      const rest = jobs.slice(i).map((j) => j.id);
      // claim_due_warmup_jobs gives every row in the batch the same lease.
      const { error } = await admin.from("warmup_jobs").update({ run_at: new Date().toISOString() })
        .in("id", rest).eq("status", "pending").eq("run_at", jobs[i].run_at);
      if (error) throw new Error("Could not release warmup jobs");
      break;
    }
    const job = jobs[i];
    const at = after(now, Date.now() - began);
    ctx.dispatching = false;
    let result: Result;
    try {
      result = job.kind === "start" ? await doStart(ctx, job, at) : job.kind === "reply" ? await doReply(ctx, job, at) : await doCheck(ctx, job, at);
    } catch (e) {
      if (e instanceof MailAuthError) {
        await admin.from("mailboxes").update({ status: "disconnected", last_error: "Reconnect this mailbox" }).eq("id", job.mailbox_id).eq("organization_id", job.organization_id);
        ctx.mailboxes.delete(job.organization_id + ":" + job.mailbox_id);
        result = skip("Mailbox needs reconnecting");
      } else {
        result = ctx.dispatching ? { kind: "fail", message: UNCERTAIN } : { kind: "retry", message: e instanceof Error ? e.name : "Unexpected error" };
      }
    }
    const settled = await finish(ctx, job, result, at);
    if (settled.error) throw new Error("Could not settle warmup job");
    if (result.kind === "done") {
      if (result.did === "start") out.started++;
      else if (result.did === "reply") out.replied++;
      else out.checked++;
    } else if (result.kind === "skip") out.skipped++;
    else if (result.kind === "fail" || (result.kind === "retry" && job.attempts + 1 >= MAX_ATTEMPTS)) out.failed++;
  }
  return out;
}
