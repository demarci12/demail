import { afterAll, beforeAll, expect, test } from "vitest";
import { overturePlace, overtureProvider, overtureReady } from "@/lib/leads/overture";
import { overtureCategories } from "@/lib/leads/overture-categories";
import { isWithinSearchRadius, LEAD_CATEGORY_OPTIONS } from "@/lib/leads/places";
import { asRole, createDb, expectDenied, type Db } from "./harness";

let db: Db;
const add = (id: string, hierarchy: string[], latitude: number, longitude: number) => db.query(
  "insert into public.overture_places (id, name, category, hierarchy, latitude, longitude, website, release) values ($1, $1, $2, $3, $4, $5, 'example.com', '2026-12-16.0')",
  [id, hierarchy.at(-1), hierarchy, latitude, longitude]);
const DENTAL = ["health_care", "outpatient_care_facility", "dental_clinic"];

// Runs the provider's own calls against the test database, as the service role.
const admin = {
  from: (table: string) => ({ select: () => ({ limit: async () => ({ data: (await db.query(`select id from public.${table} limit 1`)).rows, error: null }) }) }),
  rpc: async (name: string, a: Record<string, unknown>) => ({
    data: (await asRole(db, "service_role", null, () => db.query(`select * from public.${name}($1, $2, $3, $4, $5)`, [a.p_latitude, a.p_longitude, a.p_radius_m, a.p_categories, a.p_limit]))).rows,
    error: null,
  }),
} as unknown as Parameters<typeof overtureProvider>[0];
const query = { latitude: 47.4979, longitude: 19.0402, radiusM: 2000, category: "dentists", place: "Budapest" };

beforeAll(async () => { db = await createDb(); });
afterAll(async () => { await db.close(); });

test("the source is offered only once data is imported", async () => {
  expect(await overtureReady(admin)).toBe(false);
  await add("near", [...DENTAL, "orthodontics"], 47.499, 19.041);
  await add("edge", DENTAL, 47.5139, 19.0402);
  await add("corner", DENTAL, 47.5149, 19.0652);
  await add("far", DENTAL, 46.25, 20.15);
  await add("plumber", ["services_and_business", "home_service", "plumbing"], 47.498, 19.04);
  expect(await overtureReady(admin)).toBe(true);
});

test("a search returns the nearest businesses of that kind inside the circle", async () => {
  const found = await overtureProvider(admin).search(query, fetch);
  expect(found.map((p) => p.name)).toEqual(["near", "edge"]);
  expect(found.every((p) => isWithinSearchRadius(query, p))).toBe(true);
  expect(found[0]).toMatchObject({ sourceId: "ov:near", category: "orthodontics", website: "http://example.com/" });
  expect((await overtureProvider(admin).search({ ...query, category: "plumbers" }, fetch)).map((p) => p.name)).toEqual(["plumber"]);
});

test("members cannot read the table or call the search directly", async () => {
  for (const role of ["anon", "authenticated"] as const) {
    await expectDenied(asRole(db, role, null, () => db.query("select id from public.overture_places")));
    await expectDenied(asRole(db, role, null, () => db.query("select * from public.search_overture_places(47, 19, 2000, array['plumbing'], 10)")));
  }
});

test("every listed business type has an Overture category", () => {
  for (const [id] of LEAD_CATEGORY_OPTIONS) expect(overtureCategories(id), id).toBeTruthy();
  expect(overtureCategories("craft=plumber")).toBeUndefined();
  expect(overturePlace({ id: "x", name: "X", category: "hair_salon", address: null, latitude: 1, longitude: 1, website: "javascript:1", phone: null, email: null }).website).toBeNull();
});
