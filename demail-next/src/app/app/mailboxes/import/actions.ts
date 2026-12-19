"use server";
import { z } from "zod";
import { EMAIL_PATTERN } from "@/lib/csv";
import { mailEnv } from "@/lib/env";
import { connectSmtpMailbox, type SmtpConnectFailure } from "@/lib/mail/smtp/connect-mailbox";
import { detectMailHosts } from "@/lib/mailbox-import/detect";
import { hostFromServer } from "@/lib/mailbox-import/providers";
import { IMPORT_BATCH, MAX_IMPORT_ROWS, type DomainFacts } from "@/lib/mailbox-import/rows";
import { getOrgContext } from "@/lib/org";

export type ImportError = "forbidden" | "workspace" | "key" | "invalid" | "failed";
export type RowOutcome = "connected" | "signin" | SmtpConnectFailure;

const email = z.string().trim().toLowerCase().max(320).regex(EMAIL_PATTERN);
const side = z.object({ host: z.string().max(253), port: z.number(), security: z.string().max(20), username: z.string().max(320), password: z.string().max(500) });
const rowSchema = z.object({ email, name: z.string().max(1000), smtp: side, imap: side.nullable(), spamFolder: z.string().max(200).nullable() });

// The workspace id the page was opened with must still be the current one, so a switch in another tab cannot redirect an import.
async function authorize(orgId: string) {
  const context = await getOrgContext();
  if (!context.canManage) return { error: "forbidden" as const };
  if (context.org.id !== orgId) return { error: "workspace" as const };
  return context;
}

type Supabase = Awaited<ReturnType<typeof getOrgContext>>["supabase"];
async function connectedAmong(supabase: Supabase, orgId: string, emails: string[]): Promise<string[] | null> {
  const found: string[] = [];
  for (let i = 0; i < emails.length; i += 100) {
    const { data, error } = await supabase.from("mailboxes").select("email").eq("organization_id", orgId).in("email", emails.slice(i, i + 100));
    if (error) return null;
    found.push(...data.map((m) => m.email.toLowerCase()));
  }
  return found;
}

// Finds the mail host of every domain and the addresses already connected. Passwords are not part of this call.
export async function checkAddresses(orgId: string, input: string[]): Promise<{ error: ImportError } | { facts: DomainFacts }> {
  const context = await authorize(orgId);
  if ("error" in context) return { error: context.error };
  const parsed = z.array(email).max(MAX_IMPORT_ROWS).safeParse(input);
  if (!parsed.success) return { error: "invalid" };
  const emails = [...new Set(parsed.data)];
  const [hosts, existing] = await Promise.all([
    detectMailHosts(emails.map((address) => address.slice(address.lastIndexOf("@") + 1))),
    connectedAmong(context.supabase, context.org.id, emails),
  ]);
  return existing ? { facts: { hosts, existing } } : { error: "failed" };
}

// Tests and saves one small batch. Only one status per row goes back, in the order the rows came.
export async function importBatch(orgId: string, input: unknown[]): Promise<{ error: ImportError } | { outcomes: RowOutcome[] }> {
  const context = await authorize(orgId);
  if ("error" in context) return { error: context.error };
  if (!mailEnv().MAILBOX_ENCRYPTION_KEY) return { error: "key" };
  const batch = z.array(z.unknown()).min(1).max(IMPORT_BATCH).safeParse(input);
  if (!batch.success) return { error: "invalid" };
  const rows = batch.data.map((raw) => rowSchema.safeParse(raw).data ?? null);
  const emails = rows.flatMap((row) => (row ? [row.email] : []));
  if (new Set(emails).size !== emails.length) return { error: "invalid" };
  const existing = await connectedAmong(context.supabase, context.org.id, emails);
  if (!existing) return { error: "failed" };
  const outcomes = await Promise.all(
    rows.map(async (row): Promise<RowOutcome> => {
      if (!row) return "invalid";
      if (existing.includes(row.email)) return "exists";
      if ([row.smtp, row.imap].some((s) => s && hostFromServer(s.host)?.kind === "signin")) return "signin";
      try {
        const result = await connectSmtpMailbox({ ...row, fromName: row.name }, { orgId: context.org.id, userId: context.user.id });
        return result.ok ? "connected" : result.reason;
      } catch {
        return "save";
      }
    }),
  );
  return { outcomes };
}
