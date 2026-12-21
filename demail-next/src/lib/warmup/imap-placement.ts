import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ImapClient, ImapError, quote } from "@/lib/mail/imap/client";
import { pickSpamFolder } from "@/lib/mail/imap/parse";
import { loadServers, type StoredServers } from "@/lib/mail/smtp/config";
import { resolvePublicHost } from "@/lib/mail/smtp/hosts";
import { splitReferences } from "@/lib/sync/types";
import type { Found } from "./placement";
type Admin = SupabaseClient<Database>;
type Target = { id: string; organization_id: string };
export type ImapQuery = { rfcMessageId: string; ref: string; sender: string; since: Date };
// One warmup lookup or move never holds a tick longer than this, however slowly the server drips.
export const IMAP_SESSION_MS = 10_000;
const COMMAND_MS = 6_000;
const NEWEST = 25;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const imapDate = (d: Date) => `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
const clean = (s: string) => s.replace(/[\r\n\0]/g, "").trim();

async function session<T>(admin: Admin, mailbox: Target, work: (client: ImapClient, servers: StoredServers) => Promise<T>): Promise<T> {
  const servers = await loadServers(admin, mailbox.id, mailbox.organization_id);
  const imap = servers.imap;
  if (!imap) throw new ImapError("The mailbox has no IMAP server", "protocol");
  const held: { client: ImapClient | null; over: boolean } = { client: null, over: false };
  const run = async () => {
    const ip = await resolvePublicHost(imap.host);
    const client = await ImapClient.connect({ ip, host: imap.host, port: imap.port, security: imap.security, timeoutMs: COMMAND_MS });
    held.client = client;
    if (held.over) {
      client.close();
      throw new ImapError("The IMAP server did not answer in time", "network");
    }
    await client.login(imap.username, imap.password);
    return work(client, servers);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      held.over = true;
      reject(new ImapError("The IMAP server did not answer in time", "network"));
    }, IMAP_SESSION_MS);
  });
  const running = run();
  running.catch(() => undefined);
  try {
    return await Promise.race([running, limit]);
  } finally {
    clearTimeout(timer);
    held.client?.close();
  }
}

type Reader = Pick<ImapClient, "list" | "select" | "searchUids" | "fetchIds">;

// Looks in the inbox, then the spam folder. Every hit is confirmed on its own headers, so a loose server search cannot mislead.
export async function locateMessage(client: Reader, spamFolder: string | null, q: ImapQuery): Promise<Found | null> {
  const id = clean(q.rfcMessageId);
  const ref = clean(q.ref);
  const spam = pickSpamFolder(await client.list(), spamFolder);
  const folders = spam && spam !== "INBOX" ? ["INBOX", spam] : ["INBOX"];
  // The dated search comes last, for servers that refuse or do not index a header search.
  const forms = [`HEADER Message-ID ${quote(id)}`, `HEADER X-Demail-Ref ${quote(ref)}`, `SINCE ${imapDate(q.since)} FROM ${quote(clean(q.sender))}`];
  for (const folder of folders) {
    const selected = await client.select(folder);
    if (selected.exists === 0) continue;
    for (const form of forms) {
      let hits;
      try {
        const uids = (await client.searchUids(form)).sort((a, b) => b - a).slice(0, NEWEST);
        hits = await client.fetchIds(uids);
      } catch (e) {
        if (e instanceof ImapError && e.kind === "protocol") continue;
        throw e;
      }
      const hit = hits.find((h) => h.messageId === id) ?? hits.find((h) => h.ref === ref);
      if (!hit) continue;
      return {
        providerMessageId: `${folder}:${selected.uidValidity}:${hit.uid}`,
        providerThreadId: splitReferences(hit.references)[0] ?? hit.messageId ?? id,
        rfcMessageId: hit.messageId,
        placement: folder === "INBOX" ? "inbox" : "spam",
      };
    }
  }
  return null;
}

type Mover = Pick<ImapClient, "capability" | "selectForChange" | "moveUid">;

// Moves one message out of the spam folder. Null when the folder was rebuilt since, because the UID then names other mail.
export async function moveToInbox(client: Mover, providerMessageId: string): Promise<string | null> {
  const m = /^(.+):(\d+):(\d+)$/s.exec(providerMessageId);
  if (!m || m[1] === "INBOX") return null;
  await client.capability();
  const selected = await client.selectForChange(m[1]);
  if (selected.uidValidity !== Number(m[2])) return null;
  const moved = await client.moveUid(Number(m[3]), "INBOX");
  return moved ? `INBOX:${moved.uidValidity}:${moved.uid}` : providerMessageId;
}

export const findImap = (admin: Admin, recipient: Target, q: ImapQuery) => session(admin, recipient, (client, servers) => locateMessage(client, servers.spamFolder, q));
export const rescueImap = (admin: Admin, recipient: Target, providerMessageId: string) => session(admin, recipient, (client) => moveToInbox(client, providerMessageId));
