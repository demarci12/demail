import Link from "next/link";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { Alert, Card, PageFrame } from "@/components/ui/card";
import { buttonClass } from "@/components/ui/button";
import { KeepForm } from "@/components/ui/keep-form";
import { SubmitButton } from "@/components/ui/submit-button";
import { Field, Input, Select } from "@/components/ui/input";
import { composeMessage } from "../actions";
import { deafMailboxes } from "@/lib/mail/reply-transport";
import { getT } from "@/lib/i18n/server";
export default async function ComposePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const t = await getT();
  const { supabase, org, canWrite } = await getOrgContext();
  if (!canWrite) redirect("/app/unibox");
  const [{ data }, { data: servers }] = await Promise.all([
    supabase.from("mailboxes").select("id, email, provider, status, reply_to, last_synced_at").eq("organization_id", org.id).order("email"),
    supabase.from("mailbox_servers").select("mailbox_id, smtp_host, imap_host").eq("organization_id", org.id),
  ]);
  const boxes = (data ?? []).filter((m) => m.status === "active" && m.provider !== "resend");
  const serverOf = new Map((servers ?? []).map((s) => [s.mailbox_id, s]));
  const deaf = deafMailboxes((data ?? []).map((m) => ({ ...m, mailbox_servers: serverOf.get(m.id) ?? null })));
  const unheard = boxes.filter((m) => deaf.has(m.id)).map((m) => m.email);
  return (
    <PageFrame label={t("ub.compose")} back={{ href: "/app/unibox", text: t("nav.unibox") }} className="max-w-3xl">
      <Link href="/app/unibox" className="text-sm text-slate-500 underline">
        {t("ub.back")}
      </Link>
      {error && <Alert>{error}</Alert>}
      {boxes.length === 0 ? (
        <Alert tone="info">{t("ub.composeNone")}</Alert>
      ) : (
        <Card>
          <KeepForm keep="compose" action={composeMessage} className="flex flex-col gap-3">
            <Field label={t("ub.from")}>
              <Select name="mailbox" required>
                {boxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.email}
                  </option>
                ))}
              </Select>
            </Field>
            {unheard.length > 0 && <p className="text-[12px] text-amber-700 break-words">{t("ub.unheard", { emails: unheard.join(", ") })}</p>}
            <Field label={t("ub.to")}>
              <Input name="to" type="email" required maxLength={320} />
            </Field>
            <Field label={t("cm.subject")}>
              <Input name="subject" required maxLength={300} />
            </Field>
            <Field label={t("ub.message")}>
              <textarea name="body" required maxLength={20000} rows={10} className="w-full rounded-md border border-slate-300 p-3 text-sm focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100" />
            </Field>
            <div>
              <SubmitButton className={buttonClass("primary")}>{t("ub.send")}</SubmitButton>
            </div>
          </KeepForm>
        </Card>
      )}
    </PageFrame>
  );
}
