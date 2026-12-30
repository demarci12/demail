import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/database.types";
import { openFor } from "@/lib/crypto/secretbox";
import { CrmError, createContact, createNote, searchContactsSince } from "./hubspot";
import { mapHubSpotContact, millis, replyNoteBody } from "./map";
type Admin = SupabaseClient<Database>;
type Connection = Database["public"]["Tables"]["crm_connections"]["Row"];
export type CrmTickResult = { claimed: number; pulled: number; created: number; pushed: number; resolved: number; skipped: number; failed: number };
const BUDGET_MS = 45_000;
const MAX_PAGES = 5;
const PUSH_BATCH = 25;
const PROVIDER = "hubspot" as const;
async function updateLink(admin: Admin, conn: Connection, contactId: string, externalId: string, remove: boolean) {
  const { data, error } = await admin.rpc("crm_update_link", {
    p_org: conn.organization_id, p_lease: lease(conn), p_contact: contactId, p_external: externalId, p_remove: remove,
  });
  if (error || !data) throw new Error("Could not update contact link");
}
async function pull(admin: Admin, conn: Connection, access: SyncAccess, result: CrmTickResult, deadline: number) {
  const org = conn.organization_id;
  const cursor = conn.pull_cursor ?? 0;
  let maxMs = cursor;
  let after = conn.pull_after ?? null;
  let pages = 0;
  do {
    const page = await searchContactsSince(access.token, cursor, after).catch(async error => {
      // A stale continuation can be discarded safely. Replay from the same
      // inclusive timestamp rather than skipping the rest of that millisecond.
      if (after && error instanceof CrmError && error.status === 400) {
        await save(admin, conn, { pull_after: null });
      }
      throw error;
    });
    pages++;
    const rows = page.results.flatMap(r => {
      const ms = millis(r.properties.lastmodifieddate);
      if (ms !== null && ms > maxMs) maxMs = ms;
      const m = mapHubSpotContact(r.properties);
      if (!m) return [];
      return [{ external_id: r.id, email: m.email, first_name: m.first_name, last_name: m.last_name,
        company: m.company, phone: m.phone, opted_out: m.optedOut }];
    });
    const { data: created, error } = await admin.rpc("crm_apply_contacts", {
      p_org: org, p_lease: lease(conn), p_portal: conn.portal_id, p_credential_at: access.revision, p_rows: rows,
    });
    if (error || created === null) throw new Error("Could not apply CRM contacts");
    result.pulled += rows.length;
    result.created += created;
    after = page.after;
  } while (after && pages < MAX_PAGES && Date.now() < deadline);
  // A continuation belongs to its exact search. When advancing the inclusive
  // lower bound, replay the boundary timestamp with a fresh search.
  const advanced = maxMs > cursor;
  const pullCursor = advanced ? maxMs : conn.pull_cursor;
  const pullAfter = advanced ? null : after;
  return { pullCursor, pullAfter, morePending: !!after };
}
// HubSpot answers 400, 404 or 422 when one record is invalid or gone, so retrying that message cannot help.
const rejected = (e: unknown) => e instanceof CrmError && (e.status === 400 || e.status === 404 || e.status === 422);
type PushContact = { id: string; email: string; first_name: string | null; last_name: string | null; company: string | null; phone: string | null };
type SyncAccess = { token: string; revision: string; check: () => Promise<void> };
async function noteForContact(admin: Admin, conn: Connection, access: SyncAccess, contact: PushContact, external: Map<string, string>, note: { timestamp: string; body: string }) {
  const { token, check } = access;
  const linked = external.get(contact.id);
  if (linked) {
    try {
      await check();
      await createNote(token, linked, note);
      return;
    } catch (e) {
      if (!rejected(e)) throw e;
    }
    // The linked HubSpot record refused the note: drop the link and find or create the contact by email once.
    await check();
    await updateLink(admin, conn, contact.id, linked, true);
    external.delete(contact.id);
  }
  await check();
  const externalId = await createContact(token, { email: contact.email, firstname: contact.first_name, lastname: contact.last_name, company: contact.company, phone: contact.phone });
  await check();
  await updateLink(admin, conn, contact.id, externalId, false);
  external.set(contact.id, externalId);
  await check();
  await createNote(token, externalId, note);
}
type PushMessage = { id: string; thread_id: string; from_email: string | null; subject: string | null; body_text: string | null; sent_at: string; created_at: string };
type PreparedNote = { contact: PushContact; note: { timestamp: string; body: string } };
// Builds the HubSpot note for each message whose thread still has a contact; push and retry share it.
async function prepareNotes(admin: Admin, org: string, rows: PushMessage[]) {
  const notes = new Map<string, PreparedNote>();
  const external = new Map<string, string>();
  if (rows.length === 0) return { notes, external };
  const { data: threads, error: threadError } = await admin.from("threads").select("id, contact_id, campaign_id, subject").eq("organization_id", org).in("id", [...new Set(rows.map((m) => m.thread_id))]);
  if (threadError || !threads) throw new Error("Could not read reply threads");
  const threadById = new Map(threads.map((t) => [t.id, t]));
  const contactIds = [...new Set(threads.map((t) => t.contact_id).filter((id): id is string => !!id))];
  const campaignIds = [...new Set(threads.map((t) => t.campaign_id).filter((id): id is string => !!id))];
  const [contactRead, campaignRead, linkRead] = await Promise.all([
    contactIds.length
      ? admin.from("contacts").select("id, email, first_name, last_name, company, phone").eq("organization_id", org).in("id", contactIds)
      : Promise.resolve({ error: null, data: [] as PushContact[] }),
    campaignIds.length
      ? admin.from("campaigns").select("id, name").eq("organization_id", org).in("id", campaignIds)
      : Promise.resolve({ error: null, data: [] as { id: string; name: string }[] }),
    contactIds.length
      ? admin.from("crm_contact_links").select("contact_id, external_id").eq("organization_id", org).eq("provider", PROVIDER).in("contact_id", contactIds)
      : Promise.resolve({ error: null, data: [] as { contact_id: string; external_id: string }[] }),
  ]);
  if (contactRead.error || campaignRead.error || linkRead.error || !contactRead.data || !campaignRead.data || !linkRead.data) {
    throw new Error("Could not prepare reply notes");
  }
  const { data: contacts } = contactRead;
  const { data: campaigns } = campaignRead;
  const { data: links } = linkRead;
  const contactById = new Map(contacts.map((c) => [c.id, c]));
  const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
  for (const l of links) external.set(l.contact_id, l.external_id);
  for (const m of rows) {
    const thread = threadById.get(m.thread_id);
    const contact = thread?.contact_id ? contactById.get(thread.contact_id) : undefined;
    if (!thread || !contact) continue;
    notes.set(m.id, {
      contact,
      note: {
        timestamp: m.sent_at,
        body: replyNoteBody({
          subject: m.subject ?? thread.subject,
          fromEmail: m.from_email,
          campaignName: thread.campaign_id ? (campaignName.get(thread.campaign_id) ?? null) : null,
          body: m.body_text,
        }),
      },
    });
  }
  return { notes, external };
}
const MESSAGE_COLUMNS = "id, thread_id, from_email, subject, body_text, sent_at, created_at";
function lease(conn: Connection) {
  if (!conn.lease_until) throw new Error("Missing CRM lease");
  return conn.lease_until;
}

// A late worker must not advance or release another worker's connection.
async function save(admin: Admin, conn: Connection, patch: Database["public"]["Tables"]["crm_connections"]["Update"]) {
  const { error, data } = await admin.from("crm_connections").update(patch)
    .eq("organization_id", conn.organization_id).eq("provider", PROVIDER)
    .eq("lease_until", lease(conn)).select("organization_id").maybeSingle();
  if (error || !data) throw new Error("CRM checkpoint unavailable");
}

async function push(admin: Admin, conn: Connection, access: SyncAccess, result: CrmTickResult, deadline: number) {
  const org = conn.organization_id;
  const { data: rows, error } = await admin.rpc("crm_reply_page", { p_org: org, p_lease: lease(conn) });
  if (error || !rows) throw new Error("Could not read replies");
  if (rows.length === 0) return { full: false };
  const { notes, external } = await prepareNotes(admin, org, rows);
  for (const m of rows) {
    if (Date.now() >= deadline) return { full: true };
    const prepared = notes.get(m.id);
    let refused = false;
    if (prepared) {
      try {
        await noteForContact(admin, conn, access, prepared.contact, external, prepared.note);
        result.pushed++;
      } catch (e) {
        // Auth, scope, rate and network errors still fail the tick; a rejected record is skipped and kept for a retry.
        if (!rejected(e)) throw e;
        refused = true;
      }
    }
    const { data: settled, error: checkpointError } = await admin.rpc("crm_settle_reply", {
      p_org: org, p_lease: lease(conn), p_message: m.id, p_rejected: refused,
    });
    if (checkpointError || !settled) throw new Error("Could not checkpoint reply");
    if (refused) result.skipped++;
  }
  return { full: rows.length === PUSH_BATCH };
}
// Re-pushes skipped replies an owner or admin asked to retry: added ones go away, refused ones wait for the next request.
async function retrySkipped(admin: Admin, conn: Connection, access: SyncAccess, result: CrmTickResult, deadline: number) {
  const org = conn.organization_id;
  const { data: skips, error } = await admin
    .from("crm_push_skips")
    .select("message_id, attempts")
    .eq("organization_id", org)
    .eq("provider", PROVIDER)
    .eq("retry_requested", true)
    .order("skipped_at")
    .limit(PUSH_BATCH);
  if (error) throw new Error("Could not read skipped replies");
  if (!skips || skips.length === 0) return;
  const { data: messages, error: messageError } = await admin
    .from("thread_messages")
    .select(MESSAGE_COLUMNS)
    .eq("organization_id", org)
    .eq("direction", "in").eq("kind", "reply")
    .in("id", skips.map((s) => s.message_id));
  if (messageError || !messages) throw new Error("Could not read skipped replies");
  const { notes, external } = await prepareNotes(admin, org, messages);
  const forget = async (messageId: string) => {
    const { error: deleteError } = await admin.from("crm_push_skips").delete().eq("organization_id", org).eq("provider", PROVIDER).eq("message_id", messageId);
    if (deleteError) throw new Error("Could not clear skipped reply");
  };
  for (const s of skips) {
    if (Date.now() >= deadline) return;
    const prepared = notes.get(s.message_id);
    // The message, its thread or its contact is gone, so there is nothing to push.
    if (!prepared) {
      await forget(s.message_id);
      continue;
    }
    try {
      await noteForContact(admin, conn, access, prepared.contact, external, prepared.note);
    } catch (e) {
      if (!rejected(e)) throw e;
      const { error: updateError } = await admin
        .from("crm_push_skips")
        .update({ attempts: s.attempts + 1, retry_requested: false, skipped_at: new Date().toISOString() })
        .eq("organization_id", org)
        .eq("provider", PROVIDER)
        .eq("message_id", s.message_id);
      if (updateError) throw new Error("Could not record skipped reply");
      result.skipped++;
      continue;
    }
    await forget(s.message_id);
    result.pushed++;
    result.resolved++;
  }
}
// Wait after the nth consecutive failure: 2, 4, 8 ... minutes, at most an hour.
export const crmBackoffMs = (n: number) => Math.min(60, 2 ** n) * 60_000;
// One CRM tick: claims due HubSpot connections, pulls changed contacts and pushes new replies as notes.
export async function runCrmTick(opts: { organizationId?: string } = {}): Promise<CrmTickResult> {
  const admin = createAdminClient();
  const deadline = Date.now() + BUDGET_MS;
  const result: CrmTickResult = { claimed: 0, pulled: 0, created: 0, pushed: 0, resolved: 0, skipped: 0, failed: 0 };
  const { data: claimed, error } = await admin.rpc("claim_due_crm_syncs", { batch: 5, p_org: opts.organizationId });
  if (error) throw new Error("claim_due_crm_syncs failed");
  const connections = claimed ?? [];
  result.claimed = connections.length;
  for (const conn of connections) {
    const org = conn.organization_id;
    if (Date.now() >= deadline) {
      await save(admin, conn, { lease_until: null }).catch(() => { result.failed++; });
      continue;
    }
    try {
      const { data: cred, error: credError } = await admin.from("crm_credentials").select("ciphertext, updated_at").eq("organization_id", org).eq("provider", PROVIDER).maybeSingle();
      if (credError || !cred) throw new Error("missing credentials");
      const token = openFor("crm-token", cred.ciphertext);
      const access = { token, revision: cred.updated_at, check: async () => {
        const { data, error } = await admin.rpc("crm_sync_allowed", {
          p_org: org, p_lease: lease(conn), p_portal: conn.portal_id, p_credential_at: cred.updated_at, p_push: true,
        });
        if (error || data !== true) throw new Error("CRM sync unavailable");
      } };
      let morePending = false;
      if (conn.pull_contacts) {
        const pulled = await pull(admin, conn, access, result, deadline);
        morePending = pulled.morePending;
        // Saved before push, so a push failure keeps this tick's pull progress.
        if (pulled.pullCursor !== conn.pull_cursor || pulled.pullAfter !== (conn.pull_after ?? null)) {
          await save(admin, conn, { pull_cursor: pulled.pullCursor, pull_after: pulled.pullAfter });
        }
      }
      // Retry is part of the push: with push off nothing is written to HubSpot, and Settings offers no Retry.
      if (conn.push_replies) await retrySkipped(admin, conn, access, result, deadline);
      const pushed = conn.push_replies ? await push(admin, conn, access, result, deadline) : { full: false };
      const now = Date.now();
      await save(admin, conn, {
        lease_until: null,
        last_synced_at: new Date(now).toISOString(),
        last_error: null,
        consecutive_errors: 0,
        next_sync_at: new Date(now + (morePending || pushed.full ? 1 : 15) * 60_000).toISOString(),
      });
    } catch (e) {
      result.failed++;
      const n = conn.consecutive_errors + 1;
      const code = e instanceof CrmError ? e.code : "error";
      console.error("crm sync failed", { organization: org, code });
      await save(admin, conn, {
        consecutive_errors: n,
        last_error: e instanceof CrmError ? e.message : "Sync failed, retrying",
        next_sync_at: new Date(Date.now() + crmBackoffMs(n)).toISOString(),
        lease_until: null,
      }).catch(() => console.error("crm cleanup failed", { organization: org }));
    }
  }
  return result;
}
