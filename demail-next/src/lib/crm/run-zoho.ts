import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/database.types";
import { openFor, sealFor } from "@/lib/crypto/secretbox";
import { ZohoError, checkToken, createNote, refreshAccessToken, searchContactsSince, upsertContact, type ZohoContact } from "./zoho";
import { fillBlanks, millis, replyNoteBody } from "./map";

type Admin = SupabaseClient<Database>;
type Connection = Database["public"]["Tables"]["crm_connections"]["Row"];
type CrmTickResult = { claimed: number; pulled: number; created: number; pushed: number; resolved: number; skipped: number; failed: number };

const PROVIDER = "zoho" as const;
const BUDGET_MS = 45_000;
const MAX_PAGES = 5;
const PUSH_BATCH = 25;
const literal = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

async function findContact(admin: Admin, org: string, email: string) {
  const { data } = await admin.from("contacts").select("id, first_name, last_name, company, phone, subscribed").eq("organization_id", org).ilike("email", literal(email)).limit(1).maybeSingle();
  return data;
}

async function linkContact(admin: Admin, org: string, contactId: string, externalId: string) {
  const { error } = await admin
    .from("crm_contact_links")
    .upsert({ organization_id: org, provider: PROVIDER, contact_id: contactId, external_id: externalId, synced_at: new Date().toISOString() }, { onConflict: "contact_id,provider" });
  if (error && error.code !== "23505") throw new Error("Could not store contact link");
}

function mapContact(c: ZohoContact): { email: string | null; firstName: string | null; lastName: string | null; company: string | null; phone: string | null; modifiedMs: number | null } {
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const email = (c.Email ?? "").trim().toLowerCase();
  return {
    email: email && EMAIL.test(email) && email.length <= 320 ? email : null,
    firstName: c.First_Name ? c.First_Name.slice(0, 200) : null,
    lastName: c.Last_Name ? c.Last_Name.slice(0, 200) : null,
    company: c.Account_Name?.name ? c.Account_Name.name.slice(0, 200) : null,
    phone: c.Phone ? c.Phone.slice(0, 60) : null,
    modifiedMs: millis(c.Modified_Time),
  };
}

// Sealed value stores JSON: { accessToken, refreshToken, apiDomain }.
function parseToken(ciphertext: string): { accessToken: string; refreshToken: string; apiDomain: string } {
  const raw = openFor("crm-token", ciphertext);
  return JSON.parse(raw) as { accessToken: string; refreshToken: string; apiDomain: string };
}

export const crmBackoffMs = (n: number) => Math.min(60, 2 ** n) * 60_000;

export async function runZohoTick(opts: { organizationId?: string } = {}): Promise<CrmTickResult> {
  const admin = createAdminClient();
  const deadline = Date.now() + BUDGET_MS;
  const result: CrmTickResult = { claimed: 0, pulled: 0, created: 0, pushed: 0, resolved: 0, skipped: 0, failed: 0 };
  const { data: claimed, error } = await admin.rpc("claim_due_crm_syncs", { batch: 5, p_org: opts.organizationId });
  if (error) throw new Error("claim_due_crm_syncs failed");
  const connections = (claimed ?? []).filter((c) => c.provider === PROVIDER);
  result.claimed = connections.length;

  for (const conn of connections) {
    const org = conn.organization_id;
    if (Date.now() >= deadline) {
      await admin.from("crm_connections").update({ lease_until: null }).eq("organization_id", org).eq("provider", PROVIDER);
      continue;
    }
    try {
      const { data: cred } = await admin.from("crm_credentials").select("ciphertext").eq("organization_id", org).eq("provider", PROVIDER).maybeSingle();
      if (!cred) throw new Error("missing credentials");
      let tokens = parseToken(cred.ciphertext);
      // Validate / refresh.
      try {
        await checkToken(tokens.accessToken, tokens.apiDomain);
      } catch (e) {
        if (!(e instanceof ZohoError) || e.code !== "auth") throw e;
        const refreshed = await refreshAccessToken(tokens.refreshToken);
        tokens = { ...tokens, ...refreshed };
        const { error: credError } = await admin.from("crm_credentials").update({ ciphertext: sealFor("crm-token", JSON.stringify(tokens)) }).eq("organization_id", org).eq("provider", PROVIDER);
        if (credError) throw new Error("Could not update Zoho token");
      }

      let morePending = false;
      if (conn.pull_contacts) {
        const sinceMs = conn.pull_cursor ?? 0;
        const sinceIso = new Date(sinceMs).toISOString();
        let page = 1;
        let pages = 0;
        let maxMs = sinceMs;
        do {
          const result2 = await searchContactsSince(tokens.accessToken, tokens.apiDomain, sinceIso, page);
          pages++;
          for (const c of result2.contacts) {
            const m = mapContact(c);
            if (!m.email) continue;
            result.pulled++;
            if (m.modifiedMs !== null && m.modifiedMs > maxMs) maxMs = m.modifiedMs;
            let contact = await findContact(admin, org, m.email);
            let created = false;
            if (!contact) {
              const { data, error: ie } = await admin
                .from("contacts")
                .insert({ organization_id: org, email: m.email, first_name: m.firstName, last_name: m.lastName, company: m.company, phone: m.phone })
                .select("id, first_name, last_name, company, phone, subscribed")
                .single();
              if (ie && ie.code !== "23505") throw new Error("Could not create contact");
              if (data) {
                contact = data;
                created = true;
                result.created++;
                if (conn.label_id) {
                  const { error: le } = await admin.from("contact_labels").insert({ organization_id: org, contact_id: data.id, label_id: conn.label_id });
                  if (le && le.code !== "23505") throw new Error("Could not label contact");
                }
              } else {
                contact = await findContact(admin, org, m.email);
              }
            }
            if (!contact) continue;
            if (!created) {
              const patch = fillBlanks(contact, { first_name: m.firstName, last_name: m.lastName, company: m.company, phone: m.phone });
              if (Object.keys(patch).length > 0) {
                await admin.from("contacts").update(patch).eq("id", contact.id).eq("organization_id", org);
              }
            }
            await linkContact(admin, org, contact.id, c.id);
          }
          morePending = result2.hasMore;
          page++;
        } while (morePending && pages < MAX_PAGES && Date.now() < deadline);
        if (maxMs > sinceMs) {
          await admin.from("crm_connections").update({ pull_cursor: maxMs }).eq("organization_id", org).eq("provider", PROVIDER);
        }
      }

      let pushFull = false;
      if (conn.push_replies) {
        const { data: messages, error: me } = await admin
          .from("thread_messages")
          .select("id, thread_id, from_email, subject, body_text, sent_at, created_at")
          .eq("organization_id", org)
          .eq("direction", "in")
          .eq("kind", "reply")
          .gt("created_at", conn.push_cursor)
          .order("created_at")
          .limit(PUSH_BATCH);
        if (me) throw new Error("Could not read replies");
        const rows = messages ?? [];
        if (rows.length > 0) {
          const { data: threads } = await admin.from("threads").select("id, contact_id, campaign_id, subject").eq("organization_id", org).in("id", [...new Set(rows.map((m) => m.thread_id))]);
          const threadById = new Map((threads ?? []).map((t) => [t.id, t]));
          const contactIds = [...new Set((threads ?? []).map((t) => t.contact_id).filter((id): id is string => !!id))];
          const campaignIds = [...new Set((threads ?? []).map((t) => t.campaign_id).filter((id): id is string => !!id))];
          const [{ data: contacts }, { data: campaigns }, { data: links }] = await Promise.all([
            contactIds.length ? admin.from("contacts").select("id, email, first_name, last_name, company, phone").eq("organization_id", org).in("id", contactIds) : Promise.resolve({ data: [] as { id: string; email: string; first_name: string | null; last_name: string | null; company: string | null; phone: string | null }[] }),
            campaignIds.length ? admin.from("campaigns").select("id, name").eq("organization_id", org).in("id", campaignIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
            contactIds.length ? admin.from("crm_contact_links").select("contact_id, external_id").eq("organization_id", org).eq("provider", PROVIDER).in("contact_id", contactIds) : Promise.resolve({ data: [] as { contact_id: string; external_id: string }[] }),
          ]);
          const contactById = new Map((contacts ?? []).map((c) => [c.id, c]));
          const campaignName = new Map((campaigns ?? []).map((c) => [c.id, c.name]));
          const external = new Map((links ?? []).map((l) => [l.contact_id, l.external_id]));
          for (const m of rows) {
            if (Date.now() >= deadline) { pushFull = true; break; }
            const thread = threadById.get(m.thread_id);
            const contact = thread?.contact_id ? contactById.get(thread.contact_id) : undefined;
            if (!thread || !contact) {
              await admin.from("crm_connections").update({ push_cursor: m.created_at }).eq("organization_id", org).eq("provider", PROVIDER);
              continue;
            }
            const noteBody = replyNoteBody({ subject: m.subject ?? thread.subject, fromEmail: m.from_email, campaignName: thread.campaign_id ? (campaignName.get(thread.campaign_id) ?? null) : null, body: m.body_text });
            let zohoId = external.get(contact.id) ?? null;
            try {
              if (!zohoId) {
                zohoId = await upsertContact(tokens.accessToken, tokens.apiDomain, { email: contact.email, firstName: contact.first_name, lastName: contact.last_name, phone: contact.phone });
                await linkContact(admin, org, contact.id, zohoId);
                external.set(contact.id, zohoId);
              }
              await createNote(tokens.accessToken, tokens.apiDomain, zohoId, { body: noteBody });
              result.pushed++;
            } catch (e) {
              if (!(e instanceof ZohoError) || (e.status !== 400 && e.status !== 404 && e.status !== 422)) throw e;
              result.skipped++;
              await admin.from("crm_push_skips").upsert(
                { organization_id: org, provider: PROVIDER, message_id: m.id, skipped_at: new Date().toISOString(), attempts: 1, retry_requested: false },
                { onConflict: "message_id,provider" },
              );
              console.error("zoho note skipped", { organization: org, message: m.id });
            }
            await admin.from("crm_connections").update({ push_cursor: m.created_at }).eq("organization_id", org).eq("provider", PROVIDER);
          }
          pushFull = rows.length === PUSH_BATCH;
        }
      }

      const now = Date.now();
      await admin.from("crm_connections").update({
        lease_until: null,
        last_synced_at: new Date(now).toISOString(),
        last_error: null,
        consecutive_errors: 0,
        next_sync_at: new Date(now + (morePending || pushFull ? 1 : 15) * 60_000).toISOString(),
      }).eq("organization_id", org).eq("provider", PROVIDER);
    } catch (e) {
      result.failed++;
      const n = conn.consecutive_errors + 1;
      const code = e instanceof ZohoError ? e.code : "error";
      console.error("zoho sync failed", { organization: org, code });
      await admin.from("crm_connections").update({
        consecutive_errors: n,
        last_error: e instanceof ZohoError ? e.message : "Sync failed, retrying",
        next_sync_at: new Date(Date.now() + crmBackoffMs(n)).toISOString(),
        lease_until: null,
      }).eq("organization_id", org).eq("provider", PROVIDER);
    }
  }
  return result;
}
