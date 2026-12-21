"use server";

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordAudit } from "@/lib/audit";
import { getT } from "@/lib/i18n/server";
import { applyRows } from "@/lib/import/apply";
import { GROUPS } from "@/lib/import/plan";
import { BATCH, KINDS, ROWS, type Counts, type Row } from "@/lib/import/rows";
import { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";

const batchSchema = z.object({ workspace: z.uuid(), kind: z.enum(KINDS), rows: z.array(z.unknown()).min(1).max(Math.max(...Object.values(BATCH))), check: z.boolean() });

// The page names the workspace it was opened for: switching workspace in another tab must not send the rest somewhere else.
async function allowed(workspace: string) {
  const ctx = await getOrgContext();
  const t = await getT();
  if (ctx.org.id !== workspace) return { error: t("im.errWorkspace") };
  const { data: canWrite } = await ctx.supabase.rpc("can_write_org", { org: ctx.org.id });
  if (!ctx.canManage || !canWrite) return { error: t("im.errRole") };
  return { ctx, t };
}

export async function startImport(workspace: string, groups: string[]): Promise<{ error?: string }> {
  const input = z.object({ workspace: z.uuid(), groups: z.array(z.enum(GROUPS)).min(1).max(GROUPS.length) }).safeParse({ workspace, groups });
  if (!input.success) return { error: (await getT())("im.errBatch") };
  const access = await allowed(input.data.workspace);
  if ("error" in access) return { error: access.error };
  const { org, user } = access.ctx;
  await recordAudit({ orgId: org.id, actor: user.id, action: "workspace.imported", targetType: "organization", targetId: org.id, metadata: { parts: [...new Set(input.data.groups)].join(", ") } });
  return {};
}

// One batch of rows. With check set nothing is written; the counts say what would happen.
export async function importBatch(raw: unknown): Promise<{ counts: Counts } | { error: string }> {
  const input = batchSchema.safeParse(raw);
  if (!input.success || input.data.rows.length > BATCH[input.data.kind]) return { error: (await getT())("im.errBatch") };
  const { workspace, kind, check } = input.data;
  const access = await allowed(workspace);
  if ("error" in access) return { error: access.error ?? "" };
  const { ctx, t } = access;
  const rows = z.array(ROWS[kind] as z.ZodType).safeParse(input.data.rows);
  if (!rows.success) return { error: t("im.errBatch") };
  try {
    // Some imported tables are not in the hand-written types, so writes go through untyped clients.
    const context = { db: ctx.supabase as unknown as SupabaseClient, admin: createAdminClient() as unknown as SupabaseClient, orgId: ctx.org.id, userId: ctx.user.id, dry: check };
    return { counts: await applyRows(context, kind, rows.data as Row<typeof kind>[]) };
  } catch (error) {
    console.error("workspace import failed", kind, error instanceof Error ? error.message : "unknown");
    return { error: t("im.errServer") };
  }
}
