"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAudit } from "@/lib/audit";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import type { BookingProvider } from "@/lib/database.types";
import { bookingWebhookUrl, isBookingProvider, newBookingToken, newSigningSecret } from "@/lib/booking";

const PATH = "/app/settings/crm";
const CALENDLY = "https://api.calendly.com";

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
  if (!ctx.canManage) return fail("bk.onlyManagers");
  return ctx;
}
function providerOf(formData: FormData): BookingProvider | null {
  const p = String(formData.get("provider") ?? "");
  return isBookingProvider(p) ? p : null;
}

type CalendlyUser = { uri: string; org: string };
async function calendlyFetch(token: string, path: string, init?: RequestInit) {
  return fetch(`${CALENDLY}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
}
async function calendlyUser(token: string): Promise<CalendlyUser | null> {
  const res = await calendlyFetch(token, "/users/me");
  if (!res.ok) return null;
  const body = (await res.json()) as { resource?: { uri?: string; current_organization?: string } };
  const uri = body.resource?.uri;
  const org = body.resource?.current_organization;
  return uri && org ? { uri, org } : null;
}
// Best effort: drop the subscription that still points at the old URL so Calendly stops calling it.
async function dropCalendlyHook(token: string, user: CalendlyUser, url: string) {
  try {
    const q = new URLSearchParams({ organization: user.org, user: user.uri, scope: "user" });
    const res = await calendlyFetch(token, `/webhook_subscriptions?${q}`);
    if (!res.ok) return;
    const body = (await res.json()) as { collection?: { uri?: string; callback_url?: string }[] };
    for (const hook of body.collection ?? []) {
      if (hook.callback_url === url && hook.uri?.startsWith(`${CALENDLY}/`)) await calendlyFetch(token, hook.uri.slice(CALENDLY.length), { method: "DELETE" });
    }
  } catch {
    // The old URL answers 404 once rotated, and Calendly disables a hook that keeps failing.
  }
}

export async function connectCal() {
  const { org, user } = await manager();
  const { error } = await createAdminClient()
    .from("booking_integrations")
    .upsert(
      { organization_id: org.id, provider: "cal", token: newBookingToken(), signing_secret: newSigningSecret(), enabled: true, created_by: user.id },
      { onConflict: "organization_id,provider" },
    );
  if (error) return fail("bk.saveFailed");
  await recordAudit({ orgId: org.id, actor: user.id, action: "booking.connected", targetType: "booking", metadata: { provider: "cal" } });
  return done("bk.calConnected");
}

// Calendly webhooks can only be created through its API, so Demail creates the subscription with a token used once and never stored.
export async function connectCalendly(formData: FormData) {
  const { org, user } = await manager();
  const pat = String(formData.get("token") ?? "").trim();
  if (pat.length < 20 || pat.length > 2000 || /\s/.test(pat)) return fail("bk.calendlyTokenBad");
  let me: CalendlyUser | null = null;
  try {
    me = await calendlyUser(pat);
  } catch {
    return fail("bk.calendlyDown");
  }
  if (!me) return fail("bk.calendlyTokenBad");
  const admin = createAdminClient();
  const { data: old } = await admin.from("booking_integrations").select("token").eq("organization_id", org.id).eq("provider", "calendly").maybeSingle();
  const token = newBookingToken();
  const secret = newSigningSecret();
  let status = 0;
  try {
    const res = await calendlyFetch(pat, "/webhook_subscriptions", {
      method: "POST",
      body: JSON.stringify({
        url: bookingWebhookUrl("calendly", token),
        events: ["invitee.created", "invitee.canceled"],
        organization: me.org,
        user: me.uri,
        scope: "user",
        signing_key: secret,
      }),
    });
    status = res.status;
  } catch {
    return fail("bk.calendlyDown");
  }
  if (status === 403) return fail("bk.calendlyPlan");
  if (status !== 201) return fail("bk.calendlyRefused");
  const { error } = await admin
    .from("booking_integrations")
    .upsert({ organization_id: org.id, provider: "calendly", token, signing_secret: secret, enabled: true, created_by: user.id }, { onConflict: "organization_id,provider" });
  if (error) return fail("bk.saveFailed");
  if (old) await dropCalendlyHook(pat, me, bookingWebhookUrl("calendly", old.token));
  await recordAudit({ orgId: org.id, actor: user.id, action: old ? "booking.rotated" : "booking.connected", targetType: "booking", metadata: { provider: "calendly" } });
  return done("bk.calendlyConnected");
}

export async function rotateBooking(formData: FormData) {
  const { org, user } = await manager();
  const provider = providerOf(formData);
  if (provider !== "cal") return fail("bk.saveFailed");
  const { data, error } = await createAdminClient()
    .from("booking_integrations")
    .update({ token: newBookingToken(), signing_secret: newSigningSecret() })
    .eq("organization_id", org.id)
    .eq("provider", provider)
    .select("id");
  if (error || !data?.length) return fail("bk.saveFailed");
  await recordAudit({ orgId: org.id, actor: user.id, action: "booking.rotated", targetType: "booking", metadata: { provider } });
  return done("bk.rotated");
}

export async function disconnectBooking(formData: FormData) {
  const { org, user } = await manager();
  const provider = providerOf(formData);
  if (!provider) return fail("bk.saveFailed");
  const { error } = await createAdminClient().from("booking_integrations").delete().eq("organization_id", org.id).eq("provider", provider);
  if (error) return fail("bk.saveFailed");
  await recordAudit({ orgId: org.id, actor: user.id, action: "booking.disconnected", targetType: "booking", metadata: { provider } });
  return done("bk.disconnected");
}
