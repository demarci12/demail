"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { cleanText } from "@/lib/input";
import { canSeal } from "@/lib/crypto/secretbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { readLeadSites, runSearch, saveGoogleKey, type SiteBatch } from "@/lib/leads/run";
import { getT } from "@/lib/i18n/server";
import { tLabel, type MessageKey } from "@/lib/i18n";

const PATH = "/app/leads";
const uuid = z.string().uuid();
const MAX_ROWS = 500;
const ID_CHUNK = 100;
const chunks = <T,>(items: T[]) => Array.from({ length: Math.ceil(items.length / ID_CHUNK) }, (_, i) => items.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK));

async function back(search: string | null, kind: "msg" | "error", key: MessageKey, vars?: Record<string, string | number>, label?: string): Promise<never> {
  const t = await getT();
  const p = new URLSearchParams();
  if (search && uuid.safeParse(search).success) p.set("s", search);
  p.set(kind, t(key, vars));
  if (label) p.set("label", label);
  revalidatePath(PATH);
  return redirect(`${PATH}?${p}`);
}

async function writer(search: string | null) {
  const ctx = await getOrgContext();
  if (!ctx.canWrite) return back(search, "error", "lf.errViewer");
  return ctx;
}
async function owns(supabase: Awaited<ReturnType<typeof getOrgContext>>["supabase"], org: string, id: string) {
  const { data } = await supabase.from("lead_searches" as never).select("id").eq("id", id).eq("organization_id", org).maybeSingle();
  return !!data;
}
const picked = (fd: FormData) => [...new Set(fd.getAll("id").map(String))].filter((i) => uuid.safeParse(i).success).slice(0, MAX_ROWS);

export async function searchLeads(formData: FormData) {
  const { org, user } = await writer(null);
  const parsed = z
    .object({
      place: z.string().trim().min(2).max(200),
      radius_km: z.coerce.number().min(0.1).max(25),
      category: z.string().trim().min(1).max(120),
      provider: z.enum(["overpass", "google", "geoapify", "overture"]),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return back(null, "error", "lf.errForm");
  const out = await runSearch(org.id, user.id, {
    place: cleanText(parsed.data.place, 200),
    radiusM: Math.round(parsed.data.radius_km * 1000),
    category: parsed.data.category,
    provider: parsed.data.provider,
    acceptCost: formData.get("accept_cost") === "on",
  });
  return back(out.searchId ?? null, out.ok ? "msg" : "error", out.message, out.vars);
}

// One batch of websites; the page asks again until nothing is left, so it returns numbers instead of redirecting.
export async function findEmails(search: string, ids: string[]): Promise<SiteBatch> {
  const failed: SiteBatch = { read: 0, emails: 0, left: 0, stop: "failed" };
  const { supabase, org, canWrite } = await getOrgContext();
  const picks = z.array(uuid).max(MAX_ROWS).safeParse(ids);
  if (!canWrite || !picks.success || !uuid.safeParse(search).success || !(await owns(supabase, org.id, search))) return failed;
  return readLeadSites(org.id, search, picks.data);
}

// What the finder knows about a business, usable as {{website}}, {{business_category}} and so on in emails.
function leadFields(l: Record<string, unknown>): Record<string, string> {
  const fields = { website: l.website, business_category: l.category, address: l.address, owner_name: l.owner_name };
  return Object.fromEntries(Object.entries(fields).flatMap(([key, v]) => (typeof v === "string" && v ? [[key, v]] : [])));
}

// Adds the picked leads that have a usable email to contacts (existing addresses are reused) and puts one label on them.
export async function addLeadsToContacts(formData: FormData) {
  const search = String(formData.get("search") ?? "");
  const { supabase, org } = await writer(search);
  const ids = picked(formData);
  if (ids.length === 0) return back(search, "error", "lf.errTick");
  const t = await getT();
  let labelId = String(formData.get("label") ?? "");
  let newName = cleanText(formData.get("label_name"), 60);
  if (!newName && !labelId) {
    // Without a choice the leads are labelled after their search, so they can be found and mailed as a group.
    const { data: found } = await (supabase as unknown as SupabaseClient).from("lead_searches").select("place, category").eq("id", search).eq("organization_id", org.id).maybeSingle();
    if (found) newName = cleanText(`${found.place}, ${tLabel(t, "lf.cat", found.category)}`, 60);
  }
  if (newName) {
    const { data: found } = await supabase.from("labels").select("id").eq("organization_id", org.id).ilike("name", newName.replace(/[\\%_]/g, "\\$&")).maybeSingle();
    if (found) labelId = found.id;
    else {
      const { data: made } = await supabase.from("labels").insert({ organization_id: org.id, name: newName }).select("id").single();
      if (!made) return back(search, "error", "lf.errLabel");
      labelId = made.id;
    }
  }
  if (!uuid.safeParse(labelId).success) return back(search, "error", "lf.errLabel");
  const { data: label } = await supabase.from("labels").select("id, name").eq("id", labelId).eq("organization_id", org.id).maybeSingle();
  if (!label) return back(search, "error", "lf.errLabel");
  const pages = await Promise.all(chunks(ids).map((part) => (supabase as unknown as SupabaseClient).from("leads")
    .select("id, name, email, phone, email_status, category, address, website, owner_name").eq("organization_id", org.id).in("id", part)));
  const usable = pages.flatMap((p) => p.data ?? []).filter((l) => l.email && l.email_status !== "invalid");
  if (usable.length === 0) return back(search, "error", "lf.errNoEmail");
  const emails = usable.map((l) => String(l.email).toLowerCase());
  const existing = await Promise.all(chunks(emails).map((part) => supabase.from("contacts").select("id, email").eq("organization_id", org.id).in("email", part)));
  const byEmail = new Map(existing.flatMap((e) => e.data ?? []).map((c) => [c.email.toLowerCase(), c.id]));
  const seen = new Set<string>();
  const fresh = usable.filter((l) => {
    const e = String(l.email).toLowerCase();
    if (byEmail.has(e) || seen.has(e)) return false;
    seen.add(e);
    return true;
  });
  if (fresh.length) {
    const { data: made, error } = await supabase
      .from("contacts")
      .insert(fresh.map((l) => ({ organization_id: org.id, email: String(l.email).toLowerCase(), company: String(l.name).slice(0, 200), phone: l.phone ?? null, custom_fields: leadFields(l) })))
      .select("id, email");
    if (error) return back(search, "error", "lf.errContacts");
    for (const c of made ?? []) byEmail.set(c.email.toLowerCase(), c.id);
  }
  const contactIds = [...new Set(emails.map((e) => byEmail.get(e)).filter((x): x is string => !!x))];
  // Composite foreign keys reject a label or contact from another organization.
  const { error: le } = await supabase.from("contact_labels").upsert(contactIds.map((contact_id) => ({ contact_id, label_id: label.id, organization_id: org.id })));
  if (le) return back(search, "error", "lf.errLabel");
  const admin = createAdminClient() as unknown as SupabaseClient;
  for (const part of chunks(usable)) {
    await Promise.all(part.map((l) => admin.from("leads").update({ contact_id: byEmail.get(String(l.email).toLowerCase()) ?? null }).eq("id", l.id).eq("organization_id", org.id)));
  }
  revalidatePath("/app/contacts");
  return back(search, "msg", "lf.added", { n: fresh.length, known: contactIds.length - fresh.length, skipped: ids.length - usable.length, label: label.name }, label.id);
}

export async function saveSearch(formData: FormData) {
  const search = String(formData.get("search") ?? "");
  const { supabase, org } = await writer(search);
  if (!uuid.safeParse(search).success) return back(null, "error", "lf.errPick");
  const name = cleanText(formData.get("name"), 80);
  if (!name) return back(search, "error", "lf.errName");
  const { error } = await supabase.from("lead_searches" as never).update({ name, saved: true } as never).eq("id", search).eq("organization_id", org.id);
  return back(search, error ? "error" : "msg", error ? "lf.errStore" : "lf.saved");
}

export async function deleteSearch(formData: FormData) {
  const search = String(formData.get("search") ?? "");
  const { supabase, org } = await writer(search);
  if (!uuid.safeParse(search).success) return back(null, "error", "lf.errPick");
  const { error } = await supabase.from("lead_searches" as never).delete().eq("id", search).eq("organization_id", org.id);
  if (error) return back(search, "error", "lf.errStore");
  return back(null, "msg", "lf.deleted");
}

export async function saveLeadSettings(formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return back(null, "error", "lf.errManagers");
  const parsed = z
    .object({ search: z.coerce.number().int().min(1).max(1000), site: z.coerce.number().int().min(1).max(5000), google: z.coerce.number().int().min(1).max(500) })
    .safeParse({ search: formData.get("daily_search_limit"), site: formData.get("daily_site_limit"), google: formData.get("google_daily_limit") });
  if (!parsed.success) return back(null, "error", "lf.errCaps");
  const enabled = formData.get("google_enabled") === "on";
  const key = String(formData.get("google_key") ?? "").trim();
  if (key) {
    if (!canSeal()) return back(null, "error", "lf.errSeal");
    if (key.length < 8 || key.length > 500 || /\s/.test(key)) return back(null, "error", "lf.errKey");
    await saveGoogleKey(org.id, key);
  }
  const { error } = await supabase
    .from("lead_settings" as never)
    .upsert({ organization_id: org.id, daily_search_limit: parsed.data.search, daily_site_limit: parsed.data.site, google_daily_limit: parsed.data.google, google_enabled: enabled } as never);
  return back(null, error ? "error" : "msg", error ? "lf.errSettings" : "lf.settingsSaved");
}
