"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getOrgContext } from "@/lib/org";
import type { MessageKey } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { loadServers } from "@/lib/mail/smtp/config";
import { connectSmtpMailbox } from "@/lib/mail/smtp/connect-mailbox";
import { createAdminClient } from "@/lib/supabase/admin";

export type InboxFormState = { error?: MessageKey };
const str = (f: FormData, k: string) => String(f.get(k) ?? "");

// Adds an IMAP inbox to a mailbox that could only send. Its stored SMTP sign-in is reused on the server and never shown.
export async function addInbox(id: string, _prev: InboxFormState, f: FormData): Promise<InboxFormState> {
  const { supabase, user, org, canManage } = await getOrgContext();
  if (!canManage) return { error: "ad.msg.role" };
  if (!z.uuid().safeParse(id).success) return { error: "ib.errMailbox" };
  const { data: m } = await supabase.from("mailboxes").select("id, email, from_name").eq("id", id).eq("organization_id", org.id).eq("provider", "smtp").maybeSingle();
  if (!m) return { error: "ib.errMailbox" };
  const stored = await loadServers(createAdminClient(), m.id, org.id).catch(() => null);
  if (!stored) return { error: "ib.errSending" };
  const result = await connectSmtpMailbox(
    {
      email: m.email,
      fromName: m.from_name ?? "",
      smtp: stored.smtp,
      imap: { host: str(f, "imap_host"), port: str(f, "imap_port"), security: str(f, "imap_security"), username: str(f, "imap_username") || m.email, password: str(f, "imap_password") },
      spamFolder: str(f, "spam_folder").trim() || null,
    },
    { orgId: org.id, userId: user.id },
  );
  if (!result.ok) {
    if (result.message.includes("SMTP")) return { error: "ib.errSending" };
    return { error: result.reason === "auth" ? "ib.errAuth" : result.reason === "save" ? "ib.errSave" : "ib.errServer" };
  }
  redirect(`/app/mailboxes?message=${encodeURIComponent((await getT())("ib.done"))}#warmup`);
}
