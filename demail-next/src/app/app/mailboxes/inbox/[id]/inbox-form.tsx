"use client";
import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { PRESETS } from "@/lib/mail/smtp/presets";
import { addInbox, type InboxFormState } from "./actions";

const PROVIDERS = PRESETS.flatMap((p) => (p.imap ? [{ id: p.id, label: p.label, imap: p.imap, spamFolder: p.spamFolder }] : []));
const APP_PASSWORDS = new Set(["gmail", "yahoo", "icloud", "zoho", "fastmail"]);

export function InboxForm({ id, email }: { id: string; email: string }) {
  const t = useT();
  const [state, action] = useActionState<InboxFormState, FormData>(addInbox.bind(null, id), {});
  const [provider, setProvider] = useState("generic");
  // Kept in state so a refused sign-in does not empty the form.
  const [username, setUsername] = useState(email);
  const p = PROVIDERS.find((x) => x.id === provider) ?? PROVIDERS[PROVIDERS.length - 1];
  const [host, setHost] = useState("");
  const other = p.id === "generic";
  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <Field label={t("ib.provider")}>
        <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
          {PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.id === "generic" ? t("ib.other") : x.label}</option>)}
        </Select>
      </Field>
      {other ? (
        <>
          <Field label={t("ib.host")}>
            <Input name="imap_host" value={host} onChange={(e) => setHost(e.target.value)} placeholder="imap.example.com" maxLength={253} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("mb.smtpPort")}><Input name="imap_port" type="number" min={1} max={65535} defaultValue={993} required /></Field>
            <Field label={t("mb.smtpSecurity")}>
              <Select name="imap_security" defaultValue="ssl">
                <option value="ssl">SSL/TLS</option>
                <option value="starttls">STARTTLS</option>
              </Select>
            </Field>
          </div>
        </>
      ) : (
        <>
          <input type="hidden" name="imap_host" value={p.imap.host} />
          <input type="hidden" name="imap_port" value={p.imap.port} />
          <input type="hidden" name="imap_security" value={p.imap.security} />
          <input type="hidden" name="spam_folder" value={p.spamFolder ?? ""} />
        </>
      )}
      <Field label={t("mb.smtpUser")}>
        <Input name="imap_username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" maxLength={320} required />
      </Field>
      <Field label={t("mb.smtpPassword")}>
        <Input name="imap_password" type="password" autoComplete="new-password" maxLength={500} required />
      </Field>
      <p className="text-[12px] text-slate-600">{t(APP_PASSWORDS.has(p.id) ? "ib.appPassword" : "ib.askHost")}</p>
      {state.error && <Alert>{t(state.error)}</Alert>}
      <div><Button type="submit">{t("ib.save")}</Button></div>
    </form>
  );
}
