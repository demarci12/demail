import { presetById, type ServerSide } from "@/lib/mail/smtp/presets";
import { espFromDomain, espFromMx } from "@/lib/send/esp";

// What is known about the host of one mail domain: servers to use, or why a password cannot connect it.
export type MailHost =
  | { kind: "servers"; label: string; smtp: ServerSide; imap: ServerSide; spamFolder: string | null }
  | { kind: "signin"; provider: "google" | "microsoft" }
  | { kind: "unsupported"; label: string };

const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const ssl = (host: string, port: number): ServerSide => ({ host, port, security: "ssl" });
const servers = (label: string, smtp: string, imap: string): MailHost => ({ kind: "servers", label, smtp: ssl(smtp, 465), imap: ssl(imap, 993), spamFolder: null });
const starttls = (label: string, smtp: string, imap: string): MailHost => ({ kind: "servers", label, smtp: { host: smtp, port: 587, security: "starttls" }, imap: ssl(imap, 993), spamFolder: null });

function preset(id: string): MailHost | null {
  const p = presetById(id);
  return p?.imap ? { kind: "servers", label: p.label, smtp: p.smtp, imap: p.imap, spamFolder: p.spamFolder } : null;
}

const ZOHO_ZONES = ["zoho.com", "zoho.eu", "zoho.in", "zoho.com.au", "zoho.jp", "zohocloud.ca", "zoho.sa", "zoho.uk"];
const IONOS_ZONES = ["com", "de", "co.uk", "es", "fr", "it", "ca", "mx"];
const gmx = (suffix: string) => {
  const zone = ["net", "de", "at", "ch"].includes(suffix) ? "net" : "com";
  return starttls("GMX", `mail.gmx.${zone}`, `imap.gmx.${zone}`);
};
const PROTON: MailHost = { kind: "unsupported", label: "Proton Mail" };

// Free consumer domains, decided without DNS.
export function hostFromDomain(raw: string): MailHost | null {
  const domain = raw.trim().toLowerCase();
  const esp = espFromDomain(domain);
  if (esp === "google" || esp === "microsoft") return { kind: "signin", provider: esp };
  if (["ymail.com", "rocketmail.com"].includes(domain)) return preset("yahoo");
  if (["icloud.com", "me.com", "mac.com"].includes(domain)) return preset("icloud");
  if (["fastmail.com", "fastmail.fm"].includes(domain)) return preset("fastmail");
  if (["zoho.com", "zohomail.com"].includes(domain)) return preset("zoho");
  if (["zoho.eu", "zohomail.eu"].includes(domain)) return servers("Zoho Mail", "smtp.zoho.eu", "imap.zoho.eu");
  if (domain === "zohomail.in") return servers("Zoho Mail", "smtp.zoho.in", "imap.zoho.in");
  if (["aol.com", "aim.com"].includes(domain)) return servers("AOL Mail", "smtp.aol.com", "imap.aol.com");
  if (domain === "ya.ru" || /^yandex\.[a-z]{2,3}$/.test(domain)) return servers("Yandex Mail", "smtp.yandex.com", "imap.yandex.com");
  if (["proton.me", "protonmail.com", "protonmail.ch", "pm.me"].includes(domain)) return PROTON;
  // Consumer brands register one domain per country. Yahoo Japan is a separate company with its own servers.
  const brand = /^(hotmail|live|outlook|yahoo|gmx)\.((?:com?\.)?[a-z]{2,3})$/.exec(domain);
  if (!brand || domain === "yahoo.co.jp") return null;
  if (brand[1] === "yahoo") return preset("yahoo");
  if (brand[1] === "gmx") return gmx(brand[2]);
  return { kind: "signin", provider: "microsoft" };
}

// A mail server or MX name mapped to its provider.
export function hostFromServer(raw: string): MailHost | null {
  const h = raw.trim().toLowerCase().replace(/\.$/, "");
  const esp = espFromMx([h]);
  if (esp === "google" || under(h, "gmail.com") || under(h, "googlemail.com")) return { kind: "signin", provider: "google" };
  if (esp === "microsoft" || ["outlook.com", "office365.com", "office.com", "hotmail.com", "mx.microsoft"].some((d) => under(h, d))) return { kind: "signin", provider: "microsoft" };
  if (under(h, "yahoodns.net") || under(h, "yahoo.com")) return preset("yahoo");
  if (under(h, "aol.com")) return servers("AOL Mail", "smtp.aol.com", "imap.aol.com");
  if (["icloud.com", "me.com", "mac.com"].some((d) => under(h, d))) return preset("icloud");
  if (["messagingengine.com", "fastmail.com", "fastmail.fm"].some((d) => under(h, d))) return preset("fastmail");
  if (under(h, "secureserver.net")) return servers("GoDaddy", "smtpout.secureserver.net", "imap.secureserver.net");
  if (under(h, "privateemail.com")) return servers("Namecheap Private Email", "mail.privateemail.com", "mail.privateemail.com");
  if (under(h, "hostinger.com")) return servers("Hostinger", "smtp.hostinger.com", "imap.hostinger.com");
  if (under(h, "ovh.net")) return servers("OVHcloud", "ssl0.ovh.net", "ssl0.ovh.net");
  if (under(h, "migadu.com")) return servers("Migadu", "smtp.migadu.com", "imap.migadu.com");
  if (under(h, "purelymail.com")) return servers("Purelymail", "smtp.purelymail.com", "imap.purelymail.com");
  if (under(h, "emailsrvr.com")) return servers("Rackspace Email", "secure.emailsrvr.com", "secure.emailsrvr.com");
  if (["protonmail.ch", "proton.me", "protonmail.com"].some((d) => under(h, d))) return PROTON;
  const zoho = ZOHO_ZONES.find((zone) => under(h, zone));
  if (zoho) return servers("Zoho Mail", `smtppro.${zoho}`, `imappro.${zoho}`);
  if (/(^|\.)yandex\.[a-z]{2,3}$/.test(h)) return servers("Yandex Mail", "smtp.yandex.com", "imap.yandex.com");
  const gmxZone = /(?:^|\.)gmx\.([a-z]{2,3})$/.exec(h);
  if (gmxZone) return gmx(gmxZone[1]);
  const ionos = under(h, "perfora.net") ? "com" : under(h, "kundenserver.de") ? "de" : /(?:^|\.)(?:ionos|1and1)\.((?:co\.)?[a-z]{2,3})$/.exec(h)?.[1];
  if (ionos) {
    const zone = IONOS_ZONES.includes(ionos) ? ionos : "com";
    return starttls("IONOS", `smtp.ionos.${zone}`, `imap.ionos.${zone}`);
  }
  return null;
}
