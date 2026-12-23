import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { getOrgContext } from "@/lib/org";
import { ChevronRight, FileText, Plus } from "lucide-react";
import { Alert, PageStrip } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createForm } from "./actions";
import { getT } from "@/lib/i18n/server";
export default async function FormsPage({ searchParams }: { searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  const { data: forms } = await supabase.from("forms").select("id, name, published, created_at").eq("organization_id", org.id).order("created_at", { ascending: false });
  const counts = await Promise.all(
    (forms ?? []).map(async (f) => {
      const { count } = await supabase.from("form_submissions").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("form_id", f.id);
      return count ?? 0;
    }),
  );
  const list = forms ?? [];
  const live = list.filter((f) => f.published).length;
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("nav.forms")}>
        <span className="tabular-nums">{list.length} total · {live} {t("fm.published").toLowerCase()}</span>
      </PageStrip>
      {(error || msg) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {error && <Alert>{error}</Alert>}
          {msg && <Alert tone="info">{msg}</Alert>}
        </div>
      )}
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/60 px-4 py-4 sm:px-6 lg:px-8">
        <p className="max-w-3xl text-[12px] text-slate-500">{t("fm.intro")}</p>
        {canWrite && <form action={createForm} className="flex max-w-xl gap-2">
          <Input name="name" placeholder={t("fm.namePlaceholder")} maxLength={100} required />
          <Button type="submit" className="shrink-0">
            <Plus aria-hidden="true" className="size-4" />
            {t("fm.create")}
          </Button>
        </form>}
      </div>
      <ul>
        {list.map((f, i) => (
          <li key={f.id} className="border-b border-slate-100">
            <Link href={`/app/forms/${f.id}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-slate-50 sm:px-6 lg:px-8">
              <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-md border ${f.published ? "border-sky-200 bg-sky-50 text-sky-700" : "border-slate-200 bg-white text-slate-400"}`}>
                <FileText className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-900 group-hover:text-sky-700">{f.name}</span>
                <span className="block text-[12px] text-slate-500"><LocalTime iso={new Date(f.created_at).toISOString()} style="day" /></span>
              </span>
              <span className="hidden font-mono text-[12px] text-slate-500 tabular-nums sm:block">
                {counts[i] === 1 ? t("fm.submission1", { n: counts[i] }) : t("fm.submissionN", { n: counts[i] })}
              </span>
              <span className={`inline-flex items-center gap-1.5 text-[10px] font-medium tracking-[0.1em] uppercase ${f.published ? "text-emerald-700" : "text-slate-500"}`}>
                <span aria-hidden="true" className={`size-1.5 rounded-full ${f.published ? "bg-emerald-500" : "bg-slate-300"}`} />
                {f.published ? t("fm.published") : t("fm.draft")}
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-slate-300 group-hover:text-slate-500" />
            </Link>
          </li>
        ))}
        {list.length === 0 && (
          <li className="px-4 py-12 text-center sm:px-6 lg:px-8">
            <FileText aria-hidden="true" className="mx-auto mb-2 size-6 text-slate-300" />
            <p className="text-[13px] font-medium text-slate-900">{t("fm.none")}</p>
            <p className="mx-auto mt-1 max-w-md text-[12px] text-slate-500">{t("fm.noneText")}</p>
          </li>
        )}
      </ul>
    </div>
  );
}
