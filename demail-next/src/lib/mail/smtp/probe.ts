import "server-only";
import nodemailer from "nodemailer";
import { ImapClient, ImapError } from "@/lib/mail/imap/client";
import type { StoredServers } from "./config";
import { resolvePublicHost } from "./hosts";
import { transportOptions } from "./transport";

export type ProbeResult = { ok: true } | { ok: false; message: string };

// Signs in to both servers without sending mail. Fixed wording only: server replies are never shown.
export async function probeServers(s: StoredServers): Promise<ProbeResult> {
  try {
    const ip = await resolvePublicHost(s.smtp.host);
    const t = nodemailer.createTransport(transportOptions(s.smtp, ip));
    try {
      await t.verify();
    } finally {
      t.close();
    }
  } catch (e) {
    const code = (e as { code?: string; responseCode?: number }).code;
    if (e instanceof Error && e.message === "That server address is not allowed") return { ok: false, message: "The SMTP server address is not allowed." };
    if (code === "EAUTH") return { ok: false, message: "The SMTP server refused the username or password. Many providers need an app password." };
    return { ok: false, message: "Could not connect to the SMTP server. Check the host, port and security setting." };
  }
  if (!s.imap) return { ok: true };
  let client: ImapClient | null = null;
  try {
    const ip = await resolvePublicHost(s.imap.host);
    client = await ImapClient.connect({ ip, host: s.imap.host, port: s.imap.port, security: s.imap.security, timeoutMs: 8_000 });
    await client.login(s.imap.username, s.imap.password);
    await client.select("INBOX");
    return { ok: true };
  } catch (e) {
    if (e instanceof Error && e.message === "That server address is not allowed") return { ok: false, message: "The IMAP server address is not allowed." };
    if (e instanceof ImapError && e.kind === "auth") return { ok: false, message: "The IMAP server refused the username or password. Many providers need an app password." };
    return { ok: false, message: "Could not connect to the IMAP server. Check the host, port and security setting." };
  } finally {
    client?.close();
  }
}
