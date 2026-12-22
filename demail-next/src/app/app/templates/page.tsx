import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { FileText, Plus, Search } from "lucide-react";
import { getOrgContext } from "@/lib/org";
import { getLocale, getT } from "@/lib/i18n/server";
import { templatePresets } from "@/lib/template-presets";
import { Alert, EmptyState, PageFrame, SectionLabel } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; msg?: string; error?: string }> }) {
  const sp = await searchParams;
  const { supabase, org, canWrite } = await getOrgContext();
  const [t, locale] = await Promise.all([getT(), getLocale()]);
  const q = (sp.q ?? "").trim().slice(0, 100);
  const { data, error } = await supabase.from("email_templates").select("id, name, category, subject, updated_at").eq("organization_id", org.id).order("updated_at", { ascending: false }).limit(500);
  const missing = error?.code === "42P01" || error?.code === "PGRST205";
  const all = data ?? [];
  const categories = [...new Set(all.map((x) => x.category).filter((c): c is string => !!c))].sort();
  const needle = q.toLowerCase();
  const rows = all.filter((x) => (!sp.category || x.category === sp.category) && (!needle || `${x.name} ${x.subject}`.toLowerCase().includes(needle)));
  const presets = templatePresets(locale);
  const date = new Intl.DateTimeFormat(locale === "hu" ? "hu-HU" : "en-US", { month: "short", day: "numeric" });
  const chip = (active: boolean) => `rounded-full border px-2.5 py-0.5 text-[12px] ${active ? "border-slate-900 text-slate-900" : "border-slate-200 text-slate-500 hover:border-slate-300"}`;
  const catHref = (c: string | null) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (c) p.set("category", c);
    const s = p.toString();
    return s ? `/app/templates?${s}` : "/app/templates";
  };

  return (
    <PageFrame
      label={t("tp.title")}
      meta={t(all.length === 1 ? "tp.count1" : "tp.countN", { n: all.length })}
      actions={canWrite && !missing ? <Link href="/app/templates/new" className={buttonClass("primary")}><Plus aria-hidden="true" className="size-3.5" />{t("tp.new")}</Link> : undefined}
    >
      {sp.msg && <Alert tone="info">{sp.msg}</Alert>}
      {sp.error && <Alert>{sp.error}</Alert>}
      {missing && <Alert tone="info">{t("tp.migration")}</Alert>}
      {error && !missing && <Alert>{t("tp.loadError")}</Alert>}
      <p className="max-w-prose text-[13px] text-slate-600">{t("tp.lead")}</p>

      {!missing && all.length > 0 && (
        <div className="flex flex-col gap-3">
          <form action="/app/templates" className="flex flex-wrap items-center gap-2">
            {sp.category && <input type="hidden" name="category" value={sp.category} />}
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400" />
              <input type="search" name="q" defaultValue={q} placeholder={t("tp.search")} aria-label={t("tp.search")}
                className="h-8 w-64 rounded-md border border-slate-200 bg-white pr-2 pl-8 text-[12.5px] focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none" />
            </div>
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-1" role="group" aria-label={t("tp.category")}>
                <Link href={catHref(null)} className={chip(!sp.category)} aria-current={!sp.category ? "true" : undefined}>{t("tp.allCategories")}</Link>
                {categories.map((c) => <Link key={c} href={catHref(c)} className={chip(sp.category === c)} aria-current={sp.category === c ? "true" : undefined}>{c}</Link>)}
              </div>
            )}
          </form>
          <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
            {rows.length === 0 ? (
              <p className="px-4 py-6 text-[12.5px] text-slate-500">{t("tp.noMatch")}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {rows.map((x) => (
                  <li key={x.id}>
                    <Link href={`/app/templates/${x.id}`} className="flex items-center gap-3 px-4 py-2.5 text-[12.5px] hover:bg-slate-50">
                      <FileText aria-hidden="true" className="size-4 shrink-0 text-slate-400" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-slate-900">{x.name}</span>
                        <span className="truncate text-slate-500">{x.subject}</span>
                      </span>
                      {x.category && <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 sm:inline">{x.category}</span>}
                      <span className="font-mono text-[11px] text-slate-500"><LocalTime iso={x.updated_at} locale={locale} style="md" /></span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {!missing && all.length === 0 && !error && (
        <EmptyState title={t("tp.emptyTitle")}>{t("tp.emptyBody")}</EmptyState>
      )}

      {!missing && canWrite && (
        <section className="flex flex-col gap-2">
          <SectionLabel>{t("tp.presets")}</SectionLabel>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {presets.map((p) => (
              <Link key={p.id} href={`/app/templates/new?preset=${p.id}`}
                className="flex flex-col gap-1 rounded-md border border-slate-200 bg-white p-3 text-[12.5px] transition-colors hover:border-sky-300 hover:bg-sky-50/40">
                <span className="text-[10px] font-medium tracking-[0.12em] text-slate-500 uppercase">{p.category}</span>
                <span className="font-medium text-slate-900">{p.name}</span>
                <span className="text-slate-500">{p.description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </PageFrame>
  );
}
