import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { sealFor } from "@/lib/crypto/secretbox";
import { readGooglePlacesKey } from "./providers";
import { verifyEmails } from "@/lib/verify/check";
import { publicEnv } from "@/lib/env";
import type { MessageKey } from "@/lib/i18n";
import { MAX_RADIUS_M, categoryFilters, googleProvider, isWithinSearchRadius, parseSearchCoordinates, type Fetcher, type Place, type PlaceProvider, type PlaceQuery } from "./places";
import { overpassProvider } from "./overpass";
import { geoapifyCategories, geoapifyGeocode, geoapifyProvider } from "./geoapify";
import { overtureProvider, overtureReady } from "./overture";
import { overtureCategories } from "./overture-categories";
import { readSite, type SiteResult } from "./site";
import { isForeignEmail, rankEmails } from "./pick";
import { commonEnding, findOwnSite } from "./guess";
import { scoreLead, type EmailStatus } from "./score";

// The lead tables are not in the generated database types yet, so this module talks to them through an untyped client.
type Db = SupabaseClient;
const db = () => createAdminClient() as unknown as Db;

const SITES_PER_BATCH = 15;
const REUSE_MS = 30 * 24 * 60 * 60 * 1000;
const ID_CHUNK = 100;
const NOTHING: SiteResult = { status: "unreachable", data: { emails: [], phones: [], socials: {}, owners: [] }, pages: 0 };
const SITE_CONCURRENCY = 4;
const SITE_BUDGET_MS = 40_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const OVERPASS_GAP_MS = 1100;
export type Outcome = { ok: boolean; message: MessageKey; vars?: Record<string, string | number>; searchId?: string };

const userAgent = () => `Demail/1.0 (+${publicEnv().NEXT_PUBLIC_APP_URL})`;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

// Each public map service gets one request at a time, at least a second apart.
const gates = new Map<string, Promise<unknown>>();
export const politeFetch: Fetcher = (url, init) => {
  const host = new URL(url).host;
  const run = (gates.get(host) ?? Promise.resolve()).then(async () => {
    try {
      const timeout = AbortSignal.timeout(30_000);
      return await fetch(url, { ...init, headers: { "User-Agent": userAgent(), ...init?.headers }, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
    } finally {
      await new Promise((r) => setTimeout(r, OVERPASS_GAP_MS));
    }
  });
  gates.set(host, run.catch(() => undefined));
  return run;
};

async function cached<T>(admin: Db, kind: "overpass" | "geocode", key: string, load: () => Promise<T>): Promise<T> {
  const k = hash(`${kind}:${key}`);
  const { data } = await admin.from("lead_cache").select("body, fetched_at").eq("cache_key", k).maybeSingle();
  if (data && Date.now() - new Date(data.fetched_at).getTime() < CACHE_TTL_MS) return data.body as T;
  let body: T;
  try {
    body = await load();
  } catch (error) {
    // Businesses and places rarely move, so an older answer beats none while the service is down.
    if (data) return data.body as T;
    throw error;
  }
  await admin.from("lead_cache").upsert({ cache_key: k, kind, body, fetched_at: new Date().toISOString() });
  return body;
}

type Position = { latitude: number; longitude: number };

async function nominatimLookup(admin: Db, place: string): Promise<Position | null> {
  const hit = await cached(admin, "geocode", place.trim().toLowerCase(), async () => {
    const res = await politeFetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(place)}`);
    if (!res.ok) throw new Error(`Place lookup answered ${res.status}.`);
    return (await res.json()) as { lat?: string; lon?: string }[];
  });
  const first = hit[0];
  const [latitude, longitude] = [Number(first?.lat), Number(first?.lon)];
  return first && Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : null;
}

// "lat,lng" is used as typed. Any other text is looked up on OpenStreetMap Nominatim or Geoapify, and on the other one
// when the first is down. Geoapify guesses at misspelled names, so it is not asked after Nominatim says there is no such place.
export async function resolvePlace(admin: Db, place: string, geoapifyKey?: string, geoapifyFirst = false): Promise<Position | null> {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(place);
  if (m) {
    const [latitude, longitude] = [Number(m[1]), Number(m[2])];
    return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
  }
  const lookups = [() => nominatimLookup(admin, place)];
  if (geoapifyKey) {
    const geoapify = () => cached(admin, "geocode", `geoapify:${place.trim().toLowerCase()}`, () => geoapifyGeocode(place, geoapifyKey, fetch));
    if (geoapifyFirst) lookups.unshift(geoapify);
    else lookups.push(geoapify);
  }
  let answered = false;
  let failure: unknown;
  for (const lookup of lookups) {
    try {
      const found = await lookup();
      if (found || !geoapifyFirst) return found;
      answered = true;
    } catch (error) {
      failure = error;
      console.error("place lookup failed", error instanceof Error ? error.message : "unknown error");
    }
  }
  // "Not found" needs at least one service that really answered.
  if (!answered) throw failure;
  return null;
}

export type SearchInput = { place: string; radiusM: number; category: string; provider: PlaceProvider["id"]; acceptCost: boolean };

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

// Gives back a search that found nothing because the source was down. The count only moves if nobody changed it in between.
export async function refundSearch(admin: Db, org: string): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await admin.from("lead_usage").select("searches").eq("organization_id", org).eq("day", day).maybeSingle();
    const used = Number(data?.searches ?? 0);
    if (used < 1) return false;
    const { data: moved, error } = await admin.from("lead_usage").update({ searches: used - 1 }).eq("organization_id", org).eq("day", day).eq("searches", used).select("day");
    if (error) return false;
    if (moved?.length) return true;
  }
  return false;
}

// Whether the Leads page can offer the imported Overture data.
export const hasOverture = () => overtureReady(db());

// The other free sources, when they are set up and know this kind of business.
export function freeStandIn(id: PlaceProvider["id"], category: string): PlaceProvider[] {
  if (id === "google") return [];
  const key = process.env.GEOAPIFY_API_KEY?.trim();
  return [
    ...(id !== "geoapify" && key && geoapifyCategories(category) ? [geoapifyProvider(key)] : []),
    ...(id !== "overpass" && categoryFilters(category) ? [overpassProvider] : []),
  ];
}

// One member-clicked search: takes a call from today's cap, asks the provider (or today's cache) and stores the places as leads.
export async function runSearch(org: string, userId: string, input: SearchInput): Promise<Outcome> {
  const admin = db();
  if (!categoryFilters(input.category) && input.provider === "overpass") return { ok: false, message: "lf.errTag" };
  if (!(input.radiusM >= 100 && input.radiusM <= MAX_RADIUS_M)) return { ok: false, message: "lf.errRadius" };
  let provider: PlaceProvider = overpassProvider;
  const geoapifyKey = process.env.GEOAPIFY_API_KEY?.trim();
  if (input.provider === "geoapify") {
    if (!geoapifyKey) return { ok: false, message: "lf.errGeoapify" };
    if (!geoapifyCategories(input.category)) return { ok: false, message: "lf.errGeoapifyCategory" };
    provider = geoapifyProvider(geoapifyKey);
  }
  if (input.provider === "overture") {
    if (!overtureCategories(input.category)) return { ok: false, message: "lf.errOvertureCategory" };
    if (!(await overtureReady(admin))) return { ok: false, message: "lf.errOverture" };
    provider = overtureProvider(admin);
  }
  if (input.provider === "google") {
    const key = await readGooglePlacesKey(admin, org);
    if (!key) return { ok: false, message: "lf.errGoogleKey" };
    provider = googleProvider(key);
    if (!input.acceptCost) return { ok: false, message: "lf.errCost", vars: { n: provider.estimateCostCents() } };
  }
  let where: Awaited<ReturnType<typeof resolvePlace>>;
  try {
    where = await resolvePlace(admin, input.place, geoapifyKey, input.provider === "geoapify");
  } catch (error) {
    console.error("lead place lookup failed", error instanceof Error ? error.message : "unknown error");
    return { ok: false, message: "lf.errLookup" };
  }
  if (!where) return { ok: false, message: "lf.errPlace" };
  const { data: reserved, error: reserveError } = await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "search", p_amount: 1 });
  if (reserveError) return { ok: false, message: "lf.errLimitCheck" };
  if (reserved !== true) return { ok: false, message: "lf.errSearchCap" };
  if (provider.id === "google") {
    const { data: g } = await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "google", p_amount: 1 });
    if (g !== true) return { ok: false, message: "lf.errGoogleCap" };
  }
  const q: PlaceQuery = { ...where, radiusM: input.radiusM, category: input.category, place: input.place };
  // Google results are not cached: their terms limit storing place data.
  const ask = (source: PlaceProvider) => source.id === "overpass"
    ? cached(admin, "overpass", `overpass:${q.latitude.toFixed(4)},${q.longitude.toFixed(4)}:${q.radiusM}:${q.category.toLowerCase()}`, () => source.search(q, politeFetch))
    : source.search(q, fetch);
  let places: Place[] | null = null;
  // When one free source is down the other one is asked. Google is never used as a stand-in: it costs money.
  const sources = [provider, ...freeStandIn(provider.id, input.category)];
  for (const source of sources) {
    try {
      places = await ask(source);
      provider = source;
      break;
    } catch (e) {
      console.error("lead search failed", source.id, e instanceof Error ? e.message : e);
    }
  }
  if (!places) {
    const sourceName = { google: "Google Places", geoapify: "Geoapify", overpass: "OpenStreetMap", overture: "Overture Maps" };
    // Google may bill a failed request, so its searches stay counted.
    const refunded = provider.id !== "google" && await refundSearch(admin, org);
    return { ok: false, message: refunded ? "lf.errSourceFree" : "lf.errSource", vars: { source: sources.map((s) => sourceName[s.id]).join(" + ") } };
  }
  places = places.filter((place) => isWithinSearchRadius(q, place));
  const { data: search, error } = await admin
    .from("lead_searches")
    .insert({ organization_id: org, provider: provider.id, place: input.place.slice(0, 200), category: input.category.slice(0, 120), latitude: where.latitude, longitude: where.longitude, radius_m: input.radiusM, result_count: places.length, created_by: userId })
    .select("id")
    .single();
  if (error || !search) return { ok: false, message: "lf.errStore" };
  if (places.length) {
    const { error: e } = await admin.from("leads").upsert(places.map((p) => leadRow(org, search.id, p)), { onConflict: "search_id,source_id", ignoreDuplicates: true });
    if (e) return { ok: false, message: "lf.errStore" };
    await reuseReadSites(admin, org, search.id);
    await linkKnownContacts(admin, org, search.id);
  }
  return { ok: true, searchId: search.id, message: places.length ? "lf.found" : "lf.foundNone", vars: { n: places.length } };
}

type SiteRow = { id: string; source_id: string; email: string | null; phone: string | null; category_match: boolean; socials: Record<string, string> | null };

// A business whose website was read in an earlier search of this workspace keeps that result instead of being read again.
async function reuseReadSites(admin: Db, org: string, searchId: string) {
  const { data } = await admin.from("leads").select("id, source_id, email, phone, category_match, socials").eq("organization_id", org).eq("search_id", searchId).in("site_status", ["pending", "none"]);
  const rows = (data ?? []) as SiteRow[];
  const since = new Date(Date.now() - REUSE_MS).toISOString();
  for (let i = 0; i < rows.length; i += ID_CHUNK) {
    const batch = rows.slice(i, i + ID_CHUNK);
    const { data: known } = await admin.from("leads").select("source_id, website, email, email_status, phone, owner_name, socials, site_status, read_at")
      .eq("organization_id", org).neq("search_id", searchId).in("source_id", batch.map((r) => r.source_id)).eq("site_status", "ok").gte("read_at", since).order("read_at", { ascending: true });
    const latest = new Map((known ?? []).map((k) => [k.source_id as string, k]));
    await Promise.all(batch.flatMap((row) => {
      const k = latest.get(row.source_id);
      if (!k) return [];
      const email = (k.email as string | null) ?? row.email;
      const emailStatus = (k.email ? k.email_status : null) as EmailStatus;
      const phone = row.phone ?? (k.phone as string | null);
      return [admin.from("leads").update({
        website: k.website, email, email_status: emailStatus, phone, owner_name: k.owner_name, socials: k.socials, site_status: "ok", read_at: k.read_at,
        score: scoreLead({ email, emailStatus, phone, siteStatus: "ok", categoryMatch: row.category_match }),
      }).eq("id", row.id).eq("organization_id", org)];
    }));
  }
}

// Marks leads whose address is already a contact, so nobody is added or written to twice by accident.
async function linkKnownContacts(admin: Db, org: string, searchId: string) {
  const { data } = await admin.from("leads").select("id, email").eq("organization_id", org).eq("search_id", searchId).is("contact_id", null).not("email", "is", null);
  const rows = (data ?? []) as { id: string; email: string }[];
  for (let i = 0; i < rows.length; i += ID_CHUNK) {
    const batch = rows.slice(i, i + ID_CHUNK);
    const { data: contacts } = await admin.from("contacts").select("id, email").eq("organization_id", org).in("email", batch.map((r) => r.email.toLowerCase()));
    const byEmail = new Map((contacts ?? []).map((c) => [String(c.email).toLowerCase(), c.id as string]));
    await Promise.all(batch.flatMap((r) => {
      const contactId = byEmail.get(r.email.toLowerCase());
      return contactId ? [admin.from("leads").update({ contact_id: contactId }).eq("id", r.id).eq("organization_id", org)] : [];
    }));
  }
}

async function pool<T>(items: T[], deadline: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: SITE_CONCURRENCY }, async () => {
      for (let item = queue.shift(); item !== undefined && Date.now() < deadline; item = queue.shift()) await fn(item);
    }),
  );
}

async function sitesLeftToday(admin: Db, org: string): Promise<number> {
  const [{ data: settings }, { data: usage }] = await Promise.all([
    admin.from("lead_settings").select("daily_site_limit").eq("organization_id", org).maybeSingle(),
    admin.from("lead_usage").select("sites").eq("organization_id", org).eq("day", new Date().toISOString().slice(0, 10)).maybeSingle(),
  ]);
  return Math.max(0, (settings?.daily_site_limit ?? 200) - (usage?.sites ?? 0));
}

// Tries the best three addresses and keeps the first one that can receive mail. A stranger's domain is never called verified.
async function chooseEmail(candidates: string[], website: string | null): Promise<{ email: string | null; status: EmailStatus }> {
  const best = rankEmails(candidates, website).slice(0, 3);
  if (best.length === 0) return { email: null, status: null };
  const checked = await verifyEmails(best).catch(() => null);
  if (!checked) return { email: best[0], status: "unknown" };
  const at = Math.max(0, checked.findIndex((c) => c.status !== "invalid"));
  const status = checked[at].status;
  return { email: best[at], status: status === "valid" && isForeignEmail(best[at], website) ? "risky" : status };
}

export type SiteBatch = { read: number; emails: number; left: number; stop?: "cap" | "failed" };

const LEAD_FIELDS = "id, name, address, website, email, phone, category_match, socials";
type SiteLead = { id: string; name: string; address: string | null; website: string | null; email: string | null; phone: string | null; category_match: boolean; socials: Record<string, string> | null };

// Works through a search (or only the picked leads) a few businesses at a time: reads the listed websites first, then looks for
// the site of businesses listed without one. Checks the best address of each and rescores. The page calls it until nothing is left.
export async function readLeadSites(org: string, searchId: string, ids: string[]): Promise<SiteBatch> {
  const admin = db();
  const open = (status: "pending" | "none") => {
    const q = admin.from("leads").select(LEAD_FIELDS, { count: "exact" }).eq("organization_id", org).eq("search_id", searchId).eq("site_status", status).is("read_at", null);
    return (ids.length ? q.in("id", ids) : q).order("score", { ascending: false }).limit(SITES_PER_BATCH);
  };
  const [listed, unlisted] = await Promise.all([open("pending"), open("none")]);
  if (listed.error || unlisted.error) return { read: 0, emails: 0, left: 0, stop: "failed" };
  const waiting = (listed.count ?? 0) + (unlisted.count ?? 0);
  if (waiting === 0) return { read: 0, emails: 0, left: 0 };
  let rows = (listed.data ?? []) as SiteLead[];
  const guessing = rows.length === 0;
  if (guessing) rows = (unlisted.data ?? []) as SiteLead[];
  else {
    rows = rows.slice(0, await sitesLeftToday(admin, org));
    const { data: reserved } = rows.length ? await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "site", p_amount: rows.length }) : { data: false };
    if (reserved !== true) return { read: 0, emails: 0, left: waiting, stop: "cap" };
  }
  let town: string | null = null;
  let ending: string | null = null;
  if (guessing) {
    const [{ data: search }, { data: sites }] = await Promise.all([
      admin.from("lead_searches").select("place").eq("id", searchId).eq("organization_id", org).maybeSingle(),
      admin.from("leads").select("website").eq("organization_id", org).eq("search_id", searchId).not("website", "is", null).limit(300),
    ]);
    const place = String(search?.place ?? "");
    town = parseSearchCoordinates(place) ? null : place.split(",")[0].trim() || null;
    ending = commonEnding((sites ?? []).map((x) => x.website as string));
  }
  let read = 0;
  let emails = 0;
  let capped = false;
  await pool(rows, Date.now() + SITE_BUDGET_MS, async (l) => {
    let website = l.website;
    let r: SiteResult;
    if (website) r = await readSite(website).catch(() => NOTHING);
    else {
      const own = await findOwnSite({ name: l.name, phone: l.phone, address: l.address, town }, ending).catch(() => null);
      if (own) {
        // Looking is free; a site that was found and read counts toward today's limit.
        const { data: reserved } = await admin.rpc("reserve_lead_usage", { p_org: org, p_kind: "site", p_amount: 1 });
        if (reserved !== true) {
          capped = true;
          return;
        }
      }
      website = own?.website ?? null;
      r = own?.site ?? NOTHING;
    }
    const { email, status: emailStatus } = await chooseEmail([...(l.email ? [l.email] : []), ...r.data.emails], website);
    const phone = l.phone ?? r.data.phones[0]?.slice(0, 40) ?? null;
    const siteStatus = website ? r.status : "none";
    const { error: failed } = await admin
      .from("leads")
      .update({
        website,
        site_status: siteStatus,
        email,
        email_status: emailStatus,
        phone,
        owner_name: r.data.owners[0] ?? null,
        socials: { ...r.data.socials, ...(l.socials ?? {}) },
        score: scoreLead({ email, emailStatus, phone, siteStatus, categoryMatch: l.category_match }),
        read_at: new Date().toISOString(),
      })
      .eq("id", l.id)
      .eq("organization_id", org);
    if (failed) return;
    read++;
    if (email && emailStatus !== "invalid") emails++;
  });
  if (emails) await linkKnownContacts(admin, org, searchId);
  const left = Math.max(0, waiting - read);
  if (capped) return { read, emails, left, stop: "cap" };
  // Without progress the page would ask for the same businesses for ever.
  return { read, emails, left, ...(read === 0 ? { stop: "failed" as const } : {}) };
}

export async function saveGoogleKey(org: string, key: string): Promise<void> {
  await db().from("lead_credentials").upsert({ organization_id: org, ciphertext: sealFor("leads-key", key), key_hint: key.slice(-4) });
}
