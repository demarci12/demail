import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { MailAuthError } from "@/lib/mail/credentials";
import { ImapClient, ImapError } from "@/lib/mail/imap/client";
import { newestUids, parseCursor, planFolder, serializeCursor, takeUids } from "@/lib/mail/imap/cursor";
import { toInbound } from "@/lib/mail/imap/inbound";
import { pickSpamFolder } from "@/lib/mail/imap/parse";
import { loadServers } from "@/lib/mail/smtp/config";
import { resolvePublicHost } from "@/lib/mail/smtp/hosts";
import { SyncError, type Inbound, type SyncMailbox, type SyncResult } from "./types";

const TOTAL_MS = 25_000;
const LOOKBACK_DAYS = 2;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const sinceDate = (d: Date) => `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;

// One short IMAP session: INBOX and the spam folder, UID based, at most `limit` messages in total, under TOTAL_MS.
export async function syncImap(admin: SupabaseClient<Database>, mailbox: SyncMailbox, cursor: string | null, limit: number): Promise<SyncResult> {
  const servers = await loadServers(admin, mailbox.id, mailbox.organization_id);
  if (!servers.imap) return { messages: [], cursor: cursor ?? "" };
  const imap = servers.imap;
  const deadline = Date.now() + TOTAL_MS;
  let client: ImapClient | null = null;
  try {
    const ip = await resolvePublicHost(imap.host).catch(() => {
      throw new SyncError("The IMAP server address is not allowed");
    });
    client = await ImapClient.connect({ ip, host: imap.host, port: imap.port, security: imap.security, timeoutMs: 10_000 });
    await client.login(imap.username, imap.password);
    const folders = ["INBOX"];
    const spam = pickSpamFolder(await client.list(), servers.spamFolder);
    if (spam && spam !== "INBOX") folders.push(spam);
    const state = parseCursor(cursor);
    const messages: Inbound[] = [];
    let left = limit;
    for (const folder of folders) {
      if (left <= 0 || Date.now() > deadline) break;
      const sel = await client.select(folder);
      const plan = planFolder(state.f[folder], sel.uidValidity, sel.uidNext);
      let uids: number[] = [];
      let next = plan.cursor;
      if (plan.mode === "since") {
        const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
        uids = newestUids(await client.searchUids(`SINCE ${sinceDate(since)}`), left);
      } else if (plan.mode === "range") {
        uids = takeUids(await client.searchUids(`UID ${plan.from}:*`), plan.cursor.uid, left).uids;
      }
      let done = 0;
      for (let i = 0; i < uids.length && Date.now() < deadline; i += 10) {
        const batch = uids.slice(i, i + 10);
        for (const f of await client.fetchMessages(batch)) {
          const m = toInbound(folder, sel.uidValidity, f);
          if (m) messages.push(m);
        }
        done = i + batch.length;
      }
      // The cursor only moves past UIDs that were read, so a run cut short by the time limit resumes next tick.
      if (plan.mode === "range" && done > 0) next = { validity: sel.uidValidity, uid: uids[done - 1] };
      left -= done;
      state.f[folder] = next;
    }
    return { messages, cursor: serializeCursor(state) };
  } catch (e) {
    if (e instanceof ImapError && e.kind === "auth") {
      await admin.from("mailboxes").update({ status: "disconnected", last_error: "The IMAP server refused the sign-in. Reconnect this mailbox." }).eq("id", mailbox.id).eq("organization_id", mailbox.organization_id);
      throw new MailAuthError();
    }
    if (e instanceof MailAuthError || e instanceof SyncError) throw e;
    throw new SyncError(e instanceof ImapError ? e.message : "Could not read the IMAP mailbox");
  } finally {
    client?.close();
  }
}
