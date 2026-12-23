import { getT } from "@/lib/i18n/server";
import { SAMPLE_CONTACT, renderEmailPreview } from "@/lib/merge";
import { Alert, Card, PageFrame, SectionLabel } from "@/components/ui/card";
import { KeepForm } from "@/components/ui/keep-form";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { InsertFields, loadCustomFields } from "../campaigns/email-fields";
import { deleteTemplate, saveTemplate } from "./actions";

export type TemplateDraft = { id: string | null; name: string; category: string | null; subject: string; body: string };

// One editor for new and saved templates; the preview shows the last saved or chosen text with a sample contact.
export async function TemplateEditor({ draft, categories, canWrite, msg, error }: { draft: TemplateDraft; categories: string[]; canWrite: boolean; msg?: string; error?: string }) {
  const t = await getT();
  // An imported column stands for itself in the preview.
  const sample = { ...Object.fromEntries((await loadCustomFields()).map((name) => [name, name])), ...SAMPLE_CONTACT };
  const preview = draft.subject && draft.body ? renderEmailPreview(draft.subject, draft.body, sample) : null;
  return (
    <PageFrame label={draft.id ? draft.name : t("tp.new")} back={{ href: "/app/templates", text: t("tp.title") }} className="max-w-5xl">
      {msg && <Alert tone="info">{msg}</Alert>}
      {error && <Alert>{error}</Alert>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <KeepForm keep={`template:${draft.id ?? "new"}`} action={saveTemplate.bind(null, draft.id)} className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("tp.name")}>
                <Input name="name" required maxLength={120} defaultValue={draft.name} disabled={!canWrite} />
              </Field>
              <Field label={t("tp.category")}>
                <Input name="category" maxLength={40} defaultValue={draft.category ?? ""} list="template-categories" placeholder={t("tp.categoryPh")} disabled={!canWrite} />
              </Field>
            </div>
            <datalist id="template-categories">
              {categories.map((c) => <option key={c} value={c} />)}
            </datalist>
            <Field label={t("cm.subject")}>
              <Input name="subject" required maxLength={500} defaultValue={draft.subject} data-merge-target="" disabled={!canWrite} />
            </Field>
            <Field label={t("cm.body")}>
              <textarea name="body_plain" required rows={12} maxLength={20000} defaultValue={draft.body} data-merge-target="" disabled={!canWrite}
                className="w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none" />
            </Field>
            {canWrite && (
              <>
                <InsertFields />
                <p className="text-[12px] text-slate-500">{t("tp.fallbackHint")}</p>
                <div><Button type="submit">{draft.id ? t("tp.save") : t("tp.create")}</Button></div>
              </>
            )}
          </KeepForm>
        </Card>
        <aside className="flex flex-col gap-4">
          <Card className="flex flex-col gap-2">
            <SectionLabel>{t("tp.preview")}</SectionLabel>
            {!preview ? (
              <p className="text-[12.5px] text-slate-500">{t("tp.previewEmpty")}</p>
            ) : preview.missing.length > 0 ? (
              <p className="text-[12.5px] text-red-700">{t("cm.missingField", { fields: preview.missing.join(", "), example: "{{first_name|there}}" })}</p>
            ) : (
              <div className="text-[13px] [overflow-wrap:anywhere]">
                <p className="text-[11px] text-slate-500">{t("cm.previewFor", { to: String(SAMPLE_CONTACT.email) })}</p>
                <p className="mt-1 font-medium text-slate-900">{preview.subject}</p>
                <p className="mt-2 whitespace-pre-wrap text-slate-700">{preview.body}</p>
              </div>
            )}
            {draft.id && <p className="text-[11.5px] text-slate-500">{t("tp.previewSaved")}</p>}
          </Card>
          <Card className="flex flex-col gap-2 text-[12.5px] text-slate-600">
            <SectionLabel>{t("tp.useTitle")}</SectionLabel>
            <p>{t("tp.useBody")}</p>
          </Card>
          {draft.id && canWrite && (
            <Card className="flex flex-col gap-3">
              <h2 className="text-[10px] font-medium tracking-[0.14em] text-red-600 uppercase">{t("tp.deleteTitle")}</h2>
              <ConfirmRemove action={deleteTemplate.bind(null, draft.id)} label={t("tp.delete")} warning={t("tp.deleteHint")} confirm={t("tp.deleteYes")} />
            </Card>
          )}
        </aside>
      </div>
    </PageFrame>
  );
}
