import "server-only";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanMetadata, ipPrefix } from "@/lib/audit-meta";

export type AuditEvent = {
  orgId: string;
  actor: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
};

// Writes through the service role, the only role that may insert. A failure is logged and never blocks the action itself.
export async function recordAudit(e: AuditEvent): Promise<void> {
  try {
    const h = await headers();
    const { error } = await createAdminClient().from("audit_events").insert({
      organization_id: e.orgId,
      actor: e.actor,
      action: e.action,
      target_type: e.targetType ?? null,
      target_id: e.targetId ?? null,
      metadata: cleanMetadata(e.metadata),
      ip_prefix: ipPrefix(h.get("x-forwarded-for") ?? h.get("x-real-ip")),
    });
    if (error) console.error("audit write failed", error.code);
  } catch (err) {
    console.error("audit write failed", err instanceof Error ? err.name : "unknown");
  }
}
