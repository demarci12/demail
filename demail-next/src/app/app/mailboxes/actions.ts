"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { publicEnv } from "@/lib/env";
import { hasSafeNameContent, validateDisplayName } from "@/lib/input";
import { EMAIL_PATTERN } from "@/lib/csv";
import { createAdminClient } from "@/lib/supabase/admin";
import { readRefreshToken } from "@/lib/mail/credentials";
import { revokeGoogle } from "@/lib/mail/oauth";
import { newFilterTag, parseFilterTag } from "@/lib/warmup/tag";
import { canWarm, warmupSetup } from "@/lib/warmup/status";
import { recordAudit } from "@/lib/audit";
import { isLocale, LOCALE_COOKIE } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
const schema = z.object({
  email: z.string().trim().toLowerCase().regex(EMAIL_PATTERN).max(320),
  from_name: z.string(),
  daily_limit: z.coerce.number().int().min(1).max(5000),
  min_gap_seconds: z.coerce.number().int().min(0).max(86400),
  status: z.enum(["active", "paused", "disconnected"]),
});
const fail = (message: string): never => redirect("/app/mailboxes?error=" + encodeURIComponent(message));
export async function addMailbox(formData: FormData) {
  const { supabase, org, user, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can add sender identities.");
  const parsed = schema.safeParse({
    email: formData.get("email"),
    from_name: formData.get("from_name") ?? "",
    daily_limit: formData.get("daily_limit"),
    min_gap_seconds: formData.get("min_gap_seconds"),
    status: formData.get("status"),
  });
  if (!parsed.success) return fail("Check the email address, daily limit and minimum gap.");
  const senderName = parsed.data.from_name.normalize("NFC");
  if (!hasSafeNameContent(senderName) || senderName.trim().length > 200) {
    return fail("Use a sender name of up to 200 characters without links, addresses or markup.");
  }
  const { error } = await supabase.from("mailboxes").insert({ ...parsed.data, from_name: senderName.trim(), organization_id: org.id });
  if (error) return fail(error.code === "23505" ? "That sender already exists." : "Could not add the sender.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "mailbox.added", targetType: "mailbox", metadata: { email: parsed.data.email } });
  revalidatePath("/app/mailboxes");
  redirect("/app/mailboxes");
}
export async function setMailboxStatus(id: string, status: "active" | "paused") {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can change senders.");
  const { error } = await supabase.from("mailboxes").update({ status }).eq("id", id).eq("organization_id", org.id);
  if (error) return fail("Could not change the sender.");
  revalidatePath("/app/mailboxes");
}
export async function deleteMailbox(id: string) {
  const { supabase, org, user, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can remove senders.");
  const { data: mailbox, error: lookupError } = await supabase.from("mailboxes").select("id, provider")
    .eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (lookupError || !mailbox) return fail("Could not remove the sender.");
  // Read before the row goes, used only once it is gone: a mailbox that stays must keep its access.
  const token = mailbox.provider === "google" ? await readRefreshToken(createAdminClient(), mailbox.id, org.id) : null;
  const { data: removed, error } = await supabase.from("mailboxes").delete()
    .eq("id", mailbox.id).eq("organization_id", org.id).eq("provider", mailbox.provider).select("id").maybeSingle();
  if (error || removed?.id !== mailbox.id) return fail("Could not remove the sender.");
  if (token) await revokeGoogle(token);
  await recordAudit({ orgId: org.id, actor: user.id, action: "mailbox.removed", targetType: "mailbox", targetId: id });
  revalidatePath("/app/mailboxes");
}
const notice = (message: string): never => redirect("/app/mailboxes?message=" + encodeURIComponent(message));
const warms = (m: { provider: string; mailbox_servers: unknown }) => {
  const servers = [m.mailbox_servers].flat() as ({ imap_host: string | null } | null)[];
  return canWarm(m.provider, !!servers[0]?.imap_host);
};
type Session = Awaited<ReturnType<typeof getOrgContext>>["supabase"];
// A mailbox that rested for over a week starts again from the first day's volume.
async function startWarmup(supabase: Session, orgId: string, m: { id: string; warmup_started_at: string | null; warmup_disabled_at: string | null }, now: Date) {
  const idleMs = m.warmup_disabled_at ? now.getTime() - new Date(m.warmup_disabled_at).getTime() : 0;
  const restart = !m.warmup_started_at || idleMs > 7 * 86_400_000;
  const { error } = await supabase
    .from("mailboxes")
    .update({ warmup_enabled: true, warmup_disabled_at: null, ...(restart ? { warmup_started_at: now.toISOString() } : {}) })
    .eq("id", m.id)
    .eq("organization_id", orgId);
  if (error) return error;
  if (!m.warmup_started_at) {
    // The first start follows the saved interface language; warmup works in English when this cannot be stored.
    const locale = (await cookies()).get(LOCALE_COOKIE)?.value;
    if (isLocale(locale)) await supabase.from("mailboxes").update({ warmup_language: locale }).eq("id", m.id).eq("organization_id", orgId);
  }
  return null;
}

// Turns warmup on for every active mailbox that can use it and has it off.
export async function warmAllMailboxes() {
  const { supabase, org, canManage } = await getOrgContext();
  const t = await getT();
  if (!canManage) return fail(t("ad.msg.role"));
  const { data } = await supabase
    .from("mailboxes")
    .select("id, provider, status, warmup_enabled, warmup_started_at, warmup_disabled_at, mailbox_servers(imap_host)")
    .eq("organization_id", org.id);
  if (!data) return fail(t("mb.warmupFailed"));
  const now = new Date();
  const errors = await Promise.all(warmupSetup(data.filter(warms)).off.map((m) => startWarmup(supabase, org.id, m, now)));
  for (const path of ["/app", "/app/mailboxes"]) revalidatePath(path);
  if (errors.some(Boolean)) return fail(t("mb.warmupFailed"));
  notice(t("mb.warmAllDone"));
}

// Turns warmup on or off for a Google, Microsoft or SMTP and IMAP mailbox. The ramp restarts when it was off for more than 7 days.
export async function setWarmup(id: string, enabled: boolean) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can change warmup.");
  const { data: m } = await supabase
    .from("mailboxes")
    .select("provider, warmup_started_at, warmup_disabled_at, mailbox_servers(imap_host)")
    .eq("id", id)
    .eq("organization_id", org.id)
    .maybeSingle();
  if (!m) return fail("Mailbox not found.");
  const t = await getT();
  if (enabled && !warms(m)) return fail(t(m.provider === "smtp" ? "mb.whyNoImap" : "mb.warmupNoProvider"));
  const now = new Date();
  if (!enabled) {
    const { error } = await supabase.from("mailboxes").update({ warmup_enabled: false, warmup_disabled_at: now.toISOString() }).eq("id", id).eq("organization_id", org.id);
    if (error) return fail(t("mb.warmupFailed"));
    revalidatePath("/app/mailboxes");
    return;
  }
  const error = await startWarmup(supabase, org.id, { ...m, id }, now);
  if (error) return fail(t(error.code === "23514" ? "mb.warmupNotReady" : "mb.warmupFailed"));
  const { data: active } = await supabase
    .from("mailboxes")
    .select("provider, mailbox_servers(imap_host)")
    .eq("organization_id", org.id)
    .eq("status", "active")
    .eq("warmup_enabled", true);
  revalidatePath("/app/mailboxes");
  if ((active ?? []).filter(warms).length < 2) notice(t("mb.whyAlone"));
}
export async function setWarmupLanguage(id: string, formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can change warmup.");
  const t = await getT();
  const language = formData.get("warmup_language");
  if (language !== "en" && language !== "hu") return fail(t("mb.languageFailed"));
  const { error } = await supabase.from("mailboxes").update({ warmup_language: language }).eq("id", id).eq("organization_id", org.id);
  if (error) return fail(t("mb.languageFailed"));
  revalidatePath("/app/mailboxes");
}
const windowSchema = z.object({ warmup_start: z.string().regex(/^\d{2}:\d{2}$/), warmup_end: z.string().regex(/^\d{2}:\d{2}$/), timezone: z.string().trim().min(1).max(64) });
export async function setWarmupWindow(id: string, formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can change warmup.");
  const parsed = windowSchema.safeParse({ warmup_start: formData.get("warmup_start"), warmup_end: formData.get("warmup_end"), timezone: formData.get("timezone") });
  if (!parsed.success || parsed.data.warmup_end <= parsed.data.warmup_start) return fail("Enter a workday where the end is after the start.");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: parsed.data.timezone });
  } catch {
    return fail("Unknown timezone. Use a name like Europe/Budapest.");
  }
  const { error } = await supabase.from("mailboxes").update(parsed.data).eq("id", id).eq("organization_id", org.id);
  if (error) return fail("Could not save the workday.");
  revalidatePath("/app/mailboxes");
}
// The tag is created the first time it is enabled and kept when it is disabled.
export async function setWarmupFilterTag(id: string, enabled: boolean, formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can change warmup.");
  const { data: m } = await supabase.from("mailboxes").select("provider, warmup_filter_tag, mailbox_servers(imap_host)").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!m) return fail("Mailbox not found.");
  if (!warms(m)) return fail((await getT())(m.provider === "smtp" ? "mb.whyNoImap" : "mb.warmupNoProvider"));
  const choice = parseFilterTag(enabled ? formData.get("warmup_filter_tag") : null);
  if (!choice.ok) return fail("Use 6 to 40 letters, digits, spaces, hyphens or underscores. The tag must not describe the mail as warmup or a test.");
  const tag = enabled ? choice.tag || m.warmup_filter_tag || newFilterTag() : m.warmup_filter_tag;
  const { error } = await supabase.from("mailboxes").update({ warmup_filter_tag_enabled: enabled, warmup_filter_tag: tag }).eq("id", id).eq("organization_id", org.id);
  if (error) return fail("Could not save the filter tag.");
  revalidatePath("/app/mailboxes");
}
const limitsSchema = z.object({
  daily_limit: z.coerce.number().int().min(1).max(5000),
  min_gap_seconds: z.coerce.number().int().min(0).max(86400),
  ramp_enabled: z.boolean(),
  ramp_start: z.coerce.number().int().min(1).max(5000),
  ramp_step: z.coerce.number().int().min(0).max(5000),
  send_window_enabled: z.boolean(),
  send_days: z.number().int().min(0).max(127),
  send_start: z.string().regex(/^\d{2}:\d{2}$/),
  send_end: z.string().regex(/^\d{2}:\d{2}$/),
});
// Saves the cold sending safety settings of one mailbox: daily cap, minimum gap, new mailbox ramp and send window.
export async function setSendingLimits(id: string, formData: FormData) {
  const { supabase, org, user, canManage } = await getOrgContext();
  if (!canManage) return fail("Only owners and admins can change sending limits.");
  const days = formData.getAll("send_days").map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const parsed = limitsSchema.safeParse({
    daily_limit: formData.get("daily_limit"),
    min_gap_seconds: formData.get("min_gap_seconds"),
    ramp_enabled: formData.get("ramp_enabled") === "on",
    ramp_start: formData.get("ramp_start"),
    ramp_step: formData.get("ramp_step"),
    send_window_enabled: formData.get("send_window_enabled") === "on",
    send_days: days.reduce((mask, d) => mask | (1 << d), 0),
    send_start: formData.get("send_start"),
    send_end: formData.get("send_end"),
  });
  if (!parsed.success) return fail("Enter a daily cap of 1 to 5000, a gap of 0 to 86400 seconds and a ramp start of 1 to 5000.");
  const v = parsed.data;
  if (v.send_end <= v.send_start) return fail("The send window must end after it starts.");
  if (v.send_window_enabled && v.send_days === 0) return fail("Pick at least one sending day, or turn the send window off.");
  const { data: m } = await supabase.from("mailboxes").select("ramp_enabled").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!m) return fail("Mailbox not found.");
  const restart = v.ramp_enabled && !m.ramp_enabled;
  const { error } = await supabase
    .from("mailboxes")
    .update({ ...v, ...(restart ? { ramp_started_at: new Date().toISOString() } : {}) })
    .eq("id", id)
    .eq("organization_id", org.id);
  if (error) return fail("Could not save the sending limits.");
  await recordAudit({
    orgId: org.id,
    actor: user.id,
    action: "mailbox.limits_updated",
    targetType: "mailbox",
    targetId: id,
    metadata: { daily_limit: v.daily_limit, min_gap_seconds: v.min_gap_seconds, ramp_enabled: v.ramp_enabled, send_window_enabled: v.send_window_enabled },
  });
  revalidatePath("/app/mailboxes");
}
export type ConnectLinkState = { link?: string; error?: string };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const intIn = (min: number, max: number, fallback: number) =>
  z.preprocess((v) => (v == null || (typeof v === "string" && v.trim() === "") ? fallback : v), z.coerce.number().int().min(min).max(max));
const linkSchema = z.object({ days: intIn(1, 30, 7), max_uses: intIn(1, 50, 1) });
// The token is returned once; only its sha256 is stored.
export async function createConnectLink(_prev: ConnectLinkState, formData: FormData): Promise<ConnectLinkState> {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can create connect links." };
  const label = validateDisplayName(formData.get("label"), "workspace", true);
  if (label === null) return { error: "Use a plain-text label of up to 64 characters." };
  const parsed = linkSchema.safeParse({ days: formData.get("days"), max_uses: formData.get("max_uses") });
  if (!parsed.success) return { error: "A link is valid for 1 to 30 days and connects 1 to 50 mailboxes." };
  const { data, error } = await supabase.rpc("create_connect_link", { p_org: org.id, p_label: label, p_days: parsed.data.days, p_max_uses: parsed.data.max_uses });
  if (error || !data) {
    return { error: error?.message.includes("too many open") ? "Revoke an open link first. A workspace can have 20 at a time." : "Could not create the connect link." };
  }
  revalidatePath("/app/mailboxes");
  return { link: `${publicEnv().NEXT_PUBLIC_APP_URL}/connect/${data}` };
}
export async function revokeConnectLink(id: string) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!UUID_RE.test(id) || !canManage) return fail("Only owners and admins can revoke connect links.");
  const { error } = await supabase.from("mailbox_connect_links").delete().eq("id", id).eq("organization_id", org.id);
  if (error) return fail("Could not revoke the connect link.");
  revalidatePath("/app/mailboxes");
  return notice("The connect link was revoked.");
}
