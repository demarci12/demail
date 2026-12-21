import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import { mailEnv } from "@/lib/env";
import { Alert, PageFrame } from "@/components/ui/card";
import { getT } from "@/lib/i18n/server";
import { InboxForm } from "./inbox-form";
import { ResendReplySetup } from "./resend-setup";
import { describeReplyTransport } from "@/lib/mail/reply-transport";

export default async function AddInboxPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, t, { supabase, org, canManage }] = await Promise.all([params, getT(), getOrgContext()]);
  if (!canManage) redirect("/app/mailboxes");
  if (!z.uuid().safeParse(id).success) notFound();
  const { data: m } = await supabase.from("mailboxes").select("id, email, reply_to, provider, last_synced_at").eq("id", id).eq("organization_id", org.id).eq("provider", "smtp").maybeSingle();
  if (!m) notFound();
  const { data: servers } = await supabase.from("mailbox_servers").select("smtp_host, imap_host").eq("mailbox_id", m.id).eq("organization_id", org.id).maybeSingle();
  const { resendSetupIssue } = describeReplyTransport({ ...m, mailbox_servers: servers ?? null });
  return (
    <PageFrame label={t("ib.title")} back={{ href: "/app/mailboxes", text: t("nav.mailboxes") }} className="">
      <p className="max-w-2xl text-sm text-slate-600">{t("ib.intro", { email: m.email })}</p>
      {mailEnv().MAILBOX_ENCRYPTION_KEY ? <InboxForm id={m.id} email={m.email} /> : <Alert>{t("mb.smtpNoKey")}</Alert>}
      {resendSetupIssue && <ResendReplySetup email={m.email} mismatch={resendSetupIssue === "mailbox_address_mismatch"} />}
    </PageFrame>
  );
}
