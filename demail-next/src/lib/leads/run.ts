import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { canSeal, openFor, sealFor } from "@/lib/crypto/secretbox";
import { verifyEmails } from "@/lib/verify/check";
import { publicEnv } from "@/lib/env";
import { MAX_RADIUS_M, categoryFilters, googleProvider, isWithinSearchRadius, type Fetcher, type Place, type PlaceProvider, type PlaceQuery } from "./places";
import { overpassProvider } from "./overpass";
import { geoapifyCategories, geoapifyGeocode, geoapifyProvider } from "./geoapify";
import { readSite } from "./site";
import { scoreLead, type EmailStatus } from "./score";

// The lead tables are not in the generated database types yet, so this module talks to them through an untyped client.
type Db = SupabaseClient;
const db = () => createAdminClient() as unknown as Db;

export const MAX_SITES_PER_CLICK = 15;
const SITE_CONCURRENCY = 4;
const SITE_BUDGET_MS = 40_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const OVERPASS_GAP_MS = 1100;
export type Outcome = { ok: boolean; message: string; searchId?: string };

const userAgent = () => `Demail/1.0 (+${publicEnv().NEXT_PUBLIC_APP_URL})`;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

// Public map services get one request at a time, at least a second apart.
let gate: Promise<unknown> = Promise.resolve();
const politeFetch: Fetcher = (url, init) => {
  const run = gate.then(async () => {
    try {
      return await fetch(url, { ...init, headers: { ...init?.headers, "User-Agent": userAgent() }, signal: AbortSignal.timeout(30_000) });
    } finally {
      await new Promise((r) => setTimeout(r, OVERPASS_GAP_MS));
    }
  });
  gate = run.catch(() => undefined);
  return run;
};

async function cached<T>(admin: Db, kind: "overpass" | "geocode", key: string, load: () => Promise<T>): Promise<T> {
  const k = hash(`${kind}:${key}`);
  const { data } = await admin.from("lead_cache").select("body, fetched_at").eq("cache_key", k).maybeSingle();
  if (data && Date.now() - new Date(data.fetched_at).getTime() < CACHE_TTL_MS) return data.body as T;
  const body = await load();
  await admin.from("lead_cache").upsert({ cache_key: k, kind, body, fetched_at: new Date().toISOString() });
  return body;
}

// "lat,lng" is used as typed; any other text is looked up once on OpenStreetMap Nominatim.
export async function resolvePlace(admin: Db, place: string, geoapifyKey?: string): Promise<{ latitude: number; longitude: number } | null> {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(place);
  if (m) {
    const [latitude, longitude] = [Number(m[1]), Number(m[2])];
    return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
  }
  if (geoapifyKey) return cached(admin, "geocode", `geoapify:${place.trim().toLowerCase()}`, () => geoapifyGeocode(place, geoapifyKey, fetch));
  const hit = await cached(admin, "geocode", place.trim().toLowerCase(), async () => {
    const res = await politeFetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(place)}`);
    if (!res.ok) throw new Error(`Place lookup answered ${res.status}.`);
    return (await res.json()) as { lat?: string; lon?: string }[];
  });
  const first = hit[0];
  const [latitude, longitude] = [Number(first?.lat), Number(first?.lon)];
  return first && Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

export type SearchInput = { place: string; radiusM: number; category: string; provider: PlaceProvider["id"]; acceptCost: boolean };

async function googleKey(admin: Db, org: string): Promise<string | null> {
  if (!canSeal()) return null;
  const { data } = await admin.from("lead_credentials").select("ciphertext").eq("organization_id", org).maybeSingle();
  try {
    return data ? openFor("leads-key", data.ciphertext) : null;
  } catch {
    return null;
  }
}

function leadRow(org: string, searchId: string, p: Place) {
  return {
    organization_id: org,
    search_id: searchId,
    source_id: p.sourceId,
    name: p.name,
    category: p.category,
    address: p.address,
    latitude: p.latitude,
    longitude: p.longitude,
    website: p.website,
    phone: p.phone,
    email: p.email,
    category_match: p.categoryMatch,
    site_status: p.website ? "pending" : "none",
    score: scoreLead({ email: p.email, emailStatus: null, phone: p.phone, siteStatus: p.website ? "pending" : "none", categoryMatch: p.categoryMatch }),
  };
}

// One member-clicked search: takes a call from today's cap, asks the provider (or today's cache) and stores the places as leads.
export async function runSearch(org: string, userId: string, input: SearchInput): Promise<Outcome> {
  const admin = db();
  if (!categoryFilters(input.category) && input.provider === "overpass") return { ok: false, message: "Pick a category, or type one OpenStreetMap tag such as shop=bakery." };
  if (!(input.radiusM >= 100 && input.radiusM <= MAX_RADIUS_M)) return { ok: false, message: "The radius must be 100 m to 25 km." };
  let provider: PlaceProvider = overpassProvider;
  const geoapifyKey = input.provider === "geoapify" ? process.env.GEOAPIFY_API_KEY?.trim() : undefined;
  if (input.provider === "geoapify") {
    if (!geoapifyKey) return { ok: false, message: "Geoapify is not configured for this instance." };
    if (!geoapifyCategories(input.category)) return { ok: false, message: "Choose a listed category for Geoapify. Custom OpenStreetMap tags need the OpenStreetMap source." };
    provider = geoapifyProvider(geoapifyKey);
  }
  if (input.provider === "google") {
    const key = await googleKey(admin, org);
    if (!key) return { ok: false, message: "Google Places is not set up. An owner or admin can add a key on this page." };
    provider = googleProvider(key);
    if (!input.acceptCost) return { ok: false, message: `Tick the box to accept the estimated cost of about ${provider.estimateCostCents()} US cents.` };
  }
  let where: Awaited<ReturnType<typeof resolvePlace>>;
  try {
    where = await resolvePlace(admin, input.place, geoapifyKey);
  } catch (error) {
    console.error("lead place lookup failed", error instanceof Error ? error.message : "unknown error");
    return { ok: false, message: "The place lookup service is unavailable. Enter latitude and longitude to skip the lookup." };
  }
  if (!where) return { ok: false, message: "Could not find that place. Try a town name or lat,lng." };
  const { data: reserved, error: reserveError } = await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "search", p_amount: 1 });
  if (reserveError) return { ok: false, message: "Could not check the search limit. Try again in a minute." };
  if (reserved !== true) return { ok: false, message: "The daily search cap is reached." };
  if (provider.id === "google") {
    const { data: g } = await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "google", p_amount: 1 });
    if (g !== true) return { ok: false, message: "Google Places is off for this workspace or its daily cap is reached." };
  }
  const q: PlaceQuery = { ...where, radiusM: input.radiusM, category: input.category, place: input.place };
  let places: Place[];
  try {
    const key = `${provider.id}:${q.latitude.toFixed(4)},${q.longitude.toFixed(4)}:${q.radiusM}:${q.category.toLowerCase()}`;
    // Google results are not cached: their terms limit storing place data.
    places = provider.id === "overpass" ? await cached(admin, "overpass", key, () => provider.search(q, politeFetch)) : await provider.search(q, fetch);
  } catch (e) {
    console.error("lead search failed", e instanceof Error ? e.message : e);
    const sourceName = { google: "Google Places", geoapify: "Geoapify", overpass: "OpenStreetMap" }[provider.id];
    return { ok: false, message: `${sourceName} could not complete the search. Try again or select another source.` };
  }
  places = places.filter((place) => isWithinSearchRadius(q, place));
  const { data: search, error } = await admin
    .from("lead_searches")
    .insert({ organization_id: org, provider: provider.id, place: input.place.slice(0, 200), category: input.category.slice(0, 120), latitude: where.latitude, longitude: where.longitude, radius_m: input.radiusM, result_count: places.length, created_by: userId })
    .select("id")
    .single();
  if (error || !search) return { ok: false, message: "Could not store the search." };
  if (places.length) {
    const { error: e } = await admin.from("leads").upsert(places.map((p) => leadRow(org, search.id, p)), { onConflict: "search_id,source_id", ignoreDuplicates: true });
    if (e) return { ok: false, message: "Could not store the results." };
  }
  return { ok: true, searchId: search.id, message: places.length
    ? `Found ${places.length} places within the selected radius.`
    : "This source returned no places within the selected radius." };
}

async function pool<T>(items: T[], deadline: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: SITE_CONCURRENCY }, async () => {
      for (let item = queue.shift(); item !== undefined && Date.now() < deadline; item = queue.shift()) await fn(item);
    }),
  );
}

// Reads the websites of picked leads (or the next pending ones), verifies the best address and rescores. One click reads at most 15 sites.
export async function readLeadSites(org: string, searchId: string, ids: string[]): Promise<Outcome> {
  const admin = db();
  let query = admin.from("leads").select("id, website, email, phone, category_match, socials").eq("organization_id", org).eq("search_id", searchId).eq("site_status", "pending").not("website", "is", null);
  if (ids.length) query = query.in("id", ids);
  const { data: rows } = await query.limit(MAX_SITES_PER_CLICK);
  if (!rows?.length) return { ok: true, message: "No unread websites in this search." };
  const { data: reserved } = await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "site", p_amount: rows.length });
  if (reserved !== true) return { ok: false, message: "The daily website cap would be passed. Pick fewer rows or wait for tomorrow." };
  let read = 0;
  let emails = 0;
  await pool(rows, Date.now() + SITE_BUDGET_MS, async (l) => {
    const r = await readSite(l.website as string).catch(() => ({ status: "unreachable" as const, data: { emails: [], phones: [], socials: {}, owners: [] }, pages: 0 }));
    const email: string | null = (l.email as string | null) ?? r.data.emails[0] ?? null;
    let emailStatus: EmailStatus = null;
    if (email) {
      emailStatus = (await verifyEmails([email]).catch(() => [{ status: "unknown" as const }]))[0].status;
      emails++;
    }
    const phone: string | null = (l.phone as string | null) ?? r.data.phones[0] ?? null;
    await admin
      .from("leads")
      .update({
        site_status: r.status,
        email,
        email_status: emailStatus,
        phone,
        owner_name: r.data.owners[0] ?? null,
        socials: { ...r.data.socials, ...((l.socials as Record<string, string>) ?? {}) },
        score: scoreLead({ email, emailStatus, phone, siteStatus: r.status, categoryMatch: l.category_match as boolean }),
        read_at: new Date().toISOString(),
      })
      .eq("id", l.id)
      .eq("organization_id", org);
    read++;
  });
  return { ok: true, message: `Read ${read} of ${rows.length} websites, checked ${emails} email addresses.` };
}

export async function saveGoogleKey(org: string, key: string): Promise<void> {
  await db().from("lead_credentials").upsert({ organization_id: org, ciphertext: sealFor("leads-key", key), key_hint: key.slice(-4) });
}
