import { supportsCampaigns } from "@/lib/send/provider-policy";
import { dbFail } from "./handler";
import { afterCursorFilter, decodeCursor, pageOf } from "./pagination";
import { MAILBOX_COLUMNS } from "./schemas";
import type { ScopedDb } from "./scope";

export async function listMailboxes(db: ScopedDb, limit: number, cursor?: string) {
  let query = db.select("mailboxes", MAILBOX_COLUMNS + ", mailbox_servers(smtp_host)").order("created_at").order("id").limit(limit + 1);
  if (cursor) query = query.or(afterCursorFilter(decodeCursor(cursor)));
  const { data, error } = await query;
  if (error) dbFail(error);
  const rows = (data ?? []) as unknown as { created_at: string; id: string; status: string; mailbox_servers: unknown }[];
  return pageOf(rows.map(({ mailbox_servers, ...mailbox }) => ({
    ...mailbox,
    campaign_sender_available: mailbox.status === "active" && supportsCampaigns({ ...mailbox, mailbox_servers }),
  })), limit);
}
