// Pure rules of contact research: which site to read, and which of the model's claims the pages really support.
import { z } from "zod";
import { parseJsonObject } from "@/lib/ai/shared";
import { cleanText, isSafeAnswer } from "@/lib/input";
import { visibleText } from "@/lib/leads/extract";
import { DISPOSABLE_DOMAINS, DOMAIN_TYPOS, FREE_PROVIDERS } from "@/lib/verify/lists";

export const OPENING_LINE_FIELD = "opening_line";
export const MAX_LINE = 300;
const MAX_PAGE_CHARS = 6000;
const MAX_FACTS = 4;
const MIN_QUOTE_WORDS = 3;

export type ResearchPage = { url: string; text: string };
export type ResearchFact = { fact: string; quote: string; url: string };
export type ResearchFindings = { summary: { text: string; url: string } | null; facts: ResearchFact[]; opening: { text: string; url: string } | null };

const SOCIAL = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|tiktok|linktr)\.(com|ee)$/;
// National versions of the big mailbox providers that the shared list does not name one by one.
const PROVIDER_FAMILY = /^(yahoo|hotmail|outlook|live|gmx|yandex|icloud|protonmail)\./;

export function customFields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function websiteField(custom: unknown): string | null {
  const hit = Object.entries(customFields(custom)).find(([key, value]) => key.trim().toLowerCase() === "website" && typeof value === "string" && value.trim());
  if (!hit) return null;
  const raw = String(hit[1]).trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname.includes(".") || SOCIAL.test(url.hostname)) return null;
    url.hash = "";
    return url.href.length <= 500 ? url.href : null;
  } catch {
    return null;
  }
}

// Addresses to try, best first: the website field, else the email's own domain. Empty when the address belongs to a mailbox provider.
export function siteCandidates(contact: { email: string; custom_fields: unknown }): string[] {
  const site = websiteField(contact.custom_fields);
  if (site) return [site];
  const domain = contact.email.slice(contact.email.lastIndexOf("@") + 1).trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return [];
  if (FREE_PROVIDERS.has(domain) || DISPOSABLE_DOMAINS.has(domain) || Object.hasOwn(DOMAIN_TYPOS, domain) || PROVIDER_FAMILY.test(domain)) return [];
  return [`https://${domain}/`, `https://www.${domain}/`];
}

// Older sites spell accented letters as entities; the rest of the named entities are punctuation, which the check ignores.
const ACCENTS: Record<string, string> = { acute: "\u0301", grave: "\u0300", uml: "\u0308", circ: "\u0302", tilde: "\u0303", cedil: "\u0327" };
export function pageText(html: string): string {
  const text = visibleText(html.replace(/<!--[\s\S]*?-->/g, " "))
    .replace(/&([a-z])(acute|grave|uml|circ|tilde|cedil);/gi, (_all, letter: string, mark: string) => letter + ACCENTS[mark.toLowerCase()])
    .replace(/&[a-z]{2,8};/gi, " ");
  return cleanText(text, MAX_PAGE_CHARS);
}

const words = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// A quote counts only when its words stand on the page in the same order, with nothing between them.
export function quoteOnPage(quote: string, page: string): boolean {
  const q = words(quote);
  return q.split(" ").length >= MIN_QUOTE_WORDS && ` ${words(page)} `.includes(` ${q} `);
}
const numbers = (s: string) => new Set(s.replace(/(\d)[.,\s](?=\d{3}(?!\d))/g, "$1").match(/\d+/g) ?? []);
// Every number in the text must stand in the quote, so an age, a count or a year is never made up.
export function numbersSupported(text: string, quote: string): boolean {
  const known = numbers(quote);
  return [...numbers(text)].every((n) => known.has(n));
}

const claim = z.object({ text: z.string().trim().min(1).max(500), page: z.number().int().positive(), quote: z.string().trim().min(1).max(600) });
const opener = z.object({ text: z.string().trim().min(1).max(MAX_LINE), fact: z.number().int().positive() });

// Keeps only what the pages support. Null when the answer is not the expected JSON at all.
export function readFindings(answer: string, pages: ResearchPage[]): ResearchFindings | null {
  const obj = parseJsonObject(answer);
  if (!obj || !Array.isArray(obj.facts)) return null;
  const check = (value: unknown) => {
    const parsed = claim.safeParse(value);
    if (!parsed.success) return null;
    const page = pages[parsed.data.page - 1];
    const text = cleanText(parsed.data.text, 500);
    if (!page || !text || !quoteOnPage(parsed.data.quote, page.text) || !numbersSupported(text, parsed.data.quote)) return null;
    return { text, quote: cleanText(parsed.data.quote, 600), url: page.url };
  };
  const checked = obj.facts.slice(0, MAX_FACTS).map(check);
  const facts = checked.flatMap((f) => (f ? [{ fact: f.text, quote: f.quote, url: f.url }] : []));
  const summary = check(obj.summary);
  const parsed = opener.safeParse(obj.opening_line);
  const base = parsed.success ? checked[parsed.data.fact - 1] : null;
  const line = parsed.success ? cleanText(parsed.data.text, MAX_LINE) : "";
  // The line goes into emails, so links, addresses, tags and merge braces are refused as well.
  const opening = base && line && isSafeAnswer(line) && numbersSupported(line, base.quote) ? { text: line, url: base.url } : null;
  return { summary: summary && { text: summary.text, url: summary.url }, facts, opening };
}

const storedFacts = z.array(z.object({ fact: z.string(), quote: z.string(), url: z.string().regex(/^https?:\/\//) }));
export function readStoredFacts(value: unknown): ResearchFact[] {
  const parsed = storedFacts.safeParse(value);
  return parsed.success ? parsed.data : [];
}
