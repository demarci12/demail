import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { FilteredLabelForm } from "./filtered-label-form";
import { ExportButton } from "./export-button";
import { Filter, Plus, Search, Tag, Upload } from "lucide-react";
import { Alert } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import type { Json } from "@/lib/database.types";
import { filtersToRules, rulesOrNull } from "@/lib/segments/filters";
import { rulesSchema } from "@/lib/segments/rules";
import { bulkContacts } from "./bulk-actions";
import { createLabel } from "./actions";
import { SelectAll } from "./select-all";
import { SelectionBar } from "./selection-bar";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";

// Bulk research keeps running after the answer is sent.
export const maxDuration = 60;

const PAGE_SIZE = 50;
const VERIFY = new Set(["valid", "risky", "invalid", "unknown", "unverified"]);
const UUID = /^[0-9a-f-]{36}$/i;

type Params = { q?: string; page?: string; label?: string; subscribed?: string; company?: string; segment?: string; verify?: string; error?: string; msg?: string };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { supabase, org, canManage, canWrite } = await getOrgContext();
  const sp = await searchParams;
  const t = await getT();
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const q = (sp.q ?? "").trim().slice(0, 200);
  const [{ data: labels }, { data: segments }, { data: campaigns }] = await Promise.all([
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("segments").select("id, name, rules").eq("organization_id", org.id).order("name"),
    supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).neq("status", "completed").order("created_at", { ascending: false }),
  ]);
  const label = labels?.find((l) => l.id === sp.label);
  const segment = segments?.find((s) => s.id === sp.segment);
  const subscribed = sp.subscribed === "yes" || sp.subscribed === "no" ? sp.subscribed : "";
  const company = (sp.company ?? "").trim().slice(0, 200);
  const verify = ["valid", "risky", "invalid", "unknown", "unverified"].includes(sp.verify ?? "") ? (sp.verify as string) : "";
  const filters = rulesOrNull(filtersToRules({ label: label?.id, subscribed, company, verify })) as unknown as Json | null;
  const segmentRules = segment ? rulesSchema.safeParse(segment.rules).data : null;
  const unresolved = (sp.label && !label) || (sp.segment && !segmentRules?.conditions.length) ||
    (sp.subscribed && !subscribed) || (sp.verify && !verify) ||
    segmentRules?.conditions.some(rule => rule.field === "label" && !labels?.some(item => item.id === rule.value.toLowerCase()));
  if (unresolved) return <Alert>{t("contacts.badFilter")} <Link href="/app/contacts" className="underline">{t("contacts.title")}</Link></Alert>;

  const columns = "id, email, first_name, last_name, company, subscribed, verify_status";
  const [first, last] = [(page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1];
  // The unfiltered list skips the search function, which reads every contact before it can sort them.
  const { data: contacts, count } = segmentRules || filters || q
    ? await supabase
        .rpc("contacts_search", { p_org: org.id, p_rules: segmentRules ?? filters, p_extra: segmentRules ? filters : null, p_q: q || null }, { count: "exact" })
        .select(columns)
        .range(first, last)
    : await supabase.from("contacts").select(columns, { count: "exact" }).eq("organization_id", org.id)
        .order("created_at", { ascending: false }).order("id").range(first, last);
  if (!contacts || count === null) return <Alert>{t("contacts.unavailable")}</Alert>;
  const total = count;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const query = (p: number | null) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (label) params.set("label", label.id);
    if (subscribed) params.set("subscribed", subscribed);
    if (company) params.set("company", company);
    if (verify) params.set("verify", verify);
    if (segment && UUID.test(segment.id)) params.set("segment", segment.id);
    if (p) params.set("page", String(p));
    return params.toString();
  };
  const exportUrl = `/app/contacts/export${query(null) ? `?${query(null)}` : ""}`;
  const here = `/app/contacts${query(page) ? `?${query(page)}` : ""}`;
  const filtered = !!(q || label || subscribed || company || segment || verify);

  const verifyTone: Record<string, string> = {
    valid: "border-emerald-200 bg-emerald-50 text-emerald-700",
    risky: "border-amber-200 bg-amber-50 text-amber-700",
    invalid: "border-red-200 bg-red-50 text-red-700",
  };
  const strip = "border-b border-slate-200 px-4 sm:px-6 lg:px-8";
  const compact = "h-8 w-auto! min-w-0";

  return (
    <div className="-mx-4 -my-6 flex flex-col pb-24 sm:-mx-6 lg:-mx-8">
      <div className={`flex min-h-12 flex-wrap items-center gap-3 py-2 ${strip}`}>
        <h1 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("contacts.title")}</h1>
        <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
        <span className="text-[13px] text-slate-700 tabular-nums">{total === 1 ? t("contacts.totalOne") : t("contacts.total", { n: total })}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Link href="/app/segments" className={buttonClass("secondary")}>
            <Filter aria-hidden="true" className="size-3.5" />
            {t("contacts.segments")}
          </Link>
          <ExportButton href={exportUrl} workspace={org.id} />
          {canWrite && (
            <>
              <Link href="/app/contacts/import" className={buttonClass("secondary")}>
                <Upload aria-hidden="true" className="size-3.5" />
                {t("contacts.import")}
              </Link>
              <Link href="/app/contacts/new" className={buttonClass("primary")}>
                <Plus aria-hidden="true" className="size-4" />
                {t("contacts.add")}
              </Link>
            </>
          )}
        </div>
      </div>

      {(sp.error || sp.msg) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {sp.error && <Alert>{sp.error}</Alert>}
          {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
        </div>
      )}

      <form role="search" className={`flex flex-wrap items-center gap-2 py-2 ${strip}`}>
        <label className="relative w-full sm:w-64">
          <span className="sr-only">{t("contacts.search")}</span>
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
          <Input name="q" type="search" defaultValue={q} placeholder={t("contacts.search")} className="pl-8" />
        </label>
        <Select name="label" defaultValue={label?.id ?? ""} aria-label={t("contacts.label")} className={compact}>
          <option value="">{t("contacts.label.all")}</option>
          {(labels ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </Select>
        <Select name="subscribed" defaultValue={subscribed} aria-label={t("contacts.subscription")} className={compact}>
          <option value="">{t("contacts.subscription.any")}</option>
          <option value="yes">{t("contacts.subscribed")}</option>
          <option value="no">{t("contacts.unsubscribed")}</option>
        </Select>
        <Select name="verify" defaultValue={verify} aria-label={t("contacts.verification")} className={compact}>
          <option value="">{t("contacts.verification.any")}</option>
          {(["valid", "risky", "invalid", "unknown", "unverified"] as const).map((v) => <option key={v} value={v}>{t(`contacts.verify.${v}`)}</option>)}
        </Select>
        <Select name="segment" defaultValue={segment?.id ?? ""} aria-label={t("contacts.segment")} className={compact}>
          <option value="">{t("contacts.segment.none")}</option>
          {(segments ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Input name="company" defaultValue={company} placeholder={t("contacts.company")} className="h-8 w-40!" />
        <Button type="submit" variant="secondary">{t("contacts.filter")}</Button>
        {filtered && <Link href="/app/contacts" className="text-[13px] text-sky-700 hover:underline">{t("contacts.clear")}</Link>}
      </form>

      {canWrite && filtered && total > 0 && labels && labels.length > 0 && (
        <FilteredLabelForm key={org.id + query(null)} workspace={org.id} search={query(null)} labels={labels} total={total} />
      )}
      <form key={org.id + here} action={bulkContacts}>
        <input type="hidden" name="return" value={here} />
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-b border-slate-200 bg-slate-50/60 text-left">
              <tr className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">
                <th scope="col" className="w-10 py-2 pl-4 sm:pl-6 lg:pl-8"><SelectAll /></th>
                <th scope="col" className="px-3 py-2 font-medium">{t("contacts.col.contact")}</th>
                <th scope="col" className="hidden px-3 py-2 font-medium md:table-cell">{t("contacts.col.company")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("contacts.col.status")}</th>
                <th scope="col" className="hidden py-2 pr-4 pl-3 font-medium sm:table-cell sm:pr-6 lg:pr-8">{t("contacts.col.verification")}</th>
              </tr>
            </thead>
            <tbody>
              {(contacts ?? []).map((c) => {
                const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
                const status = c.verify_status && VERIFY.has(c.verify_status) ? c.verify_status : "unverified";
                return (
                  <tr key={c.id} className="border-b border-slate-100 transition-colors hover:bg-slate-50 has-checked:bg-sky-50/60">
                    <td className="py-2 pl-4 sm:pl-6 lg:pl-8">
                      <input type="checkbox" name="id" value={c.id} className="wb-check" aria-label={t("contacts.select", { email: c.email })} />
                    </td>
                    <td className="max-w-0 px-3 py-2">
                      <Link href={`/app/contacts/${c.id}`} className="group flex min-w-0 items-center gap-2.5">
                        <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-sky-50 text-[10px] font-semibold text-sky-700 uppercase">
                          {(name || c.email).replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("") || "?"}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900 group-hover:text-sky-700">{name || c.email}</span>
                          {name && <span className="block truncate text-[12px] text-slate-500">{c.email}</span>}
                          {(status === "invalid" || status === "risky") && (
                            <span className={`mt-0.5 inline-flex rounded-full border px-2 py-0.5 text-[11px] sm:hidden ${verifyTone[status] ?? ""}`}>{t(`contacts.verify.${status}` as MessageKey)}</span>
                          )}
                        </span>
                      </Link>
                    </td>
                    <td className="hidden max-w-48 truncate px-3 py-2 text-slate-600 md:table-cell">{c.company}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <span aria-hidden="true" className={`size-1.5 rounded-full ${c.subscribed ? "bg-emerald-500" : "bg-slate-300"}`} />
                        {c.subscribed ? t("contacts.subscribed") : t("contacts.unsubscribed")}
                      </span>
                    </td>
                    <td className="hidden py-2 pr-4 pl-3 sm:table-cell sm:pr-6 lg:pr-8">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] ${verifyTone[status] ?? "border-slate-200 bg-white text-slate-500"}`}>
                        {t(`contacts.verify.${status}` as MessageKey)}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {(contacts ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                    {filtered ? t("contacts.none.filtered") : t("contacts.none")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <SelectionBar>
          <ExportButton href={exportUrl} workspace={org.id} selected />
          <Select name="op" defaultValue="label_add" className={compact} aria-label={t("contacts.bulk.action")}>
            <option value="label_add">{t("contacts.bulk.label_add")}</option>
            <option value="label_remove">{t("contacts.bulk.label_remove")}</option>
            <option value="enroll">{t("contacts.bulk.enroll")}</option>
            <option value="enrich_phone">{t("contacts.bulk.enrich_phone")}</option>
            <option value="enrich_email">{t("contacts.bulk.enrich_email")}</option>
            {canWrite && <option value="research">{t("contacts.bulk.research")}</option>}
            <option value="consensus">{t("contacts.bulk.consensus")}</option>
            {canWrite && <option value="block">{t("contacts.bulk.block")}</option>}
            {canManage && <option value="delete">{t("contacts.bulk.delete")}</option>}
          </Select>
          <Select name="label" defaultValue="" className={compact} aria-label={t("contacts.bulk.labelFor")}>
            <option value="">{t("contacts.bulk.labelHint")}</option>
            {(labels ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </Select>
          <Select name="campaign" defaultValue="" className={compact} aria-label={t("contacts.bulk.campaignFor")}>
            <option value="">{t("contacts.bulk.campaignHint")}</option>
            {(campaigns ?? []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}
          </Select>
          <Button type="submit">{t("contacts.bulk.apply")}</Button>
        </SelectionBar>
      </form>

      <div className={`flex flex-wrap items-center justify-between gap-3 py-3 text-[12px] text-slate-500 ${strip}`}>
        <span className="tabular-nums">{t("contacts.count", { total, page: Math.min(page, pages), pages })}</span>
        <span className="flex gap-1">
          {page > 1 && <Link href={`/app/contacts?${query(page - 1)}`} className={buttonClass("secondary", "h-7")}>{t("contacts.prev")}</Link>}
          {page < pages && <Link href={`/app/contacts?${query(page + 1)}`} className={buttonClass("secondary", "h-7")}>{t("contacts.next")}</Link>}
        </span>
      </div>
      {canWrite && (
        <form action={createLabel.bind(null, "/app/contacts")} className="flex max-w-md items-center gap-2 px-4 pt-4 sm:px-6 lg:px-8">
          <Tag aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
          <Input name="name" placeholder={t("contacts.newLabel")} maxLength={60} required />
          <Button type="submit" variant="secondary">{t("contacts.addLabel")}</Button>
        </form>
      )}
    </div>
  );
}
