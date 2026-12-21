import "server-only";
import { aiCall, resolveAi } from "@/lib/ai/run";
import { AiError, type AiMessage } from "@/lib/ai/provider";
import type { Database } from "@/lib/database.types";
import { readSite, type SiteFetch } from "@/lib/leads/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { pageText, readFindings, siteCandidates, type ResearchPage } from "./check";
import { researchMessages } from "./prompt";

type Admin = ReturnType<typeof createAdminClient>;
type Row = Database["public"]["Tables"]["contact_research"]["Row"];
type Patch = Database["public"]["Tables"]["contact_research"]["Update"];
export type ResearchContact = { email: string; first_name: string | null; last_name: string | null; company: string | null; custom_fields: unknown };

// Runs side by side in one tick, so the slowest contact (site, then model) has to fit the 60 second limit.
const BATCH = 5;
const SITE_MS = 25_000;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 2 * 60_000;

const nothing = (reason: string, website: string | null = null): Patch =>
  ({ status: "nothing_found", reason, website, summary: null, summary_url: null, facts: [], opening_line: null, opening_url: null });

// Reads the company's site and asks the model once. The result is a suggestion only; nothing here writes to the contact.
export async function investigate(
  input: { contact: ResearchContact; workspace: string; language: "en" | "hu" },
  ask: (messages: AiMessage[]) => Promise<string>,
  f: SiteFetch = fetch,
  resolve?: (host: string) => Promise<string[]>,
): Promise<Patch> {
  const { contact } = input;
  const candidates = siteCandidates(contact);
  if (candidates.length === 0) return nothing("no_website");
  const budget = AbortSignal.timeout(SITE_MS);
  const limited: SiteFetch = (url, init) => f(url, { ...init, signal: init.signal ? AbortSignal.any([init.signal, budget]) : budget });
  let pages: ResearchPage[] = [];
  let website = candidates[0];
  for (const candidate of candidates) {
    website = candidate;
    pages = [];
    const site = await readSite(candidate, limited, resolve, undefined, (url, html) => {
      const text = pageText(html);
      if (text) pages.push({ url, text });
    });
    if (site.status === "blocked") return nothing("blocked", website);
    if (pages.length > 0) break;
  }
  if (pages.length === 0) return nothing("unreachable", website);
  const name = [contact.first_name, contact.last_name].filter(Boolean).join(" ");
  const found = readFindings(await ask(researchMessages({ workspace: input.workspace, contact: { name, company: contact.company }, pages, language: input.language })), pages);
  if (!found) throw new AiError("bad_output");
  if (!found.summary && found.facts.length === 0) return nothing("no_facts", pages[0].url.slice(0, 500));
  return {
    status: "done", reason: null, website: pages[0].url.slice(0, 500),
    summary: found.summary?.text ?? null, summary_url: found.summary?.url ?? null, facts: found.facts,
    opening_line: found.opening?.text ?? null, opening_url: found.opening?.url ?? null,
  };
}

// What a failed try does to the row: a reached limit waits for the next UTC day, settings problems end it, the rest is tried again.
export function afterFailure(code: string, attempts: number, now: Date): Patch {
  if (code === "limit") {
    const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    return { status: "queued", reason: "limit", attempts: Math.max(attempts - 1, 0), next_attempt_at: midnight.toISOString() };
  }
  const settings = code === "off" || code === "no_key" || code === "auth" || code === "url";
  if (settings || attempts >= MAX_ATTEMPTS) return { status: "failed", reason: code, finished_at: now.toISOString() };
  return { status: "queued", reason: null, next_attempt_at: new Date(now.getTime() + RETRY_MS * attempts).toISOString() };
}

async function runOne(admin: Admin, row: Row): Promise<Patch["status"]> {
  let patch: Patch;
  try {
    // Checked first, so a workspace without AI never makes us read a site.
    await resolveAi(admin, row.organization_id);
    const [{ data: contact, error }, { data: org }] = await Promise.all([
      admin.from("contacts").select("email, first_name, last_name, company, custom_fields").eq("id", row.contact_id).eq("organization_id", row.organization_id).maybeSingle(),
      admin.from("organizations").select("name").eq("id", row.organization_id).maybeSingle(),
    ]);
    if (error || !contact) throw new Error("contact not readable");
    patch = {
      ...(await investigate({ contact, workspace: org?.name ?? "", language: row.language }, (messages) => aiCall(admin, row.organization_id, messages, { maxTokens: 1200, temperature: 0.2 }))),
      finished_at: new Date().toISOString(),
    };
  } catch (e) {
    const code = e instanceof AiError ? e.code : "error";
    console.error("contact research failed", { contact: row.contact_id, code });
    patch = afterFailure(code, row.attempts, new Date());
  }
  // The lease token keeps a slow worker from writing over a newer request.
  const { error } = await admin.from("contact_research").update({ ...patch, lease_token: null, lease_until: null })
    .eq("contact_id", row.contact_id).eq("organization_id", row.organization_id).eq("lease_token", row.lease_token ?? "");
  if (error) console.error("contact research not saved", { contact: row.contact_id, code: error.code });
  return patch.status;
}

export async function runResearchTick(contactId?: string): Promise<{ claimed: number; done: number }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_contact_research", { p_limit: BATCH, p_contact: contactId ?? null });
  // Before the migration is applied there is nothing to do, which is not a failed run.
  if (error?.code === "PGRST202") return { claimed: 0, done: 0 };
  if (error) throw new Error("claim_contact_research failed");
  const rows = data ?? [];
  const results = await Promise.all(rows.map((row) => runOne(admin, row)));
  return { claimed: rows.length, done: results.filter((s) => s === "done" || s === "nothing_found").length };
}
