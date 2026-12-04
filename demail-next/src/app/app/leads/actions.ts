"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrgContext } from "@/lib/org";
import { cleanText } from "@/lib/input";
import { canSeal } from "@/lib/crypto/secretbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { readLeadSites, runSearch, saveGoogleKey } from "@/lib/leads/run";

const PATH = "/app/leads";
const uuid = z.string().uuid();
const MAX_ROWS = 100;

function back(search: string | null, kind: "msg" | "error", text: string): never {
  const p = new URLSearchParams();
  if (search && uuid.safeParse(search).success) p.set("s", search);
  p.set(kind, text);
  revalidatePath(PATH);
  return redirect(`${PATH}?${p}`);
}

async function writer(search: string | null) {
  const ctx = await getOrgContext();
  if (!ctx.canWrite) return back(search, "error", "Viewers cannot run lead searches.");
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
      provider: z.enum(["overpass", "google", "geoapify"]),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return back(null, "error", "Enter a place, a radius of 0.1 to 25 km and a category.");
  const out = await runSearch(org.id, user.id, {
    place: cleanText(parsed.data.place, 200),
    radiusM: Math.round(parsed.data.radius_km * 1000),
    category: parsed.data.category,
    provider: parsed.data.provider,
    acceptCost: formData.get("accept_cost") === "on",
  });
  return back(out.searchId ?? null, out.ok ? "msg" : "error", out.message);
}

export async function readSites(formData: FormData) {
  const { supabase, org } = await writer(String(formData.get("search")));
  const search = String(formData.get("search") ?? "");
  if (!uuid.safeParse(search).success || !(await owns(supabase, org.id, search))) return back(null, "error", "Pick a search first.");
  const out = await readLeadSites(org.id, search, picked(formData));
  return back(search, out.ok ? "msg" : "error", out.message);
}

// Adds the picked leads that have a usable email to contacts (existing addresses are reused) and puts one label on them.
export async function addLeadsToContacts(formData: FormData) {
  const search = String(formData.get("search") ?? "");
  const { supabase, org } = await writer(search);
  const ids = picked(formData);
  if (ids.length === 0) return back(search, "error", "Tick at least one lead.");
  const newName = cleanText(formData.get("label_name"), 60);
  let labelId = String(formData.get("label") ?? "");
  if (newName) {
    const { data: found } = await supabase.from("labels").select("id").eq("organization_id", org.id).ilike("name", newName.replace(/[\\%_]/g, "\\$&")).maybeSingle();
    if (found) labelId = found.id;
    else {
      const { data: made } = await supabase.from("labels").insert({ organization_id: org.id, name: newName }).select("id").single();
      if (!made) return back(search, "error", "Could not create the label.");
      labelId = made.id;
    }
  }
  if (!uuid.safeParse(labelId).success) return back(search, "error", "Pick a label or type a new one.");
  const { data: label } = await supabase.from("labels").select("id").eq("id", labelId).eq("organization_id", org.id).maybeSingle();
  if (!label) return back(search, "error", "Pick a label from this workspace.");
  const { data: leads } = await (supabase as unknown as SupabaseClient).from("leads").select("id, name, email, phone, email_status").eq("organization_id", org.id).in("id", ids);
  const usable = (leads ?? []).filter((l) => l.email && l.email_status !== "invalid");
  if (usable.length === 0) return back(search, "error", "None of the picked leads has a usable email. Read their websites first.");
  const emails = usable.map((l) => String(l.email).toLowerCase());
  const { data: existing } = await supabase.from("contacts").select("id, email").eq("organization_id", org.id).in("email", emails);
  const byEmail = new Map((existing ?? []).map((c) => [c.email.toLowerCase(), c.id]));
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
      .insert(fresh.map((l) => ({ organization_id: org.id, email: String(l.email).toLowerCase(), company: String(l.name).slice(0, 200), phone: l.phone ?? null })))
      .select("id, email");
    if (error) return back(search, "error", "Could not add the contacts. Some of these addresses may already exist with different capitals.");
    for (const c of made ?? []) byEmail.set(c.email.toLowerCase(), c.id);
  }
  const contactIds = [...new Set(emails.map((e) => byEmail.get(e)).filter((x): x is string => !!x))];
  // Composite foreign keys reject a label or contact from another organization.
  const { error: le } = await supabase.from("contact_labels").upsert(contactIds.map((contact_id) => ({ contact_id, label_id: label.id, organization_id: org.id })));
  if (le) return back(search, "error", "Could not add the label.");
  const admin = createAdminClient() as unknown as SupabaseClient;
  for (const l of usable) {
    const cid = byEmail.get(String(l.email).toLowerCase());
    if (cid) await admin.from("leads").update({ contact_id: cid }).eq("id", l.id).eq("organization_id", org.id);
  }
  revalidatePath("/app/contacts");
  return back(search, "msg", `Added ${fresh.length} new contacts and labelled ${contactIds.length}. ${ids.length - usable.length} picked leads had no usable email.`);
}

export async function saveSearch(formData: FormData) {
  const search = String(formData.get("search") ?? "");
  const { supabase, org } = await writer(search);
  if (!uuid.safeParse(search).success) return back(null, "error", "Pick a search first.");
  const name = cleanText(formData.get("name"), 80);
  if (!name) return back(search, "error", "Name the saved search.");
  const { error } = await supabase.from("lead_searches" as never).update({ name, saved: true } as never).eq("id", search).eq("organization_id", org.id);
  return back(search, error ? "error" : "msg", error ? "Could not save the search." : "Search saved.");
}

export async function deleteSearch(formData: FormData) {
  const search = String(formData.get("search") ?? "");
  const { supabase, org } = await writer(search);
  if (!uuid.safeParse(search).success) return back(null, "error", "Pick a search first.");
  await supabase.from("lead_searches" as never).delete().eq("id", search).eq("organization_id", org.id);
  return back(null, "msg", "Search deleted.");
}

export async function saveLeadSettings(formData: FormData) {
  const { supabase, org, canManage } = await getOrgContext();
  if (!canManage) return back(null, "error", "Only owners and admins can change lead settings.");
  const parsed = z
    .object({ search: z.coerce.number().int().min(1).max(1000), site: z.coerce.number().int().min(1).max(5000), google: z.coerce.number().int().min(1).max(500) })
    .safeParse({ search: formData.get("daily_search_limit"), site: formData.get("daily_site_limit"), google: formData.get("google_daily_limit") });
  if (!parsed.success) return back(null, "error", "Check the daily caps: searches 1 to 1000, websites 1 to 5000, Google 1 to 500.");
  const enabled = formData.get("google_enabled") === "on";
  const key = String(formData.get("google_key") ?? "").trim();
  if (key) {
    if (!canSeal()) return back(null, "error", "Set MAILBOX_ENCRYPTION_KEY on the server to store a Google key.");
    if (key.length < 8 || key.length > 500 || /\s/.test(key)) return back(null, "error", "Paste the whole API key: 8 to 500 characters with no spaces.");
    await saveGoogleKey(org.id, key);
  }
  const { error } = await supabase
    .from("lead_settings" as never)
    .upsert({ organization_id: org.id, daily_search_limit: parsed.data.search, daily_site_limit: parsed.data.site, google_daily_limit: parsed.data.google, google_enabled: enabled } as never);
  return back(null, error ? "error" : "msg", error ? "Could not save the settings." : "Settings saved.");
}
