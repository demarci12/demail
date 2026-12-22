import { afterEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://app.test" }) }));
import { overpassProvider } from "@/lib/leads/overpass";
import { freeStandIn, politeFetch, refundSearch, resolvePlace } from "@/lib/leads/run";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("the map server gets the plain product name, not the agent with a web address", async () => {
  const fetchMock = vi.fn(async (..._args: [string, RequestInit]) => Response.json({ elements: [] }));
  vi.stubGlobal("fetch", fetchMock);
  await overpassProvider.search({ latitude: 47.5, longitude: 19, radiusM: 500, category: "shops", place: "Budapest" }, politeFetch);
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get("User-Agent")).toBe("Demail-LeadFinder/1.0");
});

test("a failed free source is replaced only by the other free source", () => {
  vi.stubEnv("GEOAPIFY_API_KEY", "test");
  const ids = (id: "overpass" | "geoapify" | "google" | "overture", category: string) => freeStandIn(id, category).map((p) => p.id);
  expect(ids("geoapify", "craft")).toEqual(["overpass"]);
  expect(ids("overpass", "dentists")).toEqual(["geoapify"]);
  expect(ids("overture", "dentists")).toEqual(["geoapify", "overpass"]);
  expect(ids("overture", "plumbers")).toEqual(["overpass"]);
  expect(ids("overpass", "plumbers")).toEqual([]);
  expect(ids("google", "dentists")).toEqual([]);
  vi.stubEnv("GEOAPIFY_API_KEY", "");
  expect(ids("overpass", "dentists")).toEqual([]);
});

const query = { latitude: 47.5, longitude: 19, radiusM: 500, category: "shops", place: "Budapest" };

test("when every map server fails they all get one more try", async () => {
  vi.useFakeTimers();
  let calls = 0;
  const found = overpassProvider.search(query, async () => (++calls < 5 ? new Response("<html>error</html>") : Response.json({ elements: [{ type: "node", id: 1, lat: 47.5, lon: 19, tags: { name: "Bolt", shop: "yes" } }] })));
  await vi.advanceTimersByTimeAsync(4000);
  expect((await found).map((p) => p.name)).toEqual(["Bolt"]);
  expect(calls).toBe(5);
  vi.useRealTimers();
});

test("the search gives up after the second round and names the servers", async () => {
  vi.useFakeTimers();
  let calls = 0;
  const failed = expect(overpassProvider.search(query, async () => { calls++; return new Response("", { status: 504 }); })).rejects.toThrow("overpass-api.de HTTP 504");
  await vi.advanceTimersByTimeAsync(4000);
  await failed;
  expect(calls).toBe(6);
  vi.useRealTimers();
});

// A one-row stand-in for lead_usage. `race` changes the row between the read and the first write.
function usageDb(row: { searches: number }, race = 0) {
  const client = {
    from: () => ({
      select: () => { const q = { eq: () => q, maybeSingle: async () => ({ data: { ...row } }) }; return q; },
      update: (next: { searches: number }) => {
        let expected = -1;
        const q = {
          eq: (column: string, value: unknown) => { if (column === "searches") expected = value as number; return q; },
          select: async () => {
            row.searches += race;
            race = 0;
            if (row.searches !== expected) return { data: [], error: null };
            row.searches = next.searches;
            return { data: [{}], error: null };
          },
        };
        return q;
      },
    }),
  };
  return client as unknown as Parameters<typeof refundSearch>[0];
}

test("a failed free search is given back once, also when another search was counted meanwhile", async () => {
  const plain = { searches: 3 };
  expect(await refundSearch(usageDb(plain), "org")).toBe(true);
  expect(plain.searches).toBe(2);
  const raced = { searches: 3 };
  expect(await refundSearch(usageDb(raced, 1), "org")).toBe(true);
  expect(raced.searches).toBe(3);
  const empty = { searches: 0 };
  expect(await refundSearch(usageDb(empty), "org")).toBe(false);
  expect(empty.searches).toBe(0);
});

// A cache that never has anything.
const noCache = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }), upsert: async () => ({}) }) } as unknown as Parameters<typeof resolvePlace>[0];

test("a place lookup asks the other service when the first is down, but not after a clear no from OpenStreetMap", async () => {
  const asked: string[] = [];
  let nominatim = () => new Response("", { status: 503 });
  let geoapify = () => Response.json({ results: [{ lat: 46.25, lon: 20.15 }] });
  vi.stubGlobal("fetch", async (url: string) => {
    const host = new URL(url).host;
    asked.push(host);
    return host === "api.geoapify.com" ? geoapify() : nominatim();
  });
  const szeged = { latitude: 46.25, longitude: 20.15 };
  expect(await resolvePlace(noCache, "Szeged", "k")).toEqual(szeged);
  expect(asked).toEqual(["nominatim.openstreetmap.org", "api.geoapify.com"]);
  nominatim = () => Response.json([]);
  asked.length = 0;
  expect(await resolvePlace(noCache, "Szegde", "k")).toBeNull();
  expect(asked).toEqual(["nominatim.openstreetmap.org"]);
  geoapify = () => new Response("", { status: 500 });
  expect(await resolvePlace(noCache, "Nowhere", "k", true)).toBeNull();
  nominatim = () => new Response("", { status: 503 });
  await expect(resolvePlace(noCache, "Szeged", "k")).rejects.toThrow();
  await expect(resolvePlace(noCache, "Szeged")).rejects.toThrow("503");
  vi.unstubAllGlobals();
});
