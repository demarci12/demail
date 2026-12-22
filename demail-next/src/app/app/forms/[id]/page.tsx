import Link from "next/link";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { publicEnv } from "@/lib/env";
import { FIELD_TYPES, MAPS_TO, parseFields, type FormField } from "@/lib/input";
import { getT } from "@/lib/i18n/server";
import type { MessageKey } from "@/lib/i18n";
import { tLabel } from "@/lib/i18n";
import { ExternalLink, Inbox } from "lucide-react";
import { Alert, Card, PageStrip } from "@/components/ui/card";
import { ConfirmRemove } from "@/components/ui/confirm-remove";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { createAdminClient } from "@/lib/supabase/admin";
import { addField, deleteForm, moveField, removeField, saveForm, saveFormMail, updateField } from "../actions";
const textarea = "w-full rounded-md border border-slate-200 bg-white p-3 text-[13px] shadow-xs focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100";
async function FieldControls({ field }: { field?: FormField }) {
  const t = await getT();
  return (
    <>
      <Field label={t("contacts.label")}>
        <Input name="label" required maxLength={100} defaultValue={field?.label ?? ""} />
      </Field>
      <Field label={t("fm.type")}>
        <Select name="type" defaultValue={field?.type ?? "text"}>
          {FIELD_TYPES.map((ty) => (
            <option key={ty} value={ty}>
              {t(`fm.ft.${ty}` as MessageKey)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("fm.savesTo")}>
        <Select name="maps_to" defaultValue={field?.maps_to ?? "custom"}>
          {MAPS_TO.map((m) => (
            <option key={m} value={m}>
              {t(`fm.mt.${m}` as MessageKey)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t("fm.placeholder")}>
        <Input name="placeholder" maxLength={100} defaultValue={field?.placeholder ?? ""} />
      </Field>
      <p className="col-span-2 text-xs text-slate-500">{t("fm.fileHint")}</p>
      <Field label={t("fm.options")}>
        <textarea name="options" rows={3} defaultValue={(field?.options ?? []).join("\n")} className={textarea} />
      </Field>
      <label className="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="checkbox" name="required" defaultChecked={field?.required ?? false} className="wb-check" /> {t("fm.required")}
      </label>
      <label className="flex items-center gap-2 text-[13px] text-slate-700">
        <input type="checkbox" name="page_break" defaultChecked={field?.page_break ?? false} className="wb-check" /> {t("fm.pageBreak")}
        <span className="text-xs text-slate-500">{t("fm.pageBreakHint")}</span>
      </label>
    </>
  );
}
export default async function FormPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; msg?: string }> }) {
  const { id } = await params;
  const { error, msg } = await searchParams;
  const t = await getT();
  const { supabase, org, canManage } = await getOrgContext();
  const { data: form } = await supabase.from("forms").select("*").eq("id", id).eq("organization_id", org.id).maybeSingle();
  if (!form) notFound();
  const [{ data: labels }, { data: campaigns }, { count: submissions }, { data: mailboxes }, { data: members }, { data: recipientRows }] = await Promise.all([
    supabase.from("labels").select("id, name").eq("organization_id", org.id).order("name"),
    supabase.from("campaigns").select("id, name, status").eq("organization_id", org.id).order("created_at", { ascending: false }),
    supabase.from("form_submissions").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("form_id", form.id),
    supabase.from("mailboxes").select("id, email").eq("organization_id", org.id).eq("status", "active").order("email"),
    canManage ? supabase.from("organization_members").select("user_id").eq("organization_id", org.id).order("created_at").limit(25) : Promise.resolve({ data: [] as { user_id: string }[] }),
    supabase.from("form_notify_recipients").select("user_id").eq("form_id", form.id).eq("organization_id", org.id),
  ]);
  // Member addresses are shown to owners and admins only, to pick who is notified.
  const admin = canManage ? createAdminClient() : null;
  const people = admin ? await Promise.all((members ?? []).map(async (m) => ({ id: m.user_id, email: (await admin.auth.admin.getUserById(m.user_id)).data.user?.email ?? t("fm.unknownMember") }))) : [];
  const picked = new Set((recipientRows ?? []).map((r) => r.user_id));
  const fields = parseFields(form.fields) ?? [];
  const url = `${publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/f/${form.slug}`;
  const embed = `<iframe src="${url}?embed=1" width="100%" height="640" style="border:0" title="${t("fm.embedTitle")}"></iframe>`;
  return (
    <div className="-mx-4 -my-6 flex flex-col sm:-mx-6 lg:-mx-8">
      <PageStrip
        label={t("nav.forms")}
        back={{ href: "/app/forms", text: t("nav.forms") }}
        actions={
          <>
            {form.published && (
              <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClass("ghost")}>
                <ExternalLink aria-hidden="true" className="size-3.5" />
                {t("fm.hosted")}
              </a>
            )}
            <Link href={`/app/forms/${form.id}/submissions`} className={buttonClass("secondary")}>
              <Inbox aria-hidden="true" className="size-3.5" />
              {t("fm.submissions", { n: submissions ?? 0 })}
            </Link>
          </>
        }
      >
        <span className="inline-flex items-center gap-2">
          <span className="font-medium text-slate-900">{form.name}</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-px text-[10px] font-medium tracking-[0.1em] uppercase ${form.published ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
            <span aria-hidden="true" className={`size-1.5 rounded-full ${form.published ? "bg-emerald-500" : "bg-slate-300"}`} />
            {form.published ? t("fm.published") : t("fm.draft")}
          </span>
        </span>
      </PageStrip>
      {(error || msg) && (
        <div className="flex flex-col gap-2 px-4 pt-3 sm:px-6 lg:px-8">
          {error && <Alert>{error}</Alert>}
          {msg && <Alert tone="info">{msg}</Alert>}
        </div>
      )}
      <div className="grid gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:px-8">
        <div className="flex min-w-0 flex-col gap-6">
      <Card className="flex flex-col gap-4">
        <h2 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("fm.fields")}</h2>
        <ul className="flex flex-col gap-4">
          {fields.map((f, i) => (
            <li key={f.key} className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs">
              <form action={updateField.bind(null, form.id, i)} className="flex flex-col gap-3">
                <p className="flex items-center gap-2 text-[11px] text-slate-500"><span className="grid size-5 place-items-center rounded-full bg-sky-50 font-mono text-[10px] text-sky-700">{i + 1}</span><span className="font-mono">{t("fm.key", { key: f.key })}</span></p>
                <div className="grid grid-cols-2 gap-3">
                  <FieldControls field={f} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="secondary">
                    {t("fm.saveField")}
                  </Button>
                  <Button type="submit" variant="secondary" formAction={moveField.bind(null, form.id, i, "up")} disabled={i === 0} formNoValidate>
                    {t("cm.up")}
                  </Button>
                  <Button type="submit" variant="secondary" formAction={moveField.bind(null, form.id, i, "down")} disabled={i === fields.length - 1} formNoValidate>
                    {t("cm.down")}
                  </Button>
                  {f.maps_to !== "email" && (
                    <Button type="submit" variant="danger" formAction={removeField.bind(null, form.id, i)} formNoValidate>
                      {t("fm.remove")}
                    </Button>
                  )}
                </div>
              </form>
            </li>
          ))}
        </ul>
        {fields.length < 20 && (
          <form action={addField.bind(null, form.id)} className="flex flex-col gap-3 border-t border-slate-200 pt-4">
            <h3 className="text-[13px] font-semibold text-slate-900">{t("fm.addField")}</h3>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("fm.keyLabel")}>
                <Input name="key" required maxLength={40} pattern="[a-z][a-z0-9_]{0,39}" />
              </Field>
              <FieldControls />
            </div>
            <div>
              <Button type="submit">{t("fm.addFieldBtn")}</Button>
            </div>
          </form>
        )}
      </Card>
      <Card className="flex flex-col gap-3">
        <h2 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("cm.settings")}</h2>
        <form action={saveForm.bind(null, form.id)} className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" name="published" defaultChecked={form.published} className="wb-check" /> {t("fm.publishedHint")}
          </label>
          <Field label={t("fm.nameTeam")}>
            <Input name="name" required maxLength={100} defaultValue={form.name} />
          </Field>
          <Field label={t("fm.titleLabel")}>
            <Input name="title" defaultValue={form.title} />
          </Field>
          <Field label={t("fm.introLabel")}>
            <textarea name="intro" rows={3} maxLength={2000} defaultValue={form.intro} className={textarea} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("fm.button")}>
              <Input name="submit_label" required maxLength={40} defaultValue={form.submit_label} />
            </Field>
            <Field label={t("fm.perDay")}>
              <Input name="daily_limit" type="text" inputMode="numeric" pattern="[0-9]*" required defaultValue={String(form.daily_limit)} />
            </Field>
          </div>
          <Field label={t("fm.success")}>
            <textarea name="success_message" rows={2} required maxLength={500} defaultValue={form.success_message} className={textarea} />
          </Field>
          <Field label={t("fm.consent")}>
            <textarea name="consent_text" rows={2} maxLength={1000} defaultValue={form.consent_text ?? ""} className={textarea} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label={t("fm.accent")}>
              <Input name="accent_color" required pattern="#[0-9a-fA-F]{6}" defaultValue={form.accent_color} />
            </Field>
            <Field label={t("fm.layout")}>
              <Select name="layout" defaultValue={form.layout}>
                <option value="card">{t("fm.layout.card")}</option>
                <option value="plain">{t("fm.layout.plain")}</option>
              </Select>
            </Field>
            <Field label={t("fm.theme")}>
              <Select name="theme" defaultValue={form.theme ?? "light"}>
                <option value="light">{t("fm.theme.light")}</option>
                <option value="dark">{t("fm.theme.dark")}</option>
                <option value="soft">{t("fm.theme.soft")}</option>
              </Select>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" name="focus_mode" defaultChecked={form.focus_mode ?? false} className="wb-check" /> {t("fm.focus")}
          </label>
          <Field label={t("fm.redirect")}>
            <Input name="redirect_url" type="url" maxLength={500} placeholder="https://example.com/thanks" defaultValue={form.redirect_url ?? ""} />
          </Field>
          <p className="text-[11px] text-slate-500">
            {t("fm.redirectHint")}
          </p>
          <Field label={t("fm.labelFor")}>
            <Select name="label_id" defaultValue={form.label_id ?? ""}>
              <option value="">{t("fm.noLabel")}</option>
              {(labels ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("fm.enrollIn")}>
            <Select name="campaign_id" defaultValue={form.campaign_id ?? ""}>
              <option value="">{t("fm.noEnroll")}</option>
              {(campaigns ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({tLabel(t, "st", c.status)})
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-[11px] text-slate-500">
            {t("fm.enrollHint")}
          </p>
          <div>
            <Button type="submit">{t("cm.saveSettings")}</Button>
          </div>
        </form>
      </Card>
        </div>
        <aside className="flex flex-col gap-6">
      {form.published && (
        <Card className="flex flex-col gap-3 text-sm">
          <h2 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("fm.share")}</h2>
          <Field label={t("fm.hosted")}>
            <Input readOnly value={url} />
          </Field>
          <Field label={t("fm.embed")}>
            <textarea readOnly rows={3} value={embed} className={`${textarea} font-mono text-xs`} />
          </Field>
        </Card>
      )}
      {canManage && (
        <Card className="flex flex-col gap-3">
          <h2 className="text-[10px] font-medium tracking-[0.14em] text-slate-500 uppercase">{t("fm.mail")}</h2>
          <p className="text-[11px] text-slate-500">
            {t("fm.mailHint")}
          </p>
          <form action={saveFormMail.bind(null, form.id)} className="flex flex-col gap-3">
            <Field label={t("fm.mailbox")}>
              <Select name="mail_mailbox_id" defaultValue={form.mail_mailbox_id ?? ""}>
                <option value="">{t("fm.noMailbox")}</option>
                {(mailboxes ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.email}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-[13px] text-slate-700">
              <input type="checkbox" name="notify_enabled" defaultChecked={form.notify_enabled ?? false} className="wb-check" /> {t("fm.notify")}
            </label>
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="mb-1 text-xs font-medium text-slate-600">{t("fm.members")}</legend>
              {people.map((p) => (
                <label key={p.id} className="flex items-center gap-2">
                  <input type="checkbox" name="recipient" value={p.id} defaultChecked={picked.has(p.id)} className="wb-check" /> {p.email}
                </label>
              ))}
            </fieldset>
            <p className="text-[11px] text-slate-500">{t("fm.notifyHint")}</p>
            <label className="flex items-center gap-2 text-[13px] text-slate-700">
              <input type="checkbox" name="double_opt_in" defaultChecked={form.double_opt_in ?? false} className="wb-check" /> {t("fm.doi")}
            </label>
            <p className="text-[11px] text-slate-500">
              {t("fm.doiHint")}
            </p>
            <div>
              <Button type="submit">{t("fm.saveMail")}</Button>
            </div>
          </form>
        </Card>
      )}
      {canManage && (
        <Card className="flex flex-col gap-3">
          <h2 className="text-[10px] font-medium tracking-[0.14em] text-red-600 uppercase">{t("fm.deleteTitle")}</h2>
          <p className="text-[12px] text-slate-600">{t("fm.deleteHint")}</p>
          <ConfirmRemove action={deleteForm.bind(null, form.id)} label={t("fm.deleteBtn")} warning={t("fm.deleteSure")} confirm={t("fm.deleteYes")} />
        </Card>
      )}
        </aside>
      </div>
    </div>
  );
}
