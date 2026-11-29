import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/database.types";
import { open, seal } from "@/lib/crypto/secretbox";
import { MailAuthError } from "@/lib/mail/credentials";
import { isAcceptableHostName } from "./hosts";
import type { Security } from "./presets";

type Admin = SupabaseClient<Database>;

const side = z.object({
  host: z.string().trim().toLowerCase().refine(isAcceptableHostName, "That server address is not allowed"),
  port: z.coerce.number().int().min(1).max(65535),
  security: z.enum(["ssl", "starttls"]),
  username: z.string().trim().min(1).max(320).refine((v) => !/[\r\n\0]/.test(v), "Invalid username"),
  password: z.string().min(1).max(500).refine((v) => !/[\r\n\0]/.test(v), "Invalid password"),
});

export const smtpImapSchema = z.object({
  email: z.string().trim().toLowerCase().max(320),
  smtp: side,
  imap: side.nullable(),
  spamFolder: z.string().trim().max(200).nullable(),
});
export type SmtpImapInput = z.infer<typeof smtpImapSchema>;

export type Login = { host: string; port: number; security: Security; username: string; password: string };
export type StoredServers = { smtp: Login; imap: Login | null; spamFolder: string | null };

type Sealed = { kind: "password"; smtp: { u: string; p: string }; imap: { u: string; p: string } | null };

// Passwords and usernames are sealed with the mailbox key; host, port and security stay readable in mailbox_servers.
export async function saveServers(admin: Admin, mailbox: { id: string; organization_id: string }, input: SmtpImapInput) {
  const sealed: Sealed = {
    kind: "password",
    smtp: { u: input.smtp.username, p: input.smtp.password },
    imap: input.imap ? { u: input.imap.username, p: input.imap.password } : null,
  };
  const { error: credError } = await admin.from("mailbox_credentials").upsert({
    mailbox_id: mailbox.id,
    organization_id: mailbox.organization_id,
    ciphertext: seal(JSON.stringify(sealed)),
    version: 1,
  });
  if (credError) throw new Error("Could not store mailbox credentials");
  const { error } = await admin.from("mailbox_servers").upsert({
    mailbox_id: mailbox.id,
    organization_id: mailbox.organization_id,
    smtp_host: input.smtp.host,
    smtp_port: input.smtp.port,
    smtp_security: input.smtp.security,
    imap_host: input.imap?.host ?? null,
    imap_port: input.imap?.port ?? null,
    imap_security: input.imap?.security ?? null,
    spam_folder: input.spamFolder || null,
  });
  if (error) throw new Error("Could not store mailbox servers");
}

// Reads servers and opens the credentials; MailAuthError when either is missing so the mailbox shows "reconnect".
export async function loadServers(admin: Admin, mailboxId: string, orgId: string): Promise<StoredServers> {
  const [{ data: s }, { data: c }] = await Promise.all([
    admin.from("mailbox_servers").select("*").eq("mailbox_id", mailboxId).eq("organization_id", orgId).maybeSingle(),
    admin.from("mailbox_credentials").select("ciphertext").eq("mailbox_id", mailboxId).eq("organization_id", orgId).maybeSingle(),
  ]);
  if (!s || !c) throw new MailAuthError();
  let sealed: Sealed;
  try {
    sealed = JSON.parse(open(c.ciphertext)) as Sealed;
  } catch {
    throw new MailAuthError();
  }
  if (sealed.kind !== "password") throw new MailAuthError();
  return {
    smtp: { host: s.smtp_host, port: s.smtp_port, security: s.smtp_security as Security, username: sealed.smtp.u, password: sealed.smtp.p },
    imap:
      s.imap_host && s.imap_port && s.imap_security && sealed.imap
        ? { host: s.imap_host, port: s.imap_port, security: s.imap_security as Security, username: sealed.imap.u, password: sealed.imap.p }
        : null,
    spamFolder: s.spam_folder,
  };
}
