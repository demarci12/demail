import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { getT } from "@/lib/i18n/server";
import { tLabel } from "@/lib/i18n";
import { MAX_RESULTS } from "@/lib/leads/places";
import { ChevronDown, Download, MapPin, Search, Star, Trash2, UserPlus } from "lucide-react";
import { Alert, PageStrip, SectionLabel } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button, buttonClass } from "@/components/ui/button";
import { SelectAll } from "../contacts/select-all";
import { Field, Input, Select } from "@/components/ui/input";
import { reachability, type Reach } from "@/lib/leads/score";
import { isForeignEmail } from "@/lib/leads/pick";
import { leadProviders } from "@/lib/leads/providers";
import { hasOverture } from "@/lib/leads/run";
import { LeadMap } from "./lead-map";
import { SearchFilters } from "./search-filters";
import { FindEmails } from "./find-emails";
import { addLeadsToContacts, deleteSearch, saveLeadSettings, saveSearch, searchLeads } from "./actions";

// A search over busy map servers and a batch of websites both run in server actions on this page.
export const maxDuration = 120;

type Params = { s?: string; min?: string; reach?: string; fresh?: string; error?: string; msg?: string; label?: string };
type Search = { id: string; provider: string; place: string; category: string; latitude: number; longitude: number; radius_m: number; name: string | null; saved: boolean; result_count: number; created_at: string };
type Lead = {
  id: string; name: string; category: string | null; address: string | null; latitude: number | null; longitude: number | null; website: string | null; phone: string | null;
  email: string | null; email_status: "valid" | "risky" | "invalid" | "unknown" | null; owner_name: string | null; site_status: string; score: number; contact_id: string | null; read_at: string | null;
};
const REACHES: Reach[] = ["verified_email", "email", "phone", "none"];
const UUID = /^[0-9a-f-]{36}$/i;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  const sp = await searchParams;
  const t = await getT();
  const sel = UUID.test(sp.s ?? "") ? (sp.s as string) : null;
  const min = Math.min(100, Math.max(0, Number.parseInt(sp.min ?? "0", 10) || 0));
  const reachFilter = REACHES.find((r) => r === sp.reach) ?? "";
  // The lead tables are newer than the generated database types, so reads go through an untyped view of the client.
  const db = supabase as unknown as { from(t: string): ReturnType<typeof supabase.from> };
  const [{ data: recent }, { data: kept }, { data: opened }, { data: settings }, { data: labels }, { data: usage }] = await Promise.all([
    db.from("lead_searches").select("*").eq("organization_id", org.id).order("created_at", { ascending: false }).limit(30),
    // Saved searches and the one being opened stay reachable however many newer ones there are.
    db.from("lead_searches").select("*").eq("organization_id", org.id).eq("saved", true).order("created_at", { ascending: false }).limit(100),
    sel ? db.from("lead_searches").select("*").eq("organization_id", org.id).eq("id", sel).limit(1) : Promise.resolve({ data: [] }),
    db.from("lead_settings").select("*").eq("organization_id", org.id).maybeSingle(),
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    db.from("lead_usage").select("searches, google_searches, sites").eq("organization_id", org.id).eq("day", new Date().toISOString().slice(0, 10)).maybeSingle(),
  ]);
  const list = [...new Map(([...(recent ?? []), ...(kept ?? []), ...(opened ?? [])] as unknown as Search[]).map((s) => [s.id, s])).values()]
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const current = list.find((s) => s.id === sel) ?? null;
  const cfg = (settings ?? { daily_search_limit: 30, daily_site_limit: 200, google_enabled: false, google_daily_limit: 20 }) as { daily_search_limit: number; daily_site_limit: number; google_enabled: boolean; google_daily_limit: number };
  const used = (usage ?? { searches: 0, google_searches: 0, sites: 0 }) as { searches: number; google_searches: number; sites: number };
  const { data: rows } = current ? await db.from("leads").select("*").eq("organization_id", org.id).eq("search_id", current.id).order("score", { ascending: false }).limit(500) : { data: [] };
  const all = (rows ?? []) as unknown as Lead[];
  const leads = all.filter((l) => l.score >= min && (!sp.fresh || !l.contact_id) && (!reachFilter || reachability({ email: l.email, emailStatus: l.email_status, phone: l.phone }) === reachFilter));
  const pins = leads.filter((l) => l.latitude !== null && l.longitude !== null).map((l) => ({ id: l.id, name: l.name, lat: l.latitude as number, lng: l.longitude as number, score: l.score }));
  const pending = all.filter((l) => !l.read_at && (l.site_status === "pending" || l.site_status === "none")).length;
  const providers = leadProviders(cfg.google_enabled);
  const withEmail = all.filter((l) => l.email && l.email_status !== "invalid").length;
  const geoapifyEnabled = providers.geoapify.configured;
  const overtureEnabled = await hasOverture();

  const rail = "flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:px-6 lg:px-5";
  const reachTone: Record<Reach, string> = { verified_email: "border-emerald-200 bg-emerald-50 text-emerald-700", email: "border-sky-200 bg-sky-50 text-sky-700", phone: "border-amber-200 bg-amber-50 text-amber-700", none: "border-slate-200 bg-white text-slate-500" };
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip
        label={t("lf.title")}
        actions={current ? (
          <Link href={`/app/leads/export?s=${current.id}`} prefetch={false} className={buttonClass("secondary")}>
            <Download aria-hidden="true" className="size-3.5" />
            {t("lf.export")}
          </Link>
        ) : undefined}
      >
        {current ? t("lf.summary", { place: current.place, km: current.radius_m / 1000, n: current.result_count, emails: withEmail }) : t("lf.tagline")}
      </PageStrip>
      {(sp.error || sp.msg || (sel && !current)) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {sel && !current && !sp.error && !sp.msg && <Alert>{t("lf.notHere")}</Alert>}
          {sp.error && <Alert>{sp.error}</Alert>}
          {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
          {sp.msg && sp.label && UUID.test(sp.label) && (
            <Link href={`/app/campaigns/guided?audience=label:${sp.label}`} className={buttonClass("primary", "self-start")}>{t("ci.next")}</Link>
          )}
        </div>
      )}
      {current && current.result_count >= MAX_RESULTS && (
        <p className="px-4 pt-3 text-[12px] text-slate-600 sm:px-6 lg:px-8">{t("lf.capped", { n: MAX_RESULTS })}</p>
      )}
      <div className="grid lg:grid-cols-[20rem_minmax(0,1fr)]">
        <aside aria-label={t("lf.controls")} className="flex min-w-0 flex-col border-slate-200 bg-[var(--sidebar)] lg:border-r">
          <form id="lead-search" action={searchLeads} className={`${rail} scroll-mt-28`} tabIndex={-1}>
            <SectionLabel>{t("lf.new")}</SectionLabel>
            <Field label={t("lf.place")}>
              <Input name="place" required minLength={2} maxLength={200} placeholder={t("lf.placeHint")} defaultValue={current?.place ?? ""} />
            </Field>
            <Field label={t("lf.radius")}>
              <Input name="radius_km" type="number" step="0.1" min="0.1" max="25" defaultValue={current ? current.radius_m / 1000 : 2} required />
            </Field>
            <SearchFilters key={current?.id ?? "new"} initialCategory={current?.category ?? "shops"}
              initialProvider={current?.provider} geoapifyEnabled={geoapifyEnabled} googleEnabled={providers.google.enabled} overtureEnabled={overtureEnabled} />
            <Button type="submit" disabled={!canWrite}>
              <Search aria-hidden="true" className="size-3.5" />
              {t("lf.search")}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-[10px] tracking-[0.14em] text-slate-500 uppercase">{t("lf.searches")}</div>
                <div className="font-mono text-[12px] text-slate-900">{used.searches} / {cfg.daily_search_limit}</div>
              </div>
              <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                <div className="text-[10px] tracking-[0.14em] text-slate-500 uppercase">{t("lf.sitesRead")}</div>
                <div className="font-mono text-[12px] text-slate-900">{used.sites} / {cfg.daily_site_limit}</div>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              {t("lf.sourceNote")}
            </p>
            {overtureEnabled && <p className="text-[11px] text-slate-500">© <a href="https://docs.overturemaps.org/attribution/" className="underline">Overture Maps Foundation</a></p>}
            {geoapifyEnabled && <p className="text-[11px] text-slate-500">© <a href="https://www.geoapify.com/" className="underline">Geoapify</a>, OpenStreetMap contributors</p>}
          </form>
          <div className={rail}>
            <SectionLabel>{t("lf.searches")}</SectionLabel>
            {list.length === 0 ? (
              <p className="text-[12px] text-slate-500">{t("lf.noSearches")}</p>
            ) : (
              <ul className="-mx-2 flex flex-col">
                {list.map((s) => (
                  <li key={s.id}>
                    <Link href={`/app/leads?s=${s.id}#lead-map`} aria-current={s.id === sel ? "true" : undefined}
                      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] ${s.id === sel ? "bg-slate-200/70 font-medium text-slate-900" : "text-slate-700 hover:bg-slate-100"}`}>
                      {s.saved ? <Star aria-hidden="true" className="size-3.5 shrink-0 fill-amber-400 text-amber-400" /> : <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-slate-400" />}
                      <span className="min-w-0 flex-1 truncate">{s.saved && s.name ? s.name : `${s.place}, ${tLabel(t, "lf.cat", s.category)}`}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-600">{s.result_count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {canManage && (
            <details className={`${rail} group`}>
              <summary className="flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
                <SectionLabel>{t("lf.settings")}</SectionLabel>
                <ChevronDown aria-hidden="true" className="size-4 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              <form action={saveLeadSettings} className="flex flex-col gap-2">
                <Field label={t("lf.searchesDay")}>
                  <Input name="daily_search_limit" type="number" min="1" max="1000" defaultValue={cfg.daily_search_limit} />
                </Field>
                <Field label={t("lf.sitesDay")}>
                  <Input name="daily_site_limit" type="number" min="1" max="5000" defaultValue={cfg.daily_site_limit} />
                </Field>
                <label className="flex items-center gap-2 text-[13px] text-slate-700">
                  <input type="checkbox" name="google_enabled" defaultChecked={cfg.google_enabled} className="wb-check" /> {t("lf.allowGoogle")}
                </label>
                <Field label={t("lf.googleDay")}>
                  <Input name="google_daily_limit" type="number" min="1" max="500" defaultValue={cfg.google_daily_limit} />
                </Field>
                <Field label={t("lf.googleKey")}>
                  <Input name="google_key" type="password" autoComplete="off" maxLength={500} />
                </Field>
                <Button type="submit" variant="secondary">{t("lf.saveSettings")}</Button>
              </form>
            </details>
          )}
        </aside>
        <div className="flex min-w-0 flex-col">
          <div id="lead-map" tabIndex={-1} className="scroll-mt-28 border-b border-slate-200">
            <LeadMap key={current?.id ?? "new"} pins={pins} center={current ? [current.latitude, current.longitude] : [47.16, 19.5]}
              radiusM={current?.radius_m} searchFormId={canWrite ? "lead-search" : undefined} savedPlace={current?.place} />
          </div>
          {!current ? (
            <div className="px-4 py-12 text-center sm:px-6 lg:px-8">
              <MapPin aria-hidden="true" className="mx-auto mb-2 size-6 text-slate-300" />
              <p className="text-[13px] font-medium text-slate-900">{t("lf.emptyTitle")}</p>
              <p className="mx-auto mt-1 max-w-md text-[12px] text-slate-500">{t("lf.emptyText")}</p>
            </div>
          ) : (
            <>
              <form className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 sm:px-6 lg:px-8">
                <h2 id="lead-results" tabIndex={-1} className="mr-2 scroll-mt-28 text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("lf.results")}</h2>
                <input type="hidden" name="s" value={current.id} />
                <label className="flex items-center gap-1.5 text-[12px] text-slate-500">
                  {t("lf.minScore")}
                  <Input name="min" type="number" min="0" max="100" defaultValue={min} className="h-8 w-20!" />
                </label>
                <Select name="reach" defaultValue={reachFilter} aria-label={t("lf.reach")} className="h-8 w-auto!">
                  <option value="">{t("lf.anyReach")}</option>
                  {REACHES.map((r) => <option key={r} value={r}>{t(`lf.reach.${r}`)}</option>)}
                </Select>
                <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
                  <input type="checkbox" name="fresh" value="1" defaultChecked={!!sp.fresh} className="wb-check" /> {t("lf.fresh")}
                </label>
                <Button type="submit" variant="secondary">{t("lf.filter")}</Button>
                <span className="ml-auto font-mono text-[11px] text-slate-500">{t("lf.shown", { n: leads.length, total: all.length })}</span>
              </form>
              <form>
                <input type="hidden" name="search" value={current.id} />
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/60 px-4 py-2 sm:px-6 lg:px-8">
                    <FindEmails key={current.id} searchId={current.id} unread={pending} />
                    <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" />
                    <Select name="label" defaultValue="" aria-label={t("lf.label")} className="h-8 w-40!">
                      <option value="">{t("lf.label")}</option>
                      {(labels ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </Select>
                    <Input name="label_name" aria-label={t("lf.newLabel")} placeholder={t("lf.newLabel")} maxLength={60} className="h-8 w-40!" />
                    <Button type="submit" formAction={addLeadsToContacts} variant={pending > 0 ? "secondary" : "primary"}>
                      <UserPlus aria-hidden="true" className="size-3.5" />
                      {t("lf.add")}
                    </Button>
                  </div>
                )}
                {leads.length === 0 ? (
                  <p className="px-4 py-10 text-center text-[13px] text-slate-500 sm:px-6 lg:px-8">{t("lf.noMatch")}</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead className="border-b border-slate-200 bg-slate-50/60">
                        <tr className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                          <th scope="col" className="w-10 py-2 pl-4 sm:pl-6 lg:pl-8">{canWrite && <SelectAll />}</th>
                          <th scope="col" className="px-3 py-2 font-medium">{t("lf.name")}</th>
                          <th scope="col" className="px-3 py-2 font-medium">{t("lf.score")}</th>
                          <th scope="col" className="hidden px-3 py-2 font-medium sm:table-cell">{t("lf.reach")}</th>
                          <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">{t("lf.email")}</th>
                          <th scope="col" className="hidden px-3 py-2 font-medium xl:table-cell">{t("lf.phone")}</th>
                          <th scope="col" className="hidden py-2 pr-4 pl-3 font-medium sm:pr-6 lg:table-cell lg:pr-8">{t("lf.website")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leads.map((l) => {
                          const reach = reachability({ email: l.email, emailStatus: l.email_status, phone: l.phone });
                          const emailNote = l.email && (
                            <>
                              <div className="text-[11px] text-slate-500">{t(`lf.es.${l.email_status ?? "none"}`)}</div>
                              {l.email_status !== "invalid" && isForeignEmail(l.email, l.website) && (
                                <div className="max-w-56 text-[11px] whitespace-normal text-amber-700">{t("lf.foreignEmail")}</div>
                              )}
                            </>
                          );
                          return (
                            <tr key={l.id} id={`lead-${l.id}`} tabIndex={-1}
                              className="scroll-mt-28 border-b border-slate-100 align-top hover:bg-slate-50 target:bg-sky-50 has-checked:bg-sky-50/60 focus-visible:outline-2 focus-visible:outline-sky-700">
                              <td className="py-2.5 pl-4 sm:pl-6 lg:pl-8">
                                {canWrite && <input type="checkbox" name="id" value={l.id} aria-label={t("lf.select", { name: l.name })} className="wb-check" />}
                              </td>
                              <td className="max-w-72 px-3 py-2">
                                <div className="truncate font-medium text-slate-900">{l.name}</div>
                                <div className="truncate text-[12px] text-slate-500">{[l.category, l.owner_name].filter(Boolean).join(", ")}</div>
                                {/* The columns a narrow screen hides. */}
                                {l.email && <div className="mt-1 text-[12px] md:hidden"><span className="[overflow-wrap:anywhere] text-slate-900">{l.email}</span>{emailNote}</div>}
                                {l.phone && <a href={`tel:${l.phone.replace(/[^\d+]/g, "")}`} className="mt-0.5 block w-fit text-[12px] text-sky-700 xl:hidden">{l.phone}</a>}
                                {l.website && <a href={l.website} target="_blank" rel="noopener noreferrer nofollow" className="mt-0.5 block truncate text-[12px] text-sky-700 lg:hidden">{l.website.replace(/^https?:\/\//, "").slice(0, 40)}</a>}
                                {l.contact_id && <span className="text-[11px] text-emerald-700">{t("lf.inContacts")}</span>}
                              </td>
                              <td className="px-3 py-2">
                                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-slate-900">
                                  <span aria-hidden="true" className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-slate-100 sm:block"><span className="block h-full rounded-full bg-sky-500" style={{ width: `${l.score}%` }} /></span>
                                  {l.score}
                                </span>
                              </td>
                              <td className="hidden px-3 py-2 whitespace-nowrap sm:table-cell">
                                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] ${reachTone[reach]}`}>{t(`lf.reach.${reach}`)}</span>
                              </td>
                              <td className="hidden max-w-60 px-3 py-2 md:table-cell">
                                <div className="truncate">{l.email ?? ""}</div>
                                {emailNote}
                              </td>
                              <td className="hidden px-3 py-2 whitespace-nowrap xl:table-cell">{l.phone ?? ""}</td>
                              <td className="hidden max-w-56 py-2 pr-4 pl-3 text-[12px] sm:pr-6 lg:table-cell lg:pr-8">
                                {l.website && (
                                  <a href={l.website} target="_blank" rel="noopener noreferrer nofollow" className="block truncate text-sky-700 hover:underline">
                                    {l.website.replace(/^https?:\/\//, "").slice(0, 40)}
                                  </a>
                                )}
                                <span className="text-slate-500">{l.site_status === "none" && !l.read_at ? t("lf.site.unlisted") : tLabel(t, "lf.site", l.site_status)}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </form>
              {canWrite && (
                <div className="flex flex-wrap items-end gap-2 px-4 py-4 sm:px-6 lg:px-8">
                  <form action={saveSearch} className="flex items-end gap-2">
                    <input type="hidden" name="search" value={current.id} />
                    <Field label={t("lf.saveAs")}>
                      <Input name="name" maxLength={80} defaultValue={current.name ?? ""} />
                    </Field>
                    <Button type="submit" variant="secondary">
                      <Star aria-hidden="true" className="size-3.5" />
                      {t("lf.save")}
                    </Button>
                  </form>
                  <ConfirmRemove action={deleteSearch} variant="ghost" className="ml-auto" label={<><Trash2 aria-hidden="true" className="size-3.5" />{t("lf.delete")}</>}
                    warning={t("lf.deleteSure")} confirm={t("lf.deleteYes")}>
                    <input type="hidden" name="search" value={current.id} />
                  </ConfirmRemove>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
