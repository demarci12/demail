import { redirect } from "next/navigation";
import { Alert, PageFrame } from "@/components/ui/card";
import { mailEnv, oauthProviders } from "@/lib/env";
import { getT } from "@/lib/i18n/server";
import { getOrgContext } from "@/lib/org";
import { ImportWizard } from "./import-wizard";
// A batch signs in to several servers, each with its own timeouts.
export const maxDuration = 120;
export default async function ImportMailboxesPage() {
  const t = await getT();
  const { org, canManage } = await getOrgContext();
  if (!canManage) redirect("/app/mailboxes");
  const keyed = !!mailEnv().MAILBOX_ENCRYPTION_KEY;
  return (
    <PageFrame label={t("mi.title")} back={{ href: "/app/mailboxes", text: t("nav.mailboxes") }} className="max-w-4xl">
      <p className="max-w-2xl text-sm text-slate-600">{t("mi.intro")}</p>
      {keyed ? <ImportWizard key={org.id} orgId={org.id} providers={oauthProviders()} /> : <Alert>{t("mb.smtpNoKey")}</Alert>}
    </PageFrame>
  );
}
