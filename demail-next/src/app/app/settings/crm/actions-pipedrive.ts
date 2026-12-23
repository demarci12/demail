"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSeal, sealFor } from "@/lib/crypto/secretbox";
import { PipedriveError, checkToken } from "@/lib/crm/pipedrive";
import { runPipedriveTick, crmBackoffMs } from "@/lib/crm/run-pipedrive";
import { recordAudit } from "@/lib/audit";

const PATH = "/app/settings/crm";
const PROVIDER = "pipedrive" as const;
const fail = (message: string): never => redirect(`${PATH}?tab=pipedrive&error=${encodeURIComponent(message)}`);
const done = (message: string): never => { revalidatePath(PATH); return redirect(`${PATH}?tab=pipedrive&msg=${encodeURIComponent(message)}`); };

async function manager() {
  const ctx = await getOrgContext();
  if (!ctx.canManage) return fail("Only owners and admins can change the Pipedrive connection.");
  return ctx;
}

export async function connectPipedrive(formData: FormData) {
  const { org, user } = await manager();
  if (!canSeal()) return fail("Set MAILBOX_ENCRYPTION_KEY on the server to store a Pipedrive token.");
  const token = String(formData.get("token") ?? "").trim();
  if (token.length < 10 || token.length > 500 || /\s/.test(token)) return fail("Paste the whole API token: 10 to 500 characters with no spaces.");
  try {
    await checkToken(token);
  } catch (e) {
    return fail(e instanceof PipedriveError ? e.message : "Pipedrive did not answer. Try again.");
  }
  const admin = createAdminClient();
  const { error: connError } = await admin.from("crm_connections").upsert({
    organization_id: org.id,
    provider: PROVIDER,
    enabled: true,
    next_sync_at: new Date().toISOString(),
    last_error: null,
    consecutive_errors: 0,
  });
  if (connError) return fail("Could not save the Pipedrive connection.");
  const { error: credError } = await admin.from("crm_credentials").upsert({
    organization_id: org.id,
    provider: PROVIDER,
    ciphertext: sealFor("crm-token", token),
    key_hint: token.slice(-4),
  });
  if (credError) return fail("Could not store the Pipedrive token.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "crm.connected", targetType: "crm", metadata: { provider: PROVIDER } });
  return done("Pipedrive connected. The first sync starts within 5 minutes.");
}

export async function savePipedriveOptions(formData: FormData) {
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
  if (error || !data?.length) return fail(error ? "Could not save the Pipedrive options." : "Connect Pipedrive first.");
  return done("Pipedrive options saved.");
}

export async function syncPipedriveNow() {
  const { supabase, org } = await getOrgContext();
  const { data: conn } = await supabase.from("crm_connections").select("enabled, last_synced_at, consecutive_errors, next_sync_at").eq("organization_id", org.id).eq("provider", PROVIDER).maybeSingle();
  if (!conn) return fail("Connect Pipedrive first.");
  if (!conn.enabled) return fail("Pipedrive sync is turned off.");
  const lastTry = conn.consecutive_errors > 0 ? new Date(conn.next_sync_at).getTime() - crmBackoffMs(conn.consecutive_errors) : conn.last_synced_at ? new Date(conn.last_synced_at).getTime() : null;
  if (lastTry !== null && Date.now() - lastTry < 60_000) return fail("Tried a moment ago. Try again in a minute.");
  const admin = createAdminClient();
  await admin.from("crm_connections").update({ next_sync_at: new Date().toISOString() }).eq("organization_id", org.id).eq("provider", PROVIDER);
  let result: Awaited<ReturnType<typeof runPipedriveTick>> | null = null;
  try { result = await runPipedriveTick({ organizationId: org.id }); } catch { result = null; }
  revalidatePath(PATH);
  if (!result) return fail("Could not run the sync.");
  if (result.claimed === 0) return fail("A sync is already running. Try again in a few minutes.");
  if (result.failed > 0) {
    const { data: after } = await admin.from("crm_connections").select("last_error").eq("organization_id", org.id).eq("provider", PROVIDER).maybeSingle();
    return fail(after?.last_error ?? "Sync failed, retrying");
  }
  return done(`Synced: ${result.pulled} Pipedrive persons read, ${result.created} created here, ${result.pushed} replies added as notes.`);
}

export async function disconnectPipedrive() {
  const { org, user } = await manager();
  const admin = createAdminClient();
  await admin.from("crm_contact_links").delete().eq("organization_id", org.id).eq("provider", PROVIDER);
  const { error } = await admin.from("crm_connections").delete().eq("organization_id", org.id).eq("provider", PROVIDER);
  if (error) return fail("Could not disconnect Pipedrive.");
  await recordAudit({ orgId: org.id, actor: user.id, action: "crm.disconnected", targetType: "crm", metadata: { provider: PROVIDER } });
  return done("Pipedrive disconnected.");
}
