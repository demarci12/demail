import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { parseAddress } from "@/lib/mail/mime";
import type { OutgoingMail, SendOutcome } from "@/lib/mail/types";
import type { Login } from "./config";

// Connects to the address that passed the public-host check; the name stays as the TLS server name.
export function transportOptions(login: Login, ip: string): SMTPTransport.Options {
  return {
    host: ip,
    port: login.port,
    secure: login.security === "ssl",
    requireTLS: login.security === "starttls",
    tls: { servername: login.host, rejectUnauthorized: true, minVersion: "TLSv1.2" },
    auth: { user: login.username, pass: login.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    dnsTimeout: 5_000,
  };
}

export function envelopeOf(mail: OutgoingMail) {
  return { from: parseAddress(mail.from).address, to: [parseAddress(mail.to).address] };
}

// Message text is fixed wording: server replies are never echoed to the caller.
export function classifySmtpError(err: { code?: string; responseCode?: number }): { kind: "auth" } | Extract<SendOutcome, { ok: false }> {
  if (err.code === "EAUTH" || err.responseCode === 535 || err.responseCode === 534) return { kind: "auth" };
  const rc = err.responseCode;
  if (rc && rc >= 500 && rc < 600) {
    return { ok: false, retryable: false, message: rc === 550 || rc === 553 || rc === 551 ? "The mail server rejected the recipient or sender" : "The mail server refused the message" };
  }
  if (rc && rc >= 400 && rc < 500) return { ok: false, retryable: true, rejected: true, message: "The mail server asked us to try again later", retryAfterMs: 15 * 60_000 };
  if (err.code === "ETLS" || err.code === "ESOCKET") return { ok: false, retryable: true, message: "Could not make a secure connection to the SMTP server" };
  return { ok: false, retryable: true, message: "Could not reach the SMTP server" };
}
