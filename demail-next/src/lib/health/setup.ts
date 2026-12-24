import "server-only";
import { oauthProviders, turnstileEnabled, unsubscribeReadKey } from "@/lib/env";
import { isUnsubscribeBaseUrl } from "@/lib/unsubscribe";

export type SetupCheck = { key: string; label: string; ok: boolean; required: boolean; hint: string; warnIfInactive?: boolean };

const has = (name: string) => !!process.env[name];

function hasPublicAppOrigin(): boolean {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (!configured || !isUnsubscribeBaseUrl(configured)) return false;
  const url = new URL(configured);
  const hostname = url.hostname.replace(/\.$/, "");
  return url.protocol === "https:"
    && !url.username
    && !url.password
    && url.pathname === "/"
    && !url.search
    && !url.hash
    && hostname !== "localhost"
    && !hostname.endsWith(".localhost")
    && !/^127(?:\.\d+){3}$/.test(hostname)
    && hostname !== "[::1]"
    && hostname !== "0.0.0.0";
}

// Which keys and integrations are configured on this instance. Only presence is reported, never a value.
export function setupChecks(): SetupCheck[] {
  const oauth = oauthProviders();
  const hops = process.env.TRUSTED_PROXY_HOPS;
  const unsubscribeSigningSecret = process.env.UNSUBSCRIBE_SIGNING_SECRET;
  const checks: SetupCheck[] = [
    { key: "supabase", label: "Supabase keys", ok: has("NEXT_PUBLIC_SUPABASE_URL") && has("NEXT_PUBLIC_SUPABASE_ANON_KEY") && has("SUPABASE_SERVICE_ROLE_KEY"), required: true, hint: "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY." },
    { key: "resend", label: "Resend sending", ok: has("RESEND_API_KEY"), required: true, hint: "RESEND_API_KEY enables transactional email. Campaigns require a separate mailbox." },
    { key: "cron", label: "Scheduler secret", ok: (process.env.CRON_SECRET ?? "").length >= 16, required: true, hint: "CRON_SECRET, at least 16 characters, must equal the secret stored by supabase/setup/schedule.sql." },
    { key: "unsub", label: "Unsubscribe signing", ok: (process.env.UNSUBSCRIBE_SECRET ?? "").length >= 32 && (!unsubscribeSigningSecret || unsubscribeSigningSecret.length >= 32), required: true, hint: "UNSUBSCRIBE_SECRET and optional UNSUBSCRIBE_SIGNING_SECRET each need at least 32 characters." },
    { key: "app_url", label: "Public app URL", ok: hasPublicAppOrigin(), required: true, hint: "Set NEXT_PUBLIC_APP_URL to your public HTTPS origin, with no path, query or fragment. Links in mail use this origin." },
    { key: "seal", label: "Mailbox encryption key", ok: has("MAILBOX_ENCRYPTION_KEY"), required: false, hint: "MAILBOX_ENCRYPTION_KEY is needed to connect Google and Microsoft mailboxes and to store AI and HubSpot keys." },
    { key: "google", label: "Google mailboxes", ok: oauth.google, required: false, hint: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, plus the encryption key." },
    { key: "microsoft", label: "Microsoft mailboxes", ok: oauth.microsoft, required: false, hint: "MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET, plus the encryption key." },
    { key: "webhook", label: "Resend webhook", ok: has("RESEND_WEBHOOK_SECRET"), required: false, hint: "RESEND_WEBHOOK_SECRET lets Resend report bounces, complaints and received replies." },
    { key: "inbound", label: "Resend receiving", ok: has("RESEND_INBOUND_ADDRESS") && has("RESEND_INBOUND_API_KEY") && has("RESEND_WEBHOOK_SECRET"), required: false, hint: "Optional. RESEND_INBOUND_ADDRESS and RESEND_INBOUND_API_KEY, plus the webhook, bring replies to a Resend sender into Demail without an inbox." },
    { key: "ai", label: "Shared AI key", ok: has("AI_API_KEY"), required: false, hint: "Optional. A workspace can bring its own AI key instead." },
    { key: "turnstile", label: "Form bot check", ok: turnstileEnabled(), required: false, hint: "Optional. TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY add Cloudflare Turnstile to hosted forms." },
    { key: "proxy", label: "Visitor address header", ok: hops !== undefined && hops !== "", required: false, hint: "Optional. TRUSTED_PROXY_HOPS tells forms and tracking which proxy header to trust." },
  ];
  if (has("UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS") || has("UNSUBSCRIBE_SIGNING_READ_UNTIL")) {
    const readKey = unsubscribeReadKey();
    const active = readKey !== undefined && Date.now() < readKey.until;
    checks.push({
      key: "unsub_rotation",
      label: "Unsubscribe key rotation",
      ok: active,
      required: false,
      warnIfInactive: true,
      hint: !readKey
        ? "Set UNSUBSCRIBE_SIGNING_SECRET_PREVIOUS and an ISO 8601 cutoff with a timezone in UNSUBSCRIBE_SIGNING_READ_UNTIL."
        : active
          ? "The verify-only key is active until the configured cutoff."
          : "The cutoff has passed. Remove both verify-only settings when the rotation is complete.",
    });
  }
  return checks;
}
