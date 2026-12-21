import { getT } from "@/lib/i18n/server";
import { DURATIONS } from "@/lib/meetings";
import { KeepForm } from "@/components/ui/keep-form";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { LocalDateTimeInput } from "@/components/ui/local-time";

export type MeetingDraft = {
  title: string; startsAt: string | null; duration: number; inviteeEmail: string; inviteeName: string;
  joinUrl: string; location: string; notes: string; dealId: string | null; campaignId: string | null; threadId?: string | null;
};
const textarea = "w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:ring-2 focus:ring-sky-100 focus:outline-none disabled:bg-slate-50";

export async function MeetingForm({ action, draft, deals, campaigns, contactEmails, canWrite, submit, back }: {
  action: (formData: FormData) => Promise<void>;
  draft: MeetingDraft;
  deals: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
  contactEmails: string[];
  canWrite: boolean;
  submit: string;
  back?: string;
}) {
  const t = await getT();
  return (
    <KeepForm keep="meeting" action={action} className="flex flex-col gap-3">
      {back && <input type="hidden" name="back" value={back} />}
      {draft.threadId && <input type="hidden" name="thread_id" value={draft.threadId} />}
      <Field label={t("mt.titleLabel")}>
        <Input name="title" required maxLength={200} defaultValue={draft.title} placeholder={t("mt.titlePh")} disabled={!canWrite} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <Field label={t("mt.when")}><LocalDateTimeInput name="starts_at" defaultIso={draft.startsAt} required disabled={!canWrite} /></Field>
        <Field label={t("mt.duration")}>
          <Select name="duration" defaultValue={String(draft.duration)} disabled={!canWrite}>
            {DURATIONS.map((m) => <option key={m} value={m}>{t("mt.minutes", { n: m })}</option>)}
          </Select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("mt.inviteeEmail")}>
          <Input name="invitee_email" type="email" maxLength={320} defaultValue={draft.inviteeEmail} list="meeting-contacts" disabled={!canWrite} />
        </Field>
        <Field label={t("mt.inviteeName")}>
          <Input name="invitee_name" maxLength={120} defaultValue={draft.inviteeName} disabled={!canWrite} />
        </Field>
      </div>
      <datalist id="meeting-contacts">{contactEmails.map((e) => <option key={e} value={e} />)}</datalist>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("mt.joinUrl")}>
          <Input name="join_url" type="url" maxLength={500} defaultValue={draft.joinUrl} placeholder="https://" disabled={!canWrite} />
        </Field>
        <Field label={t("mt.location")}>
          <Input name="location" maxLength={200} defaultValue={draft.location} placeholder={t("mt.locationPh")} disabled={!canWrite} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("mt.deal")}>
          <Select name="deal_id" defaultValue={draft.dealId ?? ""} disabled={!canWrite}>
            <option value="">{t("mt.none")}</option>
            {deals.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label={t("mt.campaign")}>
          <Select name="campaign_id" defaultValue={draft.campaignId ?? ""} disabled={!canWrite}>
            <option value="">{t("mt.none")}</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={t("mt.notes")}>
        <textarea name="notes" rows={4} maxLength={5000} defaultValue={draft.notes} className={textarea} disabled={!canWrite} />
      </Field>
      {canWrite && <div><Button type="submit">{submit}</Button></div>}
    </KeepForm>
  );
}
