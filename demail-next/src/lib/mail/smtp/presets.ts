export type Security = "ssl" | "starttls";
export type ServerSide = { host: string; port: number; security: Security };
export type Preset = { id: string; label: string; smtp: ServerSide; smtpUsername?: string; imap: ServerSide | null; spamFolder: string | null };

// Common providers; "generic" has no defaults so the member types the servers.
export const PRESETS: Preset[] = [
  { id: "resend", label: "Resend", smtp: { host: "smtp.resend.com", port: 465, security: "ssl" }, smtpUsername: "resend", imap: null, spamFolder: null },
  { id: "gmail", label: "Gmail or Google Workspace", smtp: { host: "smtp.gmail.com", port: 465, security: "ssl" }, imap: { host: "imap.gmail.com", port: 993, security: "ssl" }, spamFolder: null },
  { id: "zoho", label: "Zoho Mail (personal address)", smtp: { host: "smtp.zoho.com", port: 465, security: "ssl" }, imap: { host: "imap.zoho.com", port: 993, security: "ssl" }, spamFolder: "Spam" },
  // Zoho serves addresses on a customer's own domain from separate hosts, and European accounts from .eu.
  { id: "zoho-own-eu", label: "Zoho Mail, own domain (Europe)", smtp: { host: "smtppro.zoho.eu", port: 465, security: "ssl" }, imap: { host: "imappro.zoho.eu", port: 993, security: "ssl" }, spamFolder: "Spam" },
  { id: "zoho-own", label: "Zoho Mail, own domain (zoho.com account)", smtp: { host: "smtppro.zoho.com", port: 465, security: "ssl" }, imap: { host: "imappro.zoho.com", port: 993, security: "ssl" }, spamFolder: "Spam" },
  { id: "yahoo", label: "Yahoo Mail", smtp: { host: "smtp.mail.yahoo.com", port: 465, security: "ssl" }, imap: { host: "imap.mail.yahoo.com", port: 993, security: "ssl" }, spamFolder: "Bulk" },
  { id: "fastmail", label: "Fastmail", smtp: { host: "smtp.fastmail.com", port: 465, security: "ssl" }, imap: { host: "imap.fastmail.com", port: 993, security: "ssl" }, spamFolder: "Junk Mail" },
  { id: "icloud", label: "iCloud Mail", smtp: { host: "smtp.mail.me.com", port: 587, security: "starttls" }, imap: { host: "imap.mail.me.com", port: 993, security: "ssl" }, spamFolder: "Junk" },
  { id: "generic", label: "Other (type the servers)", smtp: { host: "", port: 587, security: "starttls" }, imap: { host: "", port: 993, security: "ssl" }, spamFolder: null },
];

// Providers that refuse the normal password from other apps.
export const APP_PASSWORDS = new Set(["gmail", "yahoo", "icloud", "zoho", "zoho-own-eu", "zoho-own", "fastmail"]);

export function presetById(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

// Default security for a port when the form leaves it open.
export function securityForPort(port: number): Security {
  return port === 465 || port === 993 ? "ssl" : "starttls";
}
