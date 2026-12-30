import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as actions from "@/app/app/leads/actions";
import { readLeadSites, runSearch, type SearchInput } from "@/lib/leads/run";
import { form, id, other, workflowDb } from "./workflow-db";

const api = vi.hoisted(() => ({
  search: vi.fn(), google: vi.fn(), key: vi.fn(), read: vi.fn(), guess: vi.fn(), verify: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Error(url); } }));
vi.mock("@/lib/org", () => ({ getOrgContext: async () => db.ctx }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (key: string) => key }));
vi.mock("@/lib/crypto/secretbox", () => ({ canSeal: () => true, sealFor: () => "sealed" }));
vi.mock("@/lib/leads/providers", () => ({ readGooglePlacesKey: api.key }));
vi.mock("@/lib/leads/site", () => ({ readSite: api.read }));
vi.mock("@/lib/leads/guess", () => ({ findOwnSite: api.guess, commonEnding: () => "org" }));
vi.mock("@/lib/verify/check", () => ({ verifyEmails: api.verify }));
vi.mock("@/lib/leads/overpass", () => ({ overpassProvider: { id: "overpass", search: api.search } }));
vi.mock("@/lib/leads/places", async original => ({
  ...await original<typeof import("@/lib/leads/places")>(),
  googleProvider: () => ({ id: "google", search: api.google, estimateCostCents: () => 10 }),
}));
let db: ReturnType<typeof workflowDb>;
const input: SearchInput = { category: "dentists", radiusM: 500, place: "47.5,19", provider: "overpass", acceptCost: false };
const search = (change: Partial<SearchInput> = {}) => runSearch("org", "actor", { ...input, ...change });
const email = "ana@example.org";
const website = "https://example.org";
const place = { name: "One", sourceId: "p", latitude: 47.5, longitude: 19, website, categoryMatch: true };
const lead = { ...place, id, email, source_id: "p", category_match: true, socials: { x: "original" } };
const site = { status: "ok", data: { emails: [email], phones: ["123"], owners: ["Ana"], socials: { x: "other" } } };
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("GEOAPIFY_API_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  db = workflowDb();
  Object.assign(db.rows, {
    "POST:reserve_lead_usage": true, "POST:lead_searches": [{ id }], "GET:lead_searches": [{ id, place: "Budapest", category: "dentists" }],
    "GET:contacts": [{ id: other, email }], "GET:labels": [{ id: other, name: "VIP" }],
  });
  api.search.mockResolvedValue([]);
  api.verify.mockResolvedValue([{ status: "valid" }]);
  api.read.mockResolvedValue(site);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

test("validates map searches and requires explicit acceptance before charging a paid lookup", async () => {
  expect((await search({ category: "?" })).message).toBe("lf.errTag");
  expect((await search({ radiusM: 5 })).message).toBe("lf.errRadius");
  expect((await search({ place: "91,19" })).message).toBe("lf.errPlace");
  expect((await search({ provider: "geoapify" })).message).toBe("lf.errGeoapify");
  vi.stubEnv("GEOAPIFY_API_KEY", "test");
  expect((await search({ provider: "geoapify", category: "?" })).message).toBe("lf.errGeoapifyCategory");
  expect((await search({ provider: "google" })).message).toBe("lf.errGoogleKey");
  api.key.mockResolvedValue("mock");
  expect(await search({ provider: "google" })).toMatchObject({ message: "lf.errCost", vars: { n: 10 } });
  expect(db.calls).toHaveLength(0);
  api.google.mockRejectedValue(Error());
  expect((await search({ provider: "google", acceptCost: true })).message).toBe("lf.errSource");
  expect(db.all("POST:reserve_lead_usage").map(c => c.body.p_kind)).toEqual(["search", "google"]);
  expect(db.all("PATCH:lead_usage")).toHaveLength(0);
});

test("checks caps, refunds a free outage and refuses to report failed storage as success", async () => {
  db.failures.add("POST:reserve_lead_usage");
  expect((await search()).message).toBe("lf.errLimitCheck");
  db.failures.clear();
  db.rows["POST:reserve_lead_usage"] = false;
  expect((await search()).message).toBe("lf.errSearchCap");
  expect(api.search).not.toHaveBeenCalled();
  db.rows["POST:reserve_lead_usage"] = true;
  db.rows["GET:lead_usage"] = [{ searches: 3 }];
  db.rows["PATCH:lead_usage"] = [{ day: "today" }];
  api.search.mockRejectedValueOnce(Error());
  expect((await search()).message).toBe("lf.errSourceFree");
  expect(db.all("PATCH:lead_usage")[0].body).toEqual({ searches: 2 });
  db.failures.add("POST:lead_searches");
  expect((await search()).message).toBe("lf.errStore");
  db.failures.clear();
  db.failures.add("POST:leads");
  api.search.mockResolvedValue([place]);
  expect((await search()).message).toBe("lf.errStore");
});

test("keeps in-radius places, reuses local site history and links existing contacts", async () => {
  api.search.mockResolvedValue([place, { ...place, latitude: 55 }, { ...place, sourceId: "q", website: null }]);
  db.rows["GET:leads"] = [lead];
  expect(await search()).toMatchObject({ ok: true, searchId: id, vars: { n: 2 } });
  expect(db.all("POST:leads")[0].body).toMatchObject([
    { site_status: "pending", organization_id: "org" }, { site_status: "none", organization_id: "org" },
  ]);
  expect(db.all("PATCH:leads").map(c => c.body)).toMatchObject([{ website, site_status: "ok" }, { contact_id: other }]);
  for (const c of db.all("GET:leads")) expect(c.query.get("organization_id")).toBe("eq.org");
  db.rows["GET:lead_cache"] = [{ fetched_at: new Date().toISOString(), body: [] }];
  expect((await search()).message).toBe("lf.foundNone");
  expect(api.search).toHaveBeenCalledTimes(1);
});

test("limits website reads and preserves existing social links while filling details", async () => {
  db.rows["GET:leads"] = [lead];
  db.rows["GET:leads:eq.none"] = [];
  db.rows["GET:lead_settings"] = [{ daily_site_limit: 1 }];
  db.rows["GET:lead_usage"] = [{ sites: 1 }];
  expect(await actions.findEmails(id, [id])).toMatchObject({ stop: "cap" });
  expect(api.read).not.toHaveBeenCalled();
  db.rows["GET:lead_usage"] = [{ sites: 0 }];
  expect(await actions.findEmails(id, [id])).toMatchObject({ read: 1, emails: 1 });
  expect(db.all("PATCH:leads")[0].body).toMatchObject({ email, phone: "123", owner_name: "Ana", socials: { x: "original" } });
  db.failures.add("PATCH:leads");
  api.verify.mockRejectedValue(Error());
  expect(await readLeadSites("org", id, [])).toMatchObject({ stop: "failed" });
  db.failures.add("GET:leads");
  expect(await readLeadSites("org", id, [])).toMatchObject({ stop: "failed" });
});

test("checks guessed domains against the site budget and records unsuccessful guesses", async () => {
  db.rows["GET:leads:eq.none"] = [{ id, name: "Ana", website: null }];
  api.guess.mockResolvedValue({ website, site });
  db.rows["POST:reserve_lead_usage"] = false;
  expect(await readLeadSites("org", id, [])).toMatchObject({ stop: "cap" });
  db.rows["POST:reserve_lead_usage"] = true;
  expect(await readLeadSites("org", id, [])).toMatchObject({ emails: 1 });
  api.guess.mockRejectedValue(Error());
  expect(await readLeadSites("org", id, [])).toMatchObject({ emails: 0, read: 1 });
  expect(db.all("PATCH:leads").at(-1)?.body).toMatchObject({ website: null, site_status: "none" });
});

test("validates saved searches and enforces writer access before site work", async () => {
  const values = form({ search: id, name: "Local", category: "dentists", place: input.place, radius_km: "1", provider: "overpass" });
  db.ctx.canWrite = false;
  await expect(actions.searchLeads(values)).rejects.toThrow("lf.errViewer");
  expect(await actions.findEmails(id, [])).toMatchObject({ stop: "failed" });
  db.ctx.canWrite = true;
  expect(await actions.findEmails(other, [])).toMatchObject({ stop: "failed" });
  await expect(actions.searchLeads(form())).rejects.toThrow("lf.errForm");
  await expect(actions.searchLeads(values)).rejects.toThrow("lf.foundNone");
  expect(db.all("POST:lead_searches")[0].body.radius_m).toBe(1000);
  await expect(actions.saveSearch(values)).rejects.toThrow("lf.saved");
  expect(db.all("PATCH:lead_searches")[0].body).toEqual({ name: "Local", saved: true });
  await expect(actions.deleteSearch(values)).rejects.toThrow("lf.deleted");
  expect(db.all("DELETE:lead_searches")[0].query.get("organization_id")).toBe("eq.org");
});

test("deduplicates picked leads, skips invalid mail and reuses workspace contacts", async () => {
  const values = form({ search: id, id, label_name: "VIP" });
  const duplicate = "33333333-3333-4333-8333-333333333333";
  const invalid = "44444444-4444-4444-8444-444444444444";
  for (const pick of [other, duplicate, invalid]) values.append("id", pick);
  const fresh = { ...lead, id: other, email: "Next@example.org", category: "Dentist" };
  db.rows["GET:leads"] = [lead, fresh, { ...fresh, id: duplicate }, { ...lead, id: invalid, email: "bad@example.org", email_status: "invalid" }];
  db.rows["POST:contacts"] = [{ id, email: "next@example.org" }];
  await expect(actions.addLeadsToContacts(values)).rejects.toThrow("lf.added");
  expect(db.all("POST:contacts")[0].body).toMatchObject([
    { email: "next@example.org", custom_fields: { website, business_category: "Dentist" } },
  ]);
  expect(db.all("POST:contact_labels")[0].body).toEqual([other, id].map(contact_id => ({
    organization_id: "org", contact_id, label_id: other,
  })));
  expect(db.all("PATCH:leads").map(c => c.query.get("id"))).toEqual([id, other, duplicate].map(key => "eq." + key));
  for (const c of db.all("PATCH:leads")) expect(c.query.get("organization_id")).toBe("eq.org");
});

test("creates a default search label and reports unusable selections or write failures", async () => {
  const values = form({ search: id, id });
  db.rows["GET:labels"] = [];
  db.rows["POST:labels"] = [{ id: other }];
  await expect(actions.addLeadsToContacts(values)).rejects.toThrow("lf.errLabel");
  expect(db.all("POST:labels")[0].body.name).toContain("Budapest");
  db.rows["GET:labels"] = [{ id: other }];
  values.set("label", other);
  await expect(actions.addLeadsToContacts(values)).rejects.toThrow("lf.errNoEmail");
  db.rows["GET:leads"] = [lead];
  db.failures.add("POST:contact_labels");
  await expect(actions.addLeadsToContacts(values)).rejects.toThrow("lf.errLabel");
  expect(db.all("PATCH:leads")).toHaveLength(0);
});

test("only managers may configure caps and the provider key stays sealed", async () => {
  const values = form({ daily_search_limit: "10", daily_site_limit: "20", google_daily_limit: "5", google_enabled: "on", google_key: "test-key-only" });
  db.ctx.canManage = false;
  await expect(actions.saveLeadSettings(values)).rejects.toThrow("lf.errManagers");
  db.ctx.canManage = true;
  await expect(actions.saveLeadSettings(form())).rejects.toThrow("lf.errCaps");
  await expect(actions.saveLeadSettings(values)).rejects.toThrow("lf.settingsSaved");
  expect(db.all("POST:lead_credentials")[0].body).toMatchObject({ organization_id: "org", ciphertext: "sealed" });
  expect(JSON.stringify(db.calls)).not.toContain("test-key-only");
  expect(db.all("POST:lead_settings")[0].body).toMatchObject({ daily_site_limit: 20, google_enabled: true });
});

test("uses the chosen free provider and distinguishes geocoder failures from empty results", async () => {
  vi.stubEnv("GEOAPIFY_API_KEY", "mock");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ features: [] })).mockRejectedValue(Error("offline")));
  try {
    expect((await search({ provider: "geoapify" })).message).toBe("lf.foundNone");
    expect(db.all("POST:lead_searches")[0].body.provider).toBe("geoapify");
    expect((await search({ place: "Budapest" })).message).toBe("lf.errLookup");
    expect(db.all("POST:reserve_lead_usage")).toHaveLength(1);
  } finally { vi.unstubAllGlobals(); }
});

test("does not claim a refund if all three conditional writes lose a race", async () => {
  db.rows["GET:lead_usage"] = [{ searches: 3 }];
  api.search.mockRejectedValue(Error());
  expect((await search()).message).toBe("lf.errSource");
  expect(db.all("PATCH:lead_usage")).toHaveLength(3);
  for (const call of db.all("PATCH:lead_usage")) expect(call.query.get("searches")).toBe("eq.3");
});
