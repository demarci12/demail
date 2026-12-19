"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { recordAudit } from "@/lib/audit";
import { canSeal, sealFor } from "@/lib/crypto/secretbox";
import type { MessageKey } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { ProviderError } from "@/lib/migrate/http";
import { openTool, runMigrateTick } from "@/lib/migrate/run";
import { isTool, type MigrationOptions, type MigrationPreview } from "@/lib/migrate/types";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";

const PATH = "/app/settings/move";

async function fail(key: MessageKey): Promise<never> {
  const t = await getT();
  redirect(`${PATH}?error=${encodeURIComponent(t(key))}`);
}
async function manager() {
  const ctx = await getOrgContext();
  if (!ctx.canManage) return fail("mg.onlyManagers");
  // The workspace's own write rule, which also covers a required second factor.
  const { data: allowed } = await ctx.supabase.rpc("can_write_org", { org: ctx.org.id });
  if (!allowed) return fail("mg.onlyManagers");
  return ctx;
}
// Starts at once instead of at the next scheduler minute; the scheduler carries on from the checkpoint.
function kick() {
  after(async () => {
    try {
      await runMigrateTick();
    } catch {
      console.error("tool migration kick failed");
    }
  });
}

export async function connectTool(formData: FormData) {
  const { org, user } = await manager();
  const tool = formData.get("tool");
  const key = String(formData.get("key") ?? "").trim();
  if (!isTool(tool)) return fail("mg.errTool");
  if (key.length < 10 || key.length > 500 || !/^[\x21-\x7e]+$/.test(key)) return fail("mg.errKey");
  if (!canSeal()) return fail("mg.errSetup");
  let problem: MessageKey | null = null;
  try {
    await openTool(tool, key, { deadline: Date.now() + 20_000 }).check();
  } catch (e) {
    const kind = e instanceof ProviderError ? e.kind : "bad";
    problem = kind === "key" || kind === "bad" || kind === "not_found" ? "mg.errKey" : kind === "forbidden" ? "mg.err.forbidden" : "mg.errDown";
  }
  if (problem) return fail(problem);
  const { data: id, error } = await createAdminClient().rpc("create_tool_migration", { p_org: org.id, p_provider: tool, p_key: sealFor("migration-key", key), p_user: user.id });
  if (error) return fail(error.code === "23505" ? "mg.errOpen" : "mg.errSave");
  await recordAudit({ orgId: org.id, actor: user.id, action: "migration.connected", targetType: "migration", targetId: id, metadata: { provider: tool } });
  kick();
  revalidatePath(PATH);
  redirect(PATH);
}

export async function startMigration(formData: FormData) {
  const { org, user } = await manager();
  const id = String(formData.get("id") ?? "");
  const admin = createAdminClient();
  const { data: job } = await admin.from("tool_migrations").select("provider, preview").eq("id", id).eq("organization_id", org.id).eq("status", "ready").maybeSingle();
  if (!job) return fail("mg.errGone");
  const chosen = new Set(formData.getAll("campaign").map(String));
  const known = ((job.preview as unknown as MigrationPreview).campaigns ?? []).map((c) => c.id);
  const options: MigrationOptions = {
    blocklist: formData.get("blocklist") === "on",
    campaigns: formData.get("campaigns") === "on",
    leads: formData.get("leads") === "on",
    campaign_ids: known.filter((c) => chosen.has(c)),
  };
  if (!options.blocklist && !options.campaigns && !options.leads) return fail("mg.errNothing");
  if (!options.blocklist && options.campaign_ids.length === 0 && known.length > 0) return fail("mg.errNoCampaigns");
  const { data, error } = await admin.from("tool_migrations")
    .update({ status: "running", options, progress: {}, attempts: 0, next_run_at: new Date().toISOString(), started_at: new Date().toISOString() })
    .eq("id", id).eq("organization_id", org.id).eq("status", "ready").select("id");
  if (error || !data?.length) return fail("mg.errSave");
  await recordAudit({ orgId: org.id, actor: user.id, action: "migration.started", targetType: "migration", targetId: id, metadata: { provider: job.provider, campaigns: options.campaign_ids.length } });
  kick();
  revalidatePath(PATH);
  redirect(PATH);
}

// Ending the job deletes its key in the same transaction; what already arrived stays.
export async function cancelMigration(formData: FormData) {
  const { org, user } = await manager();
  const id = String(formData.get("id") ?? "");
  const { data, error } = await createAdminClient().from("tool_migrations")
    .update({ status: "canceled", finished_at: new Date().toISOString(), lease_token: null, lease_until: null })
    .eq("id", id).eq("organization_id", org.id).in("status", ["scanning", "ready", "running"]).select("provider");
  if (error) return fail("mg.errSave");
  if (data?.length) await recordAudit({ orgId: org.id, actor: user.id, action: "migration.canceled", targetType: "migration", targetId: id, metadata: { provider: data[0].provider } });
  revalidatePath(PATH);
  redirect(PATH);
}

export async function linkSenders() {
  const { org } = await manager();
  const { data, error } = await createAdminClient().rpc("link_tool_senders", { p_org: org.id });
  if (error) return fail("mg.errSave");
  const t = await getT();
  revalidatePath(PATH);
  redirect(`${PATH}?msg=${encodeURIComponent(t("mg.linked", { n: data ?? 0 }))}`);
}
