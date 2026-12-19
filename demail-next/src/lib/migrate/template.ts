import type { NoteCode } from "./types";

// Field names become the plain identifiers Demail's merge tokens accept: "Company Size" and "companySize" are both company_size.
export function fieldKey(name: string): string {
  const key = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return /^\d/.test(key) ? `_${key}` : key;
}

type SenderField = "sender:name" | "sender:first" | "sender:email";
const DROP = "";
const UNSUBSCRIBE = "unsubscribe_link";
// Provider spellings of the fields Demail has, plus the custom keys the import stores lead details under.
export const FIELD_ALIASES: Readonly<Record<string, string>> = {
  first_name: "first_name", firstname: "first_name",
  last_name: "last_name", lastname: "last_name",
  email: "email", email_address: "email",
  company: "company", company_name: "company", companyname: "company",
  phone: "phone", phone_number: "phone",
  website: "website", company_website: "website", company_url: "website",
  linkedin: "linkedin", linkedin_profile: "linkedin", linkedin_url: "linkedin", linked_in_url: "linkedin",
  location: "location", city: "location",
  title: "title", job_title: "title", jobtitle: "title",
  timezone: "timezone", time_zone: "timezone",
  signature: DROP, sender_signature: DROP, account_signature: DROP,
  unsubscribe_link: UNSUBSCRIBE, unsubscribe: UNSUBSCRIBE,
  sender_name: "sender:name", sending_account_name: "sender:name",
  sender_first_name: "sender:first", sending_account_first_name: "sender:first",
  sender_email: "sender:email", sending_account_email: "sender:email",
};
const alias = (key: string): string | undefined => (Object.hasOwn(FIELD_ALIASES, key) ? FIELD_ALIASES[key] : undefined);

// Smartlead writes sender details as %name%.
const PERCENT: Record<string, string> = {
  "sender-name": "{{sender_name}}", "sender-firstname": "{{sender_first_name}}", "sender-mailbox": "{{sender_email}}",
  "unsubscribe-text": "{{unsubscribe_link}}", signature: "{{signature}}", "sender-domain": "{{sl_domain}}", "campaign-id": "{{sl_campaign}}",
};

// A value every sender of the campaign shares, so it can be written into the text; null when they differ.
export type SenderValues = { name: string | null; email: string | null };
export type Converted = { text: string; notes: Set<NoteCode> };

const MAX_INPUT = 100_000;
const HAS_HTML = /<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/i;
const UNSUB_MARK = "\u0001";

// Rewrites one subject or body for Demail: merge tokens, fallbacks, spintax and conditions become plain text with {{field|fallback}} tokens.
export function convertTemplate(input: string, kind: "subject" | "body", sender: SenderValues): Converted {
  const notes = new Set<NoteCode>();
  let text = input.slice(0, MAX_INPUT).replace(/[\u0000\u0001]/g, "").replace(/\u00a0/g, " ");
  text = text.replace(/%(sender-name|sender-firstname|sender-mailbox|sender-domain|unsubscribe-text|signature|campaign-id)%/gi, (_m, n: string) => PERCENT[n.toLowerCase()]);
  text = dropConditions(text, notes);

  // Finished pieces wait behind placeholders, so nested tokens resolve from the inside out and later steps never touch them.
  const parked: string[] = [];
  const park = (s: string) => `\u0000${parked.push(s) - 1}\u0000`;
  const token = (_all: string, rawInner: string) => {
    const parts = decodeEntities(rawInner).split("|").map((p) => p.trim());
    const key = fieldKey(parts[0]);
    if (key === "random" && parts.length > 1) {
      notes.add("spintax");
      return parts[1];
    }
    const field = alias(key);
    if (field === UNSUBSCRIBE) {
      notes.add("unsubscribe");
      return UNSUB_MARK;
    }
    if (field === DROP) return "";
    if (field?.startsWith("sender:")) return senderValue(field as SenderField, sender, notes, park);
    if (!key || key.startsWith("sl_") || parts[0].includes("\u0000")) {
      notes.add("tokens_removed");
      return "";
    }
    // Demail takes one fixed fallback, so a chain of fields keeps its last wording.
    const fallback = parts.slice(1).filter((p) => p && alias(fieldKey(p)) === undefined && !p.includes("\u0000")).at(-1);
    const literal = fallback?.replace(/^(["'])(.*)\1$/, "$2").replace(/[{}]/g, "");
    return park(`{{${field ?? key}${literal ? `|${literal}` : ""}}}`);
  };
  for (let i = 0; i < 20 && /\{\{[^{}]*\}\}/.test(text); i++) text = text.replace(/\{\{([^{}]*)\}\}/g, token);
  for (let i = 0; i < 20 && /\{[^{}]*\|[^{}]*\}/.test(text); i++) {
    notes.add("spintax");
    text = text.replace(/\{([^{}|]*)\|[^{}]*\}/g, (_m, first: string) => first.trim());
  }
  if (/\{\{|\}\}/.test(text)) {
    notes.add("tokens_removed");
    text = text.replace(/\{\{|\}\}/g, "");
  }
  if (kind === "body") text = HAS_HTML.test(text) ? htmlToText(text, notes) : decodeEntities(text);
  else text = decodeEntities(text).replace(/\s+/g, " ");
  text = text.replaceAll(UNSUB_MARK, "").replace(/\u0000(\d+)\u0000/g, (_m, i: string) => parked[Number(i)] ?? "");
  return { text: text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), notes };
}

function senderValue(field: SenderField, sender: SenderValues, notes: Set<NoteCode>, park: (s: string) => string): string {
  const value = field === "sender:email" ? sender.email : field === "sender:name" ? sender.name : sender.name?.split(/\s+/)[0];
  if (value) return park(value.replace(/[{}]/g, ""));
  notes.add("sender_token");
  return "";
}

// Demail has no conditions. The "else" wording is the one that fits everyone, so it stays; a condition without one goes.
function dropConditions(input: string, notes: Set<NoteCode>): string {
  let text = input;
  const before = text;
  const keep = (inner: string, elseTag: RegExp) => {
    const parts = inner.split(elseTag);
    return parts.length > 1 ? parts[parts.length - 1] : "";
  };
  const handlebars = /\{\{\s*#(?:if|unless)\b[^{}]*\}\}((?:(?!\{\{\s*[#/])[\s\S])*)\{\{\s*\/(?:if|unless)\s*\}\}/gi;
  const liquid = /\{%-?\s*(?:if|unless)\b[^%]*%\}((?:(?!\{%-?\s*(?:if|unless|endif|endunless)\b)[\s\S])*)\{%-?\s*(?:endif|endunless)\s*-?%\}/gi;
  for (let i = 0, last = ""; i < 20 && last !== text; i++) {
    last = text;
    text = text.replace(handlebars, (_m, inner: string) => keep(inner, /\{\{\s*else\s*\}\}/i)).replace(liquid, (_m, inner: string) => keep(inner, /\{%-?\s*else\s*-?%\}/i));
  }
  text = text.replace(/\{%[^%]*%\}/g, "").replace(/\{#[^{}]*#\}/g, "").replace(/\{\{\s*(?:[#/][^{}]*|else[^{}]*)\}\}/gi, "");
  if (text !== before) notes.add("conditions");
  return text;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "...", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', bull: "-", copy: "(c)" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
}

function htmlToText(html: string, notes: Set<NoteCode>): string {
  if (/<(?:img|table|b|strong|i|em|u|h[1-6]|font)\b/i.test(html)) notes.add("formatting");
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(style|script|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_m, attrs: string, inner: string) => {
      const href = decodeEntities(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs)?.slice(1).find((v) => v !== undefined) ?? "").trim();
      if (href.includes(UNSUB_MARK)) return "";
      const label = inner.replace(/<[^>]*>/g, "").trim();
      const url = href.replace(/^mailto:/i, "");
      if (!url || !/^(?:https?:|mailto:|\u0000)/i.test(href)) return label;
      return !label || url.replace(/\/$/, "").endsWith(label.replace(/\/$/, "")) ? url : `${label} (${url})`;
    })
    .replace(/ ?<br\s*\/?> ?/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/ ?<\/(?:p|h[1-6]|ul|ol|table|blockquote)\s*> ?/gi, "\n\n")
    .replace(/ ?<\/(?:div|li|tr)\s*> ?/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "");
  return decodeEntities(text).split("\n").map((l) => l.trim()).join("\n");
}
