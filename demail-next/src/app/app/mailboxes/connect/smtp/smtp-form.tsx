"use client";
import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/card";
import { KeepForm } from "@/components/ui/keep-form";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { APP_PASSWORDS, PRESETS, presetById } from "@/lib/mail/smtp/presets";
import { submitSmtp, type SmtpFormState } from "./actions";
export function SmtpForm() {
  const t = useT();
  const [state, action, pending] = useActionState<SmtpFormState, FormData>(submitSmtp, {});
  const [preset, setPreset] = useState(PRESETS[0].id);
  const p = presetById(preset) ?? PRESETS[0];
  // Keyed on the preset so choosing one refills the server fields.
  return (
    <KeepForm action={action} className="flex max-w-2xl flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("mb.smtpEmail")}>
          <Input name="email" type="email" required maxLength={320} />
        </Field>
        <Field label={t("mb.smtpFromName")}>
          <Input name="from_name" maxLength={100} />
        </Field>
        <Field label={t("mb.smtpPreset")}>
          <Select value={preset} onChange={(e) => setPreset(e.target.value)}>
            {PRESETS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {APP_PASSWORDS.has(p.id) && (
        <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-700">
          {t(p.id === "gmail" ? "mb.googleAppPassword" : "ib.appPassword")}
          {p.id === "gmail" && <> <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="font-medium underline">{t("mb.googleAppLink")}</a></>}
        </p>
      )}
      <fieldset key={`smtp-${preset}`} className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-4">
        <legend className="px-1 text-sm font-medium">{t("mb.smtpSending")}</legend>
        <Field label={t("mb.smtpHost")}>
          <Input name="smtp_host" defaultValue={p.smtp.host} required />
        </Field>
        <Field label={t("mb.smtpPort")}>
          <Input name="smtp_port" type="number" min={1} max={65535} defaultValue={p.smtp.port} required />
        </Field>
        <Field label={t("mb.smtpSecurity")}>
          <Select name="smtp_security" defaultValue={p.smtp.security}>
            <option value="ssl">SSL/TLS</option>
            <option value="starttls">STARTTLS</option>
          </Select>
        </Field>
        <Field label={t("mb.smtpUser")}>
          <Input name="smtp_username" defaultValue={p.smtpUsername} autoComplete="off" placeholder={t("mb.smtpUserHint")} />
        </Field>
        <Field label={p.id === "resend" ? t("mb.resendKey") : t("mb.smtpPassword")}>
          <Input name="smtp_password" type="password" autoComplete="new-password" required />
        </Field>
      </fieldset>
      {!p.imap && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">{t("mb.sendOnlyNote")}</p>}
      {p.imap && <fieldset key={`imap-${preset}`} className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-4">
        <legend className="px-1 text-sm font-medium">{t("mb.smtpReading")}</legend>
        <label className="flex items-center gap-2 text-sm sm:col-span-4">
          <input type="checkbox" name="imap_enabled" defaultChecked />
          {t("mb.smtpImapOn")}
        </label>
        <Field label={t("mb.smtpHost")}>
          <Input name="imap_host" defaultValue={p.imap.host} />
        </Field>
        <Field label={t("mb.smtpPort")}>
          <Input name="imap_port" type="number" min={1} max={65535} defaultValue={p.imap.port} />
        </Field>
        <Field label={t("mb.smtpSecurity")}>
          <Select name="imap_security" defaultValue={p.imap.security}>
            <option value="ssl">SSL/TLS</option>
            <option value="starttls">STARTTLS</option>
          </Select>
        </Field>
        <Field label={t("mb.smtpSpamFolder")}>
          <Input name="spam_folder" defaultValue={p.spamFolder ?? ""} placeholder={t("mb.smtpSpamHint")} />
        </Field>
        <Field label={t("mb.smtpUser")}>
          <Input name="imap_username" autoComplete="off" placeholder={t("mb.smtpSameHint")} />
        </Field>
        <Field label={t("mb.smtpPassword")}>
          <Input name="imap_password" type="password" autoComplete="new-password" placeholder={t("mb.smtpSameHint")} />
        </Field>
      </fieldset>}
      {state.error && <Alert>{t(state.error)}</Alert>}
      {state.ok && <Alert tone="info">{t(state.ok)}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" name="intent" value="test" variant="secondary" disabled={pending}>
          {t("mb.smtpTest")}
        </Button>
        <Button type="submit" name="intent" value="save" disabled={pending}>
          {t("mb.smtpSave")}
        </Button>
      </div>
    </KeepForm>
  );
}
