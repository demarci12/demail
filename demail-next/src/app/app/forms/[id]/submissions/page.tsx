import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { fileDisplayName } from "@/lib/forms/files";
import { parseFields } from "@/lib/input";
import { Card, PageHeader } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import type { Translate } from "@/lib/i18n";
const when = (at: string) => `${new Date(at).toISOString().replace("T", " ").slice(0, 16)} UTC`;
// Answers are untrusted visitor text, so they render as plain React text, cut to 300 characters.
function answerText(value: unknown, t: Translate) {
  const text = typeof value === "boolean" ? (value ? t("fm.yes") : t("fm.no")) : typeof value === "string" ? value : JSON.stringify(value);
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}
export default async function FormSubmissionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getT();
  const { supabase, org } = await getOrgContext();
  const { data: form } = await supabase.from("forms").select("id, name, fields").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!form) notFound();
  const { data: rows } = await supabase
    .from("form_submissions")
    .select("id, contact_id, answers, consented, enrolled, optin_confirmed_at, created_at")
    .eq("organization_id", org.id)
    .eq("form_id", form.id)
    .order("created_at", { ascending: false })
    .limit(100);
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
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("fm.subTitle", { name: form.name })} />
      <Link href={`/app/forms/${form.id}`} className="-mt-4 text-sm text-sky-700 hover:underline">
        {t("fm.backForm")}
      </Link>
      <Card className="p-0">
        <ul>
          {(rows ?? []).map((r) => {
            const answers = r.answers && typeof r.answers === "object" && !Array.isArray(r.answers) ? Object.entries(r.answers) : [];
            return (
              <li key={r.id} className="flex flex-col gap-1 border-b border-slate-100 p-3 text-sm last:border-0">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="text-slate-500">{when(r.created_at)}</span>
                  <Link href={`/app/contacts/${r.contact_id}`} className="text-sky-700 hover:underline">
                    {emailById.get(r.contact_id) ?? t("fm.contact")}
                  </Link>
                  <span className="text-slate-500">{r.consented ? t("fm.consented") : t("fm.noConsent")}</span>
                  {r.enrolled && <span className="text-slate-500">{t("fm.enrolled")}</span>}
                  {r.optin_confirmed_at && <span className="text-slate-500">{t("fm.emailConfirmed")}</span>}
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
                    {labelByKey.get(key) ?? key}: {answerText(value, t)}
                  </p>
                ))}
              </li>
            );
          })}
          {(rows ?? []).length === 0 && <li className="p-4 text-sm text-slate-500">{t("fm.noSubs")}</li>}
        </ul>
      </Card>
      {(rows ?? []).length === 100 && <p className="text-xs text-slate-500">{t("fm.newest")}</p>}
    </div>
  );
}
