import { cleanHttpUrl, MAX_RESULTS, type Fetcher, type Place, type PlaceProvider } from "./places";

const categories: Record<string, string> = {
  restaurants: "catering.restaurant,catering.cafe,catering.bar",
  shops: "commercial",
  offices: "office",
  craft: "service.carpenter,service.electrician,service.locksmith,service.metal_construction,service.blacksmith,service.shoemaker,service.tailor,service.watchmaker,service.key_cutter,production.pottery",
  electricians: "service.electrician",
  dentists: "healthcare.dentist",
  vets: "pet.veterinary",
  lawyers: "office.lawyer,office.notary",
  accountants: "office.accountant,office.tax_advisor",
  realestate: "office.estate_agent,service.estate_agent",
  it: "office.it",
  gyms: "sport.fitness.fitness_centre,sport.fitness.gym",
  healthcare: "healthcare",
  hotels: "accommodation.hotel,accommodation.guest_house,accommodation.hostel",
  beauty: "service.beauty",
  automotive: "commercial.vehicle,service.vehicle",
  "shop=bakery": "commercial.food_and_drink.bakery",
};

export function geoapifyCategories(category: string): string | undefined {
  const key = category.trim().toLowerCase();
  return Object.hasOwn(categories, key) ? categories[key] : undefined;
}

function text(value: unknown, limit: number): string | null {
  return typeof value === "string" ? value.trim().slice(0, limit) || null : null;
}

function coordinates(value: { lat?: unknown; lon?: unknown } | undefined) {
  const { lat, lon } = value ?? {};
  return typeof lat === "number" && typeof lon === "number" && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { latitude: lat, longitude: lon } : null;
}

async function geoapifyRequest(path: string, params: Record<string, string>, apiKey: string, fetcher: Fetcher) {
  const query = new URLSearchParams({ ...params, apiKey });
  let response: Response;
  try {
    response = await fetcher(`https://api.geoapify.com/${path}?${query}`, { signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new Error("Geoapify connection failed");
  }
  if (!response.ok) throw new Error(`Geoapify answered HTTP ${response.status}`);
  return response.json();
}

export async function geoapifyGeocode(place: string, apiKey: string, fetcher: Fetcher) {
  const body = await geoapifyRequest("v1/geocode/search", { text: place, limit: "1", format: "json" }, apiKey, fetcher);
  if (!Array.isArray(body?.results)) throw new Error("Invalid Geoapify geocoding response");
  return coordinates(body.results[0]);
}

export function geoapifyProvider(apiKey: string): PlaceProvider {
  return {
    id: "geoapify",
    estimateCostCents: () => 0,
    async search(query, fetcher) {
      const filter = geoapifyCategories(query.category);
      if (!filter) throw new Error("Unsupported Geoapify category");
      const { latitude, longitude, radiusM } = query;
      const body = await geoapifyRequest("v2/places", {
        categories: filter,
        filter: `circle:${longitude},${latitude},${radiusM}`,
        bias: `proximity:${longitude},${latitude}`,
        limit: String(MAX_RESULTS),
      }, apiKey, fetcher);
      if (!Array.isArray(body?.features)) throw new Error("Invalid Geoapify Places response");
      const places: Place[] = [];
      for (const feature of body.features.slice(0, MAX_RESULTS)) {
        const p = feature?.properties;
        const id = text(p?.place_id, 116);
        const name = text(p?.name, 200);
        if (!id || !name) continue;
        const point = coordinates(p);
        const email = text(p.contact?.email, 320)?.toLowerCase() ?? null;
        places.push({
          sourceId: `ga:${id}`, name,
          category: query.category,
          address: text(p.formatted, 300),
          latitude: point?.latitude ?? null,
          longitude: point?.longitude ?? null,
          website: cleanHttpUrl(p.website ?? p.contact?.website),
          phone: text(p.contact?.phone ?? p.phone, 40),
          email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
          categoryMatch: true,
        });
      }
      return places;
    },
  };
}
