import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { mailEnv } from "@/lib/env";
import { Alert, PageHeader } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { SmtpForm } from "./smtp-form";
export default async function ConnectSmtpPage() {
  const t = await getT();
  const { canManage } = await getOrgContext();
  if (!canManage) redirect("/app/mailboxes");
  const keyed = !!mailEnv().MAILBOX_ENCRYPTION_KEY;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("mb.connectSmtp")} />
      <p className="max-w-2xl text-sm text-slate-600">{t("mb.smtpIntro")}</p>
      {keyed ? <SmtpForm /> : <Alert>{t("mb.smtpNoKey")}</Alert>}
    </div>
  );
}
