"use server";
import { redirect } from "next/navigation";
import { getOrgContext } from "@/lib/org";
import { mailEnv } from "@/lib/env";
import { cleanText, hasSafeNameContent } from "@/lib/input";
import { recordAudit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { EMAIL_PATTERN } from "@/lib/csv";
import { smtpImapSchema } from "@/lib/mail/smtp/config";
import { storeSmtpMailbox } from "@/lib/mail/smtp/connect";
import { probeServers } from "@/lib/mail/smtp/probe";
export type SmtpFormState = { error?: string; ok?: string };
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

export async function submitSmtp(_prev: SmtpFormState, f: FormData): Promise<SmtpFormState> {
  const { user, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "Only owners and admins can connect mailboxes." };
  if (!mailEnv().MAILBOX_ENCRYPTION_KEY) return { error: "MAILBOX_ENCRYPTION_KEY is not set on this instance, so passwords cannot be stored." };
  const email = str(f, "email").trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return { error: "Enter a valid email address." };
  const rawName = f.get("from_name") ?? "";
  if (typeof rawName !== "string" || !hasSafeNameContent(rawName.normalize("NFC"))) return { error: "That sender name is not allowed." };
  const fromName = cleanText(rawName, 100);
  const smtpUser = str(f, "smtp_username") || email;
  const smtpPass = str(f, "smtp_password");
  const useImap = f.get("imap_enabled") === "on";
  const parsed = smtpImapSchema.safeParse({
    email,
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
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the server settings." };
  const input = parsed.data;
  const probe = await probeServers({ smtp: { ...input.smtp }, imap: input.imap ? { ...input.imap } : null, spamFolder: input.spamFolder });
  if (!probe.ok) return { error: probe.message };
  if (f.get("intent") === "test") return { ok: "Both servers accepted the sign-in. Nothing was saved yet." };
  try {
    await storeSmtpMailbox(createAdminClient(), org.id, input, fromName, user.id);
  } catch (e) {
    return { error: e instanceof Error && e.message === "exists" ? "That address is already connected another way." : "Could not save the mailbox." };
  }
  await recordAudit({ orgId: org.id, actor: user.id, action: "mailbox.added", targetType: "mailbox", metadata: { email, provider: "smtp" } });
  redirect("/app/mailboxes?message=" + encodeURIComponent(`Connected ${email}.`));
}
