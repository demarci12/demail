import "server-only";
import { mailEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { MailAuthError } from "@/lib/mail/credentials";
import { syncGmail } from "./gmail";
import { syncGraph } from "./graph";
import { syncImap } from "./imap";
import { SyncError } from "./types";
import { ingest } from "./ingest";
import { recordPlacements } from "@/lib/placement/record";

export type SyncTickResult = { claimed: number; synced: number; stored: number; replies: number; bounces: number; failed: number };

const BUDGET_MS = 45_000;
const HOT_MS = 60_000;
const IDLE_MS = 10 * 60_000;

// One sync tick: claims due mailboxes and reads new matching mail, within a wall-clock budget.
export async function runSyncTick(opts: { organizationId?: string; viaPoller?: boolean } = {}): Promise<SyncTickResult> {
  const env = mailEnv();
  const admin = createAdminClient();
  const started = Date.now();
  const result: SyncTickResult = { claimed: 0, synced: 0, stored: 0, replies: 0, bounces: 0, failed: 0 };
  await admin.rpc("refresh_sync_hotness");
  const { data: claimed, error } = await admin.rpc("claim_due_mailbox_syncs", { batch: env.SYNC_BATCH_SIZE, p_org: opts.organizationId });
  if (error) throw new Error(`claim_due_mailbox_syncs failed: ${error.message}`);
  const states = claimed ?? [];
  result.claimed = states.length;
  for (const state of states) {
    // Unprocessed leases expire on their own after five minutes.
    if (Date.now() - started > BUDGET_MS) break;
    const { data: mailbox } = await admin.from("mailboxes").select("*").eq("id", state.mailbox_id).eq("organization_id", state.organization_id).maybeSingle();
    if (!mailbox || mailbox.status !== "active") continue;
    // With IMAP_TICK_FETCH=false only the poller reads IMAP mailboxes; its lease simply lapses here.
    if (mailbox.provider === "smtp" && !env.IMAP_TICK_FETCH && !opts.viaPoller) {
      await admin.from("mailbox_sync_state").update({ next_sync_at: new Date(Date.now() + 60 * 60_000).toISOString() }).eq("mailbox_id", state.mailbox_id).eq("organization_id", state.organization_id).eq("next_sync_at", state.next_sync_at);
      continue;
    }
    try {
      const sync = mailbox.provider === "google" ? syncGmail : mailbox.provider === "smtp" ? syncImap : syncGraph;
      const out = await sync(admin, mailbox, state.cursor, env.SYNC_MESSAGES_PER_MAILBOX);
      for (const m of out.messages) {
        const kind = await ingest(admin, mailbox, m);
        if (!kind) continue;
        result.stored++;
        if (kind === "reply") result.replies++;
        if (kind === "bounce") result.bounces++;
      }
      await recordPlacements(admin, mailbox, out.messages);
      const { data: saved, error: cursorError } = await admin.rpc("finish_mailbox_sync", {
        p_org: state.organization_id, p_mailbox: state.mailbox_id, p_lease: state.next_sync_at,
        p_next: new Date(Date.now() + (state.hot ? HOT_MS : IDLE_MS)).toISOString(), p_cursor: out.cursor,
      });
      if (cursorError) throw new SyncError("Could not save mailbox sync progress");
      if (saved) result.synced++;
    } catch (e) {
      result.failed++;
      // The mailbox is already disconnected and is not claimed again until it is reconnected.
      if (e instanceof MailAuthError) continue;
      const n = state.consecutive_errors + 1;
      await admin.rpc("finish_mailbox_sync", {
        p_org: state.organization_id, p_mailbox: state.mailbox_id, p_lease: state.next_sync_at,
        p_next: new Date(Date.now() + Math.min(60, 2 ** n) * 60_000).toISOString(),
        p_error: e instanceof SyncError ? e.message : "Sync failed, retrying",
      });
      console.error("mailbox sync failed", { mailbox: mailbox.id, reason: e instanceof SyncError ? e.message : e instanceof Error ? e.name : "unknown" });
    }
  }
  return result;
}
