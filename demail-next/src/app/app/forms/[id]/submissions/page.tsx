import { LocalTime } from "@/components/ui/local-time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { fileDisplayName } from "@/lib/forms/files";
import { parseFields } from "@/lib/input";
import { buttonClass } from "@/components/ui/button";
import { PageStrip } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";
const PER_PAGE = 100;
// Answers are untrusted visitor text, so they render as plain React text, cut to 300 characters.
function answerText(value: unknown, t: Translate) {
  const text = typeof value === "boolean" ? (value ? t("fm.yes") : t("fm.no")) : typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}
export default async function FormSubmissionsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ id }, { page: rawPage }] = await Promise.all([params, searchParams]);
  const page = Math.min(10_000, Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1));
  const t = await getT();
  const { supabase, org } = await getOrgContext();
  const { data: form } = await supabase.from("forms").select("id, name, fields").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!form) notFound();
  const { count } = await supabase.from("form_submissions").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("form_id", form.id);
  const total = count ?? 0;
  const { data: rows } = await supabase
    .from("form_submissions")
    .select("id, contact_id, answers, consented, enrolled, optin_confirmed_at, created_at")
    .eq("organization_id", org.id)
    .eq("form_id", form.id)
    .order("created_at", { ascending: false })
    .order("id")
    .range((page - 1) * PER_PAGE, page * PER_PAGE - 1);
  const contactIds = [...new Set((rows ?? []).map((r) => r.contact_id))];
  const { data: contacts } = contactIds.length
    ? await supabase.from("contacts").select("id, email").eq("organization_id", org.id).in("id", contactIds)
    : { data: [] as { id: string; email: string }[] };
  const emailById = new Map((contacts ?? []).map((c) => [c.id, c.email]));
  const ids = (rows ?? []).map((r) => r.id);
  const { data: files } = ids.length
    ? await supabase.from("form_files").select("id, submission_id, field_key, original_name, content_type, size_bytes").eq("organization_id", org.id).eq("form_id", form.id).eq("status", "stored").in("submission_id", ids)
    : { data: [] as { id: string; submission_id: string; field_key: string; original_name: string; content_type: string; size_bytes: number }[] };
  const filesBySubmission = new Map<string, NonNullable<typeof files>>();
  for (const f of files ?? []) filesBySubmission.set(f.submission_id, [...(filesBySubmission.get(f.submission_id) ?? []), f]);
  const labelByKey = new Map((parseFields(form.fields) ?? []).map((f) => [f.key, f.label]));
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip label={t("fm.subTitle", { name: form.name })} back={{ href: `/app/forms/${form.id}`, text: t("fm.backForm") }}>
        <span className="tabular-nums">{total}</span>
      </PageStrip>
        <ul>
          {(rows ?? []).map((r) => {
            const answers = r.answers && typeof r.answers === "object" && !Array.isArray(r.answers) ? Object.entries(r.answers) : [];
            return (
              <li key={r.id} className="flex flex-col gap-1 border-b border-slate-100 px-4 py-3 text-[13px] hover:bg-slate-50/60 sm:px-6 lg:px-8">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-mono text-[11px] text-slate-500"><LocalTime iso={r.created_at} /></span>
                  <Link href={`/app/contacts/${r.contact_id}`} className="font-medium text-slate-900 hover:text-sky-700">
                    {emailById.get(r.contact_id) ?? t("fm.contact")}
                  </Link>
                  <span className="rounded-full border border-slate-200 px-1.5 py-px text-[11px] text-slate-600">{r.consented ? t("fm.consented") : t("fm.noConsent")}</span>
                  {r.enrolled && <span className="rounded-full border border-slate-200 px-1.5 py-px text-[11px] text-slate-600">{t("fm.enrolled")}</span>}
                  {r.optin_confirmed_at && <span className="rounded-full border border-slate-200 px-1.5 py-px text-[11px] text-slate-600">{t("fm.emailConfirmed")}</span>}
                </div>
                {(filesBySubmission.get(r.id) ?? []).map((f) => (
                  <p key={f.id} className="break-words text-slate-700">
                    {labelByKey.get(f.field_key) ?? f.field_key}:{" "}
                    <a href={`/app/forms/${form.id}/files/${f.id}`} className="text-sky-700 hover:underline">
                      {fileDisplayName(f.original_name, f.content_type)}
                    </a>{" "}
                    <span className="text-xs text-slate-500">{t("fm.fileInfo", { kb: Math.max(1, Math.round(f.size_bytes / 1024)) })}</span>
                  </p>
                ))}
                {answers.filter(([key]) => !(filesBySubmission.get(r.id) ?? []).some((f) => f.field_key === key)).map(([key, value]) => (
                  <p key={key} className="whitespace-pre-wrap break-words text-slate-700">
                    <span className="text-slate-500">{labelByKey.get(key) ?? key}:</span> {answerText(value, t)}
                  </p>
                ))}
              </li>
            );
          })}
          {(rows ?? []).length === 0 && <li className="px-4 py-12 text-center text-[13px] text-slate-500 sm:px-6 lg:px-8">{t("fm.noSubs")}</li>}
        </ul>
      {(page > 1 || total > page * PER_PAGE) && (
        <nav className="flex items-center gap-2 px-4 py-4 text-[13px] text-slate-600 sm:px-6 lg:px-8">
          {page > 1 && <Link href={`/app/forms/${form.id}/submissions?page=${page - 1}`} className={buttonClass("secondary")}>{t("contacts.prev")}</Link>}
          <span className="tabular-nums">{t("fm.subPage", { page, pages: Math.max(page, Math.ceil(total / PER_PAGE)) })}</span>
          {total > page * PER_PAGE && <Link href={`/app/forms/${form.id}/submissions?page=${page + 1}`} className={buttonClass("secondary")}>{t("contacts.next")}</Link>}
        </nav>
      )}
      {(rows ?? []).length === 100 && <p className="px-4 py-3 text-[11px] text-slate-500 sm:px-6 lg:px-8">{t("fm.newest")}</p>}
    </div>
  );
}
