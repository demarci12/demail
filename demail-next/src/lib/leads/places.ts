// The place-search adapter interface and the pure helpers both adapters share. No imports, so tests load it directly.
export type PlaceQuery = { latitude: number; longitude: number; radiusM: number; category: string; place: string };
export type Place = {
  sourceId: string;
  name: string;
  category: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  categoryMatch: boolean;
};
export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
export interface PlaceProvider {
  id: "overpass" | "google" | "geoapify" | "overture";
  // Estimated cost of one search in US cents, 0 when free. Shown before the member searches.
  estimateCostCents(): number;
  search(q: PlaceQuery, fetcher: Fetcher): Promise<Place[]>;
}

export const MAX_RESULTS = 300;
export const MAX_RADIUS_M = 25000;

export function parseSearchCoordinates(place: string): [number, number] | null {
  const match = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(place);
  if (!match) return null;
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? [latitude, longitude] : null;
}

export const LEAD_CATEGORY_OPTIONS = [
  ["shops", "Shops"],
  ["shop=bakery", "Bakeries"],
  ["restaurants", "Restaurants and cafés"],
  ["offices", "Offices"],
  ["craft", "Trades and crafts"],
  ["healthcare", "Healthcare"],
  ["hotels", "Hotels and accommodation"],
  ["beauty", "Beauty and hair salons"],
  ["automotive", "Automotive"],
  ["plumbers", "Plumbing and heating"],
  ["electricians", "Electricians"],
  ["builders", "Builders and renovation"],
  ["dentists", "Dentists"],
  ["vets", "Vets"],
  ["lawyers", "Lawyers and notaries"],
  ["accountants", "Accountants and tax advisors"],
  ["realestate", "Real estate agencies"],
  ["it", "IT companies"],
  ["gyms", "Gyms and fitness"],
] as const;

export function isWithinSearchRadius(query: PlaceQuery, place: Place): boolean {
  const { latitude, longitude } = place;
  if (latitude === null || longitude === null || !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return false;
  const radians = Math.PI / 180;
  const latitudeDelta = (latitude - query.latitude) * radians;
  const longitudeDelta = (longitude - query.longitude) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(query.latitude * radians) * Math.cos(latitude * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(haversine))) <= query.radiusM;
}

// Category presets map to OpenStreetMap tag filters; "key=value" is accepted as a custom category.
export const CATEGORY_PRESETS: Record<string, string[]> = {
  restaurants: ["amenity=restaurant", "amenity=cafe", "amenity=bar"],
  shops: ["shop"],
  offices: ["office"],
  craft: ["craft"],
  healthcare: ["amenity=dentist", "amenity=clinic", "amenity=doctors", "healthcare"],
  hotels: ["tourism=hotel", "tourism=guest_house", "tourism=hostel"],
  beauty: ["shop=hairdresser", "shop=beauty"],
  automotive: ["shop=car_repair", "shop=car", "amenity=car_wash"],
  plumbers: ["craft=plumber", "craft=hvac"],
  electricians: ["craft=electrician"],
  builders: ["craft=builder", "craft=carpenter", "craft=roofer", "craft=painter", "craft=tiler", "office=construction_company"],
  dentists: ["amenity=dentist"],
  vets: ["amenity=veterinary"],
  lawyers: ["office=lawyer", "office=notary"],
  accountants: ["office=accountant", "office=tax_advisor"],
  realestate: ["office=estate_agent"],
  it: ["office=it"],
  gyms: ["leisure=fitness_centre"],
};
const FILTER = /^[a-z_:]{1,40}(=[a-z0-9_:;-]{1,60})?$/;

// A category is a preset name or one custom "key" or "key=value" filter; anything else is refused.
export function categoryFilters(category: string): string[] | null {
  const c = category.trim().toLowerCase();
  if (Object.hasOwn(CATEGORY_PRESETS, c)) return CATEGORY_PRESETS[c];
  return FILTER.test(c) ? [c] : null;
}

export function cleanHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `http://${v}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (u.username || u.password || !u.hostname.includes(".")) return null;
    return u.href.length <= 500 ? u.href : null;
  } catch {
    return null;
  }
}

export const GOOGLE_COST_CENTS = 4;
const GOOGLE_FIELDS = "places.id,places.displayName,places.formattedAddress,places.location,places.websiteUri,places.internationalPhoneNumber,places.primaryTypeDisplayName";

// Google Places (New) text search. The key is the workspace's own; one request returns up to 20 places.
export function googleProvider(apiKey: string): PlaceProvider {
  return {
    id: "google",
    // shortcut: a flat estimate of one Text Search request, check Google's price list before raising the daily cap.
    estimateCostCents: () => GOOGLE_COST_CENTS,
    async search(q, fetcher) {
      const res = await fetcher("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        signal: AbortSignal.timeout(12_000),
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": GOOGLE_FIELDS },
        body: JSON.stringify({
          textQuery: `${LEAD_CATEGORY_OPTIONS.find(([id]) => id === q.category)?.[1] ?? q.category} in ${q.place}`.slice(0, 200),
          pageSize: 20,
          locationBias: { circle: { center: { latitude: q.latitude, longitude: q.longitude }, radius: Math.min(q.radiusM, 50000) } },
        }),
      });
      if (!res.ok) throw new Error(`Google Places answered ${res.status}.`);
      return parseGoogle(await res.json());
    },
  };
}

export function parseGoogle(body: unknown): Place[] {
  const places = (body as { places?: unknown })?.places;
  if (!Array.isArray(places)) return [];
  const out: Place[] = [];
  for (const p of places.slice(0, 20) as Record<string, unknown>[]) {
    const name = (p.displayName as { text?: unknown } | undefined)?.text;
    if (typeof p.id !== "string" || typeof name !== "string" || !name.trim()) continue;
    const loc = p.location as { latitude?: unknown; longitude?: unknown } | undefined;
    const type = (p.primaryTypeDisplayName as { text?: unknown } | undefined)?.text;
    out.push({
      sourceId: `g:${p.id}`.slice(0, 120),
      name: name.trim().slice(0, 200),
      category: typeof type === "string" ? type.slice(0, 120) : null,
      address: typeof p.formattedAddress === "string" ? p.formattedAddress.slice(0, 300) : null,
      latitude: typeof loc?.latitude === "number" ? loc.latitude : null,
      longitude: typeof loc?.longitude === "number" ? loc.longitude : null,
      website: cleanHttpUrl(p.websiteUri),
      phone: typeof p.internationalPhoneNumber === "string" ? p.internationalPhoneNumber.slice(0, 40) : null,
      email: null,
      categoryMatch: true,
    });
  }
  return out;
}
