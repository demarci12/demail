"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { briefFields, briefValue, fillBrief } from "@/lib/campaign-brief";
import type { TemplateEmail } from "@/lib/campaign-templates";
import { useT } from "@/lib/i18n/client";
import { renderEmailPreview, SAMPLE_CONTACT } from "@/lib/merge";

export function Brief({ emails, onApply }: { emails: TemplateEmail[]; onApply: (emails: TemplateEmail[]) => void }) {
  const t = useT();
  const [values, setValues] = useState(new Map<string, string>());
  const fields = briefFields(emails);
  if (!fields.length) return null;
  const answers = new Map<string, string>();
  let invalid = false;
  for (const field of fields) {
    const value = values.get(field);
    if (!value?.trim()) continue;
    const parsed = briefValue.safeParse(value);
    if (parsed.success) answers.set(field, parsed.data);
    else invalid = true;
  }
  const filled = fillBrief(emails, answers);
  const tooLong = filled.some(e => e.subject.length > 500 || e.body.length > 20000);
  return (
    <details className="rounded-lg border border-sky-200 bg-sky-50/40 p-4 text-[13px]">
      <summary className="cursor-pointer font-semibold text-sky-900">{t("gd.fill", { n: fields.length })}</summary>
      <p className="my-3 text-slate-600">{t("gd.fillHelp")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(field => <Field key={field} label={field.slice(1, -1)}>
          <Input maxLength={240} value={values.get(field) ?? ""}
            onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
            onChange={e => {
              const value = e.currentTarget.value;
              setValues(old => new Map(old).set(field, value));
            }} />
        </Field>)}
      </div>
      {(invalid || tooLong) && <p role="alert" className="mt-2 text-amber-900">{t(tooLong ? "gd.fillLong" : "gd.fillInvalid")}</p>}
      {answers.size > 0 && <div className="my-3 space-y-3">
        <p className="text-xs font-medium text-slate-600">{t("gd.fillPreview")}</p>
        {filled.map((email, i) => {
          const preview = renderEmailPreview(email.subject, email.body, SAMPLE_CONTACT);
          return <div key={i} className="rounded-md border border-slate-200 bg-white p-3 break-words">
            <h4 className="font-medium">{i + 1}. {preview.subject ?? email.subject}</h4>
            <p className="mt-2 whitespace-pre-wrap">{preview.body ?? email.body}</p>
          </div>;
        })}
      </div>}
      <Button className="mt-3" type="button" disabled={!answers.size || invalid || tooLong}
        onClick={() => { onApply(filled); setValues(new Map()); }}>{t("gd.fillApply")}</Button>
    </details>
  );
}
