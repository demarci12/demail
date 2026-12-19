import "server-only";
import { recordAudit } from "@/lib/audit";
import { EMAIL_PATTERN } from "@/lib/csv";
import { cleanText, hasSafeNameContent } from "@/lib/input";
import { createAdminClient } from "@/lib/supabase/admin";
import { smtpImapSchema } from "./config";
import { storeSmtpMailbox } from "./connect";
import { probeServers, type ProbeFailure } from "./probe";

type RawSide = { host: unknown; port: unknown; security: unknown; username: unknown; password: unknown };
export type SmtpConnectRequest = { email: string; fromName: unknown; smtp: RawSide; imap: RawSide | null; spamFolder: string | null };
export type SmtpConnectFailure = ProbeFailure | "invalid" | "name" | "exists" | "save";
export type SmtpConnectResult = { ok: true; email: string } | { ok: false; reason: SmtpConnectFailure; message: string };

// The one path that checks, signs in to and stores an SMTP mailbox. The caller has already checked that the user may manage the workspace.
export async function connectSmtpMailbox(request: SmtpConnectRequest, { orgId, userId, testOnly = false }: { orgId: string; userId: string; testOnly?: boolean }): Promise<SmtpConnectResult> {
  const email = request.email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return { ok: false, reason: "invalid", message: "Enter a valid email address." };
  const rawName = request.fromName;
  if (typeof rawName !== "string" || !hasSafeNameContent(rawName.normalize("NFC"))) return { ok: false, reason: "name", message: "That sender name is not allowed." };
  const fromName = cleanText(rawName, 100);
  const parsed = smtpImapSchema.safeParse({ email, smtp: request.smtp, imap: request.imap, spamFolder: request.spamFolder });
  if (!parsed.success) return { ok: false, reason: "invalid", message: parsed.error.issues[0]?.message ?? "Check the server settings." };
  const input = parsed.data;
  const probe = await probeServers({ smtp: { ...input.smtp }, imap: input.imap ? { ...input.imap } : null, spamFolder: input.spamFolder });
  if (!probe.ok) return probe;
  if (testOnly) return { ok: true, email };
  try {
    await storeSmtpMailbox(createAdminClient(), orgId, input, fromName, userId);
  } catch (e) {
    return e instanceof Error && e.message === "exists"
      ? { ok: false, reason: "exists", message: "That address is already connected another way." }
      : { ok: false, reason: "save", message: "Could not save the mailbox." };
  }
  await recordAudit({ orgId, actor: userId, action: "mailbox.added", targetType: "mailbox", metadata: { email, provider: "smtp" } });
  return { ok: true, email };
}
