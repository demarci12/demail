import { resolve4, resolve6 } from "node:dns/promises";
import { visibleText } from "./extract";
import { readSite, type SiteResult } from "./site";

// Company forms and joining words that rarely appear in a domain.
const NOISE = /\b(kft|bt|zrt|nyrt|rt|kkt|ev|e v|ltd|llc|inc|gmbh|ug|ag|srl|sro|s r o|doo|sp z o o)\b/g;

export function plainWords(text: string): string {
  return text.toLowerCase().replace(/ß/g, "ss").normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, " es ").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// The country ending most websites of the same search use, such as "hu"; null when there is none to learn from.
export function commonEnding(websites: string[]): string | null {
  const seen = new Map<string, number>();
  for (const site of websites) {
    try {
      const ending = new URL(site).hostname.split(".").at(-1) ?? "";
      if (/^[a-z]{2}$/.test(ending)) seen.set(ending, (seen.get(ending) ?? 0) + 1);
    } catch {
      // Not a URL.
    }
  }
  return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// Likely addresses for a business: its name run together or hyphenated, alone and with the town, on the local ending and .com.
export function guessDomains(name: string, town: string | null, ending: string | null): string[] {
  const words = plainWords(name).replace(NOISE, " ").split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 6 || words.join("").length < 4) return [];
  const place = town ? plainWords(town).split(" ")[0] : "";
  const names = [words.join(""), words.join("-")];
  if (place && !words.includes(place)) names.push([...words, place].join(""), [...words, place].join("-"));
  const endings = ending && ending !== "com" ? [ending, "com"] : ["com"];
  return [...new Set(endings.flatMap((e) => names.map((n) => `${n}.${e}`)))].filter((d) => d.length <= 63);
}

// True only when the page shows this business's phone number, or its full name together with its street number, postcode or, for a longer name, its town.
export function pageBelongsTo(html: string, lead: { name: string; phone: string | null; address: string | null; town: string | null }): boolean {
  const text = visibleText(html);
  const digits = `${text} ${[...html.matchAll(/href=["']tel:([^"']+)/gi)].map((m) => m[1]).join(" ")}`.replace(/[\s()./+-]/g, "");
  const phone = lead.phone?.replace(/\D/g, "").slice(-8) ?? "";
  if (phone.length === 8 && digits.includes(phone)) return true;
  const page = ` ${plainWords(text)} `;
  const name = plainWords(lead.name).replace(NOISE, " ").replace(/\s+/g, " ").trim();
  if (name.length < 4 || !page.includes(` ${name} `)) return false;
  const shows = (part: string) => part.length >= 4 && part !== name && page.includes(` ${part} `);
  // A street with its number, or a postcode. Some sources repeat the business name inside the address, which proves nothing.
  if ((lead.address ?? "").split(",").map(plainWords).some((part) => /\d/.test(part) && shows(part))) return true;
  // A one-word name such as "Bakery" is too common for the town alone to settle it.
  return name.includes(" ") && !!lead.town && shows(plainWords(lead.town));
}

type Unlisted = { name: string; phone: string | null; address: string | null; town: string | null };

// Tries the likely domains that exist and returns the first site that proves to be this business's own, already read.
export async function findOwnSite(lead: Unlisted, ending: string | null): Promise<{ website: string; site: SiteResult } | null> {
  const exists = (d: string) => resolve4(d).catch(() => resolve6(d)).then(() => true, () => false);
  const domains = guessDomains(lead.name, lead.town, ending);
  const known = await Promise.all(domains.map(exists));
  const tried = await Promise.all(domains.filter((_, i) => known[i]).slice(0, 3).map(async (domain) => {
    for (const scheme of ["https", "http"]) {
      const website = `${scheme}://${domain}/`;
      const site = await readSite(website, fetch, undefined, (html) => pageBelongsTo(html, lead));
      if (site.status === "ok") return { website, site };
      // Somebody else's page, or one that asks not to be read; only a site that did not answer is tried without encryption.
      if (site.pages > 0 || site.status === "blocked") return null;
    }
    return null;
  }));
  return tried.find((hit) => hit !== null) ?? null;
}
