export type Security = "ssl" | "starttls";
export type ServerSide = { host: string; port: number; security: Security };
export type Preset = { id: string; label: string; smtp: ServerSide; smtpUsername?: string; imap: ServerSide | null; spamFolder: string | null };

// Common providers; "generic" has no defaults so the member types the servers.
export const PRESETS: Preset[] = [
  { id: "resend", label: "Resend", smtp: { host: "smtp.resend.com", port: 465, security: "ssl" }, smtpUsername: "resend", imap: null, spamFolder: null },
  { id: "gmail", label: "Gmail (app password)", smtp: { host: "smtp.gmail.com", port: 465, security: "ssl" }, imap: { host: "imap.gmail.com", port: 993, security: "ssl" }, spamFolder: null },
  { id: "zoho", label: "Zoho Mail", smtp: { host: "smtp.zoho.com", port: 465, security: "ssl" }, imap: { host: "imap.zoho.com", port: 993, security: "ssl" }, spamFolder: "Spam" },
  { id: "yahoo", label: "Yahoo Mail", smtp: { host: "smtp.mail.yahoo.com", port: 465, security: "ssl" }, imap: { host: "imap.mail.yahoo.com", port: 993, security: "ssl" }, spamFolder: "Bulk" },
  { id: "fastmail", label: "Fastmail", smtp: { host: "smtp.fastmail.com", port: 465, security: "ssl" }, imap: { host: "imap.fastmail.com", port: 993, security: "ssl" }, spamFolder: "Junk Mail" },
  { id: "icloud", label: "iCloud Mail", smtp: { host: "smtp.mail.me.com", port: 587, security: "starttls" }, imap: { host: "imap.mail.me.com", port: 993, security: "ssl" }, spamFolder: "Junk" },
  { id: "generic", label: "Other (type the servers)", smtp: { host: "", port: 587, security: "starttls" }, imap: { host: "", port: 993, security: "ssl" }, spamFolder: null },
];

export function presetById(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

// Default security for a port when the form leaves it open.
export function securityForPort(port: number): Security {
  return port === 465 || port === 993 ? "ssl" : "starttls";
}
