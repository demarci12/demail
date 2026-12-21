import "server-only";
import { after } from "next/server";
import { AiError } from "@/lib/ai/provider";
import { resolveAi } from "@/lib/ai/run";
import { recordAudit } from "@/lib/audit";
import type { MessageKey } from "@/lib/i18n";
import { getLocale } from "@/lib/i18n/server";
import type { getOrgContext } from "@/lib/org";
import { createAdminClient } from "@/lib/supabase/admin";
import { runResearchTick } from "./run";

type Outcome = { ok: boolean; key: MessageKey; vars?: Record<string, number> };

// Queues contacts for research under the caller's own rights and starts the first ones right away; the cron lane does the rest.
export async function queueResearch(ctx: Awaited<ReturnType<typeof getOrgContext>>, ids: string[], again: boolean): Promise<Outcome> {
  const { supabase, org, user, canWrite } = ctx;
  if (!canWrite) return { ok: false, key: "rs.errWrite" };
  try {
    await resolveAi(createAdminClient(), org.id);
  } catch (e) {
    const code = e instanceof AiError ? e.code : "";
    return { ok: false, key: code === "off" ? "rs.r.off" : code === "no_key" ? "rs.r.no_key" : "rs.errQueue" };
  }
  const { data, error } = await supabase.rpc("queue_contact_research", { p_org: org.id, p_contacts: ids, p_language: await getLocale(), p_again: again });
  if (error) return { ok: false, key: error.code === "42501" ? "rs.errWrite" : error.code === "PGRST202" ? "rs.migration" : "rs.errQueue" };
  const { queued = 0, skipped = 0, over_limit: over = 0 } = data?.[0] ?? {};
  if (queued === 0) return over > 0 ? { ok: false, key: "rs.errCap" } : { ok: true, key: "rs.noneNew" };
  await recordAudit({ orgId: org.id, actor: user.id, action: "contact.researched", targetType: "contact", targetId: ids.length === 1 ? ids[0] : undefined, metadata: { contacts: queued } });
  after(async () => {
    try {
      await runResearchTick(ids.length === 1 ? ids[0] : undefined);
    } catch {
      console.error("contact research kick failed");
    }
  });
  if (over > 0) return { ok: true, key: "rs.queuedSome", vars: { n: queued, over } };
  return { ok: true, key: skipped > 0 ? "rs.queuedSkipped" : "rs.queued", vars: { n: queued, skipped } };
}
