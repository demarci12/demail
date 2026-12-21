"use server";
import { redirect } from "next/navigation";
import type { MessageKey } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { getOrgContext } from "@/lib/org";
import { mailEnv } from "@/lib/env";
import { connectSmtpMailbox } from "@/lib/mail/smtp/connect-mailbox";
export type SmtpFormState = { error?: MessageKey; ok?: MessageKey };
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function submitSmtp(_prev: SmtpFormState, f: FormData): Promise<SmtpFormState> {
  const { user, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "ad.msg.role" };
  if (!mailEnv().MAILBOX_ENCRYPTION_KEY) return { error: "mb.smtpNoKey" };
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
  if (!result.ok) {
    if (result.reason === "auth") return { error: result.message.includes("IMAP") ? "sc.authImap" : "sc.authSmtp" };
    if (result.reason === "unreachable" || result.reason === "blocked") return { error: result.message.includes("IMAP") ? "sc.reachImap" : "sc.reachSmtp" };
    return { error: `sc.${result.reason}` };
  }
  if (f.get("intent") === "test") return { ok: useImap ? "sc.testedBoth" : "sc.tested" };
  redirect("/app/mailboxes?message=" + encodeURIComponent((await getT())("sc.connected", { email: result.email })));
}
