// Simple rule-based extraction from page HTML: emails, phones, social links, owner names and contact-page links. No imports.
export type Extracted = { emails: string[]; phones: string[]; socials: Record<string, string>; owners: string[] };

const JUNK_EMAIL = /^(example|test|sentry|noreply|no-reply|donotreply)@|@(example\.(com|org|net)|sentry|wixpress|domain\.com|email\.com)|\.(png|jpe?g|gif|webp|svg|css|js)$/i;
const EMAIL_RE = /[a-z0-9._%+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi;

const decodeEntities = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".")
    .replace(/&amp;/gi, "&");

// Cloudflare email protection: the first hex byte is an XOR key for the rest.
export function decodeCfEmail(hex: string): string | null {
  if (!/^(?:[0-9a-f]{2}){3,}$/i.test(hex)) return null;
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

export function visibleText(html: string): string {
  return decodeEntities(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
}

function deobfuscate(s: string): string {
  return s
    .replace(/\s*[[({]\s*(?:at|@)\s*[\])}]\s*/gi, "@")
    .replace(/\s*[[({]\s*(?:dot|\.)\s*[\])}]\s*/gi, ".")
    .replace(/\s+at\s+(?=[a-z0-9-]+\s+dot\s+)/gi, "@")
    .replace(/(?<=@[a-z0-9-]+(?:\s+dot\s+[a-z0-9-]+)*)\s+dot\s+/gi, ".");
}

export function extractEmails(html: string): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const e = raw.trim().toLowerCase().replace(/^mailto:/, "").replace(/[.,;:]+$/, "");
    if (e.length <= 320 && !JUNK_EMAIL.test(e) && /^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/.test(e)) found.add(e);
  };
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) {
    const d = decodeCfEmail(m[1]);
    if (d) add(d);
  }
  for (const m of html.matchAll(/href=["']mailto:([^"'?]+)/gi)) add(decodeURIComponent(decodeEntities(m[1])));
  const text = deobfuscate(visibleText(html));
  for (const m of text.matchAll(EMAIL_RE)) add(m[0]);
  return [...found];
}

export function extractPhones(html: string): string[] {
  const found = new Set<string>();
  const add = (raw: string) => {
    const v = raw.trim();
    const digits = v.replace(/\D/g, "");
    if (/^\+?[0-9][0-9 ()./-]{5,29}$/.test(v) && digits.length >= 8 && digits.length <= 15) found.add(v.replace(/\s+/g, " "));
  };
  for (const m of html.matchAll(/href=["']tel:([^"']+)/gi)) add(decodeURIComponent(decodeEntities(m[1])));
  // Without a tel: link only numbers that start with + or a (0..) prefix count, so prices and dates are not read as phones.
  for (const m of visibleText(html).matchAll(/(?<![\w+])(\+\d{1,3}[ .-]?(?:\(?\d{1,4}\)?[ .-]?){2,5}\d{2,4})(?!\d)/g)) add(m[1]);
  return [...found].slice(0, 5);
}

const SOCIALS: [string, RegExp][] = [
  ["linkedin", /^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in|school)\/[^/?#\s"']+/i],
  ["facebook", /^https?:\/\/(?:www\.|m\.)?facebook\.com\/(?!sharer|share|dialog|plugins|tr\b)[^/?#\s"']+/i],
  ["instagram", /^https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|explore|accounts)[^/?#\s"']+/i],
  ["x", /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/(?!intent|share|home)[^/?#\s"']+/i],
  ["youtube", /^https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/|user\/)[^/?#\s"']+/i],
];
export function extractSocials(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/href=["'](https?:\/\/[^"'\s]+)/gi)) {
    const url = decodeEntities(m[1]);
    for (const [name, re] of SOCIALS) {
      const hit = re.exec(url);
      if (hit && !out[name] && hit[0].length <= 200) out[name] = hit[0];
    }
  }
  return out;
}

const NAME = "\\p{Lu}[\\p{L}'’-]{1,24}(?:\\s\\p{Lu}[\\p{L}'’.-]{0,24}){1,2}";
const ROLE = "(?:owner|founder|co-founder|proprietor|managing director|director|ceo|tulajdonos|alapító|ügyvezető|inhaber|gründer|geschäftsführer)";
const ROLE_NAME = new RegExp(`${ROLE}\\s*(?:[:,-]|is|by)?\\s*(${NAME})`, "iu");
const NAME_ROLE = new RegExp(`(${NAME})\\s*[,(–-]\\s*${ROLE}\\b`, "u");
const BAD_NAME = /\b(Contact|About|Team|Home|Privacy|Policy|Terms|Our|The|Services|Page)\b/;

// Owner names come from schema.org founder/owner data first, then a role next to a capitalised name in the visible text.
export function extractOwners(html: string): string[] {
  const out = new Set<string>();
  const add = (n: unknown) => {
    if (typeof n !== "string") return;
    const v = n.trim().replace(/\s+/g, " ");
    if (v.length >= 4 && v.length <= 80 && /^\p{Lu}/u.test(v) && v.includes(" ") && !BAD_NAME.test(v)) out.add(v);
  };
  const walk = (node: unknown, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 6) return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
    const o = node as Record<string, unknown>;
    for (const key of ["founder", "founders", "owner"]) {
      for (const p of ([] as unknown[]).concat(o[key] ?? [])) add(typeof p === "string" ? p : (p as { name?: unknown })?.name);
    }
    Object.values(o).forEach((v) => walk(v, depth + 1));
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1]));
    } catch {
      // Invalid JSON-LD is ignored.
    }
  }
  const text = visibleText(html);
  for (const re of [ROLE_NAME, NAME_ROLE]) {
    const hit = re.exec(text);
    if (hit) add(hit[1]);
  }
  return [...out].slice(0, 3);
}

export function extractAll(html: string): Extracted {
  return { emails: extractEmails(html), phones: extractPhones(html), socials: extractSocials(html), owners: extractOwners(html) };
}

const CONTACT_PATH = /(contact|impressum|imprint|kapcsolat|elerhetoseg|elérhetőség|kontakt)/i;
const ABOUT_PATH = /(about|rolunk|rólunk|team|csapat)/i;
// Same-host links to contact pages, then to about pages, each in page order and without duplicates.
export function contactLinks(html: string, base: string, max = 3): string[] {
  const contact: string[] = [];
  const about: string[] = [];
  const seen = new Set<string>();
  let origin: URL;
  try {
    origin = new URL(base);
  } catch {
    return [];
  }
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(decodeEntities(m[1]), origin);
      if ((u.protocol !== "http:" && u.protocol !== "https:") || u.hostname !== origin.hostname) continue;
      u.hash = "";
      // Accented addresses arrive percent-encoded.
      const path = decodeURIComponent(u.pathname).normalize("NFC");
      const list = CONTACT_PATH.test(path) ? contact : ABOUT_PATH.test(path) ? about : null;
      if (!list || u.pathname === origin.pathname || /\.(pdf|jpe?g|png|zip)$/i.test(path)) continue;
      const key = path.replace(/\/+$/, "") + u.search;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(u.href);
    } catch {
      // Not a URL.
    }
  }
  return [...contact, ...about].slice(0, max);
}
