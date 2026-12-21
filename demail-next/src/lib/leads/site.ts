import { lookup } from "node:dns/promises";
import { isPrivateAddress } from "@/lib/ai/shared";
import { contactLinks, extractAll, type Extracted } from "./extract";
import { parseRobots, robotsAllows } from "./robots";

export const USER_AGENT = "DemailBot/1.0 (lead research on request; respects robots.txt)";
export const MAX_PAGES = 4;
export const PAGE_TIMEOUT_MS = 5000;
export const MAX_BYTES = 400_000;
const MAX_REDIRECTS = 3;
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home", ".corp"];

type Resolve = (host: string) => Promise<string[]>;
const resolveAll: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

// Accepts only http(s) URLs with no credentials on a public host; every address the name resolves to must be public.
// shortcut: the connection resolves the name again, so a rebinding DNS server can still answer differently; pin the address if hostile sites become a concern.
export async function assertPublicSite(raw: string, resolve: Resolve = resolveAll): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Not a URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https sites are read.");
  if (url.username || url.password) throw new Error("URLs with credentials are refused.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new Error("Only the standard web ports are read.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) throw new Error("Not a public host.");
  const literal = /^[0-9.]+$/.test(host) || host.includes(":");
  const addresses = literal ? [host] : await resolve(host);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error("Not a public host.");
  return url;
}

export type SiteFetch = (url: string, init: RequestInit) => Promise<Response>;

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  void reader.cancel().catch(() => undefined);
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}

// One GET with a timeout. Redirects are followed by hand so each hop passes the public-host check again.
export async function getText(raw: string, f: SiteFetch, resolve?: Resolve): Promise<{ status: number; url: string; text: string; type: string }> {
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicSite(current, resolve);
    const res = await f(url.href, {
      redirect: "manual",
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,text/plain;q=0.9" },
    });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      current = new URL(next, url).href;
      continue;
    }
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, url: url.href, type, text: res.ok ? await readCapped(res) : "" };
  }
  throw new Error("Too many redirects.");
}

export type SiteResult = { status: "ok" | "unreachable" | "blocked"; data: Extracted; pages: number };
const empty = (): Extracted => ({ emails: [], phones: [], socials: {}, owners: [] });

function merge(into: Extracted, from: Extracted) {
  into.emails = [...new Set([...into.emails, ...from.emails])].slice(0, 10);
  into.phones = [...new Set([...into.phones, ...from.phones])].slice(0, 5);
  into.socials = { ...from.socials, ...into.socials };
  into.owners = [...new Set([...into.owners, ...from.owners])].slice(0, 3);
}

// With accept, a homepage it refuses ends the read as "unreachable" with one page and no data.
// onPage receives the address and HTML of each page that was read.
// Reads the homepage and up to three contact or about pages (MAX_PAGES in all). robots.txt is honoured; any error leaves "unreachable".
export async function readSite(homepage: string, f: SiteFetch = fetch, resolve?: Resolve, accept?: (html: string) => boolean, onPage?: (url: string, html: string) => void): Promise<SiteResult> {
  const data = empty();
  let pages = 0;
  let rules;
  try {
    const robots = await getText(new URL("/robots.txt", homepage).href, f, resolve);
    rules = robots.status === 200 ? parseRobots(robots.text, "demailbot") : null;
  } catch {
    rules = null;
  }
  const allowed = (u: string) => !rules || robotsAllows(rules, new URL(u).pathname + new URL(u).search);
  if (!allowed(homepage)) return { status: "blocked", data, pages };
  const queue = [homepage];
  const seen = new Set<string>();
  let reachable = false;
  while (queue.length && pages < MAX_PAGES) {
    const next = queue.shift() as string;
    if (seen.has(next) || !allowed(next)) continue;
    seen.add(next);
    try {
      const page = await getText(next, f, resolve);
      if (page.status >= 200 && page.status < 300 && /html|text\/plain/i.test(page.type)) {
        pages++;
        if (pages === 1 && accept && !accept(page.text)) return { status: "unreachable", data, pages };
        reachable = true;
        onPage?.(page.url, page.text);
        merge(data, extractAll(page.text));
        if (pages === 1) queue.push(...contactLinks(page.text, page.url, MAX_PAGES - 1));
      }
    } catch {
      // A failed page only means no data from it.
    }
  }
  return { status: reachable ? "ok" : "unreachable", data, pages };
}
