import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, EmptyState, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { reachability, type Reach } from "@/lib/leads/score";
import { leadProviders } from "@/lib/leads/providers";
import { LeadMap } from "./lead-map";
import { SearchFilters } from "./search-filters";
import { addLeadsToContacts, deleteSearch, readSites, saveLeadSettings, saveSearch, searchLeads } from "./actions";

type Params = { s?: string; min?: string; reach?: string; error?: string; msg?: string };
type Search = { id: string; provider: string; place: string; category: string; latitude: number; longitude: number; radius_m: number; name: string | null; saved: boolean; result_count: number; created_at: string };
type Lead = {
  id: string; name: string; category: string | null; address: string | null; latitude: number | null; longitude: number | null; website: string | null; phone: string | null;
  email: string | null; email_status: "valid" | "risky" | "invalid" | "unknown" | null; owner_name: string | null; site_status: string; score: number; contact_id: string | null;
};
const REACH_LABEL: Record<Reach, string> = { verified_email: "Verified email", email: "Email", phone: "Phone only", none: "No contact" };
const EMAIL_STATUS_LABEL = {
  valid: "Verified",
  risky: "Risky",
  invalid: "Invalid",
  unknown: "Check inconclusive",
} as const;
const UUID = /^[0-9a-f-]{36}$/i;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  const sp = await searchParams;
  const sel = UUID.test(sp.s ?? "") ? (sp.s as string) : null;
  const min = Math.min(100, Math.max(0, Number.parseInt(sp.min ?? "0", 10) || 0));
  const reachFilter = (["verified_email", "email", "phone", "none"] as const).find((r) => r === sp.reach) ?? "";
  // The lead tables are newer than the generated database types, so reads go through an untyped view of the client.
  const db = supabase as unknown as { from(t: string): ReturnType<typeof supabase.from> };
  const [{ data: searches }, { data: settings }, { data: labels }, { data: usage }] = await Promise.all([
    db.from("lead_searches").select("*").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(30),
    db.from("lead_settings").select("*").eq("organization_id", org.id).maybeSingle(),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    db.from("lead_usage").select("searches, google_searches, sites").eq("organization_id", org.id).eq("day", new Date().toISOString().slice(0, 10)).maybeSingle(),
  ]);
  const list = (searches ?? []) as unknown as Search[];
  const current = list.find((s) => s.id === sel) ?? null;
  const cfg = (settings ?? { daily_search_limit: 30, daily_site_limit: 200, google_enabled: false, google_daily_limit: 20 }) as { daily_search_limit: number; daily_site_limit: number; google_enabled: boolean; google_daily_limit: number };
  const used = (usage ?? { searches: 0, google_searches: 0, sites: 0 }) as { searches: number; google_searches: number; sites: number };
  const { data: rows } = current ? await db.from("leads").select("*").eq("organization_id", org.id).eq("search_id", current.id).order("score", { ascending: false }).limit(200) : { data: [] };
  const all = (rows ?? []) as unknown as Lead[];
  const leads = all.filter((l) => l.score >= min && (!reachFilter || reachability({ email: l.email, emailStatus: l.email_status, phone: l.phone }) === reachFilter));
  const pins = leads.filter((l) => l.latitude !== null && l.longitude !== null).map((l) => ({ id: l.id, name: l.name, lat: l.latitude as number, lng: l.longitude as number, score: l.score }));
  const pending = all.filter((l) => l.site_status === "pending").length;
  const providers = leadProviders(cfg.google_enabled);
  const geoapifyEnabled = providers.geoapify.configured;

  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <PageHeader title="Lead finder" />
      {sp.error && <Alert>{sp.error}</Alert>}
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      <nav aria-label="Lead finder sections" className="flex flex-wrap gap-2 text-sm lg:hidden">
        <a href="#lead-search" className="rounded-md border border-slate-300 px-3 py-1.5">Search controls</a>
        <a href="#lead-map" className="rounded-md border border-slate-300 px-3 py-1.5">Map</a>
        {current && <a href="#lead-results" className="rounded-md border border-slate-300 px-3 py-1.5">Results</a>}
      </nav>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <aside aria-label="Search controls and history" className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-start-1">
          <Card>
            <form id="lead-search" action={searchLeads} className="flex scroll-mt-4 flex-col gap-3" tabIndex={-1}>
              <Field label="Place or lat,lng">
                <Input name="place" required minLength={2} maxLength={200} placeholder="Szeged, or 46.25,20.15" defaultValue={current?.place ?? ""} />
              </Field>
              <Field label="Radius (km)">
                <Input name="radius_km" type="number" step="0.1" min="0.1" max="25" defaultValue={current ? current.radius_m / 1000 : 2} required />
              </Field>
              <SearchFilters key={current?.id ?? "new"} initialCategory={current?.category ?? "shops"}
                initialProvider={current?.provider} geoapifyEnabled={geoapifyEnabled} googleEnabled={providers.google.enabled} />
              <Button type="submit" disabled={!canWrite}>
                Search
              </Button>
              <p className="text-xs text-slate-500">
                Searches today: {used.searches} of {cfg.daily_search_limit}. Websites read today: {used.sites} of {cfg.daily_site_limit}. Map data from OpenStreetMap contributors. If the primary map service fails, the search area and category go to VK Maps’ public Overpass service.
              </p>
              {geoapifyEnabled && <p className="text-xs text-slate-500">Geoapify place data © <a href="https://www.geoapify.com/">Geoapify</a> and OpenStreetMap contributors.</p>}
            </form>
          </Card>
          <Card>
            <h2 className="mb-2 text-sm font-medium">Searches</h2>
            {list.length === 0 ? (
              <p className="text-sm text-slate-500">No searches yet.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {list.map((s) => (
                  <li key={s.id}>
                    <Link href={`/app/leads?s=${s.id}#lead-map`} aria-current={s.id === sel ? "true" : undefined}
                      className={`block rounded px-2 py-1 hover:bg-slate-100 ${s.id === sel ? "bg-slate-100 font-medium" : ""}`}>
                      {s.saved && s.name ? `★ ${s.name}` : `${s.place}, ${s.category}`}
                      <span className="ml-1 text-xs text-slate-500">{s.result_count} places</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {canManage && (
            <Card>
              <details>
                <summary className="cursor-pointer text-sm font-medium">Caps and Google Places</summary>
                <form action={saveLeadSettings} className="mt-3 flex flex-col gap-2 text-sm">
                  <Field label="Searches per day">
                    <Input name="daily_search_limit" type="number" min="1" max="1000" defaultValue={cfg.daily_search_limit} />
                  </Field>
                  <Field label="Websites read per day">
                    <Input name="daily_site_limit" type="number" min="1" max="5000" defaultValue={cfg.daily_site_limit} />
                  </Field>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="google_enabled" defaultChecked={cfg.google_enabled} /> Allow Google Places (off by default)
                  </label>
                  <Field label="Google searches per day">
                    <Input name="google_daily_limit" type="number" min="1" max="500" defaultValue={cfg.google_daily_limit} />
                  </Field>
                  <Field label="Google Places API key (stored sealed, leave empty to keep)">
                    <Input name="google_key" type="password" autoComplete="off" maxLength={500} />
                  </Field>
                  <Button type="submit" variant="secondary">
                    Save settings
                  </Button>
                </form>
              </details>
            </Card>
          )}
        </aside>
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h2 id="lead-map" tabIndex={-1} className="scroll-mt-4 font-semibold">{current?.place ?? "Search map"}</h2>
              {current && <span className="text-sm text-slate-600">{current.radius_m / 1000} km radius · {pins.length} on map</span>}
            </div>
            <LeadMap pins={pins} center={current ? [current.latitude, current.longitude] : [47.16, 19.5]}
              radiusM={current?.radius_m} searchFormId={canWrite ? "lead-search" : undefined} savedPlace={current?.place} />
          </Card>
          {!current ? (
            <Card>
              <EmptyState title="Find local businesses">Search a place and a category. Websites are read only when you click Read websites, and only up to your daily cap.</EmptyState>
            </Card>
          ) : (
            <>
              <Card className="flex flex-col gap-3">
                <h2 id="lead-results" tabIndex={-1} className="scroll-mt-4 font-semibold">Search results</h2>
                <form className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="s" value={current.id} />
                  <Field label="Min score">
                    <Input name="min" type="number" min="0" max="100" defaultValue={min} className="w-24" />
                  </Field>
                  <Field label="Reachability">
                    <Select name="reach" defaultValue={reachFilter}>
                      <option value="">All</option>
                      {(Object.keys(REACH_LABEL) as Reach[]).map((r) => (
                        <option key={r} value={r}>
                          {REACH_LABEL[r]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button type="submit" variant="secondary">
                    Filter
                  </Button>
                  <Link href={`/app/leads/export?s=${current.id}`} prefetch={false} className="inline-flex h-9 items-center rounded-md border border-slate-300 px-3 text-sm">
                    Export CSV
                  </Link>
                </form>
                <form className="flex flex-col gap-3">
                  <input type="hidden" name="search" value={current.id} />
                  {canWrite && (
                    <div className="flex flex-wrap items-end gap-2">
                      <Button type="submit" formAction={readSites} variant="secondary">
                        Read websites ({pending} unread, up to 15 per click)
                      </Button>
                      <Select name="label" defaultValue="" className="w-40">
                        <option value="">Label…</option>
                        {(labels ?? []).map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </Select>
                      <Input name="label_name" placeholder="or new label" maxLength={60} className="w-40" />
                      <Button type="submit" formAction={addLeadsToContacts}>
                        Add to contacts
                      </Button>
                    </div>
                  )}
                  {leads.length === 0 ? (
                    <p className="text-sm text-slate-500">No leads match.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table role="table" className="block w-full text-left text-sm xl:table">
                        <thead className="sr-only text-xs text-slate-500 xl:not-sr-only xl:table-header-group">
                          <tr role="row">
                            <th scope="col" className="w-8"><span className="sr-only">Select</span></th>
                            <th scope="col">Name</th>
                            <th scope="col">Score</th>
                            <th scope="col">Reachability</th>
                            <th scope="col">Email</th>
                            <th scope="col">Phone</th>
                            <th scope="col">Website</th>
                          </tr>
                        </thead>
                        <tbody role="rowgroup" className="grid gap-2 xl:table-row-group">
                          {leads.map((l) => (
                            <tr key={l.id} role="row" id={`lead-${l.id}`} tabIndex={-1}
                              className="relative grid scroll-mt-4 grid-cols-2 gap-x-3 rounded-lg border border-slate-200 px-3 py-2 align-top target:bg-teal-50 focus-visible:outline-2 focus-visible:outline-teal-700 xl:table-row xl:rounded-none xl:border-x-0 xl:border-b-0 xl:border-t xl:border-slate-100 xl:p-0">
                              <td role="cell" className="absolute right-3 top-3 xl:static xl:py-1.5">
                                {canWrite && <input type="checkbox" name="id" value={l.id} aria-label={`Select ${l.name}`} />}
                              </td>
                              <td role="cell" className="col-span-2 py-1.5 pr-8 xl:pr-2">
                                <div className="font-medium">{l.name}</div>
                                <div className="text-xs text-slate-500">{[l.category, l.owner_name].filter(Boolean).join(", ")}</div>
                              </td>
                              <td role="cell" className="py-1.5 pr-2 tabular-nums"><span className="mr-1 text-slate-500 xl:hidden">Score</span>{l.score}</td>
                              <td role="cell" className="py-1.5 text-right xl:pr-2 xl:text-left">{REACH_LABEL[reachability({ email: l.email, emailStatus: l.email_status, phone: l.phone })]}</td>
                              <td role="cell" className="col-span-2 break-all py-1.5 xl:pr-2">
                                {l.email ?? ""}
                                {l.email && (
                                  <span className="ml-1 text-xs text-slate-500">
                                    {l.email_status ? EMAIL_STATUS_LABEL[l.email_status] : "Not checked"}
                                  </span>
                                )}
                                {l.contact_id && <span className="ml-1 text-xs text-emerald-700">in contacts</span>}
                              </td>
                              <td role="cell" className="col-span-2 py-1.5 xl:pr-2">{l.phone ?? ""}</td>
                              <td role="cell" className="col-span-2 break-all py-1.5 text-xs">
                                {l.website ? (
                                  <a href={l.website} target="_blank" rel="noopener noreferrer nofollow" className="text-sky-700 hover:underline">
                                    {l.website.replace(/^https?:\/\//, "").slice(0, 40)}
                                  </a>
                                ) : (
                                  ""
                                )}
                                <span className="ml-1 text-slate-500">{l.site_status === "pending" ? "unread" : l.site_status}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </form>
                {canWrite && (
                  <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                    <form action={saveSearch} className="flex items-end gap-2">
                      <input type="hidden" name="search" value={current.id} />
                      <Field label="Save this search as">
                        <Input name="name" maxLength={80} defaultValue={current.name ?? ""} />
                      </Field>
                      <Button type="submit" variant="secondary">
                        Save
                      </Button>
                    </form>
                    <form action={deleteSearch}>
                      <input type="hidden" name="search" value={current.id} />
                      <Button type="submit" variant="danger">
                        Delete search
                      </Button>
                    </form>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
