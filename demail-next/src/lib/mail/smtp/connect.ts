import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { sealServerCredentials, type SmtpImapInput } from "./config";

export async function storeSmtpMailbox(
  admin: SupabaseClient<Database>, orgId: string, input: SmtpImapInput, fromName: string, createdBy: string,
): Promise<string> {
  const { data, error } = await admin.rpc("save_smtp_mailbox", {
    p_org: orgId,
    p_creator: createdBy,
    p_email: input.email,
    p_name: fromName,
    p_ciphertext: sealServerCredentials(input),
    p_servers: {
      smtp_host: input.smtp.host,
      smtp_port: input.smtp.port,
      smtp_security: input.smtp.security,
      imap_host: input.imap?.host ?? null,
      imap_port: input.imap?.port ?? null,
      imap_security: input.imap?.security ?? null,
      spam_folder: input.spamFolder || null,
    },
  });
  if (error?.code === "PT409") throw new Error("exists");
  if (error || !data) throw new Error("Could not save SMTP mailbox");
  return data;
}
