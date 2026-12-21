"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { canSeal, openFor, sealFor } from "@/lib/crypto/secretbox";
import { isLocale, translator, type Locale, type MessageKey } from "@/lib/i18n";
import { getLocale, getT } from "@/lib/i18n/server";
import { getOrgContext } from "@/lib/org";
import { checkSlackUrl, pickSlackEvents } from "@/lib/slack/events";
import { testMessage } from "@/lib/slack/message";
import { postSlack, type PostResult } from "@/lib/slack/post";
import { slackAppUrl } from "@/lib/slack/run";
import { createAdminClient } from "@/lib/supabase/admin";

const PATH = "/app/settings/slack";

async function fail(key: MessageKey): Promise<never> {
  const t = await getT();
  redirect(`${PATH}?error=${encodeURIComponent(t(key))}`);
}
async function done(key: MessageKey): Promise<never> {
  const t = await getT();
  revalidatePath(PATH);
  redirect(`${PATH}?msg=${encodeURIComponent(t(key))}`);
}
async function manager() {
  const ctx = await getOrgContext();
  if (!ctx.canManage) return fail("sl.onlyManagers");
  // The workspace's own write rule, which also covers a required second factor.
  const { data: allowed } = await ctx.supabase.rpc("can_write_org", { org: ctx.org.id });
  if (!allowed) return fail("sl.onlyManagers");
  return ctx;
}
async function sealedUrl(formData: FormData): Promise<string> {
  const url = checkSlackUrl(String(formData.get("url") ?? "").slice(0, 500));
  if (!url) return fail("sl.errUrl");
  if (!canSeal()) return fail("sl.errSetup");
  return sealFor("slack-webhook", url);
}
async function postLocale(formData: FormData): Promise<Locale> {
  const chosen = formData.get("locale");
  return isLocale(chosen) ? chosen : getLocale();
}

export async function connectSlack(formData: FormData) {
  const { org, user } = await manager();
  const url_sealed = await sealedUrl(formData);
  const events = pickSlackEvents(formData.getAll("event"));
  if (!events.length) return fail("sl.errEvents");
  const { error } = await createAdminClient().from("slack_connections").insert({ organization_id: org.id, url_sealed, events, locale: await postLocale(formData), created_by: user.id });
  if (error) return fail(error.code === "23505" ? "sl.errExists" : "sl.errSave");
  await recordAudit({ orgId: org.id, actor: user.id, action: "slack.connected", targetType: "slack", metadata: { events: events.join(" ") } });
  return done("sl.connected");
}

// A new address starts clean: the old error, pause and lease belong to the old one.
export async function replaceSlackUrl(formData: FormData) {
  const { org, user } = await manager();
  const url_sealed = await sealedUrl(formData);
  const { data, error } = await createAdminClient().from("slack_connections")
    .update({ url_sealed, status: "active", last_error: null, paused_until: null, lease_token: null, lease_until: null })
    .eq("organization_id", org.id).select("organization_id");
  if (error || !data?.length) return fail("sl.errSave");
  await recordAudit({ orgId: org.id, actor: user.id, action: "slack.changed", targetType: "slack", metadata: { address: "replaced" } });
  return done("sl.replaced");
}

export async function saveSlackEvents(formData: FormData) {
  const { org, user } = await manager();
  const events = pickSlackEvents(formData.getAll("event"));
  if (!events.length) return fail("sl.errEvents");
  const { data, error } = await createAdminClient().from("slack_connections")
    .update({ events, locale: await postLocale(formData) }).eq("organization_id", org.id).select("organization_id");
  if (error || !data?.length) return fail("sl.errSave");
  await recordAudit({ orgId: org.id, actor: user.id, action: "slack.changed", targetType: "slack", metadata: { events: events.join(" ") } });
  return done("sl.saved");
}

export async function disconnectSlack() {
  const { org, user } = await manager();
  const { error } = await createAdminClient().from("slack_connections").delete().eq("organization_id", org.id);
  if (error) return fail("sl.errSave");
  await recordAudit({ orgId: org.id, actor: user.id, action: "slack.disconnected", targetType: "slack" });
  return done("sl.disconnected");
}

const TEST_ERROR: Record<Exclude<PostResult["kind"], "sent">, MessageKey> = {
  limited: "sl.errLimited",
  unavailable: "sl.errDown",
  unknown: "sl.errUnknown",
  rejected: "sl.errRejected",
  revoked: "sl.errRevoked",
};

export async function testSlack() {
  const { org } = await manager();
  const admin = createAdminClient();
  const { data: c } = await admin.from("slack_connections").select("url_sealed, locale, status, paused_until, last_error").eq("organization_id", org.id).maybeSingle();
  if (!c) return fail("sl.errSave");
  if (c.last_error === "rate_limited" && c.paused_until && Date.parse(c.paused_until) > Date.now()) return fail("sl.errLimited");
  let url = "";
  try {
    url = openFor("slack-webhook", c.url_sealed);
  } catch {
    return fail("sl.unreadable");
  }
  const result = await postSlack(url, testMessage(translator(isLocale(c.locale) ? c.locale : "en"), slackAppUrl()));
  const patch =
    result.kind === "sent" ? { status: "active" as const, last_error: null, paused_until: null, last_posted_at: new Date().toISOString() }
    : result.kind === "revoked" ? { status: "revoked" as const, last_error: result.error }
    : result.kind === "limited" ? { last_error: "rate_limited", paused_until: new Date(Date.now() + result.wait * 1000).toISOString() }
    : null;
  // Only the address that was tested is updated, not one saved meanwhile.
  if (patch) await admin.from("slack_connections").update(patch).eq("organization_id", org.id).eq("url_sealed", c.url_sealed);
  if (result.kind !== "sent") return fail(TEST_ERROR[result.kind]);
  return done("sl.tested");
}
