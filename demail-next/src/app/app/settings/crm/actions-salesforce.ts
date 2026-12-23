"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomBytes, createHash } from "node:crypto";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSeal, sealFor } from "@/lib/crypto/secretbox";
import { SalesforceError, checkToken, exchangeCode } from "@/lib/crm/salesforce";
import { runSalesforceTick, crmBackoffMs } from "@/lib/crm/run-salesforce";
import { recordAudit } from "@/lib/audit";

const PATH = "/app/settings/crm";
const PROVIDER = "salesforce" as const;
const fail = (message: string): never => redirect(`${PATH}?tab=salesforce&error=${encodeURIComponent(message)}`);
const done = (message: string): never => { revalidatePath(PATH); return redirect(`${PATH}?tab=salesforce&msg=${encodeURIComponent(message)}`); };

function redirectUri() {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/app/settings/crm/oauth/salesforce`;
}

async function manager() {
  const ctx = await getOrgContext();
  if (!ctx.canManage) return fail("Only owners and admins can change the Salesforce connection.");
  return ctx;
}

export async function startSalesforceOAuth(_formData: FormData) {
  const { org } = await manager();
  if (!canSeal()) return fail("Set MAILBOX_ENCRYPTION_KEY on the server to store tokens.");
  if (!process.env.SALESFORCE_CLIENT_ID) return fail("Set SALESFORCE_CLIENT_ID on the server to enable Salesforce.");
  const admin = createAdminClient();
  const codeVerifier = randomBytes(48).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  const stateId = randomBytes(16).toString("hex");
  const { error } = await admin.from("crm_oauth_states").insert({ id: stateId, organization_id: org.id, provider: PROVIDER, code_verifier: codeVerifier });
  if (error) return fail("Could not start the Salesforce connection.");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.SALESFORCE_CLIENT_ID,
    redirect_uri: redirectUri(),
    scope: "api refresh_token",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state: stateId,
  });
  return redirect(`https://login.salesforce.com/services/oauth2/authorize?${params.toString()}`);
}

export async function handleSalesforceCallback(code: string, state: string) {
  const admin = createAdminClient();
  const { data: oauthState, error: stateError } = await admin
    .from("crm_oauth_states")
    .select("organization_id, code_verifier, created_at")
    .eq("id", state)
    .eq("provider", PROVIDER)
    .maybeSingle();
  if (stateError || !oauthState) return fail("Invalid or expired OAuth state. Try again.");
  // Expire states older than 10 minutes.
  if (Date.now() - new Date(oauthState.created_at).getTime() > 10 * 60 * 1000) {
    await admin.from("crm_oauth_states").delete().eq("id", state);
    return fail("The connection attempt timed out. Try again.");
  }
  await admin.from("crm_oauth_states").delete().eq("id", state);
  const org = oauthState.organization_id;
  let tokens: { accessToken: string; refreshToken: string; instanceUrl: string };
  try {
    tokens = await exchangeCode(code, oauthState.code_verifier, redirectUri());
  } catch (e) {
    return fail(e instanceof SalesforceError ? e.message : "Could not connect to Salesforce. Try again.");
  }
  const { error: connError } = await admin.from("crm_connections").upsert({
    organization_id: org,
    provider: PROVIDER,
    portal_id: tokens.instanceUrl.slice(0, 40),
    enabled: true,
    next_sync_at: new Date().toISOString(),
    last_error: null,
    consecutive_errors: 0,
  });
  if (connError) return fail("Could not save the Salesforce connection.");
  const { error: credError } = await admin.from("crm_credentials").upsert({
    organization_id: org,
    provider: PROVIDER,
    ciphertext: sealFor("crm-token", JSON.stringify(tokens)),
    key_hint: tokens.accessToken.slice(-4),
  });
  if (credError) return fail("Could not store the Salesforce token.");
  await recordAudit({ orgId: org, actor: org, action: "crm.connected", targetType: "crm", metadata: { provider: PROVIDER } });
  revalidatePath(PATH);
  return redirect(`${PATH}?tab=salesforce&msg=${encodeURIComponent("Salesforce connected. The first sync starts within 5 minutes.")}`);
}

export async function saveSalesforceOptions(formData: FormData) {
  const { supabase, org } = await manager();
  const rawLabel = String(formData.get("label_id") ?? "");
  let labelId: string | null = null;
  if (rawLabel) {
    const { data: label } = await supabase.from("labels").select("id").eq("id", rawLabel).eq("organization_id", org.id).maybeSingle();
    if (!label) return fail("Pick a label from the list.");
    labelId = label.id;
  }
  const { data, error } = await createAdminClient()
    .from("crm_connections")
    .update({ enabled: formData.get("enabled") === "on", pull_contacts: formData.get("pull_contacts") === "on", push_replies: formData.get("push_replies") === "on", label_id: labelId })
    .eq("organization_id", org.id)
    .eq("provider", PROVIDER)
    .select("organization_id");
  if (error || !data?.length) return fail(error ? "Could not save the Salesforce options." : "Connect Salesforce first.");
  return done("Salesforce options saved.");
}

export async function syncSalesforceNow() {
  const { supabase, org } = await getOrgContext();
  const { data: conn } = await supabase.from("crm_connections").select("enabled, last_synced_at, consecutive_errors, next_sync_at").eq("organization_id", org.id).eq("provider", PROVIDER).maybeSingle();
  if (!conn) return fail("Connect Salesforce first.");
  if (!conn.enabled) return fail("Salesforce sync is turned off.");
  const lastTry = conn.consecutive_errors > 0 ? new Date(conn.next_sync_at).getTime() - crmBackoffMs(conn.consecutive_errors) : conn.last_synced_at ? new Date(conn.last_synced_at).getTime() : null;
  if (lastTry !== null && Date.now() - lastTry < 60_000) return fail("Tried a moment ago. Try again in a minute.");
  const admin = createAdminClient();
  await admin.from("crm_connections").update({ next_sync_at: new Date().toISOString() }).eq("organization_id", org.id).eq("provider", PROVIDER);
  let result: Awaited<ReturnType<typeof runSalesforceTick>> | null = null;
  try { result = await runSalesforceTick({ organizationId: org.id }); } catch { result = null; }
  revalidatePath(PATH);
  if (!result) return fail("Could not run the sync.");
  if (result.claimed === 0) return fail("A sync is already running. Try again in a few minutes.");
  if (result.failed > 0) {
    const { data: after } = await admin.from("crm_connections").select("last_error").eq("organization_id", org.id).eq("provider", PROVIDER).maybeSingle();
    return fail(after?.last_error ?? "Sync failed, retrying");
  }
  return done(`Synced: ${result.pulled} Salesforce records read, ${result.created} created here, ${result.pushed} replies added.`);
}

export async function disconnectSalesforce() {
  const { org, user } = await manager();
  const admin = createAdminClient();
  await admin.from("crm_contact_links").delete().eq("organization_id", org.id).eq("provider", PROVIDER);
  const { error } = await admin.from("crm_connections").delete().eq("organization_id", org.id).eq("provider", PROVIDER);
  if (error) return fail("Could not disconnect Salesforce.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "crm.disconnected", targetType: "crm", metadata: { provider: PROVIDER } });
  return done("Salesforce disconnected.");
}
