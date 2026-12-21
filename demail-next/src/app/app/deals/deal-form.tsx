import { getT } from "@/lib/i18n/server";
import { CURRENCIES } from "@/lib/crm";
import { KeepForm } from "@/components/ui/keep-form";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";

export type DealDraft = {
  name: string; contactEmail: string; value: number | null; currency: string; expectedClose: string | null; campaignId: string | null; notes: string | null;
  stageId?: string; threadId?: string | null;
};

const textarea = "w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none disabled:bg-slate-50";

export async function DealForm({ action, draft, stages, campaigns, contactEmails, canWrite, submit }: {
  action: (formData: FormData) => Promise<void>;
  draft: DealDraft;
  stages?: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
  contactEmails: string[];
  canWrite: boolean;
  submit: string;
}) {
  const t = await getT();
  return (
    <KeepForm keep="deal" action={action} className="flex flex-col gap-3">
      {draft.threadId && <input type="hidden" name="thread_id" value={draft.threadId} />}
      <Field label={t("dc.name")}>
        <Input name="name" required maxLength={160} defaultValue={draft.name} placeholder={t("dc.namePh")} disabled={!canWrite} />
      </Field>
      <Field label={t("dc.contact")}>
        <Input name="contact_email" type="email" maxLength={320} defaultValue={draft.contactEmail} list="deal-contacts" placeholder={t("dc.contactPh")} disabled={!canWrite} />
      </Field>
      <datalist id="deal-contacts">{contactEmails.map((e) => <option key={e} value={e} />)}</datalist>
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <Field label={t("dc.value")}>
          <Input name="value" inputMode="decimal" maxLength={16} defaultValue={draft.value ?? ""} placeholder="0" disabled={!canWrite} />
        </Field>
        <Field label={t("dc.currency")}>
          <Select name="currency" defaultValue={draft.currency} disabled={!canWrite}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {stages && (
          <Field label={t("dc.stage")}>
            <Select name="stage_id" defaultValue={draft.stageId ?? stages[0]?.id} required disabled={!canWrite}>
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label={t("dc.close")}>
          <Input name="expected_close_date" type="date" defaultValue={draft.expectedClose ?? ""} disabled={!canWrite} />
        </Field>
        <Field label={t("dc.campaign")}>
          <Select name="campaign_id" defaultValue={draft.campaignId ?? ""} disabled={!canWrite}>
            <option value="">{t("dc.noCampaign")}</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={t("dc.notes")}>
        <textarea name="notes" rows={4} maxLength={5000} defaultValue={draft.notes ?? ""} className={textarea} disabled={!canWrite} />
      </Field>
      {canWrite && <div><Button type="submit">{submit}</Button></div>}
    </KeepForm>
  );
}
