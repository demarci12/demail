"use server";

import { createHash } from "node:crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { contactOrigin } from "@/lib/contact-origin";
import { importEmail } from "@/lib/csv";
import { importRow, normalizeImportRows } from "@/lib/import-rows";
import { BATCH_BYTES } from "@/lib/contact-import-plan";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const base = z.strictObject({ workspace: z.uuid(), actor: z.uuid(), origin: contactOrigin.nullable() });
const request = z.discriminatedUnion("type", [
  base.extend({
    type: z.literal("open"), hashes: z.array(digest).min(1).max(5000), blocks: z.number().int().nonnegative(),
    source: digest, label: z.string().trim().min(1).max(60).nullable(), restart: z.uuid().nullable(),
  }),
  base.extend({ type: z.literal("apply"), job: z.uuid(), index: z.number().int().min(0).max(4999), body: z.string().max(BATCH_BYTES) }),
]);
const batch = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("block"), rows: z.array(z.string().max(320)).min(1).max(500) }),
  z.strictObject({ kind: z.literal("contacts"), rows: z.array(importRow).min(1).max(500) }),
]);
const count = z.number().int().nonnegative();
const progress = z.strictObject({ stale: z.literal(true).optional(), id: z.uuid(), label_id: z.uuid().nullable(), next_batch: count, created: count, updated: count, skipped: count, blocked: count, tagged: count });

export async function importCheckpoint(input: z.input<typeof request>) {
  const parsed = request.safeParse(input);
  if (!parsed.success) return { error: "ci.badBatch" } as const;
  const p = parsed.data;
  const { org, user, canWrite, supabase } = await getOrgContext();
  if (!canWrite || org.id !== p.workspace || user.id !== p.actor) return { error: "ci.wrongWorkspace" } as const;
  const access = await supabase.rpc("can_write_org", { org: org.id });
  if (access.error || access.data !== true) return { error: "ci.wrongWorkspace" } as const;
  const client = createAdminClient();
  const scope = { p_org: org.id, p_actor: user.id, p_origin: p.origin };
  let reply;
  if (p.type === "open") {
    reply = await client.rpc("open_contact_import", { ...scope, p_hashes: p.hashes, p_blocks: p.blocks,
      p_label: p.label, p_source: p.source, p_restart: p.restart });
  } else {
    let value: unknown;
    try { value = JSON.parse(p.body); } catch { return { error: "ci.badBatch" } as const; }
    const decoded = batch.safeParse(value);
    if (!decoded.success || Buffer.byteLength(p.body) > BATCH_BYTES) return { error: "ci.badBatch" } as const;
    const part = decoded.data;
    const rows = part.kind === "block" ? part.rows.map(importEmail) : normalizeImportRows(part.rows).rows;
    if (rows.length !== part.rows.length || rows.some(row => typeof row === "string" ? !row : !importEmail(row.email))) {
      return { error: "ci.badBatch" } as const;
    }
    reply = await client.rpc("apply_contact_import", { ...scope, p_job: p.job, p_index: p.index,
      p_hash: createHash("sha256").update(p.body).digest("hex"), p_rows: rows,
      p_reason: part.kind === "block" ? (await getT())("ci.blockReason") : null });
    if (!reply.error) {
      revalidatePath("/app/contacts");
      if (part.kind === "block") revalidatePath("/app/suppression");
    }
  }
  if (reply.error?.code === "PT409") return { error: "ci.changed" } as const;
  const checked = progress.safeParse(reply.data);
  if (reply.error || !checked.success) return { error: "ci.interrupted" } as const;
  return { progress: checked.data } as const;
}
