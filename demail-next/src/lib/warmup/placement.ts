import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { MailAuthError, getAccessToken } from "@/lib/mail/credentials";
import { findImap, rescueImap, type ImapQuery } from "./imap-placement";
type Admin = SupabaseClient<Database>;
type Target = { id: string; organization_id: string; provider: string };
export type Placement = "inbox" | "spam" | "other";
export type Found = { providerMessageId: string; providerThreadId: string | null; rfcMessageId?: string | null; placement: Placement };
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const GRAPH = "https://graph.microsoft.com/v1.0/me";
const TIMEOUT_MS = 20_000;
const folderIds = new Map<string, { inbox: string; junk: string }>();
// Calls a provider API with one forced token refresh on 401, then treats the credentials as revoked.
async function authed(admin: Admin, mailbox: Target, provider: "google" | "microsoft", url: string, init?: RequestInit): Promise<Response> {
  let token = await getAccessToken(admin, mailbox.id, mailbox.organization_id, provider);
  const call = () => fetch(url, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let res = await call();
  if (res.status === 401) {
    token = await getAccessToken(admin, mailbox.id, mailbox.organization_id, provider, true);
    res = await call();
    if (res.status === 401) throw new MailAuthError();
  }
  return res;
}
function gmailPlacement(labels: string[] = []): Placement {
  return labels.includes("SPAM") ? "spam" : labels.includes("INBOX") ? "inbox" : "other";
}
async function findGmail(admin: Admin, mailbox: Target, rfcMessageId: string): Promise<Found | null> {
  const id = rfcMessageId.replace(/^<|>$/g, "");
  const list = await authed(admin, mailbox, "google", `${GMAIL}/messages?q=${encodeURIComponent(`rfc822msgid:${id}`)}&includeSpamTrash=true&maxResults=1`);
  if (!list.ok) throw new Error(`Gmail search returned HTTP ${list.status}`);
  const found = ((await list.json()) as { messages?: { id: string }[] }).messages?.[0];
  if (!found) return null;
  const res = await authed(admin, mailbox, "google", `${GMAIL}/messages/${encodeURIComponent(found.id)}?format=minimal`);
  if (!res.ok) throw new Error(`Gmail read returned HTTP ${res.status}`);
  const msg = (await res.json()) as { id: string; threadId?: string; labelIds?: string[] };
  return { providerMessageId: msg.id, providerThreadId: msg.threadId ?? null, placement: gmailPlacement(msg.labelIds) };
}
async function folders(admin: Admin, mailbox: Target) {
  const cached = folderIds.get(mailbox.id);
  if (cached) return cached;
  const get = async (name: string) => {
    const res = await authed(admin, mailbox, "microsoft", `${GRAPH}/mailFolders/${name}?$select=id`);
    if (!res.ok) throw new Error(`Microsoft Graph folder lookup returned HTTP ${res.status}`);
    return ((await res.json()) as { id: string }).id;
  };
  const value = { inbox: await get("inbox"), junk: await get("junkemail") };
  folderIds.set(mailbox.id, value);
  return value;
}
type GraphHit = { id: string; conversationId?: string; parentFolderId?: string };
async function graphPlacement(admin: Admin, mailbox: Target, msg: GraphHit): Promise<Placement> {
  const { inbox, junk } = await folders(admin, mailbox);
  return msg.parentFolderId === junk ? "spam" : msg.parentFolderId === inbox ? "inbox" : "other";
}
async function findGraph(admin: Admin, mailbox: Target, rfcMessageId: string): Promise<Found | null> {
  const filter = encodeURIComponent(`internetMessageId eq '${rfcMessageId.replace(/'/g, "''")}'`);
  const res = await authed(admin, mailbox, "microsoft", `${GRAPH}/messages?$filter=${filter}&$select=id,conversationId,parentFolderId&$top=1`);
  if (!res.ok) throw new Error(`Microsoft Graph search returned HTTP ${res.status}`);
  const msg = ((await res.json()) as { value?: GraphHit[] }).value?.[0];
  if (!msg) return null;
  return { providerMessageId: msg.id, providerThreadId: msg.conversationId ?? null, placement: await graphPlacement(admin, mailbox, msg) };
}
// Looks for the message in the recipient mailbox; null while it has not arrived. IMAP reads the inbox and the spam folder and needs the hint.
export async function findInRecipient(admin: Admin, recipient: Target, rfcMessageId: string, hint?: Omit<ImapQuery, "rfcMessageId">): Promise<Found | null> {
  if (recipient.provider === "smtp") return hint ? findImap(admin, recipient, { rfcMessageId, ...hint }) : null;
  if (recipient.provider === "google") return findGmail(admin, recipient, rfcMessageId);
  if (recipient.provider === "microsoft") return findGraph(admin, recipient, rfcMessageId);
  return null;
}
// Finds a message by its X-Demail-Ref header among recent mail from one sender, for when the provider rewrote the Message-ID.
export async function findByRef(admin: Admin, recipient: Target, sender: string, ref: string, since: Date): Promise<Found | null> {
  if (recipient.provider === "google") {
    const q = `from:${sender} after:${Math.floor(since.getTime() / 1000)}`;
    const list = await authed(admin, recipient, "google", `${GMAIL}/messages?q=${encodeURIComponent(q)}&includeSpamTrash=true&maxResults=10`);
    if (!list.ok) throw new Error(`Gmail search returned HTTP ${list.status}`);
    for (const { id } of ((await list.json()) as { messages?: { id: string }[] }).messages ?? []) {
      const res = await authed(admin, recipient, "google", `${GMAIL}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=X-Demail-Ref&metadataHeaders=Message-ID`);
      if (!res.ok) continue;
      const msg = (await res.json()) as { id: string; threadId?: string; labelIds?: string[]; payload?: { headers?: { name: string; value: string }[] } };
      if (msg.payload?.headers?.some((h) => h.name.toLowerCase() === "x-demail-ref" && h.value.trim() === ref)) {
        return {
          providerMessageId: msg.id,
          providerThreadId: msg.threadId ?? null,
          rfcMessageId: msg.payload.headers.find((h) => h.name.toLowerCase() === "message-id")?.value.trim() ?? null,
          placement: gmailPlacement(msg.labelIds),
        };
      }
    }
    return null;
  }
  if (recipient.provider !== "microsoft") return null;
  const filter = encodeURIComponent(`receivedDateTime ge ${since.toISOString()} and from/emailAddress/address eq '${sender.replace(/'/g, "''")}'`);
  const res = await authed(admin, recipient, "microsoft", `${GRAPH}/messages?$filter=${filter}&$select=id,conversationId,parentFolderId,internetMessageId,internetMessageHeaders&$top=25`);
  if (!res.ok) throw new Error(`Microsoft Graph search returned HTTP ${res.status}`);
  const found = ((await res.json()) as { value?: (GraphHit & { internetMessageId?: string; internetMessageHeaders?: { name: string; value: string }[] })[] }).value ?? [];
  const msg = found.find((m) => m.internetMessageHeaders?.some((h) => h.name.toLowerCase() === "x-demail-ref" && h.value.trim() === ref));
  return msg ? { providerMessageId: msg.id, providerThreadId: msg.conversationId ?? null, rfcMessageId: msg.internetMessageId ?? null, placement: await graphPlacement(admin, recipient, msg) } : null;
}
// Microsoft and IMAP only: Gmail would need the gmail.modify scope, which Demail does not request. Returns the moved message id.
export async function rescueFromSpam(admin: Admin, recipient: Target, providerMessageId: string): Promise<string | null> {
  if (recipient.provider === "smtp") return rescueImap(admin, recipient, providerMessageId);
  if (recipient.provider !== "microsoft") return null;
  const res = await authed(admin, recipient, "microsoft", `${GRAPH}/messages/${encodeURIComponent(providerMessageId)}/move`, {
    method: "POST",
    body: JSON.stringify({ destinationId: "inbox" }),
  });
  if (!res.ok) return null;
  return ((await res.json()) as { id?: string }).id ?? providerMessageId;
}
