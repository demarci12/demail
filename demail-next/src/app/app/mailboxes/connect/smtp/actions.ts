"use server";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { mailEnv } from "@/lib/env";
import { connectSmtpMailbox } from "@/lib/mail/smtp/connect-mailbox";
export type SmtpFormState = { error?: string; ok?: string };
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function submitSmtp(_prev: SmtpFormState, f: FormData): Promise<SmtpFormState> {
  const { user, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can connect mailboxes." };
  if (!mailEnv().MAILBOX_ENCRYPTION_KEY) return { error: "MAILBOX_ENCRYPTION_KEY is not set on this instance, so passwords cannot be stored." };
  const smtpUser = str(f, "smtp_username") || str(f, "email").trim().toLowerCase();
  const smtpPass = str(f, "smtp_password");
  const useImap = f.get("imap_enabled") === "on";
  const result = await connectSmtpMailbox(
    {
      email: str(f, "email"),
      fromName: f.get("from_name") ?? "",
      smtp: { host: str(f, "smtp_host"), port: str(f, "smtp_port"), security: str(f, "smtp_security"), username: smtpUser, password: smtpPass },
      imap: useImap
        ? {
            host: str(f, "imap_host"),
            port: str(f, "imap_port"),
            security: str(f, "imap_security"),
            username: str(f, "imap_username") || smtpUser,
            password: str(f, "imap_password") || smtpPass,
          }
        : null,
      spamFolder: str(f, "spam_folder").trim() || null,
    },
    { orgId: org.id, userId: user.id, testOnly: f.get("intent") === "test" },
  );
  if (!result.ok) return { error: result.message };
  if (f.get("intent") === "test") return { ok: "Both servers accepted the sign-in. Nothing was saved yet." };
  redirect("/app/mailboxes?message=" + encodeURIComponent(`Connected ${result.email}.`));
}
