import { afterEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ NEXT_PUBLIC_APP_URL: "https://app.test" }) }));
import { overpassProvider } from "@/lib/leads/overpass";
import { freeStandIn, politeFetch } from "@/lib/leads/run";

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
  const ids = (id: "overpass" | "geoapify" | "google", category: string) => freeStandIn(id, category).map((p) => p.id);
  expect(ids("geoapify", "craft")).toEqual(["overpass"]);
  expect(ids("overpass", "dentists")).toEqual(["geoapify"]);
  expect(ids("overpass", "plumbers")).toEqual([]);
  expect(ids("google", "dentists")).toEqual([]);
  vi.stubEnv("GEOAPIFY_API_KEY", "");
  expect(ids("overpass", "dentists")).toEqual([]);
});
