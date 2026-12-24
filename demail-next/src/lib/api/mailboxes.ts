import { campaignSenderAvailable, healthPaused } from "@/lib/send/provider-policy";
import { dbFail } from "./handler";
import { afterCursorFilter, decodeCursor, pageOf } from "./pagination";
import { MAILBOX_COLUMNS } from "./schemas";
import type { ScopedDb } from "./scope";

export async function listMailboxes(db: ScopedDb, limit: number, cursor?: string) {
  let query = db.select("mailboxes", MAILBOX_COLUMNS + ", mailbox_servers(smtp_host), mailbox_health(band)").order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  const rows = (data ?? []) as unknown as { created_at: string; id: string; status: string; mailbox_servers: unknown; mailbox_health: unknown }[];
  return pageOf(rows.map(({ mailbox_servers, mailbox_health, ...mailbox }) => ({
    ...mailbox,
    campaign_sender_available: campaignSenderAvailable({ ...mailbox, mailbox_servers, mailbox_health }),
    campaign_health_paused: healthPaused(mailbox_health),
  })), limit);
}
