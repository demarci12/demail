"use client";
import { useT } from "@/lib/i18n/client";

export type PickableTemplate = { id: string; name: string; subject: string; body: string };
// Copies a saved template into the subject and body of the form it sits in; the step keeps no link to it.
export function TemplatePicker({ templates }: { templates: PickableTemplate[] }) {
  const t = useT();
  if (templates.length === 0) return null;
  function apply(e: React.ChangeEvent<HTMLSelectElement>) {
    const tpl = templates.find((x) => x.id === e.target.value);
    const form = e.currentTarget.closest("form");
    e.currentTarget.value = "";
    if (!tpl || !form) return;
    const subject = form.querySelector<HTMLInputElement>('input[name="subject"]');
    const body = form.querySelector<HTMLTextAreaElement>('textarea[name="body_plain"]');
    if (subject) subject.value = tpl.subject;
    if (body) body.value = tpl.body;
    body?.focus();
  }
  return (
    <label className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
      {t("tp.startFrom")}
      <select defaultValue="" onChange={apply}
        className="h-8 max-w-full rounded-md border border-slate-200 bg-white px-2 text-[12.5px] focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none">
        <option value="">{t("tp.pick")}</option>
        {templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </label>
  );
}
