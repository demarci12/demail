import { MAX_RADIUS_M, MAX_RESULTS, categoryFilters, cleanHttpUrl, type Place, type PlaceProvider, type PlaceQuery } from "./places";

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
// overpass-api.de answers 406 to an agent with our web address in it, to "node" and to none; the plain product name is accepted.
const OVERPASS_USER_AGENT = "Demail-LeadFinder/1.0";
const OVERPASS_URLS = [OVERPASS_URL, "https://overpass.private.coffee/api/interpreter", "https://maps.vk.com/osm/tools/overpass/api/interpreter"];
// The public servers are often busy: the next one is asked after a failure, or after this long without an answer.
const NEXT_SERVER_MS = 8000;
// The public servers fail in bursts, so all of them get a second try, unless the first round was already slow.
const RETRY_PAUSE_MS = 3000;
const RETRY_BEFORE_MS = 25_000;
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
    const stop = new AbortController();
    const ask = async (endpoint: string) => {
      const res = await fetcher(`${endpoint}?${data}`, { headers: { Accept: "application/json", "User-Agent": OVERPASS_USER_AGENT }, signal: stop.signal });
      const host = new URL(endpoint).host;
      if (!res.ok) throw new Error(`${host} HTTP ${res.status}`);
      // A broken server answers 200 with an error page instead of JSON.
      const body = await res.json().catch(() => { throw new Error(`${host} sent an error page`); }) as { elements?: unknown; remark?: unknown } | null;
      if (!Array.isArray(body?.elements) || body.remark) throw new Error("Unusable map response");
      return parseOverpass(body, q.category);
    };
    return new Promise<Place[]>((resolve, reject) => {
      const failures: string[] = [];
      const started = Date.now();
      let queue = OVERPASS_URLS;
      let asked = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const next = () => {
        clearTimeout(timer);
        if (asked >= queue.length) return;
        const endpoint = queue[asked++];
        timer = setTimeout(next, NEXT_SERVER_MS);
        ask(endpoint).then(
          (places) => {
            clearTimeout(timer);
            resolve(places);
            stop.abort();
          },
          (error) => {
            failures.push(error instanceof Error ? error.message : "unknown error");
            if (failures.length === OVERPASS_URLS.length && Date.now() - started < RETRY_BEFORE_MS) {
              clearTimeout(timer);
              queue = [...OVERPASS_URLS, ...OVERPASS_URLS];
              timer = setTimeout(next, RETRY_PAUSE_MS);
            } else if (failures.length === queue.length) {
              clearTimeout(timer);
              reject(new Error(`Overpass search failed: ${failures.join("; ")}`));
            } else if (failures.length === asked) next();
          },
        );
      };
      next();
    });
  },
};
