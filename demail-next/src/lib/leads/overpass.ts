import { MAX_RADIUS_M, MAX_RESULTS, categoryFilters, cleanHttpUrl, type Place, type PlaceProvider, type PlaceQuery } from "./places";

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const OVERPASS_FALLBACK_URL = "https://maps.vk.com/osm/tools/overpass/api/interpreter";
export const OVERPASS_TIMEOUT_S = 25;

const num = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max;

// Builds the Overpass QL for named businesses inside a radius; only validated numbers and tag filters reach the text.
export function buildOverpassQuery(q: Pick<PlaceQuery, "latitude" | "longitude" | "radiusM" | "category">): string {
  const filters = categoryFilters(q.category);
  if (!filters) throw new Error("Unknown category.");
  if (!num(q.latitude, -90, 90) || !num(q.longitude, -180, 180) || !num(q.radiusM, 100, MAX_RADIUS_M)) throw new Error("Search area out of range.");
  const around = `(around:${Math.round(q.radiusM)},${q.latitude.toFixed(5)},${q.longitude.toFixed(5)})`;
  const lines = filters.map((f) => {
    const [k, v] = f.split("=");
    return `  nwr["${k}"${v ? `="${v}"` : ""}]["name"]${around};`;
  });
  return `[out:json][timeout:${OVERPASS_TIMEOUT_S}];\n(\n${lines.join("\n")}\n);\nout center tags ${MAX_RESULTS};`;
}

type Element = { type?: string; id?: number; lat?: number; lon?: number; center?: { lat?: number; lon?: number }; tags?: Record<string, string> };

export function parseOverpass(body: unknown, category: string): Place[] {
  const elements = (body as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) return [];
  const out: Place[] = [];
  for (const e of elements as Element[]) {
    const t = e.tags;
    const name = t?.name?.trim();
    if (!t || !name || typeof e.id !== "number" || !e.type) continue;
    const address = [[t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" "), t["addr:postcode"], t["addr:city"]].filter(Boolean).join(", ");
    const email = (t.email ?? t["contact:email"] ?? "").split(";")[0].trim().toLowerCase();
    out.push({
      sourceId: `${e.type[0]}${e.id}`,
      name: name.slice(0, 200),
      category: (t.shop ?? t.amenity ?? t.office ?? t.craft ?? t.tourism ?? t.healthcare ?? category).slice(0, 120),
      address: address ? address.slice(0, 300) : null,
      latitude: e.lat ?? e.center?.lat ?? null,
      longitude: e.lon ?? e.center?.lon ?? null,
      website: cleanHttpUrl(t.website ?? t["contact:website"]),
      phone: (t.phone ?? t["contact:phone"] ?? "").split(";")[0].trim().slice(0, 40) || null,
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      categoryMatch: true,
    });
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

export const overpassProvider: PlaceProvider = {
  id: "overpass",
  estimateCostCents: () => 0,
  async search(q, fetcher) {
    const data = new URLSearchParams({ data: buildOverpassQuery(q) });
    const failures: string[] = [];
    for (const endpoint of [OVERPASS_URL, OVERPASS_FALLBACK_URL]) {
      try {
        const res = await fetcher(`${endpoint}?${data}`, { headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json() as { elements?: unknown; remark?: unknown } | null;
        if (!Array.isArray(body?.elements) || body.remark) throw new Error("Unusable map response");
        return parseOverpass(body, q.category);
      } catch (error) {
        failures.push(error instanceof Error ? error.message : "unknown error");
      }
    }
    throw new Error(`Overpass search failed: ${failures.join("; ")}`);
  },
};
